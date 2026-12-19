"use client";

// Kilometer Tracking: odometer readings drivers submit from the mobile app.
// Since 2026-12-15 every new reading is approved on submit and moves the
// vehicle odometer straight away (one below the odometer is refused with
// READING_BELOW_ODOMETER), so normal readings carry no review tag or action.
// Only older readings still `inReview` can be approved or rejected
// (POST /mileage/:id/approve | /reject, "mileage:review"). A big jump stays as
// an informational badge.

import { useCallback, useState } from "react";
import { AnimatePresence } from "framer-motion";
import { Badge } from "@/components/dashboard/DataTable";
import DataTable from "@/components/dashboard/DataTable";
import { Block, Page, toggleCard } from "@/components/dashboard/ModulePage";
import { FilterBar, Toast } from "@/components/dashboard/RecordTools";
import { ActionButton, ActionDialog, Dialog, Fact, Lightbox, LiveState, Pager, Refreshing, useDebounced } from "@/components/dashboard/live/LiveKit";
import { FileView } from "@/components/dashboard/live/Evidence";
import { api } from "@/lib/api/client";
import { isDirectSrc } from "@/lib/api/files";
import { useApi, useApiPage } from "@/lib/api/hooks";
import { useCan } from "@/lib/api/session";
import type { ApiDriver, ApiMileage, ApiVehicle, MileageStatus } from "@/lib/api/types";
import { downloadCsv, fetchAllPages, type ExportColumn } from "@/lib/export";
import { fmtDate, fmtKm } from "@/lib/fleet-data";
import { useT, type Bi } from "@/lib/translations";

const PAGE_SIZE = 20;
/** A jump bigger than this between two readings deserves a second look. */
const BIG_JUMP = 2000;

/** Tags only for older readings; an approved reading (every new one) shows none. */
const LEGACY_LABEL: Partial<Record<MileageStatus, { label: Bi; tone: "warn" | "neutral" }>> = {
  inReview: { label: { en: "Awaiting review (older)", ar: "بانتظار المراجعة (قديمة)" }, tone: "warn" },
  rejected: { label: { en: "Rejected (earlier)", ar: "مرفوضة (سابقًا)" }, tone: "neutral" },
};

const REASON_MAX = 500;
const isFlagged = (m: ApiMileage) => m.distance < 0 || m.distance > BIG_JUMP;
/** Only older readings still waiting can be decided. One below the odometer can only be rejected. */
const isPending = (m: ApiMileage) => m.status === "inReview";
const canApprove = (m: ApiMileage) => isPending(m) && m.distance >= 0;

function LegacyStatus({ status }: { status: MileageStatus }) {
  const { tx } = useT();
  const s = LEGACY_LABEL[status];
  return s ? <Badge label={tx(s.label)} tone={s.tone} /> : null;
}

type Decision = { m: ApiMileage; kind: "approve" | "reject" };

function DecisionButtons({ m, onDecide, size = "sm" }: { m: ApiMileage; onDecide: (d: Decision) => void; size?: "sm" | "md" }) {
  const { tx } = useT();
  return (
    <span className="flex gap-1.5">
      {canApprove(m) && <ActionButton size={size} tone="good" label={tx({ en: "Approve", ar: "اعتماد" })} onClick={() => onDecide({ m, kind: "approve" })} />}
      <ActionButton size={size} tone="bad" outline label={tx({ en: "Reject", ar: "رفض" })} onClick={() => onDecide({ m, kind: "reject" })} />
    </span>
  );
}

// ---------- Small pieces ----------

function CameraIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 8h3l2-2.5h6L17 8h3v11H4z" />
      <circle cx={12} cy={13} r={3.5} />
    </svg>
  );
}

