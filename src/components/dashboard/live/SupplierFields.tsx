"use client";

// Supplier name with one-tap chips for suppliers used before (lib/suppliers),
// shared by the maintenance approval and the manual expense invoice forms,
// plus the approve dialog's optional supplier details (one free text box)
// and how a request's stored supplier is shown.

import { Field, TextInput } from "@/components/dashboard/RecordTools";
import type { ApprovalSupplier } from "@/lib/api/types";
import { pointHref, useSuppliers, type Supplier } from "@/lib/suppliers";
import { useT } from "@/lib/translations";

const CHIPS = 8;

export function SupplierField({ value, onChange, onPick, wide = false }: { value: string; onChange: (v: string) => void; onPick?: (s: Supplier) => void; wide?: boolean }) {
  const { tx } = useT();
  const { suppliers } = useSuppliers();
  const typed = value.trim().toLowerCase();
  // Previous suppliers that match what is typed (all of them while empty).
  const chips = suppliers.filter((s) => !typed || (s.name.toLowerCase().includes(typed) && s.name.toLowerCase() !== typed)).slice(0, CHIPS);
  return (
    <Field label={tx({ en: "Supplier", ar: "المورد" })} wide={wide}>
      <TextInput value={value} onChange={onChange} placeholder={tx({ en: "Workshop or supplier name", ar: "اسم الورشة أو المورد" })} />
      {chips.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-neutral-500 dark:text-neutral-400">{tx({ en: "Used before:", ar: "مستخدم سابقًا:" })}</span>
          {chips.map((s) => (
            <button
              key={s.name}
              type="button"
              onClick={() => {
                onChange(s.name);
                onPick?.(s);
              }}
              className="rounded-full border border-neutral-200 bg-white px-2.5 py-0.5 text-xs font-medium text-neutral-700 transition-colors hover:border-prime-300 hover:bg-prime-50 hover:text-prime-700 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
            >
              {s.name}
            </button>
          ))}
        </div>
      )}
    </Field>
  );
}

// ---------- Supplier on an approved request ----------

/**
 * Approve-dialog state: ONE free text box (backend dev's call, 2026-12-19).
 * The approver writes whatever the driver needs (workshop, phone, address,
 * map link) and the driver reads it on the approved request in the app.
 * Until the backend gives the text its own field, it travels as
 * `supplier.name` (address / lat / lng null), so it already works today.
 */
export type SupplierDraft = string;
export const NO_SUPPLIER: SupplierDraft = "";

const DETAILS_MAX = 1000;

/** Why the draft can't be sent yet, or null. The box is optional. */
export function supplierProblem(d: SupplierDraft): "length" | null {
  return d.trim().length > DETAILS_MAX ? "length" : null;
}

/** The approve body's `supplier`, or undefined when the box is empty. */
export function supplierBody(d: SupplierDraft): ApprovalSupplier | undefined {
  const text = d.trim();
  if (!text) return undefined;
  return { name: text, address: null, lat: null, lng: null };
}

/** A stored supplier as box text, so an earlier approver's details start the form. */
export function supplierDraftOf(s: ApprovalSupplier | null | undefined): SupplierDraft {
  if (!s) return NO_SUPPLIER;
  const point = s.lat != null && s.lng != null ? pointHref(s.lat, s.lng) : null;
  return [s.name, s.address, point].filter(Boolean).join("\n");
}

/** One text box: anything the driver needs to know about where to go. */
export function SupplierDraftFields({ value, onChange }: { value: SupplierDraft; onChange: (d: SupplierDraft) => void }) {
  const { tx } = useT();
  const len = value.trim().length;
  return (
    <Field label={tx({ en: "Supplier details (optional)", ar: "تفاصيل المورد (اختياري)" })} wide>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={4}
        maxLength={DETAILS_MAX + 200}
        placeholder={tx({
          en: "e.g. Akbar Oil Exchange, King Fahd Rd, Riyadh. Phone 05x xxx xxxx. Map link.",
          ar: "مثال: أكبر لتغيير الزيت، طريق الملك فهد، الرياض. الجوال 05x xxx xxxx. رابط الخريطة.",
        })}
        className="w-full resize-y rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm text-foreground outline-none transition-colors placeholder:text-neutral-400 focus:border-prime-400 focus:ring-2 focus:ring-prime-100 dark:border-neutral-700 dark:bg-neutral-900 dark:focus:ring-prime-900/40"
      />
      <div className="mt-1 flex items-start justify-between gap-3 text-xs">
        <span className="text-neutral-500 dark:text-neutral-400">
          {tx({ en: "Where the driver should go. The driver sees this in the app.", ar: "أين يذهب السائق. يظهر هذا للسائق في التطبيق." })}
        </span>
        <span dir="ltr" className={len > DETAILS_MAX ? "font-semibold text-red-600" : "text-neutral-400"}>
          {len} / {DETAILS_MAX}
        </span>
      </div>
    </Field>
  );
}

/** Supplier name, address and a map link, for lists and detail views. */
export function SupplierInfo({ supplier, empty }: { supplier: ApprovalSupplier | null | undefined; empty?: string }) {
  const { tx } = useT();
  if (!supplier) return <span className="text-neutral-400">{empty ?? "-"}</span>;
  const hasPoint = supplier.lat != null && supplier.lng != null;
  return (
    <span className="block min-w-36 whitespace-normal">
      <span className="whitespace-pre-line font-medium text-foreground">{supplier.name}</span>
      {supplier.address && <span className="block text-xs font-normal text-neutral-500">{supplier.address}</span>}
      {hasPoint && (
        <a
          href={pointHref(supplier.lat as number, supplier.lng as number)}
          target="_blank"
          rel="noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="text-xs font-semibold text-prime-600 hover:underline dark:text-prime-400"
        >
          {tx({ en: "Open in Maps", ar: "فتح في الخرائط" })}
        </a>
      )}
    </span>
  );
}
