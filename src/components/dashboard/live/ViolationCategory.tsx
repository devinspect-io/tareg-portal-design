"use client";

// Violation categories (2026-12-20): GET /violation-categories gives each
// category's key, severity and bilingual label. The severity drives the
// driver rating (high, medium, low points off). Labels come from the API; the
// same list is kept here as a fallback so a badge never shows a raw key while
// the call is in flight or if it fails.

import { Badge } from "@/components/dashboard/DataTable";
import { api } from "@/lib/api/client";
import { useApi } from "@/lib/api/hooks";
import type { ApiViolationCategory, ViolationCategory, ViolationSeverity } from "@/lib/api/types";
import { useT, type Bi } from "@/lib/translations";

const FALLBACK: ApiViolationCategory[] = [
  { key: "speeding", severity: "high", label: { en: "Speeding", ar: "تجاوز السرعة" } },
  { key: "redLight", severity: "high", label: { en: "Red light", ar: "قطع الإشارة" } },
  { key: "mobilePhone", severity: "high", label: { en: "Mobile phone while driving", ar: "استخدام الجوال أثناء القيادة" } },
  { key: "carelessDriving", severity: "high", label: { en: "Careless driving", ar: "القيادة المتهورة" } },
  { key: "noSeatbelt", severity: "medium", label: { en: "No seatbelt", ar: "عدم ربط حزام الأمان" } },
  { key: "wrongLane", severity: "medium", label: { en: "Wrong lane", ar: "السير في المسار الخاطئ" } },
  { key: "parking", severity: "low", label: { en: "Parking", ar: "مخالفة وقوف" } },
  { key: "other", severity: "medium", label: { en: "Other", ar: "أخرى" } },
];

export const SEVERITY: Record<ViolationSeverity, { label: Bi; tone: "bad" | "warn" | "neutral" }> = {
  high: { label: { en: "High", ar: "عالية" }, tone: "bad" },
  medium: { label: { en: "Medium", ar: "متوسطة" }, tone: "warn" },
  low: { label: { en: "Low", ar: "منخفضة" }, tone: "neutral" },
};

/** The categories from the API (fallback list until it answers), in the API's order. */
export function useViolationCategories() {
  const res = useApi(() => api.get<ApiViolationCategory[]>("/violation-categories"), "violation-categories");
  const list = res.data && res.data.length > 0 ? res.data : FALLBACK;
  const byKey = Object.fromEntries(list.map((c) => [c.key, c])) as Partial<Record<ViolationCategory, ApiViolationCategory>>;
  return { list, byKey };
}

/** Category pill tinted by severity. Legacy violations (null) show nothing. */
export function CategoryBadge({ category, byKey }: { category: ViolationCategory | null; byKey: Partial<Record<ViolationCategory, ApiViolationCategory>> }) {
  const { tx } = useT();
  if (!category) return null;
  const c = byKey[category] ?? FALLBACK.find((f) => f.key === category);
  if (!c) return <Badge label={category} tone="neutral" />;
  return <Badge label={tx(c.label)} tone={SEVERITY[c.severity].tone} />;
}
