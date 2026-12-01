import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Submission, TVWallAnimationSequence } from '../../../types';
import { PhotoOrientation } from '../../../utils/photoPreloader';
import { AnimationIntensityProfile } from '../../../utils/animationEngine';
import { PhotoFrame } from './PhotoFrame';

export interface AnimatedSequenceProps {
  sequence: TVWallAnimationSequence;
  photos: Submission[];
  featuredPhoto: Submission;
  getOrientation: (url: string) => PhotoOrientation;
  profile: AnimationIntensityProfile;
  transitionDuration: number;
  photoDurationSeconds: number;
  sequenceSeed: number;
  reconnectTick: number;
}

const EDGE_ORIGINS = [
  { x: '-55%', y: '-18%' },
  { x: '55%', y: '-14%' },
  { x: '-45%', y: '50%' },
  { x: '50%', y: '45%' },
  { x: '0%', y: '-65%' },
  { x: '-35%', y: '-55%' },
];

export const AnimatedSequenceStage: React.FC<AnimatedSequenceProps> = ({
  sequence,
  photos,
  featuredPhoto,
  getOrientation,
  profile,
  transitionDuration,
  photoDurationSeconds,
  sequenceSeed,
  reconnectTick,
}) => {
  return (
    <motion.div
      key={`seq-${sequence}-${sequenceSeed}`}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: transitionDuration, ease: [0.16, 1, 0.3, 1] }}
      className="absolute inset-0 w-full h-full overflow-hidden"
    >
      {sequence === 'flying' && (
        <FlyingPhotographsSequence
          photos={photos}
          getOrientation={getOrientation}
          profile={profile}
          sequenceSeed={sequenceSeed}
          reconnectTick={reconnectTick}
        />
      )}

      {sequence === 'cinematic_zoom' && (
        <CinematicZoomSequence
          photo={featuredPhoto}
          photos={photos}
          getOrientation={getOrientation}
          profile={profile}
          transitionDuration={transitionDuration}
          photoDurationSeconds={photoDurationSeconds}
          sequenceSeed={sequenceSeed}
          reconnectTick={reconnectTick}
        />
      )}

      {sequence === 'carousel_3d' && (
        <Carousel3DSequence
          photos={photos}
          featuredPhoto={featuredPhoto}
          getOrientation={getOrientation}
          profile={profile}
          transitionDuration={transitionDuration}
          reconnectTick={reconnectTick}
        />
      )}

      {sequence === 'photo_explosion' && (
        <PhotoExplosionSequence
          featuredPhoto={featuredPhoto}
          photos={photos}
          getOrientation={getOrientation}
          profile={profile}
          sequenceSeed={sequenceSeed}
          reconnectTick={reconnectTick}
        />
      )}

      {sequence === 'gravity_wall' && (
        <GravityWallSequence
          photos={photos}
          getOrientation={getOrientation}
          profile={profile}
          sequenceSeed={sequenceSeed}
          reconnectTick={reconnectTick}
        />
      )}

      {sequence === 'infinite_gallery' && (
        <InfiniteGallerySequence
          photos={photos}
          getOrientation={getOrientation}
          profile={profile}
          reconnectTick={reconnectTick}
        />
      )}

      {sequence === 'polaroid_rain' && (
        <PolaroidRainSequence
          photos={photos}
          getOrientation={getOrientation}
          profile={profile}
          sequenceSeed={sequenceSeed}
          reconnectTick={reconnectTick}
        />
      )}

      {sequence === 'paparazzi_flash' && (
        <PaparazziFlashSequence
          featuredPhoto={featuredPhoto}
          photos={photos}
          getOrientation={getOrientation}
          profile={profile}
          transitionDuration={transitionDuration}
          reconnectTick={reconnectTick}
        />
      )}

      {sequence === 'magazine_reveal' && (
        <MagazineRevealSequence
          featuredPhoto={featuredPhoto}
          photos={photos}
          getOrientation={getOrientation}
          profile={profile}
          reconnectTick={reconnectTick}
        />
      )}

      {sequence === 'photo_tunnel' && (
        <PhotoTunnelSequence
          photos={photos}
          getOrientation={getOrientation}
          profile={profile}
          photoDurationSeconds={photoDurationSeconds}
          reconnectTick={reconnectTick}
        />
      )}

      {sequence === 'floating_memories' && (
        <FloatingMemoriesSequence
          photos={photos}
          getOrientation={getOrientation}
          profile={profile}
          sequenceSeed={sequenceSeed}
          reconnectTick={reconnectTick}
        />
      )}

      {sequence === 'golden_spotlight' && (
        <GoldenSpotlightSequence
          photos={photos}
          getOrientation={getOrientation}
          profile={profile}
          photoDurationSeconds={photoDurationSeconds}
          reconnectTick={reconnectTick}
        />
      )}
    </motion.div>
  );
};

/* ============================================================================
 * 1. FLYING PHOTOGRAPHS: Enter from edges, rotate gently, settle into collage
 * ============================================================================ */
const FLYING_SLOTS = [
  { left: '2%', top: '3%', width: '34%', height: '58%', baseRotate: -2.2 },
  { left: '38%', top: '2%', width: '32%', height: '48%', baseRotate: 1.8 },
  { left: '72%', top: '4%', width: '25%', height: '56%', baseRotate: -1.6 },
  { left: '5%', top: '63%', width: '31%', height: '33%', baseRotate: 2.0 },
  { left: '38%', top: '53%', width: '31%', height: '43%', baseRotate: -1.4 },
];

