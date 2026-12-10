"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useT } from "@/lib/i18n/LanguageContext";

/**
 * Has this tab moved between the app's own pages since it loaded? Module state survives
 * client-side navigation and resets on a full load — exactly "is there an in-app page to go
 * back to". Set by <NavTracker/> (root layout).
 */
let navigatedInApp = false;

/** Mounted once in the root layout: notes the first in-app page change. */
export function NavTracker() {
  const pathname = usePathname();
  const first = useRef(pathname);
  useEffect(() => {
    if (pathname !== first.current) navigatedInApp = true;
  }, [pathname]);
  return null;
}

/**
 * "‹ Back" to the page you came from — like the browser's Back (farm report, Dec 2026: the
 * case page's link always went to the problems list, even when opened from a tree). Opened
 * directly (a shared link, a fresh tab), there is no in-app page behind it, so it goes to
 * `fallback` instead of leaving the app.
 */
export function BackLink({ fallback, className }: { fallback: string; className?: string }) {
  const router = useRouter();
  const { tr } = useT();
  return (
    <button
      type="button"
      data-testid="back-link"
      onClick={() => (navigatedInApp ? router.back() : router.push(fallback))}
      className={className ?? "mb-3 inline-flex min-h-11 items-center text-sm text-primary-ink hover:underline"}
    >
      ‹ {tr("back")}
    </button>
  );
}
