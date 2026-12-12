import "server-only";
import type { FieldSpec } from "../../i18n/translate-record.ts";

// Owner 2026-11-19: Russian and Kazakh are machine-translated by default through OpenRouter
// (OPENROUTER_API_KEY, OPENROUTER_MODEL). translateRecord walks a record with its translation spec
// (src/i18n/translate-record.js), sends every English text that still lacks a translation in
// bounded batches, and returns the overlay ({ ru?, kk? }) with existing staff translations kept.
// HTML fields are translated text node by text node, so tags, attributes, classes and image paths
// stay byte-identical. The result goes into the admin form; staff review it and save.

export type MachineLocale = "ru" | "kk";
export interface TranslationModel { complete(input: { locale: MachineLocale; segments: Record<string, string> }): Promise<Record<string, string>> }
type Json = unknown;
type Overlay = Record<string, Json>;

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const blank = (value: unknown) => typeof value !== "string" || value.trim() === "";
// Text worth translating: letters present (not only numbers, units, entities or punctuation).
const translatable = (text: string) => /\p{L}{2,}/u.test(text.replace(/&[a-z#0-9]+;/gi, ""));

interface Slot { key: string; text: string; set: (overlay: Overlay, value: string) => void }

function at(overlay: Overlay, path: (string | number)[], create = true): Overlay | Json[] | undefined {
  let node: Overlay | Json[] = overlay;
  for (const [index, part] of path.entries()) {
    const nextIsIndex = typeof path[index + 1] === "number";
    const current = (node as Record<string | number, Json>)[part];
    if (current === undefined || current === null) { if (!create) return undefined; (node as Record<string | number, Json>)[part] = nextIsIndex ? [] : {}; }
    node = (node as Record<string | number, Json>)[part] as Overlay | Json[];
  }
  return node;
}
function read(overlay: Overlay | undefined, path: (string | number)[]): unknown {
  let node: unknown = overlay;
  for (const part of path) { if (node === null || typeof node !== "object") return undefined; node = (node as Record<string | number, unknown>)[part]; }
  return node;
}

/** Collects the empty translation slots of one locale, with setters that write into the overlay. */
function collect(record: Record<string, unknown>, spec: FieldSpec, existing: Overlay, htmlFields: Set<string>): Slot[] {
  const slots: Slot[] = [];
  let counter = 0;
  const add = (path: (string | number)[], field: string, text: string) => {
    if (!translatable(text) || !blank(read(existing, [...path, field]))) return;
    if (htmlFields.has(field)) {
      // HTML: one slot per text node; the overlay field is rebuilt from the translated nodes.
      const parts = text.split(/(<[^>]+>)/);
      const translated = [...parts];
      const finish = (overlay: Overlay) => { (at(overlay, path) as Overlay)[field] = translated.join(""); };
      parts.forEach((part, index) => {
        if (part.startsWith("<") || !translatable(part)) return;
        const lead = part.match(/^\s*/)![0], tail = part.match(/\s*$/)![0];
        slots.push({ key: `s${counter++}`, text: part.trim(), set: (overlay, value) => { translated[index] = lead + value.trim() + tail; finish(overlay); } });
      });
      return;
    }
    slots.push({ key: `s${counter++}`, text: text.trim(), set: (overlay, value) => { (at(overlay, path) as Overlay)[field] = value.trim(); } });
  };
  const walk = (node: Record<string, unknown>, nodeSpec: FieldSpec, path: (string | number)[]) => {
    for (const field of nodeSpec.scalars ?? []) if (typeof node[field] === "string") add(path, field, node[field] as string);
    for (const field of nodeSpec.stringLists ?? []) {
      const list = node[field];
      if (Array.isArray(list)) list.forEach((item, index) => {
        if (typeof item !== "string" || !translatable(item) || !blank(read(existing, [...path, field, index]))) return;
        slots.push({ key: `s${counter++}`, text: item.trim(), set: (overlay, value) => { const parent = at(overlay, path) as Overlay; if (!Array.isArray(parent[field])) parent[field] = []; const target = parent[field] as Json[]; for (let i = target.length; i < index; i++) target[i] = ""; target[index] = value.trim(); } });
      });
    }
    for (const [field, sub] of Object.entries(nodeSpec.lists ?? {})) {
      const list = node[field];
      if (Array.isArray(list)) list.forEach((item, index) => { if (isObject(item)) walk(item, sub, [...path, field, index]); });
    }
    // A nested object (a variant's `content`): only the blocks it actually has are walked.
    for (const [field, sub] of Object.entries(nodeSpec.objects ?? {})) {
      const child = node[field];
      if (isObject(child)) walk(child, sub, [...path, field]);
    }
    for (const [field, sub] of Object.entries(nodeSpec.keyed ?? {})) {
      const list = node[field];
      if (Array.isArray(list)) for (const item of list) if (isObject(item) && typeof item.id === "string") walk(item, sub, [...path, field, item.id]);
    }
    if (path.length === 0) for (const patch of nodeSpec.idPatches ?? []) {
      if (patch.map === "imageAlts") continue; // alt texts: many and low value for a free model; left to staff
      const visit = (items: unknown, depth: number) => {
        if (!Array.isArray(items)) return;
        for (const item of items) {
          if (!isObject(item)) continue;
          if (depth < patch.path.length - 1) { visit(item[patch.path[depth + 1]], depth + 1); continue; }
          const text = item[patch.field];
          if (typeof item.id === "string" && typeof text === "string") add([patch.map], item.id, text);
        }
      };
      visit(node[patch.path[0]], 0);
    }
  };
  walk(record, spec, []);
  return slots;
}

function batches(slots: Slot[], maxItems: number, maxChars: number): Slot[][] {
  const out: Slot[][] = [];
  let current: Slot[] = [], size = 0;
  for (const slot of slots) {
    if (current.length && (current.length >= maxItems || size + slot.text.length > maxChars)) { out.push(current); current = []; size = 0; }
    current.push(slot); size += slot.text.length;
  }
  if (current.length) out.push(current);
  return out;
}

export async function translateRecord(input: {
  record: Record<string, unknown>; spec: FieldSpec; htmlFields?: readonly string[]; existing: Record<string, unknown> | undefined;
  locales: readonly MachineLocale[]; model: TranslationModel; batch?: { maxItems: number; maxChars: number };
  /** Stop starting new batches after this many ms; the caller repeats until `remaining` is 0. */
  budgetMs?: number;
  /** Batches sent at the same time (default 3). */
  concurrency?: number;
}): Promise<{ translations: Record<string, Overlay>; filled: number; remaining: number }> {
  const html = new Set(input.htmlFields ?? []), existing = isObject(input.existing) ? input.existing : {};
  const translations: Record<string, Overlay> = {};
  for (const [locale, overlay] of Object.entries(existing)) if (isObject(overlay)) translations[locale] = structuredClone(overlay);
  let filled = 0, remaining = 0;
  const deadline = input.budgetMs === undefined ? Infinity : Date.now() + input.budgetMs;
  for (const locale of input.locales) {
    const current = translations[locale] ?? {};
    const slots = collect(input.record, input.spec, current, html);
    // Each distinct text is translated once (spec values, repeated labels, flat and grouped specs).
    const byText = new Map<string, Slot[]>();
    for (const slot of slots) byText.set(slot.text, [...(byText.get(slot.text) ?? []), slot]);
    const unique = [...byText.entries()].map(([text, group], index) => ({ key: `s${index}`, text, group }));
    // Small batches (a free model answers a 20-text batch well within one call's timeout), up to
    // `concurrency` at a time; no new wave starts after the time budget.
    const groups = batches(unique as unknown as Slot[], input.batch?.maxItems ?? 20, input.batch?.maxChars ?? 2000) as unknown as typeof unique[];
    const concurrency = input.concurrency ?? 3;
    for (let start = 0; start < groups.length; start += concurrency) {
      const wave = groups.slice(start, start + concurrency);
      if (Date.now() >= deadline) { for (const group of wave) remaining += group.reduce((n, u) => n + u.group.length, 0); continue; }
      const results = await Promise.allSettled(wave.map(group => input.model.complete({ locale, segments: Object.fromEntries(group.map(u => [u.key, u.text])) })));
      results.forEach((outcome, index) => {
        const group = wave[index];
        if (outcome.status === "rejected") { remaining += group.reduce((n, u) => n + u.group.length, 0); return; }
        for (const u of group) {
          const value = outcome.value[u.key];
          if (typeof value === "string" && value.trim()) for (const slot of u.group) { slot.set(current, value); filled++; }
        }
      });
      // Every call in the wave failed: report the cause instead of looping on nothing.
      if (results.every(r => r.status === "rejected")) throw (results[0] as PromiseRejectedResult).reason;
    }
    if (Object.keys(current).length) translations[locale] = current;
  }
  return { translations, filled, remaining };
}

const LANGUAGE: Record<MachineLocale, string> = { ru: "Russian", kk: "Kazakh (written in the Kazakh Cyrillic alphabet only; never Latin or Turkish letters)" };

export interface OpenRouterConfig {
  apiKey: string; model: string; fetch?: typeof fetch; timeoutMs?: number;
  /** Names the caller in error messages; default "Translation service" (the translate runtime matches that prefix). */
  service?: string;
}
export interface ChatMessage { role: "system" | "user"; content: string }
/** One chat call: messages in, the answer's text out. Injected everywhere so tests never reach OpenRouter. */
export type ChatFunction = (messages: ChatMessage[]) => Promise<string>;

/** True for OpenRouter's daily-limit error (the caller stops instead of retrying). */
export const isDailyLimitError = (error: unknown): boolean => error instanceof Error && /^(Translation|AI) service daily limit/.test(error.message);

/**
 * One OpenRouter chat-completions call (JSON answer requested). Errors carry the HTTP status and OpenRouter's
 * own short explanation only, never the request or the key; a timeout surfaces as AbortError/TimeoutError.
 */
export async function openRouterChat(config: OpenRouterConfig, messages: ChatMessage[]): Promise<string> {
  const request = config.fetch ?? fetch, service = config.service ?? "Translation service";
  const response = await request("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST", signal: AbortSignal.timeout(config.timeoutMs ?? 40_000),
    headers: { "content-type": "application/json", authorization: `Bearer ${config.apiKey}`, "x-title": "GRMN store admin" },
    body: JSON.stringify({ model: config.model, temperature: 0.2, response_format: { type: "json_object" }, messages }),
  });
  if (!response.ok) {
    // OpenRouter explains limits in plain words (for example the free-models-per-day limit); pass
    // that on, but never the request or the key.
    const detail = await response.json().catch(() => null) as { error?: { message?: string; metadata?: { limit_source?: string; headers?: Record<string, string> } } } | null;
    const reset = Number(detail?.error?.metadata?.headers?.["X-RateLimit-Reset"]);
    if (response.status === 429 && detail?.error?.metadata?.limit_source?.includes("daily"))
      throw new Error(`${service} daily limit reached${Number.isFinite(reset) ? ` (resets ${new Date(reset).toISOString().replace("T", " ").slice(0, 16)} UTC)` : ""}: add credits on openrouter.ai to raise it`);
    throw new Error(`${service} answered ${response.status}${detail?.error?.message ? `: ${detail.error.message.slice(0, 160)}` : ""}`);
  }
  const data = await response.json() as { choices?: { message?: { content?: string } }[] };
  return data.choices?.[0]?.message?.content ?? "";
}

/** OPENROUTER_MODEL, or the default free model. */
export const openRouterModelName = (env: Readonly<Record<string, string | undefined>> = process.env): string => env.OPENROUTER_MODEL?.trim() || "nvidia/nemotron-3.5-super-vl:free";

/** The chat function (errors say "AI service …") for the configured OpenRouter key and model, or null when no key is set. */
export function openRouterChatFromEnv(env: Readonly<Record<string, string | undefined>> = process.env): { chat: ChatFunction; model: string } | null {
  const apiKey = env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) return null;
  const model = openRouterModelName(env);
  return { chat: messages => openRouterChat({ apiKey, model, service: "AI service" }, messages), model };
}

/** Translation model on top of any chat function (OpenRouter or Anthropic). Errors carry the HTTP status only, never the key. */
export function chatTranslationModel(chat: ChatFunction): TranslationModel {
  return {
    async complete({ locale, segments }) {
      const system = `You translate an online store's product and content text from English to ${LANGUAGE[locale]}. ` +
        "Keep brand and product names (Garmin, fēnix, MARQ, Venu, Forerunner, Instinct, inReach, Connect IQ, Garmin Pay), model and part numbers, units and numbers unchanged. " +
        "Translate naturally for shoppers. Answer with one JSON object only: the same keys, each value the translation of that key's text.";
      // (A timeout surfaces as AbortError/TimeoutError and is reported as a retryable 503.)
      const content = await chat([{ role: "system", content: system }, { role: "user", content: JSON.stringify(segments) }]);
      const json = content.replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "");
      const start = json.indexOf("{"), end = json.lastIndexOf("}");
      try { const parsed = JSON.parse(json.slice(start, end + 1)); return isObject(parsed) ? Object.fromEntries(Object.entries(parsed).filter(([, v]) => typeof v === "string")) as Record<string, string> : {}; }
      catch { throw new Error("Translation service returned unreadable output; try again"); }
    },
  };
}

