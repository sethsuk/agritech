import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { zoneALayout, type MapTree } from "../../lib/derived/zoneMap";
import { parseTreeId } from "../../lib/treeId";

// The real zone A survey: 578 trees.
const trees: MapTree[] = readFileSync("data/trees_zone_a.csv", "utf8").trim().split("\n").slice(1)
  .map((line) => line.split(",")[0])
  .map((id) => { const p = parseTreeId(id)!; return { tree_id: id, side: p.side, row_num: p.rowNum, position: p.position }; });

describe("zoneALayout", () => {
  const { dots, labels, width, height } = zoneALayout(trees);
  const at = (id: string) => dots.find((d) => d.tree_id === id)!;

  it("places every tree once, no two on the same spot", () => {
    expect(dots).toHaveLength(trees.length);
    const spots = new Set(dots.map((d) => `${d.x.toFixed(2)},${d.y.toFixed(2)}`));
    expect(spots.size).toBe(trees.length);
    for (const d of dots) expect(d.x >= 0 && d.x < width && d.y >= 0 && d.y < height).toBe(true);
  });

  it("lays rows out like the farm's map", () => {
    expect(at("AL1-1").y).toBeGreaterThan(at("AL23-1").y); // row 1 at the bottom
    expect(at("AL1-23").x).toBe(at("AL23-4").x); // AL rows end at the road
    expect(at("AL1-23").x).toBeLessThan(at("AR1-1").x); // the road between AL and AR
    expect(at("AR1-1").x).toBe(at("AR22-1").x); // AR rows start at the road
    expect(at("AR17-15").x).toBeLessThan(at("AN6-1").x); // AN to the right of AR
    expect(at("AN6-1").x).toBeGreaterThan(at("AN6-12").x); // AN rows slant down-left
    expect(at("AN6-1").y).toBeLessThan(at("AN6-12").y);
  });

  it("labels each row once", () => {
    expect(labels.map((l) => l.text)).toContain("AL23");
    expect(labels.map((l) => l.text)).toContain("AN1");
    expect(new Set(labels.map((l) => l.text)).size).toBe(labels.length);
  });
});
