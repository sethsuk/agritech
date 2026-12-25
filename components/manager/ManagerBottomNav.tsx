"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useT } from "@/lib/i18n/LanguageContext";
import type { DictKey } from "@/lib/i18n/dictionary";

type Tab = { href: string; labelKey: DictKey; icon: string; desktopOnly?: boolean };

/** One tab list for the desktop top nav and the mobile bottom nav. */
const TABS: Tab[] = [
  { href: "/dashboard", labelKey: "navOverview", icon: "📊" },
  { href: "/alerts",    labelKey: "navAlerts",   icon: "🔔" },
  // Bloom took Logs' place on the phone bar (owner, Dec 2026); Logs stays on desktop and /work.
  { href: "/bloom",     labelKey: "navBloom",    icon: "🌸" },
  { href: "/workers",   labelKey: "navWorkers",  icon: "👷" },
  { href: "/trees",     labelKey: "navTrees",    icon: "🌳" },
  // Phones reach Daily work from the link at the top of the dashboard, Problems from its
  // problem tiles and the Map from the Problems page: a 6th/7th bottom tab is too narrow to tap at 375 px.
  { href: "/work",      labelKey: "navWork",     icon: "📋", desktopOnly: true },
  { href: "/logs",      labelKey: "navLogs",     icon: "📝", desktopOnly: true },
  { href: "/problems",  labelKey: "navProblems", icon: "🩺", desktopOnly: true },
  { href: "/map",       labelKey: "mapTitle",    icon: "🗺️", desktopOnly: true },
  { href: "/plans",     labelKey: "plansTitle",  icon: "🌱", desktopOnly: true },
];
/** The Staff page — owners and admins (lib/auth/hierarchy.ts). */
const STAFF_TAB: Tab = { href: "/managers", labelKey: "navManagers", icon: "🗂️" };

/** Active on the section and its sub-pages (/trees/AL1-1 highlights Trees). */
function useActive() {
  const pathname = usePathname();
  return (href: string) => pathname === href || pathname.startsWith(`${href}/`);
}

export function ManagerTopNavLinks({ canManageStaff }: { canManageStaff?: boolean }) {
  const { tr } = useT();
  const isActive = useActive();
  return (
    <div className="hidden gap-4 sm:flex">
      {(canManageStaff ? [...TABS, STAFF_TAB] : TABS).map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={isActive(tab.href) ? "page" : undefined}
          className={`text-sm hover:text-primary-ink ${isActive(tab.href) ? "font-semibold text-primary-ink" : "text-body"}`}
        >
          {tr(tab.labelKey)}
        </Link>
      ))}
    </div>
  );
}

export function ManagerBottomNav({ canManageStaff }: { canManageStaff?: boolean }) {
  const { tr } = useT();
  const isActive = useActive();
  return (
    <nav data-testid="bottom-nav" className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] sm:hidden">
      <div className="flex">
        {(canManageStaff ? [...TABS, STAFF_TAB] : TABS).filter((tab) => !tab.desktopOnly).map((tab) => {
          const active = isActive(tab.href);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-14 min-w-0 flex-1 flex-col items-center gap-1 py-2 text-[11px] font-semibold ${
                active ? "text-primary-ink" : "text-muted"
              }`}
            >
              <span aria-hidden className="text-xl leading-none">{tab.icon}</span>
              {/* Long labels (Burmese) take two lines; 15px is the least that keeps the lines apart. */}
              <span className="w-full text-balance text-center leading-[15px]">{tr(tab.labelKey)}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
