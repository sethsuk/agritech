"use client";

import { useT } from "@/lib/i18n/LanguageContext";
import type { GpsState } from "@/lib/client/useGpsFix";

/** The form's GPS state: found (± metres), still reading, or off with a retry. */
export function GpsChip({ gps, onRetry }: { gps: GpsState; onRetry: () => void }) {
  const { tr } = useT();
  if (gps.status === "ok") {
    return (
      <p role="status" className="mb-4 inline-flex items-center gap-2 rounded-full bg-primary-tint px-3 py-1.5 text-sm font-semibold text-primary-ink">
        📍 {tr("gpsFound", { m: gps.accuracy })}
      </p>
    );
  }
  if (gps.status === "reading") {
    return <p role="status" className="mb-4 inline-flex items-center gap-2 rounded-full bg-surface-alt px-3 py-1.5 text-sm text-muted">📍 {tr("readingLocation")}</p>;
  }
  return (
    <div role="alert" className="mb-4 flex items-center justify-between gap-2 rounded-lg border border-caution bg-caution-tint p-3 text-sm text-caution-ink">
      <span>📍 {tr("gpsOffWarning")}</span>
      <button type="button" onClick={onRetry} className="min-h-11 flex-shrink-0 rounded-lg bg-surface px-3 font-semibold text-body border border-line">
        {tr("retryButton")}
      </button>
    </div>
  );
}
