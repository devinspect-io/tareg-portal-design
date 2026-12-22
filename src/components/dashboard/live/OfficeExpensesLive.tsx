"use client";

// Expense Invoices on the real expenses module (backend 2026-12-20): office
// invoices with a VAT rate per invoice, a vendor from the searchable vendor
// dropdown (GET/POST /vendors), an optional vehicle and driver, the payment
// method and at least one attachment (PDF or photo, uploaded to the files
// service first). GET /expenses (expenses:view) with filters category,
// vehicleId, driverId, vendorId, from, to, search; POST / PATCH / DELETE need
// expenses:manage. `amount` is before VAT; the server works out `vatAmount`
// and `total` from the invoice's own `vatRate` (null = no VAT), and the form
// previews them the same way.
//
// Replaces live/InvoicesLive.tsx (PARKED: built ahead against a guessed
// contract) and the older maintenance-backed live/ExpensesLive.tsx (PARKED).

import { useCallback, useState } from "react";
import { AnimatePresence } from "framer-motion";
import CustomSelect from "@/components/dashboard/CustomSelect";
import DatePicker from "@/components/dashboard/DatePicker";
import DataTable, { Badge } from "@/components/dashboard/DataTable";
import { Block, Page } from "@/components/dashboard/ModulePage";
import { EditButton, Field, FilterBar, NumberInput, RecordModal, TextArea, TextInput, Toast } from "@/components/dashboard/RecordTools";
import { FileGallery, FileLightbox, FileThumbs } from "@/components/dashboard/live/Evidence";
import { FileUploadField, type Attached } from "@/components/dashboard/live/FileUpload";
import { Dialog, DriverCell, Fact, FormError, LiveState, Pager, Refreshing, VehicleCell, countText, useDebounced, useFleetOptions } from "@/components/dashboard/live/LiveKit";
import VendorPicker, { type VendorRef } from "@/components/dashboard/live/VendorPicker";
import { ApiError, api } from "@/lib/api/client";
import { errorText, fieldErrors } from "@/lib/api/errors";
import { useApi, useApiPage } from "@/lib/api/hooks";
import { useCan } from "@/lib/api/session";
import type { ApiExpense, ApiVendor, ExpenseCategory, ExpenseInput, PaymentMethod } from "@/lib/api/types";
import { downloadCsv, fetchAllPages, type ExportColumn } from "@/lib/export";
import { fmtDate, fmtSAR, todayISO } from "@/lib/fleet-data";
import { useT, type Bi } from "@/lib/translations";

const PAGE_SIZE = 20;
const RECEIPT_MAX = 100;
const NOTES_MAX = 1000;
const MAX_FILES = 10;
/** The API's page limit, and how many pages the totals read before saying "+". */
const TOTALS_PAGE = 100;
const TOTALS_MAX_PAGES = 10;

export const EXPENSE_CATEGORY_LABEL: Record<ExpenseCategory, Bi> = {
  fuel: { en: "Fuel", ar: "وقود" },
  tolls: { en: "Tolls", ar: "رسوم الطرق" },
  parking: { en: "Parking", ar: "مواقف" },
  carWash: { en: "Car wash", ar: "غسيل السيارة" },
  governmentFees: { en: "Government fees", ar: "رسوم حكومية" },
  finePayment: { en: "Fine payment", ar: "سداد مخالفة" },
  maintenance: { en: "Maintenance", ar: "صيانة" },
  other: { en: "Other", ar: "أخرى" },
};

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, Bi> = {
  cash: { en: "Cash", ar: "نقدًا" },
  card: { en: "Card", ar: "بطاقة" },
  bankTransfer: { en: "Bank transfer", ar: "تحويل بنكي" },
  pettyCash: { en: "Petty cash", ar: "العهدة النقدية" },
};

/** Common Saudi VAT rates; anything else goes in "Custom". */
const VAT_PRESETS = ["15", "10", "5"];
const VAT_NONE = "none";
const VAT_CUSTOM = "custom";

