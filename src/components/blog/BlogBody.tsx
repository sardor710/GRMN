"use client";

import { useMemo } from "react";
import { renderOverviewVideos } from "@/lib/overview/video";
import { playYoutubePoster } from "@/components/product/OverviewContent";
import { cn } from "@/lib/utils";
import styles from "./BlogBody.module.css";

/**
 * A blog article body written in CKEditor (2026-12-08). `html` must already be sanitized (sanitizeBlogHtml).
 * YouTube media blocks become click-to-play posters (same as the product Overview); a click swaps the poster for
 * an inline youtube-nocookie player. Without JavaScript the poster is a link to the video.
 */
export function BlogBody({ html, className }: { html: string; className?: string }) {
  const rendered = useMemo(() => renderOverviewVideos(html), [html]);
  return <div className={cn(styles.body, className)} onClick={playYoutubePoster} dangerouslySetInnerHTML={{ __html: rendered }} />;
}

/** The class the admin editor's editable area wears, so writing looks like the published article. */
export const blogBodyClass = styles.body;