/** OpenRouter chat-completions model. */
export function openRouterModel(config: OpenRouterConfig): TranslationModel {
  return chatTranslationModel(messages => openRouterChat(config, messages));
}

export interface AnthropicConfig { apiKey: string; model: string; fetch?: typeof fetch; timeoutMs?: number; service?: string; maxTokens?: number }

/**
 * One Anthropic Messages API call: the system message goes in `system`, the rest are the turns; the answer's text comes back.
 * Errors carry the HTTP status and Anthropic's own short message only, never the request or the key.
 */
export async function anthropicChat(config: AnthropicConfig, messages: ChatMessage[]): Promise<string> {
  const request = config.fetch ?? fetch, service = config.service ?? "Translation service";
  const system = messages.filter(m => m.role === "system").map(m => m.content).join("\n\n");
  const response = await request("https://api.anthropic.com/v1/messages", {
    method: "POST", signal: AbortSignal.timeout(config.timeoutMs ?? 40_000),
    headers: { "content-type": "application/json", "x-api-key": config.apiKey, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: config.model, max_tokens: config.maxTokens ?? 8192, ...(system ? { system } : {}), messages: messages.filter(m => m.role !== "system").map(m => ({ role: "user", content: m.content })) }),
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => null) as { error?: { message?: string } } | null;
    if (response.status === 429) throw new Error(`${service} daily limit reached: the Anthropic account is rate limited or out of credit`);
    throw new Error(`${service} answered ${response.status}${detail?.error?.message ? `: ${detail.error.message.slice(0, 160)}` : ""}`);
  }
  const data = await response.json() as { content?: { type?: string; text?: string }[] };
  return (data.content ?? []).filter(part => part.type === "text").map(part => part.text ?? "").join("");
}

