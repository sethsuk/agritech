import { existsSync, readFileSync } from "fs";
import { resolve } from "path";
import { config, parse } from "dotenv";

/**
 * The tests create and delete trees, accounts and logs. Refuse to start unless they point at
 * the dev Supabase project: never the one in .env.prod (the farm's live data). Compares the
 * URLs without printing either.
 */
export function assertDevDatabase() {
  config({ path: resolve(process.cwd(), ".env.local"), quiet: true });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) throw new Error("e2e: NEXT_PUBLIC_SUPABASE_URL is not set (.env.local) — refusing to run.");
  const prodFile = resolve(process.cwd(), ".env.prod");
  const prodUrl = existsSync(prodFile) ? parse(readFileSync(prodFile)).NEXT_PUBLIC_SUPABASE_URL : undefined;
  if (prodUrl && prodUrl.replace(/\/+$/, "") === url.replace(/\/+$/, "")) {
    throw new Error("e2e: the tests point at the PRODUCTION Supabase project (same as .env.prod) — refusing to run.");
  }
}

