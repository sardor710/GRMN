// Plan 2026-12-01 (compare PDF) M2: the comparison PDF itself (react-pdf). Written with createElement, not JSX,
// so node --test loads it directly like the other compare modules. Layout: the Garmin logo and title on every
// page, product cards once (photo, name, variant, ₸ price), then the spec groups as a label column + one
// column per compared product (never empty slots), and on every page a light link + QR code back to the same
// comparison online. No site chrome: no menu, footer, buttons or search.
import path from "node:path";
import { createElement as h, type ReactElement, type ReactNode } from "react";
import { Document, Font, Image, Link, Page, Path, StyleSheet, Svg, Text, View, renderToBuffer } from "@react-pdf/renderer";
import QRCode from "qrcode";
import { GARMIN_LOGO_PATH } from "../../garmin-logo-path.ts";
import type { PdfModel } from "./model.ts";

export interface PdfLabels {
  /** "Product Comparison" */
  title: string;
  /** "Prices as of 2 December 2026" (already filled in). */
  pricesAsOf: string;
  /** "View this comparison online" */
  footer: string;
  /** "Scan to open" */
  scan: string;
}

/** The column photos, in column order: JPEG/PNG bytes, or null for a grey box. */
export type PdfImages = readonly (Buffer | null)[];

const FONT = "Roboto";
let fontsReady = false;
function registerFonts(fontDir: string): void {
  if (fontsReady) return;
  Font.register({
    family: FONT,
    fonts: [
      { src: path.join(fontDir, "Roboto-Regular.ttf"), fontWeight: 400 },
      { src: path.join(fontDir, "Roboto-Medium.ttf"), fontWeight: 500 },
      { src: path.join(fontDir, "Roboto-Bold.ttf"), fontWeight: 700 },
    ],
  });
  // Spec values ("Sapphire crystal", model names) read better unbroken than hyphenated.
  Font.registerHyphenationCallback((word) => [word]);
  fontsReady = true;
}

const INK = "#000000";
const GREY = "#6e6e6e";
const RULE = "#dcdcdc";
const BAND = "#f2f2f2";
/** The spec label column: wider on a sideways page, where long RU/KZ labels otherwise wrap to 4–5 lines. */
const LABEL_WIDTH: Record<PdfModel["orientation"], number> = { portrait: 150, landscape: 200 };
const QR_SIZE = 84;

const styles = StyleSheet.create({
  page: { fontFamily: FONT, fontSize: 8.5, color: INK, paddingTop: 30, paddingHorizontal: 34, paddingBottom: 122 },
  header: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", paddingBottom: 10, marginBottom: 14, borderBottomWidth: 1.5, borderBottomColor: INK },
  title: { fontSize: 13, fontWeight: 700, letterSpacing: 0.2 },
  row: { flexDirection: "row" },
  labelCell: { paddingVertical: 3.5, paddingRight: 10, color: GREY, fontWeight: 500 },
  cell: { flex: 1, paddingVertical: 3.5, paddingHorizontal: 6 },
  card: { flex: 1, paddingHorizontal: 6, paddingBottom: 12 },
  photoBox: { height: 104, alignItems: "center", justifyContent: "center", marginBottom: 8 },
  photo: { maxHeight: 104, maxWidth: "100%", objectFit: "contain" },
  noPhoto: { height: 104, width: "100%", backgroundColor: BAND },
  name: { fontSize: 10.5, fontWeight: 700, marginBottom: 2 },
  variant: { fontSize: 8.5, color: GREY, marginBottom: 4 },
  original: { fontSize: 8.5, color: GREY, textDecoration: "line-through" },
  price: { fontSize: 11, fontWeight: 700 },
  asOf: { fontSize: 7.5, color: GREY, paddingTop: 4 },
  strip: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: INK, marginBottom: 2 },
  stripName: { flex: 1, paddingHorizontal: 6, paddingBottom: 5, fontSize: 8.5, fontWeight: 700 },
  band: { backgroundColor: BAND, paddingVertical: 4, paddingHorizontal: 6, marginTop: 8, fontSize: 9.5, fontWeight: 700 },
  specRow: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: RULE },
  footer: { position: "absolute", left: 34, right: 34, bottom: 24, flexDirection: "row", alignItems: "flex-end", borderTopWidth: 0.5, borderTopColor: RULE, paddingTop: 8 },
  footerText: { flex: 1, paddingRight: 12 },
  footerLabel: { fontSize: 7, color: GREY, marginBottom: 2 },
  footerLink: { fontSize: 8, color: "#6e6e6e", textDecoration: "underline" },
  pageNumber: { fontSize: 7, color: "#8a8a8a", marginTop: 4 },
  qrBox: { alignItems: "center", textDecoration: "none" },
  qr: { width: QR_SIZE, height: QR_SIZE },
  qrLabel: { fontSize: 6, color: GREY, marginTop: 2, textDecoration: "none" },
});

