"use client";

// Vehicles register on the real API: filtered/paged list, MOI-field create and
// edit, delete. Contract: tareg-backend src/modules/vehicles/vehicles.service.ts
// plus the 2026-12-15 changes: vehicle photo (`photoFileId`, uploaded to the
// files service first), the Arabic plate (`plateNumberAr`, optional, unique).
// 2026-12-20: the Arabic side of make, model, colour and body type is optional
// (only `{ en }` is sent when there is none) and the inspection (Fahas) expiry
// is optional again (null = not recorded).

import { useMemo, useState } from "react";
import CustomSelect from "@/components/dashboard/CustomSelect";
import DatePicker from "@/components/dashboard/DatePicker";
import DataTable, { Badge } from "@/components/dashboard/DataTable";
import { Block, Page, Status, toggleCard } from "@/components/dashboard/ModulePage";
import { EditButton, Field, FilterBar, NumberInput, RecordModal, TextInput, Toast } from "@/components/dashboard/RecordTools";
import { FileView } from "@/components/dashboard/live/Evidence";
import { PhotoUploadField } from "@/components/dashboard/live/FileUpload";
import { FormError, LiveState, Pager, Refreshing, useDebounced } from "@/components/dashboard/live/LiveKit";
import { ApiError, api } from "@/lib/api/client";
import { errorText, fieldErrors } from "@/lib/api/errors";
import { useApi, useApiPage } from "@/lib/api/hooks";
import { useCan } from "@/lib/api/session";
import type { ApiVehicle, DocStatus, MoiStatus, RegistrationType, VehicleStatus } from "@/lib/api/types";
import { downloadCsv, fetchAllPages, type ExportColumn } from "@/lib/export";
import { STATUS, fmtDate, fmtKm } from "@/lib/fleet-data";
import { useT, type Bi, type BiOpt } from "@/lib/translations";
import { BODY_TYPES, REGISTRATION_TYPES, VEHICLE_COLORS, VEHICLE_MAKES, VEHICLE_YEARS, plateToArabic, plateToEnglish } from "@/lib/vehicle-catalog";

const PAGE_SIZE = 20;

// ---------- Option lists ----------

const STATUS_OPTIONS: { value: VehicleStatus; label: Bi }[] = [
  { value: "active", label: { en: "Active", ar: "نشطة" } },
  { value: "inMaintenance", label: { en: "In maintenance", ar: "في الصيانة" } },
  { value: "brokenDown", label: { en: "Broken down", ar: "معطلة" } },
  { value: "inactive", label: { en: "Inactive", ar: "غير نشطة" } },
];

const VEHICLE_STATES: { value: "valid" | "invalid"; label: Bi }[] = [
  { value: "valid", label: { en: "Valid", ar: "صالحة" } },
  { value: "invalid", label: { en: "Invalid", ar: "غير صالحة" } },
];

const MOI_STATUSES: { value: MoiStatus; label: Bi }[] = [
  { value: "valid", label: { en: "Valid", ar: "ساري" } },
  { value: "expired", label: { en: "Expired", ar: "منتهي" } },
  { value: "none", label: { en: "None", ar: "لا يوجد" } },
];

const HOLD_STATUSES: { value: "notHeld" | "held"; label: Bi }[] = [
  { value: "notHeld", label: { en: "Not held", ar: "غير متحفظ" } },
  { value: "held", label: { en: "Held", ar: "متحفظ" } },
];

const CITIES: Bi[] = [
  { en: "Riyadh", ar: "الرياض" },
  { en: "Jeddah", ar: "جدة" },
  { en: "Dammam", ar: "الدمام" },
  { en: "Al Khobar", ar: "الخبر" },
  { en: "Makkah", ar: "مكة المكرمة" },
  { en: "Madinah", ar: "المدينة المنورة" },
  { en: "Taif", ar: "الطائف" },
  { en: "Tabuk", ar: "تبوك" },
  { en: "Abha", ar: "أبها" },
  { en: "Khamis Mushait", ar: "خميس مشيط" },
  { en: "Buraydah", ar: "بريدة" },
  { en: "Hail", ar: "حائل" },
  { en: "Jazan", ar: "جازان" },
  { en: "Najran", ar: "نجران" },
  { en: "Yanbu", ar: "ينبع" },
  { en: "Jubail", ar: "الجبيل" },
  { en: "Al Ahsa", ar: "الأحساء" },
];

const SORTS: { value: string; label: Bi }[] = [
  { value: "plateNumber", label: { en: "Plate (A to Z)", ar: "اللوحة (أ إلى ي)" } },
  { value: "-plateNumber", label: { en: "Plate (Z to A)", ar: "اللوحة (ي إلى أ)" } },
  { value: "-manufactureYear", label: { en: "Newest model", ar: "الأحدث موديلًا" } },
  { value: "manufactureYear", label: { en: "Oldest model", ar: "الأقدم موديلًا" } },
  { value: "-mileage", label: { en: "Highest mileage", ar: "الأعلى عدادًا" } },
  { value: "mileage", label: { en: "Lowest mileage", ar: "الأقل عدادًا" } },
  { value: "registrationExpiry", label: { en: "Registration expiring first", ar: "الاستمارة الأقرب انتهاءً" } },
  { value: "insuranceExpiry", label: { en: "Insurance expiring first", ar: "التأمين الأقرب انتهاءً" } },
  { value: "inspectionExpiry", label: { en: "Inspection expiring first", ar: "الفحص الأقرب انتهاءً" } },
  { value: "-createdAt", label: { en: "Recently added", ar: "المضافة حديثًا" } },
];

