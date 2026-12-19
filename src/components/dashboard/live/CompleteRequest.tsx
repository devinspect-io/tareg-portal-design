"use client";

// "Completed" on an approved request (POST /approvals/:id/close). It closes
// the request, creates the completed maintenance record (vendor = supplier,
// cost = request amount) and frees the vehicle, unless an open breakdown
// still holds it. The next service (km and / or date) feeds
// GET /maintenance/schedule and the due-soon alerts, so at least one is
// required for every type except an expense claim (422 NEXT_SERVICE_REQUIRED).
// Shared by Approvals and Maintenance.

import { useState } from "react";
import DatePicker from "@/components/dashboard/DatePicker";
import { Field, NumberInput } from "@/components/dashboard/RecordTools";
import { APPROVAL_TYPE_LABEL, ActionDialog } from "@/components/dashboard/live/LiveKit";
import { api } from "@/lib/api/client";
import type { ApiApproval, CloseApprovalBody } from "@/lib/api/types";
import { useT } from "@/lib/translations";

const KM_MAX = 10_000_000;

const today = () => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export const needsNextService = (a: ApiApproval) => a.type !== "expenseClaim";

export function CompleteRequestDialog({ a, onClose, onDone }: { a: ApiApproval; onClose: () => void; onDone: (result: ApiApproval | null, stale: boolean) => void }) {
  const { tx } = useT();
  const [km, setKm] = useState<number | null>(null);
  const [date, setDate] = useState("");
  const asks = needsNextService(a);

  const kmOk = km === null || (Number.isInteger(km) && km > 0 && km <= KM_MAX);
  const dateOk = !date || date > today();
  const valid = !asks || ((km !== null || date !== "") && kmOk && dateOk);

  return (
    <ActionDialog
      title={tx({ en: "Mark as completed", ar: "تسجيل كمكتمل" })}
      summary={
        <>
          <span dir="ltr" className="font-semibold text-foreground">{a.ref}</span>
          {" - "}
          {tx(APPROVAL_TYPE_LABEL[a.type])}
          {a.vehicle && (
            <>
              {" - "}
              <span dir="ltr">{a.vehicle.plateNumber}</span>
            </>
          )}
          {a.supplier ? ` : ${a.supplier.name}` : ""}
        </>
      }
      note={
        asks
          ? tx({
              en: "Closes the request, adds the completed maintenance record and sets the vehicle back to Active (unless an open breakdown still holds it). The next service feeds the schedule and due-soon alerts.",
              ar: "يغلق الطلب ويضيف سجل الصيانة المكتمل ويعيد المركبة إلى نشطة (ما لم يكن عليها بلاغ تعطل مفتوح). تغذي الصيانة القادمة الجدول وتنبيهات الاستحقاق.",
            })
          : tx({ en: "Closes the expense claim. No next service is needed.", ar: "يغلق مطالبة المصروفات. لا حاجة لصيانة قادمة." })
      }
      confirm={tx({ en: "Completed", ar: "مكتمل" })}
      tone="good"
      fields={
        asks ? (
          <>
            <Field label={tx({ en: "Next service at (km)", ar: "الصيانة القادمة عند (كم)" })}>
              <NumberInput value={km ?? Number.NaN} onChange={(v) => setKm(v > 0 ? Math.round(v) : null)} suffix={tx({ en: "km", ar: "كم" })} />
              {!kmOk && <p className="mt-1 text-xs text-red-600">{tx({ en: "Enter a valid odometer value.", ar: "أدخل قيمة عداد صحيحة." })}</p>}
            </Field>
            <Field label={tx({ en: "Next service date", ar: "تاريخ الصيانة القادمة" })}>
              <DatePicker value={date} onChange={setDate} />
              {!dateOk && <p className="mt-1 text-xs text-red-600">{tx({ en: "Pick a date after today.", ar: "اختر تاريخًا بعد اليوم." })}</p>}
            </Field>
            <p className={`text-xs sm:col-span-2 ${km === null && !date ? "text-accent-700 dark:text-accent-300" : "text-neutral-500 dark:text-neutral-400"}`}>
              {tx({ en: "Enter the next service km, date, or both (at least one).", ar: "أدخل عداد الصيانة القادمة أو تاريخها أو كليهما (واحد على الأقل)." })}
            </p>
          </>
        ) : undefined
      }
      fieldsValid={valid}
      run={() => {
        const body: CloseApprovalBody = {};
        if (asks && km !== null) body.nextServiceKm = km;
        if (asks && date) body.nextServiceDate = date;
        return api.post<ApiApproval>(`/approvals/${a.id}/close`, body);
      }}
      onClose={onClose}
      onDone={(result, stale) => onDone(result as ApiApproval | null, stale)}
    />
  );
}
