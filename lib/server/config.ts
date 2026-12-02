// Deployment config shared by API routes (env vars, not DB data).

/** Days without a log before a tree counts as "not checked recently". */
export const STALE_TREE_DAYS = (() => {
  const n = Number(process.env.STALE_TREE_DAYS ?? "3");
  return Number.isFinite(n) && n > 0 ? n : 3;
})();
