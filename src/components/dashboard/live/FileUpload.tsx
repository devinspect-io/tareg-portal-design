"use client";

// Attach photos or PDFs inside a form: each picked file goes straight to the
// files service (api.upload) and the form keeps only the returned ids, the
// same way the driver app attaches evidence. The OS file chooser is the only
// native piece; the control itself is styled like the rest of the forms.

import { useRef, useState } from "react";
import { Field } from "@/components/dashboard/RecordTools";
import { FileView } from "@/components/dashboard/live/Evidence";
import { api } from "@/lib/api/client";
import { errorText } from "@/lib/api/errors";
import { useT } from "@/lib/translations";

export type Attached = { id: string; name: string };

const MAX_BYTES = 10 * 1024 * 1024;

export function FileUploadField({
  label,
  hint,
  accept,
  files,
  onChange,
  max = 5,
  wide = true,
}: {
  label: string;
  hint?: string;
  accept: string;
  files: Attached[];
  onChange: (files: Attached[]) => void;
  max?: number;
  wide?: boolean;
}) {
  const { tx } = useT();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(0);
  const [error, setError] = useState<string | null>(null);

  async function pick(list: FileList | null) {
    if (!list?.length) return;
    setError(null);
    const picked = [...list].slice(0, Math.max(0, max - files.length));
    const tooBig = picked.find((f) => f.size > MAX_BYTES);
    if (tooBig) {
      setError(tx({ en: `${tooBig.name} is larger than 10 MB.`, ar: `${tooBig.name} أكبر من 10 ميجابايت.` }));
      return;
    }
    setBusy(picked.length);
    let next = files;
    for (const f of picked) {
      try {
        const info = await api.upload(f);
        next = [...next, { id: info.id, name: info.originalName || f.name }];
        onChange(next);
      } catch (e) {
        setError(`${f.name}: ${errorText(e, tx)}`);
      } finally {
        setBusy((n) => n - 1);
      }
    }
    if (input.current) input.current.value = "";
  }

  return (
    <Field label={label} wide={wide}>
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void pick(e.dataTransfer.files);
        }}
        className="rounded-lg border border-dashed border-neutral-300 bg-neutral-50/60 px-3 py-3 dark:border-neutral-700 dark:bg-neutral-800/40"
      >
        <input ref={input} type="file" accept={accept} multiple={max > 1} hidden onChange={(e) => void pick(e.target.files)} />
        {files.length > 0 && (
          <ul className="mb-2 space-y-1.5">
            {files.map((f) => (
              <li key={f.id} className="flex items-center justify-between gap-2 rounded-md bg-white px-2.5 py-1.5 text-sm shadow-sm dark:bg-neutral-900">
                <span className="flex min-w-0 items-center gap-2">
                  <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-prime-600" aria-hidden="true">
                    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
                    <path d="M14 3v5h5" />
                  </svg>
                  <span dir="ltr" className="truncate">{f.name}</span>
                </span>
                <button
                  type="button"
                  onClick={() => onChange(files.filter((x) => x.id !== f.id))}
                  className="shrink-0 text-xs font-semibold text-red-600 hover:text-red-500"
                >
                  {tx({ en: "Remove", ar: "إزالة" })}
                </button>
              </li>
            ))}
          </ul>
        )}
        {files.length < max && (
          <button
            type="button"
            disabled={busy > 0}
            onClick={() => input.current?.click()}
            className="flex w-full items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-semibold text-prime-600 transition-colors hover:bg-prime-50 disabled:opacity-60 dark:text-prime-400 dark:hover:bg-neutral-800"
          >
            <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 16V4M6 10l6-6 6 6M4 20h16" />
            </svg>
            {busy > 0 ? tx({ en: "Uploading…", ar: "جارٍ الرفع…" }) : tx({ en: "Choose a file or drop it here", ar: "اختر ملفًا أو أفلته هنا" })}
          </button>
        )}
      </div>
      {hint && <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">{hint}</p>}
      {error && (
        <p role="alert" className="mt-1 text-xs text-red-600">
          {error}
        </p>
      )}
    </Field>
  );
}

