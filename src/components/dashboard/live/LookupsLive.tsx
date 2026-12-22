"use client";

// Lookups: lists the office maintains for the apps. Today only service types
// (2026-12-20): the optional dropdown on the driver's request screen (oil
// change, tyres, AC...). GET /service-types?includeInactive=true lists them
// all (not paged), POST / PATCH / DELETE need maintenance:manage, and so does
// opening this screen (useCanOpen). DELETE only deactivates: old requests keep
// pointing at the type, so it can be reactivated with PATCH { active: true }.

import { useCallback, useMemo, useState } from "react";
import { AnimatePresence } from "framer-motion";
import DataTable, { Badge } from "@/components/dashboard/DataTable";
import { Block, Page } from "@/components/dashboard/ModulePage";
import { EditButton, Field, FilterBar, RecordModal, TextInput, Toast } from "@/components/dashboard/RecordTools";
import ServiceTypeIcon, { ServiceTypeIconPicker } from "@/components/dashboard/ServiceTypeIcon";
import { ActionButton, ActionDialog, FormError, LiveState, Refreshing, countText, useDebounced } from "@/components/dashboard/live/LiveKit";
import { ApiError, api } from "@/lib/api/client";
import { errorText, fieldErrors } from "@/lib/api/errors";
import { useApi } from "@/lib/api/hooks";
import { useCan } from "@/lib/api/session";
import type { ApiServiceType } from "@/lib/api/types";
import { downloadCsv, type ExportColumn } from "@/lib/export";
import { useT } from "@/lib/translations";

const NAME_MAX = 100;

type Draft = { en: string; ar: string; icon: string | null };
type Modal = { mode: "create" } | { mode: "edit"; item: ApiServiceType } | null;

function ServiceTypeForm({ modal, onClose, onSaved }: { modal: Modal; onClose: () => void; onSaved: (item: ApiServiceType, created: boolean) => void }) {
  const { tx } = useT();
  const editing = modal?.mode === "edit" ? modal.item : null;
  // Mounted with a key per row (see below), so the draft starts from the record.
  const [draft, setDraft] = useState<Draft>(editing ? { en: editing.name.en, ar: editing.name.ar ?? "", icon: editing.icon } : { en: "", ar: "", icon: null });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [nameError, setNameError] = useState<string | null>(null);

  const en = draft.en.trim();
  const ar = draft.ar.trim();
  const valid = en.length > 0 && en.length <= NAME_MAX && ar.length <= NAME_MAX;

  async function save() {
    if (!valid || saving) return;
    setSaving(true);
    setError(null);
    setNameError(null);
    const name = ar ? { en, ar } : { en };
    try {
      if (editing) {
        // Only what changed.
        const patch: Record<string, unknown> = {};
        if (en !== editing.name.en || ar !== (editing.name.ar ?? "")) patch.name = name;
        if (draft.icon !== editing.icon) patch.icon = draft.icon;
        if (Object.keys(patch).length === 0) {
          onClose();
          return;
        }
        onSaved(await api.patch<ApiServiceType>(`/service-types/${editing.id}`, patch), false);
      } else {
        onSaved(await api.post<ApiServiceType>("/service-types", { name, icon: draft.icon }), true);
      }
    } catch (e) {
      if (e instanceof ApiError && e.code === "SERVICE_TYPE_EXISTS") setNameError(errorText(e, tx));
      else {
        const byField = fieldErrors(e);
        const msg = byField["name.en"] ?? byField.name;
        if (msg) setNameError(msg);
      }
      setError(e);
    } finally {
      setSaving(false);
    }
  }

  return (
    <RecordModal
      open={modal !== null}
      title={editing ? tx({ en: "Edit service type", ar: "تعديل نوع الخدمة" }) : tx({ en: "Add service type", ar: "إضافة نوع خدمة" })}
      onClose={saving ? () => {} : onClose}
      onSave={save}
      canSave={valid && !saving}
    >
      <Field label={tx({ en: "Name (English)", ar: "الاسم (إنجليزي)" })}>
        <TextInput dir="ltr" value={draft.en} onChange={(v) => setDraft((d) => ({ ...d, en: v }))} placeholder="Wheel alignment" />
        {nameError && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{nameError}</p>}
        {!nameError && en.length > NAME_MAX && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{tx({ en: `At most ${NAME_MAX} characters`, ar: `${NAME_MAX} حرفًا كحد أقصى` })}</p>}
      </Field>
      <Field label={tx({ en: "Name (Arabic, optional)", ar: "الاسم (عربي، اختياري)" })}>
        <TextInput dir="rtl" value={draft.ar} onChange={(v) => setDraft((d) => ({ ...d, ar: v }))} placeholder="ضبط الزوايا" />
        <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">{tx({ en: "Left empty, the apps show the English name.", ar: "إذا تُرك فارغًا، تعرض التطبيقات الاسم الإنجليزي." })}</p>
      </Field>
      <Field label={tx({ en: "Icon (optional)", ar: "الأيقونة (اختياري)" })} wide>
        <ServiceTypeIconPicker value={draft.icon} onChange={(icon) => setDraft((d) => ({ ...d, icon }))} tx={tx} />
      </Field>
      <FormError error={nameError ? null : error} />
    </RecordModal>
  );
}

