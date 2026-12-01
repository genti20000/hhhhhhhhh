export type OccasionType = 
  | 'BIRTHDAY'
  | 'VIP'
  | 'HEN_PARTY'
  | 'STAG_DO'
  | 'SOHO_SATURDAY'
  | 'KARAOKE_LEGEND'
  | 'DATE_NIGHT'
  | 'CORPORATE'
  | 'OFFICE_PARTY'
  | 'AFTER_PARTY'
  | 'WEDDING'
  | 'CHRISTMAS'
  | 'MAIN_CHARACTER';

export type ModerationStatus = 'WAITING' | 'APPROVED' | 'REJECTED';

export type AiSafetyStatus = 'Safe' | 'Needs Review' | 'Blocked';

export type HostMomentType = 
  | 'Make Some Noise'
  | 'Birthday Shot'
  | 'Last Song'
  | '30 Minutes Left'
  | 'One More Song'
  | 'Cheers Soho'
  | 'Star of the Night';

export type TransitionType = 
  | 'spotlight' 
  | 'gold-flash' 
  | 'curtain' 
  | 'shutter' 
  | 'broadcast-cut' 
  | 'soft-zoom' 
  | 'award-reveal';

export type BackgroundMode = 
  | 'original' 
  | 'premium-blur' 
  | 'london-karaoke-club' 
  | 'event-theme' 
  | 'minimal-broadcast'
  | 'no-flash-club';

export type DisplayScene = 
  | 'SPOTLIGHT'
  | 'GALLERY'
  | 'KARAOKE'
  | 'BIRTHDAY'
  | 'HEN_PARTY'
  | 'CORPORATE'
  | 'CLOSING_TIME'
  | 'STAR_OF_NIGHT'
  | 'NOW_SINGING'
  | 'QUICK_ANNOUNCEMENT'
  | 'STANDBY';

export type ReactionType = 'clap' | 'sing' | 'hype' | 'love' | 'shout' | 'fire' | 'applause' | 'star' | 'heart' | 'mic';

export interface ReactionCounts {
  clap: number;
  sing: number;
  hype: number;
  love: number;
  shout: number;
  fire?: number;
  applause?: number;
  star?: number;
  heart?: number;
  mic?: number;
}

export interface ContentReport {
  id: string;
  submissionId: string;
  reason: string;
  reportedAt: number;
  status: 'PENDING' | 'REVIEWED' | 'DISMISSED';
}

export interface Submission {
  id: string;
  eventId: string;
  sessionId: string;
  firstName: string;
  groupName?: string;
  message: string;
  occasion: OccasionType;
  mediaType: 'image' | 'video';
  originalMediaUrl: string;
  displayMediaUrl: string;
  thumbnailUrl: string;
  moderationStatus: ModerationStatus;
  moderationReason?: string;
  createdAt: number;
  approvedAt?: number;
  featuredAt?: number;
  displayTitle: string;
  isStarred: boolean;
  reactionCount: ReactionCounts;
  aiSafetyScore?: {
    isSafe: boolean;
    confidence: number;
    status: AiSafetyStatus;
    reason?: string;
    flags?: string[];
  };
  deviceFingerprint?: string;
  frameStyle?: string;
  reported?: boolean;
}

export type TVWallLayout = 'mosaic' | 'spotlight' | 'polaroid' | 'cinema' | 'magazine';

export type TVWallTransitionSpeed = 'fast' | 'smooth' | 'cinematic';

export type TVWallAnimationIntensity = 'elegant' | 'dynamic' | 'party';

export type TVWallAnimationSequence =
  | 'flying'
  | 'cinematic_zoom'
  | 'carousel_3d'
  | 'photo_explosion'
  | 'gravity_wall'
  | 'infinite_gallery'
  | 'polaroid_rain'
  | 'paparazzi_flash'
  | 'magazine_reveal'
  | 'photo_tunnel'
  | 'floating_memories'
  | 'golden_spotlight';

export interface TVWallSettings {
  layoutMode: 'auto' | 'fixed';
  fixedLayout: TVWallLayout;
  enabledLayouts: TVWallLayout[];
  layoutRotationSeconds: number; // 15-20s
  photoDurationSeconds: number; // 5-15s
  transitionSpeed: TVWallTransitionSpeed;
  animationIntensity: TVWallAnimationIntensity;
  animationSequenceMode?: 'auto' | TVWallAnimationSequence;
  showEventTitle: boolean;
  isPaused: boolean;
}

