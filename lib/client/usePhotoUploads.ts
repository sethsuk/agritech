import { useCallback, useState } from "react";

/** Told by PhotoCapture: +1 when a photo's upload starts, −1 when it ends (saved or failed). */
export type OnUpload = (delta: 1 | -1) => void;

/**
 * Whether any photo on this form is still uploading. A form must hold its Submit until then:
 * the photo only joins the form when its upload finishes, so submitting earlier saved the
 * record without it, silently (T-092).
 *
 * A count reported by the uploads themselves, not a flag in the photo widget: PhotoSet rebuilds
 * its "add photo" button whenever the number of photos changes, which would forget an upload
 * that is still running.
 */
export function usePhotoUploads(): { uploading: boolean; onUpload: OnUpload } {
  const [count, setCount] = useState(0);
  const onUpload = useCallback<OnUpload>((delta) => setCount((n) => n + delta), []);
  return { uploading: count > 0, onUpload };
}
