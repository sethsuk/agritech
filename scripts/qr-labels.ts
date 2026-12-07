/**
 * Printable QR labels for the trees, to be laminated and attached in the field.
 *
 *   npm run qr:labels                       → qr-labels/AL.pdf, AR.pdf, AN.pdf, D.pdf, EL.pdf… (one per section)
 *   npm run qr:labels -- --sections D,EL,ER → only those sections
 *   npm run qr:labels -- --sample AL1-1     → qr-labels/sample.pdf (one label, to check before printing all)
 *
 * Reads every data/trees_*.csv. A section is a zone + side ("AL"), or just the zone ("D") for a
 * zone without sides. Each label: QR, tree code, and "พันธุ์ : <variety_th>" when the survey
 * records a variety (no line otherwise: labels are laminated, so nothing can be written in).
 * A4, 2 × 2 labels per page with dashed cut lines; every tree row
 * starts a new page with a heading, so the pages for one row can be handed to one person.
 * The QR encodes qrCodeForTreeId() — the same value stored in trees.qr_code and matched by
 * /api/trees/[id] — so a label scans as soon as its tree exists in the database.
 */
import { mkdirSync, readFileSync, writeFileSync } from "fs";
import { resolve } from "path";
import QRCode from "qrcode";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { parseTreeId, qrCodeForTreeId } from "../lib/treeId";
import { readAllTreeCsvs } from "./treeCsv";

const OUT_DIR = resolve(process.cwd(), "qr-labels");

const MM = 72 / 25.4;
const PAGE_W = 210 * MM;
const PAGE_H = 297 * MM;
const MARGIN_X = 10 * MM;
const MARGIN_TOP = 8 * MM;
const HEADER_H = 12 * MM;
const MARGIN_BOTTOM = 10 * MM;
const COLS = 2;
const ROWS = 2;
const PER_PAGE = COLS * ROWS;
const CELL_W = (PAGE_W - 2 * MARGIN_X) / COLS;
const CELL_H = (PAGE_H - MARGIN_TOP - HEADER_H - MARGIN_BOTTOM) / ROWS;
const QR_SIZE = 85 * MM; // includes the 4-module quiet zone
const ID_FONT_SIZE = 40;
const VARIETY_FONT_SIZE = 24;
// Noto Sans Thai (OFL), the app's Thai font: Helvetica has no Thai glyphs.
const THAI_FONT_PATH = resolve(process.cwd(), "scripts/fonts/NotoSansThai-Bold.ttf");

const INK = rgb(0.06, 0.09, 0.16);
const CUT = rgb(0.75, 0.75, 0.75);

type Fonts = { bold: PDFFont; regular: PDFFont; thai: PDFFont };

// Second line under the tree code: the variety as the field team wrote it (variety_th).
// Omitted when the survey has none — laminated labels can't be written on.
function varietyLine(varietyTh: string): string | null {
  return varietyTh.trim() ? `พันธุ์ : ${varietyTh.trim()}` : null;
}

async function qrPng(value: string): Promise<Buffer> {
  // Q (25% recovery) so a label still reads through laminate glare, dirt or a scratch.
  return QRCode.toBuffer(value, { errorCorrectionLevel: "Q", margin: 4, width: 800, type: "png" });
}

// Bottom-left corner of grid slot `slot` (0 = top-left, left to right, then down).
function slotOrigin(slot: number): { x: number; y: number } {
  const col = slot % COLS;
  const row = Math.floor(slot / COLS);
  return { x: MARGIN_X + col * CELL_W, y: PAGE_H - MARGIN_TOP - HEADER_H - (row + 1) * CELL_H };
}

async function drawLabel(
  doc: PDFDocument, page: PDFPage, fonts: Fonts, tree: { id: string; varietyTh: string }, x: number, y: number,
) {
  const treeId = tree.id;
  page.drawRectangle({
    x, y, width: CELL_W, height: CELL_H,
    borderColor: CUT, borderWidth: 0.5, borderDashArray: [3, 3],
  });

  const img = await doc.embedPng(await qrPng(qrCodeForTreeId(treeId)));
  const textGap = 3 * MM;
  const lineGap = 2 * MM;
  const variety = varietyLine(tree.varietyTh);
  const blockH = QR_SIZE + textGap + ID_FONT_SIZE + (variety ? lineGap + VARIETY_FONT_SIZE : 0);
  const top = y + (CELL_H + blockH) / 2;
  page.drawImage(img, { x: x + (CELL_W - QR_SIZE) / 2, y: top - QR_SIZE, width: QR_SIZE, height: QR_SIZE });

  const w = fonts.bold.widthOfTextAtSize(treeId, ID_FONT_SIZE);
  const idBaseline = top - QR_SIZE - textGap - ID_FONT_SIZE * 0.75;
  page.drawText(treeId, {
    x: x + (CELL_W - w) / 2,
    y: idBaseline,
    size: ID_FONT_SIZE, font: fonts.bold, color: INK,
  });

  if (!variety) return;
  // Noto Sans Thai has no ":" (or other Latin), so split into runs: Thai script in the Thai
  // font, everything else in Helvetica Bold.
  const runs = (variety.match(/[\u0E00-\u0E7F ]+|[^\u0E00-\u0E7F ]+/g) ?? [])
    .map((text) => ({ text, font: /[\u0E00-\u0E7F]/.test(text) || text.trim() === "" ? fonts.thai : fonts.bold }));
  const vw = runs.reduce((n, r) => n + r.font.widthOfTextAtSize(r.text, VARIETY_FONT_SIZE), 0);
  let vx = x + (CELL_W - vw) / 2;
  const vy = idBaseline - ID_FONT_SIZE * 0.25 - lineGap - VARIETY_FONT_SIZE * 0.8;
  for (const r of runs) {
    page.drawText(r.text, { x: vx, y: vy, size: VARIETY_FONT_SIZE, font: r.font, color: INK });
    vx += r.font.widthOfTextAtSize(r.text, VARIETY_FONT_SIZE);
  }
}

