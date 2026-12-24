import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "fs";
import { join, relative } from "path";

/**
 * Every API route uses the service-role client, which bypasses RLS, so the gate call is the
 * ONLY authorization (CLAUDE.md "Auth & role routing"). These checks read the route files and
 * fail when a new handler forgets its gate, or a supervisor route forgets the zone scope.
 */

const ROOT = join(process.cwd(), "app/api");

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return routeFiles(path);
    return name === "route.ts" ? [path] : [];
  });
}

const files = routeFiles(ROOT).map((path) => ({
  path: relative(process.cwd(), path),
  src: readFileSync(path, "utf8"),
}));

/** Public on purpose: the uptime check answers without a session. */
const PUBLIC = new Set(["app/api/health/route.ts"]);

/** Supervisor routes limited to the caller's team (workers.supervisor_id) instead of zones. */
const TEAM_SCOPED = new Set([
  "app/api/manager/workers/route.ts",
  "app/api/manager/workers/[workerId]/route.ts",
]);

/** Each exported handler's body: from `export … function GET(` to the next export. */
function handlers(src: string): { name: string; body: string }[] {
  const re = /^export (?:async )?function (GET|POST|PUT|PATCH|DELETE)\b/gm;
  const starts = [...src.matchAll(re)].map((m) => ({ name: m[1], at: m.index! }));
  return starts.map((s, i) => ({ name: s.name, body: src.slice(s.at, starts[i + 1]?.at ?? src.length) }));
}

describe("API route gates", () => {
  it("finds the routes", () => {
    expect(files.length).toBeGreaterThan(30);
  });

  for (const { path, src } of files) {
    if (PUBLIC.has(path)) continue;
    for (const h of handlers(src)) {
      it(`${path} ${h.name} calls a require* gate`, () => {
        // getSession() alone is not enough: it doesn't refuse deactivated accounts.
        expect(h.body).toMatch(/await require[A-Z][A-Za-z]*\(\)/);
      });
    }
  }

  for (const { path, src } of files.filter((f) => f.path.startsWith("app/api/manager/"))) {
    it(`${path} is staff-only`, () => {
      expect(src).not.toMatch(/await require(FieldWork|Worker)\(\)/);
    });
    it(`${path} limits a supervisor to their zones or team`, () => {
      if (TEAM_SCOPED.has(path)) {
        expect(src).toMatch(/supervisor_id|canEditAccount/);
      } else {
        expect(src).toMatch(/withScope|scopeOrFilter|itemInScope|treeInScope|inScope\(|p_sides/);
      }
    });
  }
});
