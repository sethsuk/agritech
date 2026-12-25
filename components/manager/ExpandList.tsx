"use client";

import { useState } from "react";
import { useT } from "@/lib/i18n/LanguageContext";

/** How many rows a list shows before "show all". */
const LIST_PREVIEW = 5;

/** A list that shows its first rows and a "show all (n)" button. */
export function ExpandList<T>({ items, render }: { items: T[]; render: (item: T) => React.ReactNode }) {
  const { tr } = useT();
  const [all, setAll] = useState(false);
  return (
    <>
      {(all ? items : items.slice(0, LIST_PREVIEW)).map(render)}
      {items.length > LIST_PREVIEW && (
        <button type="button" onClick={() => setAll(!all)} className="mt-1 min-h-11 text-sm font-semibold text-primary-ink underline">
          {all ? tr("workShowLess") : tr("workShowAll", { n: items.length })}
        </button>
      )}
    </>
  );
}
