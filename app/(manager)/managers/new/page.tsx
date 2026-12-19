import { redirect } from "next/navigation";
import { getSession, isAccountAdmin } from "@/lib/auth/gate";
import { NewManagerForm } from "@/components/manager/NewManagerForm";

// Staff page — owners and admins only; supervisors can't reach it even by URL.
// Role checks live per-page/per-layout (see CLAUDE.md "Auth & role routing").
export default async function NewManagerPage() {
  const me = await getSession();
  if (!me) redirect("/login");
  if (!isAccountAdmin(me.role)) redirect("/dashboard");
  return <NewManagerForm viewerRole={me.role} />;
}
