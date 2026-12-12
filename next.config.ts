import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  /* config options here */
  output: "standalone",
  // Visual QA only: NEXT_DEV_INDICATORS=0 hides the dev-mode "N" badge so diff captures are clean. No effect on builds.
  ...(process.env.NEXT_DEV_INDICATORS === "0" ? { devIndicators: false as const } : {}),
  // Draft preview links (/{lang}/preview/{token}): never cached, never indexed, and the token never leaves in a Referer.
  // No X-Frame-Options / frame-ancestors on purpose: the admin shows this page in a same-origin iframe. The bare
  // /preview/{token} form only redirects to the localized one, and its Location carries the token too.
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
