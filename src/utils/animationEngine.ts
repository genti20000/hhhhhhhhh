import { useEffect, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { TVWallAnimationIntensity, TVWallAnimationSequence } from '../types';

export type PerformanceTier = 'high' | 'balanced' | 'lite';

export interface AnimationIntensityProfile {
  intensity: TVWallAnimationIntensity;
  tier: PerformanceTier;
  springStiffness: number;
  springDamping: number;
  maxRotationDeg: number;
  driftMultiplier: number;
  flashMaxOpacity: number;
  marqueeDurationSeconds: number;
  enable3DTransforms: boolean;
  maxVisibleCards: number;
}

export const ALL_ANIMATION_SEQUENCES: {
  id: TVWallAnimationSequence;
  label: string;
  minPhotos: number;
}[] = [
  { id: 'flying', label: 'Flying Photographs', minPhotos: 2 },
  { id: 'cinematic_zoom', label: 'Cinematic Zoom', minPhotos: 1 },
  { id: 'carousel_3d', label: '3D Carousel', minPhotos: 3 },
  { id: 'photo_explosion', label: 'Photo Explosion', minPhotos: 3 },
  { id: 'gravity_wall', label: 'Gravity Wall', minPhotos: 2 },
  { id: 'infinite_gallery', label: 'Infinite Gallery', minPhotos: 3 },
  { id: 'polaroid_rain', label: 'Polaroid Rain', minPhotos: 2 },
  { id: 'paparazzi_flash', label: 'Paparazzi Flash', minPhotos: 1 },
  { id: 'magazine_reveal', label: 'Magazine Reveal', minPhotos: 1 },
  { id: 'photo_tunnel', label: 'Photo Tunnel', minPhotos: 2 },
  { id: 'floating_memories', label: 'Floating Memories', minPhotos: 1 },
  { id: 'golden_spotlight', label: 'Golden Spotlight', minPhotos: 2 },
];

/**
 * Monitors device hardware hints and passive requestAnimationFrame pacing
 * to gracefully step down animation complexity on slower smart TVs or devices.
 */
export function useDevicePerformanceProfile(): {
  tier: PerformanceTier;
  reducedMotion: boolean;
} {
  const prefersReduced = Boolean(useReducedMotion());
  const [tier, setTier] = useState<PerformanceTier>(() => {
    if (typeof navigator === 'undefined') return 'high';
    const cores = navigator.hardwareConcurrency || 4;
    const mem = (navigator as { deviceMemory?: number }).deviceMemory;
    if (cores <= 2 || (typeof mem === 'number' && mem <= 2)) return 'lite';
    if (cores <= 4) return 'balanced';
    return 'high';
  });

  useEffect(() => {
    if (prefersReduced) {
      setTier('lite');
      return;
    }
    if (typeof window === 'undefined' || typeof requestAnimationFrame === 'undefined') return;

    let rafId = 0;
    let frameCount = 0;
    let slowFrames = 0;
    let lastTime = performance.now();

    const sampleFrame = (now: number) => {
      const delta = now - lastTime;
      lastTime = now;
      frameCount += 1;

      // Ignore the initial mount spike; measure sustained frame budget (>32ms ~ <30fps)
      if (frameCount > 5 && delta > 32) {
        slowFrames += 1;
      }

      if (frameCount < 45) {
        rafId = requestAnimationFrame(sampleFrame);
      } else {
        if (slowFrames >= 12) {
          setTier('lite');
        } else if (slowFrames >= 5) {
          setTier((prev) => (prev === 'lite' ? 'lite' : 'balanced'));
        }
      }
    };

    rafId = requestAnimationFrame(sampleFrame);
    return () => cancelAnimationFrame(rafId);
  }, [prefersReduced]);

  return { tier, reducedMotion: prefersReduced };
}

export function getAnimationIntensityProfile(
  intensity: TVWallAnimationIntensity,
  tier: PerformanceTier,
  reducedMotion: boolean
): AnimationIntensityProfile {
  if (reducedMotion || tier === 'lite') {
    return {
      intensity,
      tier: 'lite',
      springStiffness: 120,
      springDamping: 24,
      maxRotationDeg: 1.5,
      driftMultiplier: 0.45,
      flashMaxOpacity: 0.16,
      marqueeDurationSeconds: 36,
      enable3DTransforms: false,
      maxVisibleCards: 4,
    };
  }

  const tierScale = tier === 'balanced' ? 0.85 : 1;

  if (intensity === 'elegant') {
    return {
      intensity,
      tier,
      springStiffness: 115,
      springDamping: 22,
      maxRotationDeg: 2.5 * tierScale,
      driftMultiplier: 0.7 * tierScale,
      flashMaxOpacity: 0.2,
      marqueeDurationSeconds: 32,
      enable3DTransforms: true,
      maxVisibleCards: tier === 'balanced' ? 5 : 6,
    };
  }

  if (intensity === 'party') {
    return {
      intensity,
      tier,
      springStiffness: 210,
      springDamping: 14,
      maxRotationDeg: 6.5 * tierScale,
      driftMultiplier: 1.3 * tierScale,
      flashMaxOpacity: 0.32,
      marqueeDurationSeconds: 18,
      enable3DTransforms: true,
      maxVisibleCards: tier === 'balanced' ? 6 : 8,
    };
  }

  // 'dynamic' default
  return {
    intensity,
    tier,
    springStiffness: 165,
    springDamping: 18,
    maxRotationDeg: 4.5 * tierScale,
    driftMultiplier: 1 * tierScale,
    flashMaxOpacity: 0.26,
    marqueeDurationSeconds: 24,
    enable3DTransforms: true,
    maxVisibleCards: tier === 'balanced' ? 5 : 6,
  };
}

/**
 * Selects the next animation sequence intelligently:
 * - Filters strictly by available photo count so visuals never look sparse.
 * - Avoids immediately repeating the current sequence or recent history.
 * - Falls back gracefully on lite devices away from heavy 3D stacking if needed.
 */
export function pickNextAnimationSequence(params: {
  photoCount: number;
  currentSequence?: TVWallAnimationSequence;
  recentHistory: TVWallAnimationSequence[];
  intensity: TVWallAnimationIntensity;
  tier: PerformanceTier;
}): TVWallAnimationSequence {
  const { photoCount, currentSequence, recentHistory, intensity, tier } = params;

  let eligible = ALL_ANIMATION_SEQUENCES.filter((s) => photoCount >= s.minPhotos).map(
    (s) => s.id
  );

  if (tier === 'lite') {
    eligible = eligible.filter((id) => id !== 'photo_tunnel' && id !== 'carousel_3d');
  }

  if (eligible.length === 0) {
    return 'cinematic_zoom';
  }

  // Bias away from recent repeats
  const nonRecent = eligible.filter(
    (id) => id !== currentSequence && !recentHistory.slice(0, 3).includes(id)
  );
  const nonImmediate = eligible.filter((id) => id !== currentSequence);
  const pool =
    nonRecent.length > 0
      ? nonRecent
      : nonImmediate.length > 0
      ? nonImmediate
      : eligible;

  // Weight toward calm luxury animations in 'elegant' mode or energetic ones in 'party' mode
  if (intensity === 'elegant') {
    const calmPool = pool.filter((id) =>
      [
        'cinematic_zoom',
        'floating_memories',
        'magazine_reveal',
        'golden_spotlight',
        'carousel_3d',
        'infinite_gallery',
      ].includes(id)
    );
    if (calmPool.length > 0 && Math.random() < 0.72) {
      return calmPool[Math.floor(Math.random() * calmPool.length)];
    }
  } else if (intensity === 'party') {
    const partyPool = pool.filter((id) =>
      [
        'flying',
        'photo_explosion',
        'gravity_wall',
        'polaroid_rain',
        'paparazzi_flash',
        'photo_tunnel',
        'carousel_3d',
      ].includes(id)
    );
    if (partyPool.length > 0 && Math.random() < 0.72) {
      return partyPool[Math.floor(Math.random() * partyPool.length)];
    }
  }

  return pool[Math.floor(Math.random() * pool.length)];
}
