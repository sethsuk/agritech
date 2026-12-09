import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "fs";
import { join } from "path";
import { PRODUCT_PHOTOS } from "@/lib/productPhotos";

const seed = readFileSync(join(__dirname, "../../supabase/seed/03_problems.sql"), "utf8");

describe("product photos", () => {
  it.each(Object.entries(PRODUCT_PHOTOS))("%s → %s exists and is a seeded product", (id, path) => {
    expect(path).toMatch(/^\/products\/R\d+\.(jpg|png|webp)$/);
    expect(existsSync(join(__dirname, "../../public", path))).toBe(true);
    expect(seed).toContain(`('${id}',`);
  });
  it("has a test even when no photos are in yet", () => {
    expect(typeof PRODUCT_PHOTOS).toBe("object");
  });
});
