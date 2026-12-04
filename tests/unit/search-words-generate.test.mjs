// Smart search M2 (owner 2026-12-04): the admin Generate button and the backfill ask OpenRouter for search
// words in EN/RU/KZ. The chat function is injected, so no test ever calls the real API.
import assert from "node:assert/strict";
import { test } from "node:test";

const load = () => import("../../src/server/search/generate-words.ts");
const input = { name: "fēnix 9 Pro", family: "fēnix", categories: ["Smartwatches", "Outdoor watches"], options: ["43 mm", "AMOLED", "Solar"] };
const fakeChat = answer => { const calls = []; const chat = async messages => { calls.push(messages); return typeof answer === "function" ? answer() : answer; }; chat.calls = calls; return chat; };

test("valid JSON → normalised lists, and the prompt carries the product and the rules", async () => {
  const { generateSearchWords, SEARCH_WORDS_PROMPT } = await load();
  const chat = fakeChat(JSON.stringify({ en: ["fenix", " Fenix ", "fenix 9 pro", "", 42, "smartwatch"], ru: ["феникс", "часы для бега"], kk: ["феникс", "жүгіруге арналған сағат"] }));
  assert.deepEqual(await generateSearchWords(chat, input), { en: ["fenix", "fenix 9 pro", "smartwatch"], ru: ["феникс", "часы для бега"], kk: ["феникс", "жүгіруге арналған сағат"] });
  const [messages] = chat.calls;
  assert.equal(messages[0].role, "system"); assert.equal(messages[0].content, SEARCH_WORDS_PROMPT);
  assert.equal(messages[1].role, "user");
  const user = JSON.parse(messages[1].content);
  assert.equal(user.name, "fēnix 9 Pro"); assert.deepEqual(user.options, ["43 mm", "AMOLED", "Solar"]);
  assert.match(SEARCH_WORDS_PROMPT, /JSON/); assert.match(SEARCH_WORDS_PROMPT, /"en"/); assert.match(SEARCH_WORDS_PROMPT, /"kk"/);
  assert.match(SEARCH_WORDS_PROMPT, /часы для бега/); assert.match(SEARCH_WORDS_PROMPT, /жүгіруге арналған сағат/);
  assert.match(SEARCH_WORDS_PROMPT, /other model/i); assert.match(SEARCH_WORDS_PROMPT, /translit/i); assert.match(SEARCH_WORDS_PROMPT, /misspell/i);
});

test("JSON wrapped in ```json fences (and chatter around it) is parsed", async () => {
  const { generateSearchWords } = await load();
  const chat = fakeChat('Here you go:\n```json\n{"en":["venu"],"ru":["вену"],"kk":["вену"]}\n```\nEnjoy');
  assert.deepEqual(await generateSearchWords(chat, input), { en: ["venu"], ru: ["вену"], kk: ["вену"] });
});

test("a missing or non-list language becomes an empty list", async () => {
  const { generateSearchWords } = await load();
  assert.deepEqual(await generateSearchWords(fakeChat('{"en":["edge"],"ru":"эдж"}'), input), { en: ["edge"], ru: [], kk: [] });
});

test("garbage, non-object JSON or JSON without any words rejects with SEARCH_WORDS_UNPARSABLE", async () => {
  const { generateSearchWords } = await load();
  for (const answer of ["sorry, I cannot help", "", "{not json}", "[\"fenix\"]", '{"en":[],"ru":[],"kk":[]}', '{"words":["fenix"]}'])
    await assert.rejects(generateSearchWords(fakeChat(answer), input), e => e.message === "SEARCH_WORDS_UNPARSABLE", answer);
});

test("the caps are applied: at most 30 words per language, none over 40 characters", async () => {
  const { generateSearchWords } = await load();
  const many = Array.from({ length: 45 }, (_, i) => `word ${i}`);
  const result = await generateSearchWords(fakeChat(JSON.stringify({ en: ["x".repeat(41), ...many], ru: [], kk: [] })), input);
  assert.equal(result.en.length, 30); assert.equal(result.en[0], "word 0");
  assert.ok(result.en.every(word => word.length <= 40));
});

