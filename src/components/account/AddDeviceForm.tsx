"use client";

import { useEffect, useId, useRef, useState } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { useApiErrorText } from "@/lib/use-api-error";
import { Loader2, X } from "lucide-react";
import type { DeviceDTO } from "@/contracts/commerce";
import type { SearchResponse, SearchHit, SearchLocale } from "@/contracts/search";
import { suggestionsUrl } from "@/components/search/search-helpers";
import { AccountRequestError } from "@/lib/account-client";

// 0040 (owner 2026-12-06): add a device to My devices by hand. The customer picks it from our catalog (search) or, when
// it is not there, types its name; then the serial number (required) and the purchase date (optional, not in the future).
// The server stores it as "Added by you" (no order, no warranty claim).

export interface AddDeviceCommand { productCode?: string; sku?: string; name?: string; serial: string; purchasedOn?: string }

export function AddDeviceForm({ locale, onAdd, onClose }: { locale: SearchLocale; onAdd: (command: AddDeviceCommand) => Promise<DeviceDTO[]>; onClose: () => void }) {
  const t = useTranslations("AccountPortal.devices.add");
  const apiText = useApiErrorText();
  const id = useId();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [chosen, setChosen] = useState<SearchHit | null>(null);
  const [typed, setTyped] = useState(false);
  const [name, setName] = useState("");
  const [serial, setSerial] = useState("");
  const [date, setDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  // The shopper's own calendar day (toISOString would give the UTC day, a day behind in Almaty before 05:00).
  const now = new Date(), today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

  useEffect(() => { first.current?.focus(); }, [typed, chosen]);
  // Debounced catalog search (devices first; accessories are listed too, a customer may own one).
  useEffect(() => {
    if (typed || chosen || query.trim().length < 2) { setHits(null); return; }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const response = await fetch(suggestionsUrl(query, locale, 8), { signal: controller.signal, cache: "no-store" });
        const data = await response.json() as SearchResponse;
        setHits([...data.hits].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "device" ? -1 : 1)));
      } catch { if (!controller.signal.aborted) setHits([]); }
      finally { if (!controller.signal.aborted) setSearching(false); }
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, locale, typed, chosen]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!chosen && !(typed && name.trim())) { setError(t("needProduct")); return; }
    if (!serial.trim()) { setError(t("needSerial")); return; }
    if (date && date > today) { setError(t("futureDate")); return; }
    setSaving(true);
    try {
      await onAdd({ ...(chosen ? { productCode: chosen.productCode, ...(chosen.sku ? { sku: chosen.sku } : {}) } : { name: name.trim() }), serial: serial.trim(), ...(date ? { purchasedOn: date } : {}) });
      onClose();
    } catch (failure) {
      setError(failure instanceof AccountRequestError && failure.code === "DEVICE_LIMIT" ? t("limit") : failure instanceof Error ? apiText(failure) : String(failure));
    } finally { setSaving(false); }
  };

  return (
    <form onSubmit={submit} className="mb-6 border border-garmin-control p-4 text-[14px]" data-add-device aria-labelledby={`${id}-title`}>
      <div className="mb-3 flex items-center justify-between gap-4">
        <h3 id={`${id}-title`} className="text-[16px] font-bold text-black">{t("title")}</h3>
        <button type="button" onClick={onClose} aria-label={t("cancel")} className="grid h-8 w-8 place-items-center text-black hover:bg-muted"><X className="h-4 w-4" aria-hidden="true" /></button>
      </div>
      {error && <p role="alert" className="mb-3 border border-garmin-error p-2 text-garmin-error">{error}</p>}

      {chosen ? (
        <div className="mb-4">
          <p className="mb-1 font-bold">{t("product")}</p>
          <div className="flex items-center gap-3 border border-garmin-control p-2">
            {chosen.image ? <Image src={chosen.image} alt="" width={40} height={40} className="h-10 w-10 object-contain" /> : <span className="h-10 w-10 bg-muted" />}
            <span className="min-w-0 flex-1 truncate">{chosen.name}</span>
            <button type="button" onClick={() => { setChosen(null); setQuery(""); }} className="text-garmin-blue underline">{t("change")}</button>
          </div>
        </div>
      ) : typed ? (
        <div className="mb-4">
          <label htmlFor={`${id}-name`} className="mb-1 block font-bold">{t("name")}</label>
          <input ref={first} id={`${id}-name`} value={name} maxLength={200} onChange={event => setName(event.target.value)} className="g-input" placeholder={t("namePlaceholder")} />
          <button type="button" onClick={() => { setTyped(false); setName(""); }} className="mt-1 text-garmin-blue underline">{t("backToSearch")}</button>
        </div>
      ) : (
        <div className="mb-4">
          <label htmlFor={`${id}-search`} className="mb-1 block font-bold">{t("product")}</label>
          <input ref={first} id={`${id}-search`} type="search" value={query} onChange={event => setQuery(event.target.value)} className="g-input" placeholder={t("searchPlaceholder")} autoComplete="off" aria-controls={`${id}-hits`} />
          {searching && <p className="mt-2 flex items-center gap-2 text-garmin-text-muted"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> {t("searching")}</p>}
          {hits && !searching && (
            <ul id={`${id}-hits`} className="mt-2 max-h-64 divide-y divide-garmin-control overflow-y-auto border border-garmin-control" aria-label={t("results")}>
              {hits.length === 0 && <li className="p-2 text-garmin-text-muted">{t("noResults")}</li>}
              {hits.map(hit => (
                <li key={`${hit.productCode}:${hit.sku ?? ""}`}>
                  <button type="button" onClick={() => setChosen(hit)} className="flex w-full items-center gap-3 p-2 text-left hover:bg-muted">
                    {hit.image ? <Image src={hit.image} alt="" width={40} height={40} className="h-10 w-10 object-contain" /> : <span className="h-10 w-10 bg-muted" />}
                    <span className="min-w-0 flex-1 truncate">{hit.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button type="button" onClick={() => { setTyped(true); setName(query.trim()); }} className="mt-2 text-garmin-blue underline">{t("notListed")}</button>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor={`${id}-serial`} className="mb-1 block font-bold">{t("serial")}</label>
          <input id={`${id}-serial`} value={serial} maxLength={64} onChange={event => setSerial(event.target.value)} className="g-input font-mono" required aria-describedby={`${id}-serial-hint`} />
          <p id={`${id}-serial-hint`} className="mt-1 text-[13px] text-garmin-text-muted">{t("serialHint")}</p>
        </div>
        <div>
          <label htmlFor={`${id}-date`} className="mb-1 block font-bold">{t("date")}</label>
          <input id={`${id}-date`} type="date" value={date} max={today} min="1990-01-01" onChange={event => setDate(event.target.value)} className="g-input" />
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="submit" disabled={saving} className="g-btn g-btn--black">{saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}{t("save")}</button>
        <button type="button" onClick={onClose} className="g-btn g-btn--secondary">{t("cancel")}</button>
      </div>
    </form>
  );
}
