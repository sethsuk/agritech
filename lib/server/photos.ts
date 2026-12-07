import type { TaskField } from "@/types/database";
import { photoUrls } from "@/lib/photoValue";

export const PHOTO_BUCKET = "task-photos";

/**
 * Exactly the shape upload-photo produces: <bucket>/<owner id>/<timestamp>.<ext>. A log only
 * accepts photos from its own worker's folder — not arbitrary URLs, not another worker's.
 */
export function isOwnPhotoUrl(url: string, ownerId: string): boolean {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!base) return false;
  const prefix = `${base}/storage/v1/object/public/${PHOTO_BUCKET}/${ownerId}/`;
  return url.startsWith(prefix) && /^\d+\.(jpg|png|webp)$/.test(url.slice(prefix.length));
}

/** Every photo field's value in `formData` is one of `ownerId`'s own uploads. */
export function photoFieldsAreOwn(formData: Record<string, unknown>, fields: TaskField[], ownerId: string): boolean {
  return fields.every((f) => {
    if (f.type !== "photo") return true;
    const v = formData[f.field_id];
    if (v === undefined || v === null || v === "") return true;
    if (typeof v !== "string" && !Array.isArray(v)) return false;
    const urls = photoUrls(v);
    return urls.length === (Array.isArray(v) ? v.length : 1) && urls.every((u) => isOwnPhotoUrl(u, ownerId));
  });
}
