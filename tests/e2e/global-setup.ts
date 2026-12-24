// Next.js dev mode compiles each route on first hit — on this project's WSL /mnt/c
// filesystem that can take well past a test's action timeout the first time a route
// is visited. Pre-warm every route the suite touches (unauthenticated is fine; a
// redirect to /login still forces the route to compile) so the timed tests don't pay
// that cost mid-assertion.
// A well-formed id that matches no case — enough to compile the dynamic case routes.
const NO_CASE = "00000000-0000-0000-0000-000000000000";
const ROUTES = [
  "/", "/login", "/scan", "/today", "/dashboard", "/alerts", "/trees", "/trees/new", "/trees/AL5-5", "/logs", "/workers", "/workers/new",
  "/workers/warmup", "/managers", "/managers/new", "/my-logs", "/my-logs/warmup",
  "/tree/AL5-5", "/tree/AL5-5/task/soil_acidity_check_v1",
  "/tree/AL5-5/task/problem_report_v1", "/problems", `/problems/${NO_CASE}`, "/plans", "/api/manager/plans",
  "/tree/AL5-5/task/care_task_v1",
  "/api/health", "/api/task-definitions", "/api/trees/AL5-5", "/api/manager/overview",
  "/api/manager/problems", `/api/manager/problems/${NO_CASE}`,
];

export default async function globalSetup() {
  const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
  for (const route of ROUTES) {
    try {
      await fetch(`${baseURL}${route}`, { redirect: "manual" });
    } catch {
      // Best-effort warmup — a real failure here will surface as a normal test failure.
    }
  }
}
