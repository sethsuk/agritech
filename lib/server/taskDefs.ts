import type { SupabaseClient } from "@supabase/supabase-js";
import { PRODUCT_NONE } from "@/lib/validation/fields";
import { productPhoto } from "@/lib/productPhotos";
import { personName } from "@/lib/personName";
import type { DbProblemType, DbProduct, DbTaskDefinition, TaskField, TaskFieldOption } from "@/types/database";

/**
 * Task definitions with their DB-backed picker options filled in.
 *
 * A `problem_picker` / `product_picker` / `worker_multi_picker` field stores no options of its own — the lists are
 * the problem_types and products tables (024), which change by re-seeding, not by editing
 * every form. Every server path that hands a definition to the browser or validates against
 * it loads it through here, so the form, the validator (lib/validation/fields.ts) and the
 * value labels (formValueLabel) all see the same option list.
 */

/** Product picker choices that aren't register products. */
export { PRODUCT_NONE };
export const PRODUCT_OTHER = "other";

export interface Catalog {
  problemTypes: Pick<DbProblemType, "problem_type_id" | "problem_group" | "name_th" | "name_my" | "name_en" | "icon">[];
  products: Pick<DbProduct, "product_id" | "name_th" | "name_my" | "name_en" | "package_th" | "package_my" | "package_en" | "spray_kinds">[];
  /** worker_multi_picker (042): every field-work person, active or not (old logs still name them). */
  people: { worker_id: string; active: boolean; supervisor_id: string | null; name: string }[];
}

export async function loadCatalog(admin: SupabaseClient): Promise<Catalog> {
  const [{ data: problemTypes }, { data: products }, { data: people }] = await Promise.all([
    admin.from("problem_types").select("problem_type_id, problem_group, name_th, name_my, name_en, icon")
      .eq("active", true).order("sort_order"),
    admin.from("products").select("product_id, name_th, name_my, name_en, package_th, package_my, package_en, spray_kinds").eq("active", true).order("sort_order"),
    admin.from("workers").select("worker_id, active, supervisor_id, users!worker_id(display_name, display_name_en)")
      .order("created_at")
      .returns<{ worker_id: string; active: boolean; supervisor_id: string | null; users: { display_name: string; display_name_en: string | null } | null }[]>(),
  ]);
  return {
    problemTypes: problemTypes ?? [],
    products: products ?? [],
    people: (people ?? []).map((w) => ({ worker_id: w.worker_id, active: w.active, supervisor_id: w.supervisor_id, name: personName(w.users) })),
  };
}

const FORM_ICON = "🧴";

export function hydrateFields(fields: TaskField[], catalog: Catalog): TaskField[] {
  return fields.map((f) => {
    if (f.type === "problem_picker") {
      const options: TaskFieldOption[] = catalog.problemTypes.map((p) => ({
        value: p.problem_type_id,
        icon: p.icon,
        group: p.problem_group,
        label: { th: p.name_th, my: p.name_my, en: p.name_en },
      }));
      return { ...f, options };
    }
    if (f.type === "product_picker") {
      const options: TaskFieldOption[] = [
        ...catalog.products.map((p): TaskFieldOption => ({
          value: p.product_id, icon: FORM_ICON, label: { th: p.name_th, my: p.name_my, en: p.name_en },
          // What a worker who can't read the name matches against the shelf (farm request, Dec 2026).
          ...(productPhoto(p.product_id) ? { image: productPhoto(p.product_id) } : {}),
          ...(p.package_th ? { hint: { th: p.package_th, my: p.package_my ?? p.package_en ?? p.package_th, en: p.package_en ?? p.package_th } } : {}),
          kinds: p.spray_kinds ?? [],
        })),
        { value: PRODUCT_NONE, icon: "✂️", label: { th: "ไม่ใช้ผลิตภัณฑ์", my: "ထုတ်ကုန် မသုံးပါ", en: "No product" } },
        { value: PRODUCT_OTHER, icon: "📝", label: { th: "อื่น ๆ (เขียนในหมายเหตุ)", my: "အခြား (မှတ်ချက်တွင် ရေးပါ)", en: "Other (write it in the note)" } },
      ];
      return { ...f, options };
    }
    if (f.type === "worker_multi_picker") {
      const options: TaskFieldOption[] = catalog.people.map((p) => ({
        value: p.worker_id, icon: "👷", label: { th: p.name, my: p.name, en: p.name },
        supervisor: p.supervisor_id, ...(p.active ? {} : { inactive: true }),
      }));
      return { ...f, options };
    }
    return f;
  });
}

export function needsCatalog(fields: TaskField[]): boolean {
  return fields.some((f) => f.type === "problem_picker" || f.type === "product_picker" || f.type === "worker_multi_picker");
}

/** Fill in one definition's picker options (no catalog query unless it has pickers). */
export async function hydrateTaskDef<T extends Pick<DbTaskDefinition, "fields">>(admin: SupabaseClient, def: T): Promise<T> {
  if (!needsCatalog(def.fields)) return def;
  return { ...def, fields: hydrateFields(def.fields, await loadCatalog(admin)) };
}
