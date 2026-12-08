"use client";

import { useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n/LanguageContext";
import { clearShareReport, readShareReport, type ShareReport } from "@/lib/client/shareReport";

/**
 * "Send the photos to the LINE group" after a problem report. The phone's share sheet gets
 * the photos and a short Thai message (the group reads Thai); the worker picks the
 * ทิพย์วิมาน group in LINE. The photos are fetched as soon as the button shows, because a
 * phone only allows sharing straight from the tap. Without file sharing, LINE's share link
 * opens with the message and the photo links instead.
 */
export function ShareToLine({ treeId }: { treeId: string }) {
  const { tr } = useT();
  const [report, setReport] = useState<ShareReport | null>(null);
  const files = useRef<File[]>([]);

  useEffect(() => {
    const r = readShareReport(treeId);
    setReport(r);
    if (!r) return;
    Promise.all(r.photos.map(async (url, i) => {
      const blob = await fetch(url).then((res) => res.blob());
      return new File([blob], `${treeId}-${i + 1}.jpg`, { type: blob.type || "image/jpeg" });
    })).then((f) => { files.current = f; }).catch(() => { files.current = []; });
  }, [treeId]);

  if (!report) return null;

  async function share() {
    if (!report) return;
    const data: ShareData = { text: report.text, files: files.current };
    try {
      if (files.current.length > 0 && navigator.canShare?.(data)) {
        await navigator.share(data);
      } else {
        const text = [report.text, ...report.photos].join("\n");
        window.open(`https://line.me/R/share?text=${encodeURIComponent(text)}`, "_blank", "noopener");
      }
      clearShareReport();
      setReport(null);
    } catch {
      // The worker closed the share sheet — keep the button.
    }
  }

  return (
    <div className="mt-3" data-testid="share-to-line">
      <button type="button" onClick={share}
        className="h-15 w-full rounded-lg border-2 border-primary bg-surface text-lg font-semibold text-primary-ink active:bg-primary-tint">
        {tr("shareToLineButton")}
      </button>
      <p className="mt-1 text-sm text-primary-ink">{tr("shareToLineHint")}</p>
    </div>
  );
}
