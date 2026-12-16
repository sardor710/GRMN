"use client";

// The admin overview editor (plan M5.1/M5.3/M5.4): CKEditor 5 (open-source, licenseKey "GPL", self-hosted from
// npm). Loaded only through next/dynamic({ ssr: false }) from tabs/OverviewTab.tsx, so neither CKEditor nor
// its stylesheet ever reaches a storefront bundle.
//  - General HTML Support keeps exactly the shared overview allowlist (src/lib/overview/allowlist.ts); the
//    server sanitizes again on save, so Source mode cannot smuggle anything through.
//  - The editing surface wears the storefront overview stylesheet (edit-in-preview).
//  - Media Embed is YouTube-only; legacy imported `ov-video` links are converted to media blocks on load.
//  - Blocks move by dragging the block handle (left of each block) or by cut and paste.
//  - Owner 2026-12-10 plugin pack: Find and replace, Show blocks, Full screen, Style, Alignment and Indent (class
//    output), underline/strikethrough/sub/sup/code, code blocks, table/cell properties, column resize, table
//    caption, text-part language, "@" product links (Mention), pasted Markdown becomes formatted text, and a
//    minimap beside the editor on wide screens. Stored data stays HTML (no Markdown data processor).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useAdminFormat } from "@/lib/admin/format";
import { isProductCode, productPath } from "@/lib/catalog/product-url";
import { CKEditor } from "@ckeditor/ckeditor5-react";
import {
  Alignment,
  Autoformat,
  BlockQuote,
  BlockToolbar,
  Bold,
  ClassicEditor,
  Code,
  CodeBlock,
  Essentials,
  FileRepository,
  FindAndReplace,
  Fullscreen,
  GeneralHtmlSupport,
  Heading,
  HtmlEmbed,
  ImageBlock,
  ImageCaption,
  ImageInsert,
  ImageResize,
  ImageStyle,
  ImageTextAlternative,
  ImageToolbar,
  ImageUpload,
  Indent,
  IndentBlock,
  Italic,
  Link,
  LinkImage,
  List,
  MediaEmbed,
  Mention,
  Minimap,
  Paragraph,
  PasteFromMarkdownExperimental,
  PasteFromOffice,
  RemoveFormat,
  ShowBlocks,
  SourceEditing,
  Strikethrough,
  Style,
  Subscript,
  Superscript,
  Table,
  TableCaption,
  TableCellProperties,
  TableColumnResize,
  TableLayout,
  TableProperties,
  TableToolbar,
  TextPartLanguage,
  Underline,
  WordCount,
  type Editor,
  type EditorConfig,
  type FileLoader,
  type UploadAdapter,
  type UploadResponse,
} from "ckeditor5";
import "ckeditor5/ckeditor5.css";
import overviewStyles from "@/components/product/CmsOverview.module.css";
import {
  CODE_BLOCK_LANGUAGES,
  INDENT_CLASSES,
  OVERVIEW_STYLE_DEFINITIONS,
  OVERVIEW_TEXT_LANGUAGES,
  overviewHtmlSupportRules,
} from "@/lib/overview/allowlist";
import { previewSafeHtml } from "@/lib/admin/preview-html";
import { legacyVideoToMedia } from "@/lib/overview/video";
import { embedUrl } from "@/lib/overview/youtube";
import { uploadImageFile } from "./upload";
import { BannerTextDrag } from "./banner-text-drag";
import styles from "./OverviewEditor.module.css";

/** Sends images dropped, pasted or picked in the editor to /api/admin/uploads (same endpoint as Photos). */
class AdminUploadAdapter implements UploadAdapter {
  private readonly loader: FileLoader;
  constructor(loader: FileLoader) {
    this.loader = loader;
  }
  async upload(): Promise<UploadResponse> {
    const file = await this.loader.file;
    if (!file) throw new Error("No file to upload.");
    return { default: await uploadImageFile(file) };
  }
  abort(): void {}
}

function AdminUploads(editor: Editor) {
  editor.plugins.get(FileRepository).createUploadAdapter = (loader) => new AdminUploadAdapter(loader);
}

interface ProductMentionItem {
  id: string;
  text: string;
  link: string;
}

