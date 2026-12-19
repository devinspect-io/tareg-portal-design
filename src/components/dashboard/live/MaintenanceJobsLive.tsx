"use client";

// Maintenance: the approved maintenance requests (maintenance, emergency
// repair, tyres, battery), where each one stands, and the next service per
// vehicle. Flow (2026-12-15): the driver requests, the office approves
// (optionally naming the supplier), the workshop does the work outside the
// system, then the office presses "Completed" (POST /approvals/:id/close) with
// the next service km and / or date. That closes the request, creates the
// completed maintenance record and frees the vehicle; the next service feeds
// GET /maintenance/schedule shown at the top. Records can no longer be edited
// or completed on their own (PATCH /maintenance/:id and
// POST /maintenance/:id/complete are gone). Expense claims are left out.
//
// The old work-record screen (live/MaintenanceLive.tsx) is PARKED.

import { useCallback, useMemo, useState } from "react";
import { AnimatePresence } from "framer-motion";
import DataTable, { Badge } from "@/components/dashboard/DataTable";
import { Block, Page, Status, toggleCard } from "@/components/dashboard/ModulePage";
import { FilterBar, Toast } from "@/components/dashboard/RecordTools";
import { CompleteRequestDialog } from "@/components/dashboard/live/CompleteRequest";
import { FileGallery, FileLightbox } from "@/components/dashboard/live/Evidence";
import { SupplierInfo } from "@/components/dashboard/live/SupplierFields";
import {
  APPROVAL_TYPE_LABEL,
  ActionButton,
  Dialog,
  DriverCell,
  Fact,
  LiveState,
  Pager,
  Refreshing,
  VehicleCell,
  countText,
  useDebounced,
  useFleetOptions,
} from "@/components/dashboard/live/LiveKit";
import { api } from "@/lib/api/client";
import { useApi } from "@/lib/api/hooks";
import type { ApiApproval, ApiServiceDue, ApprovalType } from "@/lib/api/types";
import { downloadCsv, fetchAllPages, type ExportColumn } from "@/lib/export";
import { fmtDate, fmtKm, fmtSAR } from "@/lib/fleet-data";
import { useT, type Bi } from "@/lib/translations";

const PAGE_SIZE = 20;
const JOB_TYPES: ApprovalType[] = ["maintenance", "emergencyRepair", "tyres", "battery"];

type JobState = "approved" | "closed";
const JOB_LABEL: Record<JobState, { label: Bi; tone: "info" | "good" }> = {
  approved: { label: { en: "At the supplier", ar: "لدى المورد" }, tone: "info" },
  closed: { label: { en: "Completed", ar: "مكتملة" }, tone: "good" },
};

function JobStatus({ status }: { status: string }) {
  const { tx } = useT();
  const s = JOB_LABEL[status as JobState];
  return s ? <Badge label={tx(s.label)} tone={s.tone} /> : null;
}

function Amount({ value }: { value: number | null }) {
  const { tx, language } = useT();
  return value === null ? <span className="text-neutral-400">{tx({ en: "Not given", ar: "غير محدد" })}</span> : <>{fmtSAR(value, language)}</>;
}

/** "12 days" / "3 days late", and / or km left, whichever the service is due by. */
function Remaining({ s }: { s: ApiServiceDue }) {
  const { tx, language } = useT();
  const parts: string[] = [];
  if (s.daysLeft !== null) parts.push(s.daysLeft < 0 ? tx({ en: `${-s.daysLeft} days late`, ar: `متأخرة ${-s.daysLeft} يوم` }) : tx({ en: `${s.daysLeft} days`, ar: `${s.daysLeft} يوم` }));
  if (s.kmLeft !== null) parts.push(s.kmLeft <= 0 ? tx({ en: `${fmtKm(-s.kmLeft, language)} over`, ar: `تجاوز ${fmtKm(-s.kmLeft, language)}` }) : fmtKm(s.kmLeft, language));
  return <span className={s.status === "overdue" ? "font-semibold text-red-600 dark:text-red-400" : ""}>{parts.join(" · ") || "-"}</span>;
}

