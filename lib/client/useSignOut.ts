"use client";

import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { RECENT_TREES_KEY, clearScan } from "@/lib/client/scanContext";
import { forgetUser } from "@/lib/i18n/LanguageContext";
import { clearDrafts } from "@/lib/client/drafts";
import { clearShareReport } from "@/lib/client/shareReport";
import { clearWorkingTree } from "@/lib/client/workingTree";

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
    clearShareReport();
    clearWorkingTree();
    forgetUser();
    try { localStorage.removeItem(RECENT_TREES_KEY); } catch { /* storage blocked */ }
    await createClient().auth.signOut();
    router.push("/login");
    router.refresh();
  };
}
