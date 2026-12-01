import express from 'express';
import http from 'http';
import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import { WebSocketServer, WebSocket } from 'ws';
import type {
  ContentReport,
  ConnectedScreen,
  CrowdReactionEvent,
  DisplayScene,
  HostMomentType,
  OccasionType,
  PartyStateSnapshot,
  ReactionType,
  ServerCommand,
  SingShotEvent,
  Submission,
  SyncTransport,
  TVWallSettings,
  Venue,
} from './src/types.ts';
import {
  initialEvents,
  initialSubmissions,
  initialVenue,
} from './src/services/mockData.ts';
import { APP_VERSION } from './src/constants/version.ts';

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.cwd(), '.singshot-data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const DB_FILE = path.join(DATA_DIR, 'db.json');

const DEFAULT_TV_WALL: TVWallSettings = {
  layoutMode: 'auto',
  fixedLayout: 'mosaic',
  enabledLayouts: ['mosaic', 'spotlight', 'polaroid', 'cinema', 'magazine'],
  layoutRotationSeconds: 18,
  photoDurationSeconds: 8,
  transitionSpeed: 'smooth',
  animationIntensity: 'dynamic',
  animationSequenceMode: 'auto',
  showEventTitle: true,
  isPaused: false,
};

interface UndoAction {
  type: 'APPROVE' | 'REJECT' | 'FEATURE';
  submissionId: string;
  submissionName: string;
  prevStatus: 'WAITING' | 'APPROVED' | 'REJECTED';
  prevFeaturedId: string;
  eventId: string;
  timestamp: number;
}

interface PersistedDatabase {
  revision: number;
  venue: Venue;
  events: SingShotEvent[];
  submissions: Submission[];
  featuredByEvent: Record<string, string>;
  sceneByEvent: Record<string, DisplayScene>;
  spotlightByEvent: Record<string, { submissionId: string; timestamp: number } | null>;
  reports: ContentReport[];
  lastUndoByEvent: Record<string, UndoAction | null>;
}

interface ScreenRecord {
  screenId: string;
  name: string;
  sessionId: string;
  partyId: string; // '__active__' or explicit eventId
  resolvedPartyId: string;
  partySlug: string;
  displayMode: string;
  role: 'tv' | 'controller' | 'guest';
  lastHeartbeat: number;
  lastSyncAt: number;
  appVersion: string;
  transport: SyncTransport;
  userAgent?: string;
}

interface WSClientMeta {
  ws: WebSocket;
  screenId: string;
  partyTarget: string; // '__active__' or specific eventId/slug
  isAlive: boolean;
  role: 'tv' | 'controller' | 'guest';
  displayMode: string;
}

function clone<T>(val: T): T {
  return JSON.parse(JSON.stringify(val));
}

function hydrateEvent(ev: SingShotEvent): SingShotEvent {
  return {
    ...ev,
    settings: {
      ...initialEvents[0].settings,
      ...(ev.settings || {}),
      tvWall: {
        ...DEFAULT_TV_WALL,
        ...(ev.settings?.tvWall || {}),
      },
    },
  };
}

function createInitialDatabase(): PersistedDatabase {
  const events = clone(initialEvents).map(hydrateEvent);
  const submissions = clone(initialSubmissions);
  return {
    revision: 1,
    venue: clone(initialVenue),
    events,
    submissions,
    featuredByEvent: {
      [events[0].id]: submissions[0]?.id || '',
    },
    sceneByEvent: {
      [events[0].id]: 'SPOTLIGHT',
      [events[1].id]: 'STANDBY',
    },
    spotlightByEvent: {},
    reports: [],
    lastUndoByEvent: {},
  };
}

// Load or initialize persistent DB synchronously at startup
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
let db: PersistedDatabase;
try {
  if (fs.existsSync(DB_FILE)) {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw) as PersistedDatabase;
    db = {
      revision: Math.max(1, Number(parsed.revision) || 1),
      venue: parsed.venue || clone(initialVenue),
      events: (Array.isArray(parsed.events) && parsed.events.length > 0
        ? parsed.events
        : clone(initialEvents)
      ).map(hydrateEvent),
      submissions: Array.isArray(parsed.submissions) ? parsed.submissions : clone(initialSubmissions),
      featuredByEvent: parsed.featuredByEvent || {},
      sceneByEvent: parsed.sceneByEvent || {},
      spotlightByEvent: parsed.spotlightByEvent || {},
      reports: Array.isArray(parsed.reports) ? parsed.reports : [],
      lastUndoByEvent: parsed.lastUndoByEvent || {},
    };
  } else {
    db = createInitialDatabase();
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');
  }
} catch (err) {
  console.warn('Database init fallback to seed state:', err);
  db = createInitialDatabase();
}

// Serialized atomic file persistence queue
let persistPromise: Promise<void> = Promise.resolve();
function persistDatabase(): void {
  const snapshot = JSON.stringify(db);
  persistPromise = persistPromise
    .then(async () => {
      const tmp = `${DB_FILE}.${process.pid}.tmp`;
      await fsp.writeFile(tmp, snapshot, 'utf8');
      await fsp.rename(tmp, DB_FILE);
    })
    .catch((err) => {
      console.error('Failed to persist database:', err);
    });
}

// Runtime Screen Registry & Command Queue (non-persistent ephemeral session tracking)
const screenRegistry = new Map<string, ScreenRecord>();
const wsClients = new Set<WSClientMeta>();
const pendingCommandQueue = new Map<string, ServerCommand[]>(); // key: screenId or 'ALL'
const deliveredCommandsByScreen = new Map<string, Set<string>>();

function resolveParty(partyIdentifier?: string | null): SingShotEvent {
  if (partyIdentifier && partyIdentifier !== '__active__') {
    const lower = partyIdentifier.trim().toLowerCase();
    const byIdOrSlug = db.events.find(
      (e) => e.id.toLowerCase() === lower || e.slug.toLowerCase() === lower
    );
    if (byIdOrSlug) return byIdOrSlug;
  }
  return (
    db.events.find((e) => e.id === db.venue.activeEventId) ||
    db.events[0]
  );
}