const FlyingPhotographsSequence: React.FC<{
  photos: Submission[];
  getOrientation: (url: string) => PhotoOrientation;
  profile: AnimationIntensityProfile;
  sequenceSeed: number;
  reconnectTick: number;
}> = ({ photos, getOrientation, profile, sequenceSeed, reconnectTick }) => {
  const visible = photos.slice(0, Math.min(profile.maxVisibleCards, 5));

  return (
    <div className="relative w-full h-full">
      {visible.map((sub, idx) => {
        const slot = FLYING_SLOTS[idx % FLYING_SLOTS.length];
        const edge = EDGE_ORIGINS[(idx + sequenceSeed) % EDGE_ORIGINS.length];
        const finalRotate = (slot.baseRotate * profile.maxRotationDeg) / 4.5;

        return (
          <motion.div
            key={`fly-${sub.id}-${idx}`}
            initial={{
              opacity: 0,
              x: edge.x,
              y: edge.y,
              rotate: finalRotate * 2.4,
              scale: 0.84,
            }}
            animate={{
              opacity: 1,
              x: '0%',
              y: '0%',
              rotate: finalRotate,
              scale: 1,
            }}
            transition={{
              type: 'spring',
              stiffness: profile.springStiffness,
              damping: profile.springDamping,
              delay: idx * 0.14,
            }}
            style={{
              left: slot.left,
              top: slot.top,
              width: slot.width,
              height: slot.height,
            }}
            className="absolute will-change-transform"
          >
            <PhotoFrame
              submission={sub}
              orientation={getOrientation(sub.displayMediaUrl)}
              showMessage={idx < 2}
              captionSize={idx === 0 ? 'lg' : 'sm'}
              reconnectTick={reconnectTick}
              className="w-full h-full rounded-2xl border-[#FACC15]/30 shadow-[0_24px_60px_rgba(0,0,0,0.85)]"
            />
          </motion.div>
        );
      })}
    </div>
  );
};

/* ============================================================================
 * 2. CINEMATIC ZOOM: Slow Ken Burns camera sweep across individual photographs
 * ============================================================================ */
