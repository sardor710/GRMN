"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { useTranslations } from "next-intl";

// CKEditor loads only in the admin, in the browser (it needs the DOM). Until it is ready a short note shows; if it
// fails to start, a plain textarea keeps the body editable (the server sanitizes either way).
const BlogBodyEditor = dynamic(() => import("./BlogBodyEditor").then((module) => module.BlogBodyEditor), {
  ssr: false,
  loading: () => <EditorLoading />,
});

function EditorLoading() {
  const t = useTranslations("blog");
  return <div className="flex min-h-[200px] items-center justify-center border border-[#d9d9d9] bg-[#f7f7f7] text-[13px] text-[#666]">{t("editor.loading")}</div>;
}

export interface BlogBodyFieldProps {
  /** Remount key: a different article or language loads fresh content. */
  id: string;
  label: string;
  value: string;
  onChange: (html: string) => void;
}

export function BlogBodyField({ id, label, value, onChange }: BlogBodyFieldProps) {
  const t = useTranslations("blog");
  const [failure, setFailure] = useState("");
  return (
    <div>
      <p className="mb-1 block text-xs font-semibold text-neutral-700">{label}</p>
      {failure ? (
        <>
          <p role="alert" className="mb-2 border border-garmin-error bg-white p-2 text-xs text-garmin-error">{t("editor.fallback", { message: failure })}</p>
          <textarea aria-label={label} rows={12} value={value} onChange={(event) => onChange(event.target.value)}
            className="w-full rounded-none border border-border bg-white p-3 font-mono text-sm text-black focus:border-black focus:outline-none" />
        </>
      ) : (
        <BlogBodyEditor key={id} value={value} label={label} onChange={onChange} onFailure={setFailure} />
      )}
    </div>
  );
}
