"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { UserRole } from "@/types/database";

/**
 * Who is using the supervisor screens — set by the manager layout from the session, so
 * client pages can show the right controls without another request. Display only: every
 * API enforces the same rules itself (lib/auth/gate.ts, scope.ts, hierarchy.ts).
 *   scope  null = the whole farm (owners, admins); a supervisor's zone sides otherwise.
 */
export interface StaffViewer { userId: string; role: UserRole; scope: string[] | null }

const StaffContext = createContext<StaffViewer | null>(null);

export function StaffProvider({ viewer, children }: { viewer: StaffViewer; children: ReactNode }) {
  return <StaffContext.Provider value={viewer}>{children}</StaffContext.Provider>;
}

export function useStaffViewer(): StaffViewer | null {
  return useContext(StaffContext);
}
