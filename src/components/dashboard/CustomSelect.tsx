"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useModalRoom } from "@/components/dashboard/modal-room";

export type SelectOption = string | { value: string; label: string };

type CustomSelectProps = {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  /** Plain strings (value = label) or value/label pairs for ids with translated labels. */
  options: SelectOption[];
  placeholder?: string;
  error?: boolean;
  /** Read-only look: shows the value, does not open. */
  disabled?: boolean;
};

const norm = (o: SelectOption) => (typeof o === "string" ? { value: o, label: o } : o);

/** Themed dropdown replacing the native `<select>` — button + animated listbox. */
export default function CustomSelect({
  id,
  value,
  onChange,
  options,
  placeholder = "Select…",
  error,
  disabled = false,
}: CustomSelectProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  // Inside a form modal, the modal grows to fit the open list (no scrolling to reach it).
  useModalRoom(open, rootRef, listRef);
  const items = options.map(norm);
  const selectedLabel = items.find((o) => o.value === value)?.label;

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      // Escape closes only this popover: the surrounding RecordModal skips a
      // handled Escape, so the form (and what was typed) stays open.
      e.preventDefault();
      setOpen(false);
    }
    document.addEventListener("mousedown", handlePointerDown);
    // Capture phase: runs before the modal's own Escape handler.
    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        id={id}
        onClick={() => setOpen((o) => !o)}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`flex w-full items-center justify-between rounded-lg border bg-white px-3 py-2.5 text-start text-sm outline-none transition-colors focus:border-prime-500 focus:ring-4 focus:ring-prime-500/10 dark:bg-neutral-800 ${
          error
            ? "border-prime-500 ring-4 ring-prime-500/10 dark:border-prime-500"
            : "border-neutral-200 dark:border-neutral-700"
        } ${value ? "text-foreground" : "text-neutral-400 dark:text-neutral-500"} ${disabled ? "cursor-not-allowed opacity-60" : ""}`}
      >
        <span className="truncate">{selectedLabel || placeholder}</span>
        <motion.svg
          animate={{ rotate: open ? 180 : 0 }}
          transition={{ duration: 0.2 }}
          width={16}
          height={16}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="ms-2 shrink-0 text-neutral-400"
          aria-hidden="true"
        >
          <path d="M6 9l6 6 6-6" />
        </motion.svg>
      </button>

      <AnimatePresence>
        {open && (
          <motion.ul
            ref={listRef}
            role="listbox"
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.15, ease: "easeOut" }}
            className="absolute z-50 mt-1.5 max-h-60 w-full overflow-auto rounded-lg border border-neutral-200 bg-white p-1 shadow-lg dark:border-neutral-700 dark:bg-neutral-800"
          >
            {items.map((opt) => {
              const selected = opt.value === value;
              return (
                <li
                  key={opt.value}
                  role="option"
                  aria-selected={selected}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`flex cursor-pointer items-center justify-between rounded-md px-3 py-2 text-sm transition-colors ${
                    selected
                      ? "bg-prime-50 text-prime-700 dark:bg-prime-950/40 dark:text-prime-400"
                      : "text-neutral-700 hover:bg-neutral-50 dark:text-neutral-200 dark:hover:bg-neutral-700/60"
                  }`}
                >
                  {opt.label}
                  {selected && (
                    <svg
                      width={16}
                      height={16}
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2.4}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M20 6L9 17l-5-5" />
                    </svg>
                  )}
                </li>
              );
            })}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}
