"use client";

import { useState } from "react";
import type { TaskFieldOption } from "@/types/database";
import { t } from "@/lib/i18n/t";
import { useT } from "@/lib/i18n/LanguageContext";
import { PhotoZoom } from "./PhotoZoom";

/** "R46" → "#46": the number printed on the farm's shelf labels and register. */
export function productNumber(productId: string): string {
  return `#${productId.replace(/^R/, "")}`;
}

/**
 * A product's bottle photo (or its icon while there's no photo yet). With a photo, tapping it
 * opens it full screen — the button stops the tap from also ticking a surrounding checkbox.
 */
export function ProductThumb({ option, size = "md" }: { option: TaskFieldOption; size?: "sm" | "md" }) {
  const { lang } = useT();
  const [zoom, setZoom] = useState(false);
  const box = size === "sm" ? "h-10 w-10 text-lg" : "h-14 w-14 text-2xl";
  if (!option.image) {
    return <span aria-hidden className={`flex flex-shrink-0 items-center justify-center rounded-md bg-surface ${box}`}>{option.icon}</span>;
  }
  const caption = t(option.label, lang);
  return (
    <>
      <span
        role="button" tabIndex={0} data-testid="product-thumb"
        aria-label={caption}
        onClick={(e) => { e.stopPropagation(); setZoom(true); }}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); setZoom(true); } }}
        className={`flex-shrink-0 overflow-hidden rounded-md border border-line bg-surface ${box}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- small static file */}
        <img src={option.image} alt="" className="h-full w-full object-cover" />
      </span>
      {zoom && <PhotoZoom src={option.image} caption={caption} onClose={() => setZoom(false)} />}
    </>
  );
}

/**
 * The products a plan step suggests, as small photo chips under its to-do on the tree page, so
 * a worker sees which bottles to fetch before opening the form.
 */
export function ProductChips({ productIds, options }: { productIds: string[]; options: TaskFieldOption[] }) {
  const { lang } = useT();
  const shown = productIds.map((id) => options.find((o) => o.value === id)).filter((o): o is TaskFieldOption => !!o);
  if (shown.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-2" data-testid="product-chips">
      {shown.map((o) => (
        <li key={o.value} className="flex items-center gap-2 rounded-lg bg-surface-alt py-1 pl-1 pr-3" title={t(o.label, lang)}>
          <ProductThumb option={o} size="sm" />
          <span className="text-sm font-bold text-body">{productNumber(o.value)}</span>
          {o.hint && <span className="text-xs text-muted">{t(o.hint, lang)}</span>}
        </li>
      ))}
    </ul>
  );
}
