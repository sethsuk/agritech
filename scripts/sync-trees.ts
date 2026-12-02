/**
 * Make the database's zone A trees match the field survey (data/trees_zone_a.csv).
 *
 *   npm run trees:sync                          → dry run against dev (.env.local): prints the diff
 *   npm run trees:sync -- --apply               → writes it, in one transaction
 *   ENV_FILE=.env.prod npm run trees:sync       → same, against prod
 *
 * The CSV is the source of truth for which trees exist in zone A and their variety:
 * - In the CSV and the DB → variety set from the CSV (a blank one becomes "Unspecified",
 *   shown as ไม่ระบุ, never a guess); planted_date set when the CSV has one; a retired tree
 *   is reactivated. qr_code, lat/long and location_set_at are never touched.
 * - In the CSV, not in the DB (e.g. the AN section) → inserted with placeholder coordinates
 *   and location_set_at NULL (GPS check off until someone captures it on site). Needs a
 *   planted_date (NOT NULL): rows without one are listed and skipped — re-run once filled in.
 * - Zone A trees not in the CSV (the old placeholder grid) → deleted: they never existed on
 *   the farm. A tree that anything still points to (task_logs, sets, alerts, assignments) is
 *   listed instead, and --apply refuses until it's cleared (e.g. seed:demo -- --reset), so
 *   no real history is ever lost or orphaned.
 * Only zone A is read or written; the e2e zone Z and any other zone are left alone.
 * Re-running after --apply is a no-op unless the CSV changed.
 */
import { Client } from "pg";
import { config } from "dotenv";
import { resolve } from "path";
import { qrCodeForTreeId } from "../lib/treeId";
import { UNSPECIFIED_VARIETY } from "../lib/i18n/varieties";
import { readTreeCsv, type TreeCsvRow } from "./treeCsv";

config({ path: resolve(process.cwd(), process.env.ENV_FILE ?? ".env.local"), quiet: true });

const ZONE = "A";
const APPLY = process.argv.includes("--apply");

// Placeholder coordinates for inserted trees, on the same grid as supabase/seed/02_trees.ts.
// Not where the tree stands: location_set_at stays NULL, so the GPS check is skipped.
const BASE_LAT = 18.7;
const BASE_LONG = 98.9;
const SIDE_OFFSET: Record<string, number> = { L: 0, R: 0.002, N: 0.004 };
const placeholderLatLong = (t: TreeCsvRow) => ({
  lat: BASE_LAT + (SIDE_OFFSET[t.parsed.side] ?? 0) + t.parsed.rowNum * 0.00005,
  long: BASE_LONG + t.parsed.position * 0.00005,
});

