// Freedom Pay approval (2026-11-27), owner's own offer + privacy policy (2026-12-10): seven legal pages in en/ru/kk,
// contacts, payment procedure and card logos. Customer text never shows "$", "test" or "demo".
import assert from "node:assert/strict";
import test from "node:test";
import { LEGAL_SLUGS, SELLER, getLegalPage } from "../../src/lib/legal/index.ts";

const LOCALES = ["en", "ru", "kk"];
// Whole words only: the Kazakh «серіктестігі» (partnership) contains "тест".
const FORBIDDEN = /\$|\btest\b|\bdemo\b|(?<!\p{L})(тест|демо)/iu;

function allText(page) {
  const parts = [page.title, page.description, page.updated];
  for (const section of page.sections) {
    if (section.heading) parts.push(section.heading);
    for (const block of section.blocks) {
      if (block.kind === "p") parts.push(block.text);
      if (block.kind === "list") parts.push(...block.items);
    }
  }
  return parts.join("\n");
}
const kinds = page => page.sections.flatMap(section => section.blocks.map(block => block.kind));

test("seven legal slugs", () => {
  assert.deepEqual([...LEGAL_SLUGS].sort(), ["about", "contact", "offer", "payment", "privacy", "shipping-returns", "terms"]);
});

test("seller: name, BIN, store address, hours, phones and e-mail as on garmin.kz (owner 2026-12-10)", () => {
  assert.deepEqual(Object.keys(SELLER).sort(), ["bin", "brand", "email", "legalName", "office", "phones"]);
  assert.equal(SELLER.email, "info@bassar.kz");
  assert.equal(SELLER.bin, "980440003090");
  assert.deepEqual(SELLER.phones, ["+7 (727) 317-20-72", "+7 (727) 321-02-35", "+7 700 603-00-00"]);
  assert.match(SELLER.legalName.ru, /ТОО «Бассар Электроникс»/);
  assert.match(SELLER.office.address.ru, /Розыбакиева, 310А/);
  for (const locale of LOCALES) {
    for (const value of [SELLER.legalName, SELLER.office.address, SELLER.office.hours]) {
      assert.ok(value[locale]?.trim(), `seller field missing for ${locale}`);
    }
  }
});

test("never a bank account, IBAN or SWIFT/BIK; no old store address or e-mail", () => {
  const banned = /KZ4996502F0012656010|IRTYKZKA|ForteBank|IBAN|SWIFT|\bБИК\b|\bBIK\b|Панфилов|Panfilov|info@garmin\.kz/;
  for (const slug of LEGAL_SLUGS) for (const locale of LOCALES) {
    assert.doesNotMatch(allText(getLegalPage(slug, locale)), banned, `${slug} ${locale}`);
  }
  assert.doesNotMatch(JSON.stringify(SELLER), banned);
});

test("owner's offer and privacy policy: same clauses in every language, BIN only where the documents put it", () => {
  const clauses = page => allText(page).match(/^\d+(\.\d+)+\./gm);
  for (const slug of ["offer", "privacy"]) {
    const ru = clauses(getLegalPage(slug, "ru"));
    for (const locale of ["en", "kk"]) assert.deepEqual(clauses(getLegalPage(slug, locale)), ru, `${slug} ${locale}`);
    for (const locale of LOCALES) {
      const bins = getLegalPage(slug, locale).sections.flatMap(section => section.blocks).filter(block => block.kind === "contacts");
      assert.deepEqual(bins.map(block => block.bin), [true], `${slug} ${locale} seller block with BIN`);
    }
  }
  assert.equal(clauses(getLegalPage("offer", "ru")).filter(clause => clause === "4.6.").length, 1);
  for (const locale of LOCALES) {
    assert.match(allText(getLegalPage("privacy", locale)), /980440003090/);
    assert.match(allText(getLegalPage("offer", locale)), /^4\.1\..*100[\s,]?000/m);
    for (const slug of ["about", "contact", "shipping-returns", "payment", "terms"]) {
      assert.doesNotMatch(allText(getLegalPage(slug, locale)), /980440003090/, `${slug} ${locale}`);
      assert.ok(!kinds(getLegalPage(slug, locale)).length || getLegalPage(slug, locale).sections.flatMap(s => s.blocks).every(b => !b.bin), `${slug} ${locale}`);
    }
  }
});

for (const slug of ["about", "contact", "shipping-returns", "payment", "offer", "privacy", "terms"]) {
  for (const locale of LOCALES) {
    test(`${slug} (${locale}) has content and clean customer wording`, () => {
      const page = getLegalPage(slug, locale);
      assert.ok(page.title.trim() && page.description.trim());
      assert.ok(page.sections.length >= 1);
      assert.doesNotMatch(allText(page), FORBIDDEN);
    });
  }
}

test("special blocks sit on the pages Freedom Pay checks", () => {
  for (const locale of LOCALES) {
    assert.ok(kinds(getLegalPage("about", locale)).includes("contacts"), `about contacts ${locale}`);
    assert.ok(kinds(getLegalPage("offer", locale)).includes("contacts"), `offer contacts ${locale}`);
    assert.ok(kinds(getLegalPage("contact", locale)).includes("contacts"), `contact block ${locale}`);
    assert.ok(kinds(getLegalPage("payment", locale)).includes("cards"), `payment cards ${locale}`);
    for (const slug of ["shipping-returns", "offer"]) assert.match(allText(getLegalPage(slug, locale)), /14/, `${slug} 14 days ${locale}`);
    assert.match(allText(getLegalPage("shipping-returns", locale)), /100[\s ]000/, `free delivery threshold ${locale}`);
  }
});

test("translations keep the same section count as Russian", () => {
  for (const slug of LEGAL_SLUGS) {
    const ru = getLegalPage(slug, "ru").sections.length;
    for (const locale of ["en", "kk"]) assert.equal(getLegalPage(slug, locale).sections.length, ru, `${slug} ${locale}`);
  }
});
