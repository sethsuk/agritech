import { beforeEach, describe, expect, it } from "vitest";
import { clearScan, scanFor, setScan } from "@/lib/client/scanContext";

// Minimal sessionStorage for the node test environment.
beforeEach(() => {
  const data = new Map<string, string>();
  globalThis.sessionStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
    key: () => null,
    get length() { return data.size; },
  } as Storage;
});

describe("scan context", () => {
  it("belongs to the tree that was scanned — never another tree's form", () => {
    setScan({ treeId: "AL1-1", qrValue: "QR_AL1-1_v1", scannedAt: "2026-12-02T03:00:00Z" });
    expect(scanFor("AL1-1")?.qrValue).toBe("QR_AL1-1_v1");
    // Back to an earlier tree: no scan for it, so the form sends the bare ID (manual entry).
    expect(scanFor("AL1-2")).toBeNull();
  });

  it("is cleared when leaving the tree", () => {
    setScan({ treeId: "AL1-1", qrValue: "AL1-1", scannedAt: "2026-12-02T03:00:00Z" });
    clearScan();
    expect(scanFor("AL1-1")).toBeNull();
  });
});
