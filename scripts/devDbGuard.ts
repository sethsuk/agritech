import { existsSync, readFileSync } from "fs";
import { resolve } from "path";
import { config, parse } from "dotenv";

/**
 * The e2e tests, the SQL tests and `db:reset:dev` create, delete or wipe data. Refuse to start
 * if their env file — .env.local (the dev project), or ENV_FILE (e.g. .env.e2e.local, the local
 * Docker stack from `npm run db:local`) — points at the project in .env.prod (the farm's live
 * data). Compares the API URLs and the database connections (host + user — a pooler host is
 * shared by every project in a region, the user names the project) without printing either.
 */
export function assertDevDatabase(what = "e2e") {
  const envFile = process.env.ENV_FILE ?? ".env.local";
  if (resolve(process.cwd(), envFile) === resolve(process.cwd(), ".env.prod")) {
    throw new Error(`${what}: ENV_FILE is .env.prod — refusing to run.`);
  }
  config({ path: resolve(process.cwd(), envFile), quiet: true });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) throw new Error(`${what}: NEXT_PUBLIC_SUPABASE_URL is not set (${envFile}) — refusing to run.`);
  const prodFile = resolve(process.cwd(), ".env.prod");
  if (!existsSync(prodFile)) return;
  const prod = parse(readFileSync(prodFile));
  const sameUrl = !!prod.NEXT_PUBLIC_SUPABASE_URL &&
    prod.NEXT_PUBLIC_SUPABASE_URL.replace(/\/+$/, "") === url.replace(/\/+$/, "");
  const sameDb = sameConnection(process.env.DATABASE_URL, prod.DATABASE_URL);
  if (sameUrl || sameDb) {
    throw new Error(`${what}: ${envFile} points at the PRODUCTION Supabase project (same as .env.prod) — refusing to run.`);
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