function drawHeader(page: PDFPage, fonts: Fonts, title: string, right: string) {
  const y = PAGE_H - MARGIN_TOP - HEADER_H + 3 * MM;
  page.drawText(title, { x: MARGIN_X, y, size: 14, font: fonts.bold, color: INK });
  const w = fonts.regular.widthOfTextAtSize(right, 10);
  page.drawText(right, { x: PAGE_W - MARGIN_X - w, y, size: 10, font: fonts.regular, color: INK });
}

async function newDoc() {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const fonts = {
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
    regular: await doc.embedFont(StandardFonts.Helvetica),
    thai: await doc.embedFont(readFileSync(THAI_FONT_PATH), { subset: true }),
  };
  return { doc, fonts };
}

async function sample(treeId: string) {
  const id = treeId.trim().toUpperCase();
  if (!parseTreeId(id)) throw new Error(`invalid tree ID "${treeId}"`);
  const row = readAllTreeCsvs().find((t) => t.tree_id === id);
  const { doc, fonts } = await newDoc();
  doc.setTitle(`QR label sample ${id}`);
  const page = doc.addPage([PAGE_W, PAGE_H]);
  drawHeader(page, fonts, `Sample label - ${id}`, `QR content: ${qrCodeForTreeId(id)}`);
  // Centred on the page so the sample shows one label at its real printed size.
  await drawLabel(doc, page, fonts, { id, varietyTh: row?.variety_th ?? "" }, (PAGE_W - CELL_W) / 2, (PAGE_H - CELL_H) / 2);
  const out = resolve(OUT_DIR, "sample.pdf");
  writeFileSync(out, await doc.save());
  console.log(`✓ ${out}`);
}

async function all(only: Set<string> | null) {
  const trees = readAllTreeCsvs().filter((t) => !only || only.has(`${t.parsed.zone}${t.parsed.side}`));
  if (!trees.length) throw new Error("no trees in the selected sections");
  const varietyTh = new Map(trees.map((t) => [t.tree_id, t.variety_th]));
  const sections = new Map<string, Map<number, string[]>>();
  for (const t of trees) {
    const key = `${t.parsed.zone}${t.parsed.side}`;
    const rows = sections.get(key) ?? new Map<number, string[]>();
    const list = rows.get(t.parsed.rowNum) ?? [];
    list.push(t.tree_id);
    rows.set(t.parsed.rowNum, list);
    sections.set(key, rows);
  }

  let totalLabels = 0;
  for (const [section, rows] of [...sections].sort(([a], [b]) => a.localeCompare(b))) {
    const { doc, fonts } = await newDoc();
    doc.setTitle(`Tree QR labels - ${section}`);
    const sortedRows = [...rows].sort(([a], [b]) => a - b);
    const totalPages = sortedRows.reduce((n, [, ids]) => n + Math.ceil(ids.length / PER_PAGE), 0);
    let pageNo = 0;
    let labels = 0;
    for (const [rowNum, ids] of sortedRows) {
      ids.sort((a, b) => parseTreeId(a)!.position - parseTreeId(b)!.position);
      const rowPages = Math.ceil(ids.length / PER_PAGE);
      for (let p = 0; p < rowPages; p++) {
        pageNo++;
        const page = doc.addPage([PAGE_W, PAGE_H]);
        const part = rowPages > 1 ? ` (${p + 1}/${rowPages})` : "";
        drawHeader(page, fonts, `${section} - Row ${rowNum}${part}`, `${ids.length} trees in row  ·  page ${pageNo}/${totalPages}`);
        const chunk = ids.slice(p * PER_PAGE, (p + 1) * PER_PAGE);
        for (let i = 0; i < chunk.length; i++) {
          const { x, y } = slotOrigin(i);
          await drawLabel(doc, page, fonts, { id: chunk[i], varietyTh: varietyTh.get(chunk[i]) ?? "" }, x, y);
        }
        labels += chunk.length;
      }
    }
    const out = resolve(OUT_DIR, `${section}.pdf`);
    writeFileSync(out, await doc.save());
    console.log(`✓ ${out}  ${labels} labels, ${totalPages} pages`);
    totalLabels += labels;
  }
  console.log(`\n${totalLabels} labels total (CSVs have ${trees.length} trees${only ? " in those sections" : ""}).`);
  if (totalLabels !== trees.length) throw new Error("label count does not match tree count");
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  const i = process.argv.indexOf("--sample");
  if (i !== -1) await sample(process.argv[i + 1] ?? "AL1-1");
  else {
    const j = process.argv.indexOf("--sections");
    await all(j !== -1 ? new Set((process.argv[j + 1] ?? "").toUpperCase().split(",").filter(Boolean)) : null);
  }
}

main().catch((err) => { console.error("❌", err instanceof Error ? err.message : err); process.exit(1); });
