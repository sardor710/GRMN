import "server-only";
import { sql } from "drizzle-orm";
import { check, date, index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "./identity.ts";
import { products, productVariants } from "./catalog.ts";

// 0040 (owner 2026-12-06): devices a customer added to My devices by hand ("Added by you"; no warranty claim).
export const customerDevices = pgTable("customer_devices", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: uuid("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
  variantId: uuid("variant_id").references(() => productVariants.id, { onDelete: "set null" }),
  name: text("name").notNull(), serial: text("serial").notNull(), purchasedOn: date("purchased_on"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`clock_timestamp()`),
}, t => [
  index("customer_devices_user_idx").on(t.userId, t.createdAt.desc()),
  check("customer_devices_fields_valid", sql`${t.name}=btrim(${t.name}) AND char_length(${t.name}) BETWEEN 1 AND 200 AND ${t.serial}=btrim(${t.serial}) AND char_length(${t.serial}) BETWEEN 1 AND 64`),
]);
