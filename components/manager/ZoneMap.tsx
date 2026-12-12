"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { zoneALayout, type MapTree } from "@/lib/derived/zoneMap";

const PAD = 1.5;

/**
 * Zone A, one dot per tree, scaled to the screen width so the whole zone is in view (a phone
 * pinch-zooms for detail). Red = a live problem; tapping a dot opens `hrefFor(tree)`.
 * Only red dots take keyboard focus: 578 tab stops would trap the page (the list under the
 * map is the accessible way to the same trees).
 */
export function ZoneMap({ trees, problemIds, hrefFor, labelFor }: {
  trees: MapTree[];
  problemIds: Set<string>;
  hrefFor: (treeId: string) => string;
  labelFor: (treeId: string) => string;
}) {
  const router = useRouter();
  const { dots, labels, width, height } = useMemo(() => zoneALayout(trees), [trees]);
  const w = width + PAD * 2;
  const h = height + PAD * 2;

  return (
    <div className="rounded-lg border border-line bg-surface" data-testid="zone-map">
      <svg viewBox={`${-PAD} ${-PAD} ${w} ${h}`} className="h-auto w-full" role="group" aria-label="Zone A">
        {labels.map((l) => (
          <text key={l.text} x={l.x} y={l.y} textAnchor={l.anchor} dominantBaseline="central" fontSize={0.42} className="fill-muted">
            {l.text}
          </text>
        ))}
        {dots.map((d) => {
          const red = problemIds.has(d.tree_id);
          const open = () => router.push(hrefFor(d.tree_id));
          return (
            <circle
              key={d.tree_id}
              cx={d.x}
              cy={d.y}
              r={red ? 0.6 : 0.3}
              className={red ? "cursor-pointer fill-warning stroke-surface" : "cursor-pointer fill-primary-tint stroke-line"}
              strokeWidth={0.06}
              role="link"
              aria-label={labelFor(d.tree_id)}
              tabIndex={red ? 0 : -1}
              data-problem={red || undefined}
              onClick={open}
              onKeyDown={(e) => { if (e.key === "Enter") open(); }}
            >
              <title>{labelFor(d.tree_id)}</title>
            </circle>
          );
        })}
      </svg>
    </div>
  );
}
