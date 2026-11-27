# Legal pages for Freedom Pay approval — XL Plan

> Managed by `/vibe`. This file is the single spec and progress tracker. Execute with `superpowers:executing-plans`. Update the markers and Progress block on every state change.

## Progress
| Status | Wave | Done | Last updated | Next action |
|---|---|---|---|---|
| Done | – | 4/4 | 2026-11-27 | DEPLOYED live grmn:feff097 (owner "deploy"); rollback switch-version.sh 36da486 |

Status values: `Draft – requirement` → `Draft – plan` → `Executing` → `Done` | `Done – partial` | `Blocked`
Markers: `[ ]` pending · `[~]` in progress · `[x]` done (+evidence) · `[!]` blocked (+reason) · `[-]` dropped

## 1. Requirement
- **Goal:** Freedom Pay can approve online card payments for garmin.2well.cloud. Their checklist: prices in tenge, public offer + company requisites, privacy policy, payment procedure, contact details, VISA and Mastercard logos.
- **Why:** Freedom Pay asked for these before connecting payments ("для оперативного согласования сайта").
- **Deliverables (phase A of approach C):**
  1. Seven storefront pages, each in RU / KK / EN, under the normal locale prefixes:
     - `/about`: About Us with the Bassar Electronics requisites block
     - `/contact`: Contact Us with Garmin KZ contacts
     - `/shipping-returns`: Delivery, Returns & Refunds
     - `/payment`: payment procedure (card payment via Freedom Pay, VISA/Mastercard, 3-D Secure, refunds to card)
     - `/offer`: Public Offer (публичная оферта)
     - `/privacy`: Privacy Policy
     - `/terms`: Terms of Use
  2. Footer: "Contact Us", "Shipping, Returns & Refunds" and "About Us" become links. A garmin.com-style legal row adds Terms of Use, Privacy Policy, Public Offer and Payment. VISA and Mastercard logos go at the bottom. The copyright line becomes "© 2026 Bassar Electronics. All rights reserved." in each language.
  3. Standard (placeholder-quality but legally sensible, Kazakhstan law) texts. The owner will replace them with their own policies later.
- **Facts to use (owner-confirmed 2026-11-27):**
  - Seller: ТОО «Bassar Electronics», БИН 980440003090, legal address г. Алматы, ул. Розыбакиева, 310А
  - Bank: Филиал АО «ForteBank» в г. Алматы, IBAN KZ4996502F0012656010 (KZT), BIK/SWIFT IRTYKZKA
  - Office / pickup address: г. Алматы, ул. Панфилова, 154, open daily 10:00–19:00 (same as the current store pickup setting, which stays unchanged)
  - Phones: +7 (727) 317-20-72, +7 700 603-00-00. Email: info@bassar.kz (from garmin.kz)
  - Returns: 14 days for unused goods in original packaging (from the garmin.kz offer, Kazakhstan consumer law). Defective goods follow the warranty. Delivery: free from 30 000 ₸, otherwise 1 500 ₸ (current settings); pickup is free.
- **Constraints:**
  - Customers never see "$", only ₸/KZT. Customer text never says "test" or "demo".
  - Build on the live code: branch `legal-pages` off `roles-delivery` 36da486 (worktree /home/nick/worktrees/grmn-discounts-photos). No migration.
  - Card logos are drawn locally (inline SVG / files in `public/`), with no hot-linking.
  - Prod compose always runs from /home/nick/GRMN.
- **Non-goals:**
  - Admin ▸ Pages editor (phase B of approach C, only if the owner later wants to edit policies often)
  - Actual Freedom Pay integration
  - Changing the pickup address or store settings
  - The Astana store
- **Assumptions:**
  - Static pages with texts in the code are acceptable until the owner sends their own policies.
  - The footer keeps the other plain-text entries (Support Center, Order Support…) as they are.
