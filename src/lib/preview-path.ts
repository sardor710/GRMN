// Draft preview links carry a secret token in the path (/{lang}/preview/{token}). Nothing may record or send that
// URL: not the traffic beacon, not the Google tags. The same applies inside the admin's phone-frame iframe, where
// an editor reloading a published page would otherwise count as a real visit.
const PREVIEW_PATH = /^\/(?:[a-z]{2}\/)?preview\//;

export function isPreviewPath(pathname: string | null | undefined): boolean {
  return typeof pathname === "string" && PREVIEW_PATH.test(pathname);
}

/** True when page-view tracking and Google tags must stay off for this page. */
export function trackingSuppressed(pathname: string | null | undefined, framed: boolean): boolean {
  return framed || isPreviewPath(pathname);
}

/** True inside an iframe (the admin phone frame). Browser only. */
export function isFramed(): boolean {
  try { return window.self !== window.top; } catch { return true; }
}
