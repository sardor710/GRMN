// Owner 2026-11-27 (plan docs/plans/2026-11-27-variant-photos-discounts-groups-xl.md, T2.1): migration 0034 adds campaign
// codes, product links for campaigns and promo codes, promo-code customer/group restriction and customer groups. It is
// additive and idempotent, so a re-run changes nothing and the previous image keeps running on the migrated database.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { startCatalogFixture } from "./catalog-helpers.mjs";

let f;
const q = (sql, args = []) => f.q(sql, args);
const SQL_FILE = new URL("../../drizzle/0034_discounts-groups.sql", import.meta.url);
const runMigrationFile = async () => {
  const text = await readFile(SQL_FILE, "utf8");
  for (const statement of text.split("--> statement-breakpoint")) if (statement.trim()) await q(statement);
};

before(async () => { f = await startCatalogFixture({ taxonomy: false }); }, { timeout: 120000 });
after(async () => { await f?.stop(); }, { timeout: 45000 });

test("0034 tables and columns exist and a re-run is a no-op", async () => {
  await runMigrationFile();
  await runMigrationFile();
  const tables = (await q(`SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name IN
    ('price_adjustment_products','promotion_products','promotion_customers','promotion_customer_groups','customer_groups','customer_group_members') ORDER BY 1`)).rows.map(r => r.table_name);
  assert.deepEqual(tables, ["customer_group_members", "customer_groups", "price_adjustment_products", "promotion_customer_groups", "promotion_customers", "promotion_products"]);
  const columns = (await q(`SELECT table_name||'.'||column_name AS c FROM information_schema.columns
    WHERE (table_name,column_name) IN (('price_adjustment_rules','code'),('promotions','customer_restricted')) ORDER BY 1`)).rows.map(r => r.c);
  assert.deepEqual(columns, ["price_adjustment_rules.code", "promotions.customer_restricted"]);
});

test("campaign codes are lowercase and unique", async () => {
  const add = code => q("INSERT INTO price_adjustment_rules(id,name,kind,percentage_bps,code) VALUES($1,'Spring','percentage',500,$2)", [randomUUID(), code]);
  await add("spring5");
  await assert.rejects(add("spring5"), /unique|duplicate/i);
  await assert.rejects(add("Spring6"), /check|violates/i);
  await add(null); await add(null); // campaigns made before 0034 have no code
});

test("customer groups accept only manual or auto kinds and members link to users", async () => {
  const group = randomUUID();
  await q("INSERT INTO customer_groups(id,name,kind) VALUES($1,'VIP','manual')", [group]);
  await assert.rejects(q("INSERT INTO customer_groups(id,name,kind) VALUES($1,'Bad','smart')", [randomUUID()]), /check|violates/i);
  await assert.rejects(q("INSERT INTO customer_group_members(group_id,user_id) VALUES($1,$2)", [group, randomUUID()]), /foreign key/i);
  const promotion = randomUUID();
  await q("INSERT INTO promotions(id,code,name,kind,percentage_bps) VALUES($1,'vip10','VIP','percentage',1000)", [promotion]);
  const restricted = (await q("SELECT customer_restricted FROM promotions WHERE id=$1", [promotion])).rows[0].customer_restricted;
  assert.equal(restricted, false);
  await q("INSERT INTO promotion_customer_groups(promotion_id,group_id) VALUES($1,$2)", [promotion, group]);
  await assert.rejects(q("DELETE FROM customer_groups WHERE id=$1", [group]), /foreign key/i);
});
