"use client";

import Link from "next/link";
import { useT } from "@/lib/i18n/LanguageContext";
import { t } from "@/lib/i18n/t";
import { daysBetween, formatDate } from "@/lib/time";
import { zoneKey } from "@/lib/treeId";
import type { BellTree } from "@/lib/derived/bellWork";
import { ExpandList } from "@/components/manager/ExpandList";

/** One group of the bell's work (overdue / due today): a row per tree, opening the tree. */
export function BellWorkSection({ kind, trees, today }: { kind: "overdue" | "today"; trees: BellTree[]; today: string }) {
  const { lang, tr } = useT();
  if (trees.length === 0) return null;
  const overdue = kind === "overdue";
  const jobs = trees.reduce((n, x) => n + x.items.length, 0);
  return (
    <section data-testid={`bell-${kind}`} className="mb-6">
      <h2 className="mb-2 font-semibold text-ink">
        {overdue ? "⏰" : "📅"} {tr(overdue ? "bellOverdueTitle" : "bellTodayTitle")}{" "}
        <span className="text-sm font-normal text-muted">· {tr("bellWorkCount", { trees: trees.length, n: jobs })}</span>
      </h2>
      <div className="space-y-2">
        <ExpandList items={trees} render={(x) => (
          <Link key={x.tree_id} href={`/trees/${encodeURIComponent(x.tree_id)}`} data-testid="bell-tree"
            className={`flex items-start gap-3 rounded-lg border p-4 active:bg-surface-alt ${overdue ? "border-warning bg-warning-tint" : "border-line bg-surface"}`}>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-bold text-ink">{tr("treeTitlePrefix")} {x.tree_id}</span>
                <span className="text-xs text-muted">{tr("zoneLabel")} {zoneKey(x.zone, x.side)}</span>
                {overdue && (
                  <span className="text-xs font-semibold text-warning-ink">
                    {tr("todoOverdue", { n: daysBetween(x.items[0].due, today) })}
                  </span>
                )}
              </span>
              {x.items.map((i) => (
                <span key={i.key} className="mt-1 block text-sm text-body">
                  <span aria-hidden>{i.icon}</span> {t(i.name, lang)}
                  {i.kind !== "plan" && ` · ${tr(i.kind === "treat" ? "workTreat" : "workCheck")}`}
                  {overdue && <span className="text-muted"> · {tr("todoDueOn", { date: formatDate(i.due, lang) })}</span>}
                </span>
              ))}
            </span>
            <span aria-hidden className="text-2xl text-muted">›</span>
          </Link>
        )} />
      </div>
    </section>
  );
}
