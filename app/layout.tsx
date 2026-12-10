import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { Toaster } from "sonner";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { LanguageProvider } from "@/lib/i18n/LanguageContext";
import { QueryProvider } from "@/components/QueryProvider";
import { NavTracker } from "@/components/BackLink";
import "./globals.css";

// One coordinated Noto family per script — no single typeface has well-designed
// glyphs across Latin, Thai and Burmese. Declared as a single CSS stack (see
// --font-sans in globals.css) so the renderer substitutes per glyph; never swap
// the whole font per screen or language.
//
// Three weights only (400/600/700) — light weights lose stroke definition in
// direct sunlight and for low-vision readers.
// The font files live in app/fonts (Fontsource builds of Google's Noto, SIL OFL — see
// app/fonts/OFL.txt) instead of next/font/google: that downloaded them from Google at every
// build, and Google kept refusing GitHub's CI runners (Dec 2026), failing builds at random.
const notoSans = localFont({
  src: [
    { path: "./fonts/noto-sans-latin-400-normal.woff2", weight: "400" },
    { path: "./fonts/noto-sans-latin-600-normal.woff2", weight: "600" },
    { path: "./fonts/noto-sans-latin-700-normal.woff2", weight: "700" },
  ],
  variable: "--font-noto-sans",
  display: "swap",
});

const notoThai = localFont({
  src: [
    { path: "./fonts/noto-sans-thai-thai-400-normal.woff2", weight: "400" },
    { path: "./fonts/noto-sans-thai-thai-600-normal.woff2", weight: "600" },
    { path: "./fonts/noto-sans-thai-thai-700-normal.woff2", weight: "700" },
  ],
  variable: "--font-noto-thai",
  display: "swap",
});

// Burmese was previously not loaded at all — it fell back to whatever the device
// had, which on older/budget hardware means tofu boxes or Zawgyi-mapped glyphs.
// Shipping the Unicode webfont is what makes Burmese render reliably.
const notoMyanmar = localFont({
  src: [
    { path: "./fonts/noto-sans-myanmar-myanmar-400-normal.woff2", weight: "400" },
    { path: "./fonts/noto-sans-myanmar-myanmar-600-normal.woff2", weight: "600" },
    { path: "./fonts/noto-sans-myanmar-myanmar-700-normal.woff2", weight: "700" },
  ],
  variable: "--font-noto-myanmar",
  display: "swap",
});

export const metadata: Metadata = {
  title: "ระบบบริหารสวนทุเรียน",
  description: "ระบบบันทึกและตรวจสอบการดูแลสวนทุเรียน",
  // Name under the home-screen icon (iOS "Add to Home Screen"); the icon itself is
  // app/apple-icon.png, and app/icon.svg is the browser tab icon — both picked up by
  // Next.js file conventions.
  appleWebApp: { title: "สวนทุเรียน" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Pinch-zoom stays enabled (WCAG 1.4.4) — the 16px input font rule in globals.css is
  // what stops iOS auto-zooming on focus. viewportFit "cover" makes env(safe-area-inset-*)
  // non-zero on notched iPhones, so the fixed bottom bars clear the home indicator.
  viewportFit: "cover",
  themeColor: "#1b5e20",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="th"
      className={`${notoSans.variable} ${notoThai.variable} ${notoMyanmar.variable}`}
    >
      <body className="min-h-dvh">
        <NavTracker />
        <LanguageProvider>
          <QueryProvider>{children}</QueryProvider>
          <Toaster position="top-center" richColors closeButton duration={3000} />
        </LanguageProvider>
        {/* Vercel Web Analytics (page views, no cookies) and Speed Insights (real-device
            load/response times per route). Both only collect on Vercel deployments, and
            each must be switched on in the project's dashboard tab of the same name. */}
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
