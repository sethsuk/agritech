"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { taskDisplayName } from "@/lib/i18n/t";
import { useT } from "@/lib/i18n/LanguageContext";
import { qk, useMyLogTrail, useTaskDefs } from "@/lib/client/queries";
import { bkkDate, formatDateTime, todayBkk } from "@/lib/time";
import { WorkerHeader } from "@/components/worker/WorkerHeader";
import { AuditTrail } from "@/components/worker/AuditTrail";
import { AmendLogForm, type AmendMode } from "@/components/AmendLogForm";
import { ErrorState } from "@/components/QueryState";

export default function MyLogDetailPage() {
  const { logId } = useParams<{ logId: string }>();
  const router = useRouter();
  const { lang, tr } = useT();
  const queryClient = useQueryClient();
  const trailQuery = useMyLogTrail(logId);
  const defs = useTaskDefs();
  const [mode, setMode] = useState<AmendMode | "view">("view");

  const back = () => (mode !== "view" ? setMode("view") : router.push("/my-logs"));

  if (trailQuery.isError) {
    return (
      <div className="flex min-h-dvh flex-col">
        <WorkerHeader variant="back" title={tr("myLogsTitle")} onBack={back} />
        <main className="mx-auto w-full max-w-md px-4 py-6"><ErrorState error={trailQuery.error} onRetry={() => trailQuery.refetch()} /></main>
      </div>
    );
  }
  if (!trailQuery.data) {
    return (
      <div className="flex min-h-dvh flex-col">
        <WorkerHeader variant="back" title="…" onBack={back} />
        <main className="mx-auto w-full max-w-md px-4 py-6" aria-busy>
          <div className="space-y-3">{[1, 2, 3].map((i) => <div key={i} className="h-20 animate-pulse rounded-lg bg-surface-alt" />)}</div>
        </main>
      </div>
    );
  }

  const trail = trailQuery.data.trail;
  const root = trail[0];
  const taskDef = defs.data?.find((d) => d.task_def_id === root.task_def_id);
  const voided = trail.some((e) => e.correction_type === "void");
  const currentFormData = [...trail].reverse().find((e) => e.correction_type !== "void")?.form_data ?? root.form_data;
  // Workers may amend a record only on the (Bangkok) day they logged it; the server
  // enforces this too (correction_window_closed). After that, a manager can.
  const editable = bkkDate(root.submitted_at) === todayBkk();

  const done = () => {
    // Corrections/voids change this record, the records list and the tree's set counts.
    queryClient.invalidateQueries({ queryKey: qk.myLog(logId) });
    queryClient.invalidateQueries({ queryKey: qk.myLogs });
    queryClient.invalidateQueries({ queryKey: qk.workerTree(root.tree_id) });
    setMode("view");
  };

  return (
    <div className="flex min-h-dvh flex-col">
      <WorkerHeader variant="back" title={taskDef ? taskDisplayName(taskDef, lang) : "—"} onBack={back} hideLogout={mode !== "view"} />

      <main className="mx-auto w-full max-w-md flex-1 px-4 py-6 pb-32">
        {mode === "view" && (
          <>
            <div className="mb-4 flex items-start justify-between rounded-lg border border-line bg-surface p-4">
              <div>
                <p className="text-lg font-bold text-ink">{root.tree_id}</p>
                <p className="text-base text-muted">{formatDateTime(root.submitted_at, lang)}</p>
              </div>
              {voided && <span className="rounded-full bg-warning-tint px-3 py-1 text-base font-semibold text-warning-ink">{tr("voidedBadge")}</span>}
            </div>

            <h2 className="mb-3 text-base font-semibold text-body">{tr("auditTrailTitle")}</h2>
            <div className="mb-6"><AuditTrail trail={trail} taskDef={taskDef} /></div>

            {!voided && taskDef && editable && (
              <div className="space-y-3">
                <button type="button" onClick={() => setMode("correct")} className="h-15 w-full rounded-lg border-2 border-primary text-lg font-semibold text-primary-ink active:bg-primary-tint">
                  {tr("correctButton")}
                </button>
                <button type="button" onClick={() => setMode("void")} className="h-15 w-full rounded-lg border-2 border-warning text-lg font-semibold text-warning-ink active:bg-warning-tint">
                  {tr("voidButton")}
                </button>
              </div>
            )}
            {!voided && !editable && (
              <p className="rounded-lg border border-line bg-surface-alt p-4 text-base text-muted">🔒 {tr("amendAskManager")}</p>
            )}
          </>
        )}

        {mode !== "view" && taskDef && (
          <AmendLogForm
            mode={mode}
            endpoint={`/api/my-logs/${logId}`}
            taskDef={taskDef}
            taskType={root.task_type}
            currentFormData={currentFormData}
            onDone={done}
            hideProduct={trailQuery.data?.hideProduct}
            sticky
          />
        )}
      </main>
    </div>
  );
}
