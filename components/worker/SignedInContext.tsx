"use client";

import { createContext, useContext, type ReactNode } from "react";

/** Who is signed in — shown in the worker header (set by the worker layout from the session). */
const SignedInContext = createContext<{ name: string; staff: boolean } | null>(null);

export function SignedInProvider({ name, staff, children }: { name: string; staff: boolean; children: ReactNode }) {
  return <SignedInContext.Provider value={{ name, staff }}>{children}</SignedInContext.Provider>;
}

export function useSignedInName(): string | null {
  return useContext(SignedInContext)?.name ?? null;
}

/** A supervisor or the owner doing field work: the header links back to their dashboard. */
export function useSignedInIsStaff(): boolean {
  return useContext(SignedInContext)?.staff ?? false;
}
