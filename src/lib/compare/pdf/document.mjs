// Plan 2026-12-01 (compare PDF) M2/M5: the comparison PDF itself (react-pdf). Plain JavaScript because it runs inside
// the render worker (worker.mjs), which Node loads directly, also from the standalone image where src/ is not
// compiled. Layout: the Garmin logo and title on every page, product cards once (photo, name, variant, ₸ price),
// then the spec groups as a label column + one column per compared product (never empty slots). One small QR code
// back to the same comparison online sits on page 1 only, in the otherwise empty label column beside the product
// photos, so it costs no height; every page keeps a one-line footer with the link and the page number (owner
// 2026-12-07: a QR in every page's footer ate a band of each page and added pages). No site chrome.
// Input shapes: PdfModel (model.ts), PdfLabels (render.ts); images are JPEG bytes or null (grey box).
import path from "node:path";
import { createElement as h } from "react";
import { Document, Font, Image, Link, Page, Path, StyleSheet, Svg, Text, View, renderToBuffer } from "@react-pdf/renderer";

const FONT = "Roboto";
let fontsReady = false;
function registerFonts(fontDir) {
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
const LABEL_WIDTH = { portrait: 150, landscape: 200 };
/** Page 1 only. 80pt keeps a 5-item link's QR (~55–61 modules at level L) above ~1.3pt a module: scannable in print. */
const QR_SIZE = 80;

const styles = StyleSheet.create({
  page: { fontFamily: FONT, fontSize: 8.5, color: INK, paddingTop: 30, paddingHorizontal: 34, paddingBottom: 52 },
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
  footer: { position: "absolute", left: 34, right: 34, bottom: 22, flexDirection: "row", alignItems: "center", borderTopWidth: 0.5, borderTopColor: RULE, paddingTop: 6 },
  footerText: { flex: 1, flexDirection: "row", alignItems: "center", paddingRight: 12 },
  footerLabel: { fontSize: 7, color: GREY, marginRight: 4 },
  footerLink: { fontSize: 7.5, color: GREY, textDecoration: "underline" },
  pageNumber: { fontSize: 7, color: "#8a8a8a" },
  qrBox: { alignItems: "flex-start", textDecoration: "none", marginBottom: 10 },
  qr: { width: QR_SIZE, height: QR_SIZE },
  qrLabel: { fontSize: 6.5, color: GREY, marginTop: 3, textDecoration: "none" },
});

/** "https://garmin.2well.cloud/en/compare?item=…" → "garmin.2well.cloud/en/compare". */
export function displayUrl(url) {
  try {
    const parsed = new URL(url);
    return `${parsed.host}${parsed.pathname}`;
  } catch {
    return url;
  }
}

function logo(logoPath) {
  // The site header's vector Garmin wordmark (viewBox 786×113), black.
  return h(Svg, { viewBox: "0 0 786 113", style: { width: 118, height: 17 } }, h(Path, { d: logoPath, fill: INK }));
}

function productCard(model, index, image) {
  const column = model.columns[index];
  return h(View, { key: `card-${index}`, style: styles.card, wrap: false },
    h(View, { style: styles.photoBox }, image ? h(Image, { src: { data: image, format: "jpg" }, style: styles.photo }) : h(View, { style: styles.noPhoto })),
    h(Text, { style: styles.name }, column.name),
    column.variantLabel ? h(Text, { style: styles.variant }, column.variantLabel) : null,
    column.original ? h(Text, { style: styles.original }, column.original) : null,
    h(Text, { style: styles.price }, column.price),
  );
}

function specRow(model, row) {
  return h(View, { key: row.key, style: styles.specRow, wrap: false },
    h(Text, { style: [styles.labelCell, { width: LABEL_WIDTH[model.orientation] }] }, row.label),
    ...model.columns.map((_, i) => h(Text, { key: i, style: styles.cell }, row.values[i] ?? "")),
  );
}

function specRows(model) {
  return model.groups.map((group) => {
    const [first, ...rest] = group.rows;
    return h(View, { key: group.key },
      // The group title and its first row stay together, so a title never ends a page alone.
      h(View, { wrap: false }, h(Text, { style: styles.band }, group.title), first ? specRow(model, first) : null),
      ...rest.map((row) => specRow(model, row)),
    );
  });
}

/** The react-pdf element tree. `qr` is a PNG data URL of model.url; `logoPath` the Garmin wordmark SVG path. */
export function comparePdfDocument({ model, labels, images, qr, logoPath }) {
  const labelWidth = LABEL_WIDTH[model.orientation];
  return h(Document, { title: labels.title, author: "Garmin", creator: "Garmin", producer: "Garmin" },
    h(Page, { size: "A4", orientation: model.orientation, style: styles.page },
      h(View, { style: styles.header, fixed: true }, logo(logoPath), h(Text, { style: styles.title }, labels.title)),
      // From page 2 on, a slim strip of product names keeps every column identifiable.
      h(View, { fixed: true, render: ({ pageNumber }) => pageNumber > 1
        ? h(View, { style: styles.strip }, h(View, { style: { width: labelWidth } }), ...model.columns.map((column, i) => h(Text, { key: i, style: styles.stripName }, column.name)))
        : null }),
      h(View, { style: { ...styles.row, borderBottomWidth: 1, borderBottomColor: INK }, wrap: false },
        // The label column is empty beside the photos: the one QR code lives here, on page 1 only.
        // Top edge level with the photos, the date line level with the prices (visual audit 2026-12-07).
        h(View, { style: { width: labelWidth, justifyContent: "space-between", paddingBottom: 12, paddingRight: 10 } },
          h(Link, { src: model.url, style: styles.qrBox }, h(Image, { src: qr, style: styles.qr }), h(Text, { style: styles.qrLabel }, labels.scan)),
          h(Text, { style: styles.asOf }, labels.pricesAsOf),
        ),
        ...model.columns.map((_, i) => productCard(model, i, images[i] ?? null)),
      ),
      ...specRows(model),
      h(View, { style: styles.footer, fixed: true },
        h(View, { style: styles.footerText },
          h(Text, { style: styles.footerLabel }, `${labels.footer}:`),
          // The full address (with every compared item) is long and unbreakable; the visible text is the readable page.
          h(Link, { src: model.url, style: styles.footerLink }, displayUrl(model.url)),
        ),
        h(Text, { style: styles.pageNumber, render: ({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}` }),
      ),
    ),
  );
}

/** The finished PDF bytes. `fontDir` holds Roboto-{Regular,Medium,Bold}.ttf (public/fonts/pdf). */
export async function renderPdfBytes({ model, labels, images, qr, logoPath, fontDir }) {
  registerFonts(fontDir);
  return renderToBuffer(comparePdfDocument({ model, labels, images, qr, logoPath }));
}