const round2 = (n: number) => Math.round(n * 100) / 100;
/** Same as the server: amount × rate rounded to halalas (200.5 at 15% = 30.08). */
export function vatOf(amount: number, rate: number | null) {
  const vatAmount = rate ? Math.round(amount * rate) / 100 : 0;
  return { vatAmount, total: round2(amount + vatAmount) };
}

const vatLabel = (rate: number | null, tx: (b: Bi) => string) => (rate ? `${rate}%` : tx({ en: "No VAT", ar: "بدون ضريبة" }));

type Draft = {
  date: string;
  category: ExpenseCategory | "";
  amount: number;
  /** "none", a preset ("15"), or "custom" with `vatCustom`. */
  vat: string;
  vatCustom: number;
  vehicleId: string;
  driverId: string;
  vendor: VendorRef | null;
  paymentMethod: PaymentMethod | "";
  receiptNumber: string;
  attachments: Attached[];
  notes: string;
};

const newDraft = (): Draft => ({
  date: todayISO(),
  category: "",
  amount: NaN,
  vat: "15",
  vatCustom: NaN,
  vehicleId: "",
  driverId: "",
  vendor: null,
  paymentMethod: "",
  receiptNumber: "",
  attachments: [],
  notes: "",
});

function draftOf(e: ApiExpense, tx: (b: Bi) => string): Draft {
  const rate = e.vatRate;
  const vat = !rate ? VAT_NONE : VAT_PRESETS.includes(String(rate)) ? String(rate) : VAT_CUSTOM;
  return {
    date: e.date,
    category: e.category,
    amount: e.amount,
    vat,
    vatCustom: vat === VAT_CUSTOM ? (rate as number) : NaN,
    vehicleId: e.vehicleId ?? "",
    driverId: e.driverId ?? "",
    vendor: e.vendor ? { id: e.vendor.id, name: e.vendor.name } : null,
    paymentMethod: e.paymentMethod ?? "",
    receiptNumber: e.receiptNumber ?? "",
    attachments: e.attachments.map((id, i) => ({ id, name: tx({ en: `Attachment ${i + 1}`, ar: `مرفق ${i + 1}` }) })),
    notes: e.notes ?? "",
  };
}

/** Which field a 422 code belongs to. */
const CODE_FIELD: Record<string, keyof Draft> = {
  VEHICLE_NOT_FOUND: "vehicleId",
  DRIVER_NOT_FOUND: "driverId",
  VENDOR_NOT_FOUND: "vendor",
  FILE_NOT_FOUND: "attachments",
};
/** Server field paths onto form fields. */
const SERVER_FIELD: Record<string, keyof Draft> = { vendorId: "vendor", vatRate: "vat" };

function Err({ msg }: { msg?: string }) {
  return msg ? <p className="mt-1 text-xs text-red-600 dark:text-red-400">{msg}</p> : null;
}

