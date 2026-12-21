"use client";

import Link from "next/link";
import { useT } from "@/lib/i18n/LanguageContext";
import { colorName } from "@/lib/i18n/labels";
import { formatDate } from "@/lib/time";
import { stageHref, stageLabel } from "@/lib/growth";
import { RIBBON_SWATCH, ribbonRank, byRibbonOrder } from "@/lib/ribbons";
import type { WorkerTree } from "@/lib/client/queries";

/**
 * The bloom → harvest guide on a tree (041). Before the season's first bloom: a button to
 * record it. Then the whole tree as one card until ribbons are tied after the last thinning,
 * and from then on one card per ribbon colour, in the farm's order (red = most advanced).
 * Each card says what was last seen, what is probably next (a hint — the worker decides),
 * and opens "What does it look like now?".
 */
export function GrowthSection({ treeId, data, bloomDefId }: { treeId: string; data: WorkerTree; bloomDefId?: string }) {
  const { lang, tr } = useT();
  const { season, growthTargets, stages, sets } = data;
  const label = (id: string | null | undefined) => stageLabel(stages, id, lang);

  if (!season) {
    if (!bloomDefId) return null;
    return (
      <section className="mb-6 rounded-lg border border-line bg-surface p-4" data-testid="growth-season">
        <h2 className="text-lg font-bold text-ink">🌸 {tr("guideTitle")}</h2>
        <p className="mt-1 text-base text-muted">{tr("guideNoBloom")}</p>
        <Link
          href={`/tree/${treeId}/task/${bloomDefId}`}
          className="mt-3 flex min-h-15 w-full items-center justify-center gap-2 rounded-lg border-2 border-primary bg-surface px-3 text-lg font-semibold text-primary-ink active:bg-primary-tint"
        >
          <span aria-hidden>🌸</span>{tr("guideRecordBloom")}
        </Link>
      </section>
    );
  }

  const treeTarget = growthTargets.find((g) => g.set_id === null);
  const groups = growthTargets.filter((g) => g.set_id !== null).sort(byRibbonOrder);
  const win = sets[0];

  return (
    <section className="mb-6 rounded-lg border border-line bg-surface p-4" data-testid="growth-season">
      <h2 className="text-lg font-bold text-ink">🌸 {tr("guideTitle")}</h2>
      <p className="mt-1 text-sm text-muted">
        {tr("guideFirstBloom", { date: formatDate(season.bloom_date, lang), n: season.day_n })}
        {win && <> · {tr("guideExpectedHarvest", { from: formatDate(win.harvest_window_start, lang), to: formatDate(win.harvest_window_end, lang) })}</>}
      </p>

      {treeTarget && (
        <TargetCard
          testId="growth-tree"
          title={tr("stageWholeTree")}
          lastSeen={label(treeTarget.last_stage_id)}
          probably={treeTarget.nudge ? label(treeTarget.expected_stage_id) : null}
          href={stageHref(treeId)}
        />
      )}

      {groups.map((g) => {
        const set = sets.find((x) => x.set_id === g.set_id);
        return (
          <TargetCard
            key={g.set_id}
            testId="growth-group"
            color={g.color}
            title={`${tr("guideBatch", { n: ribbonRank(g.color) })} · ${colorName(g.color ?? "", lang)}${set ? ` · ${tr("setRemaining", { n: Math.max(set.remaining, 0) })}` : ""}`}
            lastSeen={label(g.last_stage_id)}
            probably={g.nudge ? label(g.expected_stage_id) : null}
            href={stageHref(treeId, g.set_id)}
          />
        );
      })}
    </section>
  );
}

function TargetCard({ title, color, lastSeen, probably, href, testId }: {
  title: string; color?: string | null; lastSeen: string; probably: string | null; href: string; testId: string;
}) {
  const { tr } = useT();
  return (
    <div className="mt-3 rounded-lg border border-line bg-surface-alt p-3" data-testid={testId}>
      <p className="flex items-center gap-2 text-base font-bold text-ink">
        {color && <span aria-hidden className={`h-3.5 w-3.5 flex-shrink-0 rounded-full border border-line ${RIBBON_SWATCH[color] ?? "bg-ribbon-white"}`} />}
        {title}
      </p>
      {lastSeen && <p className="mt-1 text-sm text-body">{tr("guideLastSeen", { stage: lastSeen })}</p>}
      {probably && <p className="mt-1 text-sm font-semibold text-caution-ink" data-testid="growth-probably">👀 {tr("guideProbably", { stage: probably })}</p>}
      <Link
        href={href}
        className="mt-2 flex min-h-15 w-full items-center justify-center gap-2 rounded-lg bg-primary px-3 text-lg font-semibold text-white active:bg-primary-press"
      >
        {tr("guideWhatNow")}
      </Link>
    </div>
  );
}
