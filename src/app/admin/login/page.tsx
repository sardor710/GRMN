"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { GarminLogo } from "@/components/icons";
import { restartStaffAuthentication } from "@/lib/staff-auth-recovery";
import { AdminLanguageSwitch } from "@/components/admin/AdminLanguageSwitch";

type Step = "password"|"enroll"|"verify"|"restart";
interface AuthResult {
  success?: boolean;
  mfaRestartRequired?: boolean;
  error?: { code?: string; message?: string };
  mfaRequired?: boolean;
  mfaEnrolled?: boolean;
  staff?: boolean;
  user?: { id: string } | null;
  totpURI?: string;
  backupCodes?: string[];
}
async function authPost(operation: string, body: Record<string,unknown>) {
  const response = await fetch("/api/auth/"+operation, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
  const data: AuthResult = await response.json();
  return { response, data };
}
// Plan 2026-12-06 M2: the generic sentences /api/auth answers with (src/server/auth/http.ts) are shown in the admin
// language. Matched on code AND exact text, because the same codes also carry specific messages, which stay as sent.
const KNOWN_ERRORS: Record<string, { message: string; key: "authFailed" | "rateLimited" | "invalidInput" | "unavailable" }> = {
  UNAUTHENTICATED: { message: "Authentication could not be completed", key: "authFailed" }, // i18n-ignore
  FORBIDDEN: { message: "Authentication could not be completed", key: "authFailed" }, // i18n-ignore
  RATE_LIMITED: { message: "Too many authentication requests", key: "rateLimited" }, // i18n-ignore
  INVALID_INPUT: { message: "Invalid authentication input", key: "invalidInput" }, // i18n-ignore
  DEPENDENCY_UNAVAILABLE: { message: "Authentication is unavailable", key: "unavailable" }, // i18n-ignore
};
type RecoverReason = "verifyUnconfirmed" | "proofConsumed" | "enrollUnconfirmed" | null;

export default function AdminLoginPage() {
  const t = useTranslations("common.login");
  const tActions = useTranslations("common.actions");
  const router = useRouter();
  const [step,setStep] = useState<Step>("password");
  const [email,setEmail] = useState("");
  const [password,setPassword] = useState("");
  const [code,setCode] = useState("");
  const [backup,setBackup] = useState(false);
  const [totpURI,setTotpURI] = useState("");
  const [backupCodes,setBackupCodes] = useState<string[]>([]);
  const [savedCodes,setSavedCodes] = useState(false);
  const [loading,setLoading] = useState(false);
  const [error,setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/auth/get-session", { cache: "no-store" }).then(async response => {
      if (!response.ok) return;
      const data: AuthResult = await response.json();
      if (!active || !data.user || !data.staff) return;
      // Already admitted, or MFA is switched off (STAFF_MFA_REQUIRED=0): go straight to the admin.
      if (data.mfaRequired===false && !data.mfaRestartRequired) { router.replace("/admin"); return; }
      setStep(current => current==="restart" || data.mfaRestartRequired ? "restart" : data.mfaEnrolled ? "verify" : "enroll");
    }).catch(() => {});
    return () => { active = false; };
  }, [router]);

  const clearSensitive = () => {
    setPassword(""); setCode(""); setTotpURI(""); setBackupCodes([]); setSavedCodes(false); setBackup(false);
  };
  const serverError = (error: AuthResult["error"], fallback: string) => {
    const known = error?.code ? KNOWN_ERRORS[error.code] : undefined;
    return known && known.message === error?.message ? t(`errors.${known.key}`) : error?.message || fallback;
  };
  const recover = async (reason: RecoverReason) => {
    const result = await restartStaffAuthentication({clearSensitive,setStep,signOut:()=>authPost("sign-out",{})});
    // The recovery helper's own text is English; the outcome (signed out or not) picks a translated sentence.
    const outcome = t(result.signedOut ? "recover.signedOut" : "recover.notSignedOut");
    setError(reason ? `${t(`recover.${reason}`)} ${outcome}` : outcome);
    if (result.signedOut) router.refresh();
    return result;
  };
  const restart = async () => {
    setLoading(true);
    try { await recover(null); }
    finally { setLoading(false); }
  };
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); if (step==="restart") return; setLoading(true); setError("");
    try {
      if (step==="password") {
        const credential=password; setPassword("");
        const {response,data} = await authPost("sign-in/email", {email,password:credential});
        if (!response.ok) throw new Error(serverError(data.error, t("errors.signIn")));
        setPassword("");
        if (data.mfaRequired) { setStep("verify"); return; }
        const sessionResponse = await fetch("/api/auth/get-session", {cache:"no-store"});
        const session: AuthResult = await sessionResponse.json();
        if (!sessionResponse.ok || !session.staff) throw new Error(t("errors.staffRequired"));
        if (session.mfaRequired===false && !session.mfaRestartRequired) { router.replace("/admin"); router.refresh(); return; }
        setStep(session.mfaEnrolled ? "verify" : "enroll");
      } else if (step==="enroll" && !totpURI) {
        const credential=password; setPassword("");
        const {response,data} = await authPost("two-factor/enable", {password:credential});
        if (!response.ok || !data.totpURI || !data.backupCodes) throw new Error(serverError(data.error, t("errors.enrollUnavailable")));
        setPassword(""); setTotpURI(data.totpURI); setBackupCodes(data.backupCodes);
      } else {
        let proof: Awaited<ReturnType<typeof authPost>>;
        try { proof=await authPost(backup ? "two-factor/verify-backup-code" : "two-factor/verify-totp", {code}); }
        catch { await recover("verifyUnconfirmed"); return; }
        const {response,data}=proof;
        if (!response.ok) {
          if (data.error?.code==="MFA_STEP_UP_RETRY") {
            clearSensitive(); setStep("verify"); setError(data.error.message || t("errors.stepUpRetry")); return;
          }
          if (data.error?.code==="MFA_ADMISSION_RETRY" || data.error?.code==="MFA_RESTART_REQUIRED" || response.status>=500) {
            await recover("proofConsumed"); return;
          }
          setCode(""); throw new Error(serverError(data.error, t("errors.verifyFailed")));
        }
        clearSensitive();
        router.replace("/admin"); router.refresh();
      }
    } catch (failure) {
      if (step==="enroll") await recover("enrollUnconfirmed");
      else setError(failure instanceof Error ? failure.message : t("errors.unavailable"));
    }
    finally { setLoading(false); }
  };
  const enrollmentProof = step==="enroll" && !!totpURI;
  return <div className="fixed inset-0 z-50 flex min-h-screen items-center justify-center overflow-y-auto bg-neutral-100 p-4 text-black">
    <div className="relative my-auto w-full max-w-lg border border-border bg-white p-8 shadow-garmin-raised">
      <AdminLanguageSwitch className="absolute right-4 top-3" />
      <GarminLogo className="mx-auto h-6 w-auto text-black" />
      <h1 className="mt-6 text-center text-2xl">{t(`title.${step}`)}</h1>
      <p className="mt-3 text-sm text-neutral-600">{t("intro")}</p>
      {error && <p role="alert" className="mt-4 border border-garmin-error bg-white p-3 text-sm text-garmin-error">{error}</p>}
      {step!=="restart" && <form onSubmit={submit} className="mt-6 space-y-4">
        {step==="password" && <label className="block text-sm">{t("email")}<input type="email" autoComplete="username" required maxLength={254} value={email} onChange={e=>setEmail(e.target.value)} className="mt-1 block w-full border border-neutral-400 p-2" /></label>}
        {(step==="password" || (step==="enroll" && !totpURI)) && <label className="block text-sm">{step==="enroll" ? t("confirmPassword") : t("password")}<input type="password" autoComplete="current-password" required maxLength={128} value={password} onChange={e=>setPassword(e.target.value)} className="mt-1 block w-full border border-neutral-400 p-2" /></label>}
        {enrollmentProof && <div className="space-y-3 text-sm">
          <p>{t("enrollHelp")}</p>
          <label className="block">{t("setupUri")}<textarea readOnly value={totpURI} className="mt-1 block h-20 w-full break-all border border-neutral-400 p-2 font-mono text-xs" /></label>
          <p className="whitespace-pre-wrap break-all border border-border bg-neutral-50 p-3 font-mono text-xs">{backupCodes.join("\n")}</p>
          <label className="flex gap-2"><input type="checkbox" checked={savedCodes} onChange={e=>setSavedCodes(e.target.checked)} required />{t("savedCodes")}</label>
        </div>}
        {(step==="verify" || enrollmentProof) && <>
          <label className="block text-sm">{backup ? t("backupCode") : t("authenticatorCode")}<input autoComplete="one-time-code" inputMode={backup ? "text" : "numeric"} required minLength={6} maxLength={backup ? 64 : 6} pattern={backup ? undefined : "[0-9]{6}"} value={code} onChange={e=>setCode(e.target.value)} className="mt-1 block w-full border border-neutral-400 p-2 tabular-nums" /></label>
          {step==="verify" && <button type="button" onClick={()=>{setBackup(!backup);setCode("");}} className="text-sm underline">{backup ? t("useAuthenticator") : t("useBackupCode")}</button>}
        </>}
        <button type="submit" disabled={loading || (enrollmentProof && !savedCodes)} className="w-full bg-black p-3 text-sm uppercase text-white disabled:opacity-50">{loading ? tActions("pleaseWait") : step==="password" ? t("submit.continue") : step==="enroll" && !totpURI ? t("submit.createSetup") : t("submit.verify")}</button>
      </form>}
      {step!=="password" && <button type="button" onClick={restart} disabled={loading} className="mt-4 text-sm underline">{t("restart")}</button>}
    </div>
  </div>;
}
