/**
 * The farm's spray kinds for a zone spray (Dec 2026), in the farm's order. Stored as
 * `zone_sprays.spray_kind`; labels come from the dictionary (`sprayKind_<kind>`). Which
 * problems a kind also treats lives in SQL (`zone_spray_kind_problems`): root rot → root and
 * base rot, leafhopper → leafhopper; the rest only record the spray.
 */
export const SPRAY_KINDS = [
  { kind: "hormone", icon: "🌱" },
  { kind: "insecticide", icon: "🪲" },
  { kind: "worm", icon: "🐛" },
  { kind: "fungicide", icon: "🍄" },
  { kind: "root_rot", icon: "🌿" },
  { kind: "flower_bud", icon: "🌸" },
  { kind: "fruit_enlarge", icon: "🍈" },
  { kind: "leafhopper", icon: "🦗" },
] as const;

export type SprayKind = (typeof SPRAY_KINDS)[number]["kind"];
export const SPRAY_KIND_VALUES = SPRAY_KINDS.map((k) => k.kind) as [SprayKind, ...SprayKind[]];
/** Kinds that also record the treatment on matching open problem cases (see above). */
export const TREATING_KINDS: readonly SprayKind[] = ["root_rot", "leafhopper"];

export function sprayKindIcon(kind: string | null | undefined): string {
  return SPRAY_KINDS.find((k) => k.kind === kind)?.icon ?? "🚿";
}