const CinematicZoomSequence: React.FC<{
  photo: Submission;
  photos: Submission[];
  getOrientation: (url: string) => PhotoOrientation;
  profile: AnimationIntensityProfile;
  transitionDuration: number;
  photoDurationSeconds: number;
  sequenceSeed: number;
  reconnectTick: number;
}> = ({
  photo,
  photos,
  getOrientation,
  profile,
  transitionDuration,
  photoDurationSeconds,
  sequenceSeed,
  reconnectTick,
}) => {
  const driftX = (sequenceSeed % 2 === 0 ? 12 : -12) * profile.driftMultiplier;
  const driftY = (sequenceSeed % 3 === 0 ? -8 : 8) * profile.driftMultiplier;
  const nextUp = photos.filter((p) => p.id !== photo.id).slice(0, 2);

  return (
    <div className="relative w-full h-full overflow-hidden">
      <AnimatePresence initial={false}>
        <motion.div
          key={`cin-zoom-${photo.id}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: transitionDuration, ease: [0.16, 1, 0.3, 1] }}
          className="absolute inset-0 flex items-center justify-center pb-8"
        >
          <motion.div
            initial={{ scale: 1, x: -driftX, y: -driftY }}
            animate={{
              scale: 1 + 0.055 * profile.driftMultiplier,
              x: driftX,
              y: driftY,
            }}
            transition={{ duration: Math.max(5, photoDurationSeconds), ease: 'linear' }}
            className="relative w-[84%] h-[88%] flex items-center justify-center will-change-transform"
          >
            <img
              key={`cz-img-${photo.id}-${reconnectTick}`}
              src={photo.displayMediaUrl}
              alt={photo.firstName}
              referrerPolicy="no-referrer"
              className="max-h-full max-w-full w-auto h-auto object-contain block rounded-2xl border border-[#FACC15]/35 shadow-[0_32px_90px_rgba(0,0,0,0.95)]"
            />
          </motion.div>

          {/* Subtle Side Preview Thumbnails when multiple photos exist */}
          {nextUp.length > 0 && (
            <div className="hidden lg:flex flex-col gap-3 absolute left-3 top-4 w-36 z-20 pointer-events-none">
              {nextUp.map((thumb) => (
                <PhotoFrame
                  key={`cz-thumb-${thumb.id}`}
                  submission={thumb}
                  orientation={getOrientation(thumb.displayMediaUrl)}
                  captionSize="sm"
                  reconnectTick={reconnectTick}
                  className="w-full h-24 rounded-xl opacity-75 border-white/15"
                />
              ))}
            </div>
          )}

          {/* Attribution Block */}
          <div className="absolute bottom-2 left-3 max-w-xl z-20 pointer-events-none">
            <div className="inline-block bg-[#0B0B0F]/88 backdrop-blur-md border border-white/10 rounded-2xl px-6 py-4 shadow-2xl">
              <div className="text-[11px] font-display font-bold uppercase tracking-[0.18em] text-[#FACC15]">
                {photo.occasion.replace('_', ' ')}
                {photo.groupName ? ` · ${photo.groupName}` : ''}
              </div>
              <div className="text-2xl md:text-4xl font-display font-black text-white tracking-tight mt-0.5">
                {photo.firstName}
              </div>
              {photo.message && (
                <p className="text-sm md:text-lg font-medium text-zinc-200 mt-1 line-clamp-2">
                  "{photo.message}"
                </p>
              )}
            </div>
          </div>
        </motion.div>
      </AnimatePresence>
    </div>
  );
};

/* ============================================================================
 * 3. 3D CAROUSEL: Three-dimensional curved perspective gallery
 * ============================================================================ */
const Carousel3DSequence: React.FC<{
  photos: Submission[];
  featuredPhoto: Submission;
  getOrientation: (url: string) => PhotoOrientation;
  profile: AnimationIntensityProfile;
  transitionDuration: number;
  reconnectTick: number;
}> = ({ photos, featuredPhoto, getOrientation, profile, transitionDuration, reconnectTick }) => {
  const items = useMemo(() => {
    const others = photos.filter((p) => p.id !== featuredPhoto.id);
    return [featuredPhoto, ...others].slice(0, 5);
  }, [photos, featuredPhoto]);

  const slotConfigs = [
    { offsetIndex: 0, x: '0%', z: 0, rotateY: 0, scale: 1, opacity: 1, zIndex: 30 },
    { offsetIndex: 1, x: '56%', z: -180, rotateY: -22, scale: 0.82, opacity: 0.78, zIndex: 20 },
    { offsetIndex: 2, x: '-56%', z: -180, rotateY: 22, scale: 0.82, opacity: 0.78, zIndex: 20 },
    { offsetIndex: 3, x: '98%', z: -340, rotateY: -36, scale: 0.66, opacity: 0.48, zIndex: 10 },
    { offsetIndex: 4, x: '-98%', z: -340, rotateY: 36, scale: 0.66, opacity: 0.48, zIndex: 10 },
  ];

  return (
    <div
      className="relative w-full h-full flex items-center justify-center pb-8"
      style={{ perspective: profile.enable3DTransforms ? '1400px' : undefined }}
    >
      <div
        className="relative w-full h-full flex items-center justify-center"
        style={{ transformStyle: profile.enable3DTransforms ? 'preserve-3d' : undefined }}
      >
        {items.map((sub, idx) => {
          const cfg = slotConfigs[idx] || slotConfigs[0];
          const isCenter = idx === 0;

          return (
            <motion.div
              key={`c3d-${sub.id}`}
              layout
              initial={{ opacity: 0, scale: 0.85 }}
              animate={{
                x: cfg.x,
                z: profile.enable3DTransforms ? cfg.z : 0,
                rotateY: profile.enable3DTransforms ? cfg.rotateY : 0,
                scale: cfg.scale,
                opacity: cfg.opacity,
              }}
              transition={{
                duration: transitionDuration * 1.15,
                ease: [0.16, 1, 0.3, 1],
              }}
              style={{ zIndex: cfg.zIndex }}
              className="absolute w-[42%] h-[78%] will-change-transform"
            >
              <PhotoFrame
                submission={sub}
                orientation={getOrientation(sub.displayMediaUrl)}
                showMessage={isCenter}
                captionSize={isCenter ? 'lg' : 'sm'}
                reconnectTick={reconnectTick}
                className={`w-full h-full rounded-2xl shadow-[0_30px_80px_rgba(0,0,0,0.9)] ${
                  isCenter ? 'border-2 border-[#FACC15]/80' : 'border border-white/15'
                }`}
              />
            </motion.div>
          );
        })}
      </div>
    </div>
  );
};

/* ============================================================================
 * 4. PHOTO EXPLOSION: Hero photo bursts outward into smaller scattered frames
 * ============================================================================ */
const EXPLOSION_TARGETS = [
  { left: '4%', top: '5%', width: '27%', height: '44%', rotate: -3.5 },
  { left: '68%', top: '4%', width: '28%', height: '46%', rotate: 3.2 },
  { left: '3%', top: '52%', width: '29%', height: '42%', rotate: 2.5 },
  { left: '35%', top: '56%', width: '30%', height: '39%', rotate: -2.0 },
  { left: '34%', top: '6%', width: '31%', height: '46%', rotate: 1.2 },
];

const PhotoExplosionSequence: React.FC<{
  featuredPhoto: Submission;
  photos: Submission[];
  getOrientation: (url: string) => PhotoOrientation;
  profile: AnimationIntensityProfile;
  sequenceSeed: number;
  reconnectTick: number;
}> = ({ featuredPhoto, photos, getOrientation, profile, sequenceSeed, reconnectTick }) => {
  const [exploded, setExploded] = useState(false);

  useEffect(() => {
    setExploded(false);
    const t = setTimeout(() => setExploded(true), 1900);
    return () => clearTimeout(t);
  }, [featuredPhoto.id, sequenceSeed]);

  const pool = useMemo(() => {
    const others = photos.filter((p) => p.id !== featuredPhoto.id);
    return [featuredPhoto, ...others].slice(0, 5);
  }, [photos, featuredPhoto]);

  return (
    <div className="relative w-full h-full">
      {/* Phase 1 Hero before dispersion */}
      <AnimatePresence>
        {!exploded && (
          <motion.div
            key="explosion-seed-hero"
            initial={{ opacity: 0, scale: 0.92 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 1.08 }}
            transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
            className="absolute inset-0 flex items-center justify-center pb-8 z-20"
          >
            <PhotoFrame
              submission={featuredPhoto}
              fit="contain"
              orientation={getOrientation(featuredPhoto.displayMediaUrl)}
              showMessage
              captionSize="lg"
              reconnectTick={reconnectTick}
              className="w-[62%] h-[82%] rounded-2xl border-2 border-[#FACC15]/70 shadow-[0_32px_90px_rgba(0,0,0,0.95)]"
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Phase 2 Outward Explosion into multi-photo collage */}
      {exploded &&
        pool.map((sub, idx) => {
          const target = EXPLOSION_TARGETS[idx % EXPLOSION_TARGETS.length];
          const rot = (target.rotate * profile.maxRotationDeg) / 4.5;
          return (
            <motion.div
              key={`exp-${sub.id}-${idx}`}
              initial={{
                opacity: 0,
                left: '36%',
                top: '28%',
                scale: 0.35,
                rotate: 0,
              }}
              animate={{
                opacity: 1,
                left: target.left,
                top: target.top,
                scale: 1,
                rotate: rot,
              }}
              transition={{
                type: 'spring',
                stiffness: profile.springStiffness,
                damping: profile.springDamping,
                delay: idx * 0.08,
              }}
              style={{ width: target.width, height: target.height }}
              className="absolute will-change-transform"
            >
              <PhotoFrame
                submission={sub}
                orientation={getOrientation(sub.displayMediaUrl)}
                showMessage={idx === 0 || idx === 4}
                captionSize="sm"
                reconnectTick={reconnectTick}
                className="w-full h-full rounded-2xl border-[#FACC15]/35 shadow-2xl"
              />
            </motion.div>
          );
        })}
    </div>
  );
};

/* ============================================================================
 * 5. GRAVITY WALL: Drop-in physics bounce settling cleanly into staggered grid
 * ============================================================================ */
const GravityWallSequence: React.FC<{
  photos: Submission[];
  getOrientation: (url: string) => PhotoOrientation;
  profile: AnimationIntensityProfile;
  sequenceSeed: number;
  reconnectTick: number;
}> = ({ photos, getOrientation, profile, sequenceSeed, reconnectTick }) => {
  const slots = photos.slice(0, 5);

  return (
    <div className="w-full h-full grid grid-cols-12 grid-rows-6 gap-3.5">
      {slots[0] && (
        <motion.div
          initial={{ opacity: 0, y: '-115%' }}
          animate={{ opacity: 1, y: '0%' }}
          transition={{
            type: 'spring',
            stiffness: profile.springStiffness,
            damping: Math.max(11, profile.springDamping - 3),
            mass: 1.15,
            delay: 0.05,
          }}
          className="col-span-4 row-span-6 will-change-transform"
        >
          <PhotoFrame
            submission={slots[0]}
            orientation={getOrientation(slots[0].displayMediaUrl)}
            showMessage
            captionSize="lg"
            reconnectTick={reconnectTick}
            className="w-full h-full rounded-2xl border-[#FACC15]/35"
          />
        </motion.div>
      )}

      {slots[1] && (
        <motion.div
          initial={{ opacity: 0, y: '-125%' }}
          animate={{ opacity: 1, y: '0%' }}
          transition={{
            type: 'spring',
            stiffness: profile.springStiffness,
            damping: Math.max(11, profile.springDamping - 3),
            mass: 1.05,
            delay: 0.2 + (sequenceSeed % 2) * 0.08,
          }}
          className="col-span-5 row-span-3 will-change-transform"
        >
          <PhotoFrame
            submission={slots[1]}
            orientation={getOrientation(slots[1].displayMediaUrl)}
            showMessage
            captionSize="md"
            reconnectTick={reconnectTick}
            className="w-full h-full rounded-2xl"
          />
        </motion.div>
      )}

      {slots[2] && (
        <motion.div
          initial={{ opacity: 0, y: '-120%' }}
          animate={{ opacity: 1, y: '0%' }}
          transition={{
            type: 'spring',
            stiffness: profile.springStiffness,
            damping: Math.max(11, profile.springDamping - 3),
            mass: 1.1,
            delay: 0.34,
          }}
          className="col-span-3 row-span-4 will-change-transform"
        >
          <PhotoFrame
            submission={slots[2]}
            orientation={getOrientation(slots[2].displayMediaUrl)}
            captionSize="sm"
            reconnectTick={reconnectTick}
            className="w-full h-full rounded-2xl"
          />
        </motion.div>
      )}

      {slots[3] && (
        <motion.div
          initial={{ opacity: 0, y: '-130%' }}
          animate={{ opacity: 1, y: '0%' }}
          transition={{
            type: 'spring',
            stiffness: profile.springStiffness,
            damping: Math.max(11, profile.springDamping - 3),
            mass: 1.0,
            delay: 0.48,
          }}
          className="col-span-5 row-span-3 will-change-transform"
        >
          <PhotoFrame
            submission={slots[3]}
            orientation={getOrientation(slots[3].displayMediaUrl)}
            showMessage
            captionSize="md"
            reconnectTick={reconnectTick}
            className="w-full h-full rounded-2xl border-[#FACC15]/25"
          />
        </motion.div>
      )}

      {/* Bottom-right QR clearance */}
      <div className="col-span-3 row-span-2 pointer-events-none" aria-hidden="true" />
    </div>
  );
};

/* ============================================================================
 * 6. INFINITE GALLERY: Continuously moving panoramic ribbon wall at 60 FPS
 * ============================================================================ */
const InfiniteGallerySequence: React.FC<{
  photos: Submission[];
  getOrientation: (url: string) => PhotoOrientation;
  profile: AnimationIntensityProfile;
  reconnectTick: number;
}> = ({ photos, getOrientation, profile, reconnectTick }) => {
  const topRow = photos;
  const bottomRow = useMemo(() => [...photos].reverse(), [photos]);

  const renderTrack = (items: Submission[], reverse: boolean, rowKey: string) => {
    const doubled = [...items, ...items];
    const duration = profile.marqueeDurationSeconds + (reverse ? 5 : 0);

    return (
      <div className="w-full overflow-hidden flex-1 min-h-0 flex items-center">
        <motion.div
          animate={{ x: reverse ? ['-50%', '0%'] : ['0%', '-50%'] }}
          transition={{ duration, repeat: Infinity, ease: 'linear' }}
          className="flex items-stretch gap-4 h-full will-change-transform shrink-0"
        >
          {doubled.map((sub, i) => {
            const ori = getOrientation(sub.displayMediaUrl);
            return (
              <div
                key={`${rowKey}-${sub.id}-${i}`}
                className={`h-full shrink-0 ${
                  ori === 'landscape' ? 'aspect-[4/3]' : 'aspect-[3/4]'
                }`}
              >
                <PhotoFrame
                  submission={sub}
                  orientation={ori}
                  showMessage={false}
                  captionSize="sm"
                  reconnectTick={reconnectTick}
                  className="w-full h-full rounded-2xl border-[#FACC15]/25"
                />
              </div>
            );
          })}
        </motion.div>
      </div>
    );
  };

  return (
    <div className="w-full h-full flex flex-col gap-4 pb-20">
      {renderTrack(topRow, false, 'inf-top')}
      {photos.length >= 4 && renderTrack(bottomRow, true, 'inf-bottom')}
    </div>
  );
};

/* ============================================================================
 * 7. POLAROID RAIN: Individual archival snapshots descending into a scrapbook
 * ============================================================================ */
const RAIN_SLOTS = [
  { left: '4%', top: '6%', rotate: -4.2, width: '24%' },
  { left: '26%', top: '4%', rotate: 3.1, width: '25%' },
  { left: '49%', top: '7%', rotate: -2.4, width: '23%' },
  { left: '71%', top: '5%', rotate: 4.5, width: '24%' },
  { left: '14%', top: '47%', rotate: 2.8, width: '24%' },
  { left: '40%', top: '45%', rotate: -3.5, width: '25%' },
];

const PolaroidRainSequence: React.FC<{
  photos: Submission[];
  getOrientation: (url: string) => PhotoOrientation;
  profile: AnimationIntensityProfile;
  sequenceSeed: number;
  reconnectTick: number;
}> = ({ photos, getOrientation, profile, sequenceSeed, reconnectTick }) => {
  const visible = photos.slice(0, 6);

  return (
    <div className="relative w-full h-full overflow-hidden">
      {visible.map((sub, idx) => {
        const slot = RAIN_SLOTS[(idx + sequenceSeed) % RAIN_SLOTS.length];
        const orientation = getOrientation(sub.displayMediaUrl);
        const aspectClass =
          orientation === 'landscape'
            ? 'aspect-[4/3]'
            : orientation === 'square'
            ? 'aspect-square'
            : 'aspect-[3/4]';

        const finalRotate = (slot.rotate * profile.maxRotationDeg) / 4.5;

        return (
          <motion.div
            key={`rain-${sub.id}-${idx}`}
            initial={{
              opacity: 0,
              y: '-110%',
              x: idx % 2 === 0 ? -24 : 24,
              rotate: finalRotate * 2.2,
            }}
            animate={{
              opacity: 1,
              y: '0%',
              x: 0,
              rotate: finalRotate,
            }}
            transition={{
              duration: 1.05,
              delay: idx * 0.42,
              ease: [0.16, 1, 0.3, 1],
            }}
            style={{ left: slot.left, top: slot.top, width: slot.width, zIndex: 10 + idx }}
            className="absolute bg-[#F6F5F0] text-[#0B0B0F] p-2.5 pb-3.5 rounded-sm shadow-[0_24px_60px_rgba(0,0,0,0.85)] border border-white/80 will-change-transform"
          >
            <div className={`w-full overflow-hidden bg-zinc-900 ${aspectClass}`}>
              <img
                key={`rain-img-${sub.id}-${reconnectTick}`}
                src={sub.displayMediaUrl}
                alt={sub.firstName}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover object-[50%_20%] block"
              />
            </div>
            <div className="pt-2 px-1 flex items-baseline justify-between gap-2">
              <span className="font-display font-extrabold text-sm md:text-base tracking-tight text-[#0B0B0F] truncate">
                {sub.firstName}
              </span>
              <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 shrink-0">
                {sub.occasion.replace('_', ' ')}
              </span>
            </div>
            {sub.message && (
              <p className="px-1 text-[11px] font-medium text-zinc-700 truncate mt-0.5">
                {sub.message}
              </p>
            )}
          </motion.div>
        );
      })}
    </div>
  );
};

/* ============================================================================
 * 8. PAPARAZZI FLASH: Soft golden camera flash accent + gold framed hero reveal
 * ============================================================================ */
const PaparazziFlashSequence: React.FC<{
  featuredPhoto: Submission;
  photos: Submission[];
  getOrientation: (url: string) => PhotoOrientation;
  profile: AnimationIntensityProfile;
  transitionDuration: number;
  reconnectTick: number;
}> = ({ featuredPhoto, photos, getOrientation, profile, transitionDuration, reconnectTick }) => {
  const sidePhotos = useMemo(
    () => photos.filter((p) => p.id !== featuredPhoto.id).slice(0, 3),
    [photos, featuredPhoto.id]
  );

  return (
    <div className="relative w-full h-full grid grid-cols-12 grid-rows-6 gap-4">
      <div className={`${sidePhotos.length > 0 ? 'col-span-8' : 'col-span-9'} row-span-6 relative rounded-2xl overflow-hidden border-2 border-[#FACC15]/75 bg-[#0B0B0F] shadow-[0_24px_80px_rgba(250,204,21,0.16)]`}>
        <AnimatePresence initial={false}>
          <motion.div
            key={`pap-${featuredPhoto.id}`}
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: transitionDuration * 0.75, ease: [0.16, 1, 0.3, 1] }}
            className="absolute inset-0 flex items-center justify-center"
          >
            <PhotoFrame
              submission={featuredPhoto}
              fit={getOrientation(featuredPhoto.displayMediaUrl) === 'landscape' ? 'contain' : 'cover'}
              orientation={getOrientation(featuredPhoto.displayMediaUrl)}
              showMessage
              captionSize="lg"
              reconnectTick={reconnectTick}
              className="w-full h-full border-0"
            />
            {/* Brief soft gold camera-flash illumination (capped opacity, never harsh strobe) */}
            <motion.div
              key={`pap-flash-${featuredPhoto.id}`}
              initial={{ opacity: profile.flashMaxOpacity }}
              animate={{ opacity: 0 }}
              transition={{ duration: 0.55, ease: 'easeOut' }}
              className="absolute inset-0 bg-[#FEF08A] pointer-events-none"
            />
          </motion.div>
        </AnimatePresence>
      </div>

      {sidePhotos.length > 0 && (
        <div className="col-span-4 row-span-4 grid grid-cols-1 gap-3">
          {sidePhotos.slice(0, 2).map((sub) => (
            <PhotoFrame
              key={`pap-side-${sub.id}`}
              submission={sub}
              orientation={getOrientation(sub.displayMediaUrl)}
              captionSize="sm"
              reconnectTick={reconnectTick}
              className="w-full h-full rounded-2xl"
            />
          ))}
        </div>
      )}

      <div className="col-span-4 row-span-2 pointer-events-none" aria-hidden="true" />
    </div>
  );
};

