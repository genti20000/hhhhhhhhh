import { useEffect, useMemo, useState } from 'react';
import {
  SingShotEvent,
  Submission,
  Venue,
  DisplayScreen,
  DisplayScene,
  CrowdReactionEvent,
  OccasionType,
  HostMomentType,
  ReactionType,
  ContentReport,
  TVWallSettings,
  ConnectedScreen,
  SyncConnectionStatus,
  SyncTransport,
  PartyStateSnapshot,
  ServerCommand,
} from '../types';
import { initialEvents, initialSubmissions, initialVenue, initialDisplays } from './mockData';
import { PARTY_ASSETS } from './localPartyAssets';
import { playSoundEffect } from '../utils/soundEffects';
import { applyThemeToDOM, generateClubInitials } from '../utils/theme';
import { APP_VERSION } from '../constants/version';

export const DEFAULT_TV_WALL_SETTINGS: TVWallSettings = {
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
  timestamp: number;
}

function hydrateEventDefaults(ev: SingShotEvent): SingShotEvent {
  return {
    ...ev,
    settings: {
      ...initialEvents[0].settings,
      ...(ev.settings || {}),
      tvWall: {
        ...DEFAULT_TV_WALL_SETTINGS,
        ...(ev.settings?.tvWall || {}),
      },
    },
  };
}

function getOrCreateScreenId(): string {
  if (typeof window === 'undefined') return 'ssr-screen';
  try {
    const key = 'singshot_tab_screen_id_v1';
    const existing = window.sessionStorage.getItem(key);
    if (existing) return existing;
    const created = `scr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    window.sessionStorage.setItem(key, created);
    return created;
  } catch {
    return `scr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  }
}

function resolvePartyTargetFromUrl(): string {
  if (typeof window === 'undefined') return '__active__';
  try {
    const params = new URLSearchParams(window.location.search);
    const explicit = params.get('party') || params.get('event');
    if (explicit && explicit.trim()) return explicit.trim();
  } catch {
    // ignore
  }
  return '__active__';
}

function resolveInitialDisplayModeFromUrl(): {
  displayMode: string;
  role: 'tv' | 'controller' | 'guest';
} {
  if (typeof window === 'undefined') return { displayMode: 'wall', role: 'tv' };
  const pathname = window.location.pathname.toLowerCase();
  const params = new URLSearchParams(window.location.search);
  const urlMode = params.get('mode');
  if (urlMode === 'wall' || params.get('obs') === 'true' || pathname.startsWith('/wall')) {
    return { displayMode: 'wall', role: 'tv' };
  }
  if (urlMode === 'tv') return { displayMode: 'tv', role: 'tv' };
  if (urlMode === 'guest') return { displayMode: 'guest', role: 'guest' };
  if (urlMode === 'host') return { displayMode: 'host', role: 'controller' };
  if (urlMode === 'moderator') return { displayMode: 'moderator', role: 'controller' };
  if (urlMode === 'admin') return { displayMode: 'admin', role: 'controller' };
  return { displayMode: 'split', role: 'tv' };
}

// Authoritative state mirror (populated by shared backend via WebSocket & HTTP)
let currentVenue: Venue = { ...initialVenue };
applyThemeToDOM(currentVenue.primaryColor);
let currentEvents: SingShotEvent[] = initialEvents.map(hydrateEventDefaults);
let currentEvent: SingShotEvent = hydrateEventDefaults(initialEvents[0]);
let currentSubmissions: Submission[] = [];
let currentFeaturedId = '';
let currentScene: DisplayScene = 'SPOTLIGHT';
let currentReports: ContentReport[] = [];
let currentConnectedScreens: ConnectedScreen[] = [];
let lastModerationAction: UndoAction | null = null;

// Sync engine telemetry
const myScreenId = getOrCreateScreenId();
let subscribedPartyTarget = resolvePartyTargetFromUrl();
const initialContext = resolveInitialDisplayModeFromUrl();
let myDisplayMode = initialContext.displayMode;
let myRole: 'tv' | 'controller' | 'guest' = initialContext.role;
let myScreenName: string | undefined = undefined;
let hasHydrated = false;
let currentRevision = 0;
let lastSyncAt = 0;
let syncStatus: SyncConnectionStatus = 'reconnecting';
let syncTransport: SyncTransport = 'offline';
let serverAppVersion = APP_VERSION;
let lastAppliedSpotlightKey = '';

const listeners = new Set<() => void>();
const reactionListeners = new Set<(reaction: CrowdReactionEvent) => void>();
const newSubmissionListeners = new Set<(submission: Submission) => void>();
const photoSpotlightListeners = new Set<(submission: Submission) => void>();

