import React, { useState, useEffect } from 'react';
import { Submission } from '../../../types';
import { PhotoOrientation } from '../../../utils/photoPreloader';

interface PhotoFrameProps {
  submission: Submission;
  fit?: 'cover' | 'contain';
  orientation?: PhotoOrientation;
  showCaption?: boolean;
  showMessage?: boolean;
  captionSize?: 'sm' | 'md' | 'lg';
  className?: string;
  imgClassName?: string;
  reconnectTick?: number;
}

/**
 * Pure, respectful photograph frame for London Karaoke Club TV Photo Wall.
 * - Never stretches photos or applies artificial filters/effects/cutouts.
 * - Preserves faces with upper-center focal framing (50% 20%) in cover mode,
 *   or full-frame containment in cinema/spotlight mode.
 * - Automatically retries loading after transient network interruptions.
 */
export const PhotoFrame: React.FC<PhotoFrameProps> = ({
  submission,
  fit = 'cover',
  orientation = 'portrait',
  showCaption = true,
  showMessage = false,
  captionSize = 'md',
  className = '',
  imgClassName = '',
  reconnectTick = 0,
}) => {
  const [hasError, setHasError] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    setHasError(false);
  }, [submission.displayMediaUrl, reconnectTick]);

  const handleImageError = () => {
    if (retryCount < 3) {
      const delay = (retryCount + 1) * 1500;
      setTimeout(() => {
        setRetryCount((c) => c + 1);
        setHasError(false);
      }, delay);
    } else {
      setHasError(true);
    }
  };

  const nameSizeClass =
    captionSize === 'lg'
      ? 'text-2xl md:text-3xl font-black tracking-tight'
      : captionSize === 'sm'
      ? 'text-sm font-bold tracking-tight'
      : 'text-base md:text-lg font-extrabold tracking-tight';

  const msgSizeClass =
    captionSize === 'lg'
      ? 'text-base md:text-lg font-medium leading-snug'
      : captionSize === 'sm'
      ? 'text-xs font-normal leading-snug'
      : 'text-xs md:text-sm font-medium leading-snug';

  // Upper-center focal point prevents slicing foreheads/faces in portrait or landscape crops
  const focalStyle =
    fit === 'cover'
      ? orientation === 'portrait'
        ? 'object-cover object-[50%_20%]'
        : 'object-cover object-[50%_28%]'
      : 'object-contain object-center';

  return (
    <div
      className={`relative overflow-hidden bg-[#121218] border border-white/10 ${className}`}
    >
      {!hasError ? (
        <img
          key={`${submission.id}-${retryCount}-${reconnectTick}`}
          src={submission.displayMediaUrl}
          alt={`${submission.firstName} at London Karaoke Club`}
          referrerPolicy="no-referrer"
          decoding="async"
          onError={handleImageError}
          className={`w-full h-full block select-none ${focalStyle} ${imgClassName}`}
        />
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-[#121218]">
          <div className="text-xs font-display font-bold uppercase tracking-widest text-[#FACC15] mb-1">
            London Karaoke Club
          </div>
          <div className="text-lg font-display font-bold text-white">
            {submission.firstName}
          </div>
          {submission.message && (
            <p className="text-xs text-zinc-400 mt-2 max-w-xs line-clamp-3">
              "{submission.message}"
            </p>
          )}
        </div>
      )}

      {showCaption && (
        <div className="absolute inset-x-0 bottom-0 pt-10 pb-3 px-4 bg-gradient-to-t from-[#0B0B0F]/92 via-[#0B0B0F]/55 to-transparent pointer-events-none">
          <div className="flex items-baseline gap-2 text-white drop-shadow-sm">
            <span className={`font-display truncate ${nameSizeClass}`}>
              {submission.firstName}
            </span>
            {submission.groupName && (
              <span className="text-xs font-medium text-[#FACC15] truncate shrink-0">
                · {submission.groupName}
              </span>
            )}
          </div>
          {showMessage && submission.message && (
            <p className={`text-zinc-200 mt-0.5 line-clamp-2 ${msgSizeClass}`}>
              "{submission.message}"
            </p>
          )}
        </div>
      )}
    </div>
  );
};
