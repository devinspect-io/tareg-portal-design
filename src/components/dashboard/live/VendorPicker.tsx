"use client";

// Searchable vendor dropdown (2026-12-20): searches GET /vendors?search= as
// the user types (debounced, active vendors only) and, when nothing fits,
// offers "Create "<typed>"", which calls POST /vendors. The server answers
// 201 for a new vendor or 200 with the vendor that already had that name
// (case and spacing ignored); either way the returned id is used, so the list
// never gets duplicates. Styled like CustomSelect and makes room inside form
// modals the same way (modal-room).

import { useEffect, useId, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useModalRoom } from "@/components/dashboard/modal-room";
import { useDebounced } from "@/components/dashboard/live/LiveKit";
import { api } from "@/lib/api/client";
import { errorText } from "@/lib/api/errors";
import { useApi } from "@/lib/api/hooks";
import type { ApiVendor } from "@/lib/api/types";
import { useT } from "@/lib/translations";

export type VendorRef = { id: string; name: string };

const PAGE = 20;
const NAME_MAX = 200;
const keyOf = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

export default function VendorPicker({
  value,
  onChange,
  canCreate = true,
  placeholder,
  error,
  disabled = false,
}: {
  value: VendorRef | null;
  onChange: (v: VendorRef | null) => void;
  /** Show the "Create" option (needs expenses:manage or maintenance:manage). */
  canCreate?: boolean;
  placeholder?: string;
  error?: boolean;
  disabled?: boolean;
}) {
  const { tx } = useT();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [active, setActive] = useState(0);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  useModalRoom(open, rootRef, popRef);

  const q = useDebounced(text.trim(), 250);
  const results = useApi(() => (open ? api.page<ApiVendor>("/vendors", { search: q, pageSize: PAGE }) : Promise.resolve(null)), JSON.stringify(["vendors", open, q]));
  const vendors = results.data?.items ?? [];
  // The first search after opening (the closed state resolves to null).
  const searching = results.fetching && !results.data;
  const typed = text.trim().replace(/\s+/g, " ");
  const exact = vendors.some((v) => keyOf(v.name) === keyOf(typed));
  const offerCreate = canCreate && typed.length > 0 && typed.length <= NAME_MAX && !exact && q === text.trim() && !results.fetching;
  const options: ({ kind: "vendor"; vendor: ApiVendor } | { kind: "create" })[] = [...vendors.map((vendor) => ({ kind: "vendor" as const, vendor })), ...(offerCreate ? [{ kind: "create" as const }] : [])];
  const activeIndex = Math.min(active, Math.max(0, options.length - 1));

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const openList = () => {
    if (disabled) return;
    setText("");
    setActive(0);
    setCreateError(null);
    setOpen(true);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const pick = (v: VendorRef) => {
    onChange({ id: v.id, name: v.name });
    setOpen(false);
  };

  async function create() {
    if (creating || !typed) return;
    setCreating(true);
    setCreateError(null);
    try {
      // 201 (new) or 200 (that name was already saved): use the returned id either way.
      pick(await api.post<ApiVendor>("/vendors", { name: typed }));
    } catch (e) {
      setCreateError(errorText(e, tx));
    } finally {
      setCreating(false);
    }
  }

  const choose = (i: number) => {
    const o = options[i];
    if (!o) return;
    if (o.kind === "vendor") pick(o.vendor);
    else void create();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive(Math.min(options.length - 1, activeIndex + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive(Math.max(0, activeIndex - 1));
    } else if (e.key === "Enter") {
      // Never submit the surrounding form from the search box.
      e.preventDefault();
      choose(activeIndex);
    }
  };

  // Escape closes only this list: handled in the capture phase, before the
  // surrounding modal's own handler, which skips a handled (defaultPrevented) Escape.
  useEffect(() => {
    if (!open) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      setOpen(false);
    };
    document.addEventListener("keydown", onEsc, true);
    return () => document.removeEventListener("keydown", onEsc, true);
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <div
        className={`flex w-full items-center rounded-lg border bg-white text-sm transition-colors dark:bg-neutral-800 ${
          error ? "border-prime-500 ring-4 ring-prime-500/10" : "border-neutral-200 dark:border-neutral-700"
        } ${disabled ? "cursor-not-allowed opacity-60" : ""}`}
      >
        <button
          type="button"
          onClick={() => (open ? setOpen(false) : openList())}
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open}
          className={`flex min-w-0 flex-1 items-center justify-between px-3 py-2.5 text-start outline-none ${value ? "text-foreground" : "text-neutral-400 dark:text-neutral-500"}`}
        >
          <span className="truncate">{value?.name || placeholder || tx({ en: "Choose or add a vendor", ar: "اختر موردًا أو أضف موردًا" })}</span>
          <motion.svg animate={{ rotate: open ? 180 : 0 }} transition={{ duration: 0.2 }} width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="ms-2 shrink-0 text-neutral-400" aria-hidden="true">
            <path d="M6 9l6 6 6-6" />
          </motion.svg>
        </button>
        {value && !disabled && (
          <button type="button" onClick={() => onChange(null)} aria-label={tx({ en: "Clear vendor", ar: "إزالة المورد" })} className="me-1.5 rounded-md p-1 text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-600 dark:hover:bg-neutral-700">
            <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        )}
      </div>

      <AnimatePresence>
        {open && (
          <motion.div
            ref={popRef}
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.15, ease: "easeOut" }}
            className="absolute z-50 mt-1.5 w-full overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-lg dark:border-neutral-700 dark:bg-neutral-800"
          >
            <div className="border-b border-neutral-100 p-2 dark:border-neutral-700">
              <input
                ref={inputRef}
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setActive(0);
                  setCreateError(null);
                }}
                onKeyDown={onKey}
                role="combobox"
                aria-expanded
                aria-controls={listId}
                aria-autocomplete="list"
                maxLength={NAME_MAX + 20}
                placeholder={tx({ en: "Type to search vendors…", ar: "اكتب للبحث عن مورد…" })}
                className="w-full rounded-md border border-neutral-200 bg-white px-2.5 py-1.5 text-sm text-foreground outline-none placeholder:text-neutral-400 focus:border-prime-500 dark:border-neutral-600 dark:bg-neutral-900"
              />
            </div>
            <ul id={listId} role="listbox" className="max-h-56 overflow-auto p-1">
              {searching && (
                <li className="px-3 py-2 text-xs text-neutral-400">{tx({ en: "Searching…", ar: "جارٍ البحث…" })}</li>
              )}
              {!searching && results.error != null && (
                <li className="px-3 py-2 text-xs text-red-600 dark:text-red-400">{errorText(results.error, tx)}</li>
              )}
              {!searching && !results.error && options.length === 0 && (
                <li className="px-3 py-2 text-xs text-neutral-400">
                  {typed
                    ? tx({ en: "No vendors match.", ar: "لا يوجد مورد مطابق." })
                    : tx({ en: "No vendors yet. Type a name to add one.", ar: "لا يوجد موردون بعد. اكتب اسمًا لإضافته." })}
                </li>
              )}
              {options.map((o, i) =>
                o.kind === "vendor" ? (
                  <li
                    key={o.vendor.id}
                    role="option"
                    aria-selected={o.vendor.id === value?.id}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => choose(i)}
                    className={`flex cursor-pointer items-center justify-between rounded-md px-3 py-2 text-sm transition-colors ${
                      i === activeIndex ? "bg-neutral-50 dark:bg-neutral-700/60" : ""
                    } ${o.vendor.id === value?.id ? "text-prime-700 dark:text-prime-400" : "text-neutral-700 dark:text-neutral-200"}`}
                  >
                    <span className="truncate">{o.vendor.name}</span>
                    {o.vendor.id === value?.id && (
                      <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M20 6L9 17l-5-5" />
                      </svg>
                    )}
                  </li>
                ) : (
                  <li
                    key="__create"
                    role="option"
                    aria-selected={false}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => choose(i)}
                    className={`flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-sm font-semibold text-prime-600 transition-colors dark:text-prime-400 ${i === activeIndex ? "bg-prime-50 dark:bg-prime-950/40" : ""}`}
                  >
                    <span aria-hidden="true">+</span>
                    <span className="truncate">{creating ? tx({ en: "Adding…", ar: "جارٍ الإضافة…" }) : tx({ en: `Create "${typed}"`, ar: `إنشاء "${typed}"` })}</span>
                  </li>
                ),
              )}
              {createError && <li className="px-3 py-2 text-xs text-red-600 dark:text-red-400">{createError}</li>}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
