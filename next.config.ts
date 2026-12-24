import type { NextConfig } from "next";

const config: NextConfig = {
  // The local e2e run (E2E_DB=local, playwright.config.ts) builds into its own folder so it can
  // run beside a normal `npm run dev` without the two overwriting each other's build.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Prevent webpack from bundling Node.js-only packages used in API routes
  serverExternalPackages: ["ws", "pg"],
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "*.supabase.co" },
    ],
  },
};

export default config;