/* ============================================================================
 * 9. MAGAZINE REVEAL: Editorial curtain panels slide apart to unveil collage
 * ============================================================================ */
const MagazineRevealSequence: React.FC<{
  featuredPhoto: Submission;
  photos: Submission[];
  getOrientation: (url: string) => PhotoOrientation;
  profile: AnimationIntensityProfile;
  reconnectTick: number;
}> = ({ featuredPhoto, photos, getOrientation, profile, reconnectTick }) => {
  const ordered = useMemo(() => {
    const others = photos.filter((p) => p.id !== featuredPhoto.id);
    return [featuredPhoto, ...others].slice(0, 4);
  }, [photos, featuredPhoto]);

  return (
    <div className="relative w-full h-full overflow-hidden">
      {/* Underlying Editorial Magazine Spread */}
      <div className="w-full h-full grid grid-cols-12 grid-rows-6 gap-4">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.85, delay: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className={`${ordered.length === 1 ? 'col-span-9' : 'col-span-5'} row-span-6`}
        >
          <PhotoFrame
            submission={ordered[0]}
            orientation={getOrientation(ordered[0].displayMediaUrl)}
            showMessage
            captionSize="lg"
            reconnectTick={reconnectTick}
            className="w-full h-full rounded-xl border-[#FACC15]/40"
          />
        </motion.div>

        {ordered[1] && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.85, delay: 0.3, ease: [0.16, 1, 0.3, 1] }}
            className={`${ordered.length === 2 ? 'col-span-7 row-span-4' : 'col-span-4 row-span-3'} flex flex-col gap-2.5`}
          >
            <div className="border-b border-[#FACC15]/45 pb-1.5 flex items-baseline justify-between shrink-0">
              <span className="font-brand text-xs tracking-[0.2em] uppercase text-[#FACC15] font-bold">
                Soho Edition
              </span>
              <span className="text-[11px] font-medium text-zinc-400">
                Tonight&apos;s Stage Moments
              </span>
            </div>
            <PhotoFrame
              submission={ordered[1]}
              orientation={getOrientation(ordered[1].displayMediaUrl)}
              showMessage
              captionSize="sm"
              reconnectTick={reconnectTick}
              className="flex-1 rounded-xl"
            />
          </motion.div>
        )}

        {ordered[2] && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.85, delay: 0.38, ease: [0.16, 1, 0.3, 1] }}
            className="col-span-3 row-span-4"
          >
            <PhotoFrame
              submission={ordered[2]}
              orientation={getOrientation(ordered[2].displayMediaUrl)}
              captionSize="sm"
              reconnectTick={reconnectTick}
              className="w-full h-full rounded-xl"
            />
          </motion.div>
        )}

        {ordered[3] && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.85, delay: 0.45, ease: [0.16, 1, 0.3, 1] }}
            className="col-span-4 row-span-3"
          >
            <PhotoFrame
              submission={ordered[3]}
              orientation={getOrientation(ordered[3].displayMediaUrl)}
              showMessage
              captionSize="md"
              reconnectTick={reconnectTick}
              className="w-full h-full rounded-xl border-[#FACC15]/25"
            />
          </motion.div>
        )}

        <div className="col-span-3 row-span-2 pointer-events-none" aria-hidden="true" />
      </div>

      {/* Sliding Split Panels with Gold Hairline Seam */}
      {profile.tier !== 'lite' && (
        <>
          <motion.div
            initial={{ x: '0%' }}
            animate={{ x: '-102%' }}
            transition={{ duration: 0.95, ease: [0.16, 1, 0.3, 1] }}
            className="absolute inset-y-0 left-0 w-1/2 bg-[#0B0B0F] border-r border-[#FACC15]/60 z-30 pointer-events-none will-change-transform"
          />
          <motion.div
            initial={{ x: '0%' }}
            animate={{ x: '102%' }}
            transition={{ duration: 0.95, ease: [0.16, 1, 0.3, 1] }}
            className="absolute inset-y-0 right-0 w-1/2 bg-[#0B0B0F] border-l border-[#FACC15]/60 z-30 pointer-events-none will-change-transform"
          />
        </>
      )}
    </div>
  );
};

