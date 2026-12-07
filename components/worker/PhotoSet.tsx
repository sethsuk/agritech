"use client";

import { PhotoCapture } from "./PhotoCapture";
import { useT } from "@/lib/i18n/LanguageContext";

/**
 * Up to `max` photos for one field (e.g. 1–4 of the affected spot): one PhotoCapture per
 * photo taken (retake or remove each), plus an empty one to add the next until `max`.
 */
export function PhotoSet({ max, value, onChange }: { max: number; value: string[]; onChange: (v: string[]) => void }) {
  const { tr } = useT();
  return (
    <div className="space-y-3" data-testid="photo-set">
      {value.map((url, i) => (
        <PhotoCapture
          key={url}
          photoUrl={url}
          onChange={(next) => onChange(next ? value.map((u, j) => (j === i ? next : u)) : value.filter((_, j) => j !== i))}
        />
      ))}
      {value.length < max && (
        <PhotoCapture key={`add-${value.length}`} photoUrl={null} onChange={(next) => next && onChange([...value, next])} />
      )}
      <p className="text-sm text-muted">{tr("photosCount", { n: value.length, max })}</p>
    </div>
  );
}
