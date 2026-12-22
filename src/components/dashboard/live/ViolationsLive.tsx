"use client";

// Traffic violations: fines drivers report from the mobile app with a photo
// of the ticket, and (client decision) fines the fleet manager logs from the
// Muroor SMS he receives. Driver-pays model: the driver pays his own fine and
// the fleet manager marks it paid once the driver confirms
// (POST /violations/:id/mark-paid, "violations:manage").
//
// Driver record: GET /violations?driverId= gives one driver's history; the
// "Driver records" table groups every violation by driver (good / watch /
// poor) from the same list endpoint.
//
// Recording from the portal (2026-12-15): users with "violations:manage" send
// POST /violations with the driver named (NewViolation in lib/api/types.ts).
// The vehicle defaults to the driver's current one, the date to today (never
// in the future), photos are optional. Errors: DRIVER_NOT_FOUND,
// VEHICLE_NOT_FOUND, NO_ASSIGNED_VEHICLE.
//
// Categories (2026-12-20): the form picks one from GET /violation-categories
// (sent as `category`, the server defaults to `other`); `type` stays the
// free-text description. Lists show the category tinted by severity; older
// violations have none (null) and show only their text.

import { useCallback, useMemo, useState } from "react";
import { AnimatePresence } from "framer-motion";
import DataTable, { Badge } from "@/components/dashboard/DataTable";
import CustomSelect from "@/components/dashboard/CustomSelect";
import DatePicker from "@/components/dashboard/DatePicker";
import { Block, Page, toggleCard } from "@/components/dashboard/ModulePage";
import { Field, FilterBar, NumberInput, RecordModal, TextInput, Toast } from "@/components/dashboard/RecordTools";
import { FileGallery, FileLightbox, FileThumbs } from "@/components/dashboard/live/Evidence";
import { FileUploadField, type Attached } from "@/components/dashboard/live/FileUpload";
import { ActionButton, ActionDialog, Dialog, DriverCell, Fact, FormError, LiveState, Pager, Refreshing, VehicleCell, countText, useDebounced, useFleetOptions } from "@/components/dashboard/live/LiveKit";
import { api } from "@/lib/api/client";
import { useApi, useApiPage } from "@/lib/api/hooks";
import { useCan } from "@/lib/api/session";
import type { ApiDriver, ApiViolation, NewViolation, RecordSummary, ViolationCategory, ViolationStatus } from "@/lib/api/types";
import { CategoryBadge, SEVERITY, useViolationCategories } from "@/components/dashboard/live/ViolationCategory";
import { downloadCsv, fetchAllPages, type ExportColumn } from "@/lib/export";
import { fmtDate, fmtSAR, todayISO } from "@/lib/fleet-data";
import { useT, type Bi } from "@/lib/translations";

const PAGE_SIZE = 20;
const TEXT_MAX = 200;

/** Driver-pays wording for the API's two statuses. */
const PAY_LABEL: Record<ViolationStatus, { label: Bi; tone: "bad" | "good" }> = {
  unpaid: { label: { en: "Driver to pay", ar: "على السائق دفعها" }, tone: "bad" },
  paid: { label: { en: "Paid by driver", ar: "دفعها السائق" }, tone: "good" },
};

function PayStatus({ status }: { status: ViolationStatus }) {
  const { tx } = useT();
  return <Badge label={tx(PAY_LABEL[status].label)} tone={PAY_LABEL[status].tone} />;
}

// ---------- Driver record (good / bad driver) ----------

type Standing = "good" | "watch" | "poor";
const STANDING: Record<Standing, { label: Bi; tone: "good" | "warn" | "bad" }> = {
  good: { label: { en: "Good", ar: "جيد" }, tone: "good" },
  watch: { label: { en: "Watch", ar: "تحت المتابعة" }, tone: "warn" },
  poor: { label: { en: "Poor", ar: "ضعيف" }, tone: "bad" },
};
/** Violations in the last 12 months: none or one is good, two or three is watch, more is poor. */
const standingOf = (lastYear: number): Standing => (lastYear <= 1 ? "good" : lastYear <= 3 ? "watch" : "poor");

type DriverRecord = { driver: RecordSummary | null; driverId: string; count: number; lastYear: number; fines: number; unpaid: number; unpaidFines: number; last: string };

