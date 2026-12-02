"use client";

import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { RECENT_TREES_KEY, clearScan } from "@/lib/client/scanContext";
import { forgetUser } from "@/lib/i18n/LanguageContext";

/** Remove this tab's unsaved task-form drafts (they hold the previous user's entries). */
export function clearDrafts() {
  try {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith("draft:")) sessionStorage.removeItem(k);
  } catch { /* storage blocked */ }
}

/**
 * Sign out AND forget everything cached for this user. Farm phones are shared: without
 * clearing the query cache, the next worker to sign in would briefly see — or, offline,
 * keep seeing — the previous worker's records.
 */
export function useSignOut() {
  const router = useRouter();
  const queryClient = useQueryClient();
  return async () => {
    queryClient.clear();
    clearDrafts();
    clearScan();
    forgetUser();
    try { localStorage.removeItem(RECENT_TREES_KEY); } catch { /* storage blocked */ }
    await createClient().auth.signOut();
    router.push("/login");
    router.refresh();
  };
}