function notifyAll() {
  listeners.forEach((cb) => cb());
}

// ============================================================================
// REAL-TIME SYNC ENGINE (WebSocket + 3-Second Fallback Polling + Reconnection)
// ============================================================================
let ws: WebSocket | null = null;
let wsReconnectTimer: ReturnType<typeof setTimeout> | null = null;
let wsReconnectAttempt = 0;
let syncEngineStarted = false;
let fallbackPollInterval: ReturnType<typeof setInterval> | null = null;
let heartbeatInterval: ReturnType<typeof setInterval> | null = null;
let isFetchingState = false;
const executedCommandIds = new Set<string>();

function handleServerCommand(cmd: ServerCommand) {
  if (!cmd || executedCommandIds.has(cmd.id)) return;
  if (cmd.targetScreenId !== 'ALL' && cmd.targetScreenId !== myScreenId) return;
  executedCommandIds.add(cmd.id);

  if (cmd.command === 'FORCE_RESYNC') {
    void fetchAuthoritativeState(true);
  } else if (cmd.command === 'REMOTE_RELOAD') {
    if (typeof window !== 'undefined') {
      const cacheStorage = (window as Window & { caches?: CacheStorage }).caches;
      if (cacheStorage) {
        cacheStorage
          .keys()
          .then((keys) => Promise.all(keys.map((k) => cacheStorage.delete(k))))
          .catch(() => {})
          .finally(() => window.location.reload());
      } else {
        window.location.reload();
      }
    }
  }
}

function applyServerSnapshot(snapshot: PartyStateSnapshot, forceApply = false) {
  if (!snapshot) return;
  if (!forceApply && hasHydrated && snapshot.revision < currentRevision) {
    return;
  }

  const prevEventId = currentEvent.id;
  currentRevision = snapshot.revision;
  hasHydrated = true;
  lastSyncAt = Date.now();
  serverAppVersion = snapshot.appVersion || APP_VERSION;

  currentVenue = snapshot.venue;
  currentEvents = (snapshot.events || []).map(hydrateEventDefaults);
  currentEvent = hydrateEventDefaults(snapshot.activeEvent);
  currentSubmissions = Array.isArray(snapshot.submissions) ? snapshot.submissions : [];
  currentFeaturedId = snapshot.featuredId || '';
  currentScene = snapshot.activeScene || 'SPOTLIGHT';
  currentReports = Array.isArray(snapshot.reports) ? snapshot.reports : [];
  currentConnectedScreens = Array.isArray(snapshot.connectedScreens)
    ? snapshot.connectedScreens
    : [];

  applyThemeToDOM(currentVenue.primaryColor);

  // Trigger 5s photo spotlight on newly arriving spotlight events across devices
  if (snapshot.spotlightArrival) {
    const key = `${snapshot.spotlightArrival.submissionId}:${snapshot.spotlightArrival.timestamp}`;
    const ageMs = (snapshot.serverTime || Date.now()) - snapshot.spotlightArrival.timestamp;
    if (key !== lastAppliedSpotlightKey) {
      lastAppliedSpotlightKey = key;
      // Only trigger if fresh (< 7s old) and not merely initial hydration of an older event
      if (ageMs >= -2000 && ageMs < 7000 && prevEventId === currentEvent.id) {
        const sub = currentSubmissions.find((s) => s.id === snapshot.spotlightArrival?.submissionId);
        if (sub && sub.moderationStatus === 'APPROVED') {
          photoSpotlightListeners.forEach((cb) => cb(sub));
        }
      }
    }
  }

  if (Array.isArray(snapshot.pendingCommands)) {
    snapshot.pendingCommands.forEach(handleServerCommand);
  }

  notifyAll();
}

