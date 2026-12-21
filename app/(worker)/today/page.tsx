"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { t } from "@/lib/i18n/t";
import { useT } from "@/lib/i18n/LanguageContext";
import { errorMessage } from "@/lib/i18n/labels";
import { api, errorBody } from "@/lib/client/api";
import { invalidateSprayedTrees, qk, useToday, useZoneSprays, type Today, type TodayTodo, type ZoneSprayRow } from "@/lib/client/queries";
import { zoneKey } from "@/lib/treeId";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { formatDateTime } from "@/lib/time";
import { WorkerHeader } from "@/components/worker/WorkerHeader";
import { TreeIdForm } from "@/components/worker/TreeIdForm";
import { useOpenTree } from "@/lib/client/useOpenTree";
import { DueLabel } from "@/components/worker/CaseTodoLink";
import { PlanDueLabel } from "@/components/worker/PlanTodoLink";
import type { GrowthNudgeTree, TodayPlanTree } from "@/types/database";
import { RIBBON_SWATCH } from "@/lib/ribbons";
import { stageLabel } from "@/lib/growth";
import { sprayKindIcon, sprayKindsOf } from "@/lib/zoneSprayKinds";
import { todayBkk, bkkDate } from "@/lib/time";
import { ErrorState } from "@/components/QueryState";
import { getWorkingTree, setWorkingTree } from "@/lib/client/workingTree";
import { groupByTree, type TreeGroup } from "@/lib/derived/todayGroups";

/**
 * Worker home. Scanning stays the main action (every tree task starts with a scan); below
 * it, today's work: what a manager assigned to me, today's zone watering, and problem trees
 * with a treatment or check due. Tapping a to-do opens that tree's page directly — no scan
 * needed (owner's ruling, Dec 2026; presence then rests on the at-the-farm GPS check).
 */
export default function TodayPage() {
  const { tr } = useT();
  const today = useToday();
  const { openTree, checking } = useOpenTree();
  const data = today.data;
  const assigned = data ? data.todos.filter((td) => td.assignedToMe) : [];
  const others = data ? data.todos.filter((td) => !td.assignedToMe) : [];
  // The tree this tab was last working on (read after mount: sessionStorage isn't there on
  // the server). It goes to the top while it still has work, so going back after treating
  // one of its problems lands on the next one (farm report, Dec 2026: AL4-14, 4 problems).
  const [working, setWorking] = useState<string | null>(null);
  useEffect(() => { setWorking(getWorkingTree()?.treeId ?? null); }, []);
  const treeGroups = groupByTree(others, working);

  return (
    <div className="flex min-h-dvh flex-col">
      <WorkerHeader variant="home" />
      <main className="mx-auto w-full max-w-md flex-1 space-y-6 px-4 py-6">
        <Link
          href="/scan"
          className="flex h-20 w-full items-center justify-center gap-3 rounded-lg bg-primary text-xl font-bold text-white active:bg-primary-press"
        >
          <span aria-hidden>📷</span>{tr("scanTreeButton")}
        </Link>

        {/* Supervisors asked for this here: one step less than /scan when the label won't scan. */}
        <TreeIdForm onSubmit={(id) => openTree(id, new Date().toISOString())} checking={checking} />

        {data?.staff && (
          // A supervisor/owner doing field work: the way back to their own screens.
          <Link href="/dashboard" className="flex h-15 items-center justify-center gap-2 rounded-lg border-2 border-primary bg-surface text-base font-semibold text-primary-ink active:bg-primary-tint">
            <span aria-hidden>📊</span>{tr("supervisorDashboardLink")}
          </Link>
        )}

        {today.isPending && (
          <div aria-busy className="space-y-3">{[1, 2, 3].map((i) => <div key={i} className="h-16 animate-pulse rounded-lg bg-surface-alt" />)}</div>
        )}
        {today.isError && <ErrorState error={today.error} onRetry={() => today.refetch()} />}

        {data && (
          <>
            {(assigned.length > 0 || data.watering.some((w) => w.assignedToMe && !w.done)) && (
              <Section title={tr("todayAssignedTitle")}>
                {data.watering.filter((w) => w.assignedToMe && !w.done).map((w) => <WateringRow key={w.todo_key} row={w} />)}
                {assigned.map((td) => <ProblemTodoRow key={td.todo_key} todo={td} />)}
              </Section>
            )}

            <Section title={tr("todayWateringTitle")}>
              {data.watering.filter((w) => !(w.assignedToMe && !w.done)).map((w) => <WateringRow key={w.todo_key} row={w} />)}
              {data.watering.length === 0 && <p className="text-base text-muted">—</p>}
            </Section>

            <Section title={tr("zoneSprayTitle")}>
              {data.watering.map((w) => <ZoneSprayZoneRow key={w.todo_key} zone={w.zone} side={w.side} trees={w.trees} />)}
              <RecentZoneSprays />
            </Section>

            <Section title={tr("todayProblemsTitle")}>
              {treeGroups.map((g) => <TreeTodosRow key={g.treeId} group={g} pinned={g.treeId === working} />)}
              {others.length === 0 && <p className="text-base text-muted">✓ {tr("todayNoProblemTodos")}</p>}
            </Section>

            {data.planTrees.length > 0 && (
              <Section title={`${tr("todayPlanTitle")} (${data.planTreesTotal})`}>
                {data.planTrees.map((row) => <PlanTreeRow key={row.tree_id} row={row} />)}
              </Section>
            )}

            {data.growthTrees.length > 0 && (
              // The bloom → harvest guide's nudges (041): trees whose likely stage is past the
              // last one recorded. A hint to go and look — never overdue, never red.
              <Section title={`${tr("goCheckTitle")} (${data.growthTreesTotal})`}>
                <p className="text-sm text-muted">{tr("goCheckHint")}</p>
                {data.growthTrees.map((row) => <GrowthTreeRow key={row.tree_id} row={row} stages={data.stages} />)}
              </Section>
            )}
          </>
        )}

        <Link
          href="/my-logs"
          className="flex h-15 items-center justify-center gap-2 rounded-lg border border-line bg-surface text-base font-semibold text-body active:bg-surface-alt"
        >
          <span aria-hidden>📋</span>{tr("myLogsNavLabel")}
        </Link>
      </main>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 text-base font-semibold text-body">{title}</h2>
      <div className="space-y-2">{children}</div>
    </section>
  );
}

