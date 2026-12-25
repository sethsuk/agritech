"use client";

import { useRef } from "react";
import { PhotoCapture } from "./PhotoCapture";
import { useT } from "@/lib/i18n/LanguageContext";
import type { OnUpload } from "@/lib/client/usePhotoUploads";

/**
 * Up to `max` photos for one field (e.g. 1–4 of the affected spot): one PhotoCapture per
 * photo taken (retake or remove each), plus an empty one to add the next until `max`.
 * Uploads finish asynchronously, so every change reads the CURRENT list from a ref — a
 * removal made while another photo was uploading must not come back when it finishes.
 */
export function PhotoSet({ max, value, onChange, onUpload }: { max: number; value: string[]; onChange: (v: string[]) => void; onUpload?: OnUpload }) {
  const { tr } = useT();
  const latest = useRef(value);
  latest.current = value;
  return (
    <div className="space-y-3" data-testid="photo-set">
      {value.map((url) => (
        <PhotoCapture
          key={url}
          photoUrl={url}
          onUpload={onUpload}
          onChange={(next) => {
            const cur = latest.current;
            const at = cur.indexOf(url); // this photo's position now (others may have been removed)
            if (at < 0) return;
            const out = next ? cur.map((u, j) => (j === at ? next : u)) : cur.filter((_, j) => j !== at);
            latest.current = out;
            onChange(out);
          }}
        />
      ))}
      {value.length < max && (
        <PhotoCapture key={`add-${value.length}`} photoUrl={null} onUpload={onUpload} onChange={(next) => {
          if (!next || latest.current.length >= max) return;
          const out = [...latest.current, next];
          latest.current = out;
          onChange(out);
        }} />
      )}
      <p className="text-sm text-muted">{tr("photosCount", { n: value.length, max })}</p>
    </div>
  );
}
