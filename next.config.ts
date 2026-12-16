import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  /* config options here */
  output: "standalone",
  // Plan 2026-12-01 (compare PDF): react-pdf's reconciler needs the regular React build, not the bundled react-server one.
  serverExternalPackages: ["@react-pdf/renderer"],
  // Plan 2026-12-01 M5: the PDF render worker is loaded by path at runtime (not bundled), so it is copied in explicitly.
  outputFileTracingIncludes: {
    "/[lang]/compare/pdf": ["./src/lib/compare/pdf/worker.mjs", "./src/lib/compare/pdf/document.mjs"],
  },
  // Visual QA only: NEXT_DEV_INDICATORS=0 hides the dev-mode "N" badge so diff captures are clean. No effect on builds.
  ...(process.env.NEXT_DEV_INDICATORS === "0" ? { devIndicators: false as const } : {}),
  // Draft preview links (/{lang}/preview/{token}): never cached, never indexed, and the token never leaves in a Referer.
  // No X-Frame-Options / frame-ancestors on purpose: the admin shows this page in a same-origin iframe. The bare
  // /preview/{token} form only redirects to the localized one, and its Location carries the token too.
  // "Staff" became Access Control (owner 2026-12-16); keep the old address working.
  async redirects() {
    return [{ source: "/admin/admins", destination: "/admin/access", permanent: false }];
  },
  async headers() {
    const previewHeaders = [
      { key: "Cache-Control", value: "no-store" },
      { key: "X-Robots-Tag", value: "noindex, nofollow" },
      { key: "Referrer-Policy", value: "no-referrer" },
    ];
    return [
      { source: "/:lang/preview/:path*", headers: previewHeaders },
      { source: "/preview/:path*", headers: previewHeaders },
    ];
  },
};

export default withNextIntl(nextConfig);