function Detail({ a, onClose, onDone, onZoom }: { a: ApiApproval; onClose: () => void; onDone: () => void; onZoom: (i: number) => void }) {
  const { tx, language } = useT();
  const photos = a.photos ?? [];
  return (
    <Dialog wide title={`${tx({ en: "Maintenance", ar: "صيانة" })} ${a.ref}`} onClose={onClose}>
      <div className="space-y-5 overflow-y-auto px-5 py-5">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Fact label={tx({ en: "Status", ar: "الحالة" })}>
            <JobStatus status={a.status} />
          </Fact>
          <Fact label={tx({ en: "Work", ar: "العمل" })}>{tx(APPROVAL_TYPE_LABEL[a.type])}</Fact>
          <Fact label={tx({ en: "Approved amount", ar: "المبلغ المعتمد" })}>
            <span className="text-base">
              <Amount value={a.amount} />
            </span>
          </Fact>
          <Fact label={tx({ en: "Approved on", ar: "تاريخ الاعتماد" })}>{a.approvedAt ? fmtDate(a.approvedAt, language) : "-"}</Fact>
          <Fact label={tx({ en: "Driver", ar: "السائق" })}>
            <DriverCell driver={a.driver} />
          </Fact>
          <Fact label={tx({ en: "Vehicle", ar: "المركبة" })}>
            <VehicleCell vehicle={a.vehicle} />
          </Fact>
          <Fact label={tx({ en: "Supplier", ar: "المورد" })} wide>
            <SupplierInfo supplier={a.supplier} empty={tx({ en: "Not set", ar: "غير محدد" })} />
          </Fact>
          <Fact label={tx({ en: "Driver's note", ar: "ملاحظة السائق" })} wide>
            <span className="font-normal whitespace-pre-line">{a.note}</span>
          </Fact>
          {a.closedAt && <Fact label={tx({ en: "Completed on", ar: "تاريخ الإكمال" })}>{fmtDate(a.closedAt, language)}</Fact>}
        </div>
        {photos.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">{tx({ en: "Photos of what needs the work", ar: "صور ما يحتاج إلى العمل" })}</p>
            <FileGallery ids={photos} empty="" onZoom={onZoom} />
          </div>
        )}
      </div>
      {a.canClose && (
        <div className="flex justify-end border-t border-neutral-100 px-5 py-4 dark:border-neutral-800">
          <ActionButton size="md" tone="good" label={tx({ en: "Completed", ar: "مكتمل" })} onClick={onDone} />
        </div>
      )}
    </Dialog>
  );
}