function yearAgoISO() {
  const d = new Date();
  d.setFullYear(d.getFullYear() - 1);
  return d.toISOString().slice(0, 10);
}

function recordsByDriver(list: ApiViolation[]): DriverRecord[] {
  const since = yearAgoISO();
  const map = new Map<string, DriverRecord>();
  for (const v of list) {
    const r = map.get(v.driverId) ?? { driver: v.driver, driverId: v.driverId, count: 0, lastYear: 0, fines: 0, unpaid: 0, unpaidFines: 0, last: v.date };
    r.count += 1;
    r.fines += v.fine;
    if (v.date >= since) r.lastYear += 1;
    if (v.status === "unpaid") {
      r.unpaid += 1;
      r.unpaidFines += v.fine;
    }
    if (v.date > r.last) r.last = v.date;
    map.set(v.driverId, r);
  }
  return [...map.values()].sort((a, b) => b.lastYear - a.lastYear || b.count - a.count);
}

/** Summary strip shown when the list is narrowed to one driver. */
function DriverSummary({ r, onClear }: { r: DriverRecord | undefined; onClear: () => void }) {
  const { tx, language } = useT();
  if (!r) return null;
  const s = STANDING[standingOf(r.lastYear)];
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border border-neutral-100 bg-white px-5 py-4 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
      <div className="min-w-40">
        <p className="text-xs text-neutral-500">{tx({ en: "Driver record", ar: "سجل السائق" })}</p>
        <DriverCell driver={r.driver} />
      </div>
      <Badge label={tx(s.label)} tone={s.tone} />
      <Fact label={tx({ en: "Last 12 months", ar: "آخر 12 شهرًا" })}>{r.lastYear}</Fact>
      <Fact label={tx({ en: "All violations", ar: "كل المخالفات" })}>{r.count}</Fact>
      <Fact label={tx({ en: "Total fines", ar: "إجمالي الغرامات" })}>{fmtSAR(r.fines, language)}</Fact>
      <Fact label={tx({ en: "Still to pay", ar: "متبقٍ للدفع" })}>{fmtSAR(r.unpaidFines, language)}</Fact>
      <button onClick={onClear} className="ms-auto text-xs font-semibold text-prime-600 hover:underline dark:text-prime-400">
        {tx({ en: "Show all drivers", ar: "عرض كل السائقين" })}
      </button>
    </div>
  );
}

// ---------- Record a violation (e.g. from the Muroor SMS) ----------

/** Vehicle choice meaning "the driver's current vehicle" (the API's default). */
const CURRENT_VEHICLE = "__current";

type Draft = { driverId: string; vehicleId: string; date: string; category: ViolationCategory | ""; type: string; location: string; fine: number; photos: Attached[] };

