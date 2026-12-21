import { describe, expect, it } from "vitest";
import { fixSurveyTypos, plantedDateFor, surveyAge } from "@/scripts/treeCsv";

describe("field survey rules", () => {
  it("planted date is 1 January of the planting year, counted back from the survey year", () => {
    expect(plantedDateFor("7", "")).toBe("2019-01-01");
    expect(plantedDateFor("5", "ต้นคู่")).toBe("2021-01-01");
  });

  it("a year written in the note beats the age", () => {
    expect(plantedDateFor("1", "ปลูก2026")).toBe("2026-01-01");
    expect(plantedDateFor("3", "ปลูกทดแทน 2023")).toBe("2023-01-01");
  });

  it("a new planting with no year and no age is a year old, planted in the survey year", () => {
    const age = surveyAge("", "ปลูกใหม่ต้นคู่");
    expect(age).toBe("1");
    expect(plantedDateFor(age, "ปลูกใหม่ต้นคู่")).toBe("2026-01-01");
    expect(surveyAge("", "")).toBe("");
    expect(plantedDateFor("", "")).toBe("");
  });

  it("fixes the sheet's known typos", () => {
    expect(fixSurveyTypos("ต้นคู้")).toBe("ต้นคู่");
    expect(fixSurveyTypos("ไม่ค่อนสวย")).toBe("ไม่ค่อยสวย");
  });
});

describe("zones B to E (the farm's sheets, Dec 2026)", () => {
  it("lists every tree once, with the sheet's counts per section", async () => {
    const { readAllTreeCsvs } = await import("@/scripts/treeCsv");
    const trees = readAllTreeCsvs(); // throws on a duplicate across files
    const count = (key: string) => trees.filter((t) => `${t.parsed.zone}${t.parsed.side}` === key).length;
    expect(count("B")).toBe(52);
    expect(count("C")).toBe(78);
    expect(count("D")).toBe(256);
    expect(count("EL")).toBe(85); // 89 on the sheet, minus EL1-16..19: no trees behind those labels (farm, 21 Dec 2026)
    expect(count("ER")).toBe(290); // 291 on the sheet, minus ER16-11 (same)
    // No age or variety in the sheets: left blank, never guessed.
    expect(trees.filter((t) => t.parsed.zone !== "A").every((t) => !t.planted_date && !t.variety)).toBe(true);
  });
});
