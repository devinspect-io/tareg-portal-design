"use client";

// PARKED (2026-12-22): replaced by live/OfficeExpensesLive.tsx. This screen was
// built ahead against a guessed contract (supplier name + invoice no.); the
// backend shipped a different one on 2026-12-20 (vendors, VAT per invoice,
// payment method). Kept compiling; swap it back in FleetModules' module switch
// to preview.

// Expense Invoices: supplier invoices the fleet manager enters by hand, with
// the supplier's own invoice PDF (on their letterhead) attached. Client
// decision: invoices are NOT created from maintenance any more (maintenance is
// paid on credit by purchase order), so this screen no longer reads
// GET /maintenance. The old maintenance-backed screen (live/ExpensesLive.tsx)
// is PARKED.
//
// BACKEND PENDING: there is no expenses module yet. The screen calls
// GET /expenses and POST /expenses (contract: NewExpense / ApiExpense in
// lib/api/types.ts). Until they ship, the list shows a "coming" panel and Save
// keeps the form filled with a clear message. Uploading the PDF already works
// (files service). Previous suppliers are remembered in this browser
// (lib/suppliers) until the API offers a suppliers list.

import { useCallback, useState } from "react";
import { AnimatePresence } from "framer-motion";
import DataTable from "@/components/dashboard/DataTable";
import CustomSelect from "@/components/dashboard/CustomSelect";
import DatePicker from "@/components/dashboard/DatePicker";
import { Block, Page } from "@/components/dashboard/ModulePage";
import { Field, FilterBar, NumberInput, RecordModal, TextArea, TextInput, Toast } from "@/components/dashboard/RecordTools";
import { FileLightbox, FileThumbs } from "@/components/dashboard/live/Evidence";
import { FileUploadField, type Attached } from "@/components/dashboard/live/FileUpload";
import { FormError, LiveState, Pager, Refreshing, VehicleCell, useDebounced, useFleetOptions } from "@/components/dashboard/live/LiveKit";
import { PendingNote, PendingPanel } from "@/components/dashboard/live/Pending";
import { SupplierField } from "@/components/dashboard/live/SupplierFields";
import { ApiError, api } from "@/lib/api/client";
import { pendingServer } from "@/lib/api/errors";
import { useApiPage } from "@/lib/api/hooks";
import { useCan } from "@/lib/api/session";
import type { NewParkedInvoice as NewExpense, ParkedInvoice as ApiExpense, ParkedInvoiceCategory as ExpenseCategory } from "@/lib/api/types";
import { downloadCsv, fetchAllPages, type ExportColumn } from "@/lib/export";
import { fmtDate, fmtSAR, todayISO } from "@/lib/fleet-data";
import { rememberSupplier } from "@/lib/suppliers";
import { useT, type Bi } from "@/lib/translations";

const PAGE_SIZE = 20;
const TEXT_MAX = 200;
const NOTE_MAX = 500;

export const EXPENSE_CATEGORY_LABEL: Record<ExpenseCategory, Bi> = {
  maintenance: { en: "Maintenance", ar: "صيانة" },
  spareParts: { en: "Spare parts", ar: "قطع غيار" },
  tyres: { en: "Tyres", ar: "إطارات" },
  battery: { en: "Battery", ar: "بطارية" },
  repair: { en: "Repair", ar: "إصلاح" },
  other: { en: "Other", ar: "أخرى" },
};

type Draft = { supplier: string; invoiceNo: string; date: string; amount: number; category: ExpenseCategory | ""; vehicleId: string; note: string; files: Attached[] };
const EMPTY: Draft = { supplier: "", invoiceNo: "", date: "", amount: NaN, category: "", vehicleId: "", note: "", files: [] };

const notFound = (e: unknown) => e instanceof ApiError && e.status === 404;

