/**
 * SKIP_VALIDATION=true (`npm run dev:test`, e2e) skips the checks a laptop can't satisfy:
 * presence (GPS/QR), timing and the photo-audit roll. It is ignored on Vercel's production
 * deployment, so a stray environment variable can't silently switch off fraud checks there.
 */
export function skipValidation(): boolean {
  return process.env.SKIP_VALIDATION === "true" && process.env.VERCEL_ENV !== "production";
}