type DbTree = { tree_id: string; variety: string; planted_date: string; status: string };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set (ENV_FILE selects the env file)");
  const csv = readTreeCsv();
  const badDates = csv.filter((t) => t.planted_date && !ISO_DATE.test(t.planted_date));
  if (badDates.length) {
    throw new Error(`planted_date must be YYYY-MM-DD: ${badDates.map((t) => `${t.tree_id}="${t.planted_date}"`).join(", ")}`);
  }
  const notZoneA = csv.filter((t) => t.parsed.zone !== ZONE);
  if (notZoneA.length) throw new Error(`CSV has trees outside zone ${ZONE}: ${notZoneA.map((t) => t.tree_id).join(", ")}`);

  const client = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await client.connect();
  try {
    const { rows } = await client.query<DbTree>(
      `SELECT tree_id, variety, to_char(planted_date, 'YYYY-MM-DD') AS planted_date, status::text AS status
       FROM public.trees WHERE zone = $1`,
      [ZONE],
    );
    const db = new Map(rows.map((r) => [r.tree_id, r]));
    const inCsv = new Set(csv.map((t) => t.tree_id));

    const updates: { t: TreeCsvRow; variety: string; plantedDate: string | null; reactivate: boolean; what: string[] }[] = [];
    const inserts: TreeCsvRow[] = [];
    const skipped: string[] = [];
    const notReactivated: string[] = [];

    for (const t of csv) {
      const variety = t.variety || UNSPECIFIED_VARIETY;
      const existing = db.get(t.tree_id);
      if (!existing) {
        if (t.planted_date) inserts.push(t);
        else skipped.push(t.tree_id);
        continue;
      }
      const what: string[] = [];
      if (existing.variety !== variety) what.push(`variety ${existing.variety} → ${variety}`);
      const plantedDate = t.planted_date && t.planted_date !== existing.planted_date ? t.planted_date : null;
      if (plantedDate) what.push(`planted ${existing.planted_date} → ${plantedDate}`);
      const reactivate = existing.status === "retired";
      if (reactivate) what.push("reactivate");
      if (existing.status === "dead") notReactivated.push(t.tree_id);
      if (what.length) updates.push({ t, variety, plantedDate, reactivate, what });
    }
    const missing = rows.filter((r) => !inCsv.has(r.tree_id)).map((r) => r.tree_id);
    const { rows: refRows } = await client.query<{ tree_id: string }>(
      `SELECT DISTINCT tree_id FROM (
         SELECT tree_id FROM public.task_logs UNION ALL SELECT tree_id FROM public.sets
         UNION ALL SELECT tree_id FROM public.alerts UNION ALL SELECT tree_id FROM public.assignments
       ) refs WHERE tree_id = ANY($1)`,
      [missing],
    );
    const referenced = refRows.map((r) => r.tree_id).sort();
    const remove = missing.filter((id) => !referenced.includes(id));

    const target = process.env.ENV_FILE ?? ".env.local";
    console.log(`${APPLY ? "Applying" : "Dry run"} against ${target}: ${csv.length} trees in the CSV, ${rows.length} zone ${ZONE} trees in the DB\n`);
    const varietyChanges = updates.filter((u) => u.what.some((w) => w.startsWith("variety"))).length;
    const unspecified = updates.filter((u) => u.variety === UNSPECIFIED_VARIETY).length;
    console.log(`  update   ${updates.length} trees (${varietyChanges} variety, of which ${unspecified} → ${UNSPECIFIED_VARIETY}; ` +
      `${updates.filter((u) => u.plantedDate).length} planted_date; ${updates.filter((u) => u.reactivate).length} reactivated)`);
    for (const u of updates.slice(0, 5)) console.log(`             ${u.t.tree_id}: ${u.what.join(", ")}`);
    if (updates.length > 5) console.log(`             … and ${updates.length - 5} more`);
    console.log(`  insert   ${inserts.length} trees${inserts.length ? `: ${preview(inserts.map((t) => t.tree_id))}` : ""}`);
    console.log(`  delete   ${remove.length} trees not in the survey${remove.length ? `: ${preview(remove)}` : ""}`);
    if (referenced.length) {
      console.log(`\n  ⛔ ${referenced.length} trees not in the survey still have logs/sets/alerts/assignments: ${preview(referenced)}` +
        `\n     Clear that data first (e.g. seed:demo -- --reset); --apply refuses until then.`);
    }
    if (skipped.length) {
      console.log(`\n  ⚠ ${skipped.length} new trees NOT inserted — no planted_date in the CSV yet: ${preview(skipped)}`);
    }
    if (notReactivated.length) {
      console.log(`  ⚠ ${notReactivated.length} trees are marked dead in the DB but listed in the survey (left dead): ${preview(notReactivated)}`);
    }

    if (!APPLY) {
      console.log("\nNothing written. Re-run with --apply to write these changes.");
      return;
    }
    if (referenced.length) throw new Error("refusing to apply: trees not in the survey still have data (see above)");

    await client.query("BEGIN");
    try {
      for (const u of updates) {
        await client.query(
          `UPDATE public.trees SET variety = $2,
             planted_date = COALESCE($3::date, planted_date),
             status = CASE WHEN $4 THEN 'active'::tree_status ELSE status END,
             retired_date = CASE WHEN $4 THEN NULL ELSE retired_date END
           WHERE tree_id = $1`,
          [u.t.tree_id, u.variety, u.plantedDate, u.reactivate],
        );
      }
      for (const t of inserts) {
        const { lat, long } = placeholderLatLong(t);
        await client.query(
          `INSERT INTO public.trees (tree_id, qr_code, lat, long, zone, side, row_num, position, variety, planted_date, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'active')`,
          [t.tree_id, qrCodeForTreeId(t.tree_id), lat, long, t.parsed.zone, t.parsed.side, t.parsed.rowNum,
            t.parsed.position, t.variety || UNSPECIFIED_VARIETY, t.planted_date],
        );
      }
      if (remove.length) {
        await client.query(`DELETE FROM public.trees WHERE zone = $2 AND tree_id = ANY($1)`, [remove, ZONE]);
      }
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    }
    console.log(`\n✓ Written: ${updates.length} updated, ${inserts.length} inserted, ${remove.length} deleted.`);
  } finally {
    await client.end();
  }
}

function preview(ids: string[]): string {
  return ids.length <= 8 ? ids.join(", ") : `${ids.slice(0, 8).join(", ")} … (+${ids.length - 8})`;
}

main().catch((err) => { console.error("❌", err instanceof Error ? err.message : err); process.exit(1); });