function ExpenseForm({ editing, open, onClose, onSaved }: { editing: ApiExpense | null; open: boolean; onClose: () => void; onSaved: (e: ApiExpense | null, kind: "created" | "updated" | "deleted") => void }) {
  const { tx, language } = useT();
  // Mounted with a key per record, so the draft starts from it.
  const [draft, setDraft] = useState<Draft>(() => (editing ? draftOf(editing, tx) : newDraft()));
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [serverErrors, setServerErrors] = useState<Partial<Record<keyof Draft, string>>>({});
  const { vehicleOptions, driverOptions } = useFleetOptions();
  const set = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }));
  const sar = language === "ar" ? "ر.س" : "SAR";

  const vatRate: number | null = draft.vat === VAT_NONE ? null : draft.vat === VAT_CUSTOM ? (Number.isFinite(draft.vatCustom) ? draft.vatCustom : NaN) : Number(draft.vat);
  const amountOk = Number.isFinite(draft.amount) && draft.amount > 0 && draft.amount <= 100_000_000;
  const preview = amountOk && (vatRate === null || Number.isFinite(vatRate)) ? vatOf(draft.amount, vatRate) : null;

  const req = tx({ en: "Required", ar: "مطلوب" });
  const errors: Partial<Record<keyof Draft, string>> = {};
  if (!draft.date) errors.date = req;
  else if (draft.date > todayISO()) errors.date = tx({ en: "The date cannot be in the future.", ar: "لا يمكن أن يكون التاريخ في المستقبل." });
  if (!draft.category) errors.category = tx({ en: "Choose a category", ar: "اختر الفئة" });
  if (!amountOk) errors.amount = tx({ en: "Enter the amount before VAT (more than 0)", ar: "أدخل المبلغ قبل الضريبة (أكبر من 0)" });
  if (draft.vat === VAT_CUSTOM && !(Number.isFinite(draft.vatCustom) && draft.vatCustom > 0 && draft.vatCustom <= 100)) errors.vat = tx({ en: "A rate above 0, at most 100", ar: "نسبة أكبر من 0 وحتى 100" });
  if (draft.receiptNumber.trim().length > RECEIPT_MAX) errors.receiptNumber = tx({ en: `At most ${RECEIPT_MAX} characters`, ar: `${RECEIPT_MAX} حرفًا كحد أقصى` });
  if (draft.notes.trim().length > NOTES_MAX) errors.notes = tx({ en: `At most ${NOTES_MAX} characters`, ar: `${NOTES_MAX} حرف كحد أقصى` });
  if (draft.attachments.length === 0) errors.attachments = tx({ en: "Attach at least one PDF or photo of the invoice.", ar: "أرفق ملف PDF أو صورة واحدة على الأقل للفاتورة." });
  const valid = Object.keys(errors).length === 0;
  const shown = (k: keyof Draft) => (tried ? errors[k] : undefined) ?? serverErrors[k];

  function fail(e: unknown) {
    const out: Partial<Record<keyof Draft, string>> = {};
    for (const [k, msg] of Object.entries(fieldErrors(e))) {
      const f = SERVER_FIELD[k] ?? (k in draft ? (k as keyof Draft) : undefined);
      if (f) out[f] = msg;
    }
    if (e instanceof ApiError && CODE_FIELD[e.code]) out[CODE_FIELD[e.code]] = errorText(e, tx);
    setServerErrors(out);
    setError(e);
  }

  async function save() {
    setTried(true);
    if (!valid || saving) return;
    const body: ExpenseInput = {
      date: draft.date,
      category: draft.category as ExpenseCategory,
      amount: draft.amount,
      vatRate,
      vehicleId: draft.vehicleId || null,
      driverId: draft.driverId || null,
      vendorId: draft.vendor?.id ?? null,
      paymentMethod: draft.paymentMethod || null,
      receiptNumber: draft.receiptNumber.trim() || null,
      attachments: draft.attachments.map((f) => f.id),
      notes: draft.notes.trim() || null,
    };
    setSaving(true);
    setError(null);
    setServerErrors({});
    try {
      if (editing) onSaved(await api.patch<ApiExpense>(`/expenses/${editing.id}`, body), "updated");
      else onSaved(await api.post<ApiExpense>("/expenses", body), "created");
    } catch (e) {
      fail(e);
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!editing || saving) return;
    setSaving(true);
    setError(null);
    try {
      await api.delete(`/expenses/${editing.id}`);
      onSaved(null, "deleted");
    } catch (e) {
      fail(e);
    } finally {
      setSaving(false);
    }
  }

  const categoryOptions = (Object.keys(EXPENSE_CATEGORY_LABEL) as ExpenseCategory[]).map((c) => ({ value: c, label: tx(EXPENSE_CATEGORY_LABEL[c]) }));
  const paymentOptions = [{ value: "", label: tx({ en: "Not recorded", ar: "غير مسجل" }) }, ...(Object.keys(PAYMENT_METHOD_LABEL) as PaymentMethod[]).map((p) => ({ value: p, label: tx(PAYMENT_METHOD_LABEL[p]) }))];
  const vatOptions = [
    ...VAT_PRESETS.map((r) => ({ value: r, label: `${r}%` })),
    { value: VAT_NONE, label: tx({ en: "No VAT", ar: "بدون ضريبة" }) },
    { value: VAT_CUSTOM, label: tx({ en: "Other rate…", ar: "نسبة أخرى…" }) },
  ];

  return (
    <RecordModal
      open={open}
      title={editing ? `${tx({ en: "Edit expense", ar: "تعديل المصروف" })} ${editing.ref}` : tx({ en: "Add expense", ar: "إضافة مصروف" })}
      onClose={saving ? () => {} : onClose}
      onSave={save}
      onDelete={editing ? remove : undefined}
      canSave={!saving}
    >
      <Field label={tx({ en: "Invoice date", ar: "تاريخ الفاتورة" })}>
        <DatePicker value={draft.date} onChange={(v) => set({ date: v })} />
        <Err msg={shown("date")} />
      </Field>
      <Field label={tx({ en: "Category", ar: "الفئة" })}>
        <CustomSelect value={draft.category} onChange={(v) => set({ category: v as ExpenseCategory })} options={categoryOptions} placeholder={tx({ en: "Choose a category", ar: "اختر الفئة" })} error={Boolean(shown("category"))} />
        <Err msg={shown("category")} />
      </Field>
      <Field label={tx({ en: "Amount before VAT", ar: "المبلغ قبل الضريبة" })}>
        <NumberInput value={draft.amount} onChange={(v) => set({ amount: v })} suffix={sar} step="any" emptyAsNaN />
        <Err msg={shown("amount")} />
      </Field>
      <Field label={tx({ en: "VAT rate on this invoice", ar: "نسبة الضريبة في هذه الفاتورة" })}>
        <CustomSelect value={draft.vat} onChange={(v) => set({ vat: v })} options={vatOptions} error={Boolean(shown("vat"))} />
        {draft.vat === VAT_CUSTOM && (
          <div className="mt-2">
            <NumberInput value={draft.vatCustom} onChange={(v) => set({ vatCustom: v })} suffix="%" step="any" max={100} emptyAsNaN />
          </div>
        )}
        <Err msg={shown("vat")} />
      </Field>
      <div className="grid grid-cols-3 gap-2 rounded-lg bg-neutral-50 px-3 py-2.5 text-sm sm:col-span-2 dark:bg-neutral-800/60">
        <span>
          <span className="block text-xs text-neutral-500 dark:text-neutral-400">{tx({ en: "Before VAT", ar: "قبل الضريبة" })}</span>
          <span className="font-semibold text-foreground">{amountOk ? fmtSAR(round2(draft.amount), language) : "-"}</span>
        </span>
        <span>
          <span className="block text-xs text-neutral-500 dark:text-neutral-400">{vatRate === null ? tx({ en: "VAT", ar: "الضريبة" }) : tx({ en: `VAT (${Number.isFinite(vatRate) ? vatRate : "?"}%)`, ar: `الضريبة (${Number.isFinite(vatRate) ? vatRate : "?"}%)` })}</span>
          <span className="font-semibold text-foreground">{preview ? fmtSAR(preview.vatAmount, language) : "-"}</span>
        </span>
        <span>
          <span className="block text-xs text-neutral-500 dark:text-neutral-400">{tx({ en: "Total", ar: "الإجمالي" })}</span>
          <span className="font-bold text-prime-700 dark:text-prime-300">{preview ? fmtSAR(preview.total, language) : "-"}</span>
        </span>
      </div>
      <Field label={tx({ en: "Vendor (optional)", ar: "المورد (اختياري)" })} wide>
        <VendorPicker value={draft.vendor} onChange={(vendor) => set({ vendor })} error={Boolean(shown("vendor"))} />
        <Err msg={shown("vendor")} />
      </Field>
      <Field label={tx({ en: "Vehicle (optional)", ar: "المركبة (اختياري)" })}>
        <CustomSelect value={draft.vehicleId} onChange={(v) => set({ vehicleId: v })} options={[{ value: "", label: tx({ en: "Not for one vehicle", ar: "ليست لمركبة محددة" }) }, ...vehicleOptions]} placeholder={tx({ en: "Choose a vehicle", ar: "اختر المركبة" })} error={Boolean(shown("vehicleId"))} />
        <Err msg={shown("vehicleId")} />
      </Field>
      <Field label={tx({ en: "Driver (optional)", ar: "السائق (اختياري)" })}>
        <CustomSelect value={draft.driverId} onChange={(v) => set({ driverId: v })} options={[{ value: "", label: tx({ en: "Not for one driver", ar: "ليس لسائق محدد" }) }, ...driverOptions]} placeholder={tx({ en: "Choose a driver", ar: "اختر السائق" })} error={Boolean(shown("driverId"))} />
        <Err msg={shown("driverId")} />
      </Field>
      <Field label={tx({ en: "Payment method (optional)", ar: "طريقة الدفع (اختياري)" })}>
        <CustomSelect value={draft.paymentMethod} onChange={(v) => set({ paymentMethod: v as PaymentMethod | "" })} options={paymentOptions} />
      </Field>
      <Field label={tx({ en: "Receipt number (optional)", ar: "رقم الإيصال (اختياري)" })}>
        <TextInput dir="ltr" value={draft.receiptNumber} onChange={(v) => set({ receiptNumber: v })} placeholder="R-77" />
        <Err msg={shown("receiptNumber")} />
      </Field>
      <FileUploadField
        label={tx({ en: "Invoice (PDF or photo)", ar: "الفاتورة (PDF أو صورة)" })}
        hint={tx({ en: "At least one file. PDF or a photo, up to 10 MB each.", ar: "ملف واحد على الأقل. PDF أو صورة، حتى 10 ميجابايت لكل ملف." })}
        accept="application/pdf,image/*"
        files={draft.attachments}
        onChange={(attachments) => set({ attachments })}
        max={MAX_FILES}
      />
      {shown("attachments") && (
        <p className="-mt-2 text-xs text-red-600 sm:col-span-2 dark:text-red-400">{shown("attachments")}</p>
      )}
      <Field label={tx({ en: "Notes (optional)", ar: "ملاحظات (اختياري)" })} wide>
        <TextArea value={draft.notes} onChange={(v) => set({ notes: v })} />
        <Err msg={shown("notes")} />
      </Field>
      <FormError error={error} />
    </RecordModal>
  );
}

