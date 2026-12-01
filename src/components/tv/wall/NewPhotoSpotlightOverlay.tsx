import React from 'react';
import { motion } from 'motion/react';
import { Submission } from '../../../types';
import { PhotoOrientation } from '../../../utils/photoPreloader';

interface NewPhotoSpotlightOverlayProps {
  submission: Submission;
  orientation: PhotoOrientation;
  eventName: string;
  showEventTitle: boolean;
  durationSeconds?: number;
  reconnectTick?: number;
}

/**
 * Full-screen 5-second spotlight takeover when a new photograph is captured & approved.
 * - Background wall smoothly parts underneath.
 * - Soft golden camera-flash reveal (never harsh strobe).
 * - Displays "JUST CAPTURED" in gold typography.
 * - Uses pure containment to preserve 100% of the photograph, faces, and aspect ratio.
 */
export const NewPhotoSpotlightOverlay: React.FC<NewPhotoSpotlightOverlayProps> = ({
  submission,
  orientation,
  eventName,
  showEventTitle,
  durationSeconds = 5,
  reconnectTick = 0,
}) => {
  return (
    <motion.div
      key={`new-spotlight-${submission.id}`}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
      className="absolute inset-0 z-40 bg-[#0B0B0F]/82 backdrop-blur-md flex flex-col justify-between p-6 md:p-10 overflow-hidden"
    >
      {/* Subtle architectural gold stage vignette */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(ellipse at 50% 45%, rgba(250, 204, 21, 0.12) 0%, rgba(11, 11, 15, 0) 68%)',
        }}
      />

      {/* Soft warm camera-flash reveal accent */}
      <motion.div
        key={`capture-flash-${submission.id}`}
        initial={{ opacity: 0.32 }}
        animate={{ opacity: 0 }}
        transition={{ duration: 0.55, ease: 'easeOut' }}
        className="absolute inset-0 bg-[#FEF08A] pointer-events-none"
      />

      {/* Top attribution bar with JUST CAPTURED gold typography */}
      <motion.div
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
        className="relative z-10 flex items-center justify-between"
      >
        <div className="flex items-center gap-3">
          <span className="inline-block w-2 h-2 rounded-full bg-[#FACC15]" />
          <span className="text-xs md:text-base font-display font-black tracking-[0.26em] uppercase text-[#FACC15]">
            JUST CAPTURED
          </span>
          {showEventTitle && (
            <span className="text-xs md:text-sm font-medium text-zinc-400 hidden sm:inline">
              · {eventName}
            </span>
          )}
        </div>
      </motion.div>

      {/* Main Centered Uncropped Photograph + Caption */}
      <div
        className={`relative z-10 flex-1 min-h-0 py-3 pb-16 flex items-center justify-center gap-6 md:gap-10 ${
          orientation === 'landscape' ? 'flex-col' : 'flex-col md:flex-row'
        }`}
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.88, y: 26 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.94 }}
          transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
          className={`relative flex items-center justify-center rounded-2xl overflow-hidden border-2 border-[#FACC15]/75 shadow-[0_28px_90px_rgba(0,0,0,0.95)] bg-[#0B0B0F] min-h-0 will-change-transform ${
            orientation === 'landscape'
              ? 'h-[66%] max-w-[82%]'
              : 'h-[86%] max-w-[54%]'
          }`}
        >
          <img
            key={`spotlight-img-${submission.id}-${reconnectTick}`}
            src={submission.displayMediaUrl}
            alt={submission.firstName}
            referrerPolicy="no-referrer"
            className="max-h-full max-w-full w-auto h-auto object-contain block"
          />
        </motion.div>

        {/* Clean High-Contrast Editorial Caption (keeps bottom-right clear for stationary QR) */}
        <motion.div
          initial={{ opacity: 0, x: 24 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.6, delay: 0.14, ease: [0.16, 1, 0.3, 1] }}
          className={`${
            orientation === 'landscape'
              ? 'text-center max-w-3xl'
              : 'text-left max-w-md md:pr-14'
          } space-y-2 shrink-0`}
        >
          <div className="text-xs font-display font-bold uppercase tracking-[0.22em] text-[#FACC15]">
            JUST CAPTURED · {submission.occasion.replace('_', ' ')}
          </div>
          <h2 className="text-3xl md:text-6xl font-display font-black text-white tracking-tight leading-none">
            {submission.firstName}
          </h2>
          {submission.groupName && (
            <div className="text-sm md:text-base font-semibold text-zinc-300">
              {submission.groupName}
            </div>
          )}
          {submission.message && (
            <p className="text-base md:text-2xl font-medium text-zinc-100 leading-snug pt-1">
              "{submission.message}"
            </p>
          )}
        </motion.div>
      </div>

      {/* Subtle 5-second progress bar along very bottom edge */}
      <div className="relative z-10 w-full h-1 bg-white/10 rounded-full overflow-hidden max-w-md">
        <motion.div
          key={`spotlight-progress-${submission.id}`}
          initial={{ scaleX: 0 }}
          animate={{ scaleX: 1 }}
          transition={{ duration: durationSeconds, ease: 'linear' }}
          style={{ transformOrigin: 'left center' }}
          className="h-full w-full bg-[#FACC15]"
        />
      </div>
    </motion.div>
  );
};
