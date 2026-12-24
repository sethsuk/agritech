"use client";

import { useState } from "react";
import type { TaskFieldOption } from "@/types/database";
import { t } from "@/lib/i18n/t";
import { useT } from "@/lib/i18n/LanguageContext";
import { PhotoZoom } from "./PhotoZoom";

/**
 * A product's bottle photo (or its icon while there's no photo yet). With a photo, tapping it
 * opens it full screen — the button stops the tap from also ticking a surrounding checkbox.
 * `zoomable={false}` inside a link (a row on "My work"): a tap there opens the row instead.
 */
export function ProductThumb({ option, size = "md", zoomable = true }: { option: TaskFieldOption; size?: "sm" | "md"; zoomable?: boolean }) {
  const { lang } = useT();
  const [zoom, setZoom] = useState(false);
  const box = size === "sm" ? "h-11 w-11 text-lg" : "h-14 w-14 text-2xl";
  if (!option.image) {
    return <span aria-hidden className={`flex flex-shrink-0 items-center justify-center rounded-md bg-surface ${box}`}>{option.icon}</span>;
  }
  if (!zoomable) {
    return (
      <span aria-hidden className={`flex-shrink-0 overflow-hidden rounded-md border border-line bg-surface ${box}`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- small static file */}
        <img src={option.image} alt="" className="h-full w-full object-cover" />
      </span>
    );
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
export function ProductChips({ productIds, options, zoomable = true }: { productIds: string[]; options: TaskFieldOption[]; zoomable?: boolean }) {
  const { lang } = useT();
  const shown = productIds.map((id) => options.find((o) => o.value === id)).filter((o): o is TaskFieldOption => !!o);
  if (shown.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-2" data-testid="product-chips">
      {shown.map((o) => (
        <li key={o.value} className="flex items-center gap-2 rounded-lg bg-surface-alt py-1 pl-1 pr-3">
          <ProductThumb option={o} size="sm" zoomable={zoomable} />
          {/* The name starts with the register number ("#27 …"), so the number keeps its meaning. */}
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-body">{t(o.label, lang)}</span>
            {o.hint && <span className="block text-xs text-muted">{t(o.hint, lang)}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * What a treatment step uses: its suggested products, or — for a hands-on step (040
 * `no_product`) — a line saying it uses no medicine, so an empty spot isn't read as "the app
 * forgot the medicine" (farm, Dec 2026).
 */
export function StepProducts({ noProduct, productIds, options, zoomable = true }: {
  noProduct: boolean | undefined; productIds: string[]; options: TaskFieldOption[]; zoomable?: boolean;
}) {
  const { tr } = useT();
  if (noProduct) return <p className="text-sm text-muted" data-testid="step-no-product">✋ {tr("stepNoProduct")}</p>;
  return <ProductChips productIds={productIds} options={options} zoomable={zoomable} />;
}
