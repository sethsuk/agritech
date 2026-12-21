"use client";

import { useMemo } from "react";
import Link from "next/link";
import { t } from "@/lib/i18n/t";
import { useT } from "@/lib/i18n/LanguageContext";
import { useProblems, useTrees } from "@/lib/client/queries";
import { ZoneMap } from "@/components/manager/ZoneMap";
import { InfoTip } from "@/components/InfoTip";
import { ErrorState, RefreshBar } from "@/components/QueryState";
import type { ProblemCaseListRow } from "@/types/database";

const SIDE_ORDER = ["L", "R", "N"];

/**
 * Zone A map for the crew lead: every tree a dot, trees with a live problem case in red,
 * so they can walk straight to them (farm request, Dec 2026). Reuses the Trees and Problems
 * queries — no request of its own. Zone A only: D/E have no drawn map yet.
 */
export default function MapPage() {
  const { lang, tr } = useT();
  const trees = useTrees();
  const problems = useProblems();

  const zoneA = useMemo(
    () => (trees.data ?? []).filter((x) => x.zone === "A" && x.status === "active"),
    [trees.data],
  );
  const casesByTree = useMemo(() => {
    const m = new Map<string, ProblemCaseListRow[]>();
    for (const c of problems.data ?? []) {
      if (c.zone !== "A" || c.status === "closed") continue;
      m.set(c.tree_id, [...(m.get(c.tree_id) ?? []), c]);
    }
    return m;
  }, [problems.data]);
  const problemIds = useMemo(() => new Set(casesByTree.keys()), [casesByTree]);
  // Walking order: AL, AR, AN; row; position.
  const problemTrees = useMemo(
    () => zoneA.filter((x) => problemIds.has(x.tree_id))
      .sort((a, b) => SIDE_ORDER.indexOf(a.side) - SIDE_ORDER.indexOf(b.side) || a.row_num - b.row_num || a.position - b.position),
    [zoneA, problemIds],
  );

  // One problem → its case; several → the tree page, which lists them all.
  const hrefFor = (treeId: string) => {
    const cases = casesByTree.get(treeId);
    return cases?.length === 1 ? `/problems/${cases[0].case_id}` : `/trees/${treeId}`;
  };
  const caseNames = (treeId: string) =>
    (casesByTree.get(treeId) ?? []).map((c) => `${c.icon} ${t({ th: c.name_th, my: c.name_my, en: c.name_en }, lang)}`).join(", ");
  const labelFor = (treeId: string) => (problemIds.has(treeId) ? `${treeId} · ${caseNames(treeId)}` : treeId);

  const query = trees.isError ? trees : problems.isError ? problems : null;
  const ready = trees.data && problems.data;

  return (
    <div className="mx-auto max-w-6xl px-4 py-6">
      <div className="mb-4">
        <h1 className="text-2xl font-bold text-ink">🗺️ {tr("mapTitle")}</h1>
        <RefreshBar
          updatedAt={problems.dataUpdatedAt || undefined}
          fetching={trees.isFetching || problems.isFetching}
          onRefresh={() => { trees.refetch(); problems.refetch(); }}
        />
      </div>

      {query && !ready && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
      {!ready && !query && <div className="h-96 animate-pulse rounded-lg bg-surface-alt" />}

      {ready && zoneA.length === 0 && (
        <div data-testid="map-empty" className="rounded-lg border border-line bg-surface p-8 text-center text-muted">{tr("mapNoZoneA")}</div>
      )}
      {ready && zoneA.length > 0 && (
        <>
          <div className="mb-2 flex flex-wrap items-center gap-4 text-sm text-body">
            <span className="flex items-center gap-1.5"><span aria-hidden className="inline-block h-3.5 w-3.5 rounded-full bg-warning" />{tr("mapLegendProblem", { n: problemTrees.length })}</span>
            <span className="flex items-center gap-1.5"><span aria-hidden className="inline-block h-3 w-3 rounded-full border border-line bg-primary-tint" />{tr("mapLegendOk")}</span>
            <InfoTip text={tr("help_map")} />
          </div>
          <ZoneMap trees={zoneA} problemIds={problemIds} hrefFor={hrefFor} labelFor={labelFor} />

          <h2 className="mb-2 mt-6 text-lg font-semibold text-ink">{tr("mapProblemTrees")}</h2>
          {problemTrees.length === 0 ? (
            <div className="rounded-lg border border-line bg-surface p-6 text-center text-muted">{tr("mapNoProblems")}</div>
          ) : (
            <ul className="space-y-2">
              {problemTrees.map((x) => (
                <li key={x.tree_id}>
                  <Link href={hrefFor(x.tree_id)} className="flex min-h-12 items-center gap-3 rounded-lg border border-line bg-surface px-4 py-2 active:bg-surface-alt" data-testid="map-problem-row">
                    <span aria-hidden className="inline-block h-3 w-3 flex-shrink-0 rounded-full bg-warning" />
                    <span className="font-semibold text-ink">{x.tree_id}</span>
                    <span className="min-w-0 flex-1 truncate text-sm text-body">{caseNames(x.tree_id)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
