// Freedom Pay approval (2026-11-27): seven legal pages in en/ru/kk with the Bassar Electronics requisites,
// contacts, payment procedure and card logos. Customer text never shows "$", "test" or "demo".
import assert from "node:assert/strict";
import test from "node:test";
import { LEGAL_SLUGS, SELLER, getLegalPage } from "../../src/lib/legal/index.ts";

const LOCALES = ["en", "ru", "kk"];
const FORBIDDEN = /\$|\btest\b|\bdemo\b|тест|демо/i;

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

test("seller facts confirmed by the owner", () => {
  assert.equal(SELLER.bin, "980440003090");
  assert.equal(SELLER.bank.iban, "KZ4996502F0012656010");
  assert.equal(SELLER.bank.bik, "IRTYKZKA");
  assert.equal(SELLER.email, "info@bassar.kz");
  assert.deepEqual(SELLER.phones, ["+7 (727) 317-20-72", "+7 700 603-00-00"]);
  assert.match(SELLER.legalName.ru, /ТОО «Bassar Electronics»/);
  assert.match(SELLER.legalAddress.ru, /Розыбакиева, 310А/);
  assert.match(SELLER.office.address.ru, /Панфилова, 154/);
  for (const locale of LOCALES) {
    for (const value of [SELLER.legalName, SELLER.legalAddress, SELLER.office.address, SELLER.office.hours, SELLER.bank.name]) {
      assert.ok(value[locale]?.trim(), `seller field missing for ${locale}`);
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
    assert.ok(kinds(getLegalPage("about", locale)).includes("requisites"), `about requisites ${locale}`);
    assert.ok(kinds(getLegalPage("offer", locale)).includes("requisites"), `offer requisites ${locale}`);
    assert.ok(kinds(getLegalPage("contact", locale)).includes("contacts"), `contact block ${locale}`);
    assert.ok(kinds(getLegalPage("payment", locale)).includes("cards"), `payment cards ${locale}`);
    for (const slug of ["shipping-returns", "offer"]) assert.match(allText(getLegalPage(slug, locale)), /14/, `${slug} 14 days ${locale}`);
    assert.match(allText(getLegalPage("shipping-returns", locale)), /30[\s ]000/, `free delivery threshold ${locale}`);
  }
});

test("translations keep the same section count as Russian", () => {
  for (const slug of LEGAL_SLUGS) {
    const ru = getLegalPage(slug, "ru").sections.length;
    for (const locale of ["en", "kk"]) assert.equal(getLegalPage(slug, locale).sections.length, ru, `${slug} ${locale}`);
  }
});