// ---------- Form model ----------

type BiForm = { en: string; ar: string };
type Form = {
  plateNumber: string;
  /** Arabic side of the plate (optional). Filled in from the English side until edited by hand, and the other way round. */
  plateNumberAr: string;
  /** Vehicle photo (file id), or null. */
  photoFileId: string | null;
  registrationType: RegistrationType;
  make: BiForm;
  model: BiForm;
  manufactureYear: string;
  sequenceNumber: string;
  vin: string;
  primaryColor: BiForm;
  bodyType: BiForm;
  vehicleState: "valid" | "invalid";
  ownershipDate: string;
  registrationIssueDate: string;
  registrationExpiry: string;
  inspectionExpiry: string;
  /** Portal-only helpers: pick the inspection date and validity, the expiry is worked out from them. */
  inspectionDate: string;
  inspectionYears: string;
  inspectionStatus: MoiStatus;
  insuranceStatus: MoiStatus;
  insuranceExpiry: string;
  holdStatus: "notHeld" | "held";
  actualUserIdNumber: string;
  actualUserName: string;
  cityEn: string;
  status: VehicleStatus;
  mileage: number;
};

const emptyBi = (): BiForm => ({ en: "", ar: "" });
/** An API name (Arabic side may be null) as form state. */
const biForm = (b: BiOpt): BiForm => ({ en: b.en, ar: b.ar ?? "" });

const emptyForm = (): Form => ({
  plateNumber: "",
  plateNumberAr: "",
  photoFileId: null,
  registrationType: "private",
  make: emptyBi(),
  model: emptyBi(),
  manufactureYear: "",
  sequenceNumber: "",
  vin: "",
  primaryColor: emptyBi(),
  bodyType: emptyBi(),
  vehicleState: "valid",
  ownershipDate: "",
  registrationIssueDate: "",
  registrationExpiry: "",
  inspectionExpiry: "",
  inspectionDate: "",
  inspectionYears: "2",
  inspectionStatus: "none",
  insuranceStatus: "none",
  insuranceExpiry: "",
  holdStatus: "notHeld",
  actualUserIdNumber: "",
  actualUserName: "",
  cityEn: "",
  status: "active",
  mileage: 0,
});

function toForm(v: ApiVehicle): Form {
  return {
    plateNumber: v.plateNumber,
    plateNumberAr: v.plateNumberAr ?? "",
    photoFileId: v.photoFileId ?? null,
    registrationType: v.registrationType,
    make: biForm(v.make),
    model: biForm(v.model),
    manufactureYear: String(v.manufactureYear),
    sequenceNumber: v.sequenceNumber,
    vin: v.vin,
    primaryColor: biForm(v.primaryColor),
    bodyType: v.bodyType ? biForm(v.bodyType) : emptyBi(),
    vehicleState: v.vehicleState,
    ownershipDate: v.ownershipDate ?? "",
    registrationIssueDate: v.registrationIssueDate,
    registrationExpiry: v.registrationExpiry,
    inspectionExpiry: v.inspectionExpiry ?? "",
    inspectionDate: "",
    inspectionYears: "2",
    inspectionStatus: v.inspectionStatus,
    insuranceStatus: v.insuranceStatus,
    insuranceExpiry: v.insuranceExpiry ?? "",
    holdStatus: v.holdStatus,
    actualUserIdNumber: v.actualUserIdNumber ?? "",
    actualUserName: v.actualUserName ?? "",
    cityEn: v.city.en,
    status: v.status,
    mileage: v.mileage,
  };
}

/** Editable fields as the API expects them. `mileage` is create-only. */
function toBody(f: Form, cities: Bi[], withMileage: boolean) {
  const city = cities.find((c) => c.en === f.cityEn)!;
  // The Arabic side is optional: only `{ en }` goes when there is none.
  const trimBi = (b: BiForm): { en: string; ar?: string } => (b.ar.trim() ? { en: b.en.trim(), ar: b.ar.trim() } : { en: b.en.trim() });
  const bodyType = f.bodyType.en.trim() ? trimBi(f.bodyType) : null;
  return {
    plateNumber: f.plateNumber.trim(),
    plateNumberAr: f.plateNumberAr.replace(/\s+/g, " ").trim() || null,
    photoFileId: f.photoFileId,
    registrationType: f.registrationType,
    make: trimBi(f.make),
    model: trimBi(f.model),
    manufactureYear: Number(f.manufactureYear),
    sequenceNumber: f.sequenceNumber.trim(),
    vin: f.vin.trim(),
    primaryColor: trimBi(f.primaryColor),
    bodyType,
    vehicleState: f.vehicleState,
    ownershipDate: f.ownershipDate || null,
    registrationIssueDate: f.registrationIssueDate,
    registrationExpiry: f.registrationExpiry,
    inspectionExpiry: f.inspectionExpiry || null,
    inspectionStatus: f.inspectionStatus,
    insuranceStatus: f.insuranceStatus,
    insuranceExpiry: f.insuranceExpiry || null,
    holdStatus: f.holdStatus,
    actualUserIdNumber: f.actualUserIdNumber.trim() || null,
    actualUserName: f.actualUserName.trim() || null,
    city,
    status: f.status,
    ...(withMileage ? { mileage: Math.max(0, Math.round(f.mileage || 0)) } : {}),
  };
}

// ---------- Small pieces ----------