/** A problem tree with work due: which tree, what to do, when. Tapping opens the tree. */
function ProblemTodoRow({ todo }: { todo: TodayTodo }) {
  const { lang, tr } = useT();
  return (
    <Link
      href={`/tree/${todo.tree_id}`}
      onClick={() => setWorkingTree({ treeId: todo.tree_id, fromToday: true })}
      data-testid="today-problem-todo"
      className={`flex min-h-15 items-start gap-3 rounded-lg border px-4 py-3 active:bg-surface-alt ${
        todo.overdue ? "border-warning bg-warning-tint" : "border-line bg-surface"
      }`}
    >
      <span aria-hidden className="text-2xl">{todo.kind === "treat" ? "💊" : "🔍"}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-lg font-bold text-ink">
          {todo.tree_id} · {todo.problem.icon} {t({ th: todo.problem.name_th, my: todo.problem.name_my, en: todo.problem.name_en }, lang)}
        </span>
        <span className="block text-base text-body">
          {tr(todo.kind === "treat" ? "todoTreat" : "todoCheck")}: {t({ th: todo.action_th, my: todo.action_my, en: todo.action_en }, lang)}
        </span>
        <span className="mt-1 flex flex-wrap gap-x-3 text-sm">
          <DueLabel todo={todo} />
          {todo.problem.severity && <span className="text-warning-ink">{tr("severityLevel", { n: todo.problem.severity })}</span>}
          {todo.assignedToMe && <span className="font-semibold text-status-ink">👤 {tr("todoAssignedToYou")}</span>}
        </span>
        <span className="mt-1 block text-sm text-muted">👉 {tr("openTreeTodo", { tree: todo.tree_id })}</span>
      </span>
    </Link>
  );
}

