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
