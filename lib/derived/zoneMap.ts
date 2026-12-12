/**
 * Zone A as a schematic, laid out like the farm's own drawn map
 * (docs/features/assets/zone-a-farm-map.jpg): AL rows run left from the road, AR rows right,
 * AN is the block of diagonal rows on the far right. Row 1 is at the bottom.
 * Built from row_num / position, never from GPS: per-tree fixes are too rough (CLAUDE.md).
 * Units are tree spacings; the page scales them.
 */

export type MapTree = { tree_id: string; side: string; row_num: number; position: number };
export type MapDot = { tree_id: string; x: number; y: number };
export type MapLabel = { text: string; x: number; y: number; anchor: "start" | "middle" | "end" };

const ROAD = 3; // tree spacings between the last AL tree and the first AR tree (room for AR labels)
const AN_GAP = 2;
const AN_SLANT = 0.55; // an AN row steps this far left per tree, so it runs top-right → bottom-left
const AN_STEP = 0.85;

export function zoneALayout(trees: MapTree[]): { dots: MapDot[]; labels: MapLabel[]; width: number; height: number } {
  const rows = new Map<string, number>(); // "AL3" → highest position in that row
  for (const t of trees) {
    const key = `${t.side}${t.row_num}`;
    rows.set(key, Math.max(rows.get(key) ?? 0, t.position));
  }
  const rowLen = (side: string, row: number) => rows.get(`${side}${row}`) ?? 0;
  const of = (side: string) => trees.filter((t) => t.side === side);
  const max = (xs: number[]) => xs.reduce((a, b) => Math.max(a, b), 0);

  const alWidth = max(of("L").map((t) => rowLen("L", t.row_num))) + 2; // + room for the row label
  const arX = alWidth + ROAD;
  const arWidth = max(of("R").map((t) => t.position));
  const topRow = max([...of("L"), ...of("R")].map((t) => t.row_num));
  const anRows = max(of("N").map((t) => t.row_num));
  const anLong = max(of("N").map((t) => t.position));
  const anX = arX + arWidth + AN_GAP;
  const anY = Math.max(1, topRow - 18); // beside the middle of AR, as on the farm's map

  const dots: MapDot[] = [];
  for (const t of trees) {
    if (t.side === "L") {
      // Rows end at the road; position 1 is the far end, where the farm's map puts the label.
      dots.push({ tree_id: t.tree_id, x: alWidth - rowLen("L", t.row_num) + t.position - 1, y: topRow - t.row_num });
    } else if (t.side === "R") {
      dots.push({ tree_id: t.tree_id, x: arX + t.position - 1, y: topRow - t.row_num });
    } else if (t.side === "N") {
      const col = anRows - t.row_num; // AN6 on the left … AN1 on the right
      dots.push({ tree_id: t.tree_id, x: anX + col + (anLong - t.position) * AN_SLANT, y: anY + t.position * AN_STEP });
    }
  }

  const labels: MapLabel[] = [];
  for (const key of rows.keys()) {
    const side = key[0];
    const row = Number(key.slice(1));
    if (side === "L") labels.push({ text: `AL${row}`, x: alWidth - rowLen("L", row) - 0.8, y: topRow - row, anchor: "end" });
    else if (side === "R") labels.push({ text: `AR${row}`, x: arX - 0.8, y: topRow - row, anchor: "end" });
    else if (side === "N") labels.push({ text: `AN${row}`, x: anX + (anRows - row) + anLong * AN_SLANT, y: anY - 0.2, anchor: "middle" });
  }

  const width = max(dots.map((d) => d.x)) + 1;
  const height = max(dots.map((d) => d.y)) + 1;
  return { dots, labels, width, height };
}