/** Owner 2026-12-12: Claude Haiku 5.5 is the default model for auto-translate, SEO and search-word generation. */
export const DEFAULT_ANTHROPIC_MODEL = "claude-haiku-5-5";

/**
 * The AI provider from the environment: ANTHROPIC_API_KEY wins (ANTHROPIC_MODEL, default Haiku 5.5); otherwise the
 * OpenRouter key and model stay in use. `service` names the caller in error messages.
 */
export function aiChatFromEnv(env: Readonly<Record<string, string | undefined>> = process.env, service = "AI service"): { chat: ChatFunction; model: string; provider: "anthropic" | "openrouter" } | null {
  const anthropicKey = env.ANTHROPIC_API_KEY?.trim();
  if (anthropicKey) {
    const model = env.ANTHROPIC_MODEL?.trim() || DEFAULT_ANTHROPIC_MODEL;
    return { chat: messages => anthropicChat({ apiKey: anthropicKey, model, service }, messages), model, provider: "anthropic" };
  }
  const openRouter = openRouterChatFromEnv(env);
  return openRouter ? { chat: openRouter.chat, model: openRouter.model, provider: "openrouter" } : null;
}

/** The model name that answers (for the translation memory and the response). */
export const aiModelName = (env: Readonly<Record<string, string | undefined>> = process.env): string =>
  env.ANTHROPIC_API_KEY?.trim() ? (env.ANTHROPIC_MODEL?.trim() || DEFAULT_ANTHROPIC_MODEL) : openRouterModelName(env);

