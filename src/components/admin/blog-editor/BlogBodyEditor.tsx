"use client";

// Blog article body editor (owner 2026-12-08): CKEditor 5 (open-source, licenseKey "GPL", self-hosted from npm),
// the same editor the product Overview uses. Loaded only through next/dynamic({ ssr: false }) (BlogBodyField),
// so CKEditor never reaches a storefront bundle.
//  - Text tools: headings, bold, italic, underline, strikethrough, links, lists, quotes, horizontal line, tables.
//  - Pictures: upload, paste or drag → /api/admin/uploads (folder "blog"); captions and alt text.
//  - Video: paste a YouTube link (Media Embed, YouTube only); the article shows a click-to-play player.
//  - The server sanitizes the HTML on save (sanitizeBlogHtml), so anything pasted from Word or Docs is cleaned.
//  - The editable wears the article stylesheet (BlogBody.module.css), so writing looks like the published page.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { CKEditor } from "@ckeditor/ckeditor5-react";
import {
  Autoformat,
  BlockQuote,
  Bold,
  ClassicEditor,
  Essentials,
  FileRepository,
  Heading,
  HorizontalLine,
  ImageBlock,
  ImageCaption,
  ImageInsert,
  ImageResize,
  ImageStyle,
  ImageTextAlternative,
  ImageToolbar,
  ImageUpload,
  Italic,
  Link,
  List,
  MediaEmbed,
  Paragraph,
  PasteFromOffice,
  RemoveFormat,
  Strikethrough,
  Table,
  TableLayout,
  TableToolbar,
  Underline,
  WordCount,
  type Editor,
  type EditorConfig,
  type FileLoader,
  type UploadAdapter,
  type UploadResponse,
} from "ckeditor5";
import "ckeditor5/ckeditor5.css";
import { useAdminFormat } from "@/lib/admin/format";
import { blogBodyClass } from "@/components/blog/BlogBody";
import { uploadImageFile } from "@/components/admin/product-editor/upload";
import { embedUrl } from "@/lib/overview/youtube";
import { textToBlogHtml } from "./text-to-html";
import styles from "./BlogBodyEditor.module.css";

/** Sends pictures dropped, pasted or picked in the editor to /api/admin/uploads, folder "blog". */
class BlogUploadAdapter implements UploadAdapter {
  private readonly loader: FileLoader;
  constructor(loader: FileLoader) {
    this.loader = loader;
  }
  async upload(): Promise<UploadResponse> {
    const file = await this.loader.file;
    if (!file) throw new Error("No file to upload.");
    return { default: await uploadImageFile(file, "blog") };
  }
  abort(): void {}
}

function BlogUploads(editor: Editor) {
  editor.plugins.get(FileRepository).createUploadAdapter = (loader) => new BlogUploadAdapter(loader);
}

const YOUTUBE_URLS = [
  /^(?:https?:\/\/)?(?:(?:www|m|music)\.)?youtube\.com\/watch\?(?:.*&)?v=([\w-]{11})/,
  /^(?:https?:\/\/)?(?:www\.)?youtu\.be\/([\w-]{11})/,
  /^(?:https?:\/\/)?(?:(?:www|m)\.)?youtube\.com\/(?:shorts|embed|live|v)\/([\w-]{11})/,
];

export interface BlogBodyEditorProps {
  /** Stored body (HTML, or older plain text: one paragraph per line). Read once on mount; remount to load another. */
  value: string;
  /** Called with the editor's HTML after edits (debounced, flushed on blur and unmount). */
  onChange: (html: string) => void;
  /** Accessible name of the editing area. */
  label: string;
  /** Called if CKEditor fails to start, so the form can fall back to a textarea. */
  onFailure?: (message: string) => void;
}

