import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { QRCodeSVG } from 'qrcode.react';
import { useCurrentSessionJoinUrl } from '../../common/SessionQRCode';

interface WelcomeStageScreenProps {
  eventName: string;
  venueName?: string;
  isPreview?: boolean;
}

interface PromoMessage {
  headline: string;
  subline: string;
}

const PROMO_ROTATION: PromoMessage[] = [
  {
    headline: 'BE THE FIRST ON THE BIG SCREEN.',
    subline: 'No app. No download. Just scan and snap.',
  },
  {
    headline: 'YOUR NIGHT. YOUR MOMENTS. YOUR SCREEN.',
    subline: 'Scan the QR code with your phone. Take a photo. Watch it appear live.',
  },
  {
    headline: 'NO APP. NO DOWNLOAD. JUST SCAN AND SNAP.',
    subline: 'Every approved moment appears live across the room in seconds.',
  },
  {
    headline: 'OWN THE STAGE TONIGHT.',
    subline: 'Be the first on the big screen — snap your crew now.',
  },
];

// Deterministic floating gold particle coordinates (compositor-only transform & opacity)
const GOLD_PARTICLES = [
  { id: 1, left: '8%', top: '82%', size: 3, duration: 13, delay: 0, driftX: 12 },
  { id: 2, left: '14%', top: '70%', size: 2, duration: 16, delay: 1.5, driftX: -10 },
  { id: 3, left: '22%', top: '88%', size: 4, duration: 14, delay: 0.8, driftX: 16 },
  { id: 4, left: '29%', top: '76%', size: 2, duration: 18, delay: 2.4, driftX: -14 },
  { id: 5, left: '36%', top: '90%', size: 3, duration: 15, delay: 1.1, driftX: 8 },
  { id: 6, left: '44%', top: '84%', size: 2, duration: 17, delay: 3.1, driftX: -8 },
  { id: 7, left: '56%', top: '86%', size: 3, duration: 14, delay: 0.4, driftX: 10 },
  { id: 8, left: '64%', top: '78%', size: 2, duration: 19, delay: 2.0, driftX: -12 },
  { id: 9, left: '71%', top: '91%', size: 4, duration: 15, delay: 1.8, driftX: 14 },
  { id: 10, left: '78%', top: '74%', size: 2, duration: 16, delay: 0.6, driftX: -16 },
  { id: 11, left: '85%', top: '87%', size: 3, duration: 13, delay: 2.9, driftX: 10 },
  { id: 12, left: '92%', top: '80%', size: 3, duration: 17, delay: 1.3, driftX: -10 },
  { id: 13, left: '18%', top: '52%', size: 2, duration: 15, delay: 3.6, driftX: 12 },
  { id: 14, left: '82%', top: '56%', size: 2, duration: 16, delay: 2.7, driftX: -12 },
];