const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

/**
 * One photo (e.g. the vehicle photo): uploads to the files service and keeps
 * only the id. `value` null = no photo. The existing photo is shown through
 * useFile (signed-in download), so it works for ids saved earlier too.
 */
export function PhotoUploadField({
  label,
  hint,
  value,
  onChange,
  error: outerError,
}: {
  label: string;
  hint?: string;
  value: string | null;
  onChange: (id: string | null) => void;
  error?: string;
}) {
  const { tx } = useT();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pick(list: FileList | null) {
    const f = list?.[0];
    if (!f) return;
    setError(null);
    if (!PHOTO_TYPES.includes(f.type)) {
      setError(tx({ en: "Use a JPEG, PNG or WebP image.", ar: "استخدم صورة بصيغة JPEG أو PNG أو WebP." }));
      return;
    }
    if (f.size > MAX_BYTES) {
      setError(tx({ en: `${f.name} is larger than 10 MB.`, ar: `${f.name} أكبر من 10 ميجابايت.` }));
      return;
    }
    setBusy(true);
    try {
      const info = await api.upload(f);
      onChange(info.id);
    } catch (e) {
      setError(errorText(e, tx));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  const shownError = error ?? outerError;

  return (
    <Field label={label} wide>
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void pick(e.dataTransfer.files);
        }}
        className="flex items-center gap-4 rounded-lg border border-dashed border-neutral-300 bg-neutral-50/60 p-3 dark:border-neutral-700 dark:bg-neutral-800/40"
      >
        <input ref={input} type="file" accept={PHOTO_TYPES.join(",")} hidden onChange={(e) => void pick(e.target.files)} />
        <span className="relative block h-20 w-28 shrink-0 overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-sm dark:border-neutral-700 dark:bg-neutral-900">
          {value ? (
            <FileView key={value} id={value} size="thumb" className="h-full w-full" />
          ) : (
            <span className="flex h-full w-full items-center justify-center text-neutral-300 dark:text-neutral-600">
              <svg width={30} height={30} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 13l2-5a2 2 0 0 1 1.9-1.4h10.2A2 2 0 0 1 19 8l2 5v4a1 1 0 0 1-1 1h-1.5M3 13v4a1 1 0 0 0 1 1h1.5M3 13h18" />
                <circle cx={7.5} cy={17.5} r={1.8} />
                <circle cx={16.5} cy={17.5} r={1.8} />
              </svg>
            </span>
          )}
          {busy && <span className="absolute inset-0 animate-pulse bg-white/70 dark:bg-neutral-900/70" />}
        </span>
        <span className="flex min-w-0 flex-col items-start gap-1.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => input.current?.click()}
            className="inline-flex items-center gap-2 rounded-md bg-white px-3 py-1.5 text-sm font-semibold text-prime-600 shadow-sm transition-colors hover:bg-prime-50 disabled:opacity-60 dark:bg-neutral-900 dark:text-prime-400 dark:hover:bg-neutral-800"
          >
            <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 16V4M6 10l6-6 6 6M4 20h16" />
            </svg>
            {busy ? tx({ en: "Uploading…", ar: "جارٍ الرفع…" }) : value ? tx({ en: "Replace photo", ar: "استبدال الصورة" }) : tx({ en: "Upload photo", ar: "رفع صورة" })}
          </button>
          {value && !busy && (
            <button type="button" onClick={() => onChange(null)} className="text-xs font-semibold text-red-600 hover:text-red-500">
              {tx({ en: "Remove photo", ar: "إزالة الصورة" })}
            </button>
          )}
          <span className="text-xs text-neutral-500 dark:text-neutral-400">{hint ?? tx({ en: "JPEG, PNG or WebP, up to 10 MB. You can also drop it here.", ar: "JPEG أو PNG أو WebP حتى 10 ميجابايت. يمكنك أيضًا إفلاتها هنا." })}</span>
        </span>
      </div>
      {shownError && (
        <p role="alert" className="mt-1 text-xs text-red-600">
          {shownError}
        </p>
      )}
    </Field>
  );
}
