"use client";

// Marks a feature the portal has ready but the backend does not serve yet.
// Kept to one look so they are easy to find and remove once the API ships.

import { useT, type Bi } from "@/lib/translations";

export function PendingNote({ text }: { text: Bi }) {
  const { tx } = useT();
  return (
    <p className="flex items-start gap-2 rounded-lg bg-accent-50 px-3 py-2.5 text-xs text-accent-900 sm:col-span-2 dark:bg-accent-950/40 dark:text-accent-200">
      <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className="mt-px shrink-0" aria-hidden="true">
        <circle cx={12} cy={12} r={9} />
        <path d="M12 7v5l3 2" />
      </svg>
      <span>{tx(text)}</span>
    </p>
  );
}

export function PendingPanel({ title, text, action }: { title: Bi; text: Bi; action?: React.ReactNode }) {
  const { tx } = useT();
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-neutral-200 bg-white px-6 py-14 text-center dark:border-neutral-700 dark:bg-neutral-900">
      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-accent-50 text-accent-600 dark:bg-accent-950/40 dark:text-accent-300">
        <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
          <circle cx={12} cy={12} r={9} />
          <path d="M12 7v5l3 2" />
        </svg>
      </span>
      <p className="font-semibold text-foreground">{tx(title)}</p>
      <p className="max-w-lg text-sm text-neutral-500 dark:text-neutral-400">{tx(text)}</p>
      {action}
    </div>
  );
}
