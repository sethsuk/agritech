import { readFileSync } from "fs";
import { resolve } from "path";
import { parseCsv } from "./treeCsv";

// The farm's product register (one row per product), produced by
// scripts/normalize-product-sheet.ts from the farm's sign-off workbook (tab 4) and, once it
// exists as a file, the full 59-product register. Read by `products:sync`.
export const PRODUCT_CSV_PATH = resolve(process.cwd(), "data/products.csv");

export const PRODUCT_CSV_COLUMNS = [
  "product_id", "name", "generic_name", "category", "form",
  "label_rate", "farm_rate", "measure_hint", "mixing_method",
  "dose_small", "dose_medium", "dose_large",
  "interval_days", "max_applications", "phi_days", "notes",
] as const;

export type ProductCsvRow = Record<(typeof PRODUCT_CSV_COLUMNS)[number], string>;

export const PRODUCT_CATEGORIES = ["fertilizer", "fungicide", "insecticide", "bio", "soil_amendment", "other"] as const;
export const PRODUCT_FORMS = ["powder", "liquid", "granule", "flake"] as const;
export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];
export type ProductForm = (typeof PRODUCT_FORMS)[number];

/** Register number as written on the farm's sheets ("#46", "46", "R046") → "R046". */
export function productIdFromRegister(value: string): string | null {
  const m = value.trim().match(/^(?:#|R)?\s*0*(\d{1,3})$/i);
  return m ? `R${m[1].padStart(3, "0")}` : null;
}

/** The sheet's รูปแบบ column → product_form. The first recognised word wins ("ผง/น้ำ" → powder). */
export function productFormFrom(value: string): ProductForm | null {
  const forms: [RegExp, ProductForm][] = [
    [/เกล็ด|flake/i, "flake"],
    [/เม็ด|granule/i, "granule"],
    [/ผง|powder|wp\b/i, "powder"],
    [/น้ำ|liquid|sc\b|ec\b/i, "liquid"],
  ];
  let best: { at: number; form: ProductForm } | null = null;
  for (const [re, form] of forms) {
    const m = value.match(re);
    if (m && m.index !== undefined && (!best || m.index < best.at)) best = { at: m.index, form };
  }
  return best?.form ?? null;
}

/**
 * Best guess at a product's category from its name (tab 4 has no category column). Returns
 * null when unsure — the normaliser lists those for a person to fill in, never guesses.
 */
export function guessCategory(name: string): ProductCategory | null {
  const rules: [RegExp, ProductCategory][] = [
    [/ไตรโคเดอร์มา|trichoderma|บาซิลลัส|bacillus|บีที\b|\bbt\b/i, "bio"],
    [/เฮกซะโคนาโซล|คลอโรทาโลนิล|คลอโรบิน|แมนโคเซบ|ฟอสอีทิล|อาลีเอท|เมทาแลกซิล|อะซอกซี|คอปเปอร์|fosetyl|metalaxyl|mancozeb|azoxystrobin|copper|hexaconazole|chlorothalonil/i, "fungicide"],
    [/อิมิดาโคลพริด|ไซเพอร์เมทริน|อะบาเมกติน|imidacloprid|cypermethrin|abamectin/i, "insecticide"],
    [/โดโลไมท์|ปูน|ฮิวมิ|humic|dolomite|lime/i, "soil_amendment"],
    [/\d+-\d+-\d+|แมกนีเซียม|สังกะสี|แคลเซียม|โบรอน|อะมิโน|สาหร่าย|เร่งราก|โกรว์รูธ|ปุ๋ย|magnesium|zinc|calcium|boron|amino|seaweed/i, "fertilizer"],
  ];
  for (const [re, cat] of rules) if (re.test(name)) return cat;
  return null;
}

/** A dose cell ("2 ลิตร", "1.5 กก.", "300 กรัม", "2 L") → {amount, unit}; blank → null. */
export function parseDose(value: string): { amount: number; unit: "L" | "kg" | "g" } | null {
  const v = value.trim().replace(",", ".");
  if (!v) return null;
  const m = v.match(/^(\d+(?:\.\d+)?)\s*([^\d\s.]+)\.?$/);
  if (!m) return null;
  const amount = Number(m[1]);
  if (!(amount > 0)) return null;
  // (\b doesn't work after Thai letters, so the unit is matched as a whole word here.)
  const units: Record<string, "L" | "kg" | "g"> = {
    "ลิตร": "L", "ล": "L", "l": "L", "litre": "L", "liter": "L",
    "กก": "kg", "กิโลกรัม": "kg", "kg": "kg",
    "กรัม": "g", "g": "g",
  };
  const unit = units[m[2].toLowerCase()];
  return unit ? { amount, unit } : null;
}

/** "7–14", "14", "" → the first whole number, or null. */
export function firstInt(value: string): number | null {
  const m = value.match(/\d+/);
  return m ? Number(m[0]) : null;
}

export function readProductCsv(path = PRODUCT_CSV_PATH): ProductCsvRow[] {
  const [header, ...rows] = parseCsv(readFileSync(path, "utf-8")).filter((r) => r.some((v) => v.trim()));
  const missing = PRODUCT_CSV_COLUMNS.filter((c) => !header.includes(c));
  if (missing.length) throw new Error(`${path}: missing column(s) ${missing.join(", ")}`);
  const seen = new Set<string>();
  return rows.map((r, i) => {
    const row = Object.fromEntries(PRODUCT_CSV_COLUMNS.map((c) => [c, (r[header.indexOf(c)] ?? "").trim()])) as ProductCsvRow;
    const where = `${path} line ${i + 2}`;
    if (!/^R\d{3}$/.test(row.product_id)) throw new Error(`${where}: product_id must be R### (got "${row.product_id}")`);
    if (seen.has(row.product_id)) throw new Error(`${where}: duplicate product_id ${row.product_id}`);
    seen.add(row.product_id);
    if (!row.name) throw new Error(`${where}: name is empty`);
    if (!(PRODUCT_CATEGORIES as readonly string[]).includes(row.category)) {
      throw new Error(`${where}: category must be one of ${PRODUCT_CATEGORIES.join(", ")} (got "${row.category}")`);
    }
    if (!(PRODUCT_FORMS as readonly string[]).includes(row.form)) {
      throw new Error(`${where}: form must be one of ${PRODUCT_FORMS.join(", ")} (got "${row.form}")`);
    }
    for (const d of ["dose_small", "dose_medium", "dose_large"] as const) {
      if (row[d] && !parseDose(row[d])) throw new Error(`${where}: ${d} "${row[d]}" is not like "2 L" / "1.5 kg" / "300 g"`);
    }
    for (const n of ["interval_days", "max_applications", "phi_days"] as const) {
      if (row[n] && !/^\d+$/.test(row[n])) throw new Error(`${where}: ${n} must be a whole number (got "${row[n]}")`);
    }
    return row;
  });
}
