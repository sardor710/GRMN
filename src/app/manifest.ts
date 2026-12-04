import type { MetadataRoute } from "next";

/** Brand black of the header and hero; also the install splash and the Android status bar. */
export const APP_THEME_COLOR = "#000000";

/**
 * Web App Manifest served at /manifest.webmanifest. Chrome on Android installs the store as a full-screen
 * standalone WebAPK instead of a minimal-ui shortcut. Icons come from scripts/seo/generate-pwa-icons.mjs.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Garmin Kazakhstan",
    short_name: "Garmin",
    start_url: "/en",
    scope: "/",
    display: "standalone",
    background_color: APP_THEME_COLOR,
    theme_color: APP_THEME_COLOR,
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
