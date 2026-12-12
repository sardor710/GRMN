"use client";

import { useEffect, useRef } from "react";
import type { HeroBanner } from "@/lib/cms/types";
import { MobilePreviewFrame } from "@/components/admin/preview/MobilePreviewFrame";
import { DEFAULT_CROP, clampZoom, nudge, pointerToCrop } from "./hero-crop";

interface HeroCropEditorProps {
  banner: HeroBanner;
  onChange(next: HeroBanner["mobileCrop"]): void;
}

export function HeroCropEditor({ banner, onChange }: HeroCropEditorProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const dragging = useRef(false);
  const crop = banner.mobileCrop ?? DEFAULT_CROP;
  const unsupported = !banner.image || banner.image.includes("/homepage/hero/");

  // Posts the banner as currently edited to the embed (same origin only).
  useEffect(() => {
    if (unsupported) return;
    const frame = wrapperRef.current?.querySelector("iframe");
    frame?.contentWindow?.postMessage({ type: "hero-preview", banner: { ...banner, mobileCrop: banner.mobileCrop } }, window.location.origin);
  }, [banner, unsupported]);

  // Re-posts when the frame (re)loads and when the embed announces it is ready.
  useEffect(() => {
    if (unsupported) return;
    const wrapper = wrapperRef.current;
    const post = () => {
      wrapper?.querySelector("iframe")?.contentWindow?.postMessage({ type: "hero-preview", banner: { ...banner, mobileCrop: banner.mobileCrop } }, window.location.origin);
    };
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: unknown } | null;
      if (event.origin === window.location.origin && data && data.type === "hero-preview-ready") post();
    };
    // load does not bubble; capturing on the wrapper also covers a remounted iframe.
    wrapper?.addEventListener("load", post, true);
    window.addEventListener("message", onMessage);
    return () => {
      wrapper?.removeEventListener("load", post, true);
      window.removeEventListener("message", onMessage);
    };
  }, [banner, unsupported]);

  if (unsupported) {
    return (
      <p className="border border-border bg-muted p-3 text-xs text-neutral-700">
        Built-in slides use their own mobile image; the crop applies to uploaded images.
      </p>
    );
  }

  const move = (event: React.PointerEvent<HTMLDivElement>) => {
    const point = pointerToCrop(event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY);
    onChange({ ...crop, ...point });
  };

  return (
    <div ref={wrapperRef} className="space-y-3">
      <div>
        <p className="text-xs font-bold text-neutral-700">Phone crop</p>
        <p className="text-xs text-neutral-600">Drag the marker, or focus it and use the arrow keys (shift for 10%).</p>
      </div>
      <div
        className="relative touch-none select-none overflow-hidden border border-border"
        onPointerDown={(event) => {
          dragging.current = true;
          event.currentTarget.setPointerCapture(event.pointerId);
          move(event);
        }}
        onPointerMove={(event) => {
          if (dragging.current) move(event);
        }}
        onPointerUp={(event) => {
          dragging.current = false;
          event.currentTarget.releasePointerCapture?.(event.pointerId);
        }}
        onPointerCancel={() => {
          dragging.current = false;
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- admin preview of an arbitrary uploaded image */}
        <img src={banner.image} alt="" draggable={false} className="block w-full" />
        <div
          role="slider"
          tabIndex={0}
          aria-label="Focal point"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={crop.x}
          aria-valuetext={`Horizontal ${crop.x}%, vertical ${crop.y}%`}
          className="absolute h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-garmin-blue/70 shadow focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
          style={{ left: `${crop.x}%`, top: `${crop.y}%` }}
          onKeyDown={(event) => {
            if (!event.key.startsWith("Arrow")) return;
            event.preventDefault();
            onChange(nudge(crop, event.key, event.shiftKey));
          }}
        />
      </div>
      <div className="flex items-center gap-3">
        <label className="text-xs font-bold text-neutral-700" htmlFor="hero-crop-zoom">Zoom</label>
        <input
          id="hero-crop-zoom"
          type="range"
          min={0.5}
          max={3}
          step={0.05}
          value={crop.zoom}
          onChange={(event) => onChange({ ...crop, zoom: clampZoom(Number(event.target.value)) })}
          className="flex-1"
        />
        <span className="w-14 text-right text-xs tabular-nums">{crop.zoom.toFixed(2)}x</span>
        <button type="button" className="border border-border px-3 py-1 text-xs font-bold" onClick={() => onChange(undefined)}>
          Reset
        </button>
      </div>
      <MobilePreviewFrame src="/admin/preview/hero" title="Hero banner phone preview" />
    </div>
  );
}
