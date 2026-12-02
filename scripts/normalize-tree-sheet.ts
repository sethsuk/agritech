/**
 * Turn the field team's zone survey (Google Sheet → CSV export) into data/trees_zone_a.csv,
 * one row per tree.
 *
 *   npx tsx scripts/normalize-tree-sheet.ts "trees_data/<export>.csv"
 *
 * The sheet is a wide grid laid out like the field: every 6 columns are one tree —
 * code, age (years), variety (Thai), condition, problem, notes — and header rows
 * ("อายุ(ปี)", …) separate the sections.
 *
 * The owner's rules for the survey (treeCsv.ts):
 * - known typos are fixed (ต้นคู้ → ต้นคู่, ไม่ค่อนสวย → ไม่ค่อยสวย);
 * - a new planting (note contains ปลูก) with no age is age 1;
 * - a tree with no condition filled in is ปกติ;
 * - planted_date = 1 January of the planting year (plantedDateFor) — the sheet has only ages.
 * Condition / problem / notes are otherwise kept as the farm wrote them. A twin tree (ต้นคู่:
 * a second tree planted beside a failing one) shares one QR code and is one tree.
 * Re-running overwrites data/trees_zone_a.csv but keeps any planted_date / variety already
 * filled in there for the same tree, so a real date typed in later is never overwritten.
 */
import { existsSync, readFileSync, writeFileSync } from "fs";
import { parseTreeId } from "../lib/treeId";
import {
  TREE_CSV_COLUMNS, TREE_CSV_PATH, csvLine, fixSurveyTypos, parseCsv, plantedDateFor,
  readTreeCsv, surveyAge,
} from "./treeCsv";

// Thai variety names in the survey → the romanized name stored in trees.variety
// (see lib/i18n/varieties.ts). An unknown name stops the script rather than guessing.
const VARIETY_TH: Record<string, string> = {
  "หมอนทอง": "Monthong",
  "ก้านยาว": "Kanyao",
  "ชะนี": "Chanee",
  "พวงมณี": "Puangmanee",
};

const BLOCK = 6;

function main() {
  const input = process.argv[2];
  if (!input) throw new Error("usage: tsx scripts/normalize-tree-sheet.ts <sheet export.csv>");

  const previous = existsSync(TREE_CSV_PATH)
    ? new Map(readTreeCsv().map((r) => [r.tree_id, r]))
    : new Map();

  const grid = parseCsv(readFileSync(input, "utf-8"));
  const out: Record<string, string>[] = [];
  const seen = new Set<string>();
  const problems: string[] = [];

  grid.forEach((cells, r) => {
    for (let c = 0; c < cells.length; c += BLOCK) {
      const [code = "", rawAge = "", varietyTh = "", rawCondition = "", problem = "", notes = ""] =
        cells.slice(c, c + BLOCK).map((v) => fixSurveyTypos(v.trim()));
      const age = surveyAge(rawAge, notes);
      const condition = rawCondition || "ปกติ";
      if (!code) continue;
      if (code === "อายุ(ปี)" || !/^[A-Za-z]/.test(code)) continue; // header cells
      const treeId = code.toUpperCase();
      const where = `row ${r + 1}, column ${c + 1}`;
      if (!parseTreeId(treeId)) { problems.push(`${where}: invalid tree code "${code}"`); continue; }
      if (seen.has(treeId)) { problems.push(`${where}: duplicate tree code ${treeId}`); continue; }
      seen.add(treeId);

      let variety = "";
      if (varietyTh) {
        variety = VARIETY_TH[varietyTh] ?? "";
        if (!variety) problems.push(`${where}: unknown variety "${varietyTh}" for ${treeId}`);
      }
      const prev = previous.get(treeId);
      out.push({
        tree_id: treeId,
        age_years: age,
        variety_th: varietyTh,
        variety: variety || prev?.variety || "",
        planted_date: prev?.planted_date || plantedDateFor(age, notes),
        condition,
        problem,
        notes,
      });
    }
  });

  if (problems.length) throw new Error(`fix the sheet first:\n  ${problems.join("\n  ")}`);

  out.sort((a, b) => {
    const pa = parseTreeId(a.tree_id)!;
    const pb = parseTreeId(b.tree_id)!;
    return pa.zone.localeCompare(pb.zone) || pa.side.localeCompare(pb.side)
      || pa.rowNum - pb.rowNum || pa.position - pb.position;
  });

  const lines = [TREE_CSV_COLUMNS.join(","), ...out.map((row) => csvLine(TREE_CSV_COLUMNS.map((k) => row[k])))];
  writeFileSync(TREE_CSV_PATH, lines.join("\n") + "\n");

  const count = (f: (r: Record<string, string>) => boolean) => out.filter(f).length;
  const bySection = new Map<string, number>();
  for (const r of out) { const k = r.tree_id.slice(0, 2); bySection.set(k, (bySection.get(k) ?? 0) + 1); }
  console.log(`✓ ${TREE_CSV_PATH}: ${out.length} trees (${[...bySection].map(([k, n]) => `${k} ${n}`).join(", ")})`);
  console.log(`  missing variety: ${count((r) => !r.variety)}, missing planted_date: ${count((r) => !r.planted_date)}`);
}

try { main(); } catch (err) { console.error("❌", err instanceof Error ? err.message : err); process.exit(1); }
