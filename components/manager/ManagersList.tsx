"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useT } from "@/lib/i18n/LanguageContext";
import { errorMessage } from "@/lib/i18n/labels";
import { api, errorBody } from "@/lib/client/api";
import { qk, useManagers, type ManagerRow } from "@/lib/client/queries";
import { canChangeRole, canEditAccount } from "@/lib/auth/hierarchy";
import type { UserRole } from "@/types/database";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { ErrorState, RefreshBar } from "@/components/QueryState";
import { InfoTip } from "@/components/InfoTip";
import { ZoneCheckboxes } from "@/components/manager/ZoneCheckboxes";

/**
 * The Staff page (owners and admins): admin and supervisor accounts — role, a supervisor's
 * zones, deactivate / reactivate (soft — history is kept). Who may edit whom follows
 * lib/auth/hierarchy.ts: an admin edits supervisors; an owner also admins and roles.
 */
export function ManagersList({ viewerId, viewerRole }: { viewerId: string; viewerRole: UserRole }) {
  const { lang, tr } = useT();
  const queryClient = useQueryClient();
  const managers = useManagers();
  const [target, setTarget] = useState<ManagerRow | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const viewer = { userId: viewerId, role: viewerRole };

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: qk.managers });
    queryClient.invalidateQueries({ queryKey: qk.workers });
  };
  const toggle = useMutation({
    mutationFn: (m: ManagerRow) => api(`/api/owner/managers/${m.id}`, { method: "PATCH", json: { active: !m.active } }),
    onSuccess: (_d, m) => { toast.success(tr(m.active ? "deactivatedManagerToast" : "reactivatedManagerToast")); invalidate(); },
    onError: (err) => toast.error(errorMessage(errorBody(err), lang)),
  });
  const save = useMutation({
    mutationFn: ({ id, ...json }: { id: string; role?: "admin" | "manager"; zoneSides?: string[] }) =>
      api(`/api/owner/managers/${id}`, { method: "PATCH", json }),
    onSuccess: () => { toast.success(tr("savedToast")); setEditing(null); invalidate(); },
    onError: (err) => toast.error(errorMessage(errorBody(err), lang)),
  });

  return (
    <div className="mx-auto max-w-2xl px-4 py-6">
      <div className="mb-6 flex items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-1 text-2xl font-bold text-ink">
            {tr("navManagers")}{managers.data ? ` (${managers.data.length})` : ""}
            <InfoTip label={tr("navManagers")} text={tr("help_staffPage")} />
          </h1>
          <RefreshBar updatedAt={managers.dataUpdatedAt || undefined} fetching={managers.isFetching} onRefresh={() => managers.refetch()} />
        </div>
        <Link
          href="/managers/new"
          className="flex h-11 flex-shrink-0 items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-semibold text-white active:bg-primary-press"
        >
          {tr("addManagerButton")}
        </Link>
      </div>

      {managers.isError && !managers.data && <ErrorState error={managers.error} onRetry={() => managers.refetch()} />}
      {managers.isPending && (
        <div className="space-y-3">{[1, 2].map((i) => <div key={i} className="h-20 animate-pulse rounded-lg bg-surface-alt" />)}</div>
      )}
      {managers.data?.length === 0 && (
        <div className="rounded-lg border border-line bg-surface p-8 text-center text-muted">{tr("noManagersFound")}</div>
      )}

      <ul className="space-y-3">
        {managers.data?.map((m) => {
          const editable = canEditAccount(viewer, { id: m.id, role: m.role, supervisorId: null });
          return (
            <li key={m.id} data-testid="manager-row" className="rounded-lg border border-line bg-surface p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 font-semibold text-ink">
                    {m.displayName}
                    <span data-testid="staff-role" className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                      m.role === "admin" ? "bg-primary-tint text-primary-ink" : "bg-surface-press text-body"
                    }`}>
                      {tr(m.role === "admin" ? "roleAdmin" : "roleSupervisor")}
                    </span>
                  </p>
                  <p className="truncate text-xs text-muted">{m.email}</p>
                  {m.role === "manager" && (
                    <p data-testid="staff-zones" className={`mt-1 text-sm ${m.zoneSides.length ? "text-body" : "font-semibold text-warning-ink"}`}>
                      {m.zoneSides.length ? `📍 ${m.zoneSides.join(" · ")}` : `⚠️ ${tr("staffNoZones")}`}
                    </p>
                  )}
                  {!m.active && (
                    <span className="mt-1 inline-block rounded-full bg-surface-press px-2 py-0.5 text-xs font-semibold text-body">{tr("inactiveBadge")}</span>
                  )}
                </div>
                {editable && (
                  <div className="flex flex-shrink-0 flex-col gap-2 sm:flex-row">
                    <button type="button" onClick={() => setEditing(editing === m.id ? null : m.id)} data-testid="staff-edit"
                      className="min-h-11 rounded-lg border border-line bg-surface-alt px-3 text-xs font-semibold text-body active:bg-surface-press">
                      {tr("editInfoTitle")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setTarget(m)}
                      disabled={toggle.isPending}
                      className={`min-h-11 rounded-lg px-3 text-xs font-semibold disabled:opacity-50 ${
                        m.active ? "border border-warning bg-warning-tint text-warning-ink" : "bg-primary text-white"
                      }`}
                    >
                      {m.active ? tr("deactivateManagerButton") : tr("reactivateManagerButton")}
                    </button>
                  </div>
                )}
              </div>
              {editing === m.id && (
                <StaffEditor
                  row={m}
                  canSetRole={canChangeRole(viewer)}
                  saving={save.isPending}
                  onCancel={() => setEditing(null)}
                  onSave={(change) => save.mutate({ id: m.id, ...change })}
                />
              )}
            </li>
          );
        })}
      </ul>

      <ConfirmDialog
        open={target !== null}
        title={target?.active ? tr("deactivateManagerTitle") : tr("reactivateManagerTitle")}
        message={target ? tr(target.active ? "deactivateManagerMsg" : "reactivateManagerMsg", { name: target.displayName }) : undefined}
        confirmLabel={target?.active ? tr("deactivateManagerButton") : tr("reactivateManagerButton")}
        destructive={target?.active}
        onConfirm={() => { if (target) toggle.mutate(target); setTarget(null); }}
        onCancel={() => setTarget(null)}
      />
    </div>
  );
}

/** Role (owners only) and a supervisor's zones, saved together. */
function StaffEditor({ row, canSetRole, saving, onCancel, onSave }: {
  row: ManagerRow; canSetRole: boolean; saving: boolean;
  onCancel: () => void; onSave: (change: { role?: "admin" | "manager"; zoneSides?: string[] }) => void;
}) {
  const { tr } = useT();
  const [role, setRole] = useState(row.role);
  const [zones, setZones] = useState(row.zoneSides);
  return (
    <div data-testid="staff-editor" className="mt-3 space-y-3 border-t border-line pt-3">
      {canSetRole && (
        <label className="block text-sm font-semibold text-ink">
          {tr("staffRoleLabel")}
          <select value={role} onChange={(e) => setRole(e.target.value as "admin" | "manager")} data-testid="staff-role-select"
            className="mt-1 block h-11 w-full rounded-lg border border-line bg-surface px-3 text-base font-normal">
            <option value="manager">{tr("roleSupervisor")}</option>
            <option value="admin">{tr("roleAdmin")}</option>
          </select>
        </label>
      )}
      {role === "manager" && (
        <div>
          <p className="mb-1 text-sm font-semibold text-ink">{tr("staffZonesLabel")}</p>
          <p className="mb-2 text-xs text-muted">{tr("staffZonesHint")}</p>
          <ZoneCheckboxes value={zones} onChange={setZones} idPrefix={`zones-${row.id}`} />
        </div>
      )}
      <div className="flex gap-2">
        <button type="button" onClick={onCancel}
          className="h-11 flex-1 rounded-lg border border-line bg-surface-alt text-sm font-semibold text-body active:bg-surface-press">
          {tr("cancel")}
        </button>
        <button type="button" disabled={saving} data-testid="staff-save"
          onClick={() => onSave({ ...(canSetRole ? { role } : {}), ...(role === "manager" ? { zoneSides: zones } : {}) })}
          className="h-11 flex-1 rounded-lg bg-primary text-sm font-semibold text-white active:bg-primary-press disabled:opacity-50">
          {tr("saveEditsButton")}
        </button>
      </div>
    </div>
  );
}
