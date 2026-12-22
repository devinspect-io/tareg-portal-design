"use client";

// Driver rating (2026-12-20): GET /drivers/:id/rating (drivers:view) gives a
// score out of 100 over the last 12 months, its level (good 90 to 100,
// average 75 to 89, poor 0 to 74), the counts behind it and the points each
// part took off. GET /ratings/rules gives the points table, shown in an
// expandable "How the score works" (loaded only when opened).

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Badge } from "@/components/dashboard/DataTable";
import Loader from "@/components/Loader";
import { api } from "@/lib/api/client";
import { errorText } from "@/lib/api/errors";
import { useApi } from "@/lib/api/hooks";
import type { ApiDriverRating, ApiRatingRules, RatingLevel } from "@/lib/api/types";
import { fmtDate, fmtSAR } from "@/lib/fleet-data";
import { useT, type Bi } from "@/lib/translations";

export const RATING_LEVEL: Record<RatingLevel, { label: Bi; tone: "good" | "warn" | "bad"; bar: string; text: string }> = {
  good: { label: { en: "Good", ar: "جيد" }, tone: "good", bar: "bg-green-500", text: "text-green-600 dark:text-green-400" },
  average: { label: { en: "Average", ar: "متوسط" }, tone: "warn", bar: "bg-accent-500", text: "text-accent-600 dark:text-accent-400" },
  poor: { label: { en: "Poor", ar: "ضعيف" }, tone: "bad", bar: "bg-red-500", text: "text-red-600 dark:text-red-400" },
};

function Row({ label, detail, points }: { label: string; detail: React.ReactNode; points: number }) {
  return (
    <li className="flex items-start justify-between gap-3 py-2">
      <span className="min-w-0">
        <span className="block text-sm font-medium text-foreground">{label}</span>
        <span className="block text-xs text-neutral-500 dark:text-neutral-400">{detail}</span>
      </span>
      <span dir="ltr" className={`shrink-0 text-sm font-bold ${points > 0 ? "text-red-600 dark:text-red-400" : "text-neutral-400"}`}>
        {points > 0 ? `-${points}` : "0"}
      </span>
    </li>
  );
}

function Rules() {
  const { tx } = useT();
  const rules = useApi(() => api.get<ApiRatingRules>("/ratings/rules"), "rating-rules");
  if (rules.loading) return <p className="text-xs text-neutral-500">{tx({ en: "Loading…", ar: "جارٍ التحميل…" })}</p>;
  if (rules.error || !rules.data) return <p className="text-xs text-red-600 dark:text-red-400">{errorText(rules.error, tx)}</p>;
  const r = rules.data;
  const months = Math.round(r.windowDays / 30.4);
  const items: Bi[] = [
    { en: `Starts at 100 and counts the last ${months} months.`, ar: `يبدأ من 100 ويحتسب آخر ${months} شهرًا.` },
    { en: `Each violation: high -${r.perViolation.high}, medium -${r.perViolation.medium}, low -${r.perViolation.low}.`, ar: `كل مخالفة: عالية -${r.perViolation.high}، متوسطة -${r.perViolation.medium}، منخفضة -${r.perViolation.low}.` },
    { en: `Each fine still unpaid: -${r.perUnpaidFine} more.`, ar: `كل غرامة غير مدفوعة: -${r.perUnpaidFine} إضافية.` },
    {
      en: `Fines: -${r.perFinesStep} per ${fmtSAR(r.finesStep, "en")} in total, at most -${r.maxFinesPoints}.`,
      ar: `الغرامات: -${r.perFinesStep} لكل ${fmtSAR(r.finesStep, "ar")} من الإجمالي، بحد أقصى -${r.maxFinesPoints}.`,
    },
    { en: `Each accident where the driver was at fault: -${r.perAtFaultAccident}.`, ar: `كل حادث كان السائق مخطئًا فيه: -${r.perAtFaultAccident}.` },
    {
      en: `Good ${r.levels.good} to 100, average ${r.levels.average} to ${r.levels.good - 1}, poor below ${r.levels.average}.`,
      ar: `جيد من ${r.levels.good} إلى 100، متوسط من ${r.levels.average} إلى ${r.levels.good - 1}، ضعيف أقل من ${r.levels.average}.`,
    },
  ];
  return (
    <ul className="list-disc space-y-1 ps-5 text-xs text-neutral-600 dark:text-neutral-300">
      {items.map((b) => (
        <li key={b.en}>{tx(b)}</li>
      ))}
    </ul>
  );
}

