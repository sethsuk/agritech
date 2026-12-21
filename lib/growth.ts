import { t, type Lang } from "@/lib/i18n/t";
import type { GrowthStage } from "@/types/database";

type StageNames = Pick<GrowthStage, "stage_id" | "icon" | "name_th" | "name_my" | "name_en">;

/** "🌱 Young fruit" for a stage id, from the stage list the API sent; the id itself if unknown. */
export function stageLabel(stages: StageNames[], stageId: string | null | undefined, lang: Lang): string {
  const s = stages.find((x) => x.stage_id === stageId);
  return s ? `${s.icon} ${t({ th: s.name_th, my: s.name_my, en: s.name_en }, lang)}` : stageId ?? "";
}

/** The guide's screen for a tree (no set) or one ribbon group. */
export function stageHref(treeId: string, setId?: string | null): string {
  return `/tree/${encodeURIComponent(treeId)}/stage${setId ? `?set=${setId}` : ""}`;
}
