"use client";

// Send a message from the portal to drivers' apps (all drivers, or chosen
// ones). BACKEND PENDING: the API has no notifications module yet; this posts
// POST /notifications (NewDriverNotification in lib/api/types.ts) and, until
// that ships, keeps the form filled with a clear message.

import { useState } from "react";
import CustomSelect from "@/components/dashboard/CustomSelect";
import { Field, RecordModal, TextArea, TextInput } from "@/components/dashboard/RecordTools";
import { FormError } from "@/components/dashboard/live/LiveKit";
import { PendingNote } from "@/components/dashboard/live/Pending";
import { api } from "@/lib/api/client";
import { pendingServer } from "@/lib/api/errors";
import { useApi } from "@/lib/api/hooks";
import type { ApiDriver, NewDriverNotification } from "@/lib/api/types";
import { useT } from "@/lib/translations";

const TITLE_MAX = 100;
const BODY_MAX = 500;

export function SendNotification({ open, onClose, onSent }: { open: boolean; onClose: () => void; onSent: () => void }) {
  const { tx } = useT();
  const [audience, setAudience] = useState<"all" | "drivers">("all");
  const [driverIds, setDriverIds] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const drivers = useApi(() => api.page<ApiDriver>("/drivers", { pageSize: 100, status: "active" }), "drivers-active");

  const all = drivers.data?.items ?? [];
  const nameOf = (id: string) => {
    const d = all.find((x) => x.id === id);
    return d ? tx(d.name) : id;
  };
  const remaining = all.filter((d) => !driverIds.includes(d.id)).map((d) => ({ value: d.id, label: `${tx(d.name)} (${d.employeeNo})` }));
  const t = title.trim();
  const b = body.trim();
  const valid = t.length > 0 && t.length <= TITLE_MAX && b.length > 0 && b.length <= BODY_MAX && (audience === "all" || driverIds.length > 0);

  async function send() {
    if (!valid || saving) return;
    const payload: NewDriverNotification = { audience, driverIds: audience === "all" ? [] : driverIds, title: t, body: b };
    setSaving(true);
    setError(null);
    try {
      await api.post("/notifications", payload);
      setTitle("");
      setBody("");
      setDriverIds([]);
      onSent();
    } catch (e) {
      setError(pendingServer(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <RecordModal open={open} title={tx({ en: "Send a notification to drivers", ar: "إرسال إشعار إلى السائقين" })} onClose={saving ? () => {} : onClose} onSave={send} canSave={valid && !saving}>
      <Field label={tx({ en: "Send to", ar: "إرسال إلى" })} wide>
        <CustomSelect
          value={audience}
          onChange={(v) => setAudience(v as "all" | "drivers")}
          options={[
            { value: "all", label: tx({ en: "All active drivers", ar: "كل السائقين النشطين" }) },
            { value: "drivers", label: tx({ en: "Chosen drivers", ar: "سائقون محددون" }) },
          ]}
        />
      </Field>
      {audience === "drivers" && (
        <Field label={tx({ en: "Drivers", ar: "السائقون" })} wide>
          <CustomSelect value="" onChange={(id) => id && setDriverIds((ids) => [...ids, id])} options={remaining} placeholder={tx({ en: "Add a driver", ar: "أضف سائقًا" })} />
          {driverIds.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {driverIds.map((id) => (
                <span key={id} className="flex items-center gap-1 rounded-full bg-prime-50 py-0.5 ps-2.5 pe-1 text-xs font-medium text-prime-800 dark:bg-prime-950/50 dark:text-prime-200">
                  {nameOf(id)}
                  <button
                    type="button"
                    onClick={() => setDriverIds((ids) => ids.filter((x) => x !== id))}
                    aria-label={tx({ en: `Remove ${nameOf(id)}`, ar: `إزالة ${nameOf(id)}` })}
                    className="rounded-full p-0.5 hover:bg-prime-100 dark:hover:bg-prime-900"
                  >
                    <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" aria-hidden="true">
                      <path d="M6 6l12 12M18 6L6 18" />
                    </svg>
                  </button>
                </span>
              ))}
            </div>
          )}
        </Field>
      )}
      <Field label={tx({ en: "Title", ar: "العنوان" })} wide>
        <TextInput value={title} onChange={setTitle} placeholder={tx({ en: "e.g. Odometer readings due Thursday", ar: "مثال: قراءات العداد مطلوبة يوم الخميس" })} />
      </Field>
      <Field label={tx({ en: "Message", ar: "الرسالة" })} wide>
        <TextArea value={body} onChange={setBody} />
        <p className="mt-1 text-end text-xs text-neutral-500" dir="ltr">
          <span className={b.length > BODY_MAX ? "text-red-600" : ""}>{b.length}</span>/{BODY_MAX}
        </p>
      </Field>
      <PendingNote
        text={{
          en: "Sending needs the backend notifications update. Until it is live, Send keeps your message and says so.",
          ar: "يتطلب الإرسال تحديث الإشعارات في الخادم. حتى تفعيله، يحتفظ الإرسال برسالتك ويوضح ذلك.",
        }}
      />
      <FormError error={error} />
    </RecordModal>
  );
}
