/**
 * Open problem cases for the problems the field survey recorded (data/trees_zone_a.csv,
 * `problem` column), so they show up in the crew lead's list with a treatment plan.
 *
 *   npx tsx scripts/open-survey-cases.ts                         → dry run against dev: prints the plan
 *   npx tsx scripts/open-survey-cases.ts --apply --actor <email> → opens them, in one transaction
 *   ENV_FILE=.env.prod npx tsx scripts/open-survey-cases.ts …    → same, against prod
 *
 * Mapping (survey text → problem type), severity 1 for all — the survey has no severity;
 * the crew lead sets it on each case:
 *   รากเน่า, เริ่มพบอาการรากเน่า → root_rot      แคระ → stunting
 *   ใบเหลือง, ใบไม่สวย          → unknown ("not sure": the crew lead diagnoses)
 *   หนอนเจาะ                    → longhorn_borer, SKIPPED when the notes say แก้ไขแล้ว
 * Anything else is listed as unmapped, never guessed. A tree that already has a live case
 * of that problem is skipped, so re-running is a no-op. Plans start now (the run's time):
 * starting them on the survey date would make every first step overdue at once.
 * Cases are opened through manager_open_case (026): no report log, no alert.
 */
import { Client } from "pg";
import { config } from "dotenv";
import { resolve } from "path";
import { readTreeCsv } from "./treeCsv";

config({ path: resolve(process.cwd(), process.env.ENV_FILE ?? ".env.local"), quiet: true });

const MAPPING: Record<string, string> = {
  "รากเน่า": "root_rot",
  "เริ่มพบอาการรากเน่า": "root_rot",
  "แคระ": "stunting",
  "ใบเหลือง": "unknown",
  "ใบไม่สวย": "unknown",
  "หนอนเจาะ": "longhorn_borer",
};
const FIXED_NOTE = "แก้ไขแล้ว";
const SURVEY_DATE_TH = "1 ธ.ค. 2569";

async function main() {
  const apply = process.argv.includes("--apply");
  const actorArg = process.argv[process.argv.indexOf("--actor") + 1];
  const rows = readTreeCsv().filter((r) => r.problem.trim() !== "");

  const plan: { tree: string; type: string; note: string }[] = [];
  const skipped: string[] = [];
  const unmapped: string[] = [];
  for (const r of rows) {
    const type = MAPPING[r.problem.trim()];
    if (!type) { unmapped.push(`${r.tree_id}: ${r.problem}`); continue; }
    if (r.notes.includes(FIXED_NOTE)) { skipped.push(`${r.tree_id}: ${r.problem} (${r.notes})`); continue; }
    const extra = [r.condition, r.notes].filter((x) => x && x !== "ปกติ").join("; ");
    plan.push({ tree: r.tree_id, type, note: `จากการสำรวจ ${SURVEY_DATE_TH}: ${r.problem}${extra ? ` (${extra})` : ""}` });
  }

  const pg = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await pg.connect();
  try {
    const live = await pg.query<{ tree_id: string; problem_type_id: string }>(
      "SELECT tree_id, problem_type_id FROM public.problem_cases WHERE status IN ('open', 'ready_to_close')");
    const isLive = new Set(live.rows.map((x) => `${x.tree_id}|${x.problem_type_id}`));
    const todo = plan.filter((p) => !isLive.has(`${p.tree}|${p.type}`));

    const byType = todo.reduce<Record<string, number>>((m, p) => ({ ...m, [p.type]: (m[p.type] ?? 0) + 1 }), {});
    console.log(`To open (${todo.length}):`, byType);
    for (const p of todo) console.log(`  ${p.tree.padEnd(8)} ${p.type.padEnd(15)} ${p.note}`);
    if (plan.length > todo.length) console.log(`Already open, skipped: ${plan.length - todo.length}`);
    if (skipped.length) console.log(`Skipped (already fixed per the survey):\n  ${skipped.join("\n  ")}`);
    if (unmapped.length) console.log(`Unmapped (not opened):\n  ${unmapped.join("\n  ")}`);

    if (!apply) { console.log("\nDry run. Re-run with --apply --actor <manager or owner email> to open them."); return; }
    if (!actorArg || actorArg.startsWith("--")) throw new Error("--apply needs --actor <email of a manager/owner>");
    const actor = await pg.query<{ id: string }>(
      `SELECT u.id FROM public.users u JOIN auth.users a ON a.id = u.id
       WHERE lower(a.email) = lower($1) AND u.role IN ('manager', 'owner')`, [actorArg]);
    if (!actor.rows[0]) throw new Error(`no manager/owner with email ${actorArg}`);

    await pg.query("BEGIN");
    for (const p of todo) {
      const r = await pg.query<{ r: { error?: string } }>(
        "SELECT public.manager_open_case($1, $2, 1, $3, $4) AS r", [p.tree, p.type, actor.rows[0].id, p.note]);
      if (r.rows[0].r.error) throw new Error(`${p.tree} ${p.type}: ${r.rows[0].r.error}`);
    }
    await pg.query("COMMIT");
    console.log(`\nOpened ${todo.length} cases.`);
  } catch (err) {
    await pg.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    await pg.end();
  }
}

main().catch((err) => { console.error("❌", err instanceof Error ? err.message : err); process.exit(1); });