function getConnectedScreensList(): ConnectedScreen[] {
  const now = Date.now();
  const activeWsScreenIds = new Set<string>();
  for (const client of wsClients) {
    if (client.ws.readyState === WebSocket.OPEN) {
      activeWsScreenIds.add(client.screenId);
    }
  }

  const list: ConnectedScreen[] = [];
  for (const [id, rec] of screenRegistry.entries()) {
    // Prune screens unseen for > 2 hours
    if (now - rec.lastHeartbeat > 1000 * 60 * 60 * 2) {
      screenRegistry.delete(id);
      continue;
    }
    const isWsOpen = activeWsScreenIds.has(id);
    const isRecentHeartbeat = now - rec.lastHeartbeat < 15000;
    const isOnline = isWsOpen || isRecentHeartbeat;

    list.push({
      screenId: rec.screenId,
      name: rec.name,
      sessionId: rec.sessionId,
      partyId: rec.resolvedPartyId,
      partySlug: rec.partySlug,
      displayMode: rec.displayMode,
      role: rec.role,
      status: isOnline ? 'ONLINE' : 'OFFLINE',
      lastHeartbeat: rec.lastHeartbeat,
      lastSyncAt: rec.lastSyncAt,
      appVersion: rec.appVersion,
      transport: isWsOpen ? 'websocket' : isRecentHeartbeat ? 'polling' : 'offline',
      userAgent: rec.userAgent,
    });
  }

  return list.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'ONLINE' ? -1 : 1;
    if (a.role !== b.role) return a.role === 'tv' ? -1 : 1;
    return b.lastHeartbeat - a.lastHeartbeat;
  });
}

function expireTransientMomentsForEvent(ev: SingShotEvent) {
  const now = Date.now();
  let changed = false;
  if (ev.activeHostMoment?.active && now - ev.activeHostMoment.timestamp > 12500) {
    ev.activeHostMoment = undefined;
    changed = true;
  }
  if (ev.quickAnnouncement?.active && ev.quickAnnouncement.expiresAt && now > ev.quickAnnouncement.expiresAt) {
    ev.quickAnnouncement = { ...ev.quickAnnouncement, active: false };
    if (db.sceneByEvent[ev.id] === 'QUICK_ANNOUNCEMENT') {
      db.sceneByEvent[ev.id] = 'SPOTLIGHT';
    }
    changed = true;
  }
  return changed;
}

function buildSnapshot(partyTarget?: string | null, screenId?: string | null): PartyStateSnapshot {
  const activeEvent = resolveParty(partyTarget);
  expireTransientMomentsForEvent(activeEvent);

  const partySubmissions = db.submissions.filter((s) => s.eventId === activeEvent.id);
  const featuredId =
    db.featuredByEvent[activeEvent.id] ||
    partySubmissions.find((s) => s.moderationStatus === 'APPROVED')?.id ||
    '';

  const activeScene: DisplayScene = activeEvent.partyEnded
    ? 'CLOSING_TIME'
    : db.sceneByEvent[activeEvent.id] || 'SPOTLIGHT';

  const spotlightArrival = db.spotlightByEvent[activeEvent.id] || null;

  // Collect any pending commands for polling clients
  let pendingCommands: ServerCommand[] | undefined;
  if (screenId) {
    const now = Date.now();
    const delivered = deliveredCommandsByScreen.get(screenId) || new Set<string>();
    const collected: ServerCommand[] = [];
    for (const key of [screenId, 'ALL']) {
      const cmds = pendingCommandQueue.get(key) || [];
      const fresh = cmds.filter((c) => now - c.timestamp < 30000);
      if (fresh.length !== cmds.length) pendingCommandQueue.set(key, fresh);
      for (const cmd of fresh) {
        if (!delivered.has(cmd.id)) {
          collected.push(cmd);
          delivered.add(cmd.id);
        }
      }
    }
    deliveredCommandsByScreen.set(screenId, delivered);
    if (collected.length > 0) pendingCommands = collected;
  }

  return {
    appVersion: APP_VERSION,
    revision: db.revision,
    serverTime: Date.now(),
    venue: db.venue,
    events: db.events,
    activeEvent,
    submissions: partySubmissions,
    featuredId,
    activeScene,
    reports: db.reports,
    spotlightArrival,
    connectedScreens: getConnectedScreensList(),
    pendingCommands,
  };
}

function upsertScreenRecord(params: {
  screenId: string;
  name?: string;
  sessionId?: string;
  partyTarget?: string;
  displayMode?: string;
  role?: 'tv' | 'controller' | 'guest';
  lastSyncAt?: number;
  appVersion?: string;
  transport: SyncTransport;
  userAgent?: string;
}) {
  const existing = screenRegistry.get(params.screenId);
  const resolved = resolveParty(params.partyTarget || existing?.partyId || '__active__');
  const displayMode = params.displayMode || existing?.displayMode || 'wall';
  const role: 'tv' | 'controller' | 'guest' =
    params.role ||
    existing?.role ||
    (displayMode === 'wall' || displayMode === 'tv' || displayMode === 'split'
      ? 'tv'
      : displayMode === 'guest'
      ? 'guest'
      : 'controller');

  const defaultName =
    role === 'tv'
      ? `TV Screen (${displayMode === 'wall' ? '/wall' : displayMode})`
      : role === 'guest'
      ? 'Guest Mobile'
      : `${displayMode.charAt(0).toUpperCase() + displayMode.slice(1)} Console`;

  const record: ScreenRecord = {
    screenId: params.screenId,
    name: params.name?.trim() || existing?.name || defaultName,
    sessionId: params.sessionId || existing?.sessionId || `sess-${params.screenId.slice(-6)}`,
    partyId: params.partyTarget || existing?.partyId || '__active__',
    resolvedPartyId: resolved.id,
    partySlug: resolved.slug,
    displayMode,
    role,
    lastHeartbeat: Date.now(),
    lastSyncAt: params.lastSyncAt || existing?.lastSyncAt || Date.now(),
    appVersion: params.appVersion || existing?.appVersion || APP_VERSION,
    transport: params.transport,
    userAgent: params.userAgent || existing?.userAgent,
  };
  screenRegistry.set(params.screenId, record);
  return record;
}

function broadcastSnapshot(affectedPartyId?: string) {
  for (const client of wsClients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    const clientResolved = resolveParty(client.partyTarget);
    if (!affectedPartyId || client.partyTarget === '__active__' || clientResolved.id === affectedPartyId) {
      const snapshot = buildSnapshot(client.partyTarget, client.screenId);
      client.ws.send(JSON.stringify({ type: 'STATE_SNAPSHOT', payload: snapshot }));
    }
  }
}

function broadcastEventToParty(
  type: 'NEW_SUBMISSION' | 'PHOTO_SPOTLIGHT' | 'REACTION' | 'SFX',
  partyId: string,
  payload: unknown
) {
  const message = JSON.stringify({ type, partyId, payload });
  for (const client of wsClients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    const clientResolved = resolveParty(client.partyTarget);
    if (clientResolved.id === partyId) {
      client.ws.send(message);
    }
  }
}

