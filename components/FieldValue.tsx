"use client";

import { useT } from "@/lib/i18n/LanguageContext";
import { formValueLabel } from "@/lib/i18n/labels";
import type { TaskField } from "@/types/database";

/**
 * One form value for display: a photo field as a tappable thumbnail (opens full size),
 * anything else as text through formValueLabel.
 */
export function FieldValue({ field, value }: { field: TaskField; value: unknown }) {
  const { lang, tr } = useT();
  if (field.type === "photo" && typeof value === "string" && value) {
    return (
      <a href={value} target="_blank" rel="noreferrer" className="inline-block">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={value} alt={tr("photoAlt")} className="h-24 w-24 rounded-lg border border-line object-cover" />
      </a>
    );
  }
  return <>{formValueLabel(field, value, lang)}</>;
}