/** "https://garmin.2well.cloud/en/compare?item=…" → "garmin.2well.cloud/en/compare". */
export function displayUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.host}${parsed.pathname}`;
  } catch {
    return url;
  }
}

function logo(): ReactElement {
  // The site header's vector Garmin wordmark (viewBox 786×113), black.
  return h(Svg, { viewBox: "0 0 786 113", style: { width: 118, height: 17 } }, h(Path, { d: GARMIN_LOGO_PATH, fill: INK }));
}

function productCard(model: PdfModel, index: number, image: Buffer | null): ReactElement {
  const column = model.columns[index];
  return h(View, { key: `card-${index}`, style: styles.card, wrap: false },
    h(View, { style: styles.photoBox }, image ? h(Image, { src: { data: image, format: "jpg" }, style: styles.photo }) : h(View, { style: styles.noPhoto })),
    h(Text, { style: styles.name }, column.name),
    column.variantLabel ? h(Text, { style: styles.variant }, column.variantLabel) : null,
    column.original ? h(Text, { style: styles.original }, column.original) : null,
    h(Text, { style: styles.price }, column.price),
  );
}

function specRow(model: PdfModel, row: PdfModel["groups"][number]["rows"][number]): ReactElement {
  return h(View, { key: row.key, style: styles.specRow, wrap: false },
    h(Text, { style: [styles.labelCell, { width: LABEL_WIDTH[model.orientation] }] }, row.label),
    ...model.columns.map((_, i) => h(Text, { key: i, style: styles.cell }, row.values[i] ?? "")),
  );
}

function specRows(model: PdfModel): ReactNode[] {
  return model.groups.map((group) => {
    const [first, ...rest] = group.rows;
    return h(View, { key: group.key },
      // The group title and its first row stay together, so a title never ends a page alone.
      h(View, { wrap: false }, h(Text, { style: styles.band }, group.title), first ? specRow(model, first) : null),
      ...rest.map((row) => specRow(model, row)),
    );
  });
}

export async function comparePdfDocument(model: PdfModel, labels: PdfLabels, images: PdfImages): Promise<ReactElement> {
  const labelWidth = LABEL_WIDTH[model.orientation];
  const qr = await QRCode.toDataURL(model.url, { margin: 0, width: 480, errorCorrectionLevel: "L" });
  return h(Document, { title: labels.title, author: "Garmin", creator: "Garmin", producer: "Garmin" },
    h(Page, { size: "A4", orientation: model.orientation, style: styles.page },
      h(View, { style: styles.header, fixed: true }, logo(), h(Text, { style: styles.title }, labels.title)),
      // From page 2 on, a slim strip of product names keeps every column identifiable.
      h(View, { fixed: true, render: ({ pageNumber }: { pageNumber: number }) => pageNumber > 1
        ? h(View, { style: styles.strip }, h(View, { style: { width: labelWidth } }), ...model.columns.map((column, i) => h(Text, { key: i, style: styles.stripName }, column.name)))
        : null }),
      h(View, { style: { ...styles.row, borderBottomWidth: 1, borderBottomColor: INK }, wrap: false },
        h(View, { style: { width: labelWidth, justifyContent: "flex-end", paddingBottom: 12 } }, h(Text, { style: styles.asOf }, labels.pricesAsOf)),
        ...model.columns.map((_, i) => productCard(model, i, images[i] ?? null)),
      ),
      ...specRows(model),
      h(View, { style: styles.footer, fixed: true },
        h(View, { style: styles.footerText },
          h(Text, { style: styles.footerLabel }, labels.footer),
          // The full address (with every compared item) is long and unbreakable; the visible text is the readable page.
          h(Link, { src: model.url, style: styles.footerLink }, displayUrl(model.url)),
          h(Text, { style: styles.pageNumber, render: ({ pageNumber, totalPages }: { pageNumber: number; totalPages: number }) => `${pageNumber} / ${totalPages}` }),
        ),
        h(Link, { src: model.url, style: styles.qrBox }, h(Image, { src: qr, style: styles.qr }), h(Text, { style: styles.qrLabel }, labels.scan)),
      ),
    ),
  );
}

/** The finished PDF bytes. `fontDir` holds Roboto-{Regular,Medium,Bold}.ttf (public/fonts/pdf). */
export async function renderComparePdf(model: PdfModel, labels: PdfLabels, images: PdfImages, fontDir = path.join(process.cwd(), "public", "fonts", "pdf")): Promise<Buffer> {
  registerFonts(fontDir);
  return renderToBuffer(await comparePdfDocument(model, labels, images) as Parameters<typeof renderToBuffer>[0]);
}