async function fetchAuthoritativeState(forceFull = false): Promise<void> {
  if (typeof window === 'undefined' || isFetchingState) return;
  isFetchingState = true;
  try {
    const qs = new URLSearchParams({
      partyId: subscribedPartyTarget,
      screenId: myScreenId,
      mode: myDisplayMode,
      role: myRole,
      appVersion: APP_VERSION,
      lastSyncAt: String(lastSyncAt || Date.now()),
    });
    if (myScreenName) qs.set('name', myScreenName);
    if (!forceFull && hasHydrated && currentRevision > 0) {
      qs.set('sinceRevision', String(currentRevision));
    }

    const res = await fetch(`/api/state?${qs.toString()}`, {
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();

    if (data?.unchanged) {
      lastSyncAt = Date.now();
      if (Array.isArray(data.connectedScreens)) {
        currentConnectedScreens = data.connectedScreens;
        notifyAll();
      }
      if (ws?.readyState !== WebSocket.OPEN) {
        syncStatus = 'polling';
        syncTransport = 'polling';
      }
    } else {
      if (ws?.readyState !== WebSocket.OPEN) {
        syncStatus = 'polling';
        syncTransport = 'polling';
      }
      applyServerSnapshot(data as PartyStateSnapshot, forceFull);
    }
  } catch {
    if (ws?.readyState !== WebSocket.OPEN) {
      syncStatus = typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'reconnecting';
      syncTransport = 'offline';
      notifyAll();
    }
  } finally {
    isFetchingState = false;
  }
}

function sendWSHeartbeat() {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(
      JSON.stringify({
        type: 'HEARTBEAT',
        screenId: myScreenId,
        name: myScreenName,
        partyId: subscribedPartyTarget,
        displayMode: myDisplayMode,
        role: myRole,
        lastSyncAt,
        appVersion: APP_VERSION,
      })
    );
  }
}

function scheduleWSReconnect() {
  if (typeof window === 'undefined' || wsReconnectTimer) return;
  const base = Math.min(10000, 1000 * Math.pow(1.6, wsReconnectAttempt));
  const jitter = Math.floor(Math.random() * 400);
  wsReconnectAttempt += 1;
  wsReconnectTimer = setTimeout(() => {
    wsReconnectTimer = null;
    connectWebSocket();
  }, base + jitter);
}

function connectWebSocket() {
  if (typeof window === 'undefined') return;
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return;
  }

  try {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const qs = new URLSearchParams({
      screenId: myScreenId,
      partyId: subscribedPartyTarget,
      mode: myDisplayMode,
      role: myRole,
      appVersion: APP_VERSION,
    });
    if (myScreenName) qs.set('name', myScreenName);

    const socket = new WebSocket(`${proto}//${window.location.host}/ws?${qs.toString()}`);
    ws = socket;

    socket.onopen = () => {
      if (ws !== socket) return;
      wsReconnectAttempt = 0;
      syncStatus = 'connected';
      syncTransport = 'websocket';
      sendWSHeartbeat();
      notifyAll();
    };

    socket.onmessage = (msg) => {
      if (ws !== socket) return;
      try {
        const parsed = JSON.parse(msg.data);
        if (parsed.type === 'STATE_SNAPSHOT' && parsed.payload) {
          syncStatus = 'connected';
          syncTransport = 'websocket';
          applyServerSnapshot(parsed.payload as PartyStateSnapshot, true);
        } else if (parsed.type === 'SCREENS_UPDATE' && Array.isArray(parsed.payload)) {
          currentConnectedScreens = parsed.payload;
          notifyAll();
        } else if (parsed.type === 'NEW_SUBMISSION' && parsed.payload) {
          newSubmissionListeners.forEach((cb) => cb(parsed.payload as Submission));
        } else if (parsed.type === 'PHOTO_SPOTLIGHT' && parsed.payload) {
          photoSpotlightListeners.forEach((cb) => cb(parsed.payload as Submission));
        } else if (parsed.type === 'REACTION' && parsed.payload) {
          reactionListeners.forEach((cb) => cb(parsed.payload as CrowdReactionEvent));
        } else if (parsed.type === 'SFX' && typeof parsed.payload === 'string') {
          playSoundEffect(parsed.payload as Parameters<typeof playSoundEffect>[0]);
        } else if (parsed.type === 'ADMIN_COMMAND' && parsed.payload) {
          handleServerCommand(parsed.payload as ServerCommand);
        }
      } catch {
        // ignore malformed WS frame
      }
    };

    socket.onclose = () => {
      if (ws === socket) {
        ws = null;
      }
      syncStatus = typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'polling';
      syncTransport = syncStatus === 'offline' ? 'offline' : 'polling';
      notifyAll();
      scheduleWSReconnect();
    };

    socket.onerror = () => {
      // onclose handles cleanup and reconnect
    };
  } catch {
    syncStatus = 'polling';
    syncTransport = 'polling';
    scheduleWSReconnect();
  }
}