function CreateInvoice({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const { tx, language } = useT();
  const [draft, setDraft] = useState<Draft>({ ...EMPTY, date: todayISO() });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const { vehicleOptions } = useFleetOptions();
  const set = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }));

  const supplier = draft.supplier.trim();
  const invoiceNo = draft.invoiceNo.trim();
  const valid =
    supplier.length > 0 &&
    supplier.length <= TEXT_MAX &&
    invoiceNo.length > 0 &&
    invoiceNo.length <= TEXT_MAX &&
    !!draft.date &&
    draft.date <= todayISO() &&
    Number.isFinite(draft.amount) &&
    draft.amount > 0 &&
    !!draft.category &&
    draft.note.trim().length <= NOTE_MAX &&
    draft.files.length > 0;

  async function save() {
    if (!valid || saving) return;
    const body: NewExpense = {
      date: draft.date,
      supplierName: supplier,
      invoiceNo,
      amount: draft.amount,
      category: draft.category as ExpenseCategory,
      vehicleId: draft.vehicleId || null,
      note: draft.note.trim() || null,
      files: draft.files.map((f) => f.id),
    };
    setSaving(true);
    setError(null);
    try {
      await api.post<ApiExpense>("/expenses", body);
      rememberSupplier({ name: supplier });
      setDraft({ ...EMPTY, date: todayISO() });
      onSaved();
    } catch (e) {
      setError(pendingServer(e));
    } finally {
      setSaving(false);
    }
  }

  const categoryOptions = (Object.keys(EXPENSE_CATEGORY_LABEL) as ExpenseCategory[]).map((c) => ({ value: c, label: tx(EXPENSE_CATEGORY_LABEL[c]) }));

  return (
    <RecordModal open={open} title={tx({ en: "Create invoice", ar: "إنشاء فاتورة" })} onClose={saving ? () => {} : onClose} onSave={save} canSave={valid && !saving}>
      <SupplierField wide value={draft.supplier} onChange={(v) => set({ supplier: v })} />
      <Field label={tx({ en: "Supplier invoice no.", ar: "رقم فاتورة المورد" })}>
        <TextInput dir="ltr" value={draft.invoiceNo} onChange={(v) => set({ invoiceNo: v })} placeholder="INV-2026-0142" />
      </Field>
      <Field label={tx({ en: "Invoice date", ar: "تاريخ الفاتورة" })}>
        <DatePicker value={draft.date} onChange={(v) => set({ date: v })} />
        {draft.date > todayISO() && <p className="mt-1 text-xs text-red-600">{tx({ en: "The date cannot be in the future.", ar: "لا يمكن أن يكون التاريخ في المستقبل." })}</p>}
      </Field>
      <Field label={tx({ en: "Amount incl. VAT", ar: "المبلغ شامل الضريبة" })}>
        <NumberInput value={draft.amount} onChange={(v) => set({ amount: v })} suffix={language === "ar" ? "ر.س" : "SAR"} />
      </Field>
      <Field label={tx({ en: "Category", ar: "الفئة" })}>
        <CustomSelect value={draft.category} onChange={(v) => set({ category: v as ExpenseCategory })} options={categoryOptions} placeholder={tx({ en: "Choose a category", ar: "اختر الفئة" })} />
      </Field>
      <Field label={tx({ en: "Vehicle (optional)", ar: "المركبة (اختياري)" })} wide>
        <CustomSelect value={draft.vehicleId} onChange={(v) => set({ vehicleId: v })} options={[{ value: "", label: tx({ en: "Not for one vehicle", ar: "ليست لمركبة محددة" }) }, ...vehicleOptions]} placeholder={tx({ en: "Choose a vehicle", ar: "اختر المركبة" })} />
      </Field>
      <FileUploadField
        label={tx({ en: "Supplier's invoice (PDF)", ar: "فاتورة المورد (PDF)" })}
        hint={tx({ en: "The invoice on the supplier's letterhead. PDF or a photo, up to 10 MB.", ar: "الفاتورة على ترويسة المورد. ملف PDF أو صورة، حتى 10 ميجابايت." })}
        accept="application/pdf,image/*"
        files={draft.files}
        onChange={(files) => set({ files })}
        max={3}
      />
      <Field label={tx({ en: "Note (optional)", ar: "ملاحظة (اختياري)" })} wide>
        <TextArea value={draft.note} onChange={(v) => set({ note: v })} />
      </Field>
      <PendingNote
        text={{
          en: "Saving invoices needs the backend expenses update. Until it is live, Save keeps your entry and says so.",
          ar: "يتطلب حفظ الفواتير تحديث المصروفات في الخادم. حتى تفعيله، يحتفظ الحفظ بما أدخلته ويوضح ذلك.",
        }}
      />
      <FormError error={error} />
    </RecordModal>
  );
}

