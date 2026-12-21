"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, errorBody } from "@/lib/client/api";
import { qk, useTaskDefs, useWorkerTree } from "@/lib/client/queries";
import { useT } from "@/lib/i18n/LanguageContext";
import { colorName, errorMessage } from "@/lib/i18n/labels";
import { t } from "@/lib/i18n/t";
import { formatDate } from "@/lib/time";
import { ribbonRank, RIBBON_SWATCH } from "@/lib/ribbons";
import { WorkerHeader } from "@/components/worker/WorkerHeader";
import { ErrorState } from "@/components/QueryState";
import { ProductChips } from "@/components/worker/ProductChips";
import type { GrowthStage } from "@/types/database";

/**
 * "What does it look like now?" (041) — for the whole tree (before ribbons) or one ribbon
 * group (?set=). The worker picks the stage they SEE; the likely one (from the days since
 * the last record) is only highlighted. Picking shows what it looks like, what to do and
 * what to avoid, then the way to record it: "I did this", or the stage's own form (first
 * bloom, ribbons, harvest). A supervisor approves a group's harvest here.
 */
export default function StagePage() {
  return (
    <Suspense>
      <StageGuide />
    </Suspense>
  );
}

function StageGuide() {
  const { treeId } = useParams<{ treeId: string }>();
  const setId = useSearchParams().get("set");
  const router = useRouter();
  const { lang, tr } = useT();
  const treeQuery = useWorkerTree(treeId);
  const defsQuery = useTaskDefs();
  const [picked, setPicked] = useState<string | null>(null);
  const back = () => router.push(`/tree/${treeId}`);

  if (treeQuery.isPending || defsQuery.isPending) {
    return (
      <div className="flex min-h-dvh flex-col">
        <WorkerHeader variant="back" title="…" onBack={back} />
        <main className="mx-auto w-full max-w-md px-4 py-6" aria-busy>
          <div className="space-y-3">{[1, 2, 3].map((i) => <div key={i} className="h-20 animate-pulse rounded-lg bg-surface-alt" />)}</div>
        </main>
      </div>
    );
  }
  if (treeQuery.isError || defsQuery.isError || !treeQuery.data) {
    return (
      <div className="flex min-h-dvh flex-col">
        <WorkerHeader variant="back" title={tr("guideTitle")} onBack={back} />
        <main className="mx-auto w-full max-w-md px-4 py-6">
          <ErrorState error={treeQuery.error ?? defsQuery.error} onRetry={() => { treeQuery.refetch(); defsQuery.refetch(); }} />
        </main>
      </div>
    );
  }

  const { season, growthTargets, stages, sets, staff } = treeQuery.data;
  const defs = defsQuery.data ?? [];
  const target = growthTargets.find((g) => (g.set_id ?? null) === (setId ?? null));
  const set = setId ? sets.find((s) => s.set_id === setId) : undefined;
  const level = setId ? "group" : "tree";
  const list = stages.filter((s) => s.level === level);
  const stage = picked ? list.find((s) => s.stage_id === picked) ?? null : null;

  const title = set
    ? `${tr("guideBatch", { n: ribbonRank(set.color) })} · ${colorName(set.color, lang)}`
    : tr("stageWholeTree");

  // Nothing to look at here any more: no season, the group was picked out, or ribbons are on.
  if (!season || !target) {
    return (
      <div className="flex min-h-dvh flex-col">
        <WorkerHeader variant="back" title={tr("guideTitle")} onBack={back} />
        <main className="mx-auto w-full max-w-md px-4 py-6">
          <p className="rounded-lg border border-line bg-surface p-4 text-base text-body">
            {!season ? tr("guideNoBloom") : setId ? tr("err_set_not_open") : tr("stageRibbonsDone")}
          </p>
          <button onClick={back} className="mt-4 h-15 w-full rounded-lg border-2 border-line text-lg font-semibold text-body">‹ {tr("back")}</button>
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <WorkerHeader variant="back" title={`${treeId} · ${tr("guideTitle")}`} onBack={stage ? () => setPicked(null) : back} showLanguageToggle />
      <main className="mx-auto w-full max-w-md flex-1 px-4 py-6">
        <p className="mb-1 flex items-center gap-2 text-lg font-bold text-ink">
          {set && <span aria-hidden className={`h-3.5 w-3.5 flex-shrink-0 rounded-full border border-line ${RIBBON_SWATCH[set.color] ?? "bg-ribbon-white"}`} />}
          {title}
        </p>
        <p className="mb-4 text-sm text-muted">{tr("guideFirstBloom", { date: formatDate(season.bloom_date, lang), n: season.day_n })}</p>

        {!stage ? (
          <>
            <h2 className="text-xl font-bold text-ink">{tr("stagePickTitle")}</h2>
            <p className="mb-4 mt-1 text-sm text-muted">{tr("stagePickHint")}</p>
            <ul className="space-y-3" data-testid="stage-list">
              {list.map((s) => {
                const likely = target.nudge && s.stage_id === target.expected_stage_id;
                const last = s.stage_id === target.last_stage_id;
                return (
                  <li key={s.stage_id}>
                    <button
                      type="button"
                      onClick={() => setPicked(s.stage_id)}
                      data-testid={`stage-${s.stage_id}`}
                      className={`flex w-full items-start gap-3 rounded-lg border-2 bg-surface p-3 text-left active:bg-surface-alt ${likely ? "border-caution" : "border-line"}`}
                    >
                      <span aria-hidden className="text-3xl">{s.icon}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-lg font-semibold text-ink">{name(s, lang)}</span>
                        <span className="block text-sm text-body">{t({ th: s.looks_th, my: s.looks_my, en: s.looks_en }, lang)}</span>
                        <span className="mt-1 flex flex-wrap gap-2 text-xs">
                          <span className="text-muted">{tr("stageDays", { from: s.day_from, to: s.day_to })}</span>
                          {likely && <span className="rounded-full bg-caution-tint px-2 font-semibold text-caution-ink">👀 {tr("stageLikely")}</span>}
                          {last && <span className="rounded-full bg-primary-tint px-2 font-semibold text-primary-ink">✓ {tr("stageLastRecorded")}</span>}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          <StageDetail
            treeId={treeId}
            stage={stage}
            setId={setId}
            seasonBloomDate={season.bloom_date}
            hasGroups={season.has_groups}
            staff={staff}
            approved={target.last_stage_id === "harvest"}
            stageCheckDef={defs.find((d) => d.task_type === "stage_check")?.task_def_id}
            fruitCountDef={defs.find((d) => d.task_type === "fruit_check" && d.active)?.task_def_id}
            productOptions={defs.find((d) => d.task_type === "stage_check")?.fields.find((f) => f.type === "product_picker")?.options ?? []}
            onBack={() => setPicked(null)}
          />
        )}
      </main>
    </div>
  );
}

const name = (s: GrowthStage, lang: "th" | "my" | "en") => t({ th: s.name_th, my: s.name_my, en: s.name_en }, lang);

function StageDetail({
  treeId, stage, setId, seasonBloomDate, hasGroups, staff, approved, stageCheckDef, fruitCountDef, productOptions, onBack,
}: {
  treeId: string; stage: GrowthStage; setId: string | null; seasonBloomDate: string; hasGroups: boolean; staff: boolean;
  approved: boolean; stageCheckDef?: string; fruitCountDef?: string;
  productOptions: NonNullable<import("@/types/database").TaskField["options"]>; onBack: () => void;
}) {
  const { lang, tr } = useT();
  const queryClient = useQueryClient();
  const setQ = setId ? `?set=${setId}` : "";
  const decide = useMutation({
    mutationFn: (action: "approve_harvest" | "not_yet") =>
      api(`/api/manager/sets/${setId}/action`, { method: "POST", json: { action } }),
    onSuccess: () => toast.success(tr("savedToast")),
    onError: (err) => toast.error(errorMessage(errorBody(err), lang)),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: qk.workerTree(treeId) });
      queryClient.invalidateQueries({ queryKey: qk.tree(treeId) });
      queryClient.invalidateQueries({ queryKey: qk.today });
    },
  });

  const big = "flex min-h-15 w-full items-center justify-center gap-2 rounded-lg px-3 text-lg font-semibold";
  const primary = `${big} bg-primary text-white active:bg-primary-press`;
  const secondary = `${big} border-2 border-line bg-surface text-body active:bg-surface-alt`;

  // How this stage is recorded.
  let record: React.ReactNode;
  if (stage.records_with === "bloom_log_v1") {
    record = <p className="rounded-lg bg-primary-tint p-3 text-base font-semibold text-primary-ink">✓ {tr("stageBloomDone", { date: formatDate(seasonBloomDate, lang) })}</p>;
  } else if (stage.records_with === "ribbon_tag_v1") {
    record = hasGroups
      ? <p className="rounded-lg bg-primary-tint p-3 text-base font-semibold text-primary-ink">✓ {tr("stageRibbonsDone")}</p>
      : <Link href={`/tree/${treeId}/task/ribbon_tag_v1`} className={primary}>🎗️ {tr("stageTieRibbons")}</Link>;
  } else if (stage.records_with) {
    record = <Link href={`/tree/${treeId}/task/${stage.records_with}${setQ}`} className={primary}>🧺 {tr("stageHarvest")}</Link>;
  } else if (stageCheckDef) {
    record = (
      <Link href={`/tree/${treeId}/task/${stageCheckDef}?stage=${stage.stage_id}${setId ? `&set=${setId}` : ""}`} className={primary} data-testid="stage-did-this">
        ✓ {tr("stageDidThis")}
      </Link>
    );
  }

  return (
    <div data-testid="stage-detail">
      <p className="flex items-center gap-2 text-2xl font-bold text-ink"><span aria-hidden>{stage.icon}</span>{name(stage, lang)}</p>
      <p className="mt-1 text-sm text-muted">{tr("stageDays", { from: stage.day_from, to: stage.day_to })}</p>
      {!stage.confirmed && <p className="mt-2 text-sm text-caution-ink">📝 {tr("stepDraftNote")}</p>}

      <div className="mt-4 space-y-3">
        <Block title={`👀 ${tr("stageLooks")}`} text={t({ th: stage.looks_th, my: stage.looks_my, en: stage.looks_en }, lang)} />
        <Block title={`✅ ${tr("stageTodo")}`} text={t({ th: stage.todo_th, my: stage.todo_my, en: stage.todo_en }, lang)} strong />
        {stage.caution_th && (
          <div className="rounded-lg border-2 border-warning bg-warning-tint p-3">
            <p className="text-sm font-semibold text-warning-ink">⚠️ {tr("stageCaution")}</p>
            <p className="mt-1 text-base text-warning-ink">{t({ th: stage.caution_th, my: stage.caution_my ?? stage.caution_th, en: stage.caution_en ?? stage.caution_th }, lang)}</p>
          </div>
        )}
        <ProductChips productIds={stage.suggested_products} options={productOptions} />
      </div>

      {stage.staff_approval && (
        approved
          ? <p className="mt-4 rounded-lg bg-primary-tint p-3 text-base font-semibold text-primary-ink">✓ {tr("stageApproved")}</p>
          : !staff && <p className="mt-4 rounded-lg bg-caution-tint p-3 text-base font-semibold text-caution-ink">📣 {tr("stageTellSupervisor")}</p>
      )}

      <div className="mt-4 space-y-3">
        {record}
        {stage.staff_approval && staff && setId && (
          <div className="grid grid-cols-2 gap-3" data-testid="stage-approval">
            <button type="button" disabled={decide.isPending} onClick={() => decide.mutate("approve_harvest")} className={`${primary} disabled:opacity-60`}>
              ✓ {tr("stageApprove")}
            </button>
            <button type="button" disabled={decide.isPending} onClick={() => decide.mutate("not_yet")} className={`${secondary} disabled:opacity-60`}>
              {tr("stageNotYet")}
            </button>
          </div>
        )}
        {setId && fruitCountDef && !stage.records_with && (
          <Link href={`/tree/${treeId}/task/${fruitCountDef}${setQ}`} className={secondary}>🔢 {tr("stageRecount")}</Link>
        )}
        <button type="button" onClick={onBack} className={secondary}>‹ {tr("stageBack")}</button>
      </div>
    </div>
  );
}

function Block({ title, text, strong }: { title: string; text: string; strong?: boolean }) {
  return (
    <div className="rounded-lg border border-line bg-surface p-3">
      <p className="text-sm font-semibold text-muted">{title}</p>
      <p className={`mt-1 text-base ${strong ? "font-semibold text-ink" : "text-body"}`}>{text}</p>
    </div>
  );
}
