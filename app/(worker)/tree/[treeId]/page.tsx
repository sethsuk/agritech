"use client";

import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, errorBody } from "@/lib/client/api";
import { errorMessage } from "@/lib/i18n/labels";
import { personName } from "@/lib/personName";
import Link from "next/link";
import { taskDisplayName } from "@/lib/i18n/t";
import { useT } from "@/lib/i18n/LanguageContext";
import { colorName, sortTaskDefs } from "@/lib/i18n/labels";
import { varietyName } from "@/lib/i18n/varieties";
import { qk, useTaskDefs, useWorkerTree, type WorkerTree } from "@/lib/client/queries";
import { clearScan } from "@/lib/client/scanContext";
import { getWorkingTree, noteTreeOpened } from "@/lib/client/workingTree";
import { zoneKey } from "@/lib/treeId";
import { WorkerHeader } from "@/components/worker/WorkerHeader";
import { ErrorState } from "@/components/QueryState";
import { CaseTodoLink, caseTodoHref } from "@/components/worker/CaseTodoLink";
import { ProductChips } from "@/components/worker/ProductChips";
import { actionableTodos, nextUpcomingTodo } from "@/lib/derived/todos";
import { t } from "@/lib/i18n/t";
import { formatDate } from "@/lib/time";
import { PlanTodoLink } from "@/components/worker/PlanTodoLink";
import { ShareToLine } from "@/components/worker/ShareToLine";
import { GrowthSection } from "@/components/worker/GrowthGuide";
import { RIBBON_SWATCH, byRibbonOrder } from "@/lib/ribbons";
import type { CarePlanState, CareTodo, CaseTodo, DbTaskDefinition } from "@/types/database";

// Ribbon colour is a discrete round swatch on a neutral chip, never a coloured pill,
// so it can't be mistaken for a status badge.
const swatch = RIBBON_SWATCH;

/** Tasks that must be logged against an existing open set. */
const NEEDS_OPEN_SET = new Set(["harvest", "fruit_check"]);
/** Problem tasks live in the "Problems on this tree" section, care-plan steps in the plan
 *  card — neither in the plain task list. */
const PROBLEM_TASKS = new Set(["problem_report", "problem_treat", "problem_check", "care_task", "care_group", "care_pest_check", "care_approval"]);
/** The first bloom, ribbons and "I did this" are opened from the bloom → harvest guide (041). */
const GUIDE_TASKS = new Set(["bloom_log", "ribbon_tag", "stage_check"]);

export default function TreeDetailPage() {
  return (
    <Suspense>
      <TreeDetail />
    </Suspense>
  );
}

