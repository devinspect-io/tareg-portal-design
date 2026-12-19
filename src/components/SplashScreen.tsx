"use client";

import { motion, useReducedMotion } from "framer-motion";
import BrandLogo from "@/components/BrandLogo";
import { useT } from "@/lib/translations";

type SplashScreenProps = {
  onSkip: () => void;
};

const SPEED_LINES = [
  { width: 40, top: "38%" },
  { width: 64, top: "50%" },
  { width: 48, top: "62%" },
];

export default function SplashScreen({ onSkip }: SplashScreenProps) {
  const reduceMotion = useReducedMotion();
  const { t, language } = useT();
  // Letter-spacing and uppercase break Arabic's joined script, so the
  // tagline only gets the tracked caps treatment in English.
  const taglineClass =
    language === "ar"
      ? "text-base text-white/60"
      : "text-sm uppercase tracking-[0.35em] text-white/60";

  // The bilingual lockup already carries the name, with a white wordmark on the navy backdrop.
  const lockup = <BrandLogo tone="onDark" height={92} priority className="max-w-[80vw] object-contain" />;

  // Reduced motion: a single quiet fade in and out, no choreography
  if (reduceMotion) {
    return (
      <motion.div
        onClick={onSkip}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.3 }}
        className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 bg-[#031835]"
      >
        {lockup}
        <p className={taglineClass}>{t("splashTagline")}</p>
      </motion.div>
    );
  }

  return (
    <motion.div
      onClick={onSkip}
      exit={{ y: "-100%" }}
      transition={{ duration: 0.6, ease: [0.76, 0, 0.24, 1] }}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-[#031835]"
    >
      {/* Soft glow behind the logo */}
      <div className="absolute h-96 w-96 rounded-full bg-white/10 blur-3xl" />

      {/* Lockup with speed lines streaking past it. dir="ltr" keeps the
          lines' physical travel direction the same in both languages. */}
      <div dir="ltr" className="relative">
        {SPEED_LINES.map(({ width, top }, i) => (
          <motion.div
            key={i}
            className="absolute -left-24 h-0.5 rounded-full bg-white/40"
            style={{ width, top }}
            initial={{ x: -90, opacity: 0 }}
            animate={{ x: 90, opacity: [0, 0.7, 0] }}
            transition={{ duration: 0.5, delay: 1.0 + i * 0.08, ease: "easeIn" }}
          />
        ))}
        <motion.div
          initial={{ opacity: 0, scale: 0.86, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
        >
          {lockup}
        </motion.div>
      </div>

      <motion.p
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 1.1 }}
        className={`mt-8 ${taglineClass}`}
      >
        {t("splashTagline")}
      </motion.p>
    </motion.div>
  );
}