export const WelcomeStageScreen: React.FC<WelcomeStageScreenProps> = ({
  eventName,
  venueName = 'London Karaoke Club',
  isPreview = false,
}) => {
  const { joinUrl } = useCurrentSessionJoinUrl();
  const shouldReduceMotion = useReducedMotion();
  const [promoIndex, setPromoIndex] = useState(0);
  const [logoError, setLogoError] = useState(false);

  // Rotate short promotional messages cleanly every 8 seconds
  useEffect(() => {
    const interval = setInterval(() => {
      setPromoIndex((prev) => (prev + 1) % PROMO_ROTATION.length);
    }, 8000);
    return () => clearInterval(interval);
  }, []);

  const currentPromo = PROMO_ROTATION[promoIndex];
  const qrSize = isPreview ? 98 : 216;

  return (
    <motion.section
      key="lkc-empty-welcome-stage"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
      aria-label={`${venueName} Welcome Screen`}
      className={`relative w-full h-full overflow-hidden bg-[#07070A] flex flex-col items-center justify-between text-center select-none ${
        isPreview ? 'px-5 py-3.5' : 'px-10 py-7 md:px-16 md:py-10'
      }`}
    >
      {/* Subtle Nightclub Golden Spotlights & Slow-Moving Light Effects */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
        {/* Top centre overhead stage cone */}
        <div
          className="absolute -top-[18%] left-1/2 -translate-x-1/2 w-[72%] h-[68%]"
          style={{
            background:
              'radial-gradient(ellipse at 50% 15%, rgba(250, 204, 21, 0.16) 0%, rgba(250, 204, 21, 0.04) 45%, rgba(7, 7, 10, 0) 75%)',
          }}
        />

        {/* Slow-drifting left golden spotlight beam */}
        <motion.div
          animate={
            shouldReduceMotion
              ? undefined
              : {
                  x: ['-8%', '10%', '-8%'],
                  opacity: [0.35, 0.65, 0.35],
                }
          }
          transition={{ duration: 22, repeat: Infinity, ease: 'easeInOut' }}
          className="absolute -top-[20%] left-[6%] w-[48%] h-[110%] will-change-transform"
          style={{
            background:
              'radial-gradient(ellipse at 50% 25%, rgba(250, 204, 21, 0.12) 0%, rgba(250, 204, 21, 0.02) 50%, rgba(7, 7, 10, 0) 75%)',
          }}
        />

        {/* Slow-drifting right warm gold spotlight beam */}
        <motion.div
          animate={
            shouldReduceMotion
              ? undefined
              : {
                  x: ['8%', '-10%', '8%'],
                  opacity: [0.3, 0.6, 0.3],
                }
          }
          transition={{ duration: 26, repeat: Infinity, ease: 'easeInOut', delay: 2 }}
          className="absolute -top-[15%] right-[6%] w-[48%] h-[110%] will-change-transform"
          style={{
            background:
              'radial-gradient(ellipse at 50% 25%, rgba(253, 224, 71, 0.10) 0%, rgba(250, 204, 21, 0.02) 50%, rgba(7, 7, 10, 0) 75%)',
          }}
        />

        {/* Subtle bottom stage floor horizon glow */}
        <div
          className="absolute inset-x-0 bottom-0 h-[32%]"
          style={{
            background:
              'radial-gradient(ellipse at 50% 100%, rgba(250, 204, 21, 0.09) 0%, rgba(7, 7, 10, 0) 72%)',
          }}
        />

        {/* Subtle Floating Gold Particles */}
        {!shouldReduceMotion &&
          GOLD_PARTICLES.map((p) => (
            <motion.span
              key={p.id}
              style={{
                left: p.left,
                top: p.top,
                width: isPreview ? Math.max(1.5, p.size * 0.7) : p.size,
                height: isPreview ? Math.max(1.5, p.size * 0.7) : p.size,
              }}
              animate={{
                y: [0, isPreview ? -90 : -260],
                x: [0, p.driftX, 0],
                opacity: [0, 0.7, 0.45, 0],
              }}
              transition={{
                duration: p.duration,
                repeat: Infinity,
                ease: 'linear',
                delay: p.delay,
              }}
              className="absolute rounded-full bg-[#FACC15] will-change-transform"
            />
          ))}
      </div>

      {/* TOP CENTRE: Official London Karaoke Club Logo */}
      <header className="relative z-10 flex flex-col items-center shrink-0">
        {!logoError ? (
          <img
            src="/assets/aistudio/london-karaoke-club_04c45130.svg"
            alt={venueName}
            referrerPolicy="no-referrer"
            onError={() => setLogoError(true)}
            className={`${
              isPreview ? 'w-12 h-12' : 'w-20 h-20 md:w-28 md:h-28'
            } rounded-full shadow-[0_8px_36px_rgba(250,204,21,0.28)] select-none block`}
          />
        ) : (
          <div
            className={`${
              isPreview ? 'w-12 h-12 text-[8px]' : 'w-24 h-24 text-xs'
            } rounded-full bg-[#FACC15] text-[#0B0B0F] border-2 border-white flex items-center justify-center font-display font-black text-center leading-tight p-2`}
          >
            {venueName}
          </div>
        )}
      </header>

      {/* UPPER-CENTRE: Welcome + Event Name + Brand Tagline */}
      <div className="relative z-10 flex flex-col items-center max-w-5xl px-4 shrink-0">
        <div
          className={`font-display font-extrabold uppercase tracking-[0.28em] text-[#FACC15] ${
            isPreview ? 'text-[10px]' : 'text-xs md:text-base'
          }`}
        >
          WELCOME TO
        </div>

        <h1
          style={{ textWrap: 'balance' }}
          className={`font-display font-black text-white tracking-tight leading-[1.04] mt-1 ${
            isPreview
              ? 'text-lg sm:text-xl'
              : 'text-3xl sm:text-5xl md:text-6xl'
          }`}
        >
          {eventName}
        </h1>

        <p
          className={`font-display font-extrabold uppercase tracking-[0.16em] text-[#FACC15] ${
            isPreview ? 'text-[10px] mt-1' : 'text-xs md:text-lg mt-2.5'
          }`}
        >
          YOUR NIGHT. YOUR MOMENTS. YOUR SCREEN.
        </p>
      </div>

      {/* CENTRE: Stationary Party-Specific QR Code with Gently Pulsing Gold Border */}
      <div className="relative z-10 flex flex-col items-center shrink-0">
        <div
          className={`relative flex items-center justify-center ${
            isPreview ? 'p-1.5 rounded-2xl' : 'p-3 rounded-3xl'
          }`}
        >
          {/* Independently pulsing outer gold border halo (QR code itself stays 100% stationary) */}
          <motion.div
            aria-hidden="true"
            animate={
              shouldReduceMotion
                ? undefined
                : {
                    opacity: [0.45, 1, 0.45],
                  }
            }
            transition={{ duration: 3.2, repeat: Infinity, ease: 'easeInOut' }}
            className={`absolute inset-0 border-2 border-[#FACC15] shadow-[0_0_40px_rgba(250,204,21,0.35)] pointer-events-none ${
              isPreview ? 'rounded-2xl' : 'rounded-3xl'
            }`}
          />

          {/* Static crisp white background frame for effortless phone camera focus */}
          <div
            className={`relative z-10 bg-white ${
              isPreview ? 'p-1.5 rounded-xl' : 'p-3.5 rounded-2xl'
            }`}
          >
            <QRCodeSVG
              value={joinUrl}
              size={qrSize}
              level="M"
              bgColor="#FFFFFF"
              fgColor="#0B0B0F"
              marginSize={1}
              title={`Scan to join ${eventName}`}
            />
          </div>
        </div>

        <p
          className={`text-zinc-200 font-medium leading-snug ${
            isPreview ? 'text-[10px] mt-1.5' : 'text-sm md:text-lg mt-3.5'
          }`}
        >
          Scan the QR code with your phone.
          <br />
          Take a photo. Watch it appear live.
        </p>
      </div>

      {/* BOTTOM CENTRE: 8-Second Rotating Promotional Messages */}
      <footer
        className={`relative z-10 w-full max-w-3xl flex items-center justify-center shrink-0 ${
          isPreview ? 'min-h-[2.2rem]' : 'min-h-[4.25rem]'
        }`}
      >
        <AnimatePresence mode="wait">
          <motion.div
            key={`welcome-promo-${promoIndex}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
            className="space-y-0.5 text-center"
          >
            <div
              className={`font-display font-black uppercase tracking-[0.14em] text-[#FACC15] ${
                isPreview ? 'text-[10px]' : 'text-sm md:text-xl'
              }`}
            >
              {currentPromo.headline}
            </div>
            <div
              className={`text-zinc-300 font-medium ${
                isPreview ? 'text-[9px]' : 'text-xs md:text-base'
              }`}
            >
              {currentPromo.subline}
            </div>
          </motion.div>
        </AnimatePresence>
      </footer>
    </motion.section>
  );
};
