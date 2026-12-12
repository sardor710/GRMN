"use client";

import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import Script from "next/script";
import { initAnalytics } from "@/lib/analytics/events";
import { isFramed, trackingSuppressed } from "@/lib/preview-path";

// Task 5.2: Google tags for the storefront only (rendered by src/app/[lang]/layout.tsx; the admin root layout
// never renders it). GTM when a container id is set (GA4 is configured inside the container, so gtag.js is not
// loaded too); otherwise gtag.js when a GA4 id is set; otherwise nothing.
//
// The queue (window.dataLayer, and gtag() with its js/config commands) is set up in an effect. This component is
// the first child of <body>, so its effect runs before any page effect: the first view_item always finds the
// delivery mode set. The tag script itself loads afterInteractive and reads the queued entries.

const subscribeNothing = () => () => {};

// The tags stay off on a draft preview URL (its path holds a secret token that Google would receive as
// page_location) and inside the admin's phone-frame iframe. The first render (server and hydration) therefore
// renders nothing; the tag script is rendered once the browser has said the page is neither framed nor a preview.
export function Analytics({ ga4Id, gtmId }: { ga4Id?: string; gtmId?: string }) {
  const pathname = usePathname();
  // Server and hydration snapshot: framed (so nothing renders); the browser snapshot is the real value.
  const framed = useSyncExternalStore(subscribeNothing, isFramed, () => true);
  const allowed = !trackingSuppressed(pathname, framed);
  // The queue is set up in the first commit's effect (this is the first child of <body>, so it runs before any page
  // effect and the first view_item finds the delivery mode set), decided from the real location, not from state.
  useEffect(() => {
    if (!trackingSuppressed(window.location.pathname, isFramed())) initAnalytics({ ga4Id, gtmId });
  }, [ga4Id, gtmId]);

  if (!allowed) return null;
  if (gtmId) {
    const id = encodeURIComponent(gtmId);
    return (
      <>
        <Script id="gtm" strategy="afterInteractive" src={`https://www.googletagmanager.com/gtm.js?id=${id}`} />
        <noscript>
          <iframe src={`https://www.googletagmanager.com/ns.html?id=${id}`} title="Google Tag Manager" height="0" width="0" className="invisible hidden" />
        </noscript>
      </>
    );
  }
  if (ga4Id) return <Script id="gtag" strategy="afterInteractive" src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ga4Id)}`} />;
  return null;
}
