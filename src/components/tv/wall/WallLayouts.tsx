import React, { useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Submission, TVWallLayout, TVWallTransitionSpeed } from '../../../types';
import { PhotoOrientation } from '../../../utils/photoPreloader';
import { PhotoFrame } from './PhotoFrame';

interface WallLayoutProps {
  layout: TVWallLayout;
  photos: Submission[];
  featuredPhoto: Submission;
  getOrientation: (url: string) => PhotoOrientation;
  transitionSpeed: TVWallTransitionSpeed;
  photoDurationSeconds: number;
  reconnectTick: number;
}

export function getTransitionDuration(speed: TVWallTransitionSpeed): number {
  if (speed === 'fast') return 0.4;
  if (speed === 'cinematic') return 1.15;
  return 0.75;
}

/**
 * Picks photos for landscape vs portrait slots intelligently without duplicates
 * when enough unique photos are available.
 */
function assignPhotosToSlots(
  pool: Submission[],
  slotExpectations: PhotoOrientation[],
  getOrientation: (url: string) => PhotoOrientation
): Submission[] {
  if (pool.length === 0) return [];
  const unused = [...pool];
  const assigned: (Submission | null)[] = new Array(
    Math.min(slotExpectations.length, pool.length)
  ).fill(null);

  // First pass: exact orientation matches
  for (let idx = 0; idx < assigned.length; idx++) {
    const expected = slotExpectations[idx];
    const matchIndex = unused.findIndex(
      (s) => getOrientation(s.displayMediaUrl) === expected
    );
    if (matchIndex !== -1) {
      assigned[idx] = unused[matchIndex];
      unused.splice(matchIndex, 1);
    }
  }

  // Second pass: fill remaining slots strictly from unique unused photos
  for (let i = 0; i < assigned.length; i++) {
    if (!assigned[i] && unused.length > 0) {
      assigned[i] = unused.shift()!;
    }
  }

  return assigned.filter(Boolean) as Submission[];
}

export const WallLayoutRenderer: React.FC<WallLayoutProps> = ({
  layout,
  photos,
  featuredPhoto,
  getOrientation,
  transitionSpeed,
  photoDurationSeconds,
  reconnectTick,
}) => {
  const duration = getTransitionDuration(transitionSpeed);

  const layoutVariants = {
    initial: { opacity: 0, scale: 0.985 },
    animate: { opacity: 1, scale: 1 },
    exit: { opacity: 0, scale: 1.015 },
  };

  return (
    <motion.div
      key={`layout-${layout}`}
      variants={layoutVariants}
      initial="initial"
      animate="animate"
      exit="exit"
      transition={{ duration, ease: [0.16, 1, 0.3, 1] }}
      className="absolute inset-0 w-full h-full"
    >
      {layout === 'mosaic' && (
        <LiveMosaicLayout
          photos={photos}
          getOrientation={getOrientation}
          reconnectTick={reconnectTick}
        />
      )}
      {layout === 'spotlight' && (
        <SpotlightLayout
          featuredPhoto={featuredPhoto}
          photos={photos}
          getOrientation={getOrientation}
          duration={duration}
          reconnectTick={reconnectTick}
        />
      )}
      {layout === 'polaroid' && (
        <PolaroidWallLayout
          photos={photos}
          getOrientation={getOrientation}
          reconnectTick={reconnectTick}
        />
      )}
      {layout === 'cinema' && (
        <CinemaModeLayout
          photo={featuredPhoto}
          getOrientation={getOrientation}
          duration={duration}
          photoDurationSeconds={photoDurationSeconds}
          reconnectTick={reconnectTick}
        />
      )}
      {layout === 'magazine' && (
        <MagazineCollageLayout
          photos={photos}
          featuredPhoto={featuredPhoto}
          getOrientation={getOrientation}
          reconnectTick={reconnectTick}
        />
      )}
    </motion.div>
  );
};

/* ============================================================================
 * 1. LIVE MOSAIC: Adaptive 12x6 Bento Grid matching portrait & landscape slots
 * ============================================================================ */
