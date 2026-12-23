import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/gate";

/** Supervisors' field work only: a worker just reports problems (farm, Dec 2026) — home is the scanner. */
export default async function StaffFieldWorkLayout({ children }: { children: ReactNode }) {
  const me = await getSession();
  if (me?.role === "worker") redirect("/scan");
  return children;
}