/* ============================================================================
 * 10. PHOTO TUNNEL: Photographs travel forward through a 3D perspective tunnel
 * ============================================================================ */
const TUNNEL_LANES = [
  { xStart: '-10%', xEnd: '-30%', yStart: '-8%', yEnd: '-22%' },
  { xStart: '10%', xEnd: '28%', yStart: '-10%', yEnd: '-24%' },
  { xStart: '-8%', xEnd: '-28%', yStart: '10%', yEnd: '18%' },
  { xStart: '8%', xEnd: '22%', yStart: '8%', yEnd: '12%' },
];

const PhotoTunnelSequence: React.FC<{
  photos: Submission[];
  getOrientation: (url: string) => PhotoOrientation;
  profile: AnimationIntensityProfile;
  photoDurationSeconds: number;
  reconnectTick: number;
}> = ({ photos, getOrientation, profile, photoDurationSeconds, reconnectTick }) => {
  const visible = photos.slice(0, 4);
  const travelDuration = Math.max(6, photoDurationSeconds * 1.15);

  return (
    <div
      className="relative w-full h-full flex items-center justify-center overflow-hidden"
      style={{ perspective: profile.enable3DTransforms ? '1100px' : undefined }}
    >
      {/* Subtle architectural concentric gold tunnel guides */}
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none" aria-hidden="true">
        <div className="w-[34%] h-[34%] rounded-2xl border border-[#FACC15]/12" />
        <div className="absolute w-[62%] h-[62%] rounded-2xl border border-[#FACC15]/10" />
        <div className="absolute w-[88%] h-[88%] rounded-2xl border border-[#FACC15]/8" />
      </div>

      {visible.map((sub, idx) => {
        const lane = TUNNEL_LANES[idx % TUNNEL_LANES.length];
        return (
          <motion.div
            key={`tunnel-${sub.id}-${idx}`}
            initial={{
              opacity: 0,
              scale: 0.34,
              x: lane.xStart,
              y: lane.yStart,
              z: profile.enable3DTransforms ? -420 : 0,
            }}
            animate={{
              opacity: [0, 1, 1, 0],
              scale: [0.34, 0.72, 1.04, 1.18],
              x: [lane.xStart, lane.xEnd],
              y: [lane.yStart, lane.yEnd],
              z: profile.enable3DTransforms ? [-420, 0, 160] : 0,
            }}
            transition={{
              duration: travelDuration,
              repeat: Infinity,
              delay: idx * (travelDuration / Math.max(1, visible.length)),
              ease: 'easeInOut',
            }}
            className="absolute w-[42%] h-[58%] will-change-transform"
          >
            <PhotoFrame
              submission={sub}
              orientation={getOrientation(sub.displayMediaUrl)}
              showMessage={false}
              captionSize="md"
              reconnectTick={reconnectTick}
              className="w-full h-full rounded-2xl border-[#FACC15]/45 shadow-[0_24px_80px_rgba(0,0,0,0.92)]"
            />
          </motion.div>
        );
      })}
    </div>
  );
};