const LiveMosaicLayout: React.FC<{
  photos: Submission[];
  getOrientation: (url: string) => PhotoOrientation;
  reconnectTick: number;
}> = ({ photos, getOrientation, reconnectTick }) => {
  const slots = useMemo(
    () =>
      assignPhotosToSlots(
        photos,
        ['portrait', 'landscape', 'portrait', 'landscape', 'landscape'],
        getOrientation
      ),
    [photos, getOrientation]
  );

  if (slots.length === 0) return null;

  if (slots.length === 1) {
    return (
      <div className="w-full h-full grid grid-cols-12 grid-rows-6 gap-4">
        <PhotoFrame
          submission={slots[0]}
          fit="contain"
          orientation={getOrientation(slots[0].displayMediaUrl)}
          showMessage
          captionSize="lg"
          reconnectTick={reconnectTick}
          className="col-span-9 row-span-6 rounded-2xl border-[#FACC15]/30"
        />
        <div className="col-span-3 row-span-6 pointer-events-none" aria-hidden="true" />
      </div>
    );
  }

  if (slots.length === 2) {
    return (
      <div className="w-full h-full grid grid-cols-12 grid-rows-6 gap-4">
        <PhotoFrame
          submission={slots[0]}
          orientation={getOrientation(slots[0].displayMediaUrl)}
          showMessage
          captionSize="lg"
          reconnectTick={reconnectTick}
          className="col-span-6 row-span-6 rounded-2xl border-[#FACC15]/30"
        />
        <PhotoFrame
          submission={slots[1]}
          orientation={getOrientation(slots[1].displayMediaUrl)}
          showMessage
          captionSize="md"
          reconnectTick={reconnectTick}
          className="col-span-6 row-span-4 rounded-2xl"
        />
        <div className="col-span-6 row-span-2 pointer-events-none" aria-hidden="true" />
      </div>
    );
  }

  if (slots.length === 3) {
    return (
      <div className="w-full h-full grid grid-cols-12 grid-rows-6 gap-3.5">
        <PhotoFrame
          submission={slots[0]}
          orientation={getOrientation(slots[0].displayMediaUrl)}
          showMessage
          captionSize="lg"
          reconnectTick={reconnectTick}
          className="col-span-5 row-span-6 rounded-2xl border-[#FACC15]/30"
        />
        <PhotoFrame
          submission={slots[1]}
          orientation={getOrientation(slots[1].displayMediaUrl)}
          showMessage
          captionSize="md"
          reconnectTick={reconnectTick}
          className="col-span-7 row-span-4 rounded-2xl"
        />
        <PhotoFrame
          submission={slots[2]}
          orientation={getOrientation(slots[2].displayMediaUrl)}
          captionSize="sm"
          reconnectTick={reconnectTick}
          className="col-span-4 row-span-2 rounded-2xl"
        />
        <div className="col-span-3 row-span-2 pointer-events-none" aria-hidden="true" />
      </div>
    );
  }

  if (slots.length === 4) {
    return (
      <div className="w-full h-full grid grid-cols-12 grid-rows-6 gap-3.5">
        <PhotoFrame
          submission={slots[0]}
          orientation={getOrientation(slots[0].displayMediaUrl)}
          showMessage
          captionSize="md"
          reconnectTick={reconnectTick}
          className="col-span-4 row-span-6 rounded-2xl border-[#FACC15]/25"
        />
        <PhotoFrame
          submission={slots[1]}
          orientation={getOrientation(slots[1].displayMediaUrl)}
          showMessage
          captionSize="md"
          reconnectTick={reconnectTick}
          className="col-span-5 row-span-3 rounded-2xl"
        />
        <PhotoFrame
          submission={slots[2]}
          orientation={getOrientation(slots[2].displayMediaUrl)}
          captionSize="sm"
          reconnectTick={reconnectTick}
          className="col-span-3 row-span-4 rounded-2xl"
        />
        <PhotoFrame
          submission={slots[3]}
          orientation={getOrientation(slots[3].displayMediaUrl)}
          showMessage
          captionSize="md"
          reconnectTick={reconnectTick}
          className="col-span-5 row-span-3 rounded-2xl border-[#FACC15]/20"
        />
        <div className="col-span-3 row-span-2 pointer-events-none" aria-hidden="true" />
      </div>
    );
  }

  return (
    <div className="w-full h-full grid grid-cols-12 grid-rows-6 gap-3.5">
      {/* Slot 0: Left Tall Portrait (cols 1-4, rows 1-4) */}
      <PhotoFrame
        submission={slots[0]}
        orientation={getOrientation(slots[0].displayMediaUrl)}
        showMessage
        captionSize="md"
        reconnectTick={reconnectTick}
        className="col-span-4 row-span-4 rounded-2xl border-[#FACC15]/25"
      />

      {/* Slot 1: Top Center Wide Landscape (cols 5-9, rows 1-3) */}
      <PhotoFrame
        submission={slots[1]}
        orientation={getOrientation(slots[1].displayMediaUrl)}
        showMessage
        captionSize="md"
        reconnectTick={reconnectTick}
        className="col-span-5 row-span-3 rounded-2xl"
      />

      {/* Slot 2: Top Right Portrait (cols 10-12, rows 1-4) */}
      <PhotoFrame
        submission={slots[2]}
        orientation={getOrientation(slots[2].displayMediaUrl)}
        captionSize="sm"
        reconnectTick={reconnectTick}
        className="col-span-3 row-span-4 rounded-2xl"
      />

      {/* Slot 3: Mid-Bottom Center Landscape (cols 5-9, rows 4-6) */}
      <PhotoFrame
        submission={slots[3]}
        orientation={getOrientation(slots[3].displayMediaUrl)}
        showMessage
        captionSize="md"
        reconnectTick={reconnectTick}
        className="col-span-5 row-span-3 rounded-2xl border-[#FACC15]/20"
      />

      {/* Slot 4: Bottom Left Wide Landscape (cols 1-4, rows 5-6) */}
      <PhotoFrame
        submission={slots[4]}
        orientation={getOrientation(slots[4].displayMediaUrl)}
        captionSize="sm"
        reconnectTick={reconnectTick}
        className="col-span-4 row-span-2 rounded-2xl"
      />

      {/* Bottom-Right cols 10-12 rows 5-6 reserved cleanly for docked QR Panel */}
      <div className="col-span-3 row-span-2 pointer-events-none" aria-hidden="true" />
    </div>
  );
};

