// Vehicle pick lists: the client's own lists (make, model per make, year,
// color, registration type, body type), plus the Saudi plate letter map.
//
// The backend has no lookup endpoints for these yet (asked for), so the lists
// live here. Make, model, color and body type are stored by the API as
// `{ en, ar }` pairs: the English value is the client's own wording, the
// Arabic one is for display (makes keep their common Arabic name). Swapping
// this file for an API call later changes nothing else.

import type { RegistrationType } from "@/lib/api/types";
import type { Bi } from "@/lib/translations";

export type MakeEntry = { make: Bi; models: Bi[] };

const m = (en: string, ar: string): Bi => ({ en, ar });

export const VEHICLE_MAKES: MakeEntry[] = [
  { make: m("Ashok Leyland", "أشوك ليلاند"), models: [m("Bus", "حافلة")] },
  { make: m("Falcon", "فالكون"), models: [m("Large Bus", "حافلة كبيرة")] },
  { make: m("GMC", "جي إم سي"), models: [m("Pickup", "بيك أب"), m("Yukon", "يوكن")] },
  { make: m("Hino", "هينو"), models: [m("Truck", "شاحنة")] },
  {
    make: m("Hyundai", "هيونداي"),
    models: [m("Accent", "اكسنت"), m("Diesel-Powered Lift", "رافعة شوكية ديزل"), m("Elantra", "إلنترا"), m("Gas-Powered Lift", "رافعة شوكية غاز")],
  },
  {
    make: m("Isuzu", "إيسوزو"),
    models: [m("Flatbed", "سطحة"), m("Light Pickup Truck", "شاحنة بيك أب خفيفة"), m("Truck", "شاحنة"), m("Truck with Crane", "شاحنة برافعة")],
  },
  { make: m("JCB", "جي سي بي"), models: [m("Backhoe Loader", "باكهو لودر"), m("Road Roller", "مدحلة")] },
  {
    make: m("Kia", "كيا"),
    models: [m("Cerato", "سيراتو"), m("Pegas", "بيجاس"), m("Rio Sedan", "ريو سيدان"), m("Seltos CVT", "سيلتوس CVT"), m("Sonet", "سونيت"), m("Sportage", "سبورتاج")],
  },
  { make: m("Lexus", "لكزس"), models: [m("RX 350", "RX 350")] },
  { make: m("MAN", "مان"), models: [m("Crane / Winch", "رافعة / ونش")] },
  { make: m("Mercedes-Benz", "مرسيدس بنز"), models: [m("Tractor Head", "رأس تريلة")] },
  { make: m("Mitsubishi", "ميتسوبيشي"), models: [m("Montero", "مونتيرو")] },
  { make: m("Nissan", "نيسان"), models: [m("Patrol", "باترول"), m("Patrol 4-Door", "باترول 4 أبواب"), m("Patrol Wagon", "باترول واجن")] },
  { make: m("Tata", "تاتا"), models: [m("Large Bus", "حافلة كبيرة")] },
  {
    make: m("Toyota", "تويوتا"),
    models: [
      m("Double Cab Pickup", "بيك أب غمارتين"),
      m("Fortuner SUV", "فورتشنر"),
      m("Hilux", "هايلكس"),
      m("Land Cruiser", "لاندكروزر"),
      m("VXR", "VXR"),
      m("Yaris", "يارس"),
    ],
  },
];

/** Model years, newest first (the client's list). */
export const VEHICLE_YEARS: number[] = [2026, 2025, 2024, 2023, 2021, 2018, 2017, 2016, 2015, 2014, 2013, 2012, 2010, 2009, 2008];

export const VEHICLE_COLORS: Bi[] = [
  m("Beige", "بيج"),
  m("Black", "أسود"),
  m("Gray", "رمادي"),
  m("Orange", "برتقالي"),
  m("Red", "أحمر"),
  m("Silver", "فضي"),
  m("White", "أبيض"),
  m("Yellow", "أصفر"),
];

/** The client's registration types, mapped onto the API's enum keys. */
export const REGISTRATION_TYPES: { value: RegistrationType; label: Bi }[] = [
  { value: "heavyEquipment", label: m("Heavy Equipment", "معدات ثقيلة") },
  { value: "private", label: m("Private", "خاص") },
  { value: "privateTransport", label: m("Private Transport", "نقل خاص") },
];

/** Body type (MOI "نوع الهيكل"). */
export const BODY_TYPES: Bi[] = [m("3 Wheels", "ثلاث عجلات"), m("4 Wheels", "أربع عجلات"), m("Transport over 3.5 tons", "نقل أكثر من 3.5 طن")];

/**
 * Saudi plates carry the same letters in English and Arabic (the official
 * 17-letter set). Digits stay Latin on both sides, as the API stores them
 * ("ر ه س 6195") and as the portal shows every number.
 */
const PLATE_EN_TO_AR: Record<string, string> = {
  A: "ا", B: "ب", J: "ح", D: "د", R: "ر", S: "س", X: "ص", T: "ط", E: "ع",
  G: "ق", K: "ك", L: "ل", Z: "م", N: "ن", H: "ه", U: "و", V: "ى",
};
const PLATE_AR_TO_EN: Record<string, string> = {
  ...Object.fromEntries(Object.entries(PLATE_EN_TO_AR).map(([en, ar]) => [ar, en])),
  // Common keyboard variants of the same plate letters.
  "أ": "A", "إ": "A", "آ": "A", "ي": "V", "ة": "H", "ـ": "",
};
const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";

const isDigit = (c: string) => c >= "0" && c <= "9";

/**
 * "RHS 6195" -> "ر ه س 6195". Letters outside the Saudi set are kept as they
 * are (some older records use them), so nothing is silently dropped.
 */
export function plateToArabic(en: string): string {
  const s = en.toUpperCase().replace(/\s+/g, " ").trim();
  const letters: string[] = [];
  let digits = "";
  for (const c of s) {
    if (isDigit(c)) digits += c;
    else if (c !== " ") letters.push(PLATE_EN_TO_AR[c] ?? c);
  }
  return [letters.join(" "), digits].filter(Boolean).join(" ");
}

/** "ر ه س 6195" (Latin or Arabic-Indic digits) -> "RHS 6195". */
export function plateToEnglish(ar: string): string {
  let letters = "";
  let digits = "";
  for (const c of ar) {
    const d = AR_DIGITS.indexOf(c);
    if (d >= 0) digits += String(d);
    else if (isDigit(c)) digits += c;
    else if (/\s/.test(c)) continue;
    else letters += PLATE_AR_TO_EN[c] ?? c.toUpperCase();
  }
  return [letters, digits].filter(Boolean).join(" ");
}
