"use client";

import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import Link from "next/link";
import { taskDisplayName } from "@/lib/i18n/t";
import { useT } from "@/lib/i18n/LanguageContext";
import { colorName, sortTaskDefs } from "@/lib/i18n/labels";
import { varietyName } from "@/lib/i18n/varieties";
import { useTaskDefs, useWorkerTree } from "@/lib/client/queries";
import { clearScan } from "@/lib/client/scanContext";
import { zoneKey } from "@/lib/treeId";
import { WorkerHeader } from "@/components/worker/WorkerHeader";
import { ErrorState } from "@/components/QueryState";
import { CaseTodoLink, caseTodoHref } from "@/components/worker/CaseTodoLink";
import { actionableTodos, nextUpcomingTodo } from "@/lib/derived/todos";
import { t } from "@/lib/i18n/t";
import { formatDate } from "@/lib/time";
import type { CaseTodo, DbTaskDefinition, ProblemCaseState } from "@/types/database";

// Ribbon colour is a discrete round swatch on a neutral chip, never a coloured pill,
// so it can't be mistaken for a status badge.
const swatch: Record<string, string> = {
  red: "bg-ribbon-red",
  blue: "bg-ribbon-blue",
  yellow: "bg-ribbon-yellow",
  white: "bg-ribbon-white",
};

/** Tasks that must be logged against an existing open set. */
const NEEDS_OPEN_SET = new Set(["harvest", "fruit_check"]);
/** Problem tasks live in the "Problems on this tree" section, not the plain task list. */
const PROBLEM_TASKS = new Set(["problem_report", "problem_treat", "problem_check"]);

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

  const backToScan = () => {
    clearScan();
    router.push("/scan");
  };

  if (treeQuery.isPending || defsQuery.isPending) {
    return (
      <div className="flex min-h-dvh flex-col">
        <WorkerHeader variant="back" title="…" onBack={backToScan} />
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
        <WorkerHeader variant="back" title={tr("treeNotFound")} onBack={backToScan} />
        <main className="mx-auto w-full max-w-md px-4 py-6">
          <ErrorState error={treeQuery.error ?? defsQuery.error} onRetry={() => { treeQuery.refetch(); defsQuery.refetch(); }} />
          <button onClick={backToScan} className="mt-4 h-15 w-full rounded-lg border-2 border-line text-lg font-semibold text-body">
            📷 {tr("backToScan")}
          </button>
        </main>
      </div>
    );
  }

  const { tree, sets, cases, todos } = treeQuery.data;
  const defs = (defsQuery.data ?? []).filter((d) => d.active);
  const tasks = sortTaskDefs(defs.filter((d) => !PROBLEM_TASKS.has(d.task_type)));

  return (
    <div className="flex min-h-dvh flex-col">
      <WorkerHeader variant="back" title={`${tr("treeTitlePrefix")} ${tree.tree_id}`} onBack={backToScan} showLanguageToggle />

      <main className="mx-auto w-full max-w-md flex-1 px-4 py-6">
        {justSaved && (
          // After a submit: the usual next step is the next tree, so make it one big tap.
          <div role="status" className="mb-6 rounded-lg border-2 border-primary bg-primary-tint p-4">
            <p className="text-lg font-bold text-primary-ink">{tr("savedBannerTitle")}</p>
            <button onClick={backToScan} className="mt-3 h-15 w-full rounded-lg bg-primary text-lg font-semibold text-white active:bg-primary-press">
              {tr("scanNextTree")}
            </button>
            <p className="mt-2 text-sm text-primary-ink">{tr("orAnotherTaskHere")}</p>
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
                {sets.map((s) => (
                  <span key={s.set_id} className="inline-flex items-center gap-2 rounded-full border border-line bg-surface-alt px-3 py-1 text-lg font-semibold text-body">
                    <span aria-hidden className={`h-3.5 w-3.5 flex-shrink-0 rounded-full border border-line ${swatch[s.color] ?? "bg-ribbon-white"}`} />
                    {colorName(s.color, lang)} · {tr("setRemaining", { n: Math.max(s.remaining, 0) })}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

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

/**
 * The tree's live problem cases, each with what's due now (as big buttons into the matching
 * form), and "Report a problem". Extra treatments/checks outside the plan are a small link.
 */
function ProblemsSection({
  treeId, cases, todos, defs,
}: { treeId: string; cases: ProblemCaseState[]; todos: CaseTodo[]; defs: DbTaskDefinition[] }) {
  const { lang, tr } = useT();
  const defOf = (type: string) => defs.find((d) => d.task_type === type)?.task_def_id;
  const report = defOf("problem_report");
  const treat = defOf("problem_treat");
  const check = defOf("problem_check");
  if (!report) return null;
  const due = actionableTodos(todos);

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

              {c.status === "ready_to_close" ? (
                <p className="mt-3 rounded-lg bg-primary-tint p-3 text-base font-semibold text-primary-ink">🏁 {tr("caseWaitingToClose")}</p>
              ) : (
                <div className="mt-3 space-y-2">
                  {treat && check && caseDue.map((td) => (
                    <CaseTodoLink key={td.todo_key} todo={td} href={caseTodoHref(td, { treat, check })} />
                  ))}
                  {caseDue.length === 0 && (
                    <p className="text-base text-muted">
                      {next ? tr("nextTodoOn", { date: formatDate(next.due_date, lang) }) : tr("noTodosLeft")}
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
