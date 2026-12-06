import { Client } from "pg";
import { readFileSync, readdirSync } from "fs";
import { join } from "path";
import { config } from "dotenv";

// ENV_FILE selects which database to target (default .env.local = dev); see scripts/setup-prod.ts.
config({ path: process.env.ENV_FILE ?? ".env.local", quiet: true });

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("❌  DATABASE_URL is not set in .env.local");
  console.error("   Get it from: Supabase Dashboard → Project Settings → Database → Connection string → URI");
  process.exit(1);
}

const migrationsDir = join(process.cwd(), "supabase/migrations");
const seedDir = join(process.cwd(), "supabase/seed");

async function run() {
  const client = new Client({ connectionString, ssl: { rejectUnauthorized: false } });
  await client.connect();
  console.log("✓  Connected to database\n");

  // Run migrations in order
  const migrationFiles = readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  for (const file of migrationFiles) {
    const sql = readFileSync(join(migrationsDir, file), "utf-8");
    process.stdout.write(`  Running ${file}... `);
    try {
      await client.query(sql);
      console.log("✓");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      // Skip "already exists" errors so the script is re-runnable
      if (msg.includes("already exists")) {
        // Print the message: a name clash with a *different* object (e.g. a view named
        // like an enum type) also says "already exists" and would otherwise hide a real bug.
        console.log(`(already exists, skipped — ${msg.split("\n")[0]})`);
      } else {
        console.error(`\n❌  Failed:\n${msg}`);
        await client.end();
        process.exit(1);
      }
    }
  }

  // Reference-data seeds (task definitions, the problem catalog), in order. They are
  // upserts, so re-running applies edits. Each file runs as one implicit transaction.
  const seedFiles = readdirSync(seedDir).filter((f) => f.endsWith(".sql")).sort();
  console.log("");
  for (const file of seedFiles) {
    process.stdout.write(`  Seeding ${file}... `);
    try {
      await client.query(readFileSync(join(seedDir, file), "utf-8"));
      console.log("✓");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`\n❌  Seed failed:\n${msg}`);
      await client.end();
      process.exit(1);
    }
  }

  await client.end();
  console.log("\n✅  Done! Database is ready.");
  console.log("   Next: run the tree seed with: npm run db:seed:trees");
}

run().catch((err) => {
  console.error("Unexpected error:", err);
  process.exit(1);
});