export function translationModelFromEnv(env: Readonly<Record<string, string | undefined>> = process.env): TranslationModel | null {
  const ai = aiChatFromEnv(env, "Translation service");
  return ai ? chatTranslationModel(ai.chat) : null;
}

/**
 * Translation memory (translation_memory): cached texts come back without a model call; new ones
 * are stored after the model answers. Keyed by the SHA-256 of the English text and the locale.
 */
export function withTranslationMemory(model: TranslationModel, store: {
  read(locale: MachineLocale, hashes: string[]): Promise<Map<string, string>>;
  write(locale: MachineLocale, rows: { hash: string; text: string }[]): Promise<void>;
  hash(text: string): string;
}): TranslationModel {
  return {
    async complete({ locale, segments }) {
      const entries = Object.entries(segments), hashes = entries.map(([, text]) => store.hash(text));
      const cached = await store.read(locale, hashes), out: Record<string, string> = {}, missing: Record<string, string> = {};
      entries.forEach(([key, text], i) => { const hit = cached.get(hashes[i]); if (hit) out[key] = hit; else missing[key] = text; });
      if (Object.keys(missing).length) {
        const fresh = await model.complete({ locale, segments: missing });
        const rows: { hash: string; text: string }[] = [];
        for (const [key, value] of Object.entries(fresh)) if (typeof value === "string" && value.trim() && key in missing) { out[key] = value; rows.push({ hash: store.hash(missing[key]), text: value.trim() }); }
        if (rows.length) await store.write(locale, rows);
      }
      return out;
    },
  };
}
