import { existsSync, readFileSync } from "fs";
import { resolve } from "path";
import { config, parse } from "dotenv";

/**
 * The e2e tests, the SQL tests and `db:reset:dev` create, delete or wipe data. Refuse to start
 * unless .env.local points at the dev Supabase project: never the one in .env.prod (the farm's
 * live data). Compares the API URLs and the database connections (host + user — a pooler host is
 * shared by every project in a region, the user names the project) without printing either.
 */
export function assertDevDatabase(what = "e2e") {
  config({ path: resolve(process.cwd(), ".env.local"), quiet: true });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) throw new Error(`${what}: NEXT_PUBLIC_SUPABASE_URL is not set (.env.local) — refusing to run.`);
  const prodFile = resolve(process.cwd(), ".env.prod");
  if (!existsSync(prodFile)) return;
  const prod = parse(readFileSync(prodFile));
  const sameUrl = !!prod.NEXT_PUBLIC_SUPABASE_URL &&
    prod.NEXT_PUBLIC_SUPABASE_URL.replace(/\/+$/, "") === url.replace(/\/+$/, "");
  const sameDb = sameConnection(process.env.DATABASE_URL, prod.DATABASE_URL);
  if (sameUrl || sameDb) {
    throw new Error(`${what}: .env.local points at the PRODUCTION Supabase project (same as .env.prod) — refusing to run.`);
  }
}

function sameConnection(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  try {
    const x = new URL(a), y = new URL(b);
    return x.hostname === y.hostname && x.port === y.port && decodeURIComponent(x.username) === decodeURIComponent(y.username);
  } catch {
    return false;
  }
}
