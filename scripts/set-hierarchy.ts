/**
 * One-off setup for the staff hierarchy (owner, Dec 2026; docs in CLAUDE.md "Auth & role routing").
 *
 *   ENV_FILE=.env.prod npx tsx scripts/set-hierarchy.ts              # dry run: prints what it would change
 *   ENV_FILE=.env.prod npx tsx scripts/set-hierarchy.ts --apply      # step 1: zones, teams, deactivations
 *   ENV_FILE=.env.prod npx tsx scripts/set-hierarchy.ts --roles --apply
 *                                                                    # step 2 (AFTER the deploy): admins + dev account
 *
 * Step 1 is safe before the deploy (the old code ignores zone_sides / supervisor_id).
 * Step 2 must come after: the old code would send an admin to /today.
 * Re-runnable: it sets absolute values. Names are the usernames (the part before @farm.local).
 */
import { Client } from "pg";
import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";
import ws from "ws";

(globalThis as { WebSocket?: unknown }).WebSocket ??= ws;
config({ path: process.env.ENV_FILE ?? ".env.local", quiet: true });

const apply = process.argv.includes("--apply");
const roles = process.argv.includes("--roles");

/** Supervisors → the zone sides they look after (farm, 21 Dec 2026). */
const ZONES: Record<string, string[]> = {
  mongkol: ["AL", "AN", "AR"],
  kyawmin: ["B", "C", "D", "EL", "ER"],
};
/** Worker → their supervisor's username. Zaw Phyoe Wai is a new worker on no team yet. */
const TEAMS: Record<string, string> = {
  thant: "mongkol", thin: "mongkol", minaung: "mongkol",
  wai: "kyawmin", myo: "kyawmin",
};
/** Left the farm (the farm's word): deactivated, history kept. */
const DEACTIVATE = ["kyawswin"];
/** Step 2 */
const ADMINS = ["taengmo", "lek", "yao", "nam"];
const DEV_ACCOUNT = "seth";

async function main() {
  const pg = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await pg.connect();
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  console.log(apply ? "APPLYING" : "DRY RUN (add --apply to write)", roles ? "— step 2 (roles)" : "— step 1 (zones, teams)", "\n");

  const { rows: users } = await pg.query<{ id: string; username: string; role: string; name: string; zone_sides: string[] | null; supervisor_id: string | null; active: boolean | null }>(
    `SELECT u.id, split_part(a.email, '@', 1) AS username, u.role::text, u.display_name AS name, u.zone_sides,
            w.supervisor_id, w.active
     FROM public.users u JOIN auth.users a ON a.id = u.id LEFT JOIN public.workers w ON w.worker_id = u.id`);
  const by = new Map(users.map((u) => [u.username, u]));
  const need = (name: string) => {
    const u = by.get(name);
    if (!u) throw new Error(`no account with username "${name}"`);
    return u;
  };

  await pg.query("BEGIN");
  try {
    if (!roles) {
      for (const [name, sides] of Object.entries(ZONES)) {
        const u = need(name);
        if (u.role !== "manager") throw new Error(`${name} is ${u.role}, expected a supervisor (manager)`);
        console.log(`zones     ${name.padEnd(9)} ${JSON.stringify(u.zone_sides)} → ${JSON.stringify(sides)}`);
        if (apply) await pg.query("UPDATE public.users SET zone_sides = $2 WHERE id = $1", [u.id, sides]);
      }
      for (const [name, sup] of Object.entries(TEAMS)) {
        const u = need(name), s = need(sup);
        if (u.role !== "worker") throw new Error(`${name} is ${u.role}, expected a worker`);
        console.log(`team      ${name.padEnd(9)} ${u.supervisor_id ? "(has a team)" : "(none)"} → ${sup}`);
        if (apply) await pg.query("UPDATE public.workers SET supervisor_id = $2 WHERE worker_id = $1", [u.id, s.id]);
      }
      for (const name of DEACTIVATE) {
        const u = need(name);
        console.log(`deactivate ${name} (${u.name}) — active now: ${u.active}`);
        if (apply) {
          await pg.query("UPDATE public.workers SET active = FALSE WHERE worker_id = $1", [u.id]);
          const { error } = await admin.auth.admin.updateUserById(u.id, { ban_duration: "876000h" });
          if (error) throw new Error(`ban ${name}: ${error.message}`);
        }
      }
    } else {
      for (const name of ADMINS) {
        const u = need(name);
        console.log(`role      ${name.padEnd(9)} ${u.role} → admin`);
        if (apply) await pg.query("UPDATE public.users SET role = 'admin', zone_sides = NULL WHERE id = $1", [u.id]);
      }
      const dev = by.get(DEV_ACCOUNT);
      if (dev) {
        const { rows: [uses] } = await pg.query(
          `SELECT (SELECT count(*) FROM public.task_logs WHERE worker_id = $1 OR amended_by = $1) AS logs,
                  (SELECT count(*) FROM public.alerts WHERE resolution_resolved_by = $1) AS alerts,
                  (SELECT count(*) FROM public.problem_case_assignments WHERE assigned_by = $1 OR worker_id = $1) AS assignments`, [dev.id]);
        console.log(`delete    ${DEV_ACCOUNT} (${dev.name}) — logs ${uses.logs}, alerts ${uses.alerts}, assignments ${uses.assignments}`);
        if (apply) {
          if (Number(uses.logs) + Number(uses.alerts) + Number(uses.assignments) > 0) throw new Error(`${DEV_ACCOUNT} has records — not deleting`);
          const { error } = await admin.auth.admin.deleteUser(dev.id);
          if (error) throw new Error(`delete ${DEV_ACCOUNT}: ${error.message}`);
        }
      } else console.log(`delete    ${DEV_ACCOUNT} — already gone`);
    }
    await pg.query(apply ? "COMMIT" : "ROLLBACK");
  } catch (err) {
    await pg.query("ROLLBACK");
    throw err;
  } finally {
    await pg.end();
  }
  console.log(apply ? "\n✅ done" : "\n(dry run — nothing written)");
}

main().catch((e) => { console.error("❌", e instanceof Error ? e.message : e); process.exit(1); });