/* ============================================================================
 * 11. FLOATING MEMORIES: Layered parallax depth drift across the 16:9 canvas
 * ============================================================================ */
const MEMORY_PLANES = [
  { left: '4%', top: '8%', width: '28%', height: '52%', scale: 0.92, z: 10, driftX: 18, driftY: -12, opacity: 0.82 },
  { left: '34%', top: '4%', width: '36%', height: '62%', scale: 1.0, z: 30, driftX: -24, driftY: 14, opacity: 1 },
  { left: '72%', top: '6%', width: '24%', height: '52%', scale: 0.9, z: 15, driftX: 14, driftY: 10, opacity: 0.85 },
  { left: '12%', top: '56%', width: '28%', height: '38%', scale: 0.96, z: 25, driftX: 22, driftY: -10, opacity: 0.95 },
  { left: '43%', top: '56%', width: '27%', height: '38%', scale: 0.88, z: 12, driftX: -16, driftY: -14, opacity: 0.88 },
];

const FloatingMemoriesSequence: React.FC<{
  photos: Submission[];
  getOrientation: (url: string) => PhotoOrientation;
  profile: AnimationIntensityProfile;
  sequenceSeed: number;
  reconnectTick: number;
}> = ({ photos, getOrientation, profile, sequenceSeed, reconnectTick }) => {
  const visible = photos.slice(0, Math.min(profile.maxVisibleCards, 5));

  return (
    <div className="relative w-full h-full overflow-hidden">
      {visible.map((sub, idx) => {
        const plane = MEMORY_PLANES[idx % MEMORY_PLANES.length];
        const dx = plane.driftX * profile.driftMultiplier * (sequenceSeed % 2 === 0 ? 1 : -1);
        const dy = plane.driftY * profile.driftMultiplier;

        return (
          <motion.div
            key={`mem-${sub.id}-${idx}`}
            initial={{ opacity: 0, scale: plane.scale * 0.94 }}
            animate={{
              opacity: plane.opacity,
              scale: plane.scale,
              x: [-dx, dx, -dx],
              y: [dy, -dy, dy],
            }}
            transition={{
              opacity: { duration: 0.8, delay: idx * 0.1 },
              x: { duration: 13 + idx * 2, repeat: Infinity, ease: 'easeInOut' },
              y: { duration: 11 + idx * 1.7, repeat: Infinity, ease: 'easeInOut' },
            }}
            style={{
              left: plane.left,
              top: plane.top,
              width: plane.width,
              height: plane.height,
              zIndex: plane.z,
            }}
            className="absolute will-change-transform"
          >
            <PhotoFrame
              submission={sub}
              orientation={getOrientation(sub.displayMediaUrl)}
              showMessage={idx === 1}
              captionSize={idx === 1 ? 'md' : 'sm'}
              reconnectTick={reconnectTick}
              className="w-full h-full rounded-2xl border-[#FACC15]/25 shadow-[0_24px_70px_rgba(0,0,0,0.88)]"
            />
          </motion.div>
        );
      })}
    </div>
  );
};