- **Open questions:** Deploy to live once verified? (asked at delivery; the default is no deploy without the owner's "deploy")

## 2. Acceptance
| ID | Criterion (verifiable) | Mode | Check |
|---|---|---|---|
| A1 | All 7 pages return 200 in /, /ru, /kk (21 URLs) on a local build; unknown sibling still 404 | auto | curl loop against local server |
| A2 | /about shows ТОО «Bassar Electronics», БИН 980440003090, IBAN, bank, BIK, legal address; /contact shows Панфилова 154, both phones, info@bassar.kz | auto | grep rendered HTML |
| A3 | Footer on homepage and a product page has links to all 7 pages, VISA + Mastercard logos, "© 2026 … All rights reserved" | auto + screenshot | grep + review.mjs screenshot |
| A4 | No "$", "test", "demo" in the new customer texts (all 3 locales) | auto | existing customer-wording tests + grep |
| A5 | tsc, lint, unit tests pass; webpack build succeeds | auto | `npx tsc --noEmit`, `npm run lint`, `npm test`, `next build --webpack` |
| A6 | Pages readable on mobile (375px) and desktop | manual | screenshots |

Manual spot checks: read the RU offer and payment pages as Freedom Pay would; footer looks right in EN/RU/KZ.

## 3. Anti-drift
- **Primary objective:** a reviewer from Freedom Pay opens the site and finds every item on their list within one click from the footer.
- **Proxy signals (not success by themselves):** build passes; pages exist but are empty or English-only; logos present but not visible on mobile.
- **Intended scope:** 7 static pages + footer changes + translations. Nothing in checkout or admin.
- **Completion target:** full delivery on branch `legal-pages`, verified locally; deploy only on the owner's word.

## 4. Modules and skill map
| Module | Outcome | Skill / agent (role) | Write scope | Depends on |
|---|---|---|---|---|
| M1 | Legal texts for 7 pages in en/ru/kk as typed data + seller facts in one place | `agent_direct` (owner); `technical-writer` style | `src/lib/legal/` | – |
| M2 | 7 routes rendering M1 through one shared `LegalPage` layout, SEO + sitemap | `frontend-developer` (owner) | `src/app/[lang]/{about,contact,shipping-returns,payment,offer,privacy,terms}/`, `src/components/legal/`, `src/i18n/seo-core.js`, `src/app/sitemap.ts` | M1 |
| M3 | Footer links, legal row, VISA/Mastercard logos, 2026 copyright (3 locales) | `frontend-developer` (owner) | `src/lib/content.ts`, `src/components/home/HomeFooter.*`, `public/images/payments/`, `messages/*.json` | – |
| M4 | Evidence: tests, build, 21-URL curl, screenshots | `superpowers:verification-before-completion` + `evidence-collector` approach (verifier, done by lead with /home/nick/tools/browser) | `tests/unit/legal-pages.test.mjs`, scratchpad | M1–M3 |

Gaps: none. Executed serially by the lead (small, tightly linked; parallel agents would not save time).
Waves: W1 M1 → W2 M2 → W3 M3 → W4 M4.

## 5. Tasks

Global constraints: no "$" and no "test"/"demo" in customer text; all text in en/ru/kk; facts exactly as in §1; no migration; Next 16 conventions (`PageProps<"/[lang]/x">`, `initPageLocale`, `localizedSeo`) like `src/app/[lang]/select-a-location/page.tsx`.

Review focus (failure modes no task naturally hits):
1. Unprefixed `/about` (no locale) must serve the visitor's cookie language like other pages — curl `/about`, `/ru/about`, `/kk/about`.
2. KK/RU long words overflowing on 375px — screenshot mobile RU.
3. Footer logos invisible on black — logos sit on white rounded tiles.
4. Requisites copy-paste friendly (IBAN not broken by hyphenation) — `break-all` only on IBAN cell, check screenshot.
5. Old footer test/inventory still expects `legalLinks` — keep the export (legacy migration inventory test).

### M1 — Legal content (wave 1)
**Files:** create `src/lib/legal/seller.ts`, `src/lib/legal/types.ts`, `src/lib/legal/pages.en.ts`, `pages.ru.ts`, `pages.kk.ts`, `src/lib/legal/index.ts`.
**Produces:**
- `SELLER` const: `{ legalName: {en,ru,kk}, bin: "980440003090", legalAddress: {en,ru,kk}, office: {address:{en,ru,kk}, hours:{en,ru,kk}}, bank: {name:{en,ru,kk}, iban:"KZ4996502F0012656010", bik:"IRTYKZKA", currency:"KZT"}, phones: ["+7 (727) 317-20-72","+7 700 603-00-00"], email: "info@bassar.kz" }`
- `type LegalSlug = "about"|"contact"|"shipping-returns"|"payment"|"offer"|"privacy"|"terms"`; `LEGAL_SLUGS: readonly LegalSlug[]`
- `type LegalBlock = {kind:"p",text:string}|{kind:"list",items:string[]}|{kind:"requisites"}|{kind:"contacts"}|{kind:"cards"}`; `type LegalPageContent = {title:string; description:string; updated:string; sections:{heading?:string; blocks:LegalBlock[]}[]}`
- `getLegalPage(slug: LegalSlug, locale: "en"|"ru"|"kk"): LegalPageContent`
- [x] Write `tests/unit/legal-pages.test.mjs` (failed first: module missing): for every slug × locale, page has title, ≥1 section; no text matches `/\$|\btest\b|\bdemo\b|тест|демо/i`; about has a `requisites` block, contact a `contacts` block, payment a `cards` block; offer/payment/shipping-returns texts mention "14" (returns) where relevant; `SELLER.bin === "980440003090"`. Run → FAIL (module missing).
- [x] Write the texts. Content outline (same in all locales; RU written first, KK and EN faithful translations):
  - about: who we are (official Garmin distributor in Kazakhstan, Bassar Electronics), what the store sells, requisites block.
  - contact: office Панфилова 154, hours, phones, email, contacts block; "for order questions include your order number".
  - shipping-returns: delivery across Kazakhstan, cost (free from 30 000 ₸, otherwise 1 500 ₸; pickup free), timing, inspection on receipt; returns of good-quality goods 14 days (unused, packaging, receipt), defective goods per warranty + consumer protection law RK; refunds to the same card within up to 10 working days after the return is accepted (bank timing may vary).
  - payment: prices in tenge incl. VAT where applicable; pay online by VISA/Mastercard bank card via secure Freedom Pay page with 3-D Secure; card data never reaches the store; steps (cart → checkout → pay → confirmation SMS/e-mail); refunds to the card; cards block.
  - offer: public offer contract per Civil Code RK art. 395/447: terms, subject, ordering, price & payment, delivery, transfer of ownership, returns, liability, personal data, disputes, seller requisites block.
  - privacy: per Law RK "On personal data and its protection": what data, purposes, legal basis/consent, storage (in RK), sharing (couriers, payment provider), retention, cookies/analytics, rights, contact.
  - terms: site use, accounts, IP (Garmin trademarks belong to Garmin Ltd.), prices/availability, limitation of liability, changes, governing law RK.
- [x] Run `node --conditions=react-server --test tests/unit/legal-pages.test.mjs` → PASS. Evidence: 25/25 pass; commit 1f4e797. Commit `feat(legal): seller details and standard legal texts (en/ru/kk)`.

### M2 — Pages (wave 2)
**Files:** create `src/components/legal/LegalPage.tsx` (server component: header, footer, h1, updated date, sections, renders blocks; requisites as a `<dl>` table, contacts with `tel:`/`mailto:` links, cards = logo row), seven `src/app/[lang]/<slug>/page.tsx` (each ~15 lines: `generateMetadata` + default export calling `LegalPage`), modify `src/i18n/seo-core.js` (`legal: ALL` in ROUTE_LOCALES), `src/app/sitemap.ts` (7 entries, monthly, 0.3).
**Consumes:** M1 `getLegalPage`, `SELLER`, `LEGAL_SLUGS`; M3's `PaymentLogos` component (create it here in `src/components/legal/PaymentLogos.tsx` if M3 not yet done — M3 then reuses it).
- [x] Implement; Tailwind utilities, max-w-[860px], `g-heading` h1 like select-a-location.
- [x] Verify: `npx tsc --noEmit` 0 errors (after `next typegen`); eslint clean. Commit 08c25f9 (+ 24a6bca numbered payment steps). Commit `feat(legal): about, contact, delivery, payment, offer, privacy and terms pages`.

### M3 — Footer (wave 3)
**Files:** `src/lib/content.ts` (hrefs: contactUs→/contact, shippingReturnsRefunds→/shipping-returns, aboutUs→/about; new export `footerLegalLinks` = terms, privacy, offer, payment), `src/components/home/HomeFooter.tsx` (legal row `<ul>` of `footerLegalLinks` + `<PaymentLogos/>` + copyright), `HomeFooter.module.css` (`.payments` row, white tiles 48×30), `public/images/payments/visa.svg`, `mastercard.svg` (official marks, Wikimedia Commons files saved locally), `messages/{en,ru,kk}.json` (`Footer.copyright` = "© 2026 Bassar Electronics. All rights reserved." / "© 2026 Bassar Electronics. Все права защищены." / "© 2026 Bassar Electronics. Барлық құқықтар қорғалған."; `Footer.legal.publicOffer`, `Footer.legal.payment`, reuse `termsOfUse`, `privacy`).
- [x] Implement; keep `legalLinks` export untouched. Footer privacy label now "Privacy Policy"/"Политика конфиденциальности"/"Құпиялылық саясаты".
- [x] Verify: `npm run test:legacy` 351/0 fail and `npm run test:unit` 778/0 fail pass; commit d8af0de (incl. i18n catalog parity, customer-demo-wording). Commit `feat(footer): legal links, VISA/Mastercard logos, 2026 copyright`.

### M4 — Verification (wave 4)
- [x] `npm run lint`, `npx tsc --noEmit`, `npm run test:legacy`, `npm run test:unit`, `npx next build --webpack` — all pass (build lists the 7 /[lang]/* routes).
- [x] Start the built app locally (`next start -p 3311` with the dev env used by smoke), curl 21 URLs (7 slugs × `/`, `/ru`, `/kk`) → 200; `/ru/aboutx` → 404; grep `/ru/about` for `980440003090`, `KZ4996502F0012656010`; `/ru/contact` for `Панфилова`, `info@bassar.kz`; homepage footer for `/offer`, `visa.svg`, `© 2026`.
- [x] Screenshots with /home/nick/tools/browser/review.mjs: `/ru/about`, `/ru/payment`, homepage footer at 1440 and 375; look at them. Evidence: /home/nick/tools/browser/shots/legal-ru-about.png, legal-ru-payment-m-mobile.png (only /api/cart 503 locally: no DB).
- [x] Fill Result + Handoff; ask owner about deploy.

## 6. Verification
`npm run lint` · `npx tsc --noEmit` · `npm run test:legacy` · `npm run test:unit` · `npx next build --webpack` · local curl of 21 URLs · screenshots.

## 7. Rollback
No migration, additive only. Before deploy: revert branch commits. After deploy: `/home/nick/grmn-production/switch-version.sh 36da486`.

Local evidence (standalone server, no DB): /en and /ru × 7 slugs = 14×200; /ru/about has ТОО «Bassar Electronics», 980440003090, KZ4996502F0012656010, IRTYKZKA, Розыбакиева 310А; /ru/contact Панфилова 154, tel: links, info@bassar.kz; homepage footer links all 7 pages, VISA/Mastercard, "© 2026 Bassar Electronics…"; sitemap lists /ru|/kz/offer. /kz/* (incl. untouched /kz/compare) 301-loops only in the local standalone run (live /kz/compare = 200) → verify KZ in the docker image.

## Blockers
| Task | Reason | Question / needed | Since |
|---|---|---|---|

## Revisions
- 2026-11-27: approach C chosen (fixed pages now, admin editor later if needed).
- 2026-11-27: requirement approved by owner.
- 2026-11-27: plan approved ("go ahead").

## Result
Delivered (branch legal-pages, commits 1f4e797 08c25f9 d8af0de 24a6bca feff097; images grmn:feff097 / grmn-ops:feff097 built with the 2well origin; NOT deployed, NOT pushed):
- 7 pages /about /contact /shipping-returns /payment /offer /privacy /terms in en/ru/kz (texts src/lib/legal/pages.{ru,en,kk}.ts, facts src/lib/legal/seller.ts, layout src/components/legal/LegalPage.tsx), in the sitemap.
- Footer: Contact Us / Shipping, Returns & Refunds / About Us linked; legal row Terms · Privacy Policy · Public Offer · Payment; VISA + Mastercard (public/images/payments, official marks from Wikimedia Commons); "© 2026 Bassar Electronics. All rights reserved." per language.

Checks run: legal-pages unit 25/25; test:legacy 351/0; test:unit 778/0; tsc 0; eslint clean; next build --webpack ok. Staging (prod data copy, grmn:feff097): 21/21 URLs 200 (en/ru/kz × 7), /kz/about Kazakh text + БСН + Панфилов 154, /kz/offer canonical https://garmin.2well.cloud/kz/offer, product page /ru/p/1228171 footer has all 7 links, both logos, 2026 copyright, prices in ₸, no "$". Live settings read: pickup Панфилова 154 daily 10:00–19:00, free delivery from 30 000 ₸, rate 1 500 ₸ = texts. Screenshots: /home/nick/tools/browser/shots/legal-ru-about.png, legal-ru-payment-m-mobile.png, legal-kz-about-m.png, legal-kz-shipping-returns-m.png (no horizontal overflow at 375px).

Gaps / assumed wording (standard text, not confirmed by owner): delivery 1–2 days Almaty / 2–7 days other cities; refund issued within 10 days, 3–30 working days to reach the card; claims reviewed in 10 days; "more than 20 years". Privacy text does not name a server location.

Follow-ups: owner sends own policies → replace texts in src/lib/legal; Admin ▸ Pages editor (phase B) only if wanted; live checkout still says no payment is taken until Freedom Pay is integrated; header "Help" still links support.garmin.com (could point to /contact).

## Handoff
Done on branch legal-pages (worktree /home/nick/worktrees/grmn-discounts-photos, off live 36da486). Not deployed. To deploy: backup production.env, set APP_IMAGE=grmn:feff097 OPS_IMAGE=grmn-ops:feff097, run compose from /home/nick/GRMN `up -d app worker proxy` + `restart proxy` (no migration). Rollback: switch-version.sh 36da486. Staging env now points at feff097 (backup env.bak-4e2bbdc-pre-legal), stopped. Local `/kz` 301-loops only under a DB-less standalone run; it works in docker/staging.
