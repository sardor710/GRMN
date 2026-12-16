"use client";

import { useEffect, useRef, useState } from "react";

/** Shows a generated password exactly once. The server never stores or returns it again. */
export function SecretDialog({ title, email, password, onClose }: { title: string; email: string; password: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="secret-title" className="m-auto w-[min(32rem,calc(100vw-2rem))] border border-black bg-white p-6 text-black backdrop:bg-black/50">
      <h2 id="secret-title" className="g-heading g-h3">{title}</h2>
      <p className="mt-3 text-sm text-neutral-700">Give these sign-in details to {email} privately. This password is shown once and cannot be recovered. At first sign-in they set up an authenticator app for MFA.</p>
      <dl className="mt-4 space-y-3 text-sm">
        <div><dt className="text-xs uppercase tracking-[0.64px] text-neutral-600">Email</dt><dd className="mt-1 break-all font-medium">{email}</dd></div>
        <div><dt className="text-xs uppercase tracking-[0.64px] text-neutral-600">One-time password</dt>
          <dd className="mt-1 break-all border border-garmin-rule bg-neutral-50 p-3 font-mono text-[13px]" data-testid="one-time-password">{password}</dd></div>
      </dl>
      <div className="mt-6 flex justify-end gap-3">
        <button type="button" className="g-btn g-btn--sm g-btn--secondary" onClick={() => { void navigator.clipboard.writeText(password).then(() => setCopied(true)); }}>{copied ? "Copied" : "Copy password"}</button>
        <button type="button" className="g-btn g-btn--sm g-btn--black" onClick={() => ref.current?.close()}>Done</button>
      </div>
    </dialog>
  );
}
