import { sanitizeArticleHtml } from "@/server/content/sanitize";
import { plainTextToHtml } from "@/lib/rich-text/html";
import styles from "./InfoArticle.module.css";

/** Body of an info page (plan M2): shared by /[lang]/info/[slug] and the private-link preview so both look identical. */
export function InfoArticle({ title, body }: { title: string; body: string }) {
  // Sanitized on save and again here (defense in depth); plain text becomes paragraphs.
  const html = sanitizeArticleHtml(plainTextToHtml(body));
  return (
    <article className={styles.article}>
      <h1 className={`g-heading ${styles.title}`}>{title}</h1>
      <div className={styles.body} dangerouslySetInnerHTML={{ __html: html }} />
    </article>
  );
}
