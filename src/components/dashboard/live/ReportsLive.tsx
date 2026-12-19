"use client";

// Reports: real figures from the screens' own list endpoints (the API has no
// reports module). Each card reads its endpoint in full for the chosen period,
// vehicle and driver (lib/export fetchAllPages, 2,000 rows max), shows the
// totals and exports the rows to Excel (CSV, opens in Excel with Arabic kept).
// A card shows only when the role can open that screen.
//
// Live: maintenance requests (GET /approvals, expense claims left out, period
// filtered here because the endpoint has no date filter), traffic violations,
// breakdowns, accidents, kilometer readings, document expiries.
// Not live (no backend data): expense invoices, fuel. PDF export needs a
// backend reports module. The mock ReportsView in FleetModules is PARKED.

import { useState } from "react";
import { motion } from "framer-motion";
import { NavIcon } from "@/components/dashboard/Sidebar";
import { Block, Page, section } from "@/components/dashboard/ModulePage";
import { FilterBar } from "@/components/dashboard/RecordTools";
import { APPROVAL_TYPE_LABEL, DOCUMENT_LABEL, useFleetOptions } from "@/components/dashboard/live/LiveKit";
import { errorText } from "@/lib/api/errors";
import { useApi } from "@/lib/api/hooks";
import { useCanOpen } from "@/lib/api/session";
import type { ApiAccident, ApiApproval, ApiBreakdown, ApiComplianceItem, ApiMileage, ApiViolation } from "@/lib/api/types";
import { downloadCsv, fetchAllPages, type ExportColumn } from "@/lib/export";
import { STATUS, fmtKm, fmtSAR, todayISO } from "@/lib/fleet-data";
import { useT, type Bi } from "@/lib/translations";

type Period = "all" | "month" | "30d" | "90d" | "year" | "custom";

function periodRange(p: Period): { from: string; to: string } {
  const today = todayISO();
  const d = new Date();
  const iso = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
  if (p === "month") return { from: iso(new Date(d.getFullYear(), d.getMonth(), 1)), to: today };
  if (p === "30d") return { from: iso(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 30)), to: today };
  if (p === "90d") return { from: iso(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 90)), to: today };
  if (p === "year") return { from: iso(new Date(d.getFullYear(), 0, 1)), to: today };
  return { from: "", to: "" };
}

type Filters = { from: string; to: string; vehicleId: string; driverId: string };
type Summary = { count: number; unit: Bi; extra?: string; lines: string[] };

/** One report: loads its rows for the filters, sums them up, exports them. */
function ReportCard<T>({
  icon,
  title,
  description,
  file,
  filters,
  load,
  summarize,
  columns,
}: {
  icon: string;
  title: Bi;
  description: Bi;
  file: string;
  filters: Filters;
  load: (f: Filters) => Promise<T[]>;
  summarize: (rows: T[]) => Summary;
  columns: ExportColumn<T>[];
}) {
  const { tx } = useT();
  const res = useApi(() => load(filters), `${file}|${JSON.stringify(filters)}`);
  const [exported, setExported] = useState(false);
  const s = res.data ? summarize(res.data) : null;

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-neutral-100 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
      <div className="flex items-start justify-between gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-prime-50 text-prime-600 dark:bg-prime-950/50 dark:text-prime-300">
          <NavIcon name={icon} size={20} />
        </span>
        {res.fetching && !res.loading && <span className="text-[11px] text-neutral-400">{tx({ en: "Updating…", ar: "جارٍ التحديث…" })}</span>}
      </div>
      <div className="flex-1">
        <p className="font-semibold text-foreground">{tx(title)}</p>
        <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">{tx(description)}</p>
      </div>
      <div className="min-h-16 rounded-lg bg-neutral-50 px-3 py-2 dark:bg-neutral-800/60">
        {res.loading ? (
          <div className="space-y-2 py-1">
            <div className="h-5 w-24 animate-pulse rounded bg-neutral-200 dark:bg-neutral-700" />
            <div className="h-3 w-40 animate-pulse rounded bg-neutral-200 dark:bg-neutral-700" />
          </div>
        ) : res.error ? (
          <p className="py-1 text-xs text-red-600 dark:text-red-400">
            {errorText(res.error, tx)}{" "}
            <button onClick={res.reload} className="font-semibold underline">
              {tx({ en: "Try again", ar: "إعادة المحاولة" })}
            </button>
          </p>
        ) : s ? (
          <>
            <div className="flex items-end justify-between gap-2">
              <p className="text-sm text-neutral-500 dark:text-neutral-400">
                <span className={`text-xl font-bold ${s.count ? "text-foreground" : "text-neutral-400"}`}>{s.count.toLocaleString("en-US")}</span> {tx(s.unit)}
              </p>
              {s.extra && <p className="text-sm font-semibold text-prime-600 dark:text-prime-400">{s.extra}</p>}
            </div>
            {s.lines.length > 0 && <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">{s.lines.join(" · ")}</p>}
          </>
        ) : null}
      </div>
      <div className="flex items-center gap-2">
        <button
          onClick={() => {
            if (!res.data) return;
            downloadCsv(file, tx, res.data, columns);
            setExported(true);
          }}
          disabled={!res.data || res.data.length === 0}
          className="rounded-lg bg-prime-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-prime-500 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {tx({ en: "Export to Excel", ar: "تصدير إلى Excel" })}
        </button>
        {exported && <span className="text-xs text-green-600 dark:text-green-400">{tx({ en: "Downloaded", ar: "تم التنزيل" })}</span>}
      </div>
    </div>
  );
}

