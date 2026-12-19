import { z } from "zod";
import { parseZoneKey } from "@/lib/treeId";
import type { createAdminClient } from "@/lib/supabase/admin";

type Admin = ReturnType<typeof createAdminClient>;

/** Whether `id` is a supervisor (role `manager`) — the only valid team (workers.supervisor_id). */
export async function isSupervisorId(admin: Admin, id: string): Promise<boolean> {
  const { data } = await admin.from("users").select("role").eq("id", id).maybeSingle();
  return data?.role === "manager";
}

/** A supervisor's zone sides as the Staff page sends them: zone-side keys ("AL", "D", …),
 *  deduplicated and sorted. */
export const ZoneSidesSchema = z.array(z.string().refine((k) => !!parseZoneKey(k), "zone"))
  .max(20).transform((ks) => [...new Set(ks)].sort());