function startSyncEngine() {
  if (typeof window === 'undefined' || syncEngineStarted) return;
  syncEngineStarted = true;

  // 1. Fetch immediate authoritative snapshot + open WebSocket
  void fetchAuthoritativeState(true);
  connectWebSocket();

  // 2. Fallback polling every 3 seconds if WebSocket is not OPEN (and quiet safety check every 15s even when OPEN)
  let pollCounter = 0;
  fallbackPollInterval = setInterval(() => {
    pollCounter += 1;
    const isWsOpen = ws && ws.readyState === WebSocket.OPEN;
    if (!isWsOpen) {
      void fetchAuthoritativeState(false);
    } else if (pollCounter % 5 === 0) {
      // Every 15s check revision alignment silently
      void fetchAuthoritativeState(false);
    }
  }, 3000);

  // 3. Regular 5-second heartbeat so Admin diagnostics sees live online status & lastSyncAt
  heartbeatInterval = setInterval(() => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      sendWSHeartbeat();
    } else {
      void fetch('/api/screens/heartbeat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          screenId: myScreenId,
          name: myScreenName,
          partyId: subscribedPartyTarget,
          displayMode: myDisplayMode,
          role: myRole,
          lastSyncAt,
          appVersion: APP_VERSION,
          transport: 'polling',
        }),
      }).catch(() => {});
    }
  }, 5000);

  // 4. Automatic reconnection & state recovery on network restore / tab wake / URL change
  window.addEventListener('online', () => {
    wsReconnectAttempt = 0;
    connectWebSocket();
    void fetchAuthoritativeState(true);
  });

  window.addEventListener('offline', () => {
    syncStatus = 'offline';
    syncTransport = 'offline';
    notifyAll();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        wsReconnectAttempt = 0;
        connectWebSocket();
      }
      void fetchAuthoritativeState(true);
    }
  });

  window.addEventListener('popstate', () => {
    const nextParty = resolvePartyTargetFromUrl();
    if (nextParty !== subscribedPartyTarget) {
      store.setPartyTarget(nextParty);
    }
  });
}

async function apiMutate(
  url: string,
  method: 'POST' | 'PATCH' | 'DELETE',
  body?: unknown
): Promise<any> {
  try {
    const res = await fetch(url, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json?.error || `HTTP ${res.status}`);
    }
    // If WebSocket isn't connected, pull the latest snapshot right after mutating
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      void fetchAuthoritativeState(true);
    }
    return json;
  } catch (err) {
    console.error(`Sync mutation failed [${method} ${url}]:`, err);
    void fetchAuthoritativeState(true);
    return null;
  }
}

// Start engine automatically in browser contexts
if (typeof window !== 'undefined') {
  startSyncEngine();
}