function TreeDetail() {
  const { treeId } = useParams<{ treeId: string }>();
  const justSaved = useSearchParams().get("saved") === "1";
  const router = useRouter();
  const { lang, tr } = useT();
  const treeQuery = useWorkerTree(treeId);
  const defsQuery = useTaskDefs();

  useEffect(() => { noteTreeOpened(treeId); }, [treeId]);

  // Back: to /today when the tree was opened from there (it's pinned on top while work is
  // left, farm report Dec 2026), otherwise to the scanner for the next tree.
  const goBack = () => {
    clearScan();
    const w = getWorkingTree();
    router.push(w?.treeId === treeId && w.fromToday ? "/today" : "/scan");
  };
  const backToScan = () => {
    clearScan();
    router.push("/scan");
  };

  if (treeQuery.isPending || defsQuery.isPending) {
    return (
      <div className="flex min-h-dvh flex-col">
        <WorkerHeader variant="back" title="…" onBack={goBack} />
        <main className="mx-auto w-full max-w-md px-4 py-6" aria-busy>
          <div className="space-y-3">{[1, 2, 3].map((i) => <div key={i} className="h-20 animate-pulse rounded-lg bg-surface-alt" />)}</div>
        </main>
      </div>
    );
  }

  if (treeQuery.isError || defsQuery.isError || !treeQuery.data) {
    // Distinguish "no such tree" from "no signal" — both used to read "tree not found".
    return (
      <div className="flex min-h-dvh flex-col">
        <WorkerHeader variant="back" title={tr("treeNotFound")} onBack={goBack} />
        <main className="mx-auto w-full max-w-md px-4 py-6">
          <ErrorState error={treeQuery.error ?? defsQuery.error} onRetry={() => { treeQuery.refetch(); defsQuery.refetch(); }} />
          <button onClick={backToScan} className="mt-4 h-15 w-full rounded-lg border-2 border-line text-lg font-semibold text-body">
            📷 {tr("backToScan")}
          </button>
        </main>
      </div>
    );
  }

  const { tree, sets, cases, todos, plans, planTodos, staff } = treeQuery.data;
  const defs = (defsQuery.data ?? []).filter((d) => d.active);
  const tasks = sortTaskDefs(defs.filter((d) => !PROBLEM_TASKS.has(d.task_type) && !GUIDE_TASKS.has(d.task_type)));

  // Work still waiting on this tree, for the saved banner. Farm report (Dec 2026): a tree with
  // three problems — after treating the first, workers went back to the scanner and hunted
  // for the tree again on /today. Problem to-dos first (as the section below lists them),
  // then care-plan steps the worker may log.
  const treatDef = defs.find((d) => d.task_type === "problem_treat")?.task_def_id;
  const checkDef = defs.find((d) => d.task_type === "problem_check")?.task_def_id;
  const caseName = (caseId: string) => {
    const c = cases.find((x) => x.case_id === caseId);
    return c ? `${c.icon} ${t({ th: c.name_th, my: c.name_my, en: c.name_en }, lang)}` : undefined;
  };
  const openCases = new Set(cases.filter((c) => c.status !== "ready_to_close").map((c) => c.case_id));
  const caseLeft = treatDef && checkDef ? actionableTodos(todos).filter((td) => openCases.has(td.case_id)) : [];
  const planLeft = planTodos.filter((td) => td.visible && !td.done && !td.awaiting_confirmation && !(td.staff_only && !staff));
  const workLeft = caseLeft.length + planLeft.length;

  // Nothing due now: what's next on this tree, and when (farm, Dec 2026) — the earliest
  // upcoming step of a live problem or a care-plan step whose window hasn't opened yet.
  const nextCase = [...openCases].map((id) => nextUpcomingTodo(todos, id))
    .filter((td): td is CaseTodo => td !== null).sort((a, b) => a.due_date.localeCompare(b.due_date))[0];
  const nextPlan = planTodos.filter((td) => !td.done && !td.visible && !(td.staff_only && !staff))
    .sort((a, b) => a.start_date.localeCompare(b.start_date))[0];
  const nextUp = nextCase && (!nextPlan || nextCase.due_date <= nextPlan.start_date)
    ? { date: nextCase.due_date, what: `${nextCase.kind === "treat" ? "💊" : "🔍"} ${tr(nextCase.kind === "treat" ? "todoTreat" : "todoCheck")} · ${caseName(nextCase.case_id) ?? ""}` }
    : nextPlan ? { date: nextPlan.start_date, what: `🗓️ ${nextPlan.step_id} · ${t({ th: nextPlan.title_th, my: nextPlan.title_my, en: nextPlan.title_en }, lang)}` }
    : null;

  return (
    <div className="flex min-h-dvh flex-col">
      <WorkerHeader variant="back" title={`${tr("treeTitlePrefix")} ${tree.tree_id}`} onBack={goBack} showLanguageToggle />

      <main className="mx-auto w-full max-w-md flex-1 px-4 py-6">
        {justSaved && (
          // After a submit: the usual next step is the next tree, so make it one big tap.
          <div role="status" className="mb-6 rounded-lg border-2 border-primary bg-primary-tint p-4">
            <p className="text-lg font-bold text-primary-ink">{tr("savedBannerTitle")}</p>
            {workLeft > 0 ? (
              // More due here (e.g. the next problem's treatment): that is the next step, one tap.
              <div data-testid="saved-next-here">
                <p className="mt-2 text-base font-semibold text-primary-ink">{tr("moreWorkHere", { n: workLeft })}</p>
                <div className="mt-2">
                  {caseLeft.length > 0 ? (
                    <CaseTodoLink todo={caseLeft[0]} href={caseTodoHref(caseLeft[0], { treat: treatDef!, check: checkDef! })} title={caseName(caseLeft[0].case_id)} />
                  ) : (
                    <PlanTodoLink todo={planLeft[0]} />
                  )}
                </div>
                {workLeft > 1 && <p className="mt-2 text-sm text-primary-ink">{tr("restOfWorkBelow")}</p>}
                <button onClick={backToScan} className="mt-3 h-15 w-full rounded-lg border-2 border-primary bg-surface text-lg font-semibold text-primary-ink active:bg-primary-tint">
                  {tr("scanNextTree")}
                </button>
              </div>
            ) : (
              <>
                {nextUp && (
                  <p className="mt-2 text-base text-primary-ink" data-testid="saved-next-later">
                    ✓ {tr("noWorkDueHere")}<br />
                    <span className="font-semibold">{tr("nextWorkHere", { what: nextUp.what, date: formatDate(nextUp.date, lang) })}</span>
                  </p>
                )}
                <button onClick={backToScan} className="mt-3 h-15 w-full rounded-lg bg-primary text-lg font-semibold text-white active:bg-primary-press">
                  {tr("scanNextTree")}
                </button>
                <p className="mt-2 text-sm text-primary-ink">{tr("orAnotherTaskHere")}</p>
              </>
            )}
            <ShareToLine treeId={tree.tree_id} />
          </div>
        )}

        <div className="mb-6 rounded-lg border border-line bg-surface p-4">
          <p className="text-2xl font-bold text-ink">{tree.tree_id}</p>
          <p className="text-lg text-muted">
            {zoneKey(tree.zone, tree.side)} · {tr("rowLabel")} {tree.row_num} · {tr("positionLabel")} {tree.position}
          </p>
          <p className="mt-1 text-lg font-semibold text-body">{varietyName(tree.variety, lang)}</p>

          {sets.length > 0 && (
            <div className="mt-3 border-t border-line pt-3">
              <p className="mb-2 text-base font-semibold text-muted">{tr("activeSets")}</p>
              <div className="flex flex-wrap gap-2">
                {[...sets].sort(byRibbonOrder).map((s) => (
                  <span key={s.set_id} className="inline-flex items-center gap-2 rounded-full border border-line bg-surface-alt px-3 py-1 text-lg font-semibold text-body">
                    <span aria-hidden className={`h-3.5 w-3.5 flex-shrink-0 rounded-full border border-line ${swatch[s.color] ?? "bg-ribbon-white"}`} />
                    {colorName(s.color, lang)} · {tr("setRemaining", { n: Math.max(s.remaining, 0) })}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        <GrowthSection treeId={tree.tree_id} data={treeQuery.data} bloomDefId={defs.find((d) => d.task_type === "bloom_log")?.task_def_id} />

        {plans.map((p) => (
          <PlanCard key={p.plan_id} plan={p} todos={planTodos.filter((td) => td.plan_id === p.plan_id)} staff={staff} />
        ))}

        <ProblemsSection treeId={tree.tree_id} cases={cases} todos={todos} defs={defs} />

        <h2 className="mb-3 text-base font-semibold text-body">{tr("chooseTask")}</h2>
        <ul className="space-y-3">
          {tasks.map((def) => {
            const blocked = NEEDS_OPEN_SET.has(def.task_type) && sets.length === 0;
            const content = (
              <>
                <span aria-hidden className="text-2xl">{def.icon ?? "📋"}</span>
                <span className="min-w-0 flex-1">
                  {/* Only the name in the chosen language — the raw task code used to show here. */}
                  <span className="block text-lg font-semibold text-ink">{taskDisplayName(def, lang)}</span>
                  {blocked && <span className="block text-sm text-muted">{tr("needsOpenSet")} — {tr("setPickerEmpty")}</span>}
                </span>
                {!blocked && <span aria-hidden className="text-2xl text-muted">›</span>}
              </>
            );
            return (
              <li key={def.task_def_id}>
                {blocked ? (
                  <div aria-disabled className="flex min-h-15 w-full items-center gap-4 rounded-lg border border-line bg-surface-alt px-4 py-3 opacity-70">
                    {content}
                  </div>
                ) : (
                  <Link
                    href={`/tree/${treeId}/task/${def.task_def_id}`}
                    className="flex min-h-15 w-full items-center gap-4 rounded-lg border border-line bg-surface px-4 py-3 active:bg-surface-alt"
                  >
                    {content}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>

        <button
          onClick={backToScan}
          className="mt-6 flex h-15 w-full items-center justify-center gap-2 rounded-lg border-2 border-line text-lg font-semibold text-muted active:bg-surface-alt"
        >
          <span aria-hidden>📷</span>
          <span>{tr("exitTree")}</span>
        </button>
      </main>
    </div>
  );
}

/** "🙋 Take this problem" — the first worker to tap gets it; anyone else is told it's taken. */
function ClaimProblem({ treeId, caseId }: { treeId: string; caseId: string }) {
  const { lang, tr } = useT();
  const queryClient = useQueryClient();
  const claim = useMutation({
    mutationFn: () => api(`/api/problems/${caseId}/claim`, { method: "POST" }),
    onSuccess: () => toast.success(tr("claimedToast")),
    onError: (err) => toast.error(errorMessage(errorBody(err), lang)),
    // Either way the card must show who has it now.
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: qk.workerTree(treeId) });
      queryClient.invalidateQueries({ queryKey: qk.today });
    },
  });
  return (
    <div className="mt-3 rounded-lg border-2 border-dashed border-warning bg-warning-tint p-3" data-testid="claim-problem">
      <p className="text-sm font-semibold text-warning-ink">⚠️ {tr("claimProblemHint")}</p>
      <button
        type="button"
        onClick={() => claim.mutate()}
        disabled={claim.isPending}
        className="mt-2 flex h-15 w-full items-center justify-center rounded-lg bg-primary text-lg font-semibold text-white active:bg-primary-press disabled:opacity-60"
      >
        {tr("claimProblemButton")}
      </button>
    </div>
  );
}

/**
 * The tree's live problem cases, each with what's due now (as big buttons into the matching
 * form), and "Report a problem". Extra treatments/checks outside the plan are a small link.
 */
function ProblemsSection({
  treeId, cases, todos, defs,
}: { treeId: string; cases: WorkerTree["cases"]; todos: CaseTodo[]; defs: DbTaskDefinition[] }) {
  const { lang, tr } = useT();
  const defOf = (type: string) => defs.find((d) => d.task_type === type)?.task_def_id;
  const report = defOf("problem_report");
  const treat = defOf("problem_treat");
  const check = defOf("problem_check");
  if (!report) return null;
  const due = actionableTodos(todos);
  // The treat form's product options carry the bottle photos and shelf hints.
  const productOptions = defs.find((d) => d.task_def_id === treat)?.fields.find((f) => f.type === "product_picker")?.options ?? [];

  return (
    <section className="mb-6" aria-labelledby="problems-heading">
      <h2 id="problems-heading" className="mb-3 text-base font-semibold text-body">{tr("treeProblemsTitle")}</h2>
      {cases.some((c) => c.severity === 4) && (
        <p role="alert" className="mb-3 rounded-lg border-2 border-warning bg-warning-tint p-3 text-base font-semibold text-warning-ink">
          ⛔ {tr("criticalNoFertiliser")}
        </p>
      )}
      <div className="space-y-3">
        {cases.map((c) => {
          const caseDue = due.filter((td) => td.case_id === c.case_id);
          const next = nextUpcomingTodo(todos, c.case_id);
          return (
            <div key={c.case_id} className="rounded-lg border border-line bg-surface p-4" data-testid="problem-case">
              <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-2 text-lg font-bold text-ink">
                  <span aria-hidden>{c.icon}</span>{t({ th: c.name_th, my: c.name_my, en: c.name_en }, lang)}
                </p>
                {c.severity && (
                  <span className="flex-shrink-0 rounded-full bg-warning-tint px-3 py-1 text-sm font-semibold text-warning-ink">
                    {tr("severityLevel", { n: c.severity })}
                  </span>
                )}
              </div>
              <p className="mt-1 text-sm text-muted">{tr("problemOpenedOn", { date: formatDate(c.opened_at, lang) })}</p>
              {/* Who has this problem (036): nobody → "take it" (owner, Dec 2026: problems open to
                  anyone were neglected); me; or someone else. */}
              {c.assignee === null ? (
                <ClaimProblem treeId={treeId} caseId={c.case_id} />
              ) : (
                <p className="mt-1 text-sm font-semibold text-status-ink" data-testid="case-owner">
                  👤 {c.assigned_to_me ? tr("todoAssignedToYou") : tr("assignedToName", { name: personName(c.assignee.users) })}
                </p>
              )}

              {c.status === "ready_to_close" ? (
                <p className="mt-3 rounded-lg bg-primary-tint p-3 text-base font-semibold text-primary-ink">🏁 {tr("caseWaitingToClose")}</p>
              ) : (
                <div className="mt-3 space-y-2">
                  {treat && check && caseDue.map((td) => (
                    <div key={td.todo_key} className="space-y-2">
                      <CaseTodoLink todo={td} href={caseTodoHref(td, { treat, check })} />
                      {td.kind === "treat" && <ProductChips productIds={td.suggested_products} options={productOptions} />}
                    </div>
                  ))}
                  {caseDue.length === 0 && (
                    <p className="text-base text-muted">
                      {next
                        ? `${tr("nextTodoOn", { date: formatDate(next.due_date, lang) })}: ${tr(next.kind === "treat" ? "todoTreat" : "todoCheck")} — ${t({ th: next.action_th, my: next.action_my, en: next.action_en }, lang)}`
                        : tr("noTodosLeft")}
                    </p>
                  )}
                </div>
              )}

              {treat && check && (
                <div className="mt-3 flex flex-wrap gap-2 text-sm">
                  <Link href={`/tree/${treeId}/task/${treat}?case=${c.case_id}`} className="min-h-11 rounded-lg border border-line px-3 py-2 font-semibold text-body">
                    + {tr("extraTreatment")}
                  </Link>
                  <Link href={`/tree/${treeId}/task/${check}?case=${c.case_id}`} className="min-h-11 rounded-lg border border-line px-3 py-2 font-semibold text-body">
                    + {tr("extraCheck")}
                  </Link>
                </div>
              )}
            </div>
          );
        })}

        <Link
          href={`/tree/${treeId}/task/${report}`}
          className="flex min-h-15 w-full items-center justify-center gap-2 rounded-lg border-2 border-warning bg-surface text-lg font-semibold text-warning-ink active:bg-warning-tint"
        >
          <span aria-hidden>🩺</span>{tr("reportProblemButton")}
        </Link>
      </div>
    </section>
  );
}

/**
 * An open care plan on this tree (030): day N of its length, the day-1 health group, progress,
 * and every step whose window has started and isn't done, as big buttons into its form. A
 * worker sees staff-only steps locked (a supervisor logs them). The full schedule folds out.
 */
function PlanCard({ plan, todos, staff }: { plan: CarePlanState; todos: CareTodo[]; staff: boolean }) {
  const { lang, tr } = useT();
  const due = todos.filter((td) => td.visible && !td.done)
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || a.end_date.localeCompare(b.end_date) || a.sort_order - b.sort_order);
  const next = todos.filter((td) => !td.visible && !td.done).sort((a, b) => a.start_date.localeCompare(b.start_date))[0];
  return (
    <section className="mb-6 rounded-lg border border-line bg-surface p-4" aria-labelledby={`plan-${plan.plan_id}`} data-testid="care-plan">
      <div className="flex items-center justify-between gap-2">
        <h2 id={`plan-${plan.plan_id}`} className="flex items-center gap-2 text-lg font-bold text-ink">
          <span aria-hidden>{plan.icon}</span>{t({ th: plan.name_th, my: plan.name_my, en: plan.name_en }, lang)}
        </h2>
        <span className="flex-shrink-0 rounded-full bg-primary-tint px-3 py-1 text-sm font-semibold text-primary-ink">
          {plan.health_group ? tr("planGroup", { g: plan.health_group }) : tr("planNoGroupYet")}
        </span>
      </div>
      <p className="mt-1 text-sm text-muted">
        {tr("planDayN", { n: Math.max(plan.day_n, 0), total: plan.length_days })} · {tr("planProgress", { done: plan.steps_done, total: plan.steps_total })}
      </p>
      {plan.last_decision === "not_ready" && (
        <p className="mt-2 rounded-lg bg-caution-tint p-2 text-sm font-semibold text-caution-ink">⏳ {tr("planNotReadyNote")}</p>
      )}
      <div className="mt-3 space-y-2">
        {due.map((td) => <PlanTodoLink key={td.todo_key} todo={td} locked={td.staff_only && !staff} />)}
        {due.length === 0 && (
          <p className="text-base text-muted">
            {next ? tr("planNextOn", { date: formatDate(next.start_date, lang) }) : tr("planNothingDue")}
          </p>
        )}
      </div>
      <details className="mt-3">
        <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold text-body">{tr("planAllSteps", { n: todos.length })}</summary>
        <ul className="mt-2 space-y-1 text-sm">
          {[...todos].sort((a, b) => a.sort_order - b.sort_order).map((td) => (
            <li key={td.todo_key} className={`flex justify-between gap-2 ${td.done ? "text-muted" : "text-body"}`}>
              <span>{td.done ? "✓" : td.overdue ? "⏰" : "○"} {td.step_id} · {t({ th: td.title_th, my: td.title_my, en: td.title_en }, lang)}</span>
              <span className="flex-shrink-0 text-muted">{formatDate(td.start_date, lang)}</span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-muted">
          {tr("planDay0", { date: formatDate(plan.day0, lang) })} · {tr(plan.started_from === "harvest" ? "planFromHarvest" : "planFromManager")}
        </p>
      </details>
    </section>
  );
}
