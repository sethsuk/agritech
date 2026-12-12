"use client";

import { useState } from "react";
import { useT } from "@/lib/i18n/LanguageContext";

/** Type a tree ID instead of scanning (on `/scan` and `/today`). */
export function TreeIdForm({ onSubmit, checking }: { onSubmit: (id: string) => void; checking: boolean }) {
  const { tr } = useT();
  const [id, setId] = useState("");

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        // No toUpperCase: a pasted QR payload ("QR_AL1-1_v1") is case-sensitive. The API
        // upper-cases plain tree IDs itself.
        if (id.trim()) onSubmit(id.trim());
      }}
      className="space-y-2"
    >
      <label htmlFor="manual-tree-id" className="block text-base font-semibold text-body">{tr("treeIdLabel")}</label>
      <div className="flex gap-2">
        <input
          id="manual-tree-id"
          type="text"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          value={id}
          onChange={(e) => setId(e.target.value)}
          placeholder="AL13-7"
          className="h-15 min-w-0 flex-1 rounded-lg border border-line px-4 font-mono text-lg focus:border-primary focus:outline-none"
        />
        <button
          type="submit"
          disabled={!id.trim() || checking}
          className="h-15 rounded-lg bg-primary px-5 text-lg font-semibold text-white disabled:bg-surface-press"
        >
          {tr("scanSearch")}
        </button>
      </div>
      <p className="text-sm text-muted">ⓘ {tr("manualEntryNotice")}</p>
    </form>
  );
}
