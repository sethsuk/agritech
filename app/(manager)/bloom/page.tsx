"use client";

import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useBloom, type BloomData } from "@/lib/client/queries";
import { useT } from "@/lib/i18n/LanguageContext";
import { t } from "@/lib/i18n/t";
import { colorName } from "@/lib/i18n/labels";
import { RIBBON_SWATCH, byRibbonOrder } from "@/lib/ribbons";
import { formatDate } from "@/lib/time";
import { parseZoneKey, zoneKey } from "@/lib/treeId";
import { replaceQuery } from "@/lib/client/replaceQuery";
import { ErrorState, RefreshBar } from "@/components/QueryState";
import { InfoTip } from "@/components/InfoTip";
import { ZonePills } from "@/components/manager/FilterGroups";
import type { BloomProgressSide } from "@/types/database";

export default function BloomPage() {
  return (
    <Suspense>
      <Bloom />
    </Suspense>
  );
}

/**
 * Where the season is, per zone side (owner, Dec 2026): how many trees (before ribbons) and
 * ribbon groups are at each stage of the bloom → harvest guide (041), trees with no first
 * bloom yet, and the expected harvest dates. Tap a stage to list its trees.
 */
function Bloom() {
  const { tr } = useT();
  const params = useSearchParams();
  const bloom = useBloom();
  const zone = parseZoneKey(params.get("zone")) ? params.get("zone")! : null;

  const zones = useMemo(() => (bloom.data?.sides ?? []).map((s) => zoneKey(s.zone, s.side)).sort(), [bloom.data]);
  const sides = (bloom.data?.sides ?? [])
    .filter((s) => !zone || zoneKey(s.zone, s.side) === zone)
    .sort((a, b) => zoneKey(a.zone, a.side).localeCompare(zoneKey(b.zone, b.side)));

  const setZone = (z: string | null) => {
    const qs = new URLSearchParams(params);
    if (z) qs.set("zone", z); else qs.delete("zone");
    replaceQuery(qs);
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-6">
      <h1 className="mb-1 inline-flex items-center gap-2 text-xl font-bold text-ink">🌸 {tr("bloomTitle")} <InfoTip text={tr("help_bloomPage")} /></h1>
      <RefreshBar updatedAt={bloom.dataUpdatedAt || undefined} fetching={bloom.isFetching} onRefresh={() => bloom.refetch()} />
      {zones.length > 1 && (
        <div className="my-4">
          <ZonePills label={tr("zoneLabel")} allLabel={tr("filterZoneAll")} zones={zones} value={zone} onChange={setZone} />
        </div>
      )}
      {bloom.isPending ? (
        <div className="space-y-3">{[1, 2].map((i) => <div key={i} className="h-40 animate-pulse rounded-lg bg-surface-alt" />)}</div>
      ) : bloom.isError ? (
        <ErrorState error={bloom.error} onRetry={() => bloom.refetch()} />
      ) : sides.length === 0 ? (
        <p className="rounded-lg border border-line bg-surface p-4 text-sm text-muted">{tr("noDataYet")}</p>
      ) : (
        <div className="space-y-4">
          {sides.map((s) => <SideCard key={zoneKey(s.zone, s.side)} side={s} stages={bloom.data!.stages} />)}
        </div>
      )}
    </div>
  );
}

function SideCard({ side, stages }: { side: BloomProgressSide; stages: BloomData["stages"] }) {
  const { lang, tr } = useT();
  const [open, setOpen] = useState<string | null>(null);
  const byId = new Map(side.stages.map((st) => [st.stage_id, st]));
  // Every stage in the guide's order, with the ones nobody is at left out.
  const rows = stages.map((st) => ({ stage: st, row: byId.get(st.stage_id) })).filter((r) => r.row && (r.row.trees > 0 || r.row.groups > 0));
  const most = Math.max(1, ...rows.map((r) => r.row!.trees + r.row!.groups));
  const key = zoneKey(side.zone, side.side);

  return (
    <section className="rounded-lg border border-line bg-surface p-4" data-testid={`bloom-side-${key}`}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold text-ink">📍 {key}</h2>
        <p className="text-xs text-muted">{tr("bloomTreesCount", { n: side.trees })}</p>
      </div>
      {side.harvestFrom && side.harvestTo && (
        <p className="mb-2 text-sm text-body" data-testid="bloom-harvest">
          🧺 {tr("bloomHarvestWindow", { from: formatDate(side.harvestFrom, lang), to: formatDate(side.harvestTo, lang) })}
        </p>
      )}
      {side.noSeason > 0 && (
        <p className="mb-3 text-sm text-muted" data-testid="bloom-no-season">🌱 {tr("bloomNoSeason", { n: side.noSeason })}</p>
      )}
      {rows.length === 0 ? (
        <p className="text-sm text-muted">{tr("bloomNothingYet")}</p>
      ) : (
        <ul className="space-y-1">
          {rows.map(({ stage, row }) => {
            const n = row!.trees + row!.groups;
            const expanded = open === stage.stage_id;
            return (
              <li key={stage.stage_id}>
                <button type="button" aria-expanded={expanded} data-testid={`bloom-stage-${stage.stage_id}`}
                  onClick={() => setOpen(expanded ? null : stage.stage_id)}
                  className="w-full rounded-lg px-2 py-2 text-left active:bg-surface-alt">
                  <span className="flex items-center justify-between gap-2 text-sm">
                    <span className="font-semibold text-ink"><span aria-hidden>{stage.icon}</span> {t({ th: stage.name_th, my: stage.name_my, en: stage.name_en }, lang)}</span>
                    <span className="shrink-0 text-xs text-muted">
                      {[row!.trees > 0 && tr("bloomTreesCount", { n: row!.trees }), row!.groups > 0 && tr("bloomGroupsCount", { n: row!.groups })].filter(Boolean).join(" · ")}
                      <span aria-hidden> {expanded ? "▴" : "▾"}</span>
                    </span>
                  </span>
                  <span className="mt-1 block h-2 overflow-hidden rounded-full bg-surface-alt" aria-hidden>
                    <span className="block h-full rounded-full bg-primary" style={{ width: `${(n / most) * 100}%` }} />
                  </span>
                </button>
                {expanded && (
                  <div className="flex flex-wrap gap-2 px-2 pb-2 pt-1" data-testid="bloom-stage-trees">
                    {[...row!.items].sort((a, b) => a.tree_id.localeCompare(b.tree_id, undefined, { numeric: true }) || byRibbonOrder(a, b)).map((it) => (
                      <Link key={`${it.tree_id}-${it.set_id ?? "tree"}`} href={`/trees/${it.tree_id}`}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-xs font-semibold text-body active:bg-surface-alt sm:min-h-8">
                        {it.color && <span className={`h-2.5 w-2.5 rounded-full border border-line ${RIBBON_SWATCH[it.color] ?? ""}`} title={colorName(it.color, lang)} aria-label={colorName(it.color, lang)} />}
                        {it.tree_id}
                      </Link>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
