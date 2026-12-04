/**
 * Reads docs/TODO.md as a dependency graph and says what can be worked on.
 *
 *   npm run todo            ready / blocked / claimed / done summary
 *   npm run todo -- T-021   one task: its blockers and their state, who claimed it
 *
 * Exits non-zero if the file is malformed: a task without a `Blocked by` line, a duplicate ID,
 * a blocker that doesn't exist, or a cycle. A task is "claimed" when a remote branch
 * `task/T-NNN-*` exists (run `git fetch --prune` first for an up-to-date view).
 */
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

type Task = {
  id: string;
  title: string;
  state: "open" | "done" | "dropped";
  blockedBy: string[];
  line: number;
};

export function parseTodo(text: string): { tasks: Task[]; errors: string[] } {
  const tasks: Task[] = [];
  const errors: string[] = [];
  const lines = text.split("\n");
  let current: (Task & { sawBlockedBy: boolean }) | null = null;
  const finish = () => {
    if (current && !current.sawBlockedBy)
      errors.push(`line ${current.line}: ${current.id} has no "Blocked by" line (use "—" if none)`);
    if (current) tasks.push(current);
    current = null;
  };
  let inFence = false;
  lines.forEach((raw, i) => {
    if (/^\s*```/.test(raw)) inFence = !inFence;
    if (inFence || /^\s*```/.test(raw)) return; // the format example in a code block isn't a task
    const head = raw.match(/^- \[( |x|-)\] \*\*(T-\d{3})\*\*\s*(.*)$/);
    if (head) {
      finish();
      current = {
        id: head[2],
        title: head[3].replace(/`(area|size):[^`]*`/g, "").trim(),
        state: head[1] === "x" ? "done" : head[1] === "-" ? "dropped" : "open",
        blockedBy: [],
        line: i + 1,
        sawBlockedBy: false,
      };
      return;
    }
    if (!current) return;
    if (/^\S/.test(raw) || /^#/.test(raw)) return finish(); // left the task's sub-bullets
    const blocked = raw.match(/^\s+- Blocked by:\s*(.*)$/);
    if (blocked) {
      current.sawBlockedBy = true;
      current.blockedBy = [...blocked[1].matchAll(/T-\d{3}/g)].map((m) => m[0]);
    }
  });
  finish();

  const ids = new Map<string, Task>();
  for (const t of tasks) {
    if (ids.has(t.id)) errors.push(`line ${t.line}: duplicate ID ${t.id}`);
    ids.set(t.id, t);
  }
  for (const t of tasks)
    for (const b of t.blockedBy) {
      if (!ids.has(b)) errors.push(`line ${t.line}: ${t.id} is blocked by unknown ${b}`);
      if (b === t.id) errors.push(`line ${t.line}: ${t.id} blocks itself`);
    }

  // Cycle check (DFS, white/grey/black).
  const colour = new Map<string, 0 | 1 | 2>();
  const visit = (id: string, path: string[]): void => {
    if (colour.get(id) === 2) return;
    if (colour.get(id) === 1) {
      errors.push(`cycle: ${[...path.slice(path.indexOf(id)), id].join(" → ")}`);
      return;
    }
    colour.set(id, 1);
    for (const b of ids.get(id)?.blockedBy ?? []) if (ids.has(b)) visit(b, [...path, id]);
    colour.set(id, 2);
  };
  for (const t of tasks) visit(t.id, []);

  return { tasks, errors };
}

function claimedBranches(): Map<string, string> {
  const out = new Map<string, string>();
  try {
    const refs = execSync("git branch -r --list 'origin/task/T-*'", { encoding: "utf8" });
    for (const ref of refs.split("\n").map((r) => r.trim()).filter(Boolean)) {
      const m = ref.match(/task\/(T-\d{3})/);
      if (m) out.set(m[1], ref);
    }
  } catch {
    // not a git checkout / no remote — claims just aren't shown
  }
  return out;
}

function main() {
  const text = readFileSync(join(process.cwd(), "docs/TODO.md"), "utf8");
  const { tasks, errors } = parseTodo(text);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const claims = claimedBranches();
  const done = (id: string) => byId.get(id)?.state === "done";
  const waitingOn = (t: Task) => t.blockedBy.filter((b) => !done(b));

  const only = process.argv[2];
  if (only) {
    const t = byId.get(only);
    if (!t) return fail([`no task ${only}`]);
    const verdict =
      t.state !== "open" ? t.state : claims.has(t.id) ? `claimed (${claims.get(t.id)})`
        : waitingOn(t).length ? "BLOCKED" : "READY";
    console.log(`${t.id} ${t.title}\n  state: ${verdict}`);
    for (const b of t.blockedBy) {
      const bt = byId.get(b);
      const s = !bt ? "unknown" : bt.state === "done" ? "✓ done" : claims.has(b) ? "in progress" : "open";
      console.log(`  blocked by ${b} — ${s}${bt ? `  ${bt.title}` : ""}`);
    }
    const unblocks = tasks.filter((x) => x.blockedBy.includes(t.id)).map((x) => x.id);
    if (unblocks.length) console.log(`  unblocks: ${unblocks.join(", ")}`);
    return errors.length ? fail(errors) : undefined;
  }

  const open = tasks.filter((t) => t.state === "open");
  const ready = open.filter((t) => !claims.has(t.id) && !waitingOn(t).length);
  const claimed = open.filter((t) => claims.has(t.id));
  const blocked = open.filter((t) => !claims.has(t.id) && waitingOn(t).length);

  console.log(`READY (${ready.length}) — pick one of these`);
  for (const t of ready) console.log(`  ${t.id}  ${t.title}`);
  console.log(`\nIN PROGRESS (${claimed.length})`);
  for (const t of claimed) console.log(`  ${t.id}  ${t.title}  ← ${claims.get(t.id)}`);
  console.log(`\nBLOCKED (${blocked.length}) — do not start`);
  for (const t of blocked) console.log(`  ${t.id}  ${t.title}  ← waits on ${waitingOn(t).join(", ")}`);
  console.log(`\nDONE ${tasks.filter((t) => t.state === "done").length} · DROPPED ${tasks.filter((t) => t.state === "dropped").length}`);
  if (errors.length) fail(errors);
}

function fail(errors: string[]) {
  console.error(`\ndocs/TODO.md has problems:\n${errors.map((e) => `  ✗ ${e}`).join("\n")}`);
  process.exit(1);
}

if (process.argv[1]?.endsWith("todo.ts")) main();