/* ============================================================================
 * 12. GOLDEN SPOTLIGHT: Randomly spotlights one photo forward while others recede
 * ============================================================================ */
const GoldenSpotlightSequence: React.FC<{
  photos: Submission[];
  getOrientation: (url: string) => PhotoOrientation;
  profile: AnimationIntensityProfile;
  photoDurationSeconds: number;
  reconnectTick: number;
}> = ({ photos, getOrientation, profile, photoDurationSeconds, reconnectTick }) => {
  const visible = photos.slice(0, 5);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (visible.length <= 1) return;
    const ms = Math.max(3500, Math.round((photoDurationSeconds * 1000) / 1.5));
    const timer = setInterval(() => {
      setActiveIndex((prev) => {
        if (visible.length <= 1) return 0;
        let next = Math.floor(Math.random() * visible.length);
        if (next === prev) next = (prev + 1) % visible.length;
        return next;
      });
    }, ms);
    return () => clearInterval(timer);
  }, [visible.length, photoDurationSeconds]);

  const gridPlacements = [
    'col-span-4 row-span-4',
    'col-span-5 row-span-3',
    'col-span-3 row-span-4',
    'col-span-5 row-span-3',
    'col-span-4 row-span-2',
  ];

  return (
    <div className="w-full h-full grid grid-cols-12 grid-rows-6 gap-4">
      {visible.map((sub, idx) => {
        const isHighlighted = idx === activeIndex % visible.length;
        return (
          <motion.div
            key={`gspot-${sub.id}-${idx}`}
            animate={{
              scale: isHighlighted ? 1 + 0.04 * profile.driftMultiplier : 0.94,
              opacity: isHighlighted ? 1 : 0.42,
              zIndex: isHighlighted ? 30 : 10,
            }}
            transition={{ duration: 0.75, ease: [0.16, 1, 0.3, 1] }}
            className={`${gridPlacements[idx % gridPlacements.length]} relative will-change-transform`}
          >
            <PhotoFrame
              submission={sub}
              orientation={getOrientation(sub.displayMediaUrl)}
              showMessage={isHighlighted}
              captionSize={isHighlighted ? 'md' : 'sm'}
              reconnectTick={reconnectTick}
              className={`w-full h-full rounded-2xl transition-colors duration-500 ${
                isHighlighted
                  ? 'border-2 border-[#FACC15] shadow-[0_0_45px_rgba(250,204,21,0.28)]'
                  : 'border border-white/10'
              }`}
            />
          </motion.div>
        );
      })}

      {/* Bottom-right QR clearance */}
      <div className="col-span-3 row-span-2 pointer-events-none" aria-hidden="true" />
    </div>
  );
};
