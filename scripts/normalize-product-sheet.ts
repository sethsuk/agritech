/**
 * Turn the farm's product sheet (a CSV export of tab "4. ผลิตภัณฑ์และอัตรา" of the sign-off
 * workbook, or the same columns from the full register) into data/products.csv.
 *
 *   npx tsx scripts/normalize-product-sheet.ts "trees_data/<export>.csv"
 *
 * Columns are found by their Thai header (เลขทะเบียน, ผลิตภัณฑ์, รูปแบบ, อัตราตามฉลาก, อัตราผสม
 * ที่ไร่ใช้, ตวง…, วิธีผสม…, ปริมาณต่อต้น: ต้นเล็ก / ต้นกลาง / ต้นใหญ่, ใช้ซ้ำทุกกี่วัน, ใช้ได้
 * สูงสุดกี่ครั้ง, เว้นก่อนเก็บเกี่ยว, หมายเหตุ). Rows without a register number are skipped.
 *
 * The sheet has no category column, so it's guessed from the product name; a name it can't
 * place becomes "other" and is listed — fix it in data/products.csv by hand. Re-running keeps
 * any category / form / generic_name already in data/products.csv, so hand fixes survive.
 * Blank farm rates and doses stay blank: products:sync loads them as unverified, and only a
 * person can verify a product (in the app), never this script.
 */
import { existsSync, readFileSync, writeFileSync } from "fs";
import { csvLine, parseCsv } from "./treeCsv";
import {
  PRODUCT_CSV_COLUMNS, PRODUCT_CSV_PATH, type ProductCsvRow,
  firstInt, guessCategory, parseDose, productFormFrom, productIdFromRegister, readProductCsv,
} from "./productCsv";

const HEADERS: Record<string, RegExp> = {
  register: /^เลขทะเบียน|^register/i,
  name: /^ผลิตภัณฑ์$|^ชื่อผลิตภัณฑ์|^product/i,
  form: /^รูปแบบ/,
  label_rate: /^อัตราตามฉลาก/,
  farm_rate: /^อัตราผสมที่ไร่ใช้/,
  measure_hint: /^ตวง/,
  mixing_method: /^วิธีผสม/,
  dose_small: /ต้นเล็ก/,
  dose_medium: /ต้นกลาง/,
  dose_large: /ต้นใหญ่/,
  interval_days: /^ใช้ซ้ำทุกกี่วัน/,
  max_applications: /^ใช้ได้สูงสุด/,
  phi_days: /^เว้นก่อนเก็บเกี่ยว/,
  notes: /^หมายเหตุ/,
};

export function normalizeProductSheet(csvText: string, previous: Map<string, ProductCsvRow>) {
  const rows = parseCsv(csvText).filter((r) => r.some((v) => v.trim()));
  const headerIdx = rows.findIndex((r) => r.some((c) => HEADERS.register.test(c.trim())));
  if (headerIdx < 0) throw new Error("no header row with a เลขทะเบียน (register number) column");
  const header = rows[headerIdx].map((c) => c.trim());
  const col = Object.fromEntries(
    Object.entries(HEADERS).map(([k, re]) => [k, header.findIndex((h) => re.test(h))]),
  ) as Record<keyof typeof HEADERS, number>;
  for (const k of ["register", "name", "form"] as const) {
    if (col[k] < 0) throw new Error(`no "${k}" column in the header: ${header.join(" | ")}`);
  }
  const cell = (r: string[], k: keyof typeof HEADERS) => (col[k] >= 0 ? (r[col[k]] ?? "").trim() : "");

  const out: ProductCsvRow[] = [];
  const uncategorised: string[] = [];
  const badForm: string[] = [];
  const badDose: string[] = [];
  for (const r of rows.slice(headerIdx + 1)) {
    const id = productIdFromRegister(cell(r, "register"));
    if (!id) continue;
    const name = cell(r, "name");
    const prev = previous.get(id);
    let category = prev?.category || guessCategory(name);
    if (!category) { category = "other"; uncategorised.push(`${id} ${name}`); }
    let form = prev?.form || productFormFrom(cell(r, "form"));
    if (!form) { form = "liquid"; badForm.push(`${id} "${cell(r, "form")}"`); }
    const dose = (k: "dose_small" | "dose_medium" | "dose_large") => {
      const raw = cell(r, k);
      const d = parseDose(raw);
      if (raw && !d) badDose.push(`${id} ${k} "${raw}"`);
      return d ? `${d.amount} ${d.unit}` : "";
    };
    const int = (k: "interval_days" | "max_applications" | "phi_days") => {
      const n = firstInt(cell(r, k));
      return n === null ? "" : String(n);
    };
    out.push({
      product_id: id,
      name,
      generic_name: prev?.generic_name ?? "",
      category,
      form,
      label_rate: cell(r, "label_rate"),
      farm_rate: cell(r, "farm_rate"),
      measure_hint: cell(r, "measure_hint"),
      mixing_method: cell(r, "mixing_method"),
      dose_small: dose("dose_small"),
      dose_medium: dose("dose_medium"),
      dose_large: dose("dose_large"),
      interval_days: int("interval_days"),
      max_applications: int("max_applications"),
      phi_days: int("phi_days"),
      notes: cell(r, "notes"),
    });
  }
  out.sort((a, b) => a.product_id.localeCompare(b.product_id));
  return { rows: out, uncategorised, badForm, badDose };
}

function main() {
  const input = process.argv[2];
  if (!input) {
    console.error('usage: npx tsx scripts/normalize-product-sheet.ts "trees_data/<export>.csv"');
    process.exit(1);
  }
  const previous = new Map(
    existsSync(PRODUCT_CSV_PATH) ? readProductCsv().map((p) => [p.product_id, p] as const) : [],
  );
  const { rows, uncategorised, badForm, badDose } = normalizeProductSheet(readFileSync(input, "utf-8"), previous);
  writeFileSync(
    PRODUCT_CSV_PATH,
    [csvLine([...PRODUCT_CSV_COLUMNS]), ...rows.map((r) => csvLine(PRODUCT_CSV_COLUMNS.map((c) => r[c])))].join("\n") + "\n",
  );
  const complete = rows.filter((r) => r.farm_rate && r.dose_small && r.dose_medium && r.dose_large).length;
  console.log(`✓ ${rows.length} products → ${PRODUCT_CSV_PATH} (${complete} with a farm rate and all three doses)`);
  if (uncategorised.length) console.log(`⚠ category unknown, set to "other" — fix by hand:\n  ${uncategorised.join("\n  ")}`);
  if (badForm.length) console.log(`⚠ form not recognised, set to "liquid" — fix by hand:\n  ${badForm.join("\n  ")}`);
  if (badDose.length) console.log(`⚠ dose not understood, left blank:\n  ${badDose.join("\n  ")}`);
}

if (process.argv[1]?.endsWith("normalize-product-sheet.ts")) main();
