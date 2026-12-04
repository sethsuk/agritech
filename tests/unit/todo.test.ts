import { describe, expect, it } from "vitest";
import { parseTodo } from "../../scripts/todo";

const task = (id: string, blockedBy: string, box = " ") =>
  `- [${box}] **${id}** Title ${id} \`area:sql\`\n  - Blocked by: ${blockedBy}\n`;

describe("parseTodo", () => {
  it("reads IDs, state and blockers", () => {
    const { tasks, errors } = parseTodo(task("T-001", "—", "x") + task("T-002", "T-001"));
    expect(errors).toEqual([]);
    expect(tasks.map((t) => [t.id, t.state, t.blockedBy])).toEqual([
      ["T-001", "done", []],
      ["T-002", "open", ["T-001"]],
    ]);
  });

  it("ignores the example inside a code fence", () => {
    const { tasks } = parseTodo("```markdown\n" + task("T-999", "—") + "```\n" + task("T-001", "—"));
    expect(tasks.map((t) => t.id)).toEqual(["T-001"]);
  });

  it("requires a Blocked by line", () => {
    const { errors } = parseTodo("- [ ] **T-001** No blockers line\n  - Why: x\n");
    expect(errors[0]).toMatch(/no "Blocked by"/);
  });

  it("flags unknown blockers, duplicates and cycles", () => {
    expect(parseTodo(task("T-001", "T-404")).errors[0]).toMatch(/unknown T-404/);
    expect(parseTodo(task("T-001", "—") + task("T-001", "—")).errors[0]).toMatch(/duplicate/);
    const cyc = parseTodo(task("T-001", "T-002") + task("T-002", "T-001")).errors;
    expect(cyc.some((e) => e.startsWith("cycle"))).toBe(true);
  });
});