export default function InvoicesLive() {
  const { tx, language } = useT();
  const can = useCan();
  const canManage = can("expenses:manage");

  const [category, setCategory] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [lightbox, setLightbox] = useState<{ ids: string[]; start: number } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const q = useDebounced(search.trim());
  const { vehicleOptions } = useFleetOptions();

  const query = { category, vehicleId, from, to, search: q };
  const { items, total, loading, fetching, error, reload } = useApiPage(() => api.page<ApiExpense>("/expenses", { ...query, page, pageSize: PAGE_SIZE }), JSON.stringify([query, page]));
  const pending = notFound(error);

  const filter = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(1);
  };
  const clearToast = useCallback(() => setToast(null), []);

  const exportColumns: ExportColumn<ApiExpense>[] = [
    { header: { en: "Ref.", ar: "المرجع" }, value: (e) => e.ref },
    { header: { en: "Invoice date", ar: "تاريخ الفاتورة" }, value: (e) => e.date },
    { header: { en: "Supplier", ar: "المورد" }, value: (e) => e.supplierName },
    { header: { en: "Supplier invoice no.", ar: "رقم فاتورة المورد" }, value: (e) => e.invoiceNo },
    { header: { en: "Category", ar: "الفئة" }, value: (e) => tx(EXPENSE_CATEGORY_LABEL[e.category] ?? EXPENSE_CATEGORY_LABEL.other) },
    { header: { en: "Vehicle", ar: "المركبة" }, value: (e) => e.vehicle?.plateNumber },
    { header: { en: "Amount (SAR)", ar: "المبلغ (ر.س)" }, value: (e) => e.amount },
    { header: { en: "Files", ar: "الملفات" }, value: (e) => e.files.length },
    { header: { en: "Note", ar: "ملاحظة" }, value: (e) => e.note },
  ];
  const onExport = pending ? undefined : async () => downloadCsv("expense-invoices", tx, await fetchAllPages<ApiExpense>("/expenses", query), exportColumns);
  const pageTotal = items.reduce((s, e) => s + e.amount, 0);
  const categoryOptions = (Object.keys(EXPENSE_CATEGORY_LABEL) as ExpenseCategory[]).map((c) => ({ value: c, label: tx(EXPENSE_CATEGORY_LABEL[c]) }));
  const filtered = Boolean(category || vehicleId || from || to || q);

  return (
    <Page
      moduleKey="expenses"
      onExport={onExport}
      primaryAction={canManage ? { en: "Create invoice", ar: "إنشاء فاتورة" } : undefined}
      onPrimaryAction={() => setCreating(true)}
      subtitle={{
        en: "Supplier invoices entered by the fleet manager, with the supplier's invoice PDF attached. Not linked to maintenance: maintenance is paid on credit by purchase order.",
        ar: "فواتير الموردين التي يدخلها مدير الأسطول مع إرفاق فاتورة المورد بصيغة PDF. غير مرتبطة بالصيانة: تُدفع الصيانة بالآجل عبر أمر شراء.",
      }}
      stats={
        pending
          ? undefined
          : [
              { label: { en: "Invoices", ar: "الفواتير" }, value: loading ? "-" : total.toLocaleString("en-US"), tone: "info" },
              { label: { en: "Total on this page", ar: "إجمالي هذه الصفحة" }, value: loading ? "-" : fmtSAR(pageTotal, language) },
            ]
      }
    >
      {pending ? (
        <Block>
          <PendingPanel
            title={{ en: "Invoice list is coming with the backend update", ar: "قائمة الفواتير قادمة مع تحديث الخادم" }}
            text={{
              en: "The server has no expenses module yet, so manually entered invoices cannot be listed or saved. The Create invoice form is ready and will save as soon as the update is live.",
              ar: "لا يحتوي الخادم على وحدة مصروفات بعد، لذا لا يمكن عرض الفواتير المدخلة يدويًا أو حفظها. نموذج إنشاء الفاتورة جاهز وسيحفظ فور تفعيل التحديث.",
            }}
            action={
              canManage ? (
                <button onClick={() => setCreating(true)} className="rounded-lg bg-prime-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-prime-500">
                  + {tx({ en: "Create invoice", ar: "إنشاء فاتورة" })}
                </button>
              ) : undefined
            }
          />
        </Block>
      ) : (
        <>
          <Block>
            <FilterBar
              search={search}
              onSearch={filter(setSearch)}
              searchPlaceholder={tx({ en: "Search supplier or invoice no.…", ar: "ابحث بالمورد أو رقم الفاتورة…" })}
              filters={[
                { label: tx({ en: "All categories", ar: "كل الفئات" }), value: category, onChange: filter(setCategory), options: categoryOptions },
                { label: tx({ en: "All vehicles", ar: "كل المركبات" }), value: vehicleId, onChange: filter(setVehicleId), options: vehicleOptions },
              ]}
              from={from}
              to={to}
              onFrom={filter(setFrom)}
              onTo={filter(setTo)}
              shown={items.length}
              total={total}
              onClear={() => {
                setCategory("");
                setVehicleId("");
                setFrom("");
                setTo("");
                setSearch("");
                setPage(1);
              }}
            />
          </Block>
          <Block>
            <LiveState loading={loading} error={error} onRetry={reload}>
              <Refreshing on={fetching} />
              <DataTable
                title={tx({ en: "Invoices", ar: "الفواتير" })}
                searchable={false}
                empty={filtered ? tx({ en: "No invoices match these filters.", ar: "لا توجد فواتير مطابقة." }) : tx({ en: "No invoices yet. Use Create invoice to add one.", ar: "لا توجد فواتير بعد. استخدم إنشاء فاتورة لإضافة واحدة." })}
                headers={[
                  tx({ en: "Ref.", ar: "المرجع" }),
                  tx({ en: "Date", ar: "التاريخ" }),
                  tx({ en: "Supplier", ar: "المورد" }),
                  tx({ en: "Category", ar: "الفئة" }),
                  tx({ en: "Vehicle", ar: "المركبة" }),
                  tx({ en: "Amount", ar: "المبلغ" }),
                  tx({ en: "Invoice", ar: "الفاتورة" }),
                ]}
                rows={items.map((e) => ({
                  key: e.id,
                  cells: [
                    <span key="ref" dir="ltr" className="font-semibold text-foreground">{e.ref}</span>,
                    fmtDate(e.date, language),
                    <span key="s" className="block min-w-36 whitespace-normal">
                      {e.supplierName}
                      <span dir="ltr" className="block text-xs text-neutral-500">{e.invoiceNo}</span>
                    </span>,
                    tx(EXPENSE_CATEGORY_LABEL[e.category] ?? EXPENSE_CATEGORY_LABEL.other),
                    <VehicleCell key="v" vehicle={e.vehicle} />,
                    <span key="a" className="font-semibold text-foreground">{fmtSAR(e.amount, language)}</span>,
                    <FileThumbs key="f" ids={e.files} onOpen={() => setLightbox({ ids: e.files, start: 0 })} />,
                  ],
                }))}
              />
              <Pager page={page} pageSize={PAGE_SIZE} total={total} onPage={setPage} />
            </LiveState>
          </Block>
        </>
      )}

      <CreateInvoice
        open={creating}
        onClose={() => setCreating(false)}
        onSaved={() => {
          setCreating(false);
          reload();
          setToast(tx({ en: "Invoice saved", ar: "تم حفظ الفاتورة" }));
        }}
      />
      <AnimatePresence>{lightbox && <FileLightbox key="lb" ids={lightbox.ids} start={lightbox.start} onClose={() => setLightbox(null)} />}</AnimatePresence>
      <Toast message={toast} onDone={clearToast} />
    </Page>
  );
}