/** Published products for "@" mentions, fetched once per page load (the admin list is small). */
let productListRequest: Promise<{ name: string; code: string }[]> | null = null;
function productList(): Promise<{ name: string; code: string }[]> {
  productListRequest ??= fetch("/api/admin/products", { credentials: "same-origin" })
    .then((res) => (res.ok ? res.json() : { products: [] }))
    .then((body: { products?: { name?: unknown; productCode?: unknown; status?: unknown }[] }) =>
      (body.products ?? [])
        .filter((p) => p.status === "published" && typeof p.productCode === "string" && isProductCode(p.productCode) && typeof p.name === "string")
        .map((p) => ({ name: String(p.name), code: String(p.productCode) })),
    )
    .catch(() => {
      productListRequest = null;
      return [];
    });
  return productListRequest;
}

async function productMentionFeed(query: string): Promise<ProductMentionItem[]> {
  const needle = query.trim().toLowerCase();
  const products = await productList();
  return products
    .filter((p) => !needle || p.name.toLowerCase().includes(needle) || p.code.toLowerCase().includes(needle))
    .slice(0, 10)
    .map((p) => ({ id: `@${p.code}`, text: p.name, link: productPath(p.code) }));
}

/** The "@" list shows the product name with its code (CKEditor's default shows only the id). */
function productMentionItem(item: { id: string; text?: string }): HTMLElement {
  const row = document.createElement("span");
  row.style.display = "flex";
  row.style.gap = "8px";
  row.style.justifyContent = "space-between";
  const name = document.createElement("span");
  name.textContent = item.text ?? item.id;
  const code = document.createElement("span");
  code.style.color = "#888";
  code.textContent = item.id.slice(1);
  row.append(name, code);
  return row;
}

/** A product picked after "@" is written as a plain link to its page (reloads as an ordinary link). */
function ProductMentionLinks(editor: Editor) {
  editor.conversion.for("downcast").attributeToElement({
    model: "mention",
    view: (value: ProductMentionItem | undefined, { writer }) => {
      if (!value?.link) return null;
      return writer.createAttributeElement("a", { href: value.link }, { priority: 20, id: (value as { uid?: string }).uid });
    },
    converterPriority: "high",
  });
}

const YOUTUBE_URLS = [
  /^(?:https?:\/\/)?(?:(?:www|m|music)\.)?youtube\.com\/watch\?(?:.*&)?v=([\w-]{11})/,
  /^(?:https?:\/\/)?(?:www\.)?youtu\.be\/([\w-]{11})/,
  /^(?:https?:\/\/)?(?:(?:www|m)\.)?youtube\.com\/(?:shorts|embed|live|v)\/([\w-]{11})/,
  /^(?:https?:\/\/)?(?:www\.)?youtube-nocookie\.com\/embed\/([\w-]{11})/,
];

/** Distance from the viewport top to the editor's scroll area, so the sticky toolbar stops under the header. */
function stickyOffset(): number {
  if (typeof document === "undefined") return 0;
  const main = document.getElementById("product-editor-main");
  return main ? Math.max(0, Math.round(main.getBoundingClientRect().top)) : 0;
}

export interface OverviewEditorProps {
  /** Stored overview HTML (read once on mount; remount the editor to load different content). */
  value: string;
  /** Called with the editor's HTML after edits (debounced, flushed on blur and when leaving Source mode). */
  onChange: (html: string) => void;
  /** Called if CKEditor fails to start, so the tab can fall back to the HTML textarea. */
  onFailure?: (message: string) => void;
}

