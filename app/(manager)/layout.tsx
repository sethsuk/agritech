import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { getSession, isAccountAdmin, isStaff } from "@/lib/auth/gate";
import { ManagerBottomNav, ManagerTopNavLinks } from "@/components/manager/ManagerBottomNav";
import { LogoutButton } from "@/components/manager/LogoutButton";
import { MyWorkLink } from "@/components/manager/MyWorkLink";
import { HomeLogo } from "@/components/manager/HomeLogo";
import { StaffProvider } from "@/components/manager/StaffContext";
import { LanguageMenu } from "@/components/LanguageMenu";

export default async function ManagerLayout({ children }: { children: ReactNode }) {
  const me = await getSession();
  if (!me) redirect("/login");
  if (!isStaff(me.role)) redirect("/scan");
  if (!me.active) redirect("/login?reason=inactive");

  return (
    <div className="flex min-h-dvh flex-col bg-surface-alt">
      {/* Top bar; its page links show on desktop only */}
      {/* The tighter phone spacing is what lets the Burmese "My work" fit a 360 px screen. */}
      <nav className="sticky top-0 z-10 border-b border-line bg-surface px-3 py-3 sm:px-4">
        <div className="mx-auto flex max-w-6xl items-center gap-1 sm:gap-6">
          <HomeLogo />
          <ManagerTopNavLinks canManageStaff={isAccountAdmin(me.role)} />
          <div className="ml-auto flex items-center gap-1 sm:gap-4">
            <MyWorkLink />
            {/* The language dropdown on every screen size — the same one as the worker header. */}
            <LanguageMenu />
            {/* Name is the least load-bearing item here — drop it on mobile so the
                toggle and logout stay on one line. */}
            <span className="hidden whitespace-nowrap text-sm text-muted sm:inline">
              {me.displayName}
            </span>
            <LogoutButton />
          </div>
        </div>
      </nav>

      {/* Extra bottom padding on mobile so content clears the bottom tab bar */}
      {/* Bottom padding clears the fixed mobile tab bar plus the iPhone home-indicator inset. */}
      <main className="flex-1 pb-[calc(5rem+env(safe-area-inset-bottom))] sm:pb-0">
        <StaffProvider viewer={{ userId: me.userId, role: me.role, scope: me.scope }}>{children}</StaffProvider>
      </main>

      <ManagerBottomNav canManageStaff={isAccountAdmin(me.role)} />
    </div>
  );
}
