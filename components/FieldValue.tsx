"use client";

import { useT } from "@/lib/i18n/LanguageContext";
import { formValueLabel } from "@/lib/i18n/labels";
import type { TaskField } from "@/types/database";
import { photoUrls } from "@/lib/photoValue";

/**
 * One form value for display: a photo field as tappable thumbnails (open full size),
 * anything else as text through formValueLabel.
 */
export function FieldValue({ field, value }: { field: TaskField; value: unknown }) {
  const { lang, tr } = useT();
  const urls = field.type === "photo" ? photoUrls(value) : [];
  if (urls.length > 0) {
    return (
      <span className="inline-flex flex-wrap gap-2">
        {urls.map((url) => (
          <a key={url} href={url} target="_blank" rel="noreferrer" className="inline-block">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt={tr("photoAlt")} className="h-24 w-24 rounded-lg border border-line object-cover" />
          </a>
        ))}
      </span>
    );
  }
  return <>{formValueLabel(field, value, lang)}</>;
}