function LogViolation({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const { tx, language } = useT();
  const [draft, setDraft] = useState<Draft>({ driverId: "", vehicleId: CURRENT_VEHICLE, date: todayISO(), category: "", type: "", location: "", fine: NaN, photos: [] });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const drivers = useApi(() => api.page<ApiDriver>("/drivers", { pageSize: 100 }), "drivers");
  const { vehicleOptions } = useFleetOptions();
  const categories = useViolationCategories();
  const set = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }));
  const categoryOptions = categories.list.map((c) => ({ value: c.key, label: `${tx(c.label)} (${tx(SEVERITY[c.severity].label)})` }));
  // Picking a category fills an empty description with its name (still editable).
  const pickCategory = (key: string) => {
    const c = categories.byKey[key as ViolationCategory];
    setDraft((d) => ({ ...d, category: key as ViolationCategory, type: d.type.trim() || !c ? d.type : tx(c.label) }));
  };

  const driverOptions = (drivers.data?.items ?? []).map((d) => ({ value: d.id, label: `${tx(d.name)} (${d.employeeNo})` }));
  const driver = drivers.data?.items.find((d) => d.id === draft.driverId);
  const current = driver?.currentVehicle ?? null;
  const vehicleChoices = [
    {
      value: CURRENT_VEHICLE,
      label: current
        ? `${tx({ en: "Driver's current vehicle", ar: "مركبة السائق الحالية" })} (${current.plateNumber})`
        : tx({ en: "Driver's current vehicle", ar: "مركبة السائق الحالية" }),
    },
    ...vehicleOptions,
  ];
  // The API refuses "current vehicle" for a driver who holds none.
  const noVehicle = !!driver && draft.vehicleId === CURRENT_VEHICLE && !current;
  const type = draft.type.trim();
  const location = draft.location.trim();
  const valid =
    !!draft.driverId &&
    !noVehicle &&
    !!draft.date &&
    draft.date <= todayISO() &&
    type.length > 0 &&
    type.length <= TEXT_MAX &&
    location.length > 0 &&
    location.length <= TEXT_MAX &&
    Number.isFinite(draft.fine) &&
    draft.fine >= 0;

  async function save() {
    if (!valid || saving) return;
    const body: NewViolation = {
      driverId: draft.driverId,
      ...(draft.vehicleId !== CURRENT_VEHICLE ? { vehicleId: draft.vehicleId } : {}),
      date: draft.date,
      ...(draft.category ? { category: draft.category } : {}),
      type,
      location,
      fine: draft.fine,
      ...(draft.photos.length > 0 ? { photos: draft.photos.map((p) => p.id) } : {}),
    };
    setSaving(true);
    setError(null);
    try {
      await api.post<ApiViolation>("/violations", body);
      setDraft({ driverId: "", vehicleId: CURRENT_VEHICLE, date: todayISO(), category: "", type: "", location: "", fine: NaN, photos: [] });
      onSaved();
    } catch (e) {
      setError(e);
    } finally {
      setSaving(false);
    }
  }

  return (
    <RecordModal open={open} title={tx({ en: "Record violation", ar: "تسجيل مخالفة" })} onClose={saving ? () => {} : onClose} onSave={save} canSave={valid && !saving}>
      <p className="text-xs text-neutral-500 sm:col-span-2 dark:text-neutral-400">
        {tx({ en: "Copy the details from the Muroor SMS. The driver pays the fine himself.", ar: "انسخ التفاصيل من رسالة المرور. يدفع السائق الغرامة بنفسه." })}
      </p>
      <Field label={tx({ en: "Driver", ar: "السائق" })}>
        <CustomSelect
          value={draft.driverId}
          onChange={(id) => set({ driverId: id })}
          options={driverOptions}
          placeholder={tx({ en: "Choose the driver", ar: "اختر السائق" })}
        />
      </Field>
      <Field label={tx({ en: "Vehicle", ar: "المركبة" })}>
        <CustomSelect value={draft.vehicleId} onChange={(v) => set({ vehicleId: v })} options={vehicleChoices} error={noVehicle} />
        {noVehicle && <p className="mt-1 text-xs text-red-600">{tx({ en: "This driver holds no vehicle. Choose the vehicle.", ar: "لا توجد مركبة لدى هذا السائق. اختر المركبة." })}</p>}
      </Field>
      <Field label={tx({ en: "Violation date", ar: "تاريخ المخالفة" })}>
        <DatePicker value={draft.date} onChange={(v) => set({ date: v })} />
        {draft.date > todayISO() && <p className="mt-1 text-xs text-red-600">{tx({ en: "The date cannot be in the future.", ar: "لا يمكن أن يكون التاريخ في المستقبل." })}</p>}
      </Field>
      <Field label={tx({ en: "Fine", ar: "الغرامة" })}>
        <NumberInput value={draft.fine} onChange={(v) => set({ fine: v })} suffix={language === "ar" ? "ر.س" : "SAR"} />
      </Field>
      <Field label={tx({ en: "Category", ar: "الفئة" })}>
        <CustomSelect value={draft.category} onChange={pickCategory} options={categoryOptions} placeholder={tx({ en: "Choose a category (Other if left empty)", ar: "اختر الفئة (أخرى إذا تُركت فارغة)" })} />
        <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">{tx({ en: "The severity counts in the driver's rating.", ar: "تُحتسب درجة الخطورة في تقييم السائق." })}</p>
      </Field>
      <Field label={tx({ en: "Description", ar: "الوصف" })}>
        <TextInput value={draft.type} onChange={(v) => set({ type: v })} placeholder={tx({ en: "e.g. Speeding 140 in a 120 zone", ar: "مثال: سرعة 140 في منطقة 120" })} />
      </Field>
      <Field label={tx({ en: "Location", ar: "الموقع" })}>
        <TextInput value={draft.location} onChange={(v) => set({ location: v })} placeholder={tx({ en: "e.g. King Fahd Rd, Riyadh", ar: "مثال: طريق الملك فهد، الرياض" })} />
      </Field>
      <FileUploadField
        label={tx({ en: "Screenshot of the SMS (optional)", ar: "لقطة من الرسالة (اختياري)" })}
        accept="image/*,application/pdf"
        files={draft.photos}
        onChange={(photos) => set({ photos })}
        max={3}
      />
      <FormError error={error} />
    </RecordModal>
  );
}

