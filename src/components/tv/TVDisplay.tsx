import React, { useEffect, useState, useRef, useMemo, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import confetti from 'canvas-confetti';
import { Crown, Mic, X } from 'lucide-react';
import { useSingShot, DEFAULT_TV_WALL_SETTINGS } from '../../services/store';
import { CrowdReactionEvent, HostMomentType, Submission, TVWallAnimationSequence, TVWallLayout } from '../../types';
import { SessionQRCode } from '../common/SessionQRCode';
import { WallLayoutRenderer, getTransitionDuration } from './wall/WallLayouts';
import { AnimatedSequenceStage } from './wall/AnimatedWallSequences';
import { NewPhotoSpotlightOverlay } from './wall/NewPhotoSpotlightOverlay';
import { WelcomeStageScreen } from './wall/WelcomeStageScreen';
import { usePreloadedPhotos, retryErroredPhotos } from '../../utils/photoPreloader';
import {
  useDevicePerformanceProfile,
  getAnimationIntensityProfile,
  pickNextAnimationSequence,
  ALL_ANIMATION_SEQUENCES,
} from '../../utils/animationEngine';
import { useGoogleTVRemote } from '../../hooks/useGoogleTVRemote';
import { useScreenWakeLock } from '../../hooks/useScreenWakeLock';
import { TVOverscanGuide } from './TVOverscanGuide';
import { GoogleTVQuickBar } from './GoogleTVQuickBar';
import { AndroidTVPackageModal } from './AndroidTVPackageModal';

interface TVDisplayProps {
  isStandalone?: boolean;
  isPreview?: boolean;
}

const ALL_LAYOUTS: TVWallLayout[] = ['mosaic', 'spotlight', 'polaroid', 'cinema', 'magazine'];

export const TVDisplay: React.FC<TVDisplayProps> = ({
  isStandalone = false,
  isPreview = false,
}) => {
  const {
    event,
    venue,
    approvedSubmissions,
    featuredSubmission,
    activeScene,
    syncTelemetry,
    store,
  } = useSingShot();

  const tvWall = useMemo(
    () => ({
      ...DEFAULT_TV_WALL_SETTINGS,
      ...(event.settings?.tvWall || {}),
    }),
    [event.settings?.tvWall]
  );

  // Enabled layouts fallback to all if somehow emptied
  const activeLayouts = useMemo<TVWallLayout[]>(() => {
    const valid = (tvWall.enabledLayouts || ALL_LAYOUTS).filter((l) =>
      ALL_LAYOUTS.includes(l)
    );
    return valid.length > 0 ? valid : ['mosaic'];
  }, [tvWall.enabledLayouts]);

  const [layoutIndex, setLayoutIndex] = useState(0);
  const [photoRotationIndex, setPhotoRotationIndex] = useState(0);
  const [activeSequence, setActiveSequence] = useState<TVWallAnimationSequence>('flying');
  const [sequenceSeed, setSequenceSeed] = useState(1);
  const [spotlightQueue, setSpotlightQueue] = useState<Submission[]>([]);
  const [recentlyCapturedId, setRecentlyCapturedId] = useState<string | null>(null);
  const [activeReactions, setActiveReactions] = useState<CrowdReactionEvent[]>([]);
  const [reconnectTick, setReconnectTick] = useState(0);
  const [starStep, setStarStep] = useState<1 | 2 | 3>(1);

  // Optional hidden TV Remote OSD (only shown if operator presses M / Menu on TV remote)
  const [overscanPercent, setOverscanPercent] = useState<number>(0);
  const [overscanGuideVisible, setOverscanGuideVisible] = useState(false);
  const [largeQR, setLargeQR] = useState(false);
  const [isOSDOpen, setIsOSDOpen] = useState(false);
  const [isAndroidModalOpen, setIsAndroidModalOpen] = useState(false);
  const [lowerThirdActive, setLowerThirdActive] = useState(true);

  // Performance tier & intensity tuning
  const { tier: perfTier, reducedMotion } = useDevicePerformanceProfile();
  const intensity = tvWall.animationIntensity || 'dynamic';
  const intensityProfile = useMemo(
    () => getAnimationIntensityProfile(intensity, perfTier, reducedMotion),
    [intensity, perfTier, reducedMotion]
  );

  // Fair rotation tracker & sequence history
  const shownHistoryRef = useRef<string[]>([]);
  const sequenceHistoryRef = useRef<TVWallAnimationSequence[]>(['flying']);
  const hasInitializedApprovedRef = useRef(false);
  const lastEventIdRef = useRef<string>(event.id);
  const prevApprovedIdsRef = useRef<Set<string>>(new Set());
  const spotlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Prevent display sleep on TVs during continuous evening operation
  const { isLocked: wakeLockActive } = useScreenWakeLock(isStandalone && !isPreview);

  // Preload all approved photos & detect natural portrait/landscape orientation
  const photoUrls = useMemo(
    () => approvedSubmissions.map((s) => s.displayMediaUrl),
    [approvedSubmissions]
  );
  const { getOrientation } = usePreloadedPhotos(photoUrls);

  // Current active classic layout (used if admin pins a Fixed Layout)
  const currentLayout: TVWallLayout =
    tvWall.layoutMode === 'fixed'
      ? activeLayouts.includes(tvWall.fixedLayout)
        ? tvWall.fixedLayout
        : activeLayouts[0]
      : activeLayouts[layoutIndex % activeLayouts.length];

  // Ensure activeSequence stays valid when photo count changes
  const effectiveSequence: TVWallAnimationSequence = useMemo(() => {
    if (tvWall.animationSequenceMode && tvWall.animationSequenceMode !== 'auto') {
      return tvWall.animationSequenceMode;
    }
    const meta = ALL_ANIMATION_SEQUENCES.find((s) => s.id === activeSequence);
    if (!meta || approvedSubmissions.length < meta.minPhotos) {
      return pickNextAnimationSequence({
        photoCount: approvedSubmissions.length,
        currentSequence: activeSequence,
        recentHistory: sequenceHistoryRef.current,
        intensity,
        tier: perfTier,
      });
    }
    return activeSequence;
  }, [
    tvWall.animationSequenceMode,
    activeSequence,
    approvedSubmissions.length,
    intensity,
    perfTier,
  ]);

  // Queue a 5-second full-screen spotlight for newly uploaded/approved photos
  const enqueueNewPhotoSpotlight = useCallback((sub: Submission) => {
    setSpotlightQueue((prev) => {
      if (prev.some((item) => item.id === sub.id)) return prev;
      return [...prev.slice(-4), sub];
    });
  }, []);

  // Listen to explicit photo spotlight events from store / WebSocket
  useEffect(() => {
    const unsub = store.onPhotoSpotlight((sub) => {
      if (sub.eventId === event.id) {
        enqueueNewPhotoSpotlight(sub);
      }
    });
    return unsub;
  }, [store, event.id, enqueueNewPhotoSpotlight]);

  const approvedIdsKey = useMemo(
    () => approvedSubmissions.map((s) => s.id).join(','),
    [approvedSubmissions]
  );
  const approvedSubmissionsRef = useRef(approvedSubmissions);
  approvedSubmissionsRef.current = approvedSubmissions;

  // Reset local stage indices cleanly whenever switching between parties
  useEffect(() => {
    if (lastEventIdRef.current !== event.id) {
      lastEventIdRef.current = event.id;
      hasInitializedApprovedRef.current = false;
      prevApprovedIdsRef.current = new Set(approvedSubmissionsRef.current.map((s) => s.id));
      setSpotlightQueue((prev) => (prev.length === 0 ? prev : []));
      setRecentlyCapturedId(null);
      setPhotoRotationIndex(0);
      setLayoutIndex(0);
      setSequenceSeed((s) => s + 1);
      if (spotlightTimerRef.current) {
        clearTimeout(spotlightTimerRef.current);
        spotlightTimerRef.current = null;
      }
    }
  }, [event.id]);

  // Detect newly appearing approved submissions (after server hydration) & prune removed photos immediately
  useEffect(() => {
    if (!syncTelemetry.hasHydrated) return;

    const latestApproved = approvedSubmissionsRef.current;
    const currentApprovedIds = new Set(latestApproved.map((s) => s.id));

    // Immediately drop any rejected/deleted photo from spotlight queue or recentlyCapturedId without creating new references if unchanged
    setSpotlightQueue((prev) => {
      const next = prev.filter((item) => currentApprovedIds.has(item.id));
      return next.length === prev.length ? prev : next;
    });
    setRecentlyCapturedId((prev) => (prev && !currentApprovedIds.has(prev) ? null : prev));

    if (!hasInitializedApprovedRef.current) {
      hasInitializedApprovedRef.current = true;
      prevApprovedIdsRef.current = currentApprovedIds;
      return;
    }

    const prevSet = prevApprovedIdsRef.current;
    const newlyApproved = latestApproved.filter((s) => !prevSet.has(s.id));
    if (newlyApproved.length > 0) {
      newlyApproved.forEach((sub) => enqueueNewPhotoSpotlight(sub));
    }
    prevApprovedIdsRef.current = currentApprovedIds;
  }, [syncTelemetry.hasHydrated, approvedIdsKey, enqueueNewPhotoSpotlight]);

  // Drain the 5-second spotlight queue cleanly one photo at a time, then integrate into wall
  const activeNewSpotlight = spotlightQueue[0] || null;
  useEffect(() => {
    if (!activeNewSpotlight) return;
    if (spotlightTimerRef.current) clearTimeout(spotlightTimerRef.current);

    spotlightTimerRef.current = setTimeout(() => {
      const completedId = activeNewSpotlight.id;
      setRecentlyCapturedId(completedId);
      setPhotoRotationIndex(0);
      setSequenceSeed((s) => s + 1);
      setSpotlightQueue((prev) => prev.slice(1));
    }, 5000);

    return () => {
      if (spotlightTimerRef.current) {
        clearTimeout(spotlightTimerRef.current);
        spotlightTimerRef.current = null;
      }
    };
  }, [activeNewSpotlight?.id]);

  // Network reconnect & continuous runtime sync resilience
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleOnline = () => {
      retryErroredPhotos();
      store.reconcileFromStorage();
      setReconnectTick((t) => t + 1);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        store.reconcileFromStorage();
      }
    };

    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Periodic silent state reconciliation every 30s for uninterrupted evening reliability
    const healthInterval = setInterval(() => {
      store.reconcileFromStorage();
    }, 30000);

    return () => {
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      clearInterval(healthInterval);
    };
  }, [store]);

  // Intelligent animation sequence & layout rotation every 15–20 seconds
  useEffect(() => {
    if (tvWall.isPaused) return;
    if (approvedSubmissions.length === 0) return;
    if (activeNewSpotlight) return;
    if (activeScene === 'STANDBY' || activeScene === 'CLOSING_TIME' || event.partyEnded) return;

    const intervalMs = Math.min(20, Math.max(15, tvWall.layoutRotationSeconds || 18)) * 1000;
    const timer = setInterval(() => {
      if (tvWall.layoutMode === 'auto' && activeLayouts.length > 1) {
        setLayoutIndex((prev) => (prev + 1) % activeLayouts.length);
      }

      if (!tvWall.animationSequenceMode || tvWall.animationSequenceMode === 'auto') {
        setActiveSequence((prevSeq) => {
          const next = pickNextAnimationSequence({
            photoCount: approvedSubmissions.length,
            currentSequence: prevSeq,
            recentHistory: sequenceHistoryRef.current,
            intensity,
            tier: perfTier,
          });
          sequenceHistoryRef.current = [next, ...sequenceHistoryRef.current].slice(0, 5);
          return next;
        });
      }
      setSequenceSeed((s) => s + 1);
    }, intervalMs);

    return () => clearInterval(timer);
  }, [
    tvWall.isPaused,
    tvWall.layoutMode,
    tvWall.animationSequenceMode,
    tvWall.layoutRotationSeconds,
    activeLayouts.length,
    approvedSubmissions.length,
    activeNewSpotlight,
    activeScene,
    event.partyEnded,
    intensity,
    perfTier,
  ]);

  // Photo display rotation within layouts (avoids repeating photos when alternatives exist)
  useEffect(() => {
    if (tvWall.isPaused) return;
    if (approvedSubmissions.length <= 1) return;
    if (activeNewSpotlight) return;
    if (event.activeHostMoment?.active) return;
    if (activeScene === 'STANDBY' || activeScene === 'CLOSING_TIME' || event.partyEnded) return;

    const photoMs = Math.max(4, tvWall.photoDurationSeconds || 8) * 1000;
    const timer = setInterval(() => {
      setPhotoRotationIndex((prev) => (prev + 1) % approvedSubmissions.length);
    }, photoMs);

    return () => clearInterval(timer);
  }, [
    tvWall.isPaused,
    tvWall.photoDurationSeconds,
    approvedSubmissions.length,
    activeNewSpotlight,
    event.activeHostMoment?.active,
    activeScene,
    event.partyEnded,
  ]);

  // Build ordered non-repeating window of approved photos (putting freshly captured photo first when re-integrating)
  const orderedPhotos = useMemo(() => {
    if (approvedSubmissions.length === 0) return [];

    let basePool = approvedSubmissions;
    if (recentlyCapturedId) {
      const captured = approvedSubmissions.find((s) => s.id === recentlyCapturedId);
      if (captured) {
        basePool = [
          captured,
          ...approvedSubmissions.filter((s) => s.id !== recentlyCapturedId),
        ];
      }
    }

    const total = basePool.length;
    const start = photoRotationIndex % total;
    const rotated = [
      ...basePool.slice(start),
      ...basePool.slice(0, start),
    ];

    // Record lead photo in history for fairness tracking
    const lead = rotated[0];
    if (lead && shownHistoryRef.current[0] !== lead.id) {
      shownHistoryRef.current = [
        lead.id,
        ...shownHistoryRef.current.filter((id) => id !== lead.id),
      ].slice(0, Math.max(12, total));
    }

    return rotated;
  }, [approvedSubmissions, photoRotationIndex, recentlyCapturedId]);

  const currentFeaturedPhoto = useMemo(() => {
    if (orderedPhotos.length === 0) return undefined;
    if (photoRotationIndex === 0 && featuredSubmission && !recentlyCapturedId) {
      return featuredSubmission;
    }
    return orderedPhotos[0];
  }, [orderedPhotos, photoRotationIndex, featuredSubmission, recentlyCapturedId]);

  // Real-time Crowd Reactions (clean subtle floating reactions when active)
  useEffect(() => {
    const unsub = store.onReaction((rx) => {
      setActiveReactions((prev) => [...prev.slice(-10), rx]);
      setTimeout(() => {
        setActiveReactions((prev) => prev.filter((r) => r.id !== rx.id));
      }, 2400);
    });
    return unsub;
  }, [store]);

  // Host moment auto-expiry is driven by the authoritative server so connected TVs never race mutations

  // Star of the Night Ceremony Progression
  useEffect(() => {
    if (activeScene === 'STAR_OF_NIGHT') {
      setStarStep(1);
      const t1 = setTimeout(() => setStarStep(2), 2400);
      const t2 = setTimeout(() => {
        setStarStep(3);
        try {
          confetti({
            particleCount: 120,
            spread: 110,
            origin: { y: 0.45 },
            colors: ['#FACC15', '#FDE047', '#FFFFFF'],
            disableForReducedMotion: true,
          });
        } catch {
          // Safe fallback
        }
      }, 5200);

      return () => {
        clearTimeout(t1);
        clearTimeout(t2);
      };
    }
  }, [activeScene]);

  // Silent Hardware TV Remote Control Support (D-Pad, Menu key, Play/Pause, Next/Prev)
  useGoogleTVRemote({
    enabled: !isPreview,
    onMenuToggle: () => setIsOSDOpen((prev) => !prev),
    onNextPhoto: () =>
      setPhotoRotationIndex((prev) =>
        approvedSubmissions.length > 0 ? (prev + 1) % approvedSubmissions.length : 0
      ),
    onPrevPhoto: () =>
      setPhotoRotationIndex((prev) =>
        approvedSubmissions.length > 0
          ? (prev - 1 + approvedSubmissions.length) % approvedSubmissions.length
          : 0
      ),
    onPlayPauseToggle: () => store.updateTVWallSettings({ isPaused: !tvWall.isPaused }),
    onBackPress: () => {
      if (isAndroidModalOpen) setIsAndroidModalOpen(false);
      else if (isOSDOpen) setIsOSDOpen(false);
      else if (overscanGuideVisible) setOverscanGuideVisible(false);
      else if (event.activeHostMoment?.active) store.clearHostMoment();
      else if (activeScene === 'STAR_OF_NIGHT') store.resetStarOfNight();
    },
    onHostMomentQuick: (num) => {
      const momentNames: Record<number, HostMomentType> = {
        1: 'Make Some Noise',
        2: 'Birthday Shot',
        3: 'Last Song',
        4: '30 Minutes Left',
        5: 'One More Song',
        6: 'Cheers Soho',
      };
      if (momentNames[num]) store.triggerHostMoment(momentNames[num]);
    },
  });

  const isPartyEnded = Boolean(event.partyEnded || activeScene === 'CLOSING_TIME');
  const isWelcomeState = !isPartyEnded && (approvedSubmissions.length === 0 || activeScene === 'STANDBY');

  const qrSize = isPreview ? 76 : largeQR ? 164 : 128;

  return (
    <div
      id="singshot-tv-canvas"
      className={`relative w-full overflow-hidden select-none text-white flex flex-col justify-between bg-[#0B0B0F] ${
        isStandalone
          ? 'h-screen w-screen'
          : 'aspect-video max-w-[1920px] mx-auto rounded-2xl border border-white/10 shadow-[0_0_80px_rgba(0,0,0,0.9)]'
      }`}
      style={{
        padding: overscanPercent > 0 ? `${overscanPercent}%` : undefined,
        backgroundColor: '#0B0B0F',
        backgroundImage:
          'radial-gradient(ellipse at 50% 0%, rgba(250, 204, 21, 0.08) 0%, rgba(11, 11, 15, 0) 60%)',
      }}
    >
      {/* Floating Crowd Reactions Overlay (kept ultra-clean) */}
      <div className="absolute inset-0 pointer-events-none z-30 overflow-hidden">
        <AnimatePresence>
          {activeReactions.map((rx) => {
            const leftPct = 20 + ((rx.timestamp % 55));
            const emojiMap: Record<string, string> = {
              clap: '👏',
              sing: '🎤',
              hype: '🔥',
              love: '💛',
              shout: '🎶',
              fire: '🔥',
              applause: '👏',
              star: '★',
              heart: '💛',
              mic: '🎤',
            };
            return (
              <motion.div
                key={rx.id}
                initial={{ opacity: 0, y: '85vh', scale: 0.7 }}
                animate={{ opacity: [0, 1, 1, 0], y: '18vh', scale: [0.7, 1.15, 1] }}
                exit={{ opacity: 0 }}
                transition={{ duration: 2.2, ease: 'easeOut' }}
                style={{ left: `${leftPct}%` }}
                className="absolute flex items-center gap-2"
              >
                <span className="text-4xl drop-shadow-lg">{emojiMap[rx.type] || '👏'}</span>
                {rx.senderName && (
                  <span className="text-xs font-display font-bold text-[#FACC15] bg-[#0B0B0F]/85 px-2.5 py-0.5 rounded-md border border-[#FACC15]/30">
                    {rx.senderName}
                  </span>
                )}
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>

      {/* FULL-SCREEN HOST-TRIGGERED MOMENTS OVERLAY */}
      <AnimatePresence>
        {event.activeHostMoment?.active && (
          <motion.div
            key={`host-moment-${event.activeHostMoment.type}`}
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 1.02 }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            className="absolute inset-0 z-50 flex flex-col items-center justify-center text-center p-10 bg-[#0B0B0F]/95 backdrop-blur-xl"
          >
            {!isPreview && (
              <button
                onClick={() => store.clearHostMoment()}
                className="absolute top-6 right-6 p-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white transition cursor-pointer opacity-40 hover:opacity-100"
                title="Dismiss moment"
              >
                <X className="w-5 h-5" />
              </button>
            )}
            <div className="space-y-5 max-w-4xl">
              <div className="text-xs md:text-sm font-display font-extrabold uppercase tracking-[0.26em] text-[#FACC15]">
                {venue.name} · Live Stage Moment
              </div>
              <h1 className="text-5xl md:text-8xl font-display font-black uppercase tracking-tight text-white leading-none">
                {event.activeHostMoment.headline}
              </h1>
              <p className="text-xl md:text-3xl font-semibold text-[#FACC15] max-w-2xl mx-auto">
                {event.activeHostMoment.subline}
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* MINIMAL TOP BRAND OVERLAY (Hidden during Empty-State Welcome so top-centre LKC logo owns the stage) */}
      {!isWelcomeState && (
        <header className="relative z-20 flex items-center justify-between px-6 pt-4 pb-2 shrink-0 pointer-events-none">
          <div className="flex items-center gap-3.5 min-w-0">
            <img
              src="/assets/aistudio/london-karaoke-club_04c45130.svg"
              alt={venue.name || 'London Karaoke Club'}
              referrerPolicy="no-referrer"
              className="w-10 h-10 md:w-11 md:h-11 rounded-full shrink-0 shadow-[0_4px_20px_rgba(250,204,21,0.28)]"
            />

            <div className="min-w-0 flex items-baseline gap-3 flex-wrap">
              <span className="font-brand font-black text-base md:text-xl tracking-[0.12em] uppercase text-white whitespace-nowrap">
                {venue.name || 'London Karaoke Club'}
              </span>
              {tvWall.showEventTitle && event.name && (
                <>
                  <span className="text-[#FACC15] font-bold hidden sm:inline" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-sm md:text-base font-display font-bold text-[#FACC15] truncate max-w-[46vw]">
                    {event.name}
                  </span>
                </>
              )}
            </div>
          </div>
        </header>
      )}

      {/* MAIN PHOTO STAGE CANVAS (Maximized viewport area) */}
      <main
        className={`relative z-10 flex-1 min-h-0 ${
          isWelcomeState ? 'p-0' : 'px-6 pb-5 pt-1'
        }`}
      >
        <AnimatePresence initial={false}>
          {/* 1. PARTY-ENDED SCREEN */}
          {isPartyEnded && (
            <motion.div
              key="wall-party-ended"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.7 }}
              className="w-full h-full flex flex-col items-center justify-center text-center px-8"
            >
              <div className="max-w-3xl space-y-5">
                <div className="text-xs md:text-sm font-display font-extrabold uppercase tracking-[0.26em] text-[#FACC15]">
                  {venue.name} · {venue.area || 'Soho'}
                </div>
                <h1 className="text-4xl md:text-7xl font-display font-black text-white tracking-tight leading-[1.05]">
                  Thanks for singing with us tonight.
                </h1>
                {tvWall.showEventTitle && (
                  <p className="text-lg md:text-2xl font-medium text-zinc-300">
                    {event.name}
                  </p>
                )}
                <div className="w-24 h-px bg-[#FACC15]/60 mx-auto my-4" />
                <p className="text-sm md:text-base text-zinc-400">
                  See you next time on stage at {venue.name}.
                </p>
              </div>
            </motion.div>
          )}

          {/* 2. BRANDED EMPTY-STATE WELCOME SCREEN (No photos uploaded yet or Standby) */}
          {isWelcomeState && (
            <WelcomeStageScreen
              key="wall-welcome"
              eventName={event.name}
              venueName={venue.name || 'London Karaoke Club'}
              isPreview={isPreview}
            />
          )}

          {/* 3. STAR OF THE NIGHT CEREMONY (Preserved Host Trigger) */}
          {!isPartyEnded && !isWelcomeState && activeScene === 'STAR_OF_NIGHT' && currentFeaturedPhoto && (
            <motion.div
              key="wall-star-ceremony"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="w-full h-full flex flex-col items-center justify-center text-center px-8"
            >
              {starStep === 1 && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.92 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="space-y-4"
                >
                  <div className="text-sm font-display font-extrabold tracking-[0.25em] text-[#FACC15] uppercase">
                    {venue.name} Honour
                  </div>
                  <h1 className="text-5xl md:text-7xl font-display font-black text-white tracking-tight uppercase">
                    Soho… Are You Ready?
                  </h1>
                </motion.div>
              )}

              {starStep === 2 && (
                <motion.div
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="space-y-4"
                >
                  <div className="inline-flex items-center gap-2 text-[#FACC15] font-display font-black text-sm tracking-[0.2em] uppercase">
                    <Crown className="w-5 h-5" /> Star Of The Night
                  </div>
                  <h1 className="text-5xl md:text-6xl font-display font-black text-[#FACC15]">
                    Tonight's Star Is…
                  </h1>
                </motion.div>
              )}

              {starStep === 3 && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.94 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
                  className="flex items-center gap-10 max-w-5xl"
                >
                  <div className="h-[72%] max-h-full max-w-[44%] rounded-2xl overflow-hidden border-2 border-[#FACC15] shadow-[0_24px_80px_rgba(250,204,21,0.28)] bg-[#0B0B0F] shrink-0">
                    <img
                      src={currentFeaturedPhoto.displayMediaUrl}
                      alt={currentFeaturedPhoto.firstName}
                      referrerPolicy="no-referrer"
                      className="h-full w-auto object-contain block"
                    />
                  </div>
                  <div className="text-left space-y-4 max-w-md">
                    <div className="inline-flex items-center gap-2 text-[#FACC15] text-xs font-display font-extrabold tracking-[0.2em] uppercase">
                      <Crown className="w-4 h-4" /> Star Of The Night
                    </div>
                    <h2 className="text-5xl md:text-6xl font-display font-black text-white tracking-tight">
                      {currentFeaturedPhoto.firstName}
                    </h2>
                    {currentFeaturedPhoto.message && (
                      <p className="text-xl font-medium text-zinc-200 italic">
                        "{currentFeaturedPhoto.message}"
                      </p>
                    )}
                  </div>
                </motion.div>
              )}
            </motion.div>
          )}

          {/* 4. DYNAMIC EVOLVING PHOTO WALL (Smoothly parts aside during 5s JUST CAPTURED arrival) */}
          {!isPartyEnded &&
            !isWelcomeState &&
            activeScene !== 'STAR_OF_NIGHT' &&
            currentFeaturedPhoto && (
              <motion.div
                key="wall-live-stage"
                animate={
                  activeNewSpotlight
                    ? { scale: 0.9, x: -32, opacity: 0.14 }
                    : { scale: 1, x: 0, opacity: 1 }
                }
                transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
                className="relative w-full h-full will-change-transform"
              >
                <AnimatePresence initial={false}>
                  {tvWall.layoutMode === 'fixed' &&
                  (!tvWall.animationSequenceMode || tvWall.animationSequenceMode === 'auto') ? (
                    <WallLayoutRenderer
                      key={`renderer-${currentLayout}`}
                      layout={currentLayout}
                      photos={orderedPhotos}
                      featuredPhoto={currentFeaturedPhoto}
                      getOrientation={getOrientation}
                      transitionSpeed={tvWall.transitionSpeed}
                      photoDurationSeconds={tvWall.photoDurationSeconds}
                      reconnectTick={reconnectTick}
                    />
                  ) : (
                    <AnimatedSequenceStage
                      key={`seq-stage-${effectiveSequence}-${sequenceSeed}`}
                      sequence={effectiveSequence}
                      photos={orderedPhotos}
                      featuredPhoto={currentFeaturedPhoto}
                      getOrientation={getOrientation}
                      profile={intensityProfile}
                      transitionDuration={getTransitionDuration(tvWall.transitionSpeed)}
                      photoDurationSeconds={tvWall.photoDurationSeconds}
                      sequenceSeed={sequenceSeed}
                      reconnectTick={reconnectTick}
                    />
                  )}
                </AnimatePresence>
              </motion.div>
            )}
        </AnimatePresence>

        {/* NOW SINGING LOWER-THIRD (When activated by Host Tablet) */}
        {lowerThirdActive && event.karaokeNowSinging?.active && (
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 24 }}
            className="absolute bottom-5 left-6 z-30 flex items-center gap-4 px-5 py-3 rounded-2xl bg-[#0B0B0F]/92 border border-[#FACC15]/50 backdrop-blur-md shadow-2xl"
          >
            <div className="flex items-center gap-1.5 text-[#FACC15] font-display font-black text-xs uppercase tracking-widest">
              <Mic className="w-4 h-4" /> Now Singing
            </div>
            <div className="h-4 w-px bg-white/15" />
            <div className="text-sm md:text-base font-display font-bold text-white">
              {event.karaokeNowSinging.singerName}
              <span className="text-zinc-400 font-medium">
                {' '}
                — {event.karaokeNowSinging.songTitle} · {event.karaokeNowSinging.artist}
              </span>
            </div>
          </motion.div>
        )}
      </main>

      {/* 5-SECOND NEW PHOTO FULL-SCREEN SPOTLIGHT TAKEOVER */}
      <AnimatePresence>
        {!isPartyEnded && activeNewSpotlight && (
          <NewPhotoSpotlightOverlay
            submission={activeNewSpotlight}
            orientation={getOrientation(activeNewSpotlight.displayMediaUrl)}
            eventName={event.name}
            showEventTitle={tvWall.showEventTitle}
            durationSeconds={5}
            reconnectTick={reconnectTick}
          />
        )}
      </AnimatePresence>

      {/* PERSISTENT HIGH-CONTRAST BRANDED QR PANEL (Always visible on screen) */}
      {!isWelcomeState && (
        <div className="absolute bottom-5 right-6 z-50">
          <SessionQRCode
            variant="tv-wall"
            size={qrSize}
            jumbo={largeQR}
            onToggleJumbo={() => setLargeQR((prev) => !prev)}
            focusId="tv-wall-qr-panel"
          />
        </div>
      )}

      {/* HIDDEN TV REMOTE OSD & CALIBRATION TOOLS (Only visible if operator presses M/Menu on TV remote) */}
      {!isPreview && (
        <>
          <TVOverscanGuide
            visible={overscanGuideVisible}
            onClose={() => setOverscanGuideVisible(false)}
          />
          <GoogleTVQuickBar
            isOpen={isOSDOpen}
            onClose={() => setIsOSDOpen(false)}
            isAutoRotating={!tvWall.isPaused}
            onTogglePlayPause={() =>
              store.updateTVWallSettings({ isPaused: !tvWall.isPaused })
            }
            onNextPhoto={() =>
              setPhotoRotationIndex((prev) =>
                approvedSubmissions.length > 0
                  ? (prev + 1) % approvedSubmissions.length
                  : 0
              )
            }
            onPrevPhoto={() =>
              setPhotoRotationIndex((prev) =>
                approvedSubmissions.length > 0
                  ? (prev - 1 + approvedSubmissions.length) % approvedSubmissions.length
                  : 0
              )
            }
            activeScene={activeScene}
            onSelectScene={(scene) => {
              if (scene === 'STAR_OF_NIGHT') store.triggerStarOfNight();
              else store.setScene(scene);
            }}
            overscanPercent={overscanPercent}
            onCycleOverscan={() =>
              setOverscanPercent((prev) =>
                prev === 0 ? 3 : prev === 3 ? 5 : prev === 5 ? 7 : 0
              )
            }
            overscanGuideVisible={overscanGuideVisible}
            onToggleOverscanGuide={() => setOverscanGuideVisible((prev) => !prev)}
            largeQR={largeQR}
            onToggleLargeQR={() => setLargeQR((prev) => !prev)}
            lowerThirdActive={lowerThirdActive}
            onToggleLowerThird={() => setLowerThirdActive((prev) => !prev)}
            onOpenAndroidPackageModal={() => setIsAndroidModalOpen(true)}
            wakeLockActive={wakeLockActive}
          />
          <AndroidTVPackageModal
            isOpen={isAndroidModalOpen}
            onClose={() => setIsAndroidModalOpen(false)}
          />
        </>
      )}
    </div>
  );
};
