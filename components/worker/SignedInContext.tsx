"use client";

import { createContext, useContext, type ReactNode } from "react";

/** Who is signed in — shown in the worker header (set by the worker layout from the session). */
const SignedInContext = createContext<string | null>(null);

export function SignedInProvider({ name, children }: { name: string; children: ReactNode }) {
  return <SignedInContext.Provider value={name}>{children}</SignedInContext.Provider>;
}

export function useSignedInName(): string | null {
  return useContext(SignedInContext);
}
