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