const TITLES = {
  maintenance: { en: "Maintenance requests", ar: "طلبات الصيانة" },
  violations: { en: "Traffic violations", ar: "المخالفات المرورية" },
  breakdowns: { en: "Breakdowns", ar: "الأعطال" },
  accidents: { en: "Accidents", ar: "الحوادث" },
  kilometers: { en: "Kilometers", ar: "الكيلومترات" },
  expiries: { en: "Document expiries", ar: "انتهاء الوثائق" },
} satisfies Record<string, Bi>;

const inPeriod = (date: string, f: Filters) => (!f.from || date >= f.from) && (!f.to || date <= f.to);
const MAINTENANCE_TYPES = ["maintenance", "emergencyRepair", "tyres", "battery"];

export default function ReportsLive() {
  const { tx, language } = useT();
  const canOpen = useCanOpen();
  const { vehicleOptions, driverOptions } = useFleetOptions();
  const [period, setPeriod] = useState<Period>("30d");
  const [from, setFrom] = useState(periodRange("30d").from);
  const [to, setTo] = useState(periodRange("30d").to);
  const [vehicleId, setVehicleId] = useState("");
  const [driverId, setDriverId] = useState("");
  const [search, setSearch] = useState("");
  const q = search.trim().toLowerCase();
  const shows = (t: Bi) => !q || `${t.en} ${t.ar}`.toLowerCase().includes(q);
  const filters: Filters = { from, to, vehicleId, driverId };
  const sar = (n: number) => fmtSAR(n, language);
  const status = (code: string) => tx(STATUS[code as keyof typeof STATUS]?.label ?? { en: code, ar: code });

  const choosePeriod = (p: Period) => {
    setPeriod(p);
    const r = periodRange(p);
    setFrom(r.from);
    setTo(r.to);
  };
  const periods: { key: Period; label: Bi }[] = [
    { key: "all", label: { en: "All time", ar: "كل الفترات" } },
    { key: "month", label: { en: "This month", ar: "هذا الشهر" } },
    { key: "30d", label: { en: "Last 30 days", ar: "آخر 30 يومًا" } },
    { key: "90d", label: { en: "Last 3 months", ar: "آخر 3 أشهر" } },
    { key: "year", label: { en: "This year", ar: "هذا العام" } },
  ];
  const plain = (f: Filters) => ({ from: f.from, to: f.to, vehicleId: f.vehicleId, driverId: f.driverId });
  const driverName = (r: { driver: { name: Bi } | null }) => (r.driver ? tx(r.driver.name) : "");

  return (
    <Page
      moduleKey="reports"
      subtitle={{
        en: "Live figures from the fleet records. Pick a period, vehicle or driver, then export to Excel.",
        ar: "أرقام مباشرة من سجلات الأسطول. اختر الفترة أو المركبة أو السائق ثم صدّرها إلى Excel.",
      }}
    >
      <motion.div variants={section} className="flex flex-wrap gap-2">
        {periods.map((p) => (
          <button
            key={p.key}
            onClick={() => choosePeriod(p.key)}
            className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              period === p.key
                ? "border-prime-600 bg-prime-600 text-white"
                : "border-neutral-200 bg-white text-neutral-600 hover:border-prime-300 hover:text-prime-700 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
            }`}
          >
            {tx(p.label)}
          </button>
        ))}
        {period === "custom" && (
          <span className="rounded-full border border-prime-600 bg-prime-50 px-3.5 py-1.5 text-xs font-semibold text-prime-700 dark:bg-prime-950/40 dark:text-prime-300">
            {tx({ en: "Custom range", ar: "فترة مخصصة" })}
          </span>
        )}
      </motion.div>

      <Block>
        <FilterBar
          search={search}
          onSearch={setSearch}
          searchPlaceholder={tx({ en: "Search reports", ar: "ابحث في التقارير" })}
          shown={Object.values(TITLES).filter(shows).length}
          total={Object.keys(TITLES).length}
          filters={[
            { label: tx({ en: "All vehicles", ar: "كل المركبات" }), value: vehicleId, onChange: setVehicleId, options: vehicleOptions },
            { label: tx({ en: "All drivers", ar: "كل السائقين" }), value: driverId, onChange: setDriverId, options: driverOptions },
          ]}
          from={from}
          to={to}
          onFrom={(v) => {
            setFrom(v);
            setPeriod("custom");
          }}
          onTo={(v) => {
            setTo(v);
            setPeriod("custom");
          }}
          onClear={() => {
            setSearch("");
            setVehicleId("");
            setDriverId("");
            choosePeriod("all");
          }}
        />
      </Block>

      <motion.div variants={section} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {canOpen("approvals") && shows(TITLES.maintenance) && (
          <ReportCard<ApiApproval>
            icon="wrench"
            title={TITLES.maintenance}
            description={{ en: "Maintenance, repairs, tyres and batteries requested by drivers, by status", ar: "طلبات الصيانة والإصلاح والإطارات والبطاريات من السائقين حسب الحالة" }}
            file="report-maintenance-requests"
            filters={filters}
            load={async (f) => (await fetchAllPages<ApiApproval>("/approvals", { vehicleId: f.vehicleId, driverId: f.driverId })).filter((a) => MAINTENANCE_TYPES.includes(a.type) && inPeriod(a.date, f))}
            summarize={(rows) => {
              const approved = rows.filter((a) => a.status === "approved" || a.status === "closed");
              const pending = rows.filter((a) => a.status === "pendingAssistant" || a.status === "pendingFleetManager").length;
              const rejected = rows.filter((a) => a.status === "rejected").length;
              return {
                count: rows.length,
                unit: { en: rows.length === 1 ? "request" : "requests", ar: "طلب" },
                extra: sar(approved.reduce((s, a) => s + (a.amount ?? 0), 0)),
                lines: [
                  tx({ en: `${approved.length} approved`, ar: `${approved.length} معتمد` }),
                  tx({ en: `${pending} pending`, ar: `${pending} قيد الانتظار` }),
                  tx({ en: `${rejected} rejected`, ar: `${rejected} مرفوض` }),
                ],
              };
            }}
            columns={[
              { header: { en: "Ref.", ar: "المرجع" }, value: (a) => a.ref },
              { header: { en: "Date", ar: "التاريخ" }, value: (a) => a.date },
              { header: { en: "Request", ar: "الطلب" }, value: (a) => tx(APPROVAL_TYPE_LABEL[a.type]) },
              { header: { en: "Vehicle", ar: "المركبة" }, value: (a) => a.vehicle?.plateNumber },
              { header: { en: "Driver", ar: "السائق" }, value: driverName },
              { header: { en: "Amount (SAR)", ar: "المبلغ (ر.س)" }, value: (a) => a.amount },
              { header: { en: "Supplier", ar: "المورد" }, value: (a) => a.supplier?.name },
              { header: { en: "Status", ar: "الحالة" }, value: (a) => status(a.status) },
              { header: { en: "Note", ar: "الملاحظة" }, value: (a) => a.note },
            ]}
          />
        )}
        {canOpen("violations") && shows(TITLES.violations) && (
          <ReportCard<ApiViolation>
            icon="ticket"
            title={TITLES.violations}
            description={{ en: "Fines by driver, vehicle and payment", ar: "الغرامات حسب السائق والمركبة والدفع" }}
            file="report-traffic-violations"
            filters={filters}
            load={(f) => fetchAllPages<ApiViolation>("/violations", plain(f))}
            summarize={(rows) => {
              const unpaid = rows.filter((v) => v.status === "unpaid");
              const drivers = new Set(rows.map((v) => v.driverId)).size;
              return {
                count: rows.length,
                unit: { en: rows.length === 1 ? "violation" : "violations", ar: "مخالفة" },
                extra: sar(rows.reduce((s, v) => s + v.fine, 0)),
                lines: [tx({ en: `${unpaid.length} still to pay (${sar(unpaid.reduce((s, v) => s + v.fine, 0))})`, ar: `${unpaid.length} لم تُدفع (${sar(unpaid.reduce((s, v) => s + v.fine, 0))})` }), tx({ en: `${drivers} drivers`, ar: `${drivers} سائق` })],
              };
            }}
            columns={[
              { header: { en: "Ref.", ar: "المرجع" }, value: (v) => v.ref },
              { header: { en: "Date", ar: "التاريخ" }, value: (v) => v.date },
              { header: { en: "Violation", ar: "المخالفة" }, value: (v) => v.type },
              { header: { en: "Driver", ar: "السائق" }, value: driverName },
              { header: { en: "Vehicle", ar: "المركبة" }, value: (v) => v.vehicle?.plateNumber },
              { header: { en: "Location", ar: "الموقع" }, value: (v) => v.location },
              { header: { en: "Fine (SAR)", ar: "الغرامة (ر.س)" }, value: (v) => v.fine },
              { header: { en: "Paid", ar: "مدفوعة" }, value: (v) => (v.status === "paid" ? tx({ en: "Yes", ar: "نعم" }) : tx({ en: "No", ar: "لا" })) },
              { header: { en: "Paid on", ar: "تاريخ الدفع" }, value: (v) => v.paidAt?.slice(0, 10) },
            ]}
          />
        )}
        {canOpen("breakdowns") && shows(TITLES.breakdowns) && (
          <ReportCard<ApiBreakdown>
            icon="breakdown"
            title={TITLES.breakdowns}
            description={{ en: "Breakdowns reported by drivers, open and closed", ar: "الأعطال المبلغ عنها من السائقين، المفتوحة والمغلقة" }}
            file="report-breakdowns"
            filters={filters}
            load={(f) => fetchAllPages<ApiBreakdown>("/breakdowns", plain(f))}
            summarize={(rows) => {
              const open = rows.filter((b) => b.status !== "closed").length;
              const major = rows.filter((b) => b.major).length;
              return {
                count: rows.length,
                unit: { en: rows.length === 1 ? "breakdown" : "breakdowns", ar: "عطل" },
                lines: [tx({ en: `${open} not closed`, ar: `${open} غير مغلق` }), tx({ en: `${major} major`, ar: `${major} كبير` })],
              };
            }}
            columns={[
              { header: { en: "Ref.", ar: "المرجع" }, value: (b) => b.ref },
              { header: { en: "Date", ar: "التاريخ" }, value: (b) => b.date },
              { header: { en: "Vehicle", ar: "المركبة" }, value: (b) => b.vehicle?.plateNumber },
              { header: { en: "Driver", ar: "السائق" }, value: driverName },
              { header: { en: "Location", ar: "الموقع" }, value: (b) => b.location },
              { header: { en: "Description", ar: "الوصف" }, value: (b) => b.description },
              { header: { en: "Major", ar: "كبير" }, value: (b) => (b.major ? tx({ en: "Yes", ar: "نعم" }) : tx({ en: "No", ar: "لا" })) },
              { header: { en: "Status", ar: "الحالة" }, value: (b) => status(b.status) },
              { header: { en: "Resolution", ar: "الحل" }, value: (b) => b.resolution },
            ]}
          />
        )}
        {canOpen("accidents") && shows(TITLES.accidents) && (
          <ReportCard<ApiAccident>
            icon="accident"
            title={TITLES.accidents}
            description={{ en: "Accidents, costs and Najm / police references", ar: "الحوادث والتكاليف ومراجع نجم / الشرطة" }}
            file="report-accidents"
            filters={filters}
            load={(f) => fetchAllPages<ApiAccident>("/accidents", plain(f))}
            summarize={(rows) => {
              const open = rows.filter((a) => a.status !== "closed").length;
              return {
                count: rows.length,
                unit: { en: rows.length === 1 ? "accident" : "accidents", ar: "حادث" },
                extra: sar(rows.reduce((s, a) => s + (a.cost ?? 0), 0)),
                lines: [tx({ en: `${open} not closed`, ar: `${open} غير مغلق` })],
              };
            }}
            columns={[
              { header: { en: "Ref.", ar: "المرجع" }, value: (a) => a.ref },
              { header: { en: "Date", ar: "التاريخ" }, value: (a) => a.date },
              { header: { en: "Vehicle", ar: "المركبة" }, value: (a) => a.vehicle?.plateNumber },
              { header: { en: "Driver", ar: "السائق" }, value: driverName },
              { header: { en: "Location", ar: "الموقع" }, value: (a) => a.location },
              { header: { en: "Najm / police ref.", ar: "مرجع نجم / الشرطة" }, value: (a) => a.reference },
              { header: { en: "Cost (SAR)", ar: "التكلفة (ر.س)" }, value: (a) => a.cost },
              { header: { en: "Status", ar: "الحالة" }, value: (a) => status(a.status) },
            ]}
          />
        )}
        {canOpen("mileage") && shows(TITLES.kilometers) && (
          <ReportCard<ApiMileage>
            icon="gauge"
            title={TITLES.kilometers}
            description={{ en: "Readings and kilometers driven by vehicle and driver", ar: "القراءات والكيلومترات المقطوعة حسب المركبة والسائق" }}
            file="report-kilometers"
            filters={filters}
            load={(f) => fetchAllPages<ApiMileage>("/mileage", plain(f))}
            summarize={(rows) => {
              const flagged = rows.filter((m) => m.distance < 0 || m.distance > 2000).length;
              const notReviewed = rows.filter((m) => m.status === "inReview").length;
              return {
                count: rows.length,
                unit: { en: rows.length === 1 ? "reading" : "readings", ar: "قراءة" },
                extra: fmtKm(rows.filter((m) => m.status !== "rejected").reduce((s, m) => s + Math.max(0, m.distance), 0), language),
                lines: [tx({ en: `${flagged} flagged`, ar: `${flagged} مُعلَّمة` }), tx({ en: `${notReviewed} not reviewed`, ar: `${notReviewed} لم تُراجع` })],
              };
            }}
            columns={[
              { header: { en: "Ref.", ar: "المرجع" }, value: (m) => m.ref },
              { header: { en: "Date", ar: "التاريخ" }, value: (m) => m.date },
              { header: { en: "Vehicle", ar: "المركبة" }, value: (m) => m.vehicle?.plateNumber },
              { header: { en: "Driver", ar: "السائق" }, value: driverName },
              { header: { en: "Previous (km)", ar: "السابقة (كم)" }, value: (m) => m.previous },
              { header: { en: "Reading (km)", ar: "القراءة (كم)" }, value: (m) => m.reading },
              { header: { en: "Distance (km)", ar: "المسافة (كم)" }, value: (m) => m.distance },
            ]}
          />
        )}
        {canOpen("compliance") && shows(TITLES.expiries) && (
          <ReportCard<ApiComplianceItem>
            icon="shield"
            title={TITLES.expiries}
            description={{ en: "Expired and soon-expiring licenses, IDs and vehicle documents (whole fleet, not by period)", ar: "الرخص والهويات ووثائق المركبات المنتهية والقريبة من الانتهاء (كل الأسطول، دون فترة)" }}
            file="report-document-expiries"
            filters={{ from: "", to: "", vehicleId: "", driverId: "" }}
            load={async () => {
              const [expired, soon] = await Promise.all([fetchAllPages<ApiComplianceItem>("/compliance", { status: "expired" }), fetchAllPages<ApiComplianceItem>("/compliance", { status: "expiringSoon" })]);
              return [...expired, ...soon];
            }}
            summarize={(rows) => {
              const expired = rows.filter((r) => r.status === "expired").length;
              return {
                count: rows.length,
                unit: { en: rows.length === 1 ? "document" : "documents", ar: "وثيقة" },
                lines: [tx({ en: `${expired} expired`, ar: `${expired} منتهية` }), tx({ en: `${rows.length - expired} expiring soon`, ar: `${rows.length - expired} تنتهي قريبًا` })],
              };
            }}
            columns={[
              { header: { en: "Document", ar: "الوثيقة" }, value: (r) => tx(DOCUMENT_LABEL[r.document]) },
              { header: { en: "For", ar: "لـ" }, value: (r) => (r.subject.name ? tx(r.subject.name) : r.subject.plateNumber) },
              { header: { en: "Expiry", ar: "تاريخ الانتهاء" }, value: (r) => r.expiry },
              { header: { en: "Days left", ar: "الأيام المتبقية" }, value: (r) => r.daysLeft },
              { header: { en: "Status", ar: "الحالة" }, value: (r) => status(r.status) },
            ]}
          />
        )}
      </motion.div>

      <motion.div variants={section} className="rounded-xl border border-dashed border-neutral-200 px-5 py-4 text-sm text-neutral-500 dark:border-neutral-700 dark:text-neutral-400">
        <p className="font-semibold text-foreground">{tx({ en: "Not available yet", ar: "غير متاحة بعد" })}</p>
        <p className="mt-1">
          {tx({
            en: "Expense invoices and fuel reports need their backend modules. PDF export needs a backend reports service. For one vehicle's or driver's full timeline, use Vehicle & Driver History.",
            ar: "تقارير فواتير المصروفات والوقود تحتاج إلى وحداتها في الخادم. التصدير بصيغة PDF يحتاج إلى خدمة تقارير في الخادم. للسجل الكامل لمركبة أو سائق استخدم سجل المركبات والسائقين.",
          })}
        </p>
      </motion.div>
    </Page>
  );
}