function Detail({ e, canManage, onClose, onEdit, onZoom }: { e: ApiExpense; canManage: boolean; onClose: () => void; onEdit: () => void; onZoom: (i: number) => void }) {
  const { tx, language } = useT();
  return (
    <Dialog wide title={`${tx({ en: "Expense", ar: "مصروف" })} ${e.ref}`} onClose={onClose}>
      <div className="space-y-5 overflow-y-auto px-5 py-5">
        <FileGallery ids={e.attachments} empty={tx({ en: "No files attached", ar: "لا توجد ملفات مرفقة" })} onZoom={onZoom} />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Fact label={tx({ en: "Invoice date", ar: "تاريخ الفاتورة" })}>{fmtDate(e.date, language)}</Fact>
          <Fact label={tx({ en: "Category", ar: "الفئة" })}>{tx(EXPENSE_CATEGORY_LABEL[e.category] ?? EXPENSE_CATEGORY_LABEL.other)}</Fact>
          <Fact label={tx({ en: "Vendor", ar: "المورد" })}>{e.vendor?.name ?? "-"}</Fact>
          <Fact label={tx({ en: "Payment method", ar: "طريقة الدفع" })}>{e.paymentMethod ? tx(PAYMENT_METHOD_LABEL[e.paymentMethod]) : "-"}</Fact>
          <Fact label={tx({ en: "Before VAT", ar: "قبل الضريبة" })}>{fmtSAR(e.amount, language)}</Fact>
          <Fact label={tx({ en: "VAT", ar: "الضريبة" })}>
            {fmtSAR(e.vatAmount, language)} <span className="text-xs font-normal text-neutral-500">({vatLabel(e.vatRate, tx)})</span>
          </Fact>
          <Fact label={tx({ en: "Total", ar: "الإجمالي" })}>{fmtSAR(e.total, language)}</Fact>
          <Fact label={tx({ en: "Receipt no.", ar: "رقم الإيصال" })}>
            <span dir="ltr">{e.receiptNumber || "-"}</span>
          </Fact>
          <Fact label={tx({ en: "Vehicle", ar: "المركبة" })}>
            <VehicleCell vehicle={e.vehicle} />
          </Fact>
          <Fact label={tx({ en: "Driver", ar: "السائق" })}>
            <DriverCell driver={e.driver} />
          </Fact>
          {e.notes && (
            <Fact label={tx({ en: "Notes", ar: "ملاحظات" })} wide>
              <span className="font-normal whitespace-pre-line">{e.notes}</span>
            </Fact>
          )}
        </div>
      </div>
      {canManage && (
        <div className="flex justify-end border-t border-neutral-100 px-5 py-4 dark:border-neutral-800">
          <button onClick={onEdit} className="rounded-lg bg-prime-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-prime-500">
            {tx({ en: "Edit expense", ar: "تعديل المصروف" })}
          </button>
        </div>
      )}
    </Dialog>
  );
}

