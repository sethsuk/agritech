/**
 * A photo field's value as a list of URLs. A field with `max_photos` > 1 stores a string[];
 * a single-photo field (and every older log) stores one URL string.
 */
export function photoUrls(value: unknown): string[] {
  if (typeof value === "string") return value ? [value] : [];
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === "string" && v !== "");
  return [];
}
