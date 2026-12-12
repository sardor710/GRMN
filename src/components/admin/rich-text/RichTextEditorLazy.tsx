"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import type { RichTextEditorProps } from "./RichTextEditor";

// CKEditor 5 is loaded on demand, in the browser only, when an editor is first shown.
const RichTextEditor = dynamic(() => import("./RichTextEditor").then((module) => module.RichTextEditor), {
  ssr: false,
  loading: () => (
    <div aria-busy="true" aria-label="Loading the editor" className="space-y-2">
      <div className="h-10 animate-pulse border border-[#d9d9d9] bg-[#f2f2f2]" />
      <div className="h-[480px] animate-pulse border border-[#d9d9d9] bg-white" />
    </div>
  ),
});

export interface RichTextEditorLazyProps extends RichTextEditorProps {
  /** Accessible label and id for the HTML textarea shown if the visual editor cannot start. */
  fallbackLabel?: string;
  fallbackId?: string;
  fallbackClassName?: string;
}

/**
 * Lazy (ssr: false) RichTextEditor with an HTML textarea fallback if CKEditor fails to start. The editor reads
 * `value` once on mount: remount it with a changing `key` when the content changes from outside.
 */
export function RichTextEditorLazy({ fallbackLabel = "HTML", fallbackId, fallbackClassName, onFailure, onChange, value, ...rest }: RichTextEditorLazyProps) {
  const [failure, setFailure] = useState<string | null>(null);
  if (failure !== null) {
    return (
      <>
        <p role="alert" className="mb-2 text-[13px] text-[#a30d28]">The visual editor could not start ({failure}). You can still edit the HTML below.</p>
        <label htmlFor={fallbackId} className="sr-only">{fallbackLabel}</label>
        <textarea
          id={fallbackId}
          rows={22}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={fallbackClassName ?? "w-full border border-[#d9d9d9] bg-white p-2 font-mono text-[12px] leading-relaxed"}
        />
      </>
    );
  }
  return (
    <RichTextEditor
      {...rest}
      value={value}
      onChange={onChange}
      onFailure={(message) => {
        setFailure(message);
        onFailure?.(message);
      }}
    />
  );
}