/* ============================================================================
 * 2. SPOTLIGHT: One large featured photograph + smaller companion strip
 * ============================================================================ */
const SpotlightLayout: React.FC<{
  featuredPhoto: Submission;
  photos: Submission[];
  getOrientation: (url: string) => PhotoOrientation;
  duration: number;
  reconnectTick: number;
}> = ({ featuredPhoto, photos, getOrientation, duration, reconnectTick }) => {
  const companions = useMemo(() => {
    return photos.filter((p) => p.id !== featuredPhoto.id).slice(0, 3);
  }, [photos, featuredPhoto.id]);

  const featuredOrientation = getOrientation(featuredPhoto.displayMediaUrl);
  const heroColClass = companions.length === 0 ? 'col-span-9 row-span-6' : 'col-span-8 row-span-6';

  return (
    <div className="w-full h-full grid grid-cols-12 grid-rows-6 gap-4">
      {/* Main Hero Photograph */}
      <div className={`${heroColClass} relative rounded-2xl overflow-hidden bg-[#0F0F15] border border-[#FACC15]/35 shadow-2xl`}>
        <AnimatePresence initial={false}>
          <motion.div
            key={`spot-hero-${featuredPhoto.id}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration, ease: [0.16, 1, 0.3, 1] }}
            className="absolute inset-0 flex items-center justify-center"
          >
            <img
              src={featuredPhoto.displayMediaUrl}
              alt={featuredPhoto.firstName}
              referrerPolicy="no-referrer"
              className={
                featuredOrientation === 'portrait'
                  ? 'h-full w-full object-cover object-[50%_18%]'
                  : 'w-full h-full object-contain bg-[#0B0B0F]'
              }
            />
            <div className="absolute inset-x-0 bottom-0 pt-20 pb-6 px-7 bg-gradient-to-t from-[#0B0B0F] via-[#0B0B0F]/70 to-transparent pointer-events-none">
              <div className="text-xs font-display font-bold uppercase tracking-[0.18em] text-[#FACC15]">
                {featuredPhoto.occasion.replace('_', ' ')}
              </div>
              <div className="flex items-baseline gap-3 mt-1">
                <h2 className="text-3xl md:text-5xl font-display font-black text-white tracking-tight">
                  {featuredPhoto.firstName}
                </h2>
                {featuredPhoto.groupName && (
                  <span className="text-sm md:text-base font-semibold text-zinc-300">
                    · {featuredPhoto.groupName}
                  </span>
                )}
              </div>
              {featuredPhoto.message && (
                <p className="text-base md:text-xl font-medium text-zinc-100 mt-2 max-w-2xl line-clamp-2">
                  "{featuredPhoto.message}"
                </p>
              )}
            </div>
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Right Column: Companion Photos in rows 1-4 (leaving rows 5-6 for QR panel) */}
      {companions.length > 0 ? (
        <div className="col-span-4 row-span-4 grid grid-cols-2 grid-rows-2 gap-3.5">
          {companions[0] && (
            <PhotoFrame
              submission={companions[0]}
              orientation={getOrientation(companions[0].displayMediaUrl)}
              captionSize="sm"
              reconnectTick={reconnectTick}
              className={`${
                companions.length === 1 ? 'col-span-2 row-span-2' : 'col-span-2 row-span-1'
              } rounded-2xl`}
            />
          )}
          {companions[1] && (
            <PhotoFrame
              submission={companions[1]}
              orientation={getOrientation(companions[1].displayMediaUrl)}
              captionSize="sm"
              reconnectTick={reconnectTick}
              className={`${
                companions.length === 2 ? 'col-span-2 row-span-1' : 'col-span-1 row-span-1'
              } rounded-2xl`}
            />
          )}
          {companions[2] && (
            <PhotoFrame
              submission={companions[2]}
              orientation={getOrientation(companions[2].displayMediaUrl)}
              captionSize="sm"
              reconnectTick={reconnectTick}
              className="col-span-1 row-span-1 rounded-2xl"
            />
          )}
        </div>
      ) : (
        <div className="col-span-3 row-span-4 pointer-events-none" aria-hidden="true" />
      )}

      {/* Bottom-Right rows 5-6 reserved cleanly for docked QR Panel */}
      <div className="col-span-4 row-span-2 pointer-events-none" aria-hidden="true" />
    </div>
  );
};

/* ============================================================================
 * 3. POLAROID WALL: Overlapping tactile archival prints with gentle motion
 * ============================================================================ */
const POLAROID_SLOTS = [
  { left: '3%', top: '7%', rotate: -4.5, width: '24%', z: 10, floatY: -7, delay: 0 },
  { left: '25%', top: '4%', rotate: 2.8, width: '25%', z: 20, floatY: 6, delay: 0.4 },
  { left: '49%', top: '8%', rotate: -2.6, width: '23%', z: 15, floatY: -6, delay: 0.8 },
  { left: '71%', top: '5%', rotate: 4.2, width: '24%', z: 12, floatY: 5, delay: 1.2 },
  { left: '12%', top: '48%', rotate: 3.1, width: '24%', z: 25, floatY: -5, delay: 0.6 },
  { left: '39%', top: '46%', rotate: -3.8, width: '25%', z: 30, floatY: 7, delay: 1.0 },
];

const PolaroidWallLayout: React.FC<{
  photos: Submission[];
  getOrientation: (url: string) => PhotoOrientation;
  reconnectTick: number;
}> = ({ photos, getOrientation, reconnectTick }) => {
  const visible = photos.slice(0, 6);

  return (
    <div className="relative w-full h-full overflow-hidden">
      {visible.map((sub, idx) => {
        const slot = POLAROID_SLOTS[idx % POLAROID_SLOTS.length];
        const orientation = getOrientation(sub.displayMediaUrl);
        const aspectClass =
          orientation === 'landscape'
            ? 'aspect-[4/3]'
            : orientation === 'square'
            ? 'aspect-square'
            : 'aspect-[3/4]';

        return (
          <motion.div
            key={`polaroid-${sub.id}-${idx}`}
            initial={{ opacity: 0, scale: 0.92, rotate: slot.rotate - 2 }}
            animate={{
              opacity: 1,
              scale: 1,
              rotate: slot.rotate,
              y: [0, slot.floatY, 0],
            }}
            transition={{
              opacity: { duration: 0.6, delay: idx * 0.06 },
              scale: { duration: 0.6, delay: idx * 0.06, ease: [0.16, 1, 0.3, 1] },
              y: { duration: 7 + idx * 0.7, repeat: Infinity, ease: 'easeInOut', delay: slot.delay },
            }}
            style={{
              left: slot.left,
              top: slot.top,
              width: slot.width,
              zIndex: slot.z,
            }}
            className="absolute bg-[#F6F5F0] text-[#0B0B0F] p-2.5 pb-3.5 rounded-sm shadow-[0_24px_60px_rgba(0,0,0,0.85)] border border-white/80 will-change-transform"
          >
            <div className={`w-full overflow-hidden bg-zinc-900 ${aspectClass}`}>
              <img
                key={`pol-img-${sub.id}-${reconnectTick}`}
                src={sub.displayMediaUrl}
                alt={sub.firstName}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover object-[50%_20%] block"
              />
            </div>
            <div className="pt-2.5 px-1 flex items-baseline justify-between gap-2">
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
 * 4. CINEMA MODE: Large immersive individual photograph, zero crop/stretch
 * ============================================================================ */
const CinemaModeLayout: React.FC<{
  photo: Submission;
  getOrientation: (url: string) => PhotoOrientation;
  duration: number;
  photoDurationSeconds: number;
  reconnectTick: number;
}> = ({ photo, duration, photoDurationSeconds, reconnectTick }) => {
  return (
    <div className="relative w-full h-full overflow-hidden">
      <AnimatePresence initial={false}>
        <motion.div
          key={`cinema-${photo.id}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration, ease: [0.16, 1, 0.3, 1] }}
          className="absolute inset-0 w-full h-full flex items-center justify-center pb-8"
        >
          <motion.div
            initial={{ scale: 1 }}
            animate={{ scale: 1.03 }}
            transition={{ duration: photoDurationSeconds, ease: 'linear' }}
            className="relative w-[86%] h-[88%] flex items-center justify-center will-change-transform"
          >
            <img
              key={`cin-img-${photo.id}-${reconnectTick}`}
              src={photo.displayMediaUrl}
              alt={photo.firstName}
              referrerPolicy="no-referrer"
              className="max-h-full max-w-full w-auto h-auto object-contain block rounded-2xl border border-[#FACC15]/25 shadow-[0_30px_90px_rgba(0,0,0,0.95)]"
            />
          </motion.div>

          {/* Bottom-left Broadcast Attribution (clear of bottom-right QR panel) */}
          <div className="absolute bottom-2 left-2 max-w-xl z-20 pointer-events-none">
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
 * 5. MAGAZINE COLLAGE: Asymmetrical editorial spread with gold hairline rules
 * ============================================================================ */
const MagazineCollageLayout: React.FC<{
  photos: Submission[];
  featuredPhoto: Submission;
  getOrientation: (url: string) => PhotoOrientation;
  reconnectTick: number;
}> = ({ photos, featuredPhoto, getOrientation, reconnectTick }) => {
  const ordered = useMemo(() => {
    const others = photos.filter((p) => p.id !== featuredPhoto.id);
    const pool = [featuredPhoto, ...others];
    return assignPhotosToSlots(
      pool,
      ['portrait', 'landscape', 'landscape', 'portrait'],
      getOrientation
    );
  }, [photos, featuredPhoto, getOrientation]);

  if (ordered.length === 0) return null;

  return (
    <div className="w-full h-full grid grid-cols-12 grid-rows-6 gap-4">
      {/* Editorial Left Anchor (cols 1-5, rows 1-6) */}
      <PhotoFrame
        submission={ordered[0]}
        orientation={getOrientation(ordered[0].displayMediaUrl)}
        showMessage
        captionSize="lg"
        reconnectTick={reconnectTick}
        className={`${
          ordered.length === 1 ? 'col-span-9 row-span-6' : 'col-span-5 row-span-6'
        } rounded-xl border-[#FACC15]/40`}
      />

      {/* Center Column Editorial Masthead + Feature Landscape */}
      {ordered[1] && (
        <div
          className={`${
            ordered.length === 2 ? 'col-span-7 row-span-4' : 'col-span-4 row-span-3'
          } flex flex-col gap-3`}
        >
          <div className="border-b border-[#FACC15]/40 pb-2 flex items-baseline justify-between shrink-0">
            <span className="font-brand text-xs tracking-[0.2em] uppercase text-[#FACC15] font-bold">
              Soho Edition
            </span>
            <span className="text-[11px] font-medium text-zinc-400">
              Tonight's Stage Moments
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
        </div>
      )}

      {/* Right Column Top Portrait */}
      {ordered[2] && (
        <PhotoFrame
          submission={ordered[2]}
          orientation={getOrientation(ordered[2].displayMediaUrl)}
          captionSize="sm"
          reconnectTick={reconnectTick}
          className="col-span-3 row-span-4 rounded-xl"
        />
      )}

      {/* Center Column Bottom Staggered Photo */}
      {ordered[3] && (
        <PhotoFrame
          submission={ordered[3]}
          orientation={getOrientation(ordered[3].displayMediaUrl)}
          showMessage
          captionSize="md"
          reconnectTick={reconnectTick}
          className="col-span-4 row-span-3 rounded-xl border-[#FACC15]/25"
        />
      )}

      {/* Bottom-Right reserved cleanly for docked QR Panel */}
      <div className="col-span-3 row-span-2 pointer-events-none" aria-hidden="true" />
    </div>
  );
};
