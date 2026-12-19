"use client";

import { useFarmConfig } from "@/lib/client/queries";
import { useT } from "@/lib/i18n/LanguageContext";

/**
 * Pick a supervisor's zone sides ("AL", "D", …) from the farm's zone list. Big tap
 * targets (phones); the list comes from farm-config, so a new zone shows up by itself.
 */
export function ZoneCheckboxes({ value, onChange, idPrefix }: {
  value: string[]; onChange: (next: string[]) => void; idPrefix: string;
}) {
  const { tr } = useT();
  const config = useFarmConfig();
  const zones = config.data?.zones ?? [];
  if (config.isPending) return <div className="h-11 animate-pulse rounded-lg bg-surface-alt" />;
  const toggle = (z: string) => onChange(value.includes(z) ? value.filter((v) => v !== z) : [...value, z].sort());
  return (
    <div role="group" aria-label={tr("staffZonesLabel")} className="flex flex-wrap gap-2">
      {zones.map((z) => {
        const on = value.includes(z);
        return (
          <label key={z} htmlFor={`${idPrefix}-${z}`}
            className={`flex min-h-11 min-w-14 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3 text-sm font-semibold ${
              on ? "border-primary bg-primary-tint text-primary-ink" : "border-line bg-surface text-body"
            }`}>
            <input id={`${idPrefix}-${z}`} type="checkbox" checked={on} onChange={() => toggle(z)}
              data-testid={`zone-check-${z}`} className="h-4 w-4 accent-[var(--color-primary)]" />
            {z}
          </label>
        );
      })}
    </div>
  );
}
