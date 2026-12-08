import type { MetadataRoute } from "next";

/**
 * Web app manifest. The farm opens the app from a home-screen shortcut made in the browser
 * (Dec 2026); without a manifest the shortcut opens whatever page it was saved from — for
 * most, /login, so every tap meant typing the PIN again. start_url "/" sends a signed-in
 * person straight to their screen (workers → /today, staff → /dashboard).
 * display "browser" on purpose: it keeps opening in the normal browser (same sign-in, same
 * camera behaviour) instead of a separate standalone app window.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "สวนทุเรียน",
    short_name: "สวนทุเรียน",
    start_url: "/",
    scope: "/",
    display: "browser",
    background_color: "#f0eade",
    theme_color: "#1b5e20",
    icons: [
      { src: "/icon.svg", type: "image/svg+xml", sizes: "any" },
      { src: "/apple-icon.png", type: "image/png", sizes: "180x180" },
    ],
  };
}
