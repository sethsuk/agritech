/**
 * A person's name for display: the name as entered (often Thai script for Burmese workers)
 * plus their English spelling in brackets when one is set and differs — in every UI
 * language (farm request, Dec 2026). The SQL views build worker_name the same way.
 */
export function personName(
  u: { display_name: string; display_name_en?: string | null } | null | undefined,
  fallback = "—",
): string {
  if (!u) return fallback;
  const en = u.display_name_en?.trim();
  return en && en !== u.display_name ? `${u.display_name} (${en})` : u.display_name;
}