function Detail({ v, canManage, onClose, onPay, onZoom }: { v: ApiViolation; canManage: boolean; onClose: () => void; onPay: () => void; onZoom: (i: number) => void }) {
  const { tx, language } = useT();
  const { byKey } = useViolationCategories();
  return (
    <Dialog wide title={`${tx({ en: "Violation", ar: "مخالفة" })} ${v.ref}`} onClose={onClose}>
      <div className="space-y-5 overflow-y-auto px-5 py-5">
        <FileGallery ids={v.photos} empty={tx({ en: "No ticket photo attached", ar: "لا توجد صورة للمخالفة" })} onZoom={onZoom} />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Fact label={tx({ en: "Payment", ar: "الدفع" })}>
            <PayStatus status={v.status} />
          </Fact>
          <Fact label={tx({ en: "Fine", ar: "الغرامة" })}>
            <span className="text-base">{fmtSAR(v.fine, language)}</span>
          </Fact>
          <Fact label={tx({ en: "Violation date", ar: "تاريخ المخالفة" })}>{fmtDate(v.date, language)}</Fact>
          {v.paidAt && <Fact label={tx({ en: "Paid on", ar: "تاريخ الدفع" })}>{fmtDate(v.paidAt, language)}</Fact>}
          <Fact label={tx({ en: "Driver", ar: "السائق" })}>
            <DriverCell driver={v.driver} />
          </Fact>
          <Fact label={tx({ en: "Vehicle", ar: "المركبة" })}>
            <VehicleCell vehicle={v.vehicle} />
          </Fact>
          <Fact label={tx({ en: "Category", ar: "الفئة" })}>
            {v.category ? (
              <span className="flex flex-wrap items-center gap-1.5">
                <CategoryBadge category={v.category} byKey={byKey} />
                {byKey[v.category] && <span className="text-xs font-normal text-neutral-500">{tx(SEVERITY[byKey[v.category]!.severity].label)}</span>}
              </span>
            ) : (
              <span className="font-normal text-neutral-400">{tx({ en: "Uncategorised (recorded earlier)", ar: "بدون فئة (مسجلة سابقًا)" })}</span>
            )}
          </Fact>
          <Fact label={tx({ en: "Violation", ar: "المخالفة" })} wide>
            {v.type}
          </Fact>
          <Fact label={tx({ en: "Location", ar: "الموقع" })} wide>
            {v.location}
          </Fact>
        </div>
      </div>
      {canManage && v.status === "unpaid" && (
        <div className="flex justify-end border-t border-neutral-100 px-5 py-4 dark:border-neutral-800">
          <ActionButton size="md" tone="good" label={tx({ en: "Driver confirmed payment", ar: "أكد السائق الدفع" })} onClick={onPay} />
        </div>
      )}
    </Dialog>
  );
}