let lastScreensBroadcast = 0;
function broadcastScreensUpdate(force = false) {
  const now = Date.now();
  if (!force && now - lastScreensBroadcast < 1200) return;
  lastScreensBroadcast = now;
  const msg = JSON.stringify({ type: 'SCREENS_UPDATE', payload: getConnectedScreensList() });
  for (const client of wsClients) {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(msg);
    }
  }
}

function commitMutation(affectedPartyId?: string) {
  db.revision += 1;
  persistDatabase();
  broadcastSnapshot(affectedPartyId);
}

// Convert base64 data:image/... URLs to static files on disk so db.json & sync stay super fast
async function persistUploadedImageIfNeeded(id: string, dataUrl: string): Promise<string> {
  if (!dataUrl || typeof dataUrl !== 'string') return '';
  if (!dataUrl.startsWith('data:image/')) {
    return dataUrl;
  }
  const match = dataUrl.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    return dataUrl;
  }
  const ext = match[1] === 'jpg' ? 'jpeg' : match[1];
  const base64Data = match[2];
  const buffer = Buffer.from(base64Data, 'base64');
  // Limit 10MB decoded
  if (buffer.length > 10 * 1024 * 1024) {
    throw new Error('Image exceeds 10MB limit');
  }
  const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '');
  const filename = `${safeId}.${ext === 'jpeg' ? 'jpg' : ext}`;
  const targetPath = path.resolve(UPLOADS_DIR, filename);
  if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
    throw new Error('Invalid upload path');
  }
  await fsp.writeFile(targetPath, buffer);
  return `/api/uploads/${filename}`;
}