export function OverviewEditor({ value, onChange, onFailure }: OverviewEditorProps) {
  const t = useTranslations("products");
  const format = useAdminFormat();
  const [initialData] = useState(() => legacyVideoToMedia(value));
  const [stats, setStats] = useState({ words: 0, characters: 0 });
  const editorRef = useRef<ClassicEditor | null>(null);
  // The minimap needs its container before the editor starts, so the editor mounts once this element exists.
  const [minimapEl, setMinimapEl] = useState<HTMLElement | null>(null);
  const pending = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const editor = editorRef.current;
    if (!editor || editor.state !== "ready") return;
    try {
      const source = editor.plugins.get(SourceEditing);
      if (source.isSourceEditingMode) {
        source.updateEditorData();
        pending.current = true;
      }
      if (!pending.current) return;
      pending.current = false;
      onChangeRef.current(editor.getData());
    } catch {
      // The editor is being torn down; its last change was already flushed on blur.
    }
  }, []);

  const schedule = useCallback(() => {
    pending.current = true;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, 300);
  }, [flush]);

  useEffect(() => () => flush(), [flush]);

  const config = useMemo<EditorConfig>(
    () => ({
      licenseKey: "GPL",
      plugins: [
        Essentials, Autoformat, Paragraph, Heading, Bold, Italic, Link, List, BlockQuote, RemoveFormat,
        ImageBlock, ImageToolbar, ImageCaption, ImageTextAlternative, ImageUpload, ImageInsert, ImageResize, ImageStyle, LinkImage, AdminUploads,
        Table, TableLayout, TableToolbar, MediaEmbed, GeneralHtmlSupport, HtmlEmbed, PasteFromOffice, SourceEditing, BlockToolbar, WordCount,
        // Owner 2026-12-10 plugin pack.
        FindAndReplace, ShowBlocks, Fullscreen, Style, Alignment, Indent, IndentBlock,
        Underline, Strikethrough, Subscript, Superscript, Code, CodeBlock,
        TableProperties, TableCellProperties, TableColumnResize, TableCaption,
        TextPartLanguage, Mention, ProductMentionLinks, PasteFromMarkdownExperimental,
        BannerTextDrag,
        ...(minimapEl ? [Minimap] : []),
      ],
      initialData,
      toolbar: {
        items: [
          "undo", "redo", "findAndReplace", "|", "heading", "style", "|", "bold", "italic", "underline",
          { label: t("blocks.moreText"), icon: "text", items: ["strikethrough", "subscript", "superscript", "code", "textPartLanguage"] },
          "link", "|", "alignment", "bulletedList", "numberedList", "outdent", "indent", "blockQuote", "codeBlock", "|",
          "insertImage", "mediaEmbed", "insertTable", "insertTableLayout", "htmlEmbed", "|", "removeFormat", "showBlocks", "sourceEditing", "fullscreen",
        ],
        shouldNotGroupWhenFull: false,
      },
      // The ⋮⋮ handle left of each block opens block actions and drags the block to a new place.
      blockToolbar: ["heading", "style", "|", "bulletedList", "numberedList", "blockQuote", "codeBlock", "|", "insertImage", "mediaEmbed", "insertTable", "insertTableLayout", "htmlEmbed"],
      // Classes, not inline styles: the sanitizer keeps exactly these (TEXT_ALIGN_CLASSES / INDENT_CLASSES).
      alignment: {
        options: [
          { name: "left", className: "ov-text-left" },
          { name: "center", className: "ov-text-center" },
          { name: "right", className: "ov-text-right" },
          { name: "justify", className: "ov-text-justify" },
        ],
      },
      indentBlock: { classes: [...INDENT_CLASSES] },
      style: { definitions: OVERVIEW_STYLE_DEFINITIONS.map((d) => ({ ...d, classes: [...d.classes] })) },
      codeBlock: { languages: CODE_BLOCK_LANGUAGES.map((l) => ({ ...l })) },
      language: { textPartLanguage: OVERVIEW_TEXT_LANGUAGES.map((l) => ({ ...l })) },
      mention: { feeds: [{ marker: "@", feed: productMentionFeed, itemRenderer: productMentionItem, minimumCharacters: 1 }] },
      ...(minimapEl ? { minimap: { container: minimapEl, extraClasses: `${overviewStyles.overview} ${styles.surface}` } } : {}),
      heading: {
        options: [
          { model: "paragraph", title: t("blocks.headingParagraph"), class: "ck-heading_paragraph" },
          { model: "heading2", view: "h2", title: t("blocks.headingHeading"), class: "ck-heading_heading2" },
          { model: "heading3", view: "h3", title: t("blocks.headingSub"), class: "ck-heading_heading3" },
          { model: "heading4", view: "h4", title: t("blocks.headingSmall"), class: "ck-heading_heading4" },
        ],
      },
      link: { defaultProtocol: "https://", allowedProtocols: ["https"] },
      image: {
        toolbar: [
          "imageTextAlternative", "toggleImageCaption", "|",
          // Owner 2026-12-10: picture left/right with text around it, or on its own line left/centre/right.
          { name: "imageStyle:wrapText", title: t("blocks.wrapText"), items: ["imageStyle:alignLeft", "imageStyle:alignRight"], defaultItem: "imageStyle:alignLeft" },
          { name: "imageStyle:breakText", title: t("blocks.breakText"), items: ["imageStyle:alignBlockLeft", "imageStyle:block", "imageStyle:alignBlockRight"], defaultItem: "imageStyle:block" },
          "|", "resizeImage", "|", "linkImage"],
        styles: { options: ["alignLeft", "alignRight", "alignBlockLeft", "block", "alignBlockRight"] },
        // Owner 2026-12-09: drag a corner handle, or pick a size in the image toolbar. Percent of the text column,
        // so a resized picture scales with the page; the server keeps only that width (resizedImageWidth).
        resizeUnit: "%",
        resizeOptions: [
          { name: "resizeImage:original", value: null },
          { name: "resizeImage:custom", value: "custom" },
          { name: "resizeImage:25", value: "25" },
          { name: "resizeImage:50", value: "50" },
          { name: "resizeImage:75", value: "75" },
        ],
        upload: { types: ["jpeg", "png", "webp", "avif"] },
      },
      // Owner 2026-12-10: "Insert layout" adds a borderless table used as a grid (picture beside text). Tables without
      // the layout-table class (earlier content, imports) stay ordinary tables.
      table: {
        contentToolbar: ["tableColumn", "tableRow", "mergeTableCells", "|", "tableProperties", "tableCellProperties", "toggleTableCaption"],
        tableLayout: { preferredExternalTableType: "content" },
      },
      mediaEmbed: {
        previewsInData: false,
        providers: [
          {
            name: "youtube",
            url: YOUTUBE_URLS,
            html: (match: RegExpMatchArray) =>
              '<div style="position:relative;padding-bottom:56.25%;height:0">' +
              `<iframe src="${embedUrl(match[1])}" style="position:absolute;inset:0;width:100%;height:100%;border:0" ` +
              'allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen title="YouTube video"></iframe></div>',
          },
        ],
      },
      htmlSupport: { allow: overviewHtmlSupportRules() },
      // Owner 2026-12-10: "Insert HTML" block. The preview is cleaned in the browser; on save the server keeps only
      // the overview allowlist (safe inline styles, pictures from /uploads or Garmin, frames from video/map sites).
      htmlEmbed: {
        showPreviews: true,
        sanitizeHtml: (html: string) => {
          const clean = previewSafeHtml(html);
          return { html: clean, hasChanged: clean !== html };
        },
      },
      wordCount: { onUpdate: (next: { words: number; characters: number }) => setStats({ words: next.words, characters: next.characters }) },
      ui: { viewportOffset: { top: stickyOffset() } },
      placeholder: t("blocks.editorPlaceholder"),
    }),
    [initialData, t, minimapEl],
  );

  return (
    <div className={styles.shell}>
      <div className={styles.frame}>
      <div className={styles.main}>
      {minimapEl ? <CKEditor
        editor={ClassicEditor}
        config={config}
        onReady={(editor) => {
          editorRef.current = editor;
          const root = editor.editing.view.document.getRoot();
          // Edit-in-preview: the editable wears the storefront overview stylesheet.
          if (root) editor.editing.view.change((writer) => writer.addClass([overviewStyles.overview, styles.surface], root));
          editor.plugins.get(SourceEditing).on("change:isSourceEditingMode", (_event, _name, isSource: boolean) => {
            if (!isSource) schedule();
          });
        }}
        onChange={schedule}
        onBlur={flush}
        onAfterDestroy={() => {
          editorRef.current = null;
        }}
        onError={(error, details) => {
          if (details.phase === "initialization") onFailure?.(error.message || t("blocks.editorFailed"));
        }}
      /> : null}
      </div>
      <aside className={styles.minimap} ref={setMinimapEl} aria-hidden="true" />
      </div>
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-[#666]" aria-live="polite">
        <span>{t("blocks.statsCharacters", { count: format.number(stats.characters) })}</span>
        <span>{t("blocks.statsWords", { count: format.number(stats.words) })}</span>
      </p>
    </div>
  );
}
