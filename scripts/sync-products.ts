/**
 * Make the database's product register match data/products.csv.
 *
 *   npm run products:sync                         → dry run against dev (.env.local): prints the diff
 *   npm run products:sync -- --apply              → writes it, in one transaction
 *   ENV_FILE=.env.prod npm run products:sync      → same, against prod
 *
 * - In the CSV, not in the DB → inserted as 'unverified', with its doses.
 * - In both → fields and doses updated from the CSV (a blank dose removes that size's dose).
 *   Changing a *verified* product's farm rate, measure, mixing method or doses un-verifies it
 *   (a trigger in 024) — the dry run says which. A retired product that is back in the CSV
 *   becomes 'unverified' again.
 * - In the DB, not in the CSV → retired (never deleted: plan steps and logs point at it).
 * Nothing here ever verifies a product: a manager does that in the app, after checking the rate.
 * Re-running after --apply is a no-op unless the CSV changed.
 */
import { Client } from "pg";
import { config } from "dotenv";
import { resolve } from "path";
import { parseDose, readProductCsv, type ProductCsvRow } from "./productCsv";

config({ path: resolve(process.cwd(), process.env.ENV_FILE ?? ".env.local"), quiet: true });

const APPLY = process.argv.includes("--apply");
const SIZES = ["small", "medium", "large"] as const;
const FIELDS = [
  "name", "generic_name", "category", "form", "label_rate", "farm_rate", "measure_hint", "mixing_method",
  "interval_days", "max_applications", "phi_days", "notes",
] as const;
// Fields whose change on a verified product un-verifies it (see 024's trigger).
const RATE_FIELDS = new Set<string>(["farm_rate", "measure_hint", "mixing_method"]);

type DbProduct = Record<(typeof FIELDS)[number], string | number | null> & { product_id: string; status: string };
type Dose = { amount: number; unit: string };

const blankToNull = (v: string) => (v === "" ? null : v);
const csvValue = (row: ProductCsvRow, f: (typeof FIELDS)[number]) =>
  ["interval_days", "max_applications", "phi_days"].includes(f) ? (row[f] ? Number(row[f]) : null) : blankToNull(row[f]);
const doseKey = (d: Dose | null | undefined) => (d ? `${Number(d.amount)} ${d.unit}` : "");

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set (ENV_FILE selects the env file)");
  const csv = readProductCsv();
  const client = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await client.connect();
  try {
    const db = new Map(
      (await client.query<DbProduct>(`SELECT product_id, status, ${FIELDS.join(", ")} FROM public.products`)).rows
        .map((p) => [p.product_id, p] as const),
    );
    const doses = new Map<string, Dose>();
    for (const d of (await client.query<{ product_id: string; size_class: string; amount: string; unit: string }>(
      "SELECT product_id, size_class, amount, unit FROM public.product_doses")).rows) {
      doses.set(`${d.product_id}/${d.size_class}`, { amount: Number(d.amount), unit: d.unit });
    }

    const inserts: ProductCsvRow[] = [];
    const updates: { row: ProductCsvRow; changes: string[]; unverifies: boolean; revive: boolean }[] = [];
    for (const row of csv) {
      const cur = db.get(row.product_id);
      if (!cur) { inserts.push(row); continue; }
      const changes: string[] = [];
      let unverifies = false;
      for (const f of FIELDS) {
        const want = csvValue(row, f);
        if (String(want ?? "") !== String(cur[f] ?? "")) {
          changes.push(`${f}: "${cur[f] ?? ""}" → "${want ?? ""}"`);
          if (RATE_FIELDS.has(f)) unverifies = true;
        }
      }
      for (const s of SIZES) {
        const want = doseKey(parseDose(row[`dose_${s}`]));
        const have = doseKey(doses.get(`${row.product_id}/${s}`));
        if (want !== have) { changes.push(`dose ${s}: "${have}" → "${want}"`); unverifies = true; }
      }
      const revive = cur.status === "retired";
      if (changes.length || revive) {
        updates.push({ row, changes, unverifies: unverifies && cur.status === "verified", revive });
      }
    }
    const inCsv = new Set(csv.map((r) => r.product_id));
    const retire = [...db.values()].filter((p) => !inCsv.has(p.product_id) && p.status !== "retired");

    console.log(`products.csv: ${csv.length} · database: ${db.size}`);
    console.log(`  + insert ${inserts.length}${inserts.length ? ": " + inserts.map((r) => `${r.product_id} ${r.name}`).join(", ") : ""}`);
    for (const u of updates) {
      console.log(`  ~ ${u.row.product_id} ${u.row.name}${u.revive ? " (retired → unverified)" : ""}${u.unverifies ? "  ⚠ will be UN-VERIFIED" : ""}`);
      for (const c of u.changes) console.log(`      ${c}`);
    }
    console.log(`  - retire ${retire.length}${retire.length ? ": " + retire.map((p) => `${p.product_id} ${p.name}`).join(", ") : ""}`);

    if (!APPLY) {
      console.log("\nDry run. Re-run with -- --apply to write.");
      return;
    }
    await client.query("BEGIN");
    const upsertDoses = async (row: ProductCsvRow) => {
      for (const s of SIZES) {
        const d = parseDose(row[`dose_${s}`]);
        const have = doses.get(`${row.product_id}/${s}`);
        if (doseKey(d) === doseKey(have)) continue;
        if (d) {
          await client.query(
            `INSERT INTO public.product_doses (product_id, size_class, amount, unit) VALUES ($1, $2, $3, $4)
             ON CONFLICT (product_id, size_class) DO UPDATE SET amount = EXCLUDED.amount, unit = EXCLUDED.unit`,
            [row.product_id, s, d.amount, d.unit]);
        } else {
          await client.query("DELETE FROM public.product_doses WHERE product_id = $1 AND size_class = $2", [row.product_id, s]);
        }
      }
    };
    for (const row of inserts) {
      await client.query(
        `INSERT INTO public.products (product_id, ${FIELDS.join(", ")}) VALUES ($1, ${FIELDS.map((_, i) => `$${i + 2}`).join(", ")})`,
        [row.product_id, ...FIELDS.map((f) => csvValue(row, f))]);
      await upsertDoses(row);
    }
    for (const u of updates) {
      await client.query(
        `UPDATE public.products SET ${FIELDS.map((f, i) => `${f} = $${i + 2}`).join(", ")}
           ${u.revive ? ", status = 'unverified', verified_by = NULL, verified_at = NULL" : ""}
         WHERE product_id = $1`,
        [u.row.product_id, ...FIELDS.map((f) => csvValue(u.row, f))]);
      await upsertDoses(u.row);
    }
    for (const p of retire) {
      await client.query("UPDATE public.products SET status = 'retired' WHERE product_id = $1", [p.product_id]);
    }
    await client.query("COMMIT");
    console.log("\n✓ applied");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(`❌  ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
