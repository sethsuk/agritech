import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/gate";
import { createAdminClient } from "@/lib/supabase/admin";
import { hydrateFields, loadCatalog, needsCatalog } from "@/lib/server/taskDefs";
import type { DbTaskDefinition } from "@/types/database";

// GET /api/task-definitions — every task definition, INACTIVE ones included (with `active`),
// so old logs of a retired task (pest inspection) still render with their own labels.
// Screens that offer tasks to a worker filter on `active`; start-log refuses inactive ones.
// Problem/product picker options are filled in from the DB (lib/server/taskDefs.ts).
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const admin = createAdminClient();
  const { data, error } = await admin.from("task_definitions").select("*").returns<DbTaskDefinition[]>();
  if (error) return NextResponse.json({ error: "server_error" }, { status: 500 });

  const defs = data ?? [];
  const catalog = defs.some((d) => needsCatalog(d.fields)) ? await loadCatalog(admin) : null;
  const hydrated = catalog ? defs.map((d) => ({ ...d, fields: hydrateFields(d.fields, catalog) })) : defs;

  return NextResponse.json(hydrated, {
    // Task definitions change only on a re-seed: let the browser reuse them for a while.
    headers: { "Cache-Control": "private, max-age=300" },
  });
}