export default function MaintenanceJobsLive() {
  const { tx, language } = useT();

  const [status, setStatus] = useState<string>("approved");
  const [type, setType] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [driverId, setDriverId] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const q = useDebounced(search.trim());

  const [detail, setDetail] = useState<ApiApproval | null>(null);
  const [closing, setClosing] = useState<ApiApproval | null>(null);
  const [lightbox, setLightbox] = useState<{ ids: string[]; start: number } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  // Next-service table, narrowed by the due cards and the vehicle filter.
  const [due, setDue] = useState("");

  // The API filters by one type and one status at a time, so both job statuses
  // are read in full and expense claims dropped here (a fleet's job list is small).
  const base = { type, vehicleId, driverId, search: q };
  const jobs = useApi(async () => {
    const [approved, closed] = await Promise.all(
      (["approved", "closed"] as const).map((s) => fetchAllPages<ApiApproval>("/approvals", { ...base, status: s })),
    );
    return [...approved, ...closed].filter((a) => JOB_TYPES.includes(a.type));
  }, JSON.stringify(base));

  const schedule = useApi(() => api.get<ApiServiceDue[]>("/maintenance/schedule", { status: due, vehicleId }), `${due}|${vehicleId}`);
  // The schedule is not paged: the unfiltered list is the source of the due counts.
  const scheduleAll = useApi(() => api.get<ApiServiceDue[]>("/maintenance/schedule"), "all");
  const dueCount = (st: string) => (scheduleAll.data ? scheduleAll.data.filter((i) => i.status === st).length : undefined);
  const dueLabel: Record<string, string> = {
    overdue: tx({ en: "Overdue", ar: "متأخرة" }),
    dueSoon: tx({ en: "Due soon", ar: "تستحق قريبًا" }),
    scheduled: tx({ en: "Scheduled", ar: "مجدولة" }),
  };

  const all = useMemo(() => jobs.data ?? [], [jobs.data]);
  const visible = useMemo(() => all.filter((a) => !status || a.status === status), [all, status]);
  const items = visible.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const count = (s: JobState) => (jobs.data ? all.filter((a) => a.status === s).length : undefined);
  const emergencyOpen = jobs.data ? all.filter((a) => a.status === "approved" && a.type === "emergencyRepair").length : undefined;

  const { vehicleOptions, driverOptions } = useFleetOptions();
  const closeDetail = useCallback(() => setDetail(null), []);
  const clearToast = useCallback(() => setToast(null), []);
  const filter = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(1);
  };

  const exportColumns: ExportColumn<ApiApproval>[] = [
    { header: { en: "Ref.", ar: "المرجع" }, value: (a) => a.ref },
    { header: { en: "Requested", ar: "تاريخ الطلب" }, value: (a) => a.date },
    { header: { en: "Approved", ar: "تاريخ الاعتماد" }, value: (a) => a.approvedAt?.slice(0, 10) },
    { header: { en: "Work", ar: "العمل" }, value: (a) => tx(APPROVAL_TYPE_LABEL[a.type]) },
    { header: { en: "Vehicle", ar: "المركبة" }, value: (a) => a.vehicle?.plateNumber },
    { header: { en: "Driver", ar: "السائق" }, value: (a) => (a.driver ? tx(a.driver.name) : "") },
    { header: { en: "Supplier details", ar: "تفاصيل المورد" }, value: (a) => a.supplier?.name },
    { header: { en: "Approved amount (SAR)", ar: "المبلغ المعتمد (ر.س)" }, value: (a) => a.amount },
    { header: { en: "Status", ar: "الحالة" }, value: (a) => (JOB_LABEL[a.status as JobState] ? tx(JOB_LABEL[a.status as JobState].label) : a.status) },
    { header: { en: "Completed on", ar: "تاريخ الإكمال" }, value: (a) => a.closedAt?.slice(0, 10) },
  ];
  const onExport = async () => downloadCsv("maintenance", tx, visible, exportColumns);

  const statusOptions = (["approved", "closed"] as const).map((s) => ({ value: s, label: tx(JOB_LABEL[s].label) }));
  const typeOptions = JOB_TYPES.map((t) => ({ value: t, label: tx(APPROVAL_TYPE_LABEL[t]) }));
  const filtered = Boolean(type || vehicleId || driverId || q);

  return (
    <Page
      moduleKey="maintenance"
      onExport={onExport}
      subtitle={{
        en: "Approved maintenance requests, the supplier each driver was sent to, and the next service per vehicle. Press Completed once the work is finished and set the next service.",
        ar: "طلبات الصيانة المعتمدة والمورد الذي وُجّه إليه كل سائق والصيانة القادمة لكل مركبة. اضغط مكتمل عند انتهاء العمل وحدد الصيانة القادمة.",
      }}
      stats={[
        { label: { en: "Service overdue", ar: "صيانة متأخرة" }, value: countText(dueCount("overdue")), tone: "bad", ...toggleCard(due, "overdue", setDue) },
        { label: { en: "Service due soon", ar: "صيانة تستحق قريبًا" }, value: countText(dueCount("dueSoon")), tone: "warn", ...toggleCard(due, "dueSoon", setDue) },
        { label: JOB_LABEL.approved.label, value: countText(count("approved")), tone: "info", ...toggleCard(status, "approved", filter(setStatus)) },
        { label: { en: "Emergency, open", ar: "طارئة مفتوحة" }, value: countText(emergencyOpen), tone: "bad", ...toggleCard(type, "emergencyRepair", filter(setType)) },
      ]}
    >
      <Block>
        <LiveState loading={schedule.loading} error={schedule.error} onRetry={schedule.reload}>
          <Refreshing on={schedule.fetching && !schedule.loading} />
          <DataTable
            title={tx({ en: "Next service per vehicle", ar: "الصيانة القادمة لكل مركبة" })}
            searchable={false}
            filter={due ? { label: dueLabel[due], onClear: () => setDue("") } : undefined}
            empty={
              due
                ? tx({ en: "No vehicles in this group.", ar: "لا توجد مركبات في هذه الفئة." })
                : tx({ en: "No next service set yet. It is set when a job is marked Completed.", ar: "لا توجد صيانة قادمة محددة بعد. تُحدد عند تسجيل المهمة كمكتملة." })
            }
            headers={[
              tx({ en: "Vehicle", ar: "المركبة" }),
              tx({ en: "Last service", ar: "آخر صيانة" }),
              tx({ en: "Due date", ar: "تاريخ الاستحقاق" }),
              tx({ en: "Due at", ar: "عند العداد" }),
              tx({ en: "Odometer now", ar: "العداد الحالي" }),
              tx({ en: "Remaining", ar: "المتبقي" }),
              tx({ en: "Status", ar: "الحالة" }),
            ]}
            rows={(schedule.data ?? []).map((d) => ({
              key: `due-${d.vehicleId}`,
              tint: d.status === "overdue" ? "red" : undefined,
              cells: [
                <VehicleCell key="v" vehicle={d.vehicle} />,
                <span key="t" className="min-w-40 whitespace-normal">{d.task}</span>,
                d.dueDate ? fmtDate(d.dueDate, language) : "-",
                d.dueKm === null ? "-" : fmtKm(d.dueKm, language),
                fmtKm(d.currentKm, language),
                <Remaining key="r" s={d} />,
                <Status key="s" code={d.status} />,
              ],
            }))}
          />
        </LiveState>
      </Block>

      <Block>
        <FilterBar
          search={search}
          onSearch={filter(setSearch)}
          searchPlaceholder={tx({ en: "Search by reference or note…", ar: "ابحث بالمرجع أو الملاحظة…" })}
          filters={[
            { label: tx({ en: "All statuses", ar: "كل الحالات" }), value: status, onChange: filter(setStatus), options: statusOptions },
            { label: tx({ en: "All work types", ar: "كل أنواع العمل" }), value: type, onChange: filter(setType), options: typeOptions },
            { label: tx({ en: "All vehicles", ar: "كل المركبات" }), value: vehicleId, onChange: filter(setVehicleId), options: vehicleOptions },
            { label: tx({ en: "All drivers", ar: "كل السائقين" }), value: driverId, onChange: filter(setDriverId), options: driverOptions },
          ]}
          shown={items.length}
          total={visible.length}
          onClear={() => {
            setStatus("");
            setType("");
            setVehicleId("");
            setDriverId("");
            setSearch("");
            setPage(1);
          }}
        />
      </Block>

      <Block>
        <LiveState loading={jobs.loading} error={jobs.error} onRetry={jobs.reload}>
          <Refreshing on={jobs.fetching && !jobs.loading} />
          <DataTable
            title={tx({ en: "Maintenance jobs", ar: "مهام الصيانة" })}
            searchable={false}
            empty={
              filtered || status === "closed"
                ? tx({ en: "No maintenance jobs match these filters.", ar: "لا توجد مهام صيانة مطابقة." })
                : tx({ en: "No vehicles at a supplier right now. Jobs appear here once a request is approved.", ar: "لا توجد مركبات لدى المورد حاليًا. تظهر المهام هنا بعد اعتماد الطلب." })
            }
            headers={[
              tx({ en: "Ref.", ar: "المرجع" }),
              tx({ en: "Approved", ar: "الاعتماد" }),
              tx({ en: "Work", ar: "العمل" }),
              tx({ en: "Vehicle", ar: "المركبة" }),
              tx({ en: "Driver", ar: "السائق" }),
              tx({ en: "Supplier", ar: "المورد" }),
              tx({ en: "Amount", ar: "المبلغ" }),
              tx({ en: "Status", ar: "الحالة" }),
              "",
            ]}
            rows={items.map((a) => ({
              key: a.id,
              tint: a.status === "approved" && a.type === "emergencyRepair" ? "red" : undefined,
              cells: [
                <button key="ref" dir="ltr" onClick={() => setDetail(a)} className="font-semibold text-prime-600 hover:underline dark:text-prime-400">
                  {a.ref}
                </button>,
                a.approvedAt ? fmtDate(a.approvedAt, language) : fmtDate(a.date, language),
                <span key="w" className="block min-w-36 whitespace-normal">
                  <span className="font-medium text-foreground">{tx(APPROVAL_TYPE_LABEL[a.type])}</span>
                  <span className="line-clamp-1 block text-xs text-neutral-500">{a.note}</span>
                </span>,
                <VehicleCell key="v" vehicle={a.vehicle} />,
                <DriverCell key="d" driver={a.driver} />,
                <SupplierInfo key="dst" supplier={a.supplier} />,
                <span key="am" className="font-semibold text-foreground">
                  <Amount value={a.amount} />
                </span>,
                <JobStatus key="s" status={a.status} />,
                a.canClose ? (
                  <ActionButton key="a" tone="good" label={tx({ en: "Completed", ar: "مكتمل" })} onClick={() => setClosing(a)} />
                ) : (
                  <button key="o" onClick={() => setDetail(a)} className="text-xs font-semibold text-prime-600 hover:underline dark:text-prime-400">
                    {tx({ en: "View", ar: "عرض" })}
                  </button>
                ),
              ],
            }))}
          />
          <Pager page={page} pageSize={PAGE_SIZE} total={visible.length} onPage={setPage} />
        </LiveState>
      </Block>

      <AnimatePresence>
        {detail && <Detail key="detail" a={detail} onClose={closeDetail} onDone={() => setClosing(detail)} onZoom={(i) => setLightbox({ ids: detail.photos ?? [], start: i })} />}
        {lightbox && <FileLightbox key="lb" ids={lightbox.ids} start={lightbox.start} onClose={() => setLightbox(null)} />}
        {closing && (
          <CompleteRequestDialog
            key={`close-${closing.id}`}
            a={closing}
            onClose={() => setClosing(null)}
            onDone={(result, stale) => {
              jobs.reload();
              schedule.reload();
              scheduleAll.reload();
              if (stale) {
                setDetail(null);
                return;
              }
              setClosing(null);
              if (result && detail?.id === result.id) setDetail(result);
              setToast(tx({ en: "Maintenance completed", ar: "تم تسجيل الصيانة كمكتملة" }));
            }}
          />
        )}
      </AnimatePresence>
      <Toast message={toast} onDone={clearToast} />
    </Page>
  );
}
