import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

/**
 * Task-definition seeds keep each form's fields as a JSON array inside a SQL string literal
 * ('[ … ]'). A bare apostrophe in any label ("can't", "each one's") ends the literal early
 * and db:migrate fails on prod — it happened twice in Dec 2026. Every form's JSON must
 * also parse.
 */
describe("01_task_definitions.sql", () => {
  const sql = readFileSync(join(process.cwd(), "supabase/seed/01_task_definitions.sql"), "utf-8");
  const blocks = [...sql.matchAll(/'\[\s*\n([\s\S]*?)\n \]'/g)].map((m) => m[1]);

  it("has form field blocks", () => expect(blocks.length).toBeGreaterThan(10));

  it("no bare apostrophe inside a form's JSON", () => {
    for (const b of blocks) {
      const bare = b.replace(/''/g, "").match(/.{0,30}'.{0,30}/);
      expect(bare?.[0] ?? null).toBeNull();
    }
  });

  it("every form's fields are valid JSON", () => {
    for (const b of blocks) expect(() => JSON.parse(`[${b.replace(/''/g, "'")}]`)).not.toThrow();
  });
});
