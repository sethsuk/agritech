/**
 * Seed zone A's durian trees from the field survey, data/trees_zone_a.csv
 * (AL, AR and the newer AN section; see scripts/normalize-tree-sheet.ts).
 * Run: npm run db:seed:trees
 *
 * Seeds an EMPTY trees table only. To bring an existing database in line with the
 * survey (update varieties, add new trees, retire ones not in it), use
 * `npm run trees:sync` instead — it never needs a wipe.
 *
 * Coordinates are placeholders on a grid (location_set_at stays NULL, so the GPS check is
 * skipped until someone captures each tree's real spot). Where the survey has no value:
 * variety → "Unspecified" (shown as ไม่ระบุ), planted_date → 2018-03-15, a placeholder
 * because the column is NOT NULL. trees:sync never invents a date; it skips such trees.
 *
 * To reseed from scratch, wipe the table first — this also clears dependent
 * task_logs/sets/alerts/assignments:
 *   psql $DATABASE_URL -c "TRUNCATE public.trees CASCADE;"
 */
import { Client } from "pg";
import { config } from "dotenv";
import { resolve } from "path";
import { qrCodeForTreeId } from "../../lib/treeId";
import { UNSPECIFIED_VARIETY } from "../../lib/i18n/varieties";
import { readTreeCsv } from "../../scripts/treeCsv";

config({ path: resolve(process.cwd(), process.env.ENV_FILE ?? ".env.local"), quiet: true });

const BASE_LAT = 18.7000;
const BASE_LONG = 98.9000;
const SIDE_OFFSET: Record<string, number> = { L: 0, R: 0.002, N: 0.004 }; // same grid as scripts/sync-trees.ts
const PLACEHOLDER_PLANTED_DATE = "2018-03-15";

async function seed() {
  const trees = readTreeCsv();
  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();

  const { rows: existing } = await client.query("SELECT COUNT(*) FROM trees");
  if (Number(existing[0].count) > 0) {
    console.log(`Trees already seeded (${existing[0].count} rows). Skipping.`);
    console.log("To match the field survey without a wipe: npm run trees:sync");
    await client.end();
    return;
  }

  const bySection = new Map<string, number>();
  for (const t of trees) {
    const { zone, side, rowNum, position } = t.parsed;
    await client.query(
      `INSERT INTO trees (tree_id, qr_code, lat, long, zone, side, row_num, position, variety, status, planted_date)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'active',$10)`,
      [
        t.tree_id, qrCodeForTreeId(t.tree_id),
        BASE_LAT + (SIDE_OFFSET[side] ?? 0) + rowNum * 0.00005, BASE_LONG + position * 0.00005,
        zone, side, rowNum, position,
        t.variety || UNSPECIFIED_VARIETY, t.planted_date || PLACEHOLDER_PLANTED_DATE,
      ],
    );
    bySection.set(`${zone}${side}`, (bySection.get(`${zone}${side}`) ?? 0) + 1);
  }

  await client.end();
  for (const [section, n] of bySection) console.log(`  ${section}: ${n} trees ✓`);
  console.log(`\n✅  ${trees.length} trees inserted from data/trees_zone_a.csv.`);
  console.log("   Sample IDs to try: AL1-1, AR1-1, AN1-1");
}

seed().catch((err) => { console.error("Error:", err.message); process.exit(1); });
