import "server-only";
import en from "../../../messages/en.json" with { type: "json" };
import ru from "../../../messages/ru.json" with { type: "json" };
import kk from "../../../messages/kk.json" with { type: "json" };
import { footerColumns } from "../../lib/content.ts";
import type { FooterColumn } from "../../lib/footer/schema.ts";

// The footer the storefront shows when nothing is configured (src/lib/content.ts footerColumns + the Footer.* messages),
// in the editor's own shape, so Admin ▸ Footer starts from what is live instead of an empty page. An entry without an
// address (Support Center, Order Support, …) is plain text there, so it becomes a "text" item; the rest are links.
type Messages = { Footer: { columns: Record<string, string>; links: Record<string, string> } };
const catalogs = { en: en as Messages, ru: ru as Messages, kk: kk as Messages };
const last = (key: string) => key.slice(key.lastIndexOf(".") + 1);
const text = (kind: "columns" | "links", key: string) => ({
  en: catalogs.en.Footer[kind][last(key)] ?? last(key),
  ru: catalogs.ru.Footer[kind][last(key)] || undefined,
  kk: catalogs.kk.Footer[kind][last(key)] || undefined,
});

export function builtinFooterColumns(): FooterColumn[] {
  return footerColumns.map(column => ({
    id: column.id,
    title: text("columns", column.headingKey),
    items: column.links.map(link => {
      const id = last(link.labelKey), label = text("links", link.labelKey);
      return link.href ? { id, type: "link" as const, label, href: link.href } : { id, type: "text" as const, label };
    }),
  }));
}