type Totals = { amount: number; vat: number; total: number; count: number; partial: boolean };
type Modal = { mode: "create" } | { mode: "edit"; expense: ApiExpense } | null;

export default function OfficeExpensesLive() {
  const { tx, language } = useT();
  const can = useCan();
  const canManage = can("expenses:manage");

  const [category, setCategory] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [driverId, setDriverId] = useState("");
  const [vendorId, setVendorId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [modal, setModal] = useState<Modal>(null);
  const [detail, setDetail] = useState<ApiExpense | null>(null);
  const [lightbox, setLightbox] = useState<{ ids: string[]; start: number } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const q = useDebounced(search.trim());
  const { vehicleOptions, driverOptions } = useFleetOptions();
  // Vendor filter: the first 100 active vendors (the API's page limit).
  const vendorList = useApi(() => api.page<ApiVendor>("/vendors", { pageSize: 100 }), "vendor-filter");
  const vendorOptions = (vendorList.data?.items ?? []).map((v) => ({ value: v.id, label: v.name }));

  const query = { category, vehicleId, driverId, vendorId, from, to, search: q };
  const key = JSON.stringify(query);
  const { items, total, loading, fetching, error, reload } = useApiPage(() => api.page<ApiExpense>("/expenses", { ...query, page, pageSize: PAGE_SIZE }), JSON.stringify([key, page]));

  // Totals over the whole filtered range, not just this page (up to 1,000 invoices).
  const totals = useApi<Totals>(async () => {
    const t: Totals = { amount: 0, vat: 0, total: 0, count: 0, partial: false };
    for (let p = 1; p <= TOTALS_MAX_PAGES; p++) {
      const res = await api.page<ApiExpense>("/expenses", { ...query, page: p, pageSize: TOTALS_PAGE });
      for (const e of res.items) {
        t.amount += e.amount;
        t.vat += e.vatAmount;
        t.total += e.total;
      }
      t.count += res.items.length;
      if (p * TOTALS_PAGE >= res.total || res.items.length === 0) return { ...t, amount: round2(t.amount), vat: round2(t.vat), total: round2(t.total) };
    }
    return { ...t, amount: round2(t.amount), vat: round2(t.vat), total: round2(t.total), partial: true };
  }, key);

  const filter = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(1);
  };
  const clearToast = useCallback(() => setToast(null), []);
  const closeLightbox = useCallback(() => setLightbox(null), []);
  const closeDetail = useCallback(() => setDetail(null), []);

  const exportColumns: ExportColumn<ApiExpense>[] = [
    { header: { en: "Ref.", ar: "المرجع" }, value: (e) => e.ref },
    { header: { en: "Invoice date", ar: "تاريخ الفاتورة" }, value: (e) => e.date },
    { header: { en: "Category", ar: "الفئة" }, value: (e) => tx(EXPENSE_CATEGORY_LABEL[e.category] ?? EXPENSE_CATEGORY_LABEL.other) },
    { header: { en: "Vendor", ar: "المورد" }, value: (e) => e.vendor?.name },
    { header: { en: "Vehicle", ar: "المركبة" }, value: (e) => e.vehicle?.plateNumber },
    { header: { en: "Driver", ar: "السائق" }, value: (e) => (e.driver ? tx(e.driver.name) : "") },
    { header: { en: "Amount before VAT (SAR)", ar: "المبلغ قبل الضريبة (ر.س)" }, value: (e) => e.amount },
    { header: { en: "VAT rate (%)", ar: "نسبة الضريبة (%)" }, value: (e) => e.vatRate ?? "" },
    { header: { en: "VAT (SAR)", ar: "الضريبة (ر.س)" }, value: (e) => e.vatAmount },
    { header: { en: "Total (SAR)", ar: "الإجمالي (ر.س)" }, value: (e) => e.total },
    { header: { en: "Payment method", ar: "طريقة الدفع" }, value: (e) => (e.paymentMethod ? tx(PAYMENT_METHOD_LABEL[e.paymentMethod]) : "") },
    { header: { en: "Receipt no.", ar: "رقم الإيصال" }, value: (e) => e.receiptNumber },
    { header: { en: "Files", ar: "الملفات" }, value: (e) => e.attachments.length },
    { header: { en: "Notes", ar: "ملاحظات" }, value: (e) => e.notes },
  ];
  const onExport = async () => downloadCsv("expenses", tx, await fetchAllPages<ApiExpense>("/expenses", query), exportColumns);
  const categoryOptions = (Object.keys(EXPENSE_CATEGORY_LABEL) as ExpenseCategory[]).map((c) => ({ value: c, label: tx(EXPENSE_CATEGORY_LABEL[c]) }));
  const filtered = Boolean(category || vehicleId || driverId || vendorId || from || to || q);
  const t = totals.data;
  const money = (n: number | undefined) => (n === undefined ? "-" : `${fmtSAR(n, language)}${t?.partial ? "+" : ""}`);

  const editing = modal?.mode === "edit" ? modal.expense : null;

  return (
    <Page
      moduleKey="expenses"
      onExport={onExport}
      primaryAction={canManage ? { en: "Add expense", ar: "إضافة مصروف" } : undefined}
      onPrimaryAction={() => setModal({ mode: "create" })}
      subtitle={{
        en: "Office expense invoices (fuel, tolls, parking, fees...) with the invoice's own VAT rate and the PDF or photo attached.",
        ar: "فواتير مصروفات المكتب (وقود، رسوم طرق، مواقف، رسوم...) بنسبة الضريبة الخاصة بكل فاتورة مع إرفاق ملف PDF أو صورة.",
      }}
      stats={[
        { label: { en: "Invoices", ar: "الفواتير" }, value: loading ? "-" : countText(total), tone: "info" },
        { label: { en: "Before VAT", ar: "قبل الضريبة" }, value: money(t?.amount) },
        { label: { en: "VAT", ar: "الضريبة" }, value: money(t?.vat), tone: "warn" },
        { label: { en: "Total", ar: "الإجمالي" }, value: money(t?.total), tone: "good" },
      ]}
    >
      <Block>
        <FilterBar
          search={search}
          onSearch={filter(setSearch)}
          searchPlaceholder={tx({ en: "Search ref., receipt no. or notes…", ar: "ابحث بالمرجع أو رقم الإيصال أو الملاحظات…" })}
          filters={[
            { label: tx({ en: "All categories", ar: "كل الفئات" }), value: category, onChange: filter(setCategory), options: categoryOptions },
            { label: tx({ en: "All vendors", ar: "كل الموردين" }), value: vendorId, onChange: filter(setVendorId), options: vendorOptions },
            { label: tx({ en: "All vehicles", ar: "كل المركبات" }), value: vehicleId, onChange: filter(setVehicleId), options: vehicleOptions },
            { label: tx({ en: "All drivers", ar: "كل السائقين" }), value: driverId, onChange: filter(setDriverId), options: driverOptions },
          ]}
          from={from}
          to={to}
          onFrom={filter(setFrom)}
          onTo={filter(setTo)}
          shown={items.length}
          total={total}
          onClear={() => {
            setCategory("");
            setVendorId("");
            setVehicleId("");
            setDriverId("");
            setFrom("");
            setTo("");
            setSearch("");
            setPage(1);
          }}
        />
      </Block>
      <Block>
        <LiveState loading={loading} error={error && items.length === 0 ? error : null} onRetry={reload}>
          <Refreshing on={fetching} />
          <DataTable
            title={tx({ en: "Expense invoices", ar: "فواتير المصروفات" })}
            searchable={false}
            empty={filtered ? tx({ en: "No expenses match these filters.", ar: "لا توجد مصروفات مطابقة." }) : tx({ en: "No expenses yet. Use Add expense to record one.", ar: "لا توجد مصروفات بعد. استخدم إضافة مصروف لتسجيل واحد." })}
            headers={[
              tx({ en: "Ref.", ar: "المرجع" }),
              tx({ en: "Date", ar: "التاريخ" }),
              tx({ en: "Category", ar: "الفئة" }),
              tx({ en: "Vendor", ar: "المورد" }),
              tx({ en: "Vehicle", ar: "المركبة" }),
              tx({ en: "Driver", ar: "السائق" }),
              tx({ en: "Before VAT", ar: "قبل الضريبة" }),
              tx({ en: "VAT", ar: "الضريبة" }),
              tx({ en: "Total", ar: "الإجمالي" }),
              tx({ en: "Invoice", ar: "الفاتورة" }),
              ...(canManage ? [""] : []),
            ]}
            rows={items.map((e) => ({
              key: e.id,
              cells: [
                <button key="ref" dir="ltr" onClick={() => setDetail(e)} className="font-semibold text-prime-600 hover:underline dark:text-prime-400">
                  {e.ref}
                </button>,
                fmtDate(e.date, language),
                <Badge key="c" label={tx(EXPENSE_CATEGORY_LABEL[e.category] ?? EXPENSE_CATEGORY_LABEL.other)} tone="info" />,
                <span key="vn" className="block min-w-32 whitespace-normal">
                  {e.vendor?.name ?? <span className="text-neutral-400">-</span>}
                  {e.receiptNumber && <span dir="ltr" className="block text-xs text-neutral-500">{e.receiptNumber}</span>}
                </span>,
                <VehicleCell key="v" vehicle={e.vehicle} />,
                <DriverCell key="d" driver={e.driver} />,
                <span key="a" className="whitespace-nowrap">{fmtSAR(e.amount, language)}</span>,
                <span key="vat" className="whitespace-nowrap">
                  {fmtSAR(e.vatAmount, language)}
                  <span className="block text-xs text-neutral-500">{vatLabel(e.vatRate, tx)}</span>
                </span>,
                <span key="t" className="font-semibold whitespace-nowrap text-foreground">{fmtSAR(e.total, language)}</span>,
                <FileThumbs key="f" ids={e.attachments} onOpen={() => setLightbox({ ids: e.attachments, start: 0 })} />,
                ...(canManage ? [<EditButton key="e" onClick={() => setModal({ mode: "edit", expense: e })} label={tx({ en: `Edit ${e.ref}`, ar: `تعديل ${e.ref}` })} />] : []),
              ],
            }))}
          />
          <Pager page={page} pageSize={PAGE_SIZE} total={total} onPage={setPage} />
        </LiveState>
      </Block>

      <ExpenseForm
        key={editing?.id ?? modal?.mode ?? "none"}
        editing={editing}
        open={modal !== null}
        onClose={() => setModal(null)}
        onSaved={(saved, kind) => {
          setModal(null);
          reload();
          totals.reload();
          vendorList.reload();
          if (detail && saved && detail.id === saved.id) setDetail(saved);
          if (kind === "deleted") setDetail(null);
          setToast(kind === "created" ? tx({ en: "Expense saved", ar: "تم حفظ المصروف" }) : kind === "updated" ? tx({ en: "Expense updated", ar: "تم تحديث المصروف" }) : tx({ en: "Expense deleted", ar: "تم حذف المصروف" }));
        }}
      />
      <AnimatePresence>
        {detail && (
          <Detail
            key="detail"
            e={detail}
            canManage={canManage}
            onClose={closeDetail}
            onEdit={() => {
              setModal({ mode: "edit", expense: detail });
              setDetail(null);
            }}
            onZoom={(i) => setLightbox({ ids: detail.attachments, start: i })}
          />
        )}
        {lightbox && <FileLightbox key="lb" ids={lightbox.ids} start={lightbox.start} onClose={closeLightbox} />}
      </AnimatePresence>
      <Toast message={toast} onDone={clearToast} />
    </Page>
  );
}