export interface SingShotEvent {
  id: string;
  slug: string;
  venueId: string;
  name: string;
  occasion: OccasionType;
  guestOfHonour?: string;
  subtitle?: string;
  roomName?: string;
  currentHost?: string;
  date: string;
  startTime: string;
  endTime: string;
  theme: string;
  backgroundMode: BackgroundMode;
  instagramHandle: string;
  tickerMessages: string[];
  partyEnded?: boolean;
  eventFlash?: {
    type: string;
    headline: string;
    subline: string;
    active: boolean;
    expiresAt?: number;
  };
  activeHostMoment?: {
    type: HostMomentType;
    headline: string;
    subline: string;
    soundEffect?: string;
    active: boolean;
    timestamp: number;
  };
  quickAnnouncement?: {
    title: string;
    subtitle?: string;
    active: boolean;
    expiresAt?: number;
  };
  starOfNight: {
    nextRevealTime: number;
    status: 'IDLE' | 'COUNTDOWN' | 'REVEALING' | 'CELEBRATING';
    currentWinner?: Submission;
    countdownMinutes: number;
  };
  karaokeNowSinging?: {
    singerName: string;
    songTitle: string;
    artist: string;
    songNumber?: string;
    active: boolean;
    photoUrl?: string;
  };
  settings: {
    autoRotateSeconds: number;
    featuredDurationSeconds: number;
    allowReactions: boolean;
    aiModerationEnabled: boolean;
    soundEffectsEnabled: boolean;
    requireConsent: boolean;
    maxSubmissionsPerGuest: number;
    blurImagesByDefault: boolean;
    highContrastMode: boolean;
    demoModeActive: boolean;
    qrUrl: string;
    dataRetentionHours: number;
    tvWall?: TVWallSettings;
  };
  metrics: {
    qrScans: number;
    uniqueGuests: number;
    totalSubmissions: number;
    approvedCount: number;
    rejectedCount: number;
    totalReactions: number;
    starRounds: number;
    avgModerationSeconds: number;
  };
}

export interface Venue {
  id: string;
  name: string;
  brandName: string;
  city: string;
  area: string;
  logoText: string;
  primaryColor: string;
  accentColor: string;
  neonPinkColor?: string;
  neonBlueColor?: string;
  electricPurpleColor?: string;
  activeEventId: string;
  plan: 'FREE' | 'STARTER' | 'PRO' | 'BUSINESS' | 'ENTERPRISE';
  isWhiteLabel: boolean;
}

export interface DisplayScreen {
  id: string;
  name: string;
  venueId: string;
  location: string;
  status: 'ONLINE' | 'OFFLINE';
  lastHeartbeat: number;
  resolution: string;
  currentScene: DisplayScene;
}

export interface CrowdReactionEvent {
  id: string;
  type: ReactionType;
  submissionId?: string;
  timestamp: number;
  senderName?: string;
}

export type SyncTransport = 'websocket' | 'polling' | 'offline';
export type SyncConnectionStatus = 'connected' | 'reconnecting' | 'polling' | 'offline';

export interface ConnectedScreen {
  screenId: string;
  name: string;
  sessionId: string;
  partyId: string;
  partySlug: string;
  displayMode: string;
  role: 'tv' | 'controller' | 'guest';
  status: 'ONLINE' | 'OFFLINE';
  lastHeartbeat: number;
  lastSyncAt: number;
  appVersion: string;
  transport: SyncTransport;
  userAgent?: string;
}

export interface ServerCommand {
  id: string;
  command: 'FORCE_RESYNC' | 'REMOTE_RELOAD';
  targetScreenId: string;
  timestamp: number;
}

export interface PartyStateSnapshot {
  appVersion: string;
  revision: number;
  serverTime: number;
  venue: Venue;
  events: SingShotEvent[];
  activeEvent: SingShotEvent;
  submissions: Submission[];
  featuredId: string;
  activeScene: DisplayScene;
  reports: ContentReport[];
  spotlightArrival: { submissionId: string; timestamp: number } | null;
  connectedScreens: ConnectedScreen[];
  pendingCommands?: ServerCommand[];
}