// Older readings carry a data: URL or a plain URL; newer app builds send a file id
// from the files service (rendered by FileView, which also accepts direct sources).
function Photo({ src, className = "", contain = false, lightbox = false }: { src: string; className?: string; contain?: boolean; lightbox?: boolean }) {
  const { tx } = useT();
  const [failed, setFailed] = useState(false);
  if (!isDirectSrc(src)) return <FileView id={src} size={lightbox ? "lightbox" : contain ? "large" : "thumb"} className={className} />;
  if (failed) {
    return (
      <span className={`flex flex-col items-center justify-center gap-1 bg-neutral-100 text-neutral-400 dark:bg-neutral-800 ${className}`}>
        <CameraIcon size={contain ? 28 : 14} />
        {contain && <span className="text-xs">{tx({ en: "Photo could not be loaded", ar: "تعذر تحميل الصورة" })}</span>}
      </span>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" onError={() => setFailed(true)} className={`${contain ? "object-contain" : "object-cover"} ${className}`} />;
}

function FlagIcon() {
  return (
    <svg width={11} height={11} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 21V4M5 4h11l-2 4 2 4H5" />
    </svg>
  );
}

/** Information only: lower than before (older readings), or an unusually large jump. */
function Flags({ distance }: { distance: number }) {
  const { tx } = useT();
  if (distance >= 0 && distance <= BIG_JUMP) return null;
  const lower = distance < 0;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${
        lower ? "bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300" : "bg-accent-50 text-accent-800 dark:bg-accent-950/50 dark:text-accent-200"
      }`}
    >
      <FlagIcon />
      {lower ? tx({ en: "Lower than before", ar: "أقل من السابق" }) : tx({ en: "Big jump", ar: "قفزة كبيرة" })}
    </span>
  );
}

function Distance({ km }: { km: number }) {
  const { language } = useT();
  const cls = km < 0 ? "text-red-600 dark:text-red-400" : km > BIG_JUMP ? "text-accent-600 dark:text-accent-400" : "";
  return (
    // The sign stays glued to the number in Arabic; the unit follows the page direction like fmtKm.
    <span className={`font-semibold whitespace-nowrap ${cls}`}>
      <bdi dir="ltr">{`${km > 0 ? "+" : ""}${km.toLocaleString("en-US")}`}</bdi> {language === "ar" ? "كم" : "km"}
    </span>
  );
}

function PhotoThumbs({ photos, onOpen }: { photos: string[]; onOpen: () => void }) {
  const { tx } = useT();
  if (photos.length === 0) return <span className="text-neutral-400">-</span>;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
      aria-label={tx({ en: `View ${photos.length} photos`, ar: `عرض ${photos.length} صور` })}
      className="group flex items-center gap-2"
    >
      <span className="block h-9 w-12 shrink-0 overflow-hidden rounded-md border border-neutral-200 shadow-sm transition-transform group-hover:-translate-y-0.5 dark:border-neutral-700">
        <Photo src={photos[0]} className="h-full w-full" />
      </span>
      {photos.length > 1 && <span dir="ltr" className="text-xs font-semibold text-prime-600 group-hover:underline dark:text-prime-400">+{photos.length - 1}</span>}
    </button>
  );
}

/** Detail: big evidence photo with thumbnails, the numbers and the decision. */
function Detail({ m, canReview, onClose, onDecide, onZoom }: { m: ApiMileage; canReview: boolean; onClose: () => void; onDecide: (d: Decision) => void; onZoom: (i: number) => void }) {
  const { tx, language } = useT();
  const [i, setI] = useState(0);
  const photos = m.photos;
  return (
    <Dialog wide title={`${tx({ en: "Kilometer reading", ar: "قراءة العداد" })} ${m.ref}`} onClose={onClose}>
      <div className="space-y-5 overflow-y-auto px-5 py-5">
        {photos.length > 0 ? (
          <div className="space-y-2">
            <button type="button" onClick={() => onZoom(i)} className="block w-full overflow-hidden rounded-xl bg-neutral-100 dark:bg-neutral-800" aria-label={tx({ en: "Enlarge photo", ar: "تكبير الصورة" })}>
              <Photo key={i} src={photos[i]} contain className="h-64 w-full sm:h-96" />
            </button>
            {photos.length > 1 && (
              <div className="flex flex-wrap items-center gap-2">
                {photos.map((p, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setI(idx)}
                    className={`h-12 w-16 overflow-hidden rounded-md border-2 transition-colors ${idx === i ? "border-prime-500" : "border-transparent opacity-70 hover:opacity-100"}`}
                  >
                    <Photo src={p} className="h-full w-full" />
                  </button>
                ))}
                <span dir="ltr" className="ms-auto text-xs text-neutral-500">{i + 1} / {photos.length}</span>
              </div>
            )}
          </div>
        ) : (
          <p className="rounded-xl bg-neutral-50 py-10 text-center text-sm text-neutral-400 dark:bg-neutral-800/60">{tx({ en: "No photos attached", ar: "لا توجد صور مرفقة" })}</p>
        )}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Fact label={tx({ en: "Previous reading", ar: "القراءة السابقة" })}>
            <span>{fmtKm(m.previous, language)}</span>
          </Fact>
          <Fact label={tx({ en: "New reading", ar: "القراءة الجديدة" })}>
            <span className="text-base">{fmtKm(m.reading, language)}</span>
          </Fact>
          <Fact label={tx({ en: "Distance", ar: "المسافة" })}>
            <Distance km={m.distance} />
          </Fact>
          {LEGACY_LABEL[m.status] && (
            <Fact label={tx({ en: "Status", ar: "الحالة" })}>
              <LegacyStatus status={m.status} />
            </Fact>
          )}
          <Fact label={tx({ en: "Driver", ar: "السائق" })}>
            {m.driver ? (
              <>
                {tx(m.driver.name)}
                <span dir="ltr" className="block text-xs font-normal text-neutral-500">{m.driver.employeeNo}</span>
              </>
            ) : (
              "-"
            )}
          </Fact>
          <Fact label={tx({ en: "Vehicle", ar: "المركبة" })}>
            {m.vehicle ? (
              <>
                <span dir="ltr">{m.vehicle.plateNumber}</span>
                <span className="block text-xs font-normal text-neutral-500">{tx(m.vehicle.make)} {tx(m.vehicle.model)}</span>
              </>
            ) : (
              "-"
            )}
          </Fact>
          <Fact label={tx({ en: "Submitted on", ar: "تاريخ الإرسال" })}>{fmtDate(m.date, language)}</Fact>
          {m.status === "rejected" && m.reviewedAt && <Fact label={tx({ en: "Rejected on", ar: "تاريخ الرفض" })}>{fmtDate(m.reviewedAt, language)}</Fact>}
        </div>

        {isFlagged(m) && (
          <p
            className={`rounded-lg px-3 py-2.5 text-sm ${m.distance < 0 ? "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300" : "bg-accent-50 text-accent-800 dark:bg-accent-950/40 dark:text-accent-200"}`}
          >
            {m.distance < 0
              ? tx({
                  en: "This older reading is lower than the previous one, so the odometer cannot move to it. It can only be rejected.",
                  ar: "هذه القراءة القديمة أقل من السابقة، لذا لا يمكن نقل العداد إليها. يمكن رفضها فقط.",
                })
              : tx({
                  en: `For information: this reading is more than ${BIG_JUMP.toLocaleString("en-US")} km above the previous one. You can check it against the photo.`,
                  ar: `للعلم: هذه القراءة أعلى من السابقة بأكثر من ${BIG_JUMP.toLocaleString("en-US")} كم. يمكنك مطابقتها مع الصورة.`,
                })}
          </p>
        )}

        {m.status === "rejected" && m.rejectionReason && (
          <div className="rounded-lg bg-red-50 px-3 py-2.5 text-sm dark:bg-red-950/40">
            <p className="text-xs font-semibold text-red-700 dark:text-red-300">{tx({ en: "Rejected earlier, reason", ar: "رُفضت سابقًا، والسبب" })}</p>
            <p className="mt-0.5 text-red-800 dark:text-red-200">{m.rejectionReason}</p>
          </div>
        )}
      </div>
      {canReview && isPending(m) && (
        <div className="flex justify-end border-t border-neutral-100 px-5 py-4 dark:border-neutral-800">
          <DecisionButtons m={m} onDecide={onDecide} size="md" />
        </div>
      )}
    </Dialog>
  );
}

// ---------- Screen ----------

export default function MileageLive() {
  const { tx, language } = useT();
  const can = useCan();
  const canReview = can("mileage:review");

  const [status, setStatus] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [driverId, setDriverId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const q = useDebounced(search.trim());

  const [detailId, setDetailId] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{ photos: string[]; start: number } | null>(null);
  const [deciding, setDeciding] = useState<Decision | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const query = { status, vehicleId, driverId, from, to, search: q };
  const { items, total, loading, fetching, error, reload } = useApiPage(
    () => api.page<ApiMileage>("/mileage", { ...query, page, pageSize: PAGE_SIZE }),
    JSON.stringify([status, vehicleId, driverId, from, to, q, page]),
  );

  const vehicles = useApi(() => api.page<ApiVehicle>("/vehicles", { pageSize: 100 }), "vehicles");
  const drivers = useApi(() => api.page<ApiDriver>("/drivers", { pageSize: 100 }), "drivers");
  const counts = useApi(
    async () => {
      const [all, a, c] = await Promise.all(([undefined, "inReview", "rejected"] as const).map((s) => api.page<ApiMileage>("/mileage", { ...(s ? { status: s } : {}), pageSize: 1 })));
      return { all: all.total, inReview: a.total, rejected: c.total };
    },
    "counts",
  );
  const reloadCounts = counts.reload;

  const detail = detailId ? (items.find((m) => m.id === detailId) ?? null) : null;
  const closeDetail = useCallback(() => setDetailId(null), []);
  const closeLightbox = useCallback(() => setLightbox(null), []);
  const clearToast = useCallback(() => setToast(null), []);

  // Any filter change goes back to the first page.
  const filter = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(1);
  };

  function done(kind: Decision["kind"], stale: boolean) {
    reload();
    reloadCounts();
    if (stale) return; // keep the dialog open to show the friendly 409 text
    setDeciding(null);
    setDetailId(null);
    setToast(kind === "approve" ? tx({ en: "Reading approved", ar: "تم اعتماد القراءة" }) : tx({ en: "Reading rejected", ar: "تم رفض القراءة" }));
  }
  const vehicleOptions = (vehicles.data?.items ?? []).map((v) => ({ value: v.id, label: `${v.plateNumber} - ${tx(v.make)} ${tx(v.model)}` }));
  const driverOptions = (drivers.data?.items ?? []).map((d) => ({ value: d.id, label: `${tx(d.name)} (${d.employeeNo})` }));

  // Export: every reading for the current filters, dates as yyyy-mm-dd and km as plain numbers.
  const exportColumns: ExportColumn<ApiMileage>[] = [
    { header: { en: "Ref.", ar: "المرجع" }, value: (m) => m.ref },
    { header: { en: "Date", ar: "التاريخ" }, value: (m) => m.date },
    { header: { en: "Driver", ar: "السائق" }, value: (m) => (m.driver ? tx(m.driver.name) : "") },
    { header: { en: "Employee no.", ar: "الرقم الوظيفي" }, value: (m) => m.driver?.employeeNo },
    { header: { en: "Vehicle", ar: "المركبة" }, value: (m) => m.vehicle?.plateNumber },
    { header: { en: "Previous (km)", ar: "السابقة (كم)" }, value: (m) => m.previous },
    { header: { en: "New reading (km)", ar: "الجديدة (كم)" }, value: (m) => m.reading },
    { header: { en: "Distance (km)", ar: "المسافة (كم)" }, value: (m) => m.distance },
    { header: { en: "Photos", ar: "الصور" }, value: (m) => m.photos.length },
    { header: { en: "Flag", ar: "التنبيه" }, value: (m) => (m.distance < 0 ? tx({ en: "Lower than before", ar: "أقل من السابق" }) : m.distance > BIG_JUMP ? tx({ en: "Big jump", ar: "قفزة كبيرة" }) : "") },
    { header: { en: "Status (older readings)", ar: "الحالة (القراءات القديمة)" }, value: (m) => (LEGACY_LABEL[m.status] ? tx(LEGACY_LABEL[m.status]!.label) : "") },
    { header: { en: "Rejection reason (earlier)", ar: "سبب الرفض (سابقًا)" }, value: (m) => m.rejectionReason },
  ];
  const onExport = async () => downloadCsv("kilometer-readings", tx, await fetchAllPages<ApiMileage>("/mileage", query), exportColumns);

  const c = counts.data;
  const num = (n: number | undefined) => (n === undefined ? "-" : n.toLocaleString("en-US"));

  return (
    <Page
      moduleKey="mileage"
      onExport={onExport}
      subtitle={{
        en: "Kilometer readings drivers send from the mobile app, with photo evidence. Each reading is recorded on submit and moves the vehicle odometer. Big jumps are marked for information.",
        ar: "قراءات العداد التي يرسلها السائقون من تطبيق الجوال مع صور الإثبات. تُسجل كل قراءة عند إرسالها وتُحدّث عداد المركبة. تُعلَّم القفزات الكبيرة للعلم.",
      }}
      stats={[
        {
          label: { en: "All readings", ar: "كل القراءات" },
          value: num(c?.all),
          onClick: () => {
            setStatus("");
            setPage(1);
          },
        },
        ...(c && c.inReview > 0
          ? [{ label: { en: "Older, awaiting review", ar: "قديمة بانتظار المراجعة" }, value: num(c.inReview), tone: "warn" as const, ...toggleCard(status, "inReview", filter(setStatus)) }]
          : []),
        ...(c && c.rejected > 0
          ? [{ label: { en: "Rejected earlier", ar: "مرفوضة سابقًا" }, value: num(c.rejected), ...toggleCard(status, "rejected", filter(setStatus)) }]
          : []),
      ]}
    >
      <Block>
        <FilterBar
          search={search}
          onSearch={filter(setSearch)}
          searchPlaceholder={tx({ en: "Search by reference…", ar: "ابحث بالمرجع…" })}
          filters={[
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

      <Block>
        <LiveState loading={loading} error={error} onRetry={reload}>
          <Refreshing on={fetching} />
          <DataTable
            title={tx({ en: "Driver submissions", ar: "قراءات السائقين" })}
            searchable={false}
            empty={
              status === "inReview"
                ? tx({ en: "No older readings waiting for review.", ar: "لا توجد قراءات قديمة بانتظار المراجعة." })
                : status || vehicleId || driverId || from || to || q
                  ? tx({ en: "No readings match these filters.", ar: "لا توجد قراءات مطابقة." })
                  : tx({ en: "No readings yet. Drivers send them from the mobile app.", ar: "لا توجد قراءات بعد. يرسلها السائقون من تطبيق الجوال." })
            }
            headers={[
              tx({ en: "Ref.", ar: "المرجع" }),
              tx({ en: "Date", ar: "التاريخ" }),
              tx({ en: "Driver", ar: "السائق" }),
              tx({ en: "Vehicle", ar: "المركبة" }),
              tx({ en: "Previous", ar: "السابقة" }),
              tx({ en: "New reading", ar: "الجديدة" }),
              tx({ en: "Distance", ar: "المسافة" }),
              tx({ en: "Photos", ar: "الصور" }),
              "",
            ]}
            rows={items.map((m) => ({
              key: m.id,
              // An older reading still waiting stands out.
              tint: isPending(m) ? "blue" : undefined,
              cells: [
                <button key="ref" dir="ltr" onClick={() => setDetailId(m.id)} className="font-semibold text-prime-600 hover:underline dark:text-prime-400">
                  {m.ref}
                </button>,
                fmtDate(m.date, language),
                m.driver ? (
                  <span key="d" className="block">
                    {tx(m.driver.name)}
                    <span dir="ltr" className="block text-xs text-neutral-500">{m.driver.employeeNo}</span>
                  </span>
                ) : (
                  "-"
                ),
                m.vehicle ? (
                  <span key="v" className="block">
                    <span dir="ltr" className="font-medium">{m.vehicle.plateNumber}</span>
                    <span className="block text-xs text-neutral-500">{tx(m.vehicle.make)} {tx(m.vehicle.model)}</span>
                  </span>
                ) : (
                  "-"
                ),
                <span key="p">{fmtKm(m.previous, language)}</span>,
                <span key="r" className="font-bold text-foreground">{fmtKm(m.reading, language)}</span>,
                <span key="dist" className="flex flex-col items-start gap-1">
                  <Distance km={m.distance} />
                  <Flags distance={m.distance} />
                </span>,
                <PhotoThumbs key="ph" photos={m.photos} onOpen={() => setLightbox({ photos: m.photos, start: 0 })} />,
                <span key="a" className="flex flex-col items-start gap-1.5">
                  <LegacyStatus status={m.status} />
                  {canReview && isPending(m) ? (
                    <DecisionButtons m={m} onDecide={setDeciding} />
                  ) : (
                    <button onClick={() => setDetailId(m.id)} className="text-xs font-semibold text-prime-600 hover:underline dark:text-prime-400">
                      {tx({ en: "View", ar: "عرض" })}
                    </button>
                  )}
                </span>,
              ],
            }))}
          />
          <Pager page={page} pageSize={PAGE_SIZE} total={total} onPage={setPage} />
        </LiveState>
      </Block>

      <AnimatePresence>
        {detail && <Detail key="detail" m={detail} canReview={canReview} onClose={closeDetail} onDecide={setDeciding} onZoom={(i) => setLightbox({ photos: detail.photos, start: i })} />}
        {deciding && (
          <ActionDialog
            key={`${deciding.kind}-${deciding.m.id}`}
            title={deciding.kind === "approve" ? tx({ en: "Approve older reading", ar: "اعتماد قراءة قديمة" }) : tx({ en: "Reject older reading", ar: "رفض قراءة قديمة" })}
            summary={
              <>
                <span dir="ltr" className="font-semibold text-foreground">{deciding.m.ref}</span>
                {deciding.m.vehicle && (
                  <>
                    {" - "}
                    <span dir="ltr">{deciding.m.vehicle.plateNumber}</span>
                  </>
                )}
                {" : "}
                <span className="font-semibold text-foreground">{fmtKm(deciding.m.reading, language)}</span>
                {isFlagged(deciding.m) && (
                  <span className="ms-2 align-middle">
                    <Flags distance={deciding.m.distance} />
                  </span>
                )}
              </>
            }
            note={
              deciding.kind === "approve"
                ? tx({
                    en: `This reading was sent before readings were approved on submit. Approving moves the vehicle odometer to ${fmtKm(deciding.m.reading, language)}.`,
                    ar: `أُرسلت هذه القراءة قبل اعتماد القراءات عند الإرسال. ينقل الاعتماد عداد المركبة إلى ${fmtKm(deciding.m.reading, language)}.`,
                  })
                : tx({ en: "A rejection is final. The odometer does not change; the driver can send a new reading.", ar: "الرفض نهائي. لا يتغير العداد، ويمكن للسائق إرسال قراءة جديدة." })
            }
            confirm={deciding.kind === "approve" ? tx({ en: "Approve", ar: "اعتماد" }) : tx({ en: "Reject", ar: "رفض" })}
            tone={deciding.kind === "approve" ? "good" : "bad"}
            text={
              deciding.kind === "reject"
                ? { label: tx({ en: "Reason for rejection", ar: "سبب الرفض" }), hint: tx({ en: "The driver will see this reason in their app.", ar: "سيظهر هذا السبب للسائق في تطبيقه." }), required: true, max: REASON_MAX }
                : undefined
            }
            run={(reason) => (deciding.kind === "approve" ? api.post(`/mileage/${deciding.m.id}/approve`) : api.post(`/mileage/${deciding.m.id}/reject`, { reason }))}
            onClose={() => setDeciding(null)}
            onDone={(_r, stale) => done(deciding.kind, stale)}
          />
        )}
        {lightbox && (
          <Lightbox
            key="lb"
            count={lightbox.photos.length}
            start={lightbox.start}
            onClose={closeLightbox}
            render={(i) => <Photo key={i} src={lightbox.photos[i]} contain lightbox className="max-h-[85vh] w-full max-w-5xl rounded-lg" />}
          />
        )}
      </AnimatePresence>
      <Toast message={toast} onDone={clearToast} />
    </Page>
  );
}
