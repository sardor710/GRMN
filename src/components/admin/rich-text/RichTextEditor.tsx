"use client";

// Shared admin rich-text editor (extracted from the product overview editor, plan M0): CKEditor 5
// (open-source, licenseKey "GPL", self-hosted from npm). Loaded only through next/dynamic({ ssr: false })
// (see RichTextEditorLazy), so neither CKEditor nor its stylesheet ever reaches a storefront bundle.
//  - General HTML Support keeps exactly the allowlist passed in `allowlistRules` (default: the shared product
//    overview allowlist, src/lib/overview/allowlist.ts); the server sanitizes again on save, so Source mode
//    cannot smuggle anything through.
//  - `surface` lets a caller dress the editing area in the storefront stylesheet (edit-in-preview).
//  - Media Embed is YouTube-only; legacy imported `ov-video` links are converted to media blocks on load.
//  - Blocks move by dragging the block handle (left of each block) or by cut and paste.
import type { CSSProperties } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { CKEditor } from "@ckeditor/ckeditor5-react";
import {
  Autoformat,
  BlockQuote,
  BlockToolbar,
  Bold,
  ClassicEditor,
  Essentials,
  FileRepository,
  GeneralHtmlSupport,
  Heading,
  ImageBlock,
  ImageCaption,
  ImageInsert,
  ImageTextAlternative,
  ImageToolbar,
  ImageUpload,
  Italic,
  Link,
  LinkImage,
  List,
  MediaEmbed,
  Paragraph,
  PasteFromOffice,
  RemoveFormat,
  SourceEditing,
  Table,
  TableToolbar,
  WordCount,
  type Editor,
  type EditorConfig,
  type FileLoader,
  type UploadAdapter,
  type UploadResponse,
} from "ckeditor5";
import "ckeditor5/ckeditor5.css";
import { overviewHtmlSupportRules, type OverviewHtmlSupportRule } from "@/lib/overview/allowlist";
import { legacyVideoToMedia } from "@/lib/overview/video";
import { embedUrl } from "@/lib/overview/youtube";
import { cn } from "@/lib/utils";
import { uploadImageFile, type UploadFolder } from "../product-editor/upload";
import { looksLikeHtml } from "@/lib/rich-text/html";
import styles from "./RichTextEditor.module.css";

export { looksLikeHtml };

/** Sends images dropped, pasted or picked in the editor to /api/admin/uploads (same endpoint as Photos). */
class AdminUploadAdapter implements UploadAdapter {
  private readonly loader: FileLoader;
  private readonly folder: UploadFolder;
  constructor(loader: FileLoader, folder: UploadFolder) {
    this.loader = loader;
    this.folder = folder;
  }
  async upload(): Promise<UploadResponse> {
    const file = await this.loader.file;
    if (!file) throw new Error("No file to upload.");
    return { default: await uploadImageFile(file, this.folder) };
  }
  abort(): void {}
}

/** The upload plugin for one storage folder (CKEditor plugins are functions of the editor, so the folder is closed over). */
function adminUploads(folder: UploadFolder) {
  return function AdminUploads(editor: Editor) {
    editor.plugins.get(FileRepository).createUploadAdapter = (loader) => new AdminUploadAdapter(loader, folder);
  };
}

const YOUTUBE_URLS = [
  /^(?:https?:\/\/)?(?:(?:www|m|music)\.)?youtube\.com\/watch\?(?:.*&)?v=([\w-]{11})/,
  /^(?:https?:\/\/)?(?:www\.)?youtu\.be\/([\w-]{11})/,
  /^(?:https?:\/\/)?(?:(?:www|m)\.)?youtube\.com\/(?:shorts|embed|live|v)\/([\w-]{11})/,
  /^(?:https?:\/\/)?(?:www\.)?youtube-nocookie\.com\/embed\/([\w-]{11})/,
];

/** Distance from the viewport top to the editor's scroll area, so the sticky toolbar stops under the header. */
function stickyOffset(elementId: string): number {
  if (typeof document === "undefined") return 0;
  const main = document.getElementById(elementId);
  return main ? Math.max(0, Math.round(main.getBoundingClientRect().top)) : 0;
}

/**
 * General HTML Support rules for blog and info-page bodies: only what the editor's own plugins do not cover
 * (figcaption, sup, sub). Mirrors sanitizeArticleHtml (src/server/content/sanitize.ts), which decides what is stored.
 */
export function articleHtmlSupportRules(): OverviewHtmlSupportRule[] {
  return [{ name: "figcaption" }, { name: "sup" }, { name: "sub" }];
}

