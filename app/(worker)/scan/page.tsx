"use client";

import { useState, useCallback, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { QrScanner } from "@/components/worker/QrScanner";
import { WorkerHeader } from "@/components/worker/WorkerHeader";
import { TreeIdForm } from "@/components/worker/TreeIdForm";
import { useT } from "@/lib/i18n/LanguageContext";
import { setScan } from "@/lib/client/scanContext";
import { readRecentTrees, useOpenTree } from "@/lib/client/useOpenTree";
import { useSignedInIsStaff } from "@/components/worker/SignedInContext";

export default function ScanPage() {
  const router = useRouter();
  const staff = useSignedInIsStaff();
  const { tr } = useT();
  const { openTree: navigateToTree, checking } = useOpenTree();
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => setRecent(readRecentTrees()), []);

  const handleQrDecode = useCallback(
    (text: string) => {
      const scannedAt = new Date().toISOString();
      navigateToTree(text, scannedAt);
    },
    [navigateToTree],
  );

  return (
    <div className="flex min-h-dvh flex-col">
      {/* A worker's home is the scanner (they only report problems, farm Dec 2026); a
          supervisor's field-work home is /today, one step back. */}
      {staff
        ? <WorkerHeader variant="back" title={tr("scanTreeButton")} onBack={() => router.push("/today")} />
        : <WorkerHeader variant="home" />}

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col px-4 py-6">

        <p className="mb-4 text-lg text-muted">{tr("scanPrompt")}</p>
        <div className="flex-1 space-y-4">
        <QrScanner
          onDecode={handleQrDecode}
          onUnavailable={() => toast.info(tr("cameraUnavailableToast"))}
        />

        {checking && (
          <div className="rounded-lg bg-primary-tint p-4 text-center text-lg text-primary-ink">
            {tr("scanning")}
          </div>
        )}

        <div className="relative flex items-center py-2">
          <div className="flex-1 border-t border-line" />
          <span className="mx-3 text-base text-muted">{tr("scanOr")}</span>
          <div className="flex-1 border-t border-line" />
        </div>

        <TreeIdForm onSubmit={(id) => navigateToTree(id, new Date().toISOString())} checking={checking} />

        {recent.length > 0 && (
          <div>
            <p className="mb-2 text-base font-semibold text-body">{tr("recentTreesTitle")}</p>
            <div className="flex flex-wrap gap-2">
              {recent.map((id) => (
                <Link
                  key={id}
                  href={`/tree/${id}`}
                  onClick={() => setScan({ treeId: id, qrValue: id, scannedAt: new Date().toISOString() })}
                  className="inline-flex min-h-15 items-center rounded-lg border border-line bg-surface px-4 font-mono text-lg font-semibold text-ink active:bg-surface-alt"
                >
                  {id}
                </Link>
              ))}
            </div>
          </div>
        )}
        </div>
        {!staff && (
          <Link href="/my-logs" data-testid="scan-my-logs"
            className="mt-6 flex min-h-12 items-center justify-center rounded-lg border border-line bg-surface text-base font-semibold text-primary-ink">
            📋 {tr("myLogsTitle")}
          </Link>
        )}
      </main>
    </div>
  );
}
