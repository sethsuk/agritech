"use client";

import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useT } from "@/lib/i18n/LanguageContext";
import { errorMessage } from "@/lib/i18n/labels";
import { RECENT_TREES_KEY, setScan } from "@/lib/client/scanContext";
import { qk } from "@/lib/client/queries";

const RECENT_MAX = 5;
/** The camera decodes ~10 frames a second: ignore a code that just failed for this long. */
const FAILED_COOLDOWN_MS = 3000;

export function readRecentTrees(): string[] {
  try { return JSON.parse(localStorage.getItem(RECENT_TREES_KEY) ?? "[]").slice(0, RECENT_MAX); } catch { return []; }
}
function rememberTree(id: string) {
  try {
    const next = [id, ...readRecentTrees().filter((t) => t !== id)].slice(0, RECENT_MAX);
    localStorage.setItem(RECENT_TREES_KEY, JSON.stringify(next));
  } catch { /* storage blocked — recents are a convenience only */ }
}

/**
 * Look up a scanned QR payload or a typed tree ID and open that tree's page, recording the
 * scan. Shared by `/scan` (camera + typed) and `/today` (typed), so a typed ID is a
 * reviewable manual entry wherever it was typed.
 */
export function useOpenTree() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { lang, tr } = useT();
  const [checking, setChecking] = useState(false);
  // Refs, not state: the camera fires several decodes before a re-render, and each must
  // see that a lookup is already running (or already succeeded).
  const busy = useRef(false);
  const lastFailed = useRef<{ value: string; at: number } | null>(null);

  const openTree = useCallback(
    async (qrValue: string, scannedAt: string) => {
      if (busy.current) return;
      const failed = lastFailed.current;
      if (failed && failed.value === qrValue && Date.now() - failed.at < FAILED_COOLDOWN_MS) return;
      busy.current = true;
      setChecking(true);
      const fail = (message: string) => {
        lastFailed.current = { value: qrValue, at: Date.now() };
        toast.error(message);
        busy.current = false;
        setChecking(false);
      };

      try {
        const res = await fetch(`/api/trees/${encodeURIComponent(qrValue)}`);
        if (!res.ok) {
          const body = await res.json().catch(() => null);
          fail(res.status === 404 ? tr("scanNotFound") : errorMessage(body, lang));
          return;
        }
        const found = await res.json();
        const { tree } = found;
        // Same response the tree page needs ({ tree, sets }) — hand it over, don't refetch.
        queryClient.setQueryData(qk.workerTree(tree.tree_id), found);
        rememberTree(tree.tree_id);
        // A real QR payload is stored as scanned; anything else matched by tree ID was typed,
        // so store the canonical ID ("al1-1" → "AL1-1") — presence.ts then flags it as a
        // manual entry instead of a tier-1 QR mismatch.
        setScan({ treeId: tree.tree_id, qrValue: qrValue === tree.qr_code ? qrValue : tree.tree_id, scannedAt });
        router.push(`/tree/${tree.tree_id}`); // busy stays set: we're leaving this page
      } catch {
        fail(tr("err_network"));
      }
    },
    [router, lang], // eslint-disable-line react-hooks/exhaustive-deps
  );

  return { openTree, checking };
}