export const store = {
  getVenue(): Venue {
    return currentVenue;
  },

  getEvent(): SingShotEvent {
    return currentEvent;
  },

  getEvents(): SingShotEvent[] {
    return currentEvents;
  },

  getSubmissions(): Submission[] {
    return currentSubmissions;
  },

  getDisplays(): DisplayScreen[] {
    // Map live connected TV screens cleanly alongside venue displays fallback
    const liveTvs = currentConnectedScreens.filter((s) => s.role === 'tv');
    if (liveTvs.length > 0) {
      return liveTvs.map((s) => ({
        id: s.screenId,
        name: s.name,
        venueId: currentVenue.id,
        location: `${s.partySlug} · ${s.displayMode.toUpperCase()}`,
        status: s.status,
        lastHeartbeat: s.lastHeartbeat,
        resolution: '1920x1080 (16:9 Full HD)',
        currentScene,
      }));
    }
    return initialDisplays;
  },

  getConnectedScreens(): ConnectedScreen[] {
    return currentConnectedScreens;
  },

  getSyncTelemetry() {
    return {
      screenId: myScreenId,
      partyTarget: subscribedPartyTarget,
      resolvedPartyId: currentEvent.id,
      displayMode: myDisplayMode,
      role: myRole,
      syncStatus,
      transport: syncTransport,
      revision: currentRevision,
      lastSyncAt,
      hasHydrated,
      appVersion: serverAppVersion,
    };
  },

  getFeaturedId(): string {
    return currentFeaturedId;
  },

  getFeaturedSubmission(): Submission | undefined {
    return (
      currentSubmissions.find((s) => s.id === currentFeaturedId && s.moderationStatus === 'APPROVED') ||
      currentSubmissions.find((s) => s.moderationStatus === 'APPROVED')
    );
  },

  getActiveScene(): DisplayScene {
    return currentScene;
  },

  getReports(): ContentReport[] {
    return currentReports;
  },

  getLastModerationAction(): UndoAction | null {
    return lastModerationAction;
  },

  registerScreenContext(ctx: {
    displayMode: string;
    role?: 'tv' | 'controller' | 'guest';
    name?: string;
  }) {
    const nextRole =
      ctx.role ||
      (ctx.displayMode === 'wall' || ctx.displayMode === 'tv' || ctx.displayMode === 'split'
        ? 'tv'
        : ctx.displayMode === 'guest'
        ? 'guest'
        : 'controller');

    const changed =
      ctx.displayMode !== myDisplayMode ||
      nextRole !== myRole ||
      (ctx.name !== undefined && ctx.name !== myScreenName);

    myDisplayMode = ctx.displayMode;
    myRole = nextRole;
    if (ctx.name !== undefined) myScreenName = ctx.name;

    if (changed) {
      sendWSHeartbeat();
    }
  },

  setPartyTarget(partyTarget: string) {
    const normalized = partyTarget?.trim() || '__active__';
    if (normalized === subscribedPartyTarget) return;
    subscribedPartyTarget = normalized;
    lastAppliedSpotlightKey = '';
    if (ws && ws.readyState === WebSocket.OPEN) {
      sendWSHeartbeat();
      ws.send(JSON.stringify({ type: 'REQUEST_SYNC' }));
    }
    void fetchAuthoritativeState(true);
  },

  async forceResync(): Promise<void> {
    if (ws && ws.readyState !== WebSocket.OPEN) {
      wsReconnectAttempt = 0;
      connectWebSocket();
    }
    await fetchAuthoritativeState(true);
  },

  sendScreenCommand(screenId: string, command: 'FORCE_RESYNC' | 'REMOTE_RELOAD') {
    return apiMutate(`/api/screens/${encodeURIComponent(screenId)}/command`, 'POST', { command });
  },

  renameScreen(screenId: string, name: string) {
    return apiMutate(`/api/screens/${encodeURIComponent(screenId)}`, 'PATCH', { name });
  },

  addSubmission(
    newSub: Omit<
      Submission,
      'id' | 'createdAt' | 'reactionCount' | 'moderationStatus' | 'displayTitle' | 'isStarred'
    > & { displayTitle?: string }
  ): Submission {
    const optimistic: Submission = {
      ...newSub,
      id: `sub-pending-${Date.now()}`,
      createdAt: Date.now(),
      moderationStatus: 'WAITING',
      displayTitle: newSub.displayTitle || newSub.occasion.replace('_', ' '),
      isStarred: false,
      reactionCount: { clap: 0, sing: 0, hype: 0, love: 0, shout: 0 },
    };

    currentSubmissions = [optimistic, ...currentSubmissions];
    notifyAll();
    playSoundEffect('tap');

    void apiMutate(`/api/parties/${encodeURIComponent(newSub.eventId || currentEvent.id)}/submissions`, 'POST', newSub);
    return optimistic;
  },

  nextStagePhoto() {
    const approved = currentSubmissions.filter(
      (s) => s.eventId === currentEvent.id && s.moderationStatus === 'APPROVED'
    );
    if (approved.length <= 1) return;
    const currentIndex = approved.findIndex((s) => s.id === currentFeaturedId);
    const nextIndex = (currentIndex + 1) % approved.length;
    const nextSub = approved[nextIndex];
    if (nextSub) {
      this.featureNow(nextSub.id, false);
    }
  },

  prevStagePhoto() {
    const approved = currentSubmissions.filter(
      (s) => s.eventId === currentEvent.id && s.moderationStatus === 'APPROVED'
    );
    if (approved.length <= 1) return;
    const currentIndex = approved.findIndex((s) => s.id === currentFeaturedId);
    const prevIndex = (currentIndex - 1 + approved.length) % approved.length;
    const prevSub = approved[prevIndex];
    if (prevSub) {
      this.featureNow(prevSub.id, false);
    }
  },

  triggerSound(type: Parameters<typeof playSoundEffect>[0]) {
    playSoundEffect(type);
    void apiMutate('/api/sfx', 'POST', { partyId: currentEvent.id, sound: type });
  },

  approveSubmission(id: string) {
    const target = currentSubmissions.find((s) => s.id === id);
    if (!target) return;

    lastModerationAction = {
      type: 'APPROVE',
      submissionId: id,
      submissionName: target.firstName,
      prevStatus: target.moderationStatus,
      prevFeaturedId: currentFeaturedId,
      timestamp: Date.now(),
    };

    currentSubmissions = currentSubmissions.map((sub) =>
      sub.id === id ? { ...sub, moderationStatus: 'APPROVED', approvedAt: Date.now() } : sub
    );
    if (currentScene === 'STANDBY') currentScene = 'SPOTLIGHT';
    playSoundEffect('tap');
    notifyAll();

    void apiMutate(`/api/submissions/${encodeURIComponent(id)}/approve`, 'POST');
  },

  rejectSubmission(id: string, reason?: string) {
    const target = currentSubmissions.find((s) => s.id === id);
    if (!target) return;

    lastModerationAction = {
      type: 'REJECT',
      submissionId: id,
      submissionName: target.firstName,
      prevStatus: target.moderationStatus,
      prevFeaturedId: currentFeaturedId,
      timestamp: Date.now(),
    };

    currentSubmissions = currentSubmissions.map((sub) =>
      sub.id === id
        ? { ...sub, moderationStatus: 'REJECTED', moderationReason: reason || 'Not approved by host' }
        : sub
    );
    if (currentFeaturedId === id) {
      currentFeaturedId =
        currentSubmissions.find((s) => s.moderationStatus === 'APPROVED')?.id || '';
    }
    notifyAll();

    void apiMutate(`/api/submissions/${encodeURIComponent(id)}/reject`, 'POST', { reason });
  },

  featureNow(id: string, recordUndo = true) {
    const target = currentSubmissions.find((s) => s.id === id);
    if (!target) return;

    if (recordUndo) {
      lastModerationAction = {
        type: 'FEATURE',
        submissionId: id,
        submissionName: target.firstName,
        prevStatus: target.moderationStatus,
        prevFeaturedId: currentFeaturedId,
        timestamp: Date.now(),
      };
    }

    currentSubmissions = currentSubmissions.map((sub) =>
      sub.id === id ? { ...sub, moderationStatus: 'APPROVED', featuredAt: Date.now() } : sub
    );
    currentFeaturedId = id;
    currentScene = 'SPOTLIGHT';
    playSoundEffect('flash');
    notifyAll();

    void apiMutate(`/api/submissions/${encodeURIComponent(id)}/feature`, 'POST', { recordUndo });
  },

  undoLastAction() {
    if (!lastModerationAction) return;
    const { submissionId, prevStatus, prevFeaturedId } = lastModerationAction;
    currentSubmissions = currentSubmissions.map((sub) =>
      sub.id === submissionId ? { ...sub, moderationStatus: prevStatus } : sub
    );
    if (prevFeaturedId && currentFeaturedId === submissionId) {
      currentFeaturedId = prevFeaturedId;
    }
    lastModerationAction = null;
    notifyAll();

    void apiMutate(`/api/parties/${encodeURIComponent(currentEvent.id)}/undo`, 'POST');
  },

  restoreSubmission(id: string) {
    currentSubmissions = currentSubmissions.map((sub) =>
      sub.id === id ? { ...sub, moderationStatus: 'WAITING', moderationReason: undefined } : sub
    );
    notifyAll();
    void apiMutate(`/api/submissions/${encodeURIComponent(id)}/restore`, 'POST');
  },

  deleteSubmission(id: string) {
    currentSubmissions = currentSubmissions.filter((sub) => sub.id !== id);
    if (currentFeaturedId === id) {
      currentFeaturedId =
        currentSubmissions.find((s) => s.moderationStatus === 'APPROVED')?.id || '';
    }
    notifyAll();
    void apiMutate(`/api/submissions/${encodeURIComponent(id)}`, 'DELETE');
  },

  toggleStar(id: string) {
    currentSubmissions = currentSubmissions.map((sub) =>
      sub.id === id ? { ...sub, isStarred: !sub.isStarred } : sub
    );
    playSoundEffect('goldChime');
    notifyAll();
    void apiMutate(`/api/submissions/${encodeURIComponent(id)}/star`, 'POST');
  },

  updateSubmissionText(id: string, newFirstName: string, newMessage: string, newTitle?: string) {
    currentSubmissions = currentSubmissions.map((sub) =>
      sub.id === id
        ? {
            ...sub,
            firstName: newFirstName.trim(),
            message: newMessage.trim(),
            displayTitle: newTitle ? newTitle.trim() : sub.displayTitle,
          }
        : sub
    );
    notifyAll();
    void apiMutate(`/api/submissions/${encodeURIComponent(id)}`, 'PATCH', {
      firstName: newFirstName,
      message: newMessage,
      displayTitle: newTitle,
    });
  },

  reportSubmission(submissionId: string, reason: string) {
    const report: ContentReport = {
      id: `rep-${Date.now()}`,
      submissionId,
      reason,
      reportedAt: Date.now(),
      status: 'PENDING',
    };
    currentReports = [report, ...currentReports];
    currentSubmissions = currentSubmissions.map((sub) =>
      sub.id === submissionId ? { ...sub, reported: true } : sub
    );
    notifyAll();
    void apiMutate(`/api/submissions/${encodeURIComponent(submissionId)}/report`, 'POST', { reason });
  },

  addReaction(type: ReactionType, submissionId?: string, senderName?: string) {
    const targetId = submissionId || currentFeaturedId;
    if (type === 'clap' || type === 'applause') playSoundEffect('applause');
    else if (type === 'sing' || type === 'mic' || type === 'shout') playSoundEffect('cheer');
    else if (type === 'hype' || type === 'fire') playSoundEffect('airhorn');
    else if (type === 'love' || type === 'heart') playSoundEffect('goldChime');
    else playSoundEffect('tap');

    void apiMutate(`/api/parties/${encodeURIComponent(currentEvent.id)}/reactions`, 'POST', {
      type,
      submissionId: targetId,
      senderName,
    });
  },

  triggerHostMoment(type: HostMomentType, headline?: string, subline?: string) {
    void apiMutate(`/api/parties/${encodeURIComponent(currentEvent.id)}/host-moment`, 'POST', {
      type,
      headline,
      subline,
    });
  },

  clearHostMoment() {
    currentEvent = { ...currentEvent, activeHostMoment: undefined };
    notifyAll();
    void apiMutate(`/api/parties/${encodeURIComponent(currentEvent.id)}/host-moment`, 'POST', {
      clear: true,
    });
  },

  triggerStarOfNight(targetSubmissionId?: string) {
    void apiMutate(`/api/parties/${encodeURIComponent(currentEvent.id)}/star-of-night`, 'POST', {
      targetSubmissionId,
    });
  },

  resetStarOfNight() {
    currentScene = 'SPOTLIGHT';
    notifyAll();
    void apiMutate(`/api/parties/${encodeURIComponent(currentEvent.id)}/star-of-night`, 'POST', {
      reset: true,
    });
  },

  triggerQuickAnnouncement(title: string, subtitle?: string) {
    void apiMutate(`/api/parties/${encodeURIComponent(currentEvent.id)}/quick-announcement`, 'POST', {
      title,
      subtitle,
    });
  },

  setKaraokeNowSinging(active: boolean, singerName?: string, songTitle?: string, artist?: string) {
    void apiMutate(`/api/parties/${encodeURIComponent(currentEvent.id)}/now-singing`, 'POST', {
      active,
      singerName,
      songTitle,
      artist,
    });
  },

  setScene(scene: DisplayScene) {
    currentScene = scene;
    currentEvent = { ...currentEvent, partyEnded: scene === 'CLOSING_TIME' };
    notifyAll();
    void apiMutate(`/api/parties/${encodeURIComponent(currentEvent.id)}/scene`, 'POST', { scene });
  },

  setPartyEnded(ended: boolean) {
    currentEvent = { ...currentEvent, partyEnded: ended };
    currentScene = ended ? 'CLOSING_TIME' : 'SPOTLIGHT';
    notifyAll();
    void apiMutate(`/api/parties/${encodeURIComponent(currentEvent.id)}/status`, 'POST', {
      partyEnded: ended,
    });
  },

  updateTVWallSettings(partial: Partial<TVWallSettings>) {
    const existing = currentEvent.settings?.tvWall || DEFAULT_TV_WALL_SETTINGS;
    currentEvent = {
      ...currentEvent,
      settings: {
        ...currentEvent.settings,
        tvWall: { ...existing, ...partial },
      },
    };
    notifyAll();
    void apiMutate(`/api/parties/${encodeURIComponent(currentEvent.id)}/tv-wall`, 'PATCH', partial);
  },

  triggerPhotoSpotlight(submissionId: string) {
    const target = currentSubmissions.find(
      (s) => s.id === submissionId && s.eventId === currentEvent.id
    );
    if (target) {
      photoSpotlightListeners.forEach((cb) => cb(target));
    }
    void apiMutate(`/api/parties/${encodeURIComponent(currentEvent.id)}/spotlight`, 'POST', {
      submissionId,
    });
  },

  reconcileFromStorage() {
    void this.forceResync();
  },

  setBackgroundMode(mode: SingShotEvent['backgroundMode']) {
    currentEvent = { ...currentEvent, backgroundMode: mode };
    notifyAll();
    void apiMutate(`/api/parties/${encodeURIComponent(currentEvent.id)}/background`, 'PATCH', {
      mode,
    });
  },

  updateEvent(updated: Partial<SingShotEvent>) {
    currentEvent = hydrateEventDefaults({ ...currentEvent, ...updated });
    notifyAll();
    void apiMutate(`/api/parties/${encodeURIComponent(currentEvent.id)}`, 'PATCH', updated);
  },

  switchActiveParty(eventId: string) {
    subscribedPartyTarget = '__active__';
    void apiMutate('/api/venue/active-party', 'POST', { eventId });
  },

  createParty(params: {
    name: string;
    occasion?: OccasionType;
    guestOfHonour?: string;
    roomName?: string;
    activate?: boolean;
  }) {
    if (params.activate !== false) {
      subscribedPartyTarget = '__active__';
    }
    return apiMutate('/api/parties', 'POST', params);
  },

  updateVenue(updated: Partial<Venue>) {
    const logoText =
      updated.logoText !== undefined
        ? updated.logoText
        : updated.name
        ? generateClubInitials(updated.name)
        : currentVenue.logoText;
    currentVenue = { ...currentVenue, ...updated, logoText };
    if (currentVenue.primaryColor) applyThemeToDOM(currentVenue.primaryColor);
    notifyAll();
    void apiMutate('/api/venue', 'PATCH', updated);
  },

  resetToDemo() {
    void apiMutate('/api/reset', 'POST');
  },

  incrementQrScan() {
    void apiMutate(`/api/parties/${encodeURIComponent(currentEvent.id)}/qr-scan`, 'POST');
  },

  generateDemoGuest() {
    const pickImg = PARTY_ASSETS.birthdayPortrait;
    const optimistic: Submission = {
      id: `sub-demo-pending-${Date.now()}`,
      eventId: currentEvent.id,
      sessionId: 'demo-session',
      firstName: 'Demo Guest',
      message: 'Sending Soho vibes...',
      occasion: 'SOHO_SATURDAY',
      mediaType: 'image',
      originalMediaUrl: pickImg,
      displayMediaUrl: pickImg,
      thumbnailUrl: pickImg,
      moderationStatus: 'WAITING',
      createdAt: Date.now(),
      displayTitle: 'SOHO SATURDAY',
      isStarred: false,
      reactionCount: { clap: 0, sing: 0, hype: 0, love: 0, shout: 0 },
    };
    void apiMutate(`/api/parties/${encodeURIComponent(currentEvent.id)}/demo-guest`, 'POST');
    return optimistic;
  },

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  onReaction(listener: (reaction: CrowdReactionEvent) => void) {
    reactionListeners.add(listener);
    return () => {
      reactionListeners.delete(listener);
    };
  },

  onNewSubmission(listener: (sub: Submission) => void) {
    newSubmissionListeners.add(listener);
    return () => {
      newSubmissionListeners.delete(listener);
    };
  },

  onPhotoSpotlight(listener: (sub: Submission) => void) {
    photoSpotlightListeners.add(listener);
    return () => {
      photoSpotlightListeners.delete(listener);
    };
  },
};

