/**
 * LOCAL TEST DATABASE (T-104) — Supabase in Docker on this machine, for the e2e and SQL tests.
 * The dev project is on Supabase's free tier, whose CPU is throttled after heavy use: a full e2e
 * run there took ~50 min and failed on timeouts once the allowance ran out. Locally there are no
 * network round trips and no throttling.
 *
 *   npm run db:local              # start the stack, write .env.e2e.local, migrate + seed
 *   npm run db:local -- --reset   # same, but wipe the app's tables first (fresh data)
 *   npm run db:local:stop         # stop the containers (the data stays in a Docker volume)
 *
 * Needs Docker Desktop running. Re-runnable: migrations skip what exists, the seeds upsert.
 * .env.e2e.local is .env.local with the four Supabase settings pointed at the local stack
 * (everything else — LOG_TOKEN_SECRET, the farm fence… — copied as is); `E2E_DB=local`
 * (npm run test:e2e:local) and `npm run test:sql:local` use it. Nothing here touches the dev or
 * prod projects: the stack's config is supabase/config.jsonc.
 */
import { execSync } from "child_process";
import { existsSync, readFileSync, writeFileSync } from "fs";
import { resolve } from "path";
import { Client } from "pg";

const ENV_OUT = ".env.e2e.local";
const reset = process.argv.includes("--reset");

function sh(cmd: string, env: NodeJS.ProcessEnv = process.env) {
  console.log(`$ ${cmd}`);
  execSync(cmd, { stdio: "inherit", env });
}

/** The four settings that choose the Supabase project; every other line of .env.local is kept. */
function writeEnvFile(local: { url: string; anon: string; service: string; db: string }) {
  const src = resolve(process.cwd(), ".env.local");
  if (!existsSync(src)) throw new Error(".env.local is missing — it supplies the app's other settings.");
  const values: Record<string, string> = {
    NEXT_PUBLIC_SUPABASE_URL: local.url,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: local.anon,
    SUPABASE_SERVICE_ROLE_KEY: local.service,
    // The local Postgres has no SSL; the URL's sslmode wins over the scripts' `ssl` option.
    DATABASE_URL: `${local.db}?sslmode=disable`,
  };
  const seen = new Set<string>();
  const lines = readFileSync(src, "utf8").split("\n").map((line) => {
    const key = line.match(/^\s*(?:export\s+)?([A-Z_][A-Z0-9_]*)\s*=/)?.[1];
    if (!key || !(key in values)) return line;
    seen.add(key);
    return `${key}=${values[key]}`;
  });
  for (const key of Object.keys(values)) if (!seen.has(key)) lines.push(`${key}=${values[key]}`);
  writeFileSync(
    resolve(process.cwd(), ENV_OUT),
    `# Written by \`npm run db:local\` — .env.local pointed at the local Supabase stack. Don't edit;\n` +
      `# re-run db:local after changing .env.local.\n${lines.join("\n")}`,
    { mode: 0o600 },
  );
}

async function main() {
  try {
    execSync("docker info", { stdio: "ignore" });
  } catch {
    console.error("Docker isn't running — start Docker Desktop, then run `npm run db:local` again.");
    process.exit(1);
  }
  // ES256 like the hosted projects, so getClaims() verifies tokens locally (lib/auth/gate.ts).
  if (!existsSync("supabase/signing_keys.json")) sh("npx supabase gen signing-key --algorithm ES256");

  sh("npx supabase start");
  const status = JSON.parse(execSync("npx supabase status -o json", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
  writeEnvFile({ url: status.API_URL, anon: status.ANON_KEY, service: status.SERVICE_ROLE_KEY, db: status.DB_URL });
  console.log(`✓ wrote ${ENV_OUT}`);

  const env = { ...process.env, ENV_FILE: ENV_OUT };
  if (reset) {
    sh("npx tsx scripts/reset-db.ts", { ...env, ALLOW_DB_RESET: "true" }); // wipe → migrate → trees → users
  } else {
    sh("npx tsx scripts/migrate.ts", env);
    const pg = new Client({ connectionString: `${status.DB_URL}?sslmode=disable` });
    await pg.connect();
    const { rows } = await pg.query("SELECT count(*)::int AS n FROM public.trees");
    await pg.end();
    if (rows[0].n === 0) sh("npx tsx supabase/seed/02_trees.ts", env); // empty DB only
    sh("npx tsx scripts/seed-users.ts", env);
  }
  sh("npx tsx scripts/setup-storage.ts", env);

  console.log(`\n✓ Local test database ready (API ${status.API_URL}, Postgres on 54322).`);
  console.log("  npm run test:e2e:local   ·   npm run test:sql:local   ·   npm run db:local:stop");
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