const opts = (list: { value: string; label: Bi }[], tx: (b: Bi) => string) => list.map((o) => ({ value: o.value, label: tx(o.label) }));

function Err({ msg }: { msg?: string }) {
  return msg ? <p className="mt-1 text-xs text-red-600 dark:text-red-400">{msg}</p> : null;
}

function Section({ title }: { title: string }) {
  return (
    <h3 className="border-b border-neutral-100 pb-1.5 pt-2 text-sm font-bold text-prime-700 sm:col-span-2 dark:border-neutral-800 dark:text-prime-400">{title}</h3>
  );
}

function DocCell({ doc, none }: { doc: DocStatus; none?: Bi }) {
  const { tx, language } = useT();
  if (!doc.expiry || !doc.status) return <span className="text-neutral-400">{tx(none ?? { en: "None", ar: "لا يوجد" })}</span>;
  return (
    <span className="flex items-center gap-2">
      <span className="whitespace-nowrap">{fmtDate(doc.expiry, language)}</span>
      {doc.status !== "valid" && <Status code={doc.status} />}
    </span>
  );
}

/** "2024-02-29" + 2 years -> "2026-02-28" (clamped to the month's last day). */
function addYears(iso: string, years: number) {
  const [y, mo, d] = iso.split("-").map(Number);
  const last = new Date(Date.UTC(y + years, mo, 0)).getUTCDate();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${y + years}-${pad(mo)}-${pad(Math.min(d, last))}`;
}

/** Pick-list options from `{ en, ar }` pairs, plus the record's own value when it is not on the list (its Arabic side may be empty). */
function biOptions(list: Bi[], current: BiForm, tx: (b: Bi) => string) {
  const extra = current.en && !list.some((b) => b.en === current.en) ? [{ en: current.en, ar: current.ar || current.en }] : [];
  return [...list, ...extra].map((b) => ({ value: b.en, label: tx(b) }));
}

const NO_BODY = "__none";

/** An inspection expiry that was never entered (optional since 2026-12-20). */
const NOT_RECORDED: Bi = { en: "Not recorded", ar: "غير مسجل" };

const INSPECTION_YEARS: { value: string; label: Bi }[] = [
  { value: "2", label: { en: "2 years", ar: "سنتان" } },
  { value: "3", label: { en: "3 years", ar: "3 سنوات" } },
];

// ---------- Screen ----------

type Modal = { mode: "create" } | { mode: "edit"; vehicle: ApiVehicle } | null;

export default function VehiclesLive() {
  const { tx, language } = useT();
  const can = useCan();
  const canManage = can("vehicles:manage");

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [city, setCity] = useState("");
  const [assigned, setAssigned] = useState("");
  const [sort, setSort] = useState("");
  const q = useDebounced(search, 300);

  const query = { search: q, status, city, assigned, sort };
  const key = JSON.stringify({ page, q, status, city, assigned, sort });
  const list = useApiPage(() => api.page<ApiVehicle>("/vehicles", { page, pageSize: PAGE_SIZE, ...query }), key);

  const stats = useApi(async () => {
    const count = (query: Record<string, string>) => api.page<ApiVehicle>("/vehicles", { pageSize: 1, ...query }).then((r) => r.total);
    const [total, active, maintenance, broken, unassigned] = await Promise.all([
      count({}),
      count({ status: "active" }),
      count({ status: "inMaintenance" }),
      count({ status: "brokenDown" }),
      count({ assigned: "false" }),
    ]);
    return { total, active, maintenance, broken, unassigned };
  }, "stats");

  const [modal, setModal] = useState<Modal>(null);
  const [form, setForm] = useState<Form>(emptyForm);
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<string | null>(null);

  const editing = modal?.mode === "edit" ? modal.vehicle : null;

  // Common cities, plus the vehicle's own city if it is not on the list.
  const cities = useMemo(() => {
    const extra = editing && !CITIES.some((c) => c.en === editing.city.en) ? [editing.city] : [];
    return [...CITIES, ...extra];
  }, [editing]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  // Typing either plate side fills in the other while that side is empty or
  // still holds the auto-filled value; once edited by hand it is left alone.
  const setPlateEn = (v: string) =>
    setForm((f) => {
      const auto = !f.plateNumberAr.trim() || f.plateNumberAr === plateToArabic(f.plateNumber);
      return { ...f, plateNumber: v.toUpperCase(), plateNumberAr: auto ? plateToArabic(v) : f.plateNumberAr };
    });
  const setPlateAr = (v: string) =>
    setForm((f) => {
      const auto = !f.plateNumber.trim() || f.plateNumber === plateToEnglish(f.plateNumberAr);
      return { ...f, plateNumberAr: v, plateNumber: auto ? plateToEnglish(v) : f.plateNumber };
    });

  // Make / model / body type come from pick lists (no free typing).
  const makeEntry = VEHICLE_MAKES.find((e) => e.make.en === form.make.en);
  const makeOptions = biOptions(
    VEHICLE_MAKES.map((e) => e.make),
    form.make,
    tx,
  );
  const modelOptions = biOptions(makeEntry?.models ?? [], form.model, tx);
  const bodyOptions = [{ value: NO_BODY, label: tx({ en: "Not set", ar: "غير محدد" }) }, ...biOptions(BODY_TYPES, form.bodyType, tx)];
  const colorOptions = biOptions(VEHICLE_COLORS, form.primaryColor, tx);
  const yearOptions = [
    ...VEHICLE_YEARS.map(String),
    ...(form.manufactureYear && !VEHICLE_YEARS.map(String).includes(form.manufactureYear) ? [form.manufactureYear] : []),
  ]
    .sort((a, b) => Number(b) - Number(a))
    .map((y) => ({ value: y, label: y }));
  const pickColor = (en: string) => {
    const color = VEHICLE_COLORS.find((x) => x.en === en);
    if (color) set("primaryColor", { ...color });
  };
  const pickMake = (en: string) => {
    const entry = VEHICLE_MAKES.find((e) => e.make.en === en);
    if (!entry) return;
    setForm((f) => (f.make.en === en ? f : { ...f, make: { ...entry.make }, model: emptyBi() }));
  };
  const pickModel = (en: string) => {
    const model = makeEntry?.models.find((x) => x.en === en);
    if (model) set("model", { ...model });
  };
  const pickBody = (en: string) => {
    if (en === NO_BODY) return set("bodyType", emptyBi());
    const body = BODY_TYPES.find((x) => x.en === en);
    if (body) set("bodyType", { ...body });
  };

  // Inspection: date + validity (2 or 3 years) work out the expiry.
  const setInspection = (date: string, years: string) =>
    setForm((f) => ({ ...f, inspectionDate: date, inspectionYears: years, inspectionExpiry: date ? addYears(date, Number(years)) : f.inspectionExpiry }));

  // ----- Validation (mirrors the backend rules) -----
  const errors = useMemo(() => {
    const e: Record<string, string> = {};
    const req = tx({ en: "Required", ar: "مطلوب" });
    const pick = tx({ en: "Choose from the list", ar: "اختر من القائمة" });
    if (!form.make.en.trim()) e.make = pick;
    if (!form.model.en.trim()) e.model = pick;
    if (!form.primaryColor.en.trim()) e.primaryColor = pick;
    const plate = form.plateNumber.trim();
    if (!plate) e.plateNumber = req;
    else if (plate.length > 20) e.plateNumber = tx({ en: "At most 20 characters", ar: "20 خانة كحد أقصى" });
    if (form.plateNumberAr.trim().length > 20) e.plateNumberAr = tx({ en: "At most 20 characters", ar: "20 خانة كحد أقصى" });
    const year = Number(form.manufactureYear);
    const maxYear = new Date().getFullYear() + 1;
    if (!form.manufactureYear.trim()) e.manufactureYear = pick;
    else if (!Number.isInteger(year) || year < 1950 || year > maxYear) e.manufactureYear = tx({ en: `Between 1950 and ${maxYear}`, ar: `بين 1950 و${maxYear}` });
    if (!/^\d{5,12}$/.test(form.sequenceNumber.trim())) e.sequenceNumber = tx({ en: "5 to 12 digits", ar: "من 5 إلى 12 رقمًا" });
    // Same rule as the API: exactly 17 characters, 5 to 17 for heavy equipment.
    const vin = form.vin.trim();
    if (!vin) e.vin = req;
    else if (form.registrationType === "heavyEquipment") {
      if (vin.length < 5 || vin.length > 17) e.vin = tx({ en: "5 to 17 characters", ar: "من 5 إلى 17 خانة" });
    } else if (vin.length !== 17) e.vin = tx({ en: "Must be exactly 17 characters", ar: "يجب أن يكون 17 خانة بالضبط" });
    if (!form.registrationIssueDate) e.registrationIssueDate = req;
    if (!form.registrationExpiry) e.registrationExpiry = req;
    const uid = form.actualUserIdNumber.trim();
    if (uid && !/^[12]\d{9}$/.test(uid)) e.actualUserIdNumber = tx({ en: "10 digits starting with 1 or 2", ar: "10 أرقام تبدأ بـ 1 أو 2" });
    if (!form.cityEn) e.city = req;
    return e;
  }, [form, tx]);

  const shown = (k: string, serverKeys: string[] = [k]) => {
    if (tried && errors[k]) return errors[k];
    for (const s of serverKeys) if (serverErrors[s]) return serverErrors[s];
    return undefined;
  };
  const serverBi = (k: string) => [k, `${k}.en`, `${k}.ar`];

  const reloadAll = () => {
    list.reload();
    stats.reload();
  };

  const openCreate = () => {
    setForm(emptyForm());
    setTried(false);
    setSaveError(null);
    setServerErrors({});
    setModal({ mode: "create" });
  };
  const openEdit = (v: ApiVehicle) => {
    setForm(toForm(v));
    setTried(false);
    setSaveError(null);
    setServerErrors({});
    setModal({ mode: "edit", vehicle: v });
  };
  const close = () => {
    if (!saving) setModal(null);
  };

  // Codes that belong to one field are shown under it too.
  const onFail = (e: unknown) => {
    const byField = fieldErrors(e);
    if (e instanceof ApiError) {
      const code: Record<string, string> = { PLATE_AR_TAKEN: "plateNumberAr", PLATE_TAKEN: "plateNumber", FILE_NOT_FOUND: "photoFileId", SEQUENCE_NUMBER_TAKEN: "sequenceNumber", VIN_TAKEN: "vin" };
      if (code[e.code]) byField[code[e.code]] = errorText(e, tx);
    }
    setServerErrors(byField);
    setSaveError(e);
  };

  const save = async () => {
    setTried(true);
    setSaveError(null);
    setServerErrors({});
    if (Object.keys(errors).length > 0) return;
    setSaving(true);
    try {
      if (editing) {
        await api.patch(`/vehicles/${editing.id}`, toBody(form, cities, false));
        setToast(tx({ en: "Vehicle updated", ar: "تم تحديث المركبة" }));
      } else {
        await api.post("/vehicles", toBody(form, cities, true));
        setToast(tx({ en: "Vehicle added", ar: "تمت إضافة المركبة" }));
      }
      setModal(null);
      setPage(1);
      reloadAll();
    } catch (e) {
      onFail(e);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!editing) return;
    setSaving(true);
    setSaveError(null);
    try {
      await api.delete(`/vehicles/${editing.id}`);
      setToast(tx({ en: "Vehicle deleted", ar: "تم حذف المركبة" }));
      setModal(null);
      reloadAll();
    } catch (e) {
      onFail(e);
    } finally {
      setSaving(false);
    }
  };

  const clearFilters = () => {
    setSearch("");
    setStatus("");
    setCity("");
    setAssigned("");
    setSort("");
    setPage(1);
  };
  const withReset = (fn: (v: string) => void) => (v: string) => {
    fn(v);
    setPage(1);
  };

  const n = (v: number | undefined) => (v === undefined ? "-" : String(v));

  // Export: the whole register for the current filters, dates as yyyy-mm-dd and the odometer as a plain number.
  const docExpiry = (d: DocStatus) => d.expiry ?? "";
  const docState = (d: DocStatus) => (d.status ? tx(STATUS[d.status].label) : "");
  const exportColumns: ExportColumn<ApiVehicle>[] = [
    { header: { en: "Plate (English)", ar: "اللوحة (إنجليزي)" }, value: (v) => v.plateNumber },
    { header: { en: "Plate (Arabic)", ar: "اللوحة (عربي)" }, value: (v) => v.plateNumberAr ?? "" },
    { header: { en: "Unique number", ar: "الرقم المميز" }, value: (v) => v.sequenceNumber },
    { header: { en: "Make", ar: "الشركة" }, value: (v) => tx(v.make) },
    { header: { en: "Model", ar: "الطراز" }, value: (v) => tx(v.model) },
    { header: { en: "Year", ar: "السنة" }, value: (v) => v.manufactureYear },
    { header: { en: "City", ar: "المدينة" }, value: (v) => tx(v.city) },
    { header: { en: "Driver", ar: "السائق" }, value: (v) => (v.currentDriver ? tx(v.currentDriver.name) : "") },
    { header: { en: "Odometer (km)", ar: "العداد (كم)" }, value: (v) => v.mileage },
    { header: { en: "Registration expiry", ar: "انتهاء الاستمارة" }, value: (v) => docExpiry(v.documents.registration) },
    { header: { en: "Registration status", ar: "حالة الاستمارة" }, value: (v) => docState(v.documents.registration) },
    { header: { en: "Insurance expiry", ar: "انتهاء التأمين" }, value: (v) => docExpiry(v.documents.insurance) },
    { header: { en: "Insurance status", ar: "حالة التأمين" }, value: (v) => docState(v.documents.insurance) },
    { header: { en: "Inspection expiry", ar: "انتهاء الفحص" }, value: (v) => docExpiry(v.documents.inspection) },
    { header: { en: "Inspection status", ar: "حالة الفحص" }, value: (v) => docState(v.documents.inspection) },
    { header: { en: "Status", ar: "الحالة" }, value: (v) => tx(STATUS[v.status].label) },
  ];
  const onExport = async () => downloadCsv("vehicles", tx, await fetchAllPages<ApiVehicle>("/vehicles", query), exportColumns);

  return (
    <>
      <Page
        moduleKey="vehicles"
        onExport={onExport}
        subtitle={{ en: "Every vehicle with its driver, mileage, status and documents.", ar: "جميع المركبات مع السائق وقراءة العداد والحالة والوثائق." }}
        primaryAction={canManage ? { en: "Add vehicle", ar: "إضافة مركبة" } : undefined}
        onPrimaryAction={openCreate}
        stats={[
          {
            label: { en: "Total vehicles", ar: "إجمالي المركبات" },
            value: n(stats.data?.total),
            onClick: () => {
              setStatus("");
              setAssigned("");
              setPage(1);
            },
          },
          { label: { en: "Active", ar: "نشطة" }, value: n(stats.data?.active), tone: "good", ...toggleCard(status, "active", withReset(setStatus)) },
          {
            label: { en: "Maintenance / broken down", ar: "صيانة / معطلة" },
            value: stats.data ? String(stats.data.maintenance + stats.data.broken) : "-",
            tone: "warn",
          },
          { label: { en: "Unassigned", ar: "بدون سائق" }, value: n(stats.data?.unassigned), tone: "info", ...toggleCard(assigned, "false", withReset(setAssigned)) },
        ]}
      >
        <Block>
          <FilterBar
            search={search}
            onSearch={withReset(setSearch)}
            searchPlaceholder={tx({ en: "Search plate, VIN, unique number, make, model or user", ar: "ابحث باللوحة أو الهيكل أو الرقم المميز أو الشركة أو المستخدم" })}
            filters={[
              {
                label: tx({ en: "All statuses", ar: "كل الحالات" }),
                value: status,
                onChange: withReset(setStatus),
                options: opts(STATUS_OPTIONS, tx),
              },
              {
                label: tx({ en: "All cities", ar: "كل المدن" }),
                value: city,
                onChange: withReset(setCity),
                options: CITIES.map((c) => ({ value: c.en, label: tx(c) })),
              },
              {
                label: tx({ en: "Any assignment", ar: "أي إسناد" }),
                value: assigned,
                onChange: withReset(setAssigned),
                options: [
                  { value: "true", label: tx({ en: "Assigned", ar: "مسندة" }) },
                  { value: "false", label: tx({ en: "Unassigned", ar: "بدون سائق" }) },
                ],
              },
              {
                label: tx({ en: "Default order", ar: "الترتيب الافتراضي" }),
                value: sort,
                onChange: withReset(setSort),
                options: opts(SORTS, tx),
              },
            ]}
            shown={list.items.length}
            total={list.total}
            onClear={clearFilters}
          />
        </Block>

        <Block>
          <LiveState loading={list.loading} error={list.error && list.items.length === 0 ? list.error : null} onRetry={list.reload}>
            <Refreshing on={list.fetching} />
            <DataTable
              title={tx({ en: "Vehicle register", ar: "سجل المركبات" })}
              searchable={false}
              empty={tx({ en: "No vehicles match these filters.", ar: "لا توجد مركبات مطابقة." })}
              headers={[
                tx({ en: "Plate", ar: "اللوحة" }),
                tx({ en: "Make / model", ar: "الشركة / الطراز" }),
                tx({ en: "Year", ar: "السنة" }),
                tx({ en: "City", ar: "المدينة" }),
                tx({ en: "Driver", ar: "السائق" }),
                tx({ en: "Odometer", ar: "العداد" }),
                tx({ en: "Registration", ar: "الاستمارة" }),
                tx({ en: "Insurance", ar: "التأمين" }),
                tx({ en: "Inspection", ar: "الفحص" }),
                tx({ en: "Status", ar: "الحالة" }),
                ...(canManage ? [""] : []),
              ]}
              rows={list.items.map((v) => ({
                key: v.id,
                cells: [
                  <span key="p" className="flex items-center gap-2.5">
                    <span className="block h-9 w-12 shrink-0 overflow-hidden rounded-md border border-neutral-200 bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800">
                      {v.photoFileId ? (
                        <FileView id={v.photoFileId} size="thumb" className="h-full w-full" />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center text-neutral-300 dark:text-neutral-600">
                          <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M3 13l2-5a2 2 0 0 1 1.9-1.4h10.2A2 2 0 0 1 19 8l2 5v4a1 1 0 0 1-1 1h-1.5M3 13v4a1 1 0 0 0 1 1h1.5M3 13h18" />
                            <circle cx={7.5} cy={17.5} r={1.8} />
                            <circle cx={16.5} cy={17.5} r={1.8} />
                          </svg>
                        </span>
                      )}
                    </span>
                    <span className="inline-flex flex-col leading-tight">
                      <span dir="ltr" className="font-semibold text-foreground">
                        {v.plateNumber}
                      </span>
                      {v.plateNumberAr && (
                        <span dir="rtl" className="text-xs text-neutral-500 dark:text-neutral-400">
                          {v.plateNumberAr}
                        </span>
                      )}
                    </span>
                  </span>,
                  `${tx(v.make)} ${tx(v.model)}`,
                  v.manufactureYear,
                  tx(v.city),
                  v.currentDriver ? tx(v.currentDriver.name) : <span key="u" className="text-neutral-400">{tx({ en: "Unassigned", ar: "بدون سائق" })}</span>,
                  <span key="m" className="whitespace-nowrap">{fmtKm(v.mileage, language)}</span>,
                  <DocCell key="r" doc={v.documents.registration} />,
                  <DocCell key="i" doc={v.documents.insurance} />,
                  <DocCell key="n" doc={v.documents.inspection} none={NOT_RECORDED} />,
                  <Status key="s" code={v.status} />,
                  ...(canManage ? [<EditButton key="e" onClick={() => openEdit(v)} label={tx({ en: "Edit vehicle", ar: "تعديل المركبة" })} />] : []),
                ],
              }))}
            />
            <Pager page={page} pageSize={PAGE_SIZE} total={list.total} onPage={setPage} />
          </LiveState>
        </Block>
      </Page>

      <RecordModal
        open={modal !== null}
        title={editing ? tx({ en: "Edit vehicle", ar: "تعديل المركبة" }) : tx({ en: "Add vehicle", ar: "إضافة مركبة" })}
        onClose={close}
        onSave={save}
        onDelete={editing ? remove : undefined}
        canSave={!saving && canManage}
      >
        <FormError error={saveError} />

        <PhotoUploadField
          label={tx({ en: "Vehicle photo (optional)", ar: "صورة المركبة (اختياري)" })}
          value={form.photoFileId}
          onChange={(id) => {
            set("photoFileId", id);
            setServerErrors((errs) => {
              const rest = { ...errs };
              delete rest.photoFileId;
              return rest;
            });
          }}
          error={serverErrors.photoFileId}
        />

        <Section title={tx({ en: "Registration", ar: "التسجيل" })} />
        <Field label={tx({ en: "Plate number (English)", ar: "رقم اللوحة (إنجليزي)" })}>
          <TextInput value={form.plateNumber} onChange={setPlateEn} placeholder="RHS 6195" dir="ltr" />
          <Err msg={shown("plateNumber")} />
        </Field>
        <Field label={tx({ en: "Plate number (Arabic)", ar: "رقم اللوحة (عربي)" })}>
          <TextInput value={form.plateNumberAr} onChange={setPlateAr} placeholder="ر ه س 6195" dir="rtl" />
          <Err msg={shown("plateNumberAr")} />
          {!shown("plateNumberAr") && (
            <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
              {tx({ en: "Optional. Filled in from the English plate; you can edit either side.", ar: "اختياري. يُعبأ من اللوحة الإنجليزية، ويمكنك تعديل أي من الحقلين." })}
            </p>
          )}
        </Field>
        <Field label={tx({ en: "Registration type", ar: "نوع التسجيل" })}>
          <CustomSelect value={form.registrationType} onChange={(v) => set("registrationType", v as RegistrationType)} options={opts(REGISTRATION_TYPES, tx)} />
        </Field>
        <Field label={tx({ en: "Unique number", ar: "الرقم المميز" })}>
          <TextInput value={form.sequenceNumber} onChange={(v) => set("sequenceNumber", v.replace(/\D/g, ""))} dir="ltr" />
          <Err msg={shown("sequenceNumber")} />
          {!shown("sequenceNumber") && (
            <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
              {tx({ en: "The vehicle's number in the accounting program.", ar: "رقم المركبة في برنامج المحاسبة." })}
            </p>
          )}
        </Field>
        <Field label={tx({ en: "VIN / chassis number", ar: "رقم الهيكل" })}>
          <TextInput value={form.vin} onChange={(v) => set("vin", v.replace(/\s+/g, "").toUpperCase())} dir="ltr" />
          <Err msg={shown("vin")} />
          {!shown("vin") && (
            <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
              <span dir="ltr">{form.vin.length} / 17</span>
              {form.registrationType === "heavyEquipment" ? ` · ${tx({ en: "Heavy equipment: 5 to 17", ar: "المعدات الثقيلة: من 5 إلى 17" })}` : ""}
            </p>
          )}
        </Field>
        <Field label={tx({ en: "Registration issue date", ar: "تاريخ إصدار الاستمارة" })}>
          <DatePicker value={form.registrationIssueDate} onChange={(v) => set("registrationIssueDate", v)} />
          <Err msg={shown("registrationIssueDate")} />
        </Field>
        <Field label={tx({ en: "Registration expiry", ar: "انتهاء الاستمارة" })}>
          <DatePicker value={form.registrationExpiry} onChange={(v) => set("registrationExpiry", v)} />
          <Err msg={shown("registrationExpiry")} />
        </Field>
        <Field label={tx({ en: "Ownership date (optional)", ar: "تاريخ الملكية (اختياري)" })}>
          <DatePicker value={form.ownershipDate} onChange={(v) => set("ownershipDate", v)} />
        </Field>
        <Field label={tx({ en: "Vehicle state", ar: "حالة المركبة" })}>
          <CustomSelect value={form.vehicleState} onChange={(v) => set("vehicleState", v as Form["vehicleState"])} options={opts(VEHICLE_STATES, tx)} />
        </Field>

        <Section title={tx({ en: "Vehicle", ar: "المركبة" })} />
        <Field label={tx({ en: "Make", ar: "الشركة المصنعة" })}>
          <CustomSelect
            value={form.make.en}
            onChange={pickMake}
            options={makeOptions}
            placeholder={tx({ en: "Select make", ar: "اختر الشركة المصنعة" })}
            error={Boolean(shown("make", serverBi("make")))}
          />
          <Err msg={shown("make", serverBi("make"))} />
        </Field>
        <Field label={tx({ en: "Model", ar: "الطراز" })}>
          <CustomSelect
            value={form.model.en}
            onChange={pickModel}
            options={modelOptions}
            disabled={!form.make.en}
            placeholder={form.make.en ? tx({ en: "Select model", ar: "اختر الطراز" }) : tx({ en: "Choose the make first", ar: "اختر الشركة المصنعة أولًا" })}
            error={Boolean(shown("model", serverBi("model")))}
          />
          <Err msg={shown("model", serverBi("model"))} />
        </Field>
        <Field label={tx({ en: "Model year", ar: "سنة الصنع" })}>
          <CustomSelect
            value={form.manufactureYear}
            onChange={(v) => set("manufactureYear", v)}
            options={yearOptions}
            placeholder={tx({ en: "Select year", ar: "اختر السنة" })}
            error={Boolean(shown("manufactureYear"))}
          />
          <Err msg={shown("manufactureYear")} />
        </Field>
        <Field label={tx({ en: "City", ar: "المدينة" })}>
          <CustomSelect
            value={form.cityEn}
            onChange={(v) => set("cityEn", v)}
            options={cities.map((c) => ({ value: c.en, label: tx(c) }))}
            placeholder={tx({ en: "Select city", ar: "اختر المدينة" })}
            error={Boolean(shown("city", serverBi("city")))}
          />
          <Err msg={shown("city", serverBi("city"))} />
        </Field>
        <Field label={tx({ en: "Primary color", ar: "اللون الأساسي" })}>
          <CustomSelect
            value={form.primaryColor.en}
            onChange={pickColor}
            options={colorOptions}
            placeholder={tx({ en: "Select color", ar: "اختر اللون" })}
            error={Boolean(shown("primaryColor", serverBi("primaryColor")))}
          />
          <Err msg={shown("primaryColor", serverBi("primaryColor"))} />
        </Field>
        <Field label={tx({ en: "Body type (optional)", ar: "نوع الهيكل (اختياري)" })}>
          <CustomSelect value={form.bodyType.en || NO_BODY} onChange={pickBody} options={bodyOptions} error={Boolean(shown("bodyType", serverBi("bodyType")))} />
          <Err msg={shown("bodyType", serverBi("bodyType"))} />
        </Field>
        {editing ? (
          <Field label={tx({ en: "Odometer", ar: "العداد" })} wide>
            <p className="rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2.5 text-sm text-neutral-700 dark:border-neutral-700 dark:bg-neutral-800/60 dark:text-neutral-200">
              {fmtKm(editing.mileage, language)}
            </p>
            <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
              {tx({ en: "The odometer only moves when a driver's reading is approved.", ar: "لا يتغير العداد إلا عند اعتماد قراءة السائق." })}
            </p>
          </Field>
        ) : (
          <Field label={tx({ en: "Starting odometer", ar: "العداد الابتدائي" })} wide>
            <NumberInput value={form.mileage} onChange={(v) => set("mileage", v)} suffix={tx({ en: "km", ar: "كم" })} />
          </Field>
        )}

        <Section title={tx({ en: "Documents", ar: "الوثائق" })} />
        <Field label={tx({ en: "Insurance status", ar: "حالة التأمين" })}>
          <CustomSelect value={form.insuranceStatus} onChange={(v) => set("insuranceStatus", v as MoiStatus)} options={opts(MOI_STATUSES, tx)} />
        </Field>
        <Field label={tx({ en: "Insurance expiry (optional)", ar: "انتهاء التأمين (اختياري)" })}>
          <DatePicker value={form.insuranceExpiry} onChange={(v) => set("insuranceExpiry", v)} />
        </Field>
        <Field label={tx({ en: "Inspection status", ar: "حالة الفحص" })}>
          <CustomSelect value={form.inspectionStatus} onChange={(v) => set("inspectionStatus", v as MoiStatus)} options={opts(MOI_STATUSES, tx)} />
        </Field>
        <Field label={tx({ en: "Inspection date", ar: "تاريخ الفحص" })}>
          <DatePicker clearable value={form.inspectionDate} onChange={(v) => setInspection(v, form.inspectionYears)} />
        </Field>
        <Field label={tx({ en: "Inspection validity", ar: "مدة صلاحية الفحص" })}>
          <CustomSelect value={form.inspectionYears} onChange={(v) => setInspection(form.inspectionDate, v)} options={opts(INSPECTION_YEARS, tx)} />
        </Field>
        <Field label={tx({ en: "Inspection (Fahas) expiry (optional)", ar: "انتهاء الفحص الدوري (اختياري)" })} wide>
          <DatePicker clearable value={form.inspectionExpiry} onChange={(v) => setForm((f) => ({ ...f, inspectionExpiry: v, ...(v ? {} : { inspectionDate: "" }) }))} />
          <Err msg={shown("inspectionExpiry")} />
          {!shown("inspectionExpiry") &&
            (editing && !form.inspectionExpiry ? (
              <p className="mt-1 rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
                {tx({
                  en: "Not recorded yet. Add the Fahas expiry when you have it; you can still save without it.",
                  ar: "غير مسجل بعد. أضف تاريخ انتهاء الفحص عند توفره، ويمكنك الحفظ بدونه.",
                })}
              </p>
            ) : (
              <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                {tx({
                  en: "Optional. Worked out from the inspection date and validity, or pick it directly. Leave empty when not known.",
                  ar: "اختياري. يُحسب من تاريخ الفحص ومدة الصلاحية، أو اختره مباشرة. اتركه فارغًا إذا لم يكن معروفًا.",
                })}
              </p>
            ))}
        </Field>

        <Section title={tx({ en: "Assignment & status", ar: "الإسناد والحالة" })} />
        <Field label={tx({ en: "Actual user ID (optional)", ar: "رقم هوية المستخدم الفعلي (اختياري)" })}>
          <TextInput value={form.actualUserIdNumber} onChange={(v) => set("actualUserIdNumber", v.replace(/\D/g, "").slice(0, 10))} dir="ltr" />
          <Err msg={shown("actualUserIdNumber")} />
        </Field>
        <Field label={tx({ en: "Actual user name (optional)", ar: "اسم المستخدم الفعلي (اختياري)" })}>
          <TextInput value={form.actualUserName} onChange={(v) => set("actualUserName", v)} />
          <Err msg={shown("actualUserName")} />
        </Field>
        <Field label={tx({ en: "Hold status", ar: "حالة التحفظ" })}>
          <CustomSelect value={form.holdStatus} onChange={(v) => set("holdStatus", v as Form["holdStatus"])} options={opts(HOLD_STATUSES, tx)} />
        </Field>
        <Field label={tx({ en: "Status", ar: "الحالة" })}>
          <CustomSelect value={form.status} onChange={(v) => set("status", v as VehicleStatus)} options={opts(STATUS_OPTIONS, tx)} />
        </Field>
        {editing && (
          <Field label={tx({ en: "Current driver", ar: "السائق الحالي" })} wide>
            <p className="text-sm text-neutral-600 dark:text-neutral-300">
              {editing.currentDriver ? (
                <Badge label={tx(editing.currentDriver.name)} tone="info" />
              ) : (
                <span className="text-neutral-400">{tx({ en: "Unassigned. Drivers are assigned from the Assignments page.", ar: "بدون سائق. يتم الإسناد من صفحة الإسناد." })}</span>
              )}
            </p>
          </Field>
        )}
      </RecordModal>

      <Toast message={toast} onDone={() => setToast(null)} />
    </>
  );
}