// React Hook to consume authoritative live backend state with party-specific photo isolation
export function useSingShot() {
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const unsub = store.subscribe(() => {
      setTick((t) => t + 1);
    });
    return unsub;
  }, []);

  const activeEvent = store.getEvent();
  const allSubmissions = store.getSubmissions();

  const {
    partySubmissions,
    approvedSubmissions,
    waitingSubmissions,
    rejectedSubmissions,
  } = useMemo(() => {
    const party = allSubmissions.filter((s) => s.eventId === activeEvent.id);
    return {
      partySubmissions: party,
      approvedSubmissions: party.filter((s) => s.moderationStatus === 'APPROVED'),
      waitingSubmissions: party.filter((s) => s.moderationStatus === 'WAITING'),
      rejectedSubmissions: party.filter((s) => s.moderationStatus === 'REJECTED'),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, activeEvent.id, allSubmissions]);

  return {
    venue: store.getVenue(),
    event: activeEvent,
    events: store.getEvents(),
    submissions: partySubmissions,
    approvedSubmissions,
    waitingSubmissions,
    rejectedSubmissions,
    displays: store.getDisplays(),
    connectedScreens: store.getConnectedScreens(),
    syncTelemetry: store.getSyncTelemetry(),
    featuredId: store.getFeaturedId(),
    featuredSubmission: store.getFeaturedSubmission(),
    activeScene: store.getActiveScene(),
    reports: store.getReports(),
    lastAction: store.getLastModerationAction(),
    store,
  };
}
