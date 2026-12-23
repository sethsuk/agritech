"use client";

import { createContext, useContext, type ReactNode } from "react";

/** Who is signed in — shown in the worker header (set by the worker layout from the session). */
const SignedInContext = createContext<{ name: string; staff: boolean; userId: string } | null>(null);

export function SignedInProvider({ name, staff, userId, children }: { name: string; staff: boolean; userId: string; children: ReactNode }) {
  return <SignedInContext.Provider value={{ name, staff, userId }}>{children}</SignedInContext.Provider>;
}

/** The signed-in person's user id (= their workers.worker_id). */
export function useSignedInId(): string | null {
  return useContext(SignedInContext)?.userId ?? null;
}

export function useSignedInName(): string | null {
  return useContext(SignedInContext)?.name ?? null;
}

/** A supervisor or the owner doing field work: the header links back to their dashboard. */
export function useSignedInIsStaff(): boolean {
  return useContext(SignedInContext)?.staff ?? false;
}
