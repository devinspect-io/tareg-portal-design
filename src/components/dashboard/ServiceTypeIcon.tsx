"use client";

// Icons for service types (GET /service-types). The API stores `icon` as a
// free string (a name or a URL) and the apps draw a generic icon when it is
// null. The portal offers this small set of named icons; the driver app maps
// the same names. A URL is drawn as an image, an unknown name as the generic
// wrench.

import type { Bi } from "@/lib/translations";

export const SERVICE_TYPE_ICONS: { name: string; label: Bi }[] = [
  { name: "wrench", label: { en: "General service", ar: "خدمة عامة" } },
  { name: "oil", label: { en: "Oil", ar: "زيت" } },
  { name: "tyre", label: { en: "Tyres", ar: "إطارات" } },
  { name: "battery", label: { en: "Battery", ar: "بطارية" } },
  { name: "brakes", label: { en: "Brakes", ar: "فرامل" } },
  { name: "ac", label: { en: "Air conditioning", ar: "تكييف" } },
  { name: "engine", label: { en: "Engine", ar: "محرك" } },
  { name: "electrical", label: { en: "Electrical", ar: "كهرباء" } },
  { name: "glass", label: { en: "Glass", ar: "زجاج" } },
  { name: "wash", label: { en: "Wash", ar: "غسيل" } },
  { name: "inspection", label: { en: "Inspection", ar: "فحص" } },
  { name: "towing", label: { en: "Towing", ar: "سحب" } },
];

const PATHS: Record<string, React.ReactNode> = {
  wrench: <path d="M14.7 6.3a4 4 0 0 0-5.4 5.1L3.6 17.1a1.5 1.5 0 0 0 2.1 2.1l5.7-5.7a4 4 0 0 0 5.1-5.4l-2.5 2.5-2.1-.6-.6-2.1z" />,
  oil: (
    <>
      <path d="M12 3.5s-5 5.6-5 9.5a5 5 0 0 0 10 0c0-3.9-5-9.5-5-9.5z" />
      <path d="M10 14a2 2 0 0 0 2 2" />
    </>
  ),
  tyre: (
    <>
      <circle cx={12} cy={12} r={8.5} />
      <circle cx={12} cy={12} r={3} />
      <path d="M12 3.5V9M12 15v5.5M3.5 12H9M15 12h5.5" />
    </>
  ),
  battery: (
    <>
      <rect x={3} y={7} width={18} height={12} rx={2} />
      <path d="M7 7V5h3v2M14 7V5h3v2M7 13h3M15.5 11.5v3M14 13h3" />
    </>
  ),
  brakes: (
    <>
      <circle cx={12} cy={12} r={6} />
      <circle cx={12} cy={12} r={1.5} />
      <path d="M5 6.5a9 9 0 0 0 0 11M19 6.5a9 9 0 0 1 0 11" />
    </>
  ),
  ac: <path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.5 4.5 12 6l2.5-1.5M9.5 19.5 12 18l2.5 1.5" />,
  engine: (
    <>
      <path d="M5 9h3l1.5-2h5L16 9h2v3h2v4h-2v2h-3l-1.5 1.5h-5L7 18H5z" />
      <path d="M2.5 11v5M11 11l-1.5 3h3l-1.5 3" />
    </>
  ),
  electrical: <path d="M13 2.5 5 13.5h6l-1 8 8-11h-6z" />,
  glass: (
    <>
      <path d="M4 17 6 6.5A2 2 0 0 1 8 5h8a2 2 0 0 1 2 1.5L20 17z" />
      <path d="M9 8l-1.5 5M13 8l-.8 3" />
    </>
  ),
  wash: (
    <>
      <path d="M4 15l1.6-4.2A2 2 0 0 1 7.5 9.5h9a2 2 0 0 1 1.9 1.3L20 15v3H4z" />
      <path d="M8 5.5c0-1 1-1.5 1-2.5M12 5.5c0-1 1-1.5 1-2.5M16 5.5c0-1 1-1.5 1-2.5" />
    </>
  ),
  inspection: (
    <>
      <rect x={5} y={4} width={14} height={17} rx={2} />
      <path d="M9 4V3h6v1M8.5 12l2.5 2.5L16 10" />
    </>
  ),
  towing: (
    <>
      <path d="M2.5 16V9h8v7M10.5 11h4l3 3v2h-7" />
      <circle cx={6} cy={17.5} r={1.7} />
      <circle cx={15} cy={17.5} r={1.7} />
      <path d="M2.5 9 8 4.5h2" />
    </>
  ),
};

const isUrl = (s: string) => /^https?:\/\//i.test(s);

/** The service type's icon: a named icon, an image URL, or the generic wrench. */
export default function ServiceTypeIcon({ icon, size = 18, className = "" }: { icon: string | null | undefined; size?: number; className?: string }) {
  if (icon && isUrl(icon)) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={icon} alt="" width={size} height={size} className={`object-contain ${className}`} />;
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      {PATHS[icon ?? ""] ?? PATHS.wrench}
    </svg>
  );
}

/** A grid of the named icons, plus "Generic" (null). Custom picker, no native control. */
export function ServiceTypeIconPicker({ value, onChange, tx }: { value: string | null; onChange: (v: string | null) => void; tx: (b: Bi) => string }) {
  // A URL or a name the portal does not know is kept and shown as its own tile.
  const custom = value && !SERVICE_TYPE_ICONS.some((i) => i.name === value) ? value : null;
  const tiles: { name: string | null; label: string }[] = [
    { name: null, label: tx({ en: "Generic", ar: "عام" }) },
    ...SERVICE_TYPE_ICONS.map((i) => ({ name: i.name, label: tx(i.label) })),
    ...(custom ? [{ name: custom, label: tx({ en: "Current", ar: "الحالي" }) }] : []),
  ];
  return (
    <div role="radiogroup" className="grid grid-cols-4 gap-2 sm:grid-cols-7">
      {tiles.map((t) => {
        const selected = t.name === value;
        return (
          <button
            key={t.name ?? "__generic"}
            type="button"
            role="radio"
            aria-checked={selected}
            title={t.label}
            onClick={() => onChange(t.name)}
            className={`flex flex-col items-center gap-1 rounded-lg border px-1 py-2 text-[11px] leading-tight transition-colors ${
              selected
                ? "border-prime-500 bg-prime-50 text-prime-700 ring-2 ring-prime-500/20 dark:bg-prime-950/40 dark:text-prime-300"
                : "border-neutral-200 bg-white text-neutral-600 hover:border-prime-300 hover:bg-prime-50/50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700"
            }`}
          >
            <ServiceTypeIcon icon={t.name} size={20} className={t.name === null ? "opacity-50" : ""} />
            <span className="w-full truncate text-center">{t.label}</span>
          </button>
        );
      })}
    </div>
  );
}
