import { Client } from "pg";
import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";
import { resolve } from "path";
import ws from "ws";

// Same eager-RealtimeClient WebSocket requirement as scripts/*.ts — see CLAUDE.md.
(globalThis as { WebSocket?: unknown }).WebSocket ??= ws;

config({ path: resolve(process.cwd(), process.env.ENV_FILE ?? ".env.local"), quiet: true });

/**
 * Removes everything the suite created:
 *  - trees in the e2e-only zone "Z" (helpers.freshTree) and all their logs/sets/alerts;
 *  - accounts with the `e2e_` username prefix, plus any logs they wrote (task_logs has
 *    no ON DELETE CASCADE, so those must go before the auth user can be deleted).
 */
export default async function globalTeardown() {
  const pg = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await pg.connect();
  try {
    await pg.query("BEGIN");
    const scope = `(tree_id LIKE 'Z%' OR worker_id IN (SELECT id FROM auth.users WHERE email LIKE 'e2e\\_%'))`;
    await pg.query(`DELETE FROM public.alerts WHERE ${scope} OR resolution_resolved_by IN (SELECT id FROM auth.users WHERE email LIKE 'e2e\\_%')`);
    await pg.query(`UPDATE public.task_logs SET set_id = NULL WHERE ${scope}`);
    // Supervisor harvest approvals (041) point at sets, and may be by an e2e_ supervisor.
    await pg.query(`DELETE FROM public.set_actions WHERE set_id IN (SELECT set_id FROM public.sets WHERE tree_id LIKE 'Z%')
      OR actor IN (SELECT id FROM auth.users WHERE email LIKE 'e2e\\_%')`);
    await pg.query(`DELETE FROM public.sets WHERE tree_id LIKE 'Z%' OR bloom_log_id IN (SELECT log_id FROM public.task_logs WHERE ${scope})
      OR season_log_id IN (SELECT log_id FROM public.task_logs WHERE ${scope})`);
    // Problem cases (024) and their logs point at each other: unlink, then delete both.
    const cases = `(tree_id LIKE 'Z%' OR case_id IN (SELECT case_id FROM public.task_logs WHERE ${scope} AND case_id IS NOT NULL))`;
    await pg.query(`DELETE FROM public.todo_assignments WHERE todo_key LIKE 'zone:Z:%' OR worker_id IN (SELECT id FROM auth.users WHERE email LIKE 'e2e\\_%')
                    OR split_part(todo_key, ':', 2) IN (SELECT case_id::text FROM public.problem_cases WHERE ${cases})`);
    await pg.query(`UPDATE public.problem_cases SET report_log_id = NULL WHERE ${cases}`);
    // Care plans (030): a plan points at its starting harvest, its logs at the plan.
    await pg.query(`UPDATE public.care_plans SET start_log_id = NULL WHERE tree_id LIKE 'Z%' OR start_log_id IN (SELECT log_id FROM public.task_logs WHERE ${scope})`);
    await pg.query(`DELETE FROM public.care_plan_actions WHERE plan_id IN (SELECT plan_id FROM public.care_plans WHERE tree_id LIKE 'Z%')
                    OR log_id IN (SELECT log_id FROM public.task_logs WHERE ${scope})`);
    await pg.query(`DELETE FROM public.task_logs WHERE correction_of_log_id IS NOT NULL AND ${scope}`);
    await pg.query(`DELETE FROM public.task_logs WHERE ${scope} OR case_id IN (SELECT case_id FROM public.problem_cases WHERE ${cases})`);
    await pg.query(`DELETE FROM public.problem_case_actions WHERE case_id IN (SELECT case_id FROM public.problem_cases WHERE ${cases})`);
    await pg.query(`DELETE FROM public.problem_cases WHERE ${cases}`);
    await pg.query(`DELETE FROM public.care_plans WHERE tree_id LIKE 'Z%' AND plan_id NOT IN (SELECT plan_id FROM public.task_logs WHERE plan_id IS NOT NULL)`);
    await pg.query(`DELETE FROM public.zone_routine_logs WHERE zone = 'Z' OR worker_id IN (SELECT id FROM auth.users WHERE email LIKE 'e2e\\_%')`);
    // Zone sprays (031): their treatment logs (on Z trees) are already gone above.
    await pg.query(`DELETE FROM public.zone_sprays WHERE zone = 'Z' OR worker_id IN (SELECT id FROM auth.users WHERE email LIKE 'e2e\\_%')`);
    await pg.query(`DELETE FROM public.trees WHERE tree_id LIKE 'Z%'`);
    // Direct deletes bypass the write RPCs that maintain the daily rollups — recompute them.
    await pg.query(`SELECT public.rollup_rebuild()`);
    await pg.query("COMMIT");
  } catch (err) {
    await pg.query("ROLLBACK");
    console.error("global-teardown: data cleanup failed:", err);
  } finally {
    await pg.end();
  }

  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  for (let page = 1; page <= 10; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) {
      console.error("global-teardown: listUsers failed:", error.message);
      return;
    }
    for (const user of data.users.filter((u) => u.email?.startsWith("e2e_"))) {
      const { error: delErr } = await admin.auth.admin.deleteUser(user.id);
      if (delErr) console.error(`  e2e cleanup: could not delete ${user.email}: ${delErr.message}`);
    }
    if (data.users.length < 200) break;
  }
}
