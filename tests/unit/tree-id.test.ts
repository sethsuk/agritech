import { describe, expect, it } from "vitest";
import { parseTreeId, parseZoneKey, qrCodeForTreeId } from "@/lib/treeId";
import { UNSPECIFIED_VARIETY, canonicalVariety, varietyName } from "@/lib/i18n/varieties";

describe("canonicalVariety", () => {
  it("stores a known cultivar's romanized name whatever language it was typed in", () => {
    expect(canonicalVariety(" หมอนทอง ")).toBe("Monthong");
    expect(canonicalVariety("ก้านยาว")).toBe("Kanyao");
    expect(canonicalVariety("monthong")).toBe("Monthong");
    expect(canonicalVariety("Musang King")).toBe("Musang King");
  });
});

describe("tree IDs", () => {
  it("parses all three sections of zone A, including the newer AN", () => {
    expect(parseTreeId("AL13-7")).toEqual({ zone: "A", side: "L", rowNum: 13, position: 7 });
    expect(parseTreeId("AR22-23")).toEqual({ zone: "A", side: "R", rowNum: 22, position: 23 });
    expect(parseTreeId("an3-12")).toEqual({ zone: "A", side: "N", rowNum: 3, position: 12 });
  });

  it("parses a zone without sides (zone D: no L/R/N letter) as side ''", () => {
    expect(parseTreeId("D1-1")).toEqual({ zone: "D", side: "", rowNum: 1, position: 1 });
    expect(parseTreeId("d19-5")).toEqual({ zone: "D", side: "", rowNum: 19, position: 5 });
    expect(parseTreeId("ER24-10")).toEqual({ zone: "E", side: "R", rowNum: 24, position: 10 });
    expect(qrCodeForTreeId("D1-1")).toBe("QR_D1-1_v1");
  });

  it("rejects other sides and malformed codes", () => {
    expect(parseTreeId("AX1-1")).toBeNull();
    expect(parseTreeId("AL1")).toBeNull();
    expect(parseTreeId("AL123-1")).toBeNull();
  });

  it("parses zone keys used by the zone filters", () => {
    expect(parseZoneKey("AN")).toEqual({ zone: "A", side: "N" });
    expect(parseZoneKey("D")).toEqual({ zone: "D", side: "" });
    expect(parseZoneKey("AX")).toBeNull();
    expect(parseZoneKey("")).toBeNull();
  });

  it("encodes the QR value the labels print and /api/trees/[id] matches", () => {
    expect(qrCodeForTreeId("AN3-12")).toBe("QR_AN3-12_v1");
  });
});

describe("varieties", () => {
  it("shows an unrecorded variety as 'not specified', never a guessed cultivar", () => {
    expect(varietyName(UNSPECIFIED_VARIETY, "th")).toBe("ไม่ระบุ");
    expect(varietyName(UNSPECIFIED_VARIETY, "en")).toBe("Not specified");
    expect(varietyName("Kanyao", "th")).toBe("ก้านยาว");
    expect(varietyName("Some local cultivar", "th")).toBe("Some local cultivar");
  });
});
