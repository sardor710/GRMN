"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/admin/ui";
import { IPHONE_17_PRO_MAX } from "./device";

const BEZEL = 12;
const OUTER_WIDTH = IPHONE_17_PRO_MAX.width + BEZEL * 2;
const OUTER_HEIGHT = IPHONE_17_PRO_MAX.height + BEZEL * 2;

export interface MobilePreviewFrameProps {
  src: string | null;
  title: string;
  /** Changing this value reloads the page inside the frame. */
  reloadKey?: string | number;
  emptyMessage?: string;
}

/** A phone-shaped frame showing `src` at the iPhone 17 Pro Max viewport, scaled down to fit its container. */
export function MobilePreviewFrame({ src, title, reloadKey = 0, emptyMessage }: MobilePreviewFrameProps) {
  const t = useTranslations("preview");
  const [nonce, setNonce] = useState(0);
  const [scale, setScale] = useState(1);
  const box = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const fit = () => setScale(Math.min(1, element.clientWidth / OUTER_WIDTH));
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="flex flex-col items-center gap-3">
      <div ref={box} className="w-full overflow-hidden">
        <div className="mx-auto" style={{ width: OUTER_WIDTH * scale, height: OUTER_HEIGHT * scale }}>
          <div
            className="relative origin-top-left rounded-[64px] bg-black shadow-lg"
            style={{ width: OUTER_WIDTH, height: OUTER_HEIGHT, padding: BEZEL, transform: `scale(${scale})` }}
          >
            <div className="relative h-full w-full overflow-hidden rounded-[52px] bg-white">
              {src === null ? (
                <p className="flex h-full items-center justify-center px-10 text-center text-[15px] text-[#808080]">{emptyMessage ?? t("frame.emptyDefault")}</p>
              ) : (
                <iframe
                  key={`${reloadKey}:${nonce}`}
                  src={src}
                  title={title}
                  width={IPHONE_17_PRO_MAX.width}
                  height={IPHONE_17_PRO_MAX.height}
                  className="block border-0 bg-white"
                />
              )}
              <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-3 h-[34px] w-[120px] -translate-x-1/2 rounded-full bg-black" />
            </div>
          </div>
        </div>
      </div>
      <Button type="button" variant="outline" size="sm" onClick={() => setNonce((value) => value + 1)} disabled={src === null}>
        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
        {t("frame.reload")}
      </Button>
    </div>
  );
}
