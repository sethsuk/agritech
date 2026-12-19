/**
 * The app's own durian icon (app/icon.svg — the same picture as the home-screen icon). The
 * headers used 🌳, which is also the Trees tab in the supervisor bottom bar, so supervisors
 * took the logo for that tab (farm, Dec 2026).
 */
export function AppLogo({ className = "h-8 w-8" }: { className?: string }) {
  // A tiny static SVG: next/image would add nothing here.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/icon.svg" alt="" aria-hidden className={`flex-shrink-0 rounded-full ${className}`} />;
}