function sanitizeShortText(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.trim().slice(0, maxLen);
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  // Prevent browser/SW caching of API responses
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      appVersion: APP_VERSION,
      revision: db.revision,
      serverTime: Date.now(),
      activeEventId: db.venue.activeEventId,
      connectedScreensCount: getConnectedScreensList().filter((s) => s.status === 'ONLINE').length,
    });
  });

  // Safe uploaded image retrieval
  app.get('/api/uploads/:filename', (req, res) => {
    const filename = req.params.filename;
    if (!/^[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp)$/.test(filename)) {
      res.status(400).json({ error: 'Invalid filename' });
      return;
    }
    const resolved = path.resolve(UPLOADS_DIR, filename);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(resolved);
  });

  // Authoritative state read & 3-second polling fallback endpoint
  app.get('/api/state', (req, res) => {
    const partyId = typeof req.query.partyId === 'string' ? req.query.partyId : '__active__';
    const screenId = typeof req.query.screenId === 'string' ? req.query.screenId : '';
    const displayMode = typeof req.query.mode === 'string' ? req.query.mode : 'wall';
    const name = typeof req.query.name === 'string' ? req.query.name : undefined;
    const role = typeof req.query.role === 'string' ? (req.query.role as 'tv' | 'controller' | 'guest') : undefined;
    const appVersion = typeof req.query.appVersion === 'string' ? req.query.appVersion : undefined;
    const lastSyncAt = req.query.lastSyncAt ? Number(req.query.lastSyncAt) : undefined;
    const sinceRevision = req.query.sinceRevision ? Number(req.query.sinceRevision) : undefined;

    if (screenId) {
      upsertScreenRecord({
        screenId,
        name,
        partyTarget: partyId,
        displayMode,
        role,
        lastSyncAt,
        appVersion,
        transport: 'polling',
        userAgent: req.headers['user-agent'],
      });
      broadcastScreensUpdate();
    }

    const snapshot = buildSnapshot(partyId, screenId || undefined);

    if (
      sinceRevision &&
      sinceRevision === snapshot.revision &&
      (!snapshot.pendingCommands || snapshot.pendingCommands.length === 0)
    ) {
      res.json({
        unchanged: true,
        appVersion: APP_VERSION,
        revision: snapshot.revision,
        serverTime: Date.now(),
        connectedScreens: snapshot.connectedScreens,
      });
      return;
    }

    res.json(snapshot);
  });

  app.get('/api/screens', (_req, res) => {
    res.json({
      appVersion: APP_VERSION,
      serverTime: Date.now(),
      screens: getConnectedScreensList(),
    });
  });

  app.post('/api/screens/heartbeat', (req, res) => {
    const body = req.body || {};
    const screenId = sanitizeShortText(body.screenId, 80);
    if (!screenId) {
      res.status(400).json({ error: 'screenId required' });
      return;
    }
    const rec = upsertScreenRecord({
      screenId,
      name: sanitizeShortText(body.name, 60) || undefined,
      sessionId: sanitizeShortText(body.sessionId, 60) || undefined,
      partyTarget: sanitizeShortText(body.partyId, 80) || '__active__',
      displayMode: sanitizeShortText(body.displayMode, 30) || 'wall',
      role: body.role,
      lastSyncAt: typeof body.lastSyncAt === 'number' ? body.lastSyncAt : undefined,
      appVersion: sanitizeShortText(body.appVersion, 20) || APP_VERSION,
      transport: body.transport === 'websocket' ? 'websocket' : 'polling',
      userAgent: req.headers['user-agent'],
    });
    broadcastScreensUpdate();
    res.json({ ok: true, screen: rec, serverTime: Date.now() });
  });

  app.patch('/api/screens/:screenId', (req, res) => {
    const screenId = req.params.screenId;
    const existing = screenRegistry.get(screenId);
    if (!existing) {
      res.status(404).json({ error: 'Screen not found' });
      return;
    }
    const name = sanitizeShortText(req.body?.name, 60);
    if (name) {
      existing.name = name;
      broadcastScreensUpdate(true);
    }
    res.json({ ok: true, screen: existing });
  });

  app.post('/api/screens/:screenId/command', (req, res) => {
    const targetScreenId = req.params.screenId;
    const command = req.body?.command;
    if (command !== 'FORCE_RESYNC' && command !== 'REMOTE_RELOAD') {
      res.status(400).json({ error: 'Invalid command' });
      return;
    }

    const cmdObj: ServerCommand = {
      id: `cmd-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      command,
      targetScreenId,
      timestamp: Date.now(),
    };

    const existingQueue = pendingCommandQueue.get(targetScreenId) || [];
    pendingCommandQueue.set(targetScreenId, [...existingQueue.slice(-9), cmdObj]);

    // Deliver immediately over active WebSockets
    for (const client of wsClients) {
      if (client.ws.readyState !== WebSocket.OPEN) continue;
      if (targetScreenId === 'ALL' || client.screenId === targetScreenId) {
        const delivered = deliveredCommandsByScreen.get(client.screenId) || new Set<string>();
        delivered.add(cmdObj.id);
        deliveredCommandsByScreen.set(client.screenId, delivered);
        client.ws.send(JSON.stringify({ type: 'ADMIN_COMMAND', payload: cmdObj }));
      }
    }

    res.json({ ok: true, command: cmdObj });
  });

  // Guest submission creation (enters WAITING moderation queue)
  app.post('/api/parties/:partyId/submissions', async (req, res) => {
    try {
      const targetParty = resolveParty(req.params.partyId);
      const body = req.body || {};

      const id = `sub-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
      const rawMedia = typeof body.displayMediaUrl === 'string' ? body.displayMediaUrl : '';
      const storedUrl = await persistUploadedImageIfNeeded(id, rawMedia);

      const firstName = sanitizeShortText(body.firstName, 32, 'VIP Guest');
      const groupName = sanitizeShortText(body.groupName, 32) || undefined;
      const message = sanitizeShortText(body.message, 160, 'Soho vibes at London Karaoke Club! ✨');
      const occasion = (sanitizeShortText(body.occasion, 30, 'VIP') as OccasionType) || 'VIP';

      const titlesByOccasion: Record<OccasionType, string> = {
        BIRTHDAY: 'BIRTHDAY ROYALTY',
        VIP: 'VIP GUEST',
        HEN_PARTY: 'HEN PARTY HERO',
        STAG_DO: 'GROOM SQUAD',
        SOHO_SATURDAY: 'SOHO ICON',
        KARAOKE_LEGEND: 'KARAOKE LEGEND',
        DATE_NIGHT: 'DATE NIGHT VIP',
        CORPORATE: 'OFFICE HEROES',
        OFFICE_PARTY: 'OFFICE SUPERSTAR',
        AFTER_PARTY: 'AFTER PARTY STAR',
        WEDDING: 'WEDDING VIP',
        CHRISTMAS: 'CHRISTMAS PARTY STAR',
        MAIN_CHARACTER: 'MAIN CHARACTER',
      };

      const lowerMessage = message.toLowerCase();
      let aiStatus: 'Safe' | 'Needs Review' | 'Blocked' = 'Safe';
      let aiReason = 'Verified safe guest selfie; no policy violations';
      let confidence = 0.98;
      if (['spam', 'abuse', 'hate', 'xxx', 'violation'].some((w) => lowerMessage.includes(w))) {
        aiStatus = 'Blocked';
        aiReason = 'Flagged: prohibited content or abusive language';
        confidence = 0.96;
      } else if (['shots', 'drunk', 'crazy', 'wild'].some((w) => lowerMessage.includes(w))) {
        aiStatus = 'Needs Review';
        aiReason = 'Needs staff verification for venue tone';
        confidence = 0.78;
      }

      const submission: Submission = {
        id,
        eventId: targetParty.id,
        sessionId: sanitizeShortText(body.sessionId, 50, `guest-${Date.now()}`),
        firstName,
        groupName,
        message,
        occasion,
        mediaType: 'image',
        originalMediaUrl: storedUrl,
        displayMediaUrl: storedUrl,
        thumbnailUrl: storedUrl,
        moderationStatus: 'WAITING',
        createdAt: Date.now(),
        displayTitle: sanitizeShortText(body.displayTitle, 40) || titlesByOccasion[occasion] || 'VIP GUEST',
        isStarred: false,
        frameStyle: sanitizeShortText(body.frameStyle, 40) || undefined,
        reactionCount: { clap: 0, sing: 0, hype: 0, love: 0, shout: 0, fire: 0, applause: 0, star: 0, heart: 0, mic: 0 },
        aiSafetyScore: {
          isSafe: aiStatus !== 'Blocked',
          confidence,
          status: aiStatus,
          reason: aiReason,
        },
      };

      db.submissions = [submission, ...db.submissions];
      targetParty.metrics.totalSubmissions += 1;

      commitMutation(targetParty.id);
      broadcastEventToParty('NEW_SUBMISSION', targetParty.id, submission);
      broadcastEventToParty('SFX', targetParty.id, 'tap');

      res.status(201).json({ ok: true, submission, revision: db.revision });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create submission' });
    }
  });

  app.post('/api/submissions/:id/approve', (req, res) => {
    const target = db.submissions.find((s) => s.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Submission not found' });
      return;
    }

    const party = resolveParty(target.eventId);
    db.lastUndoByEvent[party.id] = {
      type: 'APPROVE',
      submissionId: target.id,
      submissionName: target.firstName,
      prevStatus: target.moderationStatus,
      prevFeaturedId: db.featuredByEvent[party.id] || '',
      eventId: party.id,
      timestamp: Date.now(),
    };

    target.moderationStatus = 'APPROVED';
    target.approvedAt = Date.now();
    party.metrics.approvedCount += 1;

    if (db.sceneByEvent[party.id] === 'STANDBY' || !db.sceneByEvent[party.id]) {
      db.sceneByEvent[party.id] = 'SPOTLIGHT';
    }
    if (!db.featuredByEvent[party.id]) {
      db.featuredByEvent[party.id] = target.id;
    }
    db.spotlightByEvent[party.id] = { submissionId: target.id, timestamp: Date.now() };

    commitMutation(party.id);
    broadcastEventToParty('PHOTO_SPOTLIGHT', party.id, target);
    broadcastEventToParty('SFX', party.id, 'tap');

    res.json({ ok: true, submission: target, revision: db.revision });
  });

  app.post('/api/submissions/:id/reject', (req, res) => {
    const target = db.submissions.find((s) => s.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Submission not found' });
      return;
    }

    const party = resolveParty(target.eventId);
    db.lastUndoByEvent[party.id] = {
      type: 'REJECT',
      submissionId: target.id,
      submissionName: target.firstName,
      prevStatus: target.moderationStatus,
      prevFeaturedId: db.featuredByEvent[party.id] || '',
      eventId: party.id,
      timestamp: Date.now(),
    };

    target.moderationStatus = 'REJECTED';
    target.moderationReason = sanitizeShortText(req.body?.reason, 140, 'Not approved by host');
    party.metrics.rejectedCount += 1;

    if (db.featuredByEvent[party.id] === target.id) {
      const nextApproved = db.submissions.find(
        (s) => s.eventId === party.id && s.moderationStatus === 'APPROVED'
      );
      db.featuredByEvent[party.id] = nextApproved?.id || '';
    }
    if (db.spotlightByEvent[party.id]?.submissionId === target.id) {
      db.spotlightByEvent[party.id] = null;
    }

    commitMutation(party.id);
    res.json({ ok: true, submission: target, revision: db.revision });
  });

  app.post('/api/submissions/:id/restore', (req, res) => {
    const target = db.submissions.find((s) => s.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Submission not found' });
      return;
    }
    target.moderationStatus = 'WAITING';
    target.moderationReason = undefined;
    commitMutation(target.eventId);
    res.json({ ok: true, submission: target, revision: db.revision });
  });

  app.post('/api/submissions/:id/feature', (req, res) => {
    const target = db.submissions.find((s) => s.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Submission not found' });
      return;
    }

    const recordUndo = req.body?.recordUndo !== false;
    const party = resolveParty(target.eventId);

    if (recordUndo) {
      db.lastUndoByEvent[party.id] = {
        type: 'FEATURE',
        submissionId: target.id,
        submissionName: target.firstName,
        prevStatus: target.moderationStatus,
        prevFeaturedId: db.featuredByEvent[party.id] || '',
        eventId: party.id,
        timestamp: Date.now(),
      };
    }

    target.moderationStatus = 'APPROVED';
    target.featuredAt = Date.now();
    db.featuredByEvent[party.id] = target.id;
    db.sceneByEvent[party.id] = 'SPOTLIGHT';

    if (recordUndo) {
      db.spotlightByEvent[party.id] = { submissionId: target.id, timestamp: Date.now() };
    }

    commitMutation(party.id);
    if (recordUndo) {
      broadcastEventToParty('PHOTO_SPOTLIGHT', party.id, target);
    }
    broadcastEventToParty('SFX', party.id, 'flash');
    res.json({ ok: true, submission: target, revision: db.revision });
  });

  app.post('/api/submissions/:id/star', (req, res) => {
    const target = db.submissions.find((s) => s.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Submission not found' });
      return;
    }
    target.isStarred = !target.isStarred;
    commitMutation(target.eventId);
    broadcastEventToParty('SFX', target.eventId, 'goldChime');
    res.json({ ok: true, submission: target, revision: db.revision });
  });

  app.patch('/api/submissions/:id', (req, res) => {
    const target = db.submissions.find((s) => s.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Submission not found' });
      return;
    }
    if (typeof req.body?.firstName === 'string') {
      target.firstName = sanitizeShortText(req.body.firstName, 32, target.firstName);
    }
    if (typeof req.body?.message === 'string') {
      target.message = sanitizeShortText(req.body.message, 160, target.message);
    }
    if (typeof req.body?.displayTitle === 'string') {
      target.displayTitle = sanitizeShortText(req.body.displayTitle, 40, target.displayTitle);
    }
    commitMutation(target.eventId);
    res.json({ ok: true, submission: target, revision: db.revision });
  });

  app.delete('/api/submissions/:id', (req, res) => {
    const target = db.submissions.find((s) => s.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Submission not found' });
      return;
    }
    const partyId = target.eventId;
    db.submissions = db.submissions.filter((s) => s.id !== target.id);
    if (db.featuredByEvent[partyId] === target.id) {
      const remaining = db.submissions.find(
        (s) => s.eventId === partyId && s.moderationStatus === 'APPROVED'
      );
      db.featuredByEvent[partyId] = remaining?.id || '';
    }
    if (db.spotlightByEvent[partyId]?.submissionId === target.id) {
      db.spotlightByEvent[partyId] = null;
    }
    commitMutation(partyId);
    res.json({ ok: true, revision: db.revision });
  });

  app.post('/api/submissions/:id/report', (req, res) => {
    const target = db.submissions.find((s) => s.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Submission not found' });
      return;
    }
    const report: ContentReport = {
      id: `rep-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      submissionId: target.id,
      reason: sanitizeShortText(req.body?.reason, 200, 'Reported by guest'),
      reportedAt: Date.now(),
      status: 'PENDING',
    };
    db.reports = [report, ...db.reports];
    target.reported = true;
    commitMutation(target.eventId);
    res.json({ ok: true, report, revision: db.revision });
  });

  app.post('/api/parties/:partyId/undo', (req, res) => {
    const party = resolveParty(req.params.partyId);
    const undo = db.lastUndoByEvent[party.id];
    if (!undo) {
      res.json({ ok: false, revision: db.revision });
      return;
    }
    const sub = db.submissions.find((s) => s.id === undo.submissionId);
    if (sub) {
      sub.moderationStatus = undo.prevStatus;
    }
    if (undo.prevFeaturedId && db.featuredByEvent[party.id] === undo.submissionId) {
      db.featuredByEvent[party.id] = undo.prevFeaturedId;
    }
    db.lastUndoByEvent[party.id] = null;
    commitMutation(party.id);
    res.json({ ok: true, revision: db.revision });
  });

  app.post('/api/parties/:partyId/reactions', (req, res) => {
    const party = resolveParty(req.params.partyId);
    const type = (req.body?.type || 'clap') as ReactionType;
    const submissionId = typeof req.body?.submissionId === 'string' ? req.body.submissionId : db.featuredByEvent[party.id];
    const senderName = sanitizeShortText(req.body?.senderName, 32) || undefined;

    const target = db.submissions.find((s) => s.id === submissionId);
    if (target) {
      target.reactionCount = {
        ...target.reactionCount,
        [type]: (target.reactionCount[type] || 0) + 1,
      };
    }
    party.metrics.totalReactions += 1;

    const reactionEvent: CrowdReactionEvent = {
      id: `rx-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      type,
      submissionId,
      timestamp: Date.now(),
      senderName,
    };

    commitMutation(party.id);
    broadcastEventToParty('REACTION', party.id, reactionEvent);
    res.json({ ok: true, reactionEvent, revision: db.revision });
  });

  app.post('/api/parties/:partyId/host-moment', (req, res) => {
    const party = resolveParty(req.params.partyId);
    if (req.body?.clear) {
      party.activeHostMoment = undefined;
      commitMutation(party.id);
      res.json({ ok: true, revision: db.revision });
      return;
    }

    const type = req.body?.type as HostMomentType;
    const defaultData: Record<HostMomentType, { headline: string; subline: string; sound: string }> = {
      'Make Some Noise': { headline: 'MAKE SOME NOISE SOHO!', subline: 'RAISE YOUR GLASSES & SCREAM FOR THE STAGE', sound: 'airhorn' },
      'Birthday Shot': { headline: 'BIRTHDAY SHOT TIME! 🍸', subline: 'TEQUILA ON DECK FOR OUR BIRTHDAY STARS', sound: 'fanfare' },
      'Last Song': { headline: 'LAST SONG OF THE NIGHT! 👑', subline: 'EVERYBODY ON THEIR FEET — MAKE IT COUNT!', sound: 'cheer' },
      '30 Minutes Left': { headline: '30 MINUTES REMAINING ⚡', subline: 'FINAL CALL FOR BIG SCREEN SHOUTOUTS & TRACKS', sound: 'goldChime' },
      'One More Song': { headline: 'ONE MORE SONG! ONE MORE SONG!', subline: 'THE SOHO CROWD HAS SPOKEN — ENCORE TIME!', sound: 'applause' },
      'Cheers Soho': { headline: 'CHEERS TO LONDON KARAOKE CLUB! 🥂', subline: 'THANK YOU FOR SINGING YOUR HEARTS OUT', sound: 'goldChime' },
      'Star of the Night': { headline: 'STAR OF THE NIGHT REVEAL ⭐', subline: 'HONOURING SOHO’S GREATEST VOCALIST TONIGHT', sound: 'fanfare' },
    };
    const info = defaultData[type] || { headline: String(type || 'LIVE MOMENT'), subline: 'LONDON KARAOKE CLUB SOHO', sound: 'fanfare' };

    party.activeHostMoment = {
      type,
      headline: sanitizeShortText(req.body?.headline, 120) || info.headline,
      subline: sanitizeShortText(req.body?.subline, 160) || info.subline,
      soundEffect: info.sound,
      active: true,
      timestamp: Date.now(),
    };

    commitMutation(party.id);
    broadcastEventToParty('SFX', party.id, info.sound);
    res.json({ ok: true, revision: db.revision });
  });

  app.post('/api/parties/:partyId/star-of-night', (req, res) => {
    const party = resolveParty(req.params.partyId);
    if (req.body?.reset) {
      party.starOfNight = {
        ...party.starOfNight,
        status: 'IDLE',
        currentWinner: undefined,
        nextRevealTime: Date.now() + 1000 * 60 * 25,
      };
      db.sceneByEvent[party.id] = 'SPOTLIGHT';
      commitMutation(party.id);
      res.json({ ok: true, revision: db.revision });
      return;
    }

    const partyApproved = db.submissions.filter(
      (s) => s.eventId === party.id && s.moderationStatus === 'APPROVED'
    );
    const targetId = typeof req.body?.targetSubmissionId === 'string' ? req.body.targetSubmissionId : '';
    const winner =
      partyApproved.find((s) => s.id === targetId) ||
      partyApproved.find((s) => s.isStarred) ||
      partyApproved[0];

    if (!winner) {
      res.status(400).json({ error: 'No approved submissions available for Star of the Night' });
      return;
    }

    party.starOfNight = {
      ...party.starOfNight,
      status: 'REVEALING',
      currentWinner: winner,
    };
    party.metrics.starRounds += 1;
    db.sceneByEvent[party.id] = 'STAR_OF_NIGHT';
    db.featuredByEvent[party.id] = winner.id;

    commitMutation(party.id);
    broadcastEventToParty('SFX', party.id, 'fanfare');
    res.json({ ok: true, winner, revision: db.revision });
  });

  app.post('/api/parties/:partyId/quick-announcement', (req, res) => {
    const party = resolveParty(req.params.partyId);
    party.quickAnnouncement = {
      title: sanitizeShortText(req.body?.title, 100, 'SOHO LIVE'),
      subtitle: sanitizeShortText(req.body?.subtitle, 140, 'LONDON KARAOKE CLUB SOHO'),
      active: true,
      expiresAt: Date.now() + 12000,
    };
    db.sceneByEvent[party.id] = 'QUICK_ANNOUNCEMENT';
    commitMutation(party.id);
    broadcastEventToParty('SFX', party.id, 'flash');
    res.json({ ok: true, revision: db.revision });
  });

  app.post('/api/parties/:partyId/now-singing', (req, res) => {
    const party = resolveParty(req.params.partyId);
    const active = Boolean(req.body?.active);
    party.karaokeNowSinging = {
      singerName: sanitizeShortText(req.body?.singerName, 60, 'Maddie & Sophie'),
      songTitle: sanitizeShortText(req.body?.songTitle, 80, 'Valerie'),
      artist: sanitizeShortText(req.body?.artist, 60, 'Amy Winehouse'),
      songNumber: 'Track #402',
      active,
      photoUrl: party.karaokeNowSinging?.photoUrl,
    };
    db.sceneByEvent[party.id] = active ? 'NOW_SINGING' : 'SPOTLIGHT';
    commitMutation(party.id);
    broadcastEventToParty('SFX', party.id, 'flash');
    res.json({ ok: true, revision: db.revision });
  });

  app.post('/api/parties/:partyId/scene', (req, res) => {
    const party = resolveParty(req.params.partyId);
    const scene = req.body?.scene as DisplayScene;
    if (!scene) {
      res.status(400).json({ error: 'scene required' });
      return;
    }
    db.sceneByEvent[party.id] = scene;
    party.partyEnded = scene === 'CLOSING_TIME';
    commitMutation(party.id);
    res.json({ ok: true, scene, revision: db.revision });
  });

  app.post('/api/parties/:partyId/status', (req, res) => {
    const party = resolveParty(req.params.partyId);
    const ended = Boolean(req.body?.partyEnded);
    party.partyEnded = ended;
    db.sceneByEvent[party.id] = ended ? 'CLOSING_TIME' : 'SPOTLIGHT';
    commitMutation(party.id);
    res.json({ ok: true, partyEnded: ended, revision: db.revision });
  });

  app.patch('/api/parties/:partyId/tv-wall', (req, res) => {
    const party = resolveParty(req.params.partyId);
    const partial = (req.body || {}) as Partial<TVWallSettings>;
    party.settings.tvWall = {
      ...DEFAULT_TV_WALL,
      ...(party.settings.tvWall || {}),
      ...partial,
    };
    commitMutation(party.id);
    res.json({ ok: true, tvWall: party.settings.tvWall, revision: db.revision });
  });

  app.patch('/api/parties/:partyId/background', (req, res) => {
    const party = resolveParty(req.params.partyId);
    if (typeof req.body?.mode === 'string') {
      party.backgroundMode = req.body.mode as SingShotEvent['backgroundMode'];
    }
    commitMutation(party.id);
    res.json({ ok: true, revision: db.revision });
  });

  app.patch('/api/parties/:partyId', (req, res) => {
    const party = resolveParty(req.params.partyId);
    const body = req.body || {};
    if (typeof body.name === 'string' && body.name.trim()) {
      party.name = sanitizeShortText(body.name, 90, party.name);
      if (!body.slug) {
        // Keep slug stable unless explicitly updated so QR links remain resilient, or update if requested
      }
    }
    if (typeof body.slug === 'string' && body.slug.trim()) {
      party.slug = sanitizeShortText(body.slug, 60)
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/^-|-$/g, '') || party.slug;
    }
    if (typeof body.guestOfHonour === 'string') {
      party.guestOfHonour = sanitizeShortText(body.guestOfHonour, 50) || undefined;
    }
    if (typeof body.roomName === 'string') {
      party.roomName = sanitizeShortText(body.roomName, 60) || undefined;
    }
    if (Array.isArray(body.tickerMessages)) {
      party.tickerMessages = body.tickerMessages
        .filter((m: unknown) => typeof m === 'string')
        .map((m: string) => m.slice(0, 180));
    }
    commitMutation(party.id);
    res.json({ ok: true, event: party, revision: db.revision });
  });

  app.post('/api/parties', (req, res) => {
    const body = req.body || {};
    const name = sanitizeShortText(body.name, 90);
    if (!name) {
      res.status(400).json({ error: 'Party name is required' });
      return;
    }
    const baseSlug = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'soho-party';
    const uniqueSlug = db.events.some((e) => e.slug === baseSlug)
      ? `${baseSlug}-${Date.now().toString().slice(-4)}`
      : baseSlug;

    const newParty: SingShotEvent = hydrateEvent({
      ...clone(initialEvents[0]),
      id: `event-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      slug: uniqueSlug,
      name,
      occasion: (sanitizeShortText(body.occasion, 30, 'SOHO_SATURDAY') as OccasionType) || 'SOHO_SATURDAY',
      guestOfHonour: sanitizeShortText(body.guestOfHonour, 50) || undefined,
      roomName: sanitizeShortText(body.roomName, 60) || 'Main Lounge & Stage 1',
      partyEnded: false,
      activeHostMoment: undefined,
      quickAnnouncement: undefined,
      starOfNight: {
        nextRevealTime: Date.now() + 1000 * 60 * 25,
        status: 'IDLE',
        countdownMinutes: 25,
      },
      karaokeNowSinging: {
        singerName: 'VIP Guests',
        songTitle: 'Valerie',
        artist: 'Amy Winehouse',
        active: false,
      },
      metrics: {
        qrScans: 0,
        uniqueGuests: 0,
        totalSubmissions: 0,
        approvedCount: 0,
        rejectedCount: 0,
        totalReactions: 0,
        starRounds: 0,
        avgModerationSeconds: 0,
      },
    });

    db.events = [...db.events, newParty];
    db.sceneByEvent[newParty.id] = 'STANDBY';
    if (body.activate !== false) {
      db.venue.activeEventId = newParty.id;
    }

    commitMutation(); // Broadcast to all screens so auto-following TVs switch cleanly
    res.status(201).json({ ok: true, event: newParty, revision: db.revision });
  });

  app.post('/api/parties/:partyId/spotlight', (req, res) => {
    const party = resolveParty(req.params.partyId);
    const submissionId = typeof req.body?.submissionId === 'string' ? req.body.submissionId : '';
    const target = db.submissions.find(
      (s) => s.id === submissionId && s.eventId === party.id
    );
    if (!target) {
      res.status(404).json({ error: 'Submission not found in party' });
      return;
    }
    db.spotlightByEvent[party.id] = { submissionId: target.id, timestamp: Date.now() };
    commitMutation(party.id);
    broadcastEventToParty('PHOTO_SPOTLIGHT', party.id, target);
    res.json({ ok: true, revision: db.revision });
  });

  app.post('/api/parties/:partyId/qr-scan', (req, res) => {
    const party = resolveParty(req.params.partyId);
    party.metrics.qrScans += 1;
    commitMutation(party.id);
    res.json({ ok: true, revision: db.revision });
  });

  app.post('/api/parties/:partyId/demo-guest', (req, res) => {
    const party = resolveParty(req.params.partyId);
    const names = [
      { name: 'Natasha & Liv', group: 'Soho Saturday Crew', occ: 'SOHO_SATURDAY' as OccasionType, msg: 'Living for this Soho vibe! Don’t Stop Believin’ next! 🔥', img: '/assets/party/party_karaoke_birthday_portrait_1796103104298.jpg' },
      { name: 'Kieran', group: 'Birthday Boy VIP', occ: 'BIRTHDAY' as OccasionType, msg: 'Celebrating big in London! Another round for Table 6! 🍸', img: '/assets/party/party_singer_solo_portrait_1796103104719.jpg' },
      { name: 'Zara & Maya', group: 'Karaoke Queens', occ: 'MAIN_CHARACTER' as OccasionType, msg: 'We came, we sang, we conquered London Karaoke Club! ✨👑', img: '/assets/party/party_hen_group_landscape_1796103104494.jpg' },
      { name: 'Dev Team Soho', group: 'Tech Friday', occ: 'CORPORATE' as OccasionType, msg: 'Deploy on Friday, sing Queen on Friday night! 🎤💻', img: '/assets/party/party_crew_celebration_landscape_1796103106453.jpg' },
    ];
    const pick = names[Math.floor(Math.random() * names.length)];
    const sub: Submission = {
      id: `sub-demo-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      eventId: party.id,
      sessionId: 'demo-session',
      firstName: pick.name,
      groupName: pick.group,
      message: pick.msg,
      occasion: pick.occ,
      mediaType: 'image',
      originalMediaUrl: pick.img,
      displayMediaUrl: pick.img,
      thumbnailUrl: pick.img,
      moderationStatus: 'WAITING',
      createdAt: Date.now(),
      displayTitle: pick.occ.replace('_', ' '),
      isStarred: false,
      reactionCount: { clap: 0, sing: 0, hype: 0, love: 0, shout: 0 },
      aiSafetyScore: {
        isSafe: true,
        confidence: 0.99,
        status: 'Safe',
        reason: 'Simulated demo guest submission (Pre-screened Safe)',
      },
    };
    db.submissions = [sub, ...db.submissions];
    party.metrics.totalSubmissions += 1;
    commitMutation(party.id);
    broadcastEventToParty('NEW_SUBMISSION', party.id, sub);
    broadcastEventToParty('SFX', party.id, 'tap');
    res.status(201).json({ ok: true, submission: sub, revision: db.revision });
  });

  app.post('/api/venue/active-party', (req, res) => {
    const eventId = sanitizeShortText(req.body?.eventId, 80);
    const target = db.events.find(
      (e) => e.id === eventId || e.slug === eventId
    );
    if (!target) {
      res.status(404).json({ error: 'Party not found' });
      return;
    }
    db.venue.activeEventId = target.id;
    commitMutation(); // Broadcast across all connected auto-following screens
    res.json({ ok: true, activeEventId: target.id, revision: db.revision });
  });

  app.patch('/api/venue', (req, res) => {
    const body = req.body || {};
    if (typeof body.name === 'string' && body.name.trim()) {
      db.venue.name = sanitizeShortText(body.name, 60, db.venue.name);
      db.venue.brandName = sanitizeShortText(body.brandName, 80) || `${db.venue.name} ${db.venue.area || 'Soho'}`;
    }
    if (typeof body.logoText === 'string' && body.logoText.trim()) {
      db.venue.logoText = sanitizeShortText(body.logoText, 8, db.venue.logoText).toUpperCase();
    }
    if (typeof body.primaryColor === 'string' && /^#[0-9A-Fa-f]{6}$/.test(body.primaryColor.trim())) {
      db.venue.primaryColor = body.primaryColor.trim().toUpperCase();
    }
    commitMutation();
    res.json({ ok: true, venue: db.venue, revision: db.revision });
  });

  app.post('/api/sfx', (req, res) => {
    const party = resolveParty(req.body?.partyId);
    const sound = sanitizeShortText(req.body?.sound, 20, 'tap');
    broadcastEventToParty('SFX', party.id, sound);
    res.json({ ok: true });
  });

  app.post('/api/reset', (_req, res) => {
    const prevRevision = db.revision;
    db = createInitialDatabase();
    db.revision = prevRevision + 1;
    persistDatabase();
    broadcastSnapshot();
    res.json({ ok: true, revision: db.revision });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/ws', `http://${req.headers.host || 'localhost'}`);
    const screenId = sanitizeShortText(url.searchParams.get('screenId'), 80) || `ws-${crypto.randomBytes(4).toString('hex')}`;
    const partyTarget = sanitizeShortText(url.searchParams.get('partyId'), 80) || '__active__';
    const displayMode = sanitizeShortText(url.searchParams.get('mode'), 30) || 'wall';
    const name = sanitizeShortText(url.searchParams.get('name'), 60) || undefined;
    const role = (sanitizeShortText(url.searchParams.get('role'), 20) || undefined) as 'tv' | 'controller' | 'guest' | undefined;
    const appVersion = sanitizeShortText(url.searchParams.get('appVersion'), 20) || APP_VERSION;

    const meta: WSClientMeta = {
      ws,
      screenId,
      partyTarget,
      isAlive: true,
      role: role || (displayMode === 'wall' || displayMode === 'tv' || displayMode === 'split' ? 'tv' : 'controller'),
      displayMode,
    };

    // Replace any previous stale socket for the exact same screenId
    for (const existing of wsClients) {
      if (existing.screenId === screenId && existing.ws !== ws) {
        wsClients.delete(existing);
        try {
          existing.ws.terminate();
        } catch {
          // ignore
        }
      }
    }

    wsClients.add(meta);
    upsertScreenRecord({
      screenId,
      name,
      partyTarget,
      displayMode,
      role: meta.role,
      appVersion,
      transport: 'websocket',
      userAgent: req.headers['user-agent'],
    });

    // Send immediate authoritative snapshot on connect
    const initialSnapshot = buildSnapshot(partyTarget, screenId);
    ws.send(JSON.stringify({ type: 'STATE_SNAPSHOT', payload: initialSnapshot }));
    broadcastScreensUpdate(true);

    ws.on('pong', () => {
      meta.isAlive = true;
      const rec = screenRegistry.get(screenId);
      if (rec) rec.lastHeartbeat = Date.now();
    });

    ws.on('message', (raw) => {
      try {
        const parsed = JSON.parse(raw.toString());
        if (parsed?.type === 'HEARTBEAT') {
          meta.isAlive = true;
          if (typeof parsed.partyId === 'string') meta.partyTarget = parsed.partyId;
          if (typeof parsed.displayMode === 'string') meta.displayMode = parsed.displayMode;
          upsertScreenRecord({
            screenId,
            name: typeof parsed.name === 'string' ? parsed.name : undefined,
            partyTarget: meta.partyTarget,
            displayMode: meta.displayMode,
            role: parsed.role,
            lastSyncAt: typeof parsed.lastSyncAt === 'number' ? parsed.lastSyncAt : undefined,
            appVersion: typeof parsed.appVersion === 'string' ? parsed.appVersion : undefined,
            transport: 'websocket',
          });
          broadcastScreensUpdate();
        } else if (parsed?.type === 'REQUEST_SYNC') {
          const snap = buildSnapshot(meta.partyTarget, screenId);
          ws.send(JSON.stringify({ type: 'STATE_SNAPSHOT', payload: snap }));
        }
      } catch {
        // ignore malformed frames
      }
    });

    ws.on('close', () => {
      wsClients.delete(meta);
      broadcastScreensUpdate(true);
    });

    ws.on('error', () => {
      wsClients.delete(meta);
      broadcastScreensUpdate(true);
    });
  });

  // Periodic WebSocket liveness sweep & transient moment auto-expiry
  const sweepInterval = setInterval(() => {
    for (const client of wsClients) {
      if (!client.isAlive) {
        wsClients.delete(client);
        try {
          client.ws.terminate();
        } catch {
          // ignore
        }
        continue;
      }
      client.isAlive = false;
      try {
        client.ws.ping();
      } catch {
        wsClients.delete(client);
      }
    }

    // Check transient host moments / quick announcements on active events
    let expiredAny = false;
    for (const ev of db.events) {
      if (expireTransientMomentsForEvent(ev)) {
        expiredAny = true;
      }
    }
    if (expiredAny) {
      commitMutation();
    }
  }, 10000);

  wss.on('close', () => clearInterval(sweepInterval));

  // Mount Vite middleware in dev, or static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/ws')) {
        next();
        return;
      }
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`SingShot real-time sync server listening on http://0.0.0.0:${PORT} (v${APP_VERSION})`);
  });
}

startServer();
