"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import imageCompression from "browser-image-compression";
import { t } from "@/lib/i18n/t";
import { useLang } from "@/lib/i18n/LanguageContext";
import { dict } from "@/lib/i18n/dictionary";
import { errorMessage } from "@/lib/i18n/labels";
import { timeoutSignal } from "@/lib/client/api";
import type { OnUpload } from "@/lib/client/usePhotoUploads";

type Props = {
  photoUrl: string | null;
  onChange: (url: string | null) => void;
  /** Tells the form an upload started / ended, so its Submit can wait (usePhotoUploads). */
  onUpload?: OnUpload;
};

export function PhotoCapture({ photoUrl, onChange, onUpload }: Props) {
  const { lang } = useLang();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setUploading(true);
    onUpload?.(1);
    // No "uploading" toast: it sat over the header's Back button until the upload ended (up to a
    // minute on weak signal, and it can't be dismissed). This button and Submit both say so.
    try {
      const compressed = await imageCompression(file, {
        // ~300 KB at 1024 px: still clear enough to see leaf disease, a third of the storage
        // and upload time of the old 1 MB / 1280 px (Supabase Free has 1 GB of photos).
        maxSizeMB: 0.3,
        maxWidthOrHeight: 1024,
        useWebWorker: true,
        fileType: "image/jpeg",
      });

      const fd = new FormData();
      fd.append("file", compressed, "photo.jpg");
      // A photo is up to ~1 MB: allow longer than other requests, but never hang forever
      // on weak signal (the button would stay on "Uploading…").
      const res = await fetch("/api/upload-photo", { method: "POST", body: fd, signal: timeoutSignal(60_000) })
        .catch(() => { throw new Error(t(dict.err_network, lang)); });
      if (!res.ok) {
        // The API returns a code; show it in the worker's language (it used to show
        // raw English / Thai server strings).
        const data = await res.json().catch(() => null);
        throw new Error(data?.error ? errorMessage(data, lang) : t(dict.photoUploadFailed, lang));
      }
      const { url } = await res.json() as { url: string };
      onChange(url);
      toast.success(t(dict.photoUploadSuccess, lang));
    } catch (err) {
      const msg = err instanceof Error ? err.message : t(dict.photoUploadFailed, lang);
      // Longer than usual: Submit works again now, and the record would go without this photo.
      toast.error(msg, { duration: 8000 });
    } finally {
      setUploading(false);
      onUpload?.(-1);
    }
  }

  if (photoUrl) {
    return (
      <div className="relative overflow-hidden rounded-lg bg-surface-alt">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={photoUrl} alt={t(dict.photoAlt, lang)} className="h-48 w-full object-cover" />
        <button
          type="button"
          onClick={() => onChange(null)}
          aria-label={t(dict.photoRetake, lang)}
          className="absolute right-2 top-2 flex min-h-15 items-center gap-2 rounded-full bg-black/70 px-4 text-base font-semibold text-white"
        >
          ↺ {t(dict.photoRetake, lang)}
        </button>
      </div>
    );
  }

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFile}
        className="hidden"
      />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={uploading}
        className="flex h-15 w-full items-center justify-center gap-2 rounded-lg border-2 border-dashed border-caution bg-surface text-base font-semibold text-caution-ink active:bg-caution-tint disabled:opacity-50"
      >
        {uploading ? t(dict.photoUploading, lang) : t(dict.photoTake, lang)}
      </button>
    </>
  );
}
