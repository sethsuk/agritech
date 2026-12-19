import { redirect } from "next/navigation";
import { getSession, isAccountAdmin } from "@/lib/auth/gate";
import { ManagersList } from "@/components/manager/ManagersList";

// Staff page — owners and admins only; supervisors can't reach it even by URL.
// Role checks live per-page/per-layout (see CLAUDE.md "Auth & role routing").
export default async function ManagersPage() {
  const me = await getSession();
  if (!me) redirect("/login");
  if (!isAccountAdmin(me.role)) redirect("/dashboard");
  return <ManagersList viewerId={me.userId} viewerRole={me.role} />;
}