/** A problem tree with work due: every problem's next step on it. Tapping opens the tree. */
function TreeTodosRow({ group: g, pinned }: { group: TreeGroup<TodayTodo>; pinned: boolean }) {
  const { lang, tr } = useT();
  return (
    <Link
      href={`/tree/${g.treeId}`}
      onClick={() => setWorkingTree({ treeId: g.treeId, fromToday: true })}
      data-testid="today-problem-tree"
      data-pinned={pinned || undefined}
      className={`block min-h-15 rounded-lg px-4 py-3 active:bg-surface-alt ${
        pinned ? "border-2 border-primary" : "border"
      } ${g.overdue ? `${pinned ? "" : "border-warning "}bg-warning-tint` : `${pinned ? "" : "border-line "}bg-surface`}`}
    >
      {pinned && <span className="mb-1 block text-sm font-bold text-primary-ink">▶ {tr("todayContinueTree")}</span>}
      <span className="flex flex-wrap items-baseline gap-x-3">
        <span className="text-lg font-bold text-ink">🌳 {g.treeId}</span>
        {g.todos.length > 1 && <span className="text-sm font-semibold text-body">{tr("todayTreeTodoCount", { n: g.todos.length })}</span>}
        {g.severity && <span className="text-sm text-warning-ink">{tr("severityLevel", { n: g.severity })}</span>}
        {g.todos.some((td) => td.unclaimed) && (
          <span className="text-sm font-semibold text-warning-ink" data-testid="today-unclaimed">{tr("todayUnclaimedTag")}</span>
        )}
      </span>
      <ul className="mt-1 space-y-1">
        {g.todos.map((td) => (
          <li key={td.todo_key} className="flex items-start gap-2">
            <span aria-hidden className="text-xl">{td.kind === "treat" ? "💊" : "🔍"}</span>
            <span className="min-w-0 flex-1">
              <span className="block text-base font-semibold text-ink">
                {td.problem.icon} {t({ th: td.problem.name_th, my: td.problem.name_my, en: td.problem.name_en }, lang)}
              </span>
              <span className="block text-sm text-body">
                {tr(td.kind === "treat" ? "todoTreat" : "todoCheck")}: {t({ th: td.action_th, my: td.action_my, en: td.action_en }, lang)}
              </span>
              <span className="text-sm"><DueLabel todo={td} /></span>
            </span>
          </li>
        ))}
      </ul>
      <span className="mt-1 block text-sm text-muted">👉 {tr("openTreeTodo", { tree: g.treeId })}</span>
    </Link>
  );
}

/** A tree on a care plan with a step open: the most urgent step, how many more. Opens the tree. */
function PlanTreeRow({ row }: { row: TodayPlanTree }) {
  const { lang, tr } = useT();
  const td = row.top;
  return (
    <Link
      // A "gone" waiting for confirmation (shown to supervisors only) is confirmed on the
      // supervisor tree page; everything else opens the worker tree page.
      href={td.awaiting_confirmation ? `/trees/${row.tree_id}` : `/tree/${row.tree_id}`}
      onClick={() => setWorkingTree({ treeId: row.tree_id, fromToday: true })}
      data-testid="today-plan-todo"
      className={`flex min-h-15 items-start gap-3 rounded-lg border px-4 py-3 active:bg-surface-alt ${
        row.overdue ? "border-warning bg-warning-tint" : "border-line bg-surface"
      }`}
    >
      <span aria-hidden className="text-2xl">🗓️</span>
      <span className="min-w-0 flex-1">
        <span className="block text-lg font-bold text-ink">{row.tree_id}</span>
        <span className="block text-base text-body">{td.step_id} · {t({ th: td.title_th, my: td.title_my, en: td.title_en }, lang)}</span>
        <span className="mt-1 flex flex-wrap gap-x-3 text-sm">
          <PlanDueLabel todo={td} />
          {td.repeat_days && td.repeat_round > 0 && !td.awaiting_confirmation && (
            <span className="font-semibold text-caution-ink">🔁 {tr("planRepeatRound", { n: td.repeat_round + 1, days: td.repeat_days })}</span>
          )}
          {row.more > 0 && <span className="text-muted">{tr("todayPlanMore", { n: row.more })}</span>}
        </span>
        <span className="mt-1 block text-sm text-muted">👉 {tr("openTreeTodo", { tree: row.tree_id })}</span>
      </span>
    </Link>
  );
}

/** One tree to go and look at (041): the whole tree's likely stage, or each ribbon group's. */
function GrowthTreeRow({ row, stages }: { row: GrowthNudgeTree; stages: Today["stages"] }) {
  const { lang, tr } = useT();
  return (
    <Link
      href={`/tree/${row.tree_id}`}
      onClick={() => setWorkingTree({ treeId: row.tree_id, fromToday: true })}
      data-testid="today-growth-tree"
      className="flex min-h-15 items-start gap-3 rounded-lg border border-line bg-surface px-4 py-3 active:bg-surface-alt"
    >
      <span aria-hidden className="text-2xl">🌸</span>
      <span className="min-w-0 flex-1">
        <span className="block text-lg font-bold text-ink">{row.tree_id}</span>
        {row.items.map((it) => (
          <span key={it.set_id ?? "tree"} className="mt-0.5 flex items-center gap-2 text-base text-body">
            {it.color && <span aria-hidden className={`h-3 w-3 flex-shrink-0 rounded-full border border-line ${RIBBON_SWATCH[it.color] ?? "bg-ribbon-white"}`} />}
            {tr("guideProbably", { stage: stageLabel(stages, it.expected_stage_id, lang) })}
          </span>
        ))}
        <span className="mt-1 block text-sm text-muted">👉 {tr("openTreeTodo", { tree: row.tree_id })}</span>
      </span>
    </Link>
  );
}

