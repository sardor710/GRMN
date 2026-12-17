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
          "/account",
          "/*/cart",
          "/*/account",
          "/preview/",
          "/*/preview/",
        ],
      },
      {
        userAgent: "Googlebot",
        allow: "/",
        disallow: ["/admin/", "/api/admin/", "/preview/", "/*/preview/"],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