test("chat errors pass through unchanged (daily limit stays recognisable)", async () => {
  const { generateSearchWords } = await load();
  const chat = async () => { throw new Error("Translation service daily limit reached: add credits on openrouter.ai to raise it"); };
  await assert.rejects(generateSearchWords(chat, input), /daily limit/);
});

test("search-word text helpers: comma/new-line split, trim, dedupe; strict caps", async () => {
  const { splitSearchWords, normalizeSearchWords } = await import("../../src/lib/catalog/search-words.ts");
  assert.deepEqual(splitSearchWords("fenix, Fenix\n феникс ,, \n  fēnix  9 "), ["fenix", "феникс", "fēnix 9"]);
  assert.deepEqual(normalizeSearchWords({ en: ["a"], ru: [], kk: [" "] }, "strict"), { ok: true, words: { en: ["a"] } });
  assert.equal(normalizeSearchWords({ en: Array.from({ length: 31 }, (_, i) => `w${i}`) }, "strict").ok, false);
  assert.equal(normalizeSearchWords([], "strict").ok, false);
});

test("openRouterChat keeps the request shape and the error mapping, never leaking the key", async () => {
  const { openRouterChat } = await import("../../src/server/i18n/machine-translate.ts");
  const requests = [];
  const ok = async (url, init) => { requests.push({ url, body: JSON.parse(init.body), auth: init.headers.authorization }); return new Response(JSON.stringify({ choices: [{ message: { content: "{\"a\":1}" } }] }), { status: 200 }); };
  assert.equal(await openRouterChat({ apiKey: "sk-secret", model: "m/x", fetch: ok }, [{ role: "system", content: "s" }, { role: "user", content: "u" }]), "{\"a\":1}");
  assert.equal(requests[0].url, "https://openrouter.ai/api/v1/chat/completions"); assert.equal(requests[0].auth, "Bearer sk-secret");
  assert.equal(requests[0].body.model, "m/x"); assert.deepEqual(requests[0].body.messages, [{ role: "system", content: "s" }, { role: "user", content: "u" }]);
  const daily = async () => new Response(JSON.stringify({ error: { message: "Rate limit exceeded: free-models-per-day", metadata: { limit_source: "daily", headers: { "X-RateLimit-Reset": "1796000000000" } } } }), { status: 429 });
  await assert.rejects(openRouterChat({ apiKey: "sk-secret", model: "m", fetch: daily }, []), e => /^Translation service daily limit reached \(resets/.test(e.message) && !e.message.includes("sk-secret"));
  const status = async () => new Response("{}", { status: 500 });
  await assert.rejects(openRouterChat({ apiKey: "sk-secret", model: "m", fetch: status }, []), e => e.message === "Translation service answered 500");
  const { isDailyLimitError } = await import("../../src/server/i18n/machine-translate.ts");
  assert.equal(isDailyLimitError(new Error("Translation service daily limit reached: x")), true);
  assert.equal(isDailyLimitError(new Error("Translation service answered 500")), false);
  assert.equal(isDailyLimitError(new Error("AI service daily limit reached: x")), true);
  // A service label names the caller in its errors (search words say "AI service"); translate keeps its wording.
  await assert.rejects(openRouterChat({ apiKey: "sk-secret", model: "m", fetch: daily, service: "AI service" }, []), e => /^AI service daily limit reached \(resets/.test(e.message));
  await assert.rejects(openRouterChat({ apiKey: "sk-secret", model: "m", fetch: status, service: "AI service" }, []), e => e.message === "AI service answered 500");
});

test("I1: a model answer with commas or NUL inside a word comes back cleaned", async () => {
  const { generateSearchWords } = await load();
  const chat = fakeChat(JSON.stringify({ en: ["a, b", "x\u0000y"], ru: ["феникс;8"], kk: [] }));
  assert.deepEqual(await generateSearchWords(chat, input), { en: ["a b", "x y"], ru: ["феникс 8"], kk: [] });
});

test("I1: commas, semicolons, line breaks and control characters inside a word become spaces (strict and lenient)", async () => {
  const { cleanWordList, normalizeSearchWords, splitSearchWords, joinSearchWords } = await import("../../src/lib/catalog/search-words.ts");
  assert.deepEqual(cleanWordList(["fenix, 9", "a;b", "line\nbreak", "cr\rlf", "nul\u0000x", "zw​j", "tab\tx"]), ["fenix 9", "a b", "line break", "cr lf", "nul x", "zw j", "tab x"]);
  assert.deepEqual(normalizeSearchWords({ en: ["\u0000"] }, "lenient"), { ok: true, words: {} });
  assert.deepEqual(normalizeSearchWords({ en: ["x,y"] }, "strict"), { ok: true, words: { en: ["x y"] } });
  // 30 AI words, some with commas: the editor's join → split round trip keeps 30, and the strict save accepts them.
  const ai = normalizeSearchWords({ en: Array.from({ length: 30 }, (_, i) => (i % 3 ? `w${i}` : `w${i}, extra`)) }, "lenient");
  assert.equal(ai.words.en.length, 30);
  const back = splitSearchWords(joinSearchWords(ai.words.en));
  assert.equal(back.length, 30);
  assert.equal(normalizeSearchWords({ en: back }, "strict").ok, true);
});

test("staging S1b: the prompt keeps accessory terms (strap, charger…) for accessories only", async () => {
  const { SEARCH_WORDS_PROMPT } = await load();
  const lines = SEARCH_WORDS_PROMPT.split("\n");
  const accessoryLines = lines.filter((line) => /ремешок|зарядка|сағат бауы|зарядтағыш|\bstrap\b|\bcharger\b|watch band/i.test(line));
  assert.ok(accessoryLines.length > 0, "accessory terms are still offered for accessories");
  // The device-type lists no longer offer them.
  for (const line of lines.filter((l) => /as they fit/.test(l))) assert.doesNotMatch(line, /ремешок|зарядка|сағат бауы|зарядтағыш|\bstrap\b|\bcharger\b|watch band/i, line);
  assert.match(SEARCH_WORDS_PROMPT, /watch, fitness tracker|device/i);
  assert.match(SEARCH_WORDS_PROMPT, /never add accessory terms[^\n]*(band|strap)/i);
  assert.match(SEARCH_WORDS_PROMPT, /ремешок[^\n]*браслет[^\n]*зарядка/);
  assert.match(SEARCH_WORDS_PROMPT, /бау[^\n]*білезік[^\n]*зарядтағыш/);
  assert.match(SEARCH_WORDS_PROMPT, /option/i);
});

test("staging: one automatic retry when the answer cannot be read; chat errors are not retried", async () => {
  const { generateSearchWords } = await load();
  let n = 0;
  const flaky = async () => (++n === 1 ? "sorry, cannot" : JSON.stringify({ en: ["venu"], ru: [], kk: [] }));
  assert.deepEqual(await generateSearchWords(flaky, input), { en: ["venu"], ru: [], kk: [] });
  assert.equal(n, 2);
  let m = 0;
  const twice = async () => { m++; return "garbage"; };
  await assert.rejects(generateSearchWords(twice, input), (e) => e.message === "SEARCH_WORDS_UNPARSABLE");
  assert.equal(m, 2, "one retry only");
  let k = 0;
  const limit = async () => { k++; throw new Error("AI service daily limit reached: add credits"); };
  await assert.rejects(generateSearchWords(limit, input), /daily limit/);
  assert.equal(k, 1, "a chat error is not retried");
});
