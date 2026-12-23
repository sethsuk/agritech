"use client";

import Link from "next/link";
import { useT } from "@/lib/i18n/LanguageContext";
import { zoneKey } from "@/lib/treeId";
import type { ZoneProblemProgress } from "@/types/database";

type Totals = Omit<ZoneProblemProgress, "zone" | "side">;

/** Adds the zone-side rows up over some zones (null = the whole farm). */
export function sumProgress(rows: ZoneProblemProgress[], zones: string[] | null): Totals {
  const pick = zones ? new Set(zones) : null;
  const t: Totals = { live: 0, new_reports: 0, overdue_visits: 0, on_time_30d: 0, late_30d: 0, closed_30d: 0 };
  for (const r of rows) {
    if (pick && !pick.has(zoneKey(r.zone, r.side))) continue;
    t.live += r.live; t.new_reports += r.new_reports; t.overdue_visits += r.overdue_visits;
    t.on_time_30d += r.on_time_30d; t.late_30d += r.late_30d; t.closed_30d += r.closed_30d;
  }
  return t;
}

/**
 * One supervisor's (or the whole farm's) problem progress on the Staff page (owner, Dec
 * 2026): live problems + new reports, overdue visits, the on-time rate for plan steps and
 * problems closed — last 30 days. Each number opens the Problems list for those zones.
 */
export function StaffProgress({ rows, zones }: { rows: ZoneProblemProgress[]; zones: string[] | null }) {
  const { tr } = useT();
  const t = sumProgress(rows, zones);
  const q = zones ? `zones=${zones.join(",")}` : "";
  const href = (show?: string) => `/problems${show || q ? "?" : ""}${[show && `show=${show}`, q].filter(Boolean).join("&")}`;
  const steps = t.on_time_30d + t.late_30d;
  const cells = [
    { label: tr("progressLive"), value: String(t.live), sub: t.new_reports > 0 ? tr("progressNewReports", { n: t.new_reports }) : null, href: href(), color: "text-caution-ink" },
    { label: tr("progressOverdue"), value: String(t.overdue_visits), sub: null, href: href("overdue"), color: t.overdue_visits > 0 ? "text-warning-ink" : "text-ink" },
    { label: tr("progressOnTime"), value: steps ? `${Math.round((t.on_time_30d / steps) * 100)}%` : "—", sub: steps ? `${t.on_time_30d}/${steps}` : null, href: href(), color: "text-primary-ink" },
    { label: tr("progressClosed"), value: String(t.closed_30d), sub: null, href: href("closed"), color: "text-ink" },
  ];
  return (
    <dl data-testid="staff-progress" className="mt-3 grid grid-cols-4 gap-2 text-center">
      {cells.map((c) => (
        <Link key={c.label} href={c.href} className="rounded-lg bg-surface-alt px-1 py-2 active:bg-surface-press">
          <dt className="text-[11px] leading-tight text-muted">🩺 {c.label}</dt>
          <dd className={`mt-0.5 text-base font-bold ${c.color}`}>{c.value}</dd>
          {c.sub && <dd className="text-[11px] text-muted">{c.sub}</dd>}
        </Link>
      ))}
    </dl>
  );
}
