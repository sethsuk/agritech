"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, errorBody } from "@/lib/client/api";
import { qk, useWorkerTree } from "@/lib/client/queries";
import { useT } from "@/lib/i18n/LanguageContext";
import { colorName, errorMessage } from "@/lib/i18n/labels";
import { formatDate, formatDateTime } from "@/lib/time";
import { stageLabel } from "@/lib/growth";
import { byRibbonOrder, ribbonRank, RIBBON_SWATCH } from "@/lib/ribbons";
import type { GrowthTarget } from "@/types/database";

/**
 * The bloom → harvest guide on the supervisor tree page (041): the season, the whole tree's
 * or each ribbon group's last-seen and likely stage, the harvest approval per group (guidance
 * only — harvest isn't locked by it), and this season's stage history. Reads the same tree
 * data as the worker page.
 */
export function GrowthPanel({ treeId }: { treeId: string }) {
  const { lang, tr } = useT();
  const q = useWorkerTree(treeId);
  if (!q.data) return null;
  const { season, growthTargets, stages, stageEvents, sets } = q.data;
  const label = (id: string | null | undefined) => stageLabel(stages, id, lang);

  return (
    <div className="mb-4 rounded-lg border border-line bg-surface p-5" data-testid="growth-panel">
      <h2 className="mb-1 text-sm font-semibold text-body">🌸 {tr("guideTitle")}</h2>
      {!season ? (
        <p className="text-sm text-muted">{tr("guideNoBloom")}</p>
      ) : (
        <>
          <p className="mb-3 text-xs text-muted">{tr("guideFirstBloom", { date: formatDate(season.bloom_date, lang), n: season.day_n })}</p>
          <ul className="space-y-2">
            {[...growthTargets].sort((a, b) => Number(a.set_id !== null) - Number(b.set_id !== null) || byRibbonOrder(a, b)).map((g) => (
              <TargetRow key={g.set_id ?? "tree"} treeId={treeId} target={g}
                title={g.set_id
                  ? `${tr("guideBatch", { n: ribbonRank(g.color) })} · ${colorName(g.color ?? "", lang)}`
                  : tr("stageWholeTree")}
                remaining={sets.find((s) => s.set_id === g.set_id)?.remaining}
                lastSeen={label(g.last_stage_id)} probably={g.nudge ? label(g.expected_stage_id) : null} />
            ))}
          </ul>
          <details className="mt-3">
            <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold text-body">{tr("stageHistory")} ({stageEvents.length})</summary>
            {stageEvents.length === 0 ? (
              <p className="text-sm text-muted">{tr("stageHistoryEmpty")}</p>
            ) : (
              <ul className="mt-2 space-y-1 text-sm">
                {stageEvents.map((e, i) => {
                  const set = sets.find((s) => s.set_id === e.set_id);
                  return (
                    <li key={`${e.log_id ?? "a"}-${e.set_id ?? "t"}-${i}`} className="flex justify-between gap-2 text-body">
                      <span>
                        {set && <span aria-hidden className={`mr-1 inline-block h-2.5 w-2.5 rounded-full border border-line ${RIBBON_SWATCH[set.color] ?? ""}`} />}
                        {label(e.stage_id)}{e.worker_name ? ` · ${e.worker_name}` : ""}
                      </span>
                      <span className="flex-shrink-0 text-muted">{formatDateTime(e.at, lang)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </details>
        </>
      )}
    </div>
  );
}

function TargetRow({ treeId, target, title, remaining, lastSeen, probably }: {
  treeId: string; target: GrowthTarget; title: string; remaining?: number; lastSeen: string; probably: string | null;
}) {
  const { lang, tr } = useT();
  const queryClient = useQueryClient();
  const decide = useMutation({
    mutationFn: (action: "approve_harvest" | "not_yet") =>
      api(`/api/manager/sets/${target.set_id}/action`, { method: "POST", json: { action } }),
    onSuccess: () => toast.success(tr("savedToast")),
    onError: (err) => toast.error(errorMessage(errorBody(err), lang)),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: qk.workerTree(treeId) });
      queryClient.invalidateQueries({ queryKey: qk.tree(treeId) });
    },
  });
  // The maturity call: offered once a group is near full size or later (approved = "harvest").
  const decidable = target.set_id && ["near_full", "mature"].includes(target.last_stage_id ?? "");
  return (
    <li className="rounded-lg border border-line bg-surface-alt p-3" data-testid="growth-target">
      <p className="flex items-center gap-2 font-semibold text-ink">
        {target.color && <span aria-hidden className={`h-3 w-3 rounded-full border border-line ${RIBBON_SWATCH[target.color] ?? ""}`} />}
        {title}{remaining !== undefined && <span className="text-xs font-normal text-muted">· {tr("setRemaining", { n: Math.max(remaining, 0) })}</span>}
      </p>
      <p className="mt-1 text-sm text-body">{tr("guideLastSeen", { stage: lastSeen || "—" })}</p>
      {probably && <p className="text-sm font-semibold text-caution-ink">👀 {tr("guideProbably", { stage: probably })}</p>}
      {target.last_stage_id === "harvest" && target.set_id && <p className="text-sm font-semibold text-primary-ink">✓ {tr("stageApproved")}</p>}
      {decidable && (
        <div className="mt-2 flex gap-2" data-testid="growth-approval">
          <button type="button" disabled={decide.isPending} onClick={() => decide.mutate("approve_harvest")}
            className="inline-flex min-h-11 items-center rounded-lg bg-primary px-3 text-sm font-semibold text-white disabled:opacity-50">
            ✓ {tr("stageApprove")}
          </button>
          <button type="button" disabled={decide.isPending} onClick={() => decide.mutate("not_yet")}
            className="inline-flex min-h-11 items-center rounded-lg border border-line bg-surface px-3 text-sm font-semibold text-body disabled:opacity-50">
            {tr("stageNotYet")}
          </button>
        </div>
      )}
    </li>
  );
}