/** Score card for one driver. */
export default function DriverRatingCard({ driverId }: { driverId: string }) {
  const { tx, language } = useT();
  const [showRules, setShowRules] = useState(false);
  const rating = useApi(() => api.get<ApiDriverRating>(`/drivers/${driverId}/rating`), `rating-${driverId}`);
  const card = "rounded-xl border border-neutral-100 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900";

  if (rating.loading) {
    return (
      <div className={`${card} flex justify-center py-8 text-prime-600 dark:text-prime-400`}>
        <Loader size={32} label={tx({ en: "Loading rating…", ar: "جارٍ تحميل التقييم…" })} />
      </div>
    );
  }
  if (rating.error || !rating.data) {
    return (
      <div className={`${card} flex flex-wrap items-center justify-between gap-3`}>
        <p className="text-sm text-neutral-600 dark:text-neutral-300">{errorText(rating.error, tx)}</p>
        <button onClick={rating.reload} className="rounded-lg bg-prime-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-prime-500">
          {tx({ en: "Try again", ar: "إعادة المحاولة" })}
        </button>
      </div>
    );
  }

  const r = rating.data;
  const level = RATING_LEVEL[r.level] ?? RATING_LEVEL.average;
  const b = r.breakdown;
  const p = r.pointsOff;
  const score = Math.max(0, Math.min(100, r.score));

  return (
    <div className={card}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">{tx({ en: "Driver rating", ar: "تقييم السائق" })}</p>
          <p className="mt-0.5 flex items-baseline gap-1.5">
            <span dir="ltr" className={`text-3xl font-bold ${level.text}`}>{score}</span>
            <span className="text-sm text-neutral-400">/ 100</span>
          </p>
        </div>
        <div className="text-end">
          <Badge label={tx(level.label)} tone={level.tone} />
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            {fmtDate(r.period.from, language)} - {fmtDate(r.period.to, language)}
          </p>
        </div>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={score} aria-label={tx({ en: "Score out of 100", ar: "الدرجة من 100" })}>
        <motion.div className={`h-full rounded-full ${level.bar}`} initial={{ width: 0 }} animate={{ width: `${score}%` }} transition={{ duration: 0.6, ease: "easeOut" }} />
      </div>

      <ul className="mt-3 divide-y divide-neutral-100 dark:divide-neutral-800">
        <Row
          label={tx({ en: "Violations", ar: "المخالفات" })}
          detail={tx({
            en: `${b.violations.total} in total: ${b.violations.high} high, ${b.violations.medium} medium, ${b.violations.low} low`,
            ar: `${b.violations.total} إجمالًا: ${b.violations.high} عالية، ${b.violations.medium} متوسطة، ${b.violations.low} منخفضة`,
          })}
          points={p.violations}
        />
        <Row
          label={tx({ en: "Unpaid fines", ar: "الغرامات غير المدفوعة" })}
          detail={tx({ en: `${b.unpaidFines.count} unpaid, ${fmtSAR(b.unpaidFines.amount, "en")}`, ar: `${b.unpaidFines.count} غير مدفوعة، ${fmtSAR(b.unpaidFines.amount, "ar")}` })}
          points={p.unpaidFines}
        />
        <Row
          label={tx({ en: "Total fines", ar: "إجمالي الغرامات" })}
          detail={fmtSAR(b.totalFines, language)}
          points={p.totalFines}
        />
        <Row
          label={tx({ en: "Accidents at fault", ar: "حوادث كان مخطئًا فيها" })}
          detail={tx({ en: `${b.atFaultAccidents} at fault of ${b.accidents} accidents`, ar: `${b.atFaultAccidents} مخطئ فيها من ${b.accidents} حوادث` })}
          points={p.accidents}
        />
      </ul>

      <button
        type="button"
        onClick={() => setShowRules((s) => !s)}
        aria-expanded={showRules}
        className="mt-2 flex items-center gap-1 text-xs font-semibold text-prime-600 hover:underline dark:text-prime-400"
      >
        <motion.svg animate={{ rotate: showRules ? 180 : 0 }} width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </motion.svg>
        {tx({ en: "How the score works", ar: "كيف تُحسب الدرجة" })}
      </button>
      <AnimatePresence initial={false}>
        {showRules && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="mt-2 rounded-lg bg-neutral-50 px-3 py-2.5 dark:bg-neutral-800/60">
              <Rules />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
