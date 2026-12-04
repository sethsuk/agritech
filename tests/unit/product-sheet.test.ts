import { describe, expect, it } from "vitest";
import { firstInt, guessCategory, parseDose, productFormFrom, productIdFromRegister } from "../../scripts/productCsv";
import { normalizeProductSheet } from "../../scripts/normalize-product-sheet";

describe("product sheet parsing", () => {
  it("turns register numbers into product ids", () => {
    expect(productIdFromRegister("#46")).toBe("R046");
    expect(productIdFromRegister("5")).toBe("R005");
    expect(productIdFromRegister("R120")).toBe("R120");
    expect(productIdFromRegister("ไตรโคเดอร์มา")).toBeNull();
  });

  it("reads the form column", () => {
    expect(productFormFrom("เกล็ด/เม็ด")).toBe("flake");
    expect(productFormFrom("เม็ด (หว่าน)")).toBe("granule");
    expect(productFormFrom("ผง/น้ำ")).toBe("powder");
    expect(productFormFrom("น้ำ")).toBe("liquid");
    expect(productFormFrom("?")).toBeNull();
  });

  it("guesses categories only when sure", () => {
    expect(guessCategory("ฟอสอีทิล-อะลูมิเนียม 80%")).toBe("fungicide");
    expect(guessCategory("CHARLEEPHATE 16-16-16 + กำมะถัน 2%")).toBe("fertilizer");
    expect(guessCategory("โดโลไมท์ 100% ตรามั่งคั่ง")).toBe("soil_amendment");
    expect(guessCategory("เอชริน ฮิวมิค")).toBe("soil_amendment");
    expect(guessCategory("ไตรโคเดอร์มา")).toBe("bio");
    expect(guessCategory("ผลิตภัณฑ์ลึกลับ")).toBeNull();
  });

  it("parses Thai and English dose cells", () => {
    expect(parseDose("2 ลิตร")).toEqual({ amount: 2, unit: "L" });
    expect(parseDose("1.5 กก.")).toEqual({ amount: 1.5, unit: "kg" });
    expect(parseDose("300 กรัม")).toEqual({ amount: 300, unit: "g" });
    expect(parseDose("2 L")).toEqual({ amount: 2, unit: "L" });
    expect(parseDose("")).toBeNull();
    expect(parseDose("ตามฉลาก")).toBeNull();
    expect(parseDose("0 kg")).toBeNull();
    expect(firstInt("7–14")).toBe(7);
  });
});

describe("normalizeProductSheet", () => {
  const sheet = [
    "ตาราง 4 (title row)",
    "เลขทะเบียน,ผลิตภัณฑ์,รูปแบบ,อัตราตามฉลาก (อ้างอิง),อัตราผสมที่ไร่ใช้ (ต่อน้ำ 20 ลิตร),ตวงเป็นช้อน / ฝา / ถ้วย,วิธีผสมหรือละลาย,ปริมาณต่อต้น: ต้นเล็ก,ปริมาณต่อต้น: ต้นกลาง,ปริมาณต่อต้น: ต้นใหญ่,ใช้ซ้ำทุกกี่วัน,ใช้ได้สูงสุดกี่ครั้ง,เว้นก่อนเก็บเกี่ยว (วัน),หมายเหตุ",
    '#46,"ฟอสอีทิล-อะลูมิเนียม 80%",ผง,"30–50 กรัม/น้ำ 20 ลิตร",40 g / 20 L,3 ช้อนแกง,ละลายน้ำ,1 ลิตร,2 ลิตร,4 ลิตร,14,3,7,',
    "#99,ผลิตภัณฑ์ลึกลับ,?,,,,,,,ตามฉลาก,,,,",
    "ไม่มีเลข,ข้าม,น้ำ,,,,,,,,,,,",
  ].join("\n");

  it("normalises rows, flags what it couldn't read, and skips rows without a number", () => {
    const { rows, uncategorised, badForm, badDose } = normalizeProductSheet(sheet, new Map());
    expect(rows.map((r) => r.product_id)).toEqual(["R046", "R099"]);
    expect(rows[0]).toMatchObject({
      category: "fungicide", form: "powder", farm_rate: "40 g / 20 L",
      dose_small: "1 L", dose_medium: "2 L", dose_large: "4 L", interval_days: "14", max_applications: "3", phi_days: "7",
    });
    expect(uncategorised).toEqual(["R099 ผลิตภัณฑ์ลึกลับ"]);
    expect(badForm).toEqual(['R099 "?"']);
    expect(badDose).toEqual(['R099 dose_large "ตามฉลาก"']);
  });

  it("keeps hand-fixed category and form from the previous CSV", () => {
    const prev = new Map([["R099", { category: "insecticide", form: "granule", generic_name: "x" } as never]]);
    const { rows, uncategorised } = normalizeProductSheet(sheet, prev);
    expect(rows[1]).toMatchObject({ category: "insecticide", form: "granule", generic_name: "x" });
    expect(uncategorised).toEqual([]);
  });
});