export default function ViolationsLive() {
  const { tx, language } = useT();
  const can = useCan();
  const canManage = can("violations:manage");

  const [status, setStatus] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [driverId, setDriverId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const q = useDebounced(search.trim());

  const [detail, setDetail] = useState<ApiViolation | null>(null);
  const [paying, setPaying] = useState<ApiViolation | null>(null);
  const [lightbox, setLightbox] = useState<{ ids: string[]; start: number } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [logging, setLogging] = useState(false);

  const query = { status, vehicleId, driverId, from, to, search: q };
  const { items, total, loading, fetching, error, reload } = useApiPage(
    () => api.page<ApiViolation>("/violations", { ...query, page, pageSize: PAGE_SIZE }),
    JSON.stringify([status, vehicleId, driverId, from, to, q, page]),
  );
  const { vehicleOptions, driverOptions } = useFleetOptions();
  const categories = useViolationCategories();

  // Export: every violation for the current filters, dates as yyyy-mm-dd and fines as plain numbers.
  const exportColumns: ExportColumn<ApiViolation>[] = [
    { header: { en: "Ref.", ar: "المرجع" }, value: (v) => v.ref },
    { header: { en: "Date", ar: "التاريخ" }, value: (v) => v.date },
    { header: { en: "Category", ar: "الفئة" }, value: (v) => (v.category ? tx(categories.byKey[v.category]?.label ?? { en: v.category, ar: v.category }) : "") },
    { header: { en: "Severity", ar: "الخطورة" }, value: (v) => (v.category && categories.byKey[v.category] ? tx(SEVERITY[categories.byKey[v.category]!.severity].label) : "") },
    { header: { en: "Violation", ar: "المخالفة" }, value: (v) => v.type },
    { header: { en: "Driver", ar: "السائق" }, value: (v) => (v.driver ? tx(v.driver.name) : "") },
    { header: { en: "Vehicle", ar: "المركبة" }, value: (v) => v.vehicle?.plateNumber },
    { header: { en: "Location", ar: "الموقع" }, value: (v) => v.location },
    { header: { en: "Fine (SAR)", ar: "الغرامة (ر.س)" }, value: (v) => v.fine },
    { header: { en: "Ticket files", ar: "ملفات المخالفة" }, value: (v) => v.photos.length },
    { header: { en: "Payment", ar: "الدفع" }, value: (v) => tx(PAY_LABEL[v.status].label) },
    { header: { en: "Paid on", ar: "تاريخ الدفع" }, value: (v) => v.paidAt?.slice(0, 10) },
  ];
  const onExport = async () => downloadCsv("violations", tx, await fetchAllPages<ApiViolation>("/violations", query), exportColumns);
  const counts = useApi(async () => {
    const one = (s: string) => api.page<ApiViolation>("/violations", { status: s, pageSize: 1 }).then((p) => p.total);
    const [unpaid, paid, all] = await Promise.all([one("unpaid"), one("paid"), one("")]);
    return { unpaid, paid, all };
  }, "counts");
  const reloadCounts = counts.reload;
  // Every violation, grouped by driver, for the driver records table and the one-driver summary.
  const everything = useApi(() => fetchAllPages<ApiViolation>("/violations"), "all");
  const records = useMemo(() => recordsByDriver(everything.data ?? []), [everything.data]);
  const [showRecords, setShowRecords] = useState(false);

  const closeDetail = useCallback(() => setDetail(null), []);
  const closeLightbox = useCallback(() => setLightbox(null), []);
  const clearToast = useCallback(() => setToast(null), []);

  const filter = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(1);
  };

  const statusOptions = (["unpaid", "paid"] as const).map((s) => ({ value: s, label: tx(PAY_LABEL[s].label) }));
  const reloadAll = () => {
    reload();
    reloadCounts();
    everything.reload();
  };
  const c = counts.data;
  const filtered = Boolean(status || vehicleId || driverId || from || to || q);

  return (
    <Page
      moduleKey="violations"
      onExport={onExport}
      primaryAction={canManage ? { en: "Record violation", ar: "تسجيل مخالفة" } : undefined}
      onPrimaryAction={() => setLogging(true)}
      subtitle={{
        en: "Traffic fines from drivers and from the Muroor SMS, recorded against the driver and vehicle. Drivers pay their own fines; mark a fine paid once the driver confirms.",
        ar: "المخالفات المرورية من السائقين ومن رسائل المرور، مسجلة على السائق والمركبة. يدفع السائقون غراماتهم بأنفسهم، سجّل الدفع بعد تأكيد السائق.",
      }}
      stats={[
        { label: { en: "Driver to pay", ar: "على السائق دفعها" }, value: countText(c?.unpaid), tone: "bad", ...toggleCard(status, "unpaid", filter(setStatus)) },
        { label: { en: "Paid by driver", ar: "دفعها السائق" }, value: countText(c?.paid), tone: "good", ...toggleCard(status, "paid", filter(setStatus)) },
        { label: { en: "All violations", ar: "كل المخالفات" }, value: countText(c?.all), onClick: () => filter(setStatus)(""), active: false },
      ]}
    >
      <Block>
        <FilterBar
          search={search}
          onSearch={filter(setSearch)}
          searchPlaceholder={tx({ en: "Search ref, violation or location…", ar: "ابحث بالمرجع أو المخالفة أو الموقع…" })}
          filters={[
            { label: tx({ en: "All statuses", ar: "كل الحالات" }), value: status, onChange: filter(setStatus), options: statusOptions },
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
            setStatus("");
            setVehicleId("");
            setDriverId("");
            setFrom("");
            setTo("");
            setSearch("");
            setPage(1);
          }}
        />
      </Block>

      {driverId && (
        <Block>
          <DriverSummary r={records.find((r) => r.driverId === driverId)} onClear={() => filter(setDriverId)("")} />
        </Block>
      )}

      <Block>
        <div className="rounded-xl border border-neutral-100 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
          <button
            onClick={() => setShowRecords((x) => !x)}
            aria-expanded={showRecords}
            className="flex w-full items-center justify-between gap-3 px-5 py-4 text-start"
          >
            <span>
              <span className="block font-semibold text-foreground">{tx({ en: "Driver records", ar: "سجلات السائقين" })}</span>
              <span className="block text-xs text-neutral-500 dark:text-neutral-400">
                {tx({
                  en: "Violations per driver. Good: up to 1 in the last 12 months, Watch: 2 to 3, Poor: more.",
                  ar: "المخالفات لكل سائق. جيد: مخالفة واحدة أو أقل خلال 12 شهرًا، تحت المتابعة: من 2 إلى 3، ضعيف: أكثر.",
                })}
              </span>
            </span>
            <span className="flex items-center gap-2 text-xs text-neutral-500">
              {everything.data && (
                <>
                  <Badge label={`${records.filter((r) => standingOf(r.lastYear) === "poor").length} ${tx(STANDING.poor.label)}`} tone="bad" />
                  <Badge label={`${records.filter((r) => standingOf(r.lastYear) === "watch").length} ${tx(STANDING.watch.label)}`} tone="warn" />
                </>
              )}
              <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className={`transition-transform ${showRecords ? "rotate-180" : ""}`} aria-hidden="true">
                <path d="M6 9l6 6 6-6" />
              </svg>
            </span>
          </button>
          {showRecords && (
            <div className="border-t border-neutral-100 dark:border-neutral-800">
              <LiveState loading={everything.loading} error={everything.error} onRetry={everything.reload}>
                <DataTable
                  title=""
                  searchable={false}
                  empty={tx({ en: "No violations recorded for any driver.", ar: "لا توجد مخالفات مسجلة لأي سائق." })}
                  headers={[
                    tx({ en: "Driver", ar: "السائق" }),
                    tx({ en: "Standing", ar: "التقييم" }),
                    tx({ en: "Last 12 months", ar: "آخر 12 شهرًا" }),
                    tx({ en: "All violations", ar: "كل المخالفات" }),
                    tx({ en: "Total fines", ar: "إجمالي الغرامات" }),
                    tx({ en: "Still to pay", ar: "متبقٍ للدفع" }),
                    tx({ en: "Last violation", ar: "آخر مخالفة" }),
                    "",
                  ]}
                  rows={records.map((r) => {
                    const st = STANDING[standingOf(r.lastYear)];
                    return {
                      key: `rec-${r.driverId}`,
                      cells: [
                        <DriverCell key="d" driver={r.driver} />,
                        <Badge key="s" label={tx(st.label)} tone={st.tone} />,
                        <span key="y" className="font-semibold text-foreground">{r.lastYear}</span>,
                        r.count,
                        fmtSAR(r.fines, language),
                        <span key="u" className={r.unpaid ? "font-semibold text-red-600 dark:text-red-400" : ""}>{fmtSAR(r.unpaidFines, language)}</span>,
                        fmtDate(r.last, language),
                        <button key="o" onClick={() => filter(setDriverId)(r.driverId)} className="text-xs font-semibold whitespace-nowrap text-prime-600 hover:underline dark:text-prime-400">
                          {tx({ en: "View history", ar: "عرض السجل" })}
                        </button>,
                      ],
                    };
                  })}
                />
              </LiveState>
            </div>
          )}
        </div>
      </Block>

      <Block>
        <LiveState loading={loading} error={error} onRetry={reload}>
          <Refreshing on={fetching} />
          <DataTable
            title={tx({ en: "Violation log", ar: "سجل المخالفات" })}
            searchable={false}
            empty={filtered ? tx({ en: "No violations match these filters.", ar: "لا توجد مخالفات مطابقة." }) : tx({ en: "No violations reported.", ar: "لا توجد مخالفات مبلغ عنها." })}
            headers={[
              tx({ en: "Ref.", ar: "المرجع" }),
              tx({ en: "Date", ar: "التاريخ" }),
              tx({ en: "Violation", ar: "المخالفة" }),
              tx({ en: "Driver", ar: "السائق" }),
              tx({ en: "Vehicle", ar: "المركبة" }),
              tx({ en: "Location", ar: "الموقع" }),
              tx({ en: "Fine", ar: "الغرامة" }),
              tx({ en: "Ticket", ar: "صورة المخالفة" }),
              tx({ en: "Payment", ar: "الدفع" }),
              "",
            ]}
            rows={items.map((v) => ({
              key: v.id,
              cells: [
                <button key="ref" dir="ltr" onClick={() => setDetail(v)} className="font-semibold text-prime-600 hover:underline dark:text-prime-400">
                  {v.ref}
                </button>,
                fmtDate(v.date, language),
                <span key="t" className="block min-w-40 whitespace-normal">
                  {v.category && (
                    <span className="mb-1 block">
                      <CategoryBadge category={v.category} byKey={categories.byKey} />
                    </span>
                  )}
                  {v.type}
                </span>,
                <DriverCell key="d" driver={v.driver} />,
                <VehicleCell key="veh" vehicle={v.vehicle} />,
                v.location,
                <span key="f" className="font-semibold text-foreground">{fmtSAR(v.fine, language)}</span>,
                <FileThumbs key="ph" ids={v.photos} onOpen={() => setLightbox({ ids: v.photos, start: 0 })} />,
                <PayStatus key="s" status={v.status} />,
                canManage && v.status === "unpaid" ? (
                  <ActionButton key="a" tone="good" label={tx({ en: "Mark paid", ar: "تسجيل الدفع" })} onClick={() => setPaying(v)} />
                ) : (
                  <button key="o" onClick={() => setDetail(v)} className="text-xs font-semibold text-prime-600 hover:underline dark:text-prime-400">
                    {tx({ en: "View", ar: "عرض" })}
                  </button>
                ),
              ],
            }))}
          />
          <Pager page={page} pageSize={PAGE_SIZE} total={total} onPage={setPage} />
        </LiveState>
      </Block>

      <AnimatePresence>
        {detail && <Detail key="detail" v={detail} canManage={canManage} onClose={closeDetail} onPay={() => setPaying(detail)} onZoom={(i) => setLightbox({ ids: detail.photos, start: i })} />}
        {paying && (
          <ActionDialog
            key={`pay-${paying.id}`}
            title={tx({ en: "Driver paid the fine", ar: "دفع السائق الغرامة" })}
            summary={
              <>
                <span dir="ltr" className="font-semibold text-foreground">{paying.ref}</span>
                {" - "}
                {paying.type}
                {paying.driver && (
                  <>
                    {" - "}
                    {tx(paying.driver.name)}
                  </>
                )}
                {" : "}
                <span className="font-semibold text-foreground">{fmtSAR(paying.fine, language)}</span>
              </>
            }
            note={tx({
              en: "The driver pays his own fines. Mark it paid only once the driver has confirmed the payment (for example by sending the receipt). This cannot be undone.",
              ar: "يدفع السائق غراماته بنفسه. سجّل الدفع فقط بعد أن يؤكد السائق السداد (مثلًا بإرسال الإيصال). لا يمكن التراجع عن ذلك.",
            })}
            confirm={tx({ en: "Mark as paid", ar: "تسجيل كمدفوعة" })}
            tone="good"
            run={() => api.post<ApiViolation>(`/violations/${paying.id}/mark-paid`)}
            onClose={() => setPaying(null)}
            onDone={(result, stale) => {
              reloadAll();
              if (stale) return;
              setPaying(null);
              if (result && detail?.id === (result as ApiViolation).id) setDetail(result as ApiViolation);
              setToast(tx({ en: "Violation marked as paid", ar: "تم تسجيل المخالفة كمدفوعة" }));
            }}
          />
        )}
        {lightbox && <FileLightbox key="lb" ids={lightbox.ids} start={lightbox.start} onClose={closeLightbox} />}
      </AnimatePresence>
      <LogViolation
        open={logging}
        onClose={() => setLogging(false)}
        onSaved={() => {
          setLogging(false);
          reloadAll();
          setToast(tx({ en: "Violation recorded", ar: "تم تسجيل المخالفة" }));
        }}
      />
      <Toast message={toast} onDone={clearToast} />
    </Page>
  );
}
