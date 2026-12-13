import "server-only";
import { createHash } from "node:crypto";
import type { Pool } from "pg";
import { getDatabase } from "../db/client.ts";
import { aiModelName, withTranslationMemory, type MachineLocale, type TranslationModel } from "./machine-translate.ts";

/** The OpenRouter model behind the database translation memory (migration 0020). */
export function memoryModel(model: TranslationModel, pool: Pool = getDatabase().pool): TranslationModel {
  const name = aiModelName();
  return withTranslationMemory(model, {
    hash: text => createHash("sha256").update(text, "utf8").digest("hex"),
    async read(locale: MachineLocale, hashes: string[]) {
      const rows = (await pool.query<{ source_sha256: string; translated: string }>("SELECT source_sha256,translated FROM translation_memory WHERE locale=$1 AND source_sha256=ANY($2::text[])", [locale, hashes])).rows;
      return new Map(rows.map(r => [r.source_sha256, r.translated]));
    },
    async write(locale: MachineLocale, rows: { hash: string; text: string }[]) {
      for (const row of rows) await pool.query("INSERT INTO translation_memory(source_sha256,locale,translated,model) VALUES($1,$2,$3,$4) ON CONFLICT (source_sha256,locale) DO NOTHING", [row.hash, locale, row.text, name]);
    },
  });
}