export interface RichTextEditorProps {
  /** Stored HTML (read once on mount; remount the editor with a new `key` to load different content). */
  value: string;
  /** Called with the editor's HTML after edits (debounced, flushed on blur and when leaving Source mode). */
  onChange: (html: string) => void;
  /** Called if CKEditor fails to start, so the caller can fall back to the HTML textarea. */
  onFailure?: (message: string) => void;
  /** General HTML Support allow rules. Default: the product overview allowlist. */
  allowlistRules?: OverviewHtmlSupportRule[];
  placeholder?: string;
  /** Storage folder for images dropped, pasted or picked in the editor. */
  uploadFolder?: UploadFolder;
  /** Minimum editing height in px. */
  minHeight?: number;
  className?: string;
  /** Class added to the editable surface (e.g. the storefront stylesheet for edit-in-preview). */
  surface?: string;
  /** Id of the element whose top edge is where the sticky toolbar stops (the header offset). */
  viewportOffsetEl?: string;
}

export function RichTextEditor({
  value,
  onChange,
  onFailure,
  allowlistRules,
  placeholder = "Start writing…",
  uploadFolder = "products",
  minHeight = 480,
  className,
  surface,
  viewportOffsetEl = "product-editor-main",
}: RichTextEditorProps) {
  const [initialData] = useState(() => legacyVideoToMedia(value));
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

  // Props are read once on mount (see `value`): a stable config keeps CKEditor from restarting on re-render.
  const [config] = useState<EditorConfig>(
    () => ({
      licenseKey: "GPL",
      plugins: [
        Essentials, Autoformat, Paragraph, Heading, Bold, Italic, Link, List, BlockQuote, RemoveFormat,
        ImageBlock, ImageToolbar, ImageCaption, ImageTextAlternative, ImageUpload, ImageInsert, LinkImage, adminUploads(uploadFolder),
        Table, TableToolbar, MediaEmbed, GeneralHtmlSupport, PasteFromOffice, SourceEditing, BlockToolbar, WordCount,
      ],
      initialData,
      toolbar: {
        items: [
          "undo", "redo", "|", "heading", "|", "bold", "italic", "link", "|", "bulletedList", "numberedList", "blockQuote", "|",
          "insertImage", "mediaEmbed", "insertTable", "|", "removeFormat", "sourceEditing",
        ],
        shouldNotGroupWhenFull: false,
      },
      // The ⋮⋮ handle left of each block opens block actions and drags the block to a new place.
      blockToolbar: ["heading", "|", "bulletedList", "numberedList", "blockQuote", "|", "insertImage", "mediaEmbed", "insertTable"],
      heading: {
        options: [
          { model: "paragraph", title: "Paragraph", class: "ck-heading_paragraph" },
          { model: "heading2", view: "h2", title: "Heading", class: "ck-heading_heading2" },
          { model: "heading3", view: "h3", title: "Subheading", class: "ck-heading_heading3" },
          { model: "heading4", view: "h4", title: "Small heading", class: "ck-heading_heading4" },
        ],
      },
      link: { defaultProtocol: "https://", allowedProtocols: ["https"] },
      image: {
        toolbar: ["imageTextAlternative", "toggleImageCaption", "|", "linkImage"],
        upload: { types: ["jpeg", "png", "webp", "avif"] },
      },
      table: { contentToolbar: ["tableColumn", "tableRow", "mergeTableCells"] },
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
      htmlSupport: { allow: allowlistRules ?? overviewHtmlSupportRules() },
      wordCount: { onUpdate: (next: { words: number; characters: number }) => setStats({ words: next.words, characters: next.characters }) },
      ui: { viewportOffset: { top: stickyOffset(viewportOffsetEl) } },
      placeholder,
    }),
  );

  return (
    <div className={cn(styles.shell, className)} style={{ "--rte-min-height": `${minHeight}px` } as CSSProperties}>
      <CKEditor
        editor={ClassicEditor}
        config={config}
        onReady={(editor) => {
          editorRef.current = editor;
          const root = editor.editing.view.document.getRoot();
          // Edit-in-preview: the editable wears the storefront overview stylesheet.
          if (root) editor.editing.view.change((writer) => writer.addClass([styles.surface, ...(surface ? surface.split(" ") : [])], root));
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
          if (details.phase === "initialization") onFailure?.(error.message || "The editor could not start.");
        }}
      />
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-[#666]" aria-live="polite">
        <span>{stats.characters.toLocaleString("en-US")} characters</span>
        <span>{stats.words.toLocaleString("en-US")} words</span>
      </p>
    </div>
  );
}
