import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/gate";
import { SignedInProvider } from "@/components/worker/SignedInContext";

export default async function WorkerLayout({ children }: { children: ReactNode }) {
  const me = await getSession();
  if (!me) redirect("/login");

  // Supervisors and the owner can do field work too (they land on /dashboard by default;
  // the supervisor screens link here and back). Deactivated: the auth ban stops new sign-ins, but an existing session can outlive
  // it — send them to login, which signs them out and explains why.
  if (!me.active) redirect("/login?reason=inactive");

  return (
    <SignedInProvider name={me.displayName} staff={me.role !== "worker"} userId={me.userId}>
      <div className="min-h-dvh bg-surface-alt">
        {children}
      </div>
    </SignedInProvider>
  );
}
