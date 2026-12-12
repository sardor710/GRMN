// Owner 2026-12-12: Claude Haiku 5.5 is the default model for auto-translate, SEO and search words. The
// Anthropic key wins when it is set; the OpenRouter key and model stay configured as the fallback.
import assert from "node:assert/strict";
import { test } from "node:test";

const load = () => import("../../src/server/i18n/machine-translate.ts");
const seo = () => import("../../src/server/seo/generate-runtime.ts");
const reply = (text, status = 200) => ({ ok: status < 400, status, json: async () => (status < 400 ? { content: [{ type: "text", text }] } : { error: { message: text } }) });

test("the Anthropic key wins, Haiku 5.5 is the default model, OpenRouter stays as the fallback", async () => {
  const { aiChatFromEnv, aiModelName, DEFAULT_ANTHROPIC_MODEL } = await load();
  assert.equal(DEFAULT_ANTHROPIC_MODEL, "claude-haiku-5-5");
  const both = { ANTHROPIC_API_KEY: "sk-ant-x", OPENROUTER_API_KEY: "or-x", OPENROUTER_MODEL: "some/model" };
  assert.equal(aiChatFromEnv(both).provider, "anthropic");
  assert.equal(aiChatFromEnv(both).model, "claude-haiku-5-5");
  assert.equal(aiModelName(both), "claude-haiku-5-5");
  assert.equal(aiChatFromEnv({ ...both, ANTHROPIC_MODEL: "claude-sonnet-5-5" }).model, "claude-sonnet-5-5");
  const fallback = { OPENROUTER_API_KEY: "or-x", OPENROUTER_MODEL: "some/model" };
  assert.equal(aiChatFromEnv(fallback).provider, "openrouter");
  assert.equal(aiModelName(fallback), "some/model");
  assert.equal(aiChatFromEnv({}), null);
  assert.equal(aiChatFromEnv({ ANTHROPIC_API_KEY: "  " }), null);
});

test("anthropicChat sends the system text apart, the key in a header, and returns the text", async () => {
  const { anthropicChat } = await load();
  let seen;
  const fetch = async (url, init) => { seen = { url, init, body: JSON.parse(init.body) }; return reply('{"s0":"Привет"}'); };
  const out = await anthropicChat({ apiKey: "sk-ant-secret", model: "claude-haiku-5-5", fetch }, [{ role: "system", content: "SYS" }, { role: "user", content: "USER" }]);
  assert.equal(out, '{"s0":"Привет"}');
  assert.equal(seen.url, "https://api.anthropic.com/v1/messages");
  assert.equal(seen.init.headers["x-api-key"], "sk-ant-secret");
  assert.equal(seen.init.headers["anthropic-version"], "2023-06-01");
  assert.equal(seen.body.model, "claude-haiku-5-5");
  assert.equal(seen.body.system, "SYS");
  assert.deepEqual(seen.body.messages, [{ role: "user", content: "USER" }]);
  assert.ok(!seen.init.body.includes("sk-ant-secret"), "the key is not in the body");
  assert.ok(!("temperature" in seen.body), "this model rejects temperature");
});

test("anthropicChat errors carry the status and message but never the key", async () => {
  const { anthropicChat } = await load();
  await assert.rejects(anthropicChat({ apiKey: "sk-ant-secret", model: "m", fetch: async () => reply("invalid x-api-key", 401) }, [{ role: "user", content: "u" }]), (e) => /answered 401: invalid x-api-key/.test(e.message) && !e.message.includes("sk-ant-secret"));
  await assert.rejects(anthropicChat({ apiKey: "k", model: "m", service: "AI service", fetch: async () => reply("slow down", 429) }, [{ role: "user", content: "u" }]), (e) => /^AI service daily limit/.test(e.message));
});

test("auto-translate through the Anthropic model fills the segments", async () => {
  const { chatTranslationModel } = await load();
  const model = chatTranslationModel(async (messages) => { assert.match(messages[0].content, /Russian/); return '```json\n{"a":"Часы"}\n```'; });
  assert.deepEqual(await model.complete({ locale: "ru", segments: { a: "Watch" } }), { a: "Часы" });
});

test("SEO answers are cut to fit and de-duplicated; unreadable answers are refused", async () => {
  const { normalizeSeo, fit } = await seo();
  const long = "Garmin fēnix 8 AMOLED Sport Smartwatch with Maps and Training Metrics";
  assert.ok(fit(long, 60).length <= 60 && !fit(long, 60).endsWith(" "));
  const out = normalizeSeo({ seoTitle: long, seoDescription: "d".repeat(300), focusKeywords: ["fenix 8", "Fenix 8", " garmin watch ", "", "a", "b", "c", "d", "e", "f"] });
  assert.ok(out.seoTitle.length <= 60 && out.seoDescription.length <= 160);
  assert.deepEqual(out.focusKeywords.slice(0, 2), ["fenix 8", "garmin watch"]);
  assert.ok(out.focusKeywords.length <= 8);
  assert.equal(normalizeSeo({ seoTitle: "x" }), null);
  assert.equal(normalizeSeo({ seoTitle: "t", seoDescription: "d", focusKeywords: [] }), null);
});

test("the SEO prompt carries only the record's own facts and the requested language", async () => {
  const { seoMessages } = await seo();
  const [system, user] = seoMessages({ kind: "product", name: "fēnix 8", description: "Watch", category: "Watches", specs: [{ label: "Battery", value: "16 days" }], locale: "ru" });
  assert.match(system.content, /Russian/);
  assert.match(system.content, /never invent/);
  assert.deepEqual(JSON.parse(user.content), { kind: "product", name: "fēnix 8", category: "Watches", description: "Watch", specs: [{ label: "Battery", value: "16 days" }] });
});