/** Today's watering for one zone side: done (by whom), or a one-tap form to log it. */
function WateringRow({ row }: { row: Today["watering"][number] }) {
  const { lang, tr } = useT();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [minutes, setMinutes] = useState(30);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmUndo, setConfirmUndo] = useState(false);
  const label = zoneKey(row.zone, row.side);

  async function undo() {
    setConfirmUndo(false);
    setSaving(true);
    try {
      await api("/api/zone-routines", { method: "DELETE", json: { zone: row.zone, side: row.side, routine: "watering" } });
      toast.success(tr("wateringUndoneToast", { zone: label }));
    } catch (err) {
      toast.error(errorMessage(errorBody(err), lang), { duration: 6000 });
    } finally {
      setSaving(false);
      queryClient.invalidateQueries({ queryKey: qk.today });
    }
  }

  async function save() {
    setSaving(true);
    try {
      await api("/api/zone-routines", {
        method: "POST",
        json: { zone: row.zone, side: row.side, routine: "watering", durationMinutes: minutes, note: note.trim() || null },
      });
      toast.success(tr("wateringSavedToast", { zone: label }));
      setOpen(false);
    } catch (err) {
      toast.error(errorMessage(errorBody(err), lang), { duration: 6000 });
    } finally {
      setSaving(false);
      queryClient.invalidateQueries({ queryKey: qk.today });
    }
  }

  return (
    <div data-testid={`watering-${label}`} className={`rounded-lg border p-4 ${row.done ? "border-line bg-surface-alt" : "border-line bg-surface"}`}>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-lg font-bold text-ink">💧 {tr("zoneLabel")} {label}</p>
          <p className="text-sm text-muted">
            {row.done
              ? `✓ ${tr("wateringDoneBy", { name: row.done_by_name ?? "—", min: row.duration_minutes ?? "—" })} · ${row.done_at ? formatDateTime(row.done_at, lang) : ""}`
              : tr("treeCount", { n: row.trees })}
          </p>
          {row.assignedToMe && !row.done && <p className="text-sm font-semibold text-status-ink">👤 {tr("todoAssignedToYou")}</p>}
        </div>
        {row.done && row.canUndo && (
          <button type="button" disabled={saving} onClick={() => setConfirmUndo(true)}
            className="min-h-15 flex-shrink-0 rounded-lg border border-line bg-surface px-4 text-base font-semibold text-body active:bg-surface-alt">
            ↩ {tr("undoWateringButton")}
          </button>
        )}
        {!row.done && !open && (
          <button type="button" onClick={() => setOpen(true)} className="min-h-15 flex-shrink-0 rounded-lg bg-primary px-4 text-base font-semibold text-white active:bg-primary-press">
            {tr("logWateringButton")}
          </button>
        )}
      </div>

      <ConfirmDialog
        open={confirmUndo}
        title={tr("undoWateringTitle", { zone: label })}
        confirmLabel={tr("undoWateringButton")}
        destructive
        onConfirm={undo}
        onCancel={() => setConfirmUndo(false)}
      />

      {row.reduce_water_trees.length > 0 && (
        <p className="mt-2 rounded-lg bg-caution-tint p-2 text-sm text-caution-ink">
          ⚠️ {tr("reduceWaterTrees", { trees: row.reduce_water_trees.join(", ") })}
        </p>
      )}

      {open && (
        <div className="mt-3 space-y-3 border-t border-line pt-3">
          <label className="block">
            <span className="mb-1 block text-base font-semibold text-body">⏱️ {tr("wateringMinutesLabel")}</span>
            <div className="flex items-center gap-2">
              {[15, 30, 45, 60].map((m) => (
                <button key={m} type="button" aria-pressed={minutes === m} onClick={() => setMinutes(m)}
                  className={`min-h-15 flex-1 rounded-lg text-lg font-semibold ${minutes === m ? "bg-primary text-white" : "bg-surface-alt text-body"}`}>
                  {m}
                </button>
              ))}
            </div>
          </label>
          <label className="block">
            <span className="mb-1 block text-base font-semibold text-body">📝 {tr("wateringNoteLabel")}</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500}
              placeholder={tr("wateringNotePlaceholder")}
              className="h-12 w-full rounded-lg border border-line bg-surface px-3 text-base text-ink focus:border-primary focus:outline-none" />
          </label>
          <div className="flex gap-2">
            <button type="button" onClick={() => setOpen(false)} className="min-h-15 flex-1 rounded-lg border border-line text-base font-semibold text-body">
              {tr("cancel")}
            </button>
            <button type="button" disabled={saving} onClick={save} className="min-h-15 flex-[2] rounded-lg bg-primary text-base font-semibold text-white disabled:bg-surface-press">
              {saving ? tr("submitting") : tr("saveWateringButton")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * One zone's spray row (farm request: "like watering"): "Spray" opens the farm's 8 spray
 * kinds; a kind opens the short form for this zone. Today's sprays here are listed under it.
 */
function ZoneSprayZoneRow({ zone, side, trees }: { zone: string; side: string; trees: number }) {
  const { tr } = useT();
  const sprays = useZoneSprays();
  const label = zoneKey(zone, side);
  const today = todayBkk();
  const todays = (sprays.data ?? []).filter((s) => !s.voided_at && s.zone === zone && s.side === side
    && bkkDate(s.sprayed_at) === today);
  return (
    <div data-testid={`zone-spray-${label}`} className="rounded-lg border border-line bg-surface p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-lg font-bold text-ink">🚿 {tr("zoneLabel")} {label}</p>
          <p className="text-sm text-muted">
            {todays.length > 0
              ? `✓ ${tr("zoneSprayTodayLine", { kinds: todays.flatMap(sprayKindsOf).map((k) => `${sprayKindIcon(k)} ${tr(`sprayKind_${k}` as "sprayKind_hormone")}`).join(", ") })}`
              : tr("treeCount", { n: trees })}
          </p>
        </div>
        {/* Straight to the form: its kinds can be ticked several at once (032). */}
        <Link href={`/zone-spray?zone=${encodeURIComponent(label)}`}
          className="flex min-h-15 flex-shrink-0 items-center rounded-lg bg-primary px-5 text-base font-semibold text-white active:bg-primary-press">
          {tr("zoneSprayLogButton")}
        </Link>
      </div>
    </div>
  );
}

/** The last 3 days' zone sprays (031): where, what for, who — with undo for whoever may. */
function RecentZoneSprays() {
  const { lang, tr } = useT();
  const sprays = useZoneSprays();
  const recent = (sprays.data ?? []).filter((s) => Date.now() - Date.parse(s.sprayed_at) < 3 * 86_400_000).slice(0, 5);
  if (recent.length === 0) return null;
  return (
    <div className="space-y-2" data-testid="recent-zone-sprays">
      <p className="text-sm font-semibold text-muted">{tr("zoneSprayRecent")}</p>
      {recent.map((s) => <ZoneSprayItem key={s.spray_id} spray={s} lang={lang} />)}
    </div>
  );
}

function ZoneSprayItem({ spray: s, lang }: { spray: ZoneSprayRow; lang: Parameters<typeof formatDateTime>[1] }) {
  const { tr } = useT();
  const queryClient = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  async function undo() {
    setConfirm(false);
    setBusy(true);
    try {
      await api(`/api/zone-sprays/${s.spray_id}`, { method: "DELETE" });
      toast.success(tr("zoneSprayUndone"));
      invalidateSprayedTrees(queryClient);
    } catch (err) {
      toast.error(errorMessage(errorBody(err), lang));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={`rounded-lg border border-line bg-surface px-4 py-3 ${s.voided_at ? "opacity-60" : ""}`} data-testid="zone-spray-item">
      <p className="text-base font-semibold text-ink">
        {sprayKindIcon(sprayKindsOf(s)[0])} {s.whole_zone
          ? tr("zoneSprayWhole", { zone: zoneKey(s.zone, s.side) })
          : tr("zoneSprayRowsLabel", { zone: zoneKey(s.zone, s.side), from: s.row_from, to: s.row_to })}
        {sprayKindsOf(s).length > 0 && ` · ${sprayKindsOf(s).map((k) => tr(`sprayKind_${k}` as "sprayKind_hormone")).join(", ")}`}
        {s.voided_at && <span className="ml-2 text-sm text-muted">({tr("zoneSprayVoided")})</span>}
      </p>
      <p className="text-sm text-muted">{formatDateTime(s.sprayed_at, lang)} · {s.worker_name}{s.note ? ` · ${s.note}` : ""}</p>
      {s.canUndo && (
        <button type="button" disabled={busy} onClick={() => setConfirm(true)}
          className="mt-2 min-h-11 rounded-lg border border-line px-3 text-sm font-semibold text-warning-ink">
          ↩ {tr("zoneSprayUndo")}
        </button>
      )}
      <ConfirmDialog open={confirm} title={tr("zoneSprayUndo")} message={tr("zoneSprayUndoConfirm")} confirmLabel={tr("zoneSprayUndo")}
        destructive onConfirm={undo} onCancel={() => setConfirm(false)} />
    </div>
  );
}
