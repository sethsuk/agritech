import { NextResponse } from "next/server";
import { requireFieldWork } from "@/lib/auth/gate";
import { hydrateFields, loadCatalog, needsCatalog } from "@/lib/server/taskDefs";
import type { DbTaskDefinition } from "@/types/database";

// GET /api/task-definitions — every task definition, INACTIVE ones included (with `active`),
// so old logs of a retired task (pest inspection) still render with their own labels.
// Screens that offer tasks to a worker filter on `active`; start-log refuses inactive ones.
// Problem/product picker options are filled in from the DB (lib/server/taskDefs.ts).
export async function GET() {
  // Every role, but not a deactivated account (its "Who did it" options list the staff).
  const gate = await requireFieldWork();
  if (!gate.ok) return gate.response;
  const { admin } = gate;
  const { data, error } = await admin.from("task_definitions").select("*").returns<DbTaskDefinition[]>();
  if (error) return NextResponse.json({ error: "server_error" }, { status: 500 });

  const defs = data ?? [];
  const catalog = defs.some((d) => needsCatalog(d.fields)) ? await loadCatalog(admin) : null;
  const hydrated = catalog ? defs.map((d) => ({ ...d, fields: hydrateFields(d.fields, catalog) })) : defs;

  // Not cached by the browser: the "Who did it" options list the farm's people, and a worker
  // added a minute ago must be pickable (useTaskDefs keeps them in memory for 5 minutes).
  return NextResponse.json(hydrated, { headers: { "Cache-Control": "private, no-store" } });
}
