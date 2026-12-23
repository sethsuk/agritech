"use client";

/* eslint-disable @next/next/no-img-element -- uploaded photos, shown as they are */
import Link from "next/link";
import type { UseQueryResult } from "@tanstack/react-query";
import { useT } from "@/lib/i18n/LanguageContext";
import { photoUrls } from "@/lib/photoValue";
import { formatDateTime } from "@/lib/time";
import { zoneKey } from "@/lib/treeId";
import { InfoTip } from "@/components/InfoTip";
import type { ProblemReportInboxRow } from "@/types/database";

/**
 * "New reports" on /problems (042): workers' reports waiting for the supervisor to say what
 * they are. Each opens the sorting page. Hidden when there is nothing to sort.
 */
export function NewReportsSection({ reports, zones }: { reports: UseQueryResult<ProblemReportInboxRow[]>; zones: string[] | null }) {
  const { lang, tr } = useT();
  const rows = (reports.data ?? []).filter((r) => !zones || zones.includes(zoneKey(r.zone, r.side)));
  if (rows.length === 0) return null;
  return (
    <section className="mb-6 rounded-lg border-2 border-caution bg-caution-tint p-3" aria-labelledby="new-reports-heading" data-testid="new-reports">
      <h2 id="new-reports-heading" className="mb-2 flex items-center gap-1 text-lg font-bold text-caution-ink">
        📥 {tr("newReportsTitle", { n: rows.length })} <InfoTip text={tr("help_newReports")} />
      </h2>
      <ul className="space-y-2">
        {rows.map((r) => {
          const photos = photoUrls(r.form_data.photo_spot);
          return (
            <li key={r.log_id}>
              <Link href={`/problems/reports/${r.log_id}`} data-testid="new-report-row"
                className="flex min-h-15 items-center gap-3 rounded-lg border border-line bg-surface px-3 py-2 active:bg-surface-alt">
                {photos[0]
                  ? <img src={photos[0]} alt={tr("photoAlt")} className="h-14 w-14 flex-shrink-0 rounded-md border border-line object-cover" />
                  : <span aria-hidden className="text-2xl">🩺</span>}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-ink">🌳 {r.tree_id} · {zoneKey(r.zone, r.side)}</p>
                  <p className="truncate text-xs text-muted">
                    {formatDateTime(r.submitted_at, lang)}{r.worker_name ? ` · ${r.worker_name}` : ""}
                    {photos.length > 1 ? ` · 📷 ${photos.length}` : ""}
                  </p>
                </div>
                {r.severity && <span className="flex-shrink-0 text-sm font-semibold text-warning-ink">{tr("severityLevel", { n: r.severity })}</span>}
                <span aria-hidden className="text-xl text-muted">›</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
