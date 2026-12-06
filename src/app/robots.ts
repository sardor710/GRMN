import type { MetadataRoute } from "next";
import { SITE_URL } from "@/i18n/seo";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/admin/",
          "/admin",
          "/api/admin/",
          "/api/admin",
          "/cart",
          "/preorder",
          "/account",
          "/*/cart",
          "/*/preorder",
          "/*/account",
          // Plan 2026-12-01: the comparison PDF download (seconds of CPU per hit, no search value).
          "/*/compare/pdf",
        ],
      },
      {
        userAgent: "Googlebot",
        allow: "/",
        disallow: ["/admin/", "/api/admin/", "/*/compare/pdf"],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
