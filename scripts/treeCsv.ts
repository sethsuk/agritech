import { readFileSync } from "fs";
import { resolve } from "path";
import { parseTreeId, type ParsedTreeId } from "../lib/treeId";

// The cleaned field survey (one row per tree), produced by scripts/normalize-tree-sheet.ts
// from the field team's Google Sheet. Read by the QR label generator, the tree sync and the
// dev tree seed, so all three agree on what trees exist.
export const TREE_CSV_PATH = resolve(process.cwd(), "data/trees_zone_a.csv");

export const TREE_CSV_COLUMNS = [
  "tree_id", "age_years", "variety_th", "variety", "planted_date", "condition", "problem", "notes",
] as const;

export type TreeCsvRow = Record<(typeof TREE_CSV_COLUMNS)[number], string> & { parsed: ParsedTreeId };

// Minimal RFC 4180 parser: quoted fields, doubled quotes, commas/newlines inside quotes.
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += ch;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows;
}

export function csvLine(values: string[]): string {
  return values.map((v) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(",");
}

export function readTreeCsv(path = TREE_CSV_PATH): TreeCsvRow[] {
  const [header, ...rows] = parseCsv(readFileSync(path, "utf-8")).filter((r) => r.some((v) => v.trim()));
  const missing = TREE_CSV_COLUMNS.filter((c) => !header.includes(c));
  if (missing.length) throw new Error(`${path}: missing column(s) ${missing.join(", ")}`);

  const seen = new Set<string>();
  return rows.map((r, i) => {
    const cols = Object.fromEntries(TREE_CSV_COLUMNS.map((c) => [c, (r[header.indexOf(c)] ?? "").trim()])) as
      Omit<TreeCsvRow, "parsed">;
    cols.tree_id = cols.tree_id.toUpperCase();
    const parsed = parseTreeId(cols.tree_id);
    if (!parsed) throw new Error(`${path} line ${i + 2}: invalid tree_id "${cols.tree_id}"`);
    if (seen.has(cols.tree_id)) throw new Error(`${path} line ${i + 2}: duplicate tree_id ${cols.tree_id}`);
    seen.add(cols.tree_id);
    return { ...cols, parsed };
  });
}

// --- Survey rules (the owner's decisions, Dec 2026) ---

// The year the field survey was taken: ages in the sheet count back from it. A constant, not
// "this year", so re-running the normalizer later doesn't shift every planted date.
export const SURVEY_YEAR = 2026;

const TYPOS: [RegExp, string][] = [
  [/ต้นคู้/g, "ต้นคู่"],
  [/ไม่ค่อนสวย/g, "ไม่ค่อยสวย"],
];

export function fixSurveyTypos(text: string): string {
  return TYPOS.reduce((s, [from, to]) => s.replace(from, to), text);
}

/** A note like "ปลูก2026", "ปลูกใหม่" or "ปลูกทดแทน 2023" marks a (re)planted young tree. */
export const isNewPlanting = (notes: string) => notes.includes("ปลูก");

/** A new planting with no age in the sheet is a year old. */
export function surveyAge(age: string, notes: string): string {
  return !age && isNewPlanting(notes) ? "1" : age;
}

/**
 * The survey only records age, so the planted date is 1 January of the planting year: the
 * year written in the note when there is one ("ปลูกทดแทน 2023"); SURVEY_YEAR for any other
 * new planting (the sheet's own ones say "ปลูก2026"); else SURVEY_YEAR − age.
 * Only the year matters to the farm. Returns "" when none of these is known.
 */
export function plantedDateFor(age: string, notes: string): string {
  const noted = /(\d{4})/.exec(notes)?.[1];
  const years = Number.parseInt(age, 10);
  const year = noted ? Number(noted)
    : isNewPlanting(notes) ? SURVEY_YEAR
    : Number.isFinite(years) ? SURVEY_YEAR - years
    : null;
  return year ? `${year}-01-01` : "";
}
