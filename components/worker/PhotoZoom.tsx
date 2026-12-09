"use client";

import { useEffect } from "react";
import { useT } from "@/lib/i18n/LanguageContext";

/**
 * A product photo full screen, so a worker can hold the phone next to the shelf and compare.
 * Tap anywhere (or Escape) to close.
 */
export function PhotoZoom({ src, caption, onClose }: { src: string; caption: string; onClose: () => void }) {
  const { tr } = useT();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div role="dialog" aria-modal="true" aria-label={tr("productPhotoOf", { name: caption })} data-testid="photo-zoom"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-ink/90 p-4" onClick={onClose}>
      {/* eslint-disable-next-line @next/next/no-img-element -- small static file, shown as is */}
      <img src={src} alt={caption} className="max-h-[75vh] max-w-full rounded-lg object-contain" />
      <p className="text-center text-lg font-semibold text-surface">{caption}</p>
      <button type="button" onClick={onClose} className="min-h-15 rounded-lg bg-surface px-6 text-base font-semibold text-ink">
        {tr("productPhotoClose")}
      </button>
    </div>
  );
}