export default function LookupsLive() {
  const { tx } = useT();
  const can = useCan();
  const canManage = can("maintenance:manage");

  const [search, setSearch] = useState("");
  const [show, setShow] = useState("");
  const [modal, setModal] = useState<Modal>(null);
  const [toggling, setToggling] = useState<ApiServiceType | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const q = useDebounced(search.trim());

  const list = useApi(() => api.get<ApiServiceType[]>("/service-types", { includeInactive: true, search: q }), JSON.stringify(["service-types", q]));
  const all = useMemo(() => list.data ?? [], [list.data]);
  const items = show === "active" ? all.filter((t) => t.active) : show === "inactive" ? all.filter((t) => !t.active) : all;
  const activeCount = all.filter((t) => t.active).length;
  const clearToast = useCallback(() => setToast(null), []);

  const exportColumns: ExportColumn<ApiServiceType>[] = [
    { header: { en: "Name (English)", ar: "الاسم (إنجليزي)" }, value: (t) => t.name.en },
    { header: { en: "Name (Arabic)", ar: "الاسم (عربي)" }, value: (t) => t.name.ar ?? "" },
    { header: { en: "Icon", ar: "الأيقونة" }, value: (t) => t.icon ?? "" },
    { header: { en: "Status", ar: "الحالة" }, value: (t) => (t.active ? tx({ en: "Active", ar: "نشط" }) : tx({ en: "Inactive", ar: "غير نشط" })) },
  ];
  const onExport = async () => downloadCsv("service-types", tx, items, exportColumns);

  return (
    <Page
      moduleKey="lookups"
      onExport={onExport}
      primaryAction={canManage ? { en: "Add service type", ar: "إضافة نوع خدمة" } : undefined}
      onPrimaryAction={() => setModal({ mode: "create" })}
      subtitle={{
        en: "Service types drivers can pick on a request in the app (oil change, tyres, AC...). Deactivated types leave the dropdown; old requests keep them.",
        ar: "أنواع الخدمات التي يختارها السائق عند تقديم طلب في التطبيق (تغيير الزيت، الإطارات، التكييف...). الأنواع المعطلة تختفي من القائمة وتبقى في الطلبات السابقة.",
      }}
      stats={[
        { label: { en: "Service types", ar: "أنواع الخدمات" }, value: list.loading ? "-" : countText(all.length), tone: "info" },
        { label: { en: "Active", ar: "نشطة" }, value: list.loading ? "-" : countText(activeCount), tone: "good", active: show === "active", onClick: () => setShow(show === "active" ? "" : "active") },
        { label: { en: "Inactive", ar: "معطلة" }, value: list.loading ? "-" : countText(all.length - activeCount), tone: "neutral", active: show === "inactive", onClick: () => setShow(show === "inactive" ? "" : "inactive") },
      ]}
    >
      <Block>
        <FilterBar
          search={search}
          onSearch={setSearch}
          searchPlaceholder={tx({ en: "Search service types (English or Arabic)…", ar: "ابحث في أنواع الخدمات (عربي أو إنجليزي)…" })}
          filters={[
            {
              label: tx({ en: "Active and inactive", ar: "النشطة والمعطلة" }),
              value: show,
              onChange: setShow,
              options: [
                { value: "active", label: tx({ en: "Active only", ar: "النشطة فقط" }) },
                { value: "inactive", label: tx({ en: "Inactive only", ar: "المعطلة فقط" }) },
              ],
            },
          ]}
          shown={items.length}
          total={all.length}
          onClear={() => {
            setSearch("");
            setShow("");
          }}
        />
      </Block>
      <Block>
        <LiveState loading={list.loading} error={list.error && !list.data ? list.error : null} onRetry={list.reload}>
          <Refreshing on={list.fetching} />
          <DataTable
            title={tx({ en: "Service types", ar: "أنواع الخدمات" })}
            searchable={false}
            empty={
              q || show
                ? tx({ en: "No service types match these filters.", ar: "لا توجد أنواع خدمات مطابقة." })
                : tx({ en: "No service types yet. Use Add service type to create one.", ar: "لا توجد أنواع خدمات بعد. استخدم إضافة نوع خدمة لإنشاء واحد." })
            }
            headers={[
              tx({ en: "Icon", ar: "الأيقونة" }),
              tx({ en: "English name", ar: "الاسم الإنجليزي" }),
              tx({ en: "Arabic name", ar: "الاسم العربي" }),
              tx({ en: "Status", ar: "الحالة" }),
              ...(canManage ? [""] : []),
            ]}
            rows={items.map((t) => ({
              key: t.id,
              cells: [
                <span key="i" className={`flex h-9 w-9 items-center justify-center rounded-lg ${t.active ? "bg-prime-50 text-prime-600 dark:bg-prime-950/40 dark:text-prime-300" : "bg-neutral-100 text-neutral-400 dark:bg-neutral-800"}`}>
                  <ServiceTypeIcon icon={t.icon} size={18} />
                </span>,
                <span key="en" dir="ltr" className="font-semibold text-foreground">{t.name.en}</span>,
                t.name.ar ? <span key="ar" dir="rtl">{t.name.ar}</span> : <span key="ar" className="text-neutral-400">{tx({ en: "Not set", ar: "غير محدد" })}</span>,
                <Badge key="s" label={t.active ? tx({ en: "Active", ar: "نشط" }) : tx({ en: "Inactive", ar: "غير نشط" })} tone={t.active ? "good" : "neutral"} />,
                ...(canManage
                  ? [
                      <span key="a" className="flex items-center justify-end gap-1">
                        <EditButton onClick={() => setModal({ mode: "edit", item: t })} label={tx({ en: `Edit ${t.name.en}`, ar: `تعديل ${t.name.ar || t.name.en}` })} />
                        <ActionButton
                          outline
                          tone={t.active ? "bad" : "info"}
                          label={t.active ? tx({ en: "Deactivate", ar: "تعطيل" }) : tx({ en: "Reactivate", ar: "إعادة التفعيل" })}
                          onClick={() => setToggling(t)}
                        />
                      </span>,
                    ]
                  : []),
              ],
            }))}
          />
        </LiveState>
      </Block>

      <ServiceTypeForm
        key={modal?.mode === "edit" ? modal.item.id : (modal?.mode ?? "none")}
        modal={modal}
        onClose={() => setModal(null)}
        onSaved={(_item, created) => {
          setModal(null);
          list.reload();
          setToast(created ? tx({ en: "Service type added", ar: "تمت إضافة نوع الخدمة" }) : tx({ en: "Service type updated", ar: "تم تحديث نوع الخدمة" }));
        }}
      />

      <AnimatePresence>
        {toggling && (
          <ActionDialog
            key="toggle"
            title={toggling.active ? tx({ en: "Deactivate service type", ar: "تعطيل نوع الخدمة" }) : tx({ en: "Reactivate service type", ar: "إعادة تفعيل نوع الخدمة" })}
            summary={<span className="font-semibold text-foreground">{tx(toggling.name)}</span>}
            note={
              toggling.active
                ? tx({ en: "Drivers will no longer see it in the app. Requests that already use it keep it.", ar: "لن يظهر للسائقين في التطبيق بعد الآن. الطلبات التي تستخدمه تحتفظ به." })
                : tx({ en: "Drivers will see it again on the request screen.", ar: "سيظهر للسائقين مرة أخرى في شاشة الطلب." })
            }
            confirm={toggling.active ? tx({ en: "Deactivate", ar: "تعطيل" }) : tx({ en: "Reactivate", ar: "إعادة التفعيل" })}
            tone={toggling.active ? "bad" : "good"}
            run={() => (toggling.active ? api.delete<ApiServiceType>(`/service-types/${toggling.id}`) : api.patch<ApiServiceType>(`/service-types/${toggling.id}`, { active: true }))}
            onClose={() => setToggling(null)}
            onDone={(_r, stale) => {
              list.reload();
              if (stale) return;
              const wasActive = toggling.active;
              setToggling(null);
              setToast(wasActive ? tx({ en: "Service type deactivated", ar: "تم تعطيل نوع الخدمة" }) : tx({ en: "Service type reactivated", ar: "تمت إعادة تفعيل نوع الخدمة" }));
            }}
          />
        )}
      </AnimatePresence>
      <Toast message={toast} onDone={clearToast} />
    </Page>
  );
}
