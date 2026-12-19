"use client";

// The Tareg logo, in one place. Two shapes from the client's logo sheet:
// - "lockup": mark + bilingual wordmark. Arabic (RTL) uses the Arabic layout
//   (wordmark left, mark right), English (LTR) the English one (mark left).
// - "mark": icon only, for tight spots (collapsed rails, favicons).
// Tone picks the wordmark color: dark green on light surfaces, white on dark
// ones. "auto" follows the app theme (light in dark mode).

import Image from "next/image";
import markSrc from "@/assets/tareg-logo-mark.png";
import lockupAr from "@/assets/tareg-lockup-ar.png";
import lockupArLight from "@/assets/tareg-lockup-ar-light.png";
import lockupEn from "@/assets/tareg-lockup-en.png";
import lockupEnLight from "@/assets/tareg-lockup-en-light.png";
import { useT } from "@/lib/translations";

type Props = {
  variant?: "lockup" | "mark";
  tone?: "onLight" | "onDark" | "auto";
  /** Rendered height in px; width follows the artwork. */
  height: number;
  priority?: boolean;
  className?: string;
};

export default function BrandLogo({ variant = "lockup", tone = "onLight", height, priority, className = "" }: Props) {
  const { t, language } = useT();
  const alt = t("brandName");

  if (variant === "mark") {
    return <Image src={markSrc} alt={alt} width={height} height={height} priority={priority} className={className} style={{ height, width: "auto" }} />;
  }

  const dark = language === "ar" ? lockupAr : lockupEn;
  const light = language === "ar" ? lockupArLight : lockupEnLight;
  const img = (src: typeof dark, extra = "") => (
    <Image
      src={src}
      alt={alt}
      width={Math.round((src.width * height) / src.height)}
      height={height}
      priority={priority}
      className={`${className} ${extra}`.trim()}
      style={{ height, width: "auto" }}
    />
  );

  if (tone === "onDark") return img(light);
  if (tone === "onLight") return img(dark);
  return (
    <>
      {img(dark, "dark:hidden")}
      {img(light, "hidden dark:block")}
    </>
  );
}