export function BlogBodyEditor({ value, onChange, label, onFailure }: BlogBodyEditorProps) {
  const t = useTranslations("blog");
  const format = useAdminFormat();
  const [initialData] = useState(() => textToBlogHtml(value));
  const [stats, setStats] = useState({ words: 0, characters: 0 });
  const editorRef = useRef<ClassicEditor | null>(null);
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
    if (!editor || editor.state !== "ready" || !pending.current) return;
    pending.current = false;
    try {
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
        Essentials, Autoformat, Paragraph, Heading, Bold, Italic, Underline, Strikethrough, Link, List, BlockQuote, HorizontalLine, RemoveFormat,
        ImageBlock, ImageToolbar, ImageCaption, ImageTextAlternative, ImageUpload, ImageInsert, ImageResize, ImageStyle, BlogUploads,
        Table, TableLayout, TableToolbar, MediaEmbed, PasteFromOffice, WordCount,
      ],
      initialData,
      toolbar: {
        items: [
          "undo", "redo", "|", "heading", "|", "bold", "italic", "underline", "strikethrough", "link", "|",
          "bulletedList", "numberedList", "blockQuote", "horizontalLine", "|", "insertImage", "mediaEmbed", "insertTable", "insertTableLayout", "|", "removeFormat",
        ],
        shouldNotGroupWhenFull: false,
      },
      heading: {
        options: [
          { model: "paragraph", title: t("editor.paragraph"), class: "ck-heading_paragraph" },
          { model: "heading2", view: "h2", title: t("editor.heading"), class: "ck-heading_heading2" },
          { model: "heading3", view: "h3", title: t("editor.subheading"), class: "ck-heading_heading3" },
          { model: "heading4", view: "h4", title: t("editor.smallHeading"), class: "ck-heading_heading4" },
        ],
      },
      link: { defaultProtocol: "https://", allowedProtocols: ["https", "mailto"] },
      image: {
        toolbar: [
          "imageTextAlternative", "toggleImageCaption", "|",
          // Owner 2026-12-10: picture left/right with text around it, or on its own line left/centre/right.
          { name: "imageStyle:wrapText", title: t("editor.wrapText"), items: ["imageStyle:alignLeft", "imageStyle:alignRight"], defaultItem: "imageStyle:alignLeft" },
          { name: "imageStyle:breakText", title: t("editor.breakText"), items: ["imageStyle:alignBlockLeft", "imageStyle:block", "imageStyle:alignBlockRight"], defaultItem: "imageStyle:block" },
          "|", "resizeImage",
        ],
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
        // Pictures by URL: the article keeps https links only (sanitizeBlogHtml).
        insert: { integrations: ["upload", "url"] },
      },
      // Owner 2026-12-10: "Insert layout" adds a borderless table used as a grid (picture beside text). Tables without
      // the layout-table class (earlier content, imports) stay ordinary tables.
      table: { contentToolbar: ["tableColumn", "tableRow", "mergeTableCells"], tableLayout: { preferredExternalTableType: "content" } },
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
      wordCount: { onUpdate: (next: { words: number; characters: number }) => setStats({ words: next.words, characters: next.characters }) },
      placeholder: t("editor.placeholder"),
    }),
    [initialData, t],
  );

  return (
    <div className={styles.shell}>
      <CKEditor
        editor={ClassicEditor}
        config={config}
        onReady={(editor) => {
          editorRef.current = editor;
          const root = editor.editing.view.document.getRoot();
          if (root) editor.editing.view.change((writer) => {
            writer.addClass([blogBodyClass, styles.surface], root);
            writer.setAttribute("aria-label", label, root);
          });
          // The stored text was converted on load (plain text → paragraphs): report it once so a save keeps it.
          if (initialData !== value) schedule();
        }}
        onChange={schedule}
        onBlur={flush}
        onAfterDestroy={() => {
          editorRef.current = null;
        }}
        onError={(error, details) => {
          if (details.phase === "initialization") onFailure?.(error.message || t("editor.failed"));
        }}
      />
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-[#666]" aria-live="polite">
        <span>{t("editor.characters", { count: format.number(stats.characters) })}</span>
        <span>{t("editor.words", { count: format.number(stats.words) })}</span>
        <span>{t("editor.hint")}</span>
      </p>
    </div>
  );
}
