// Generates the install (PWA) icons from the Garmin delta in public/seo/safari-pinned-tab.svg:
// a white delta on solid black (#000000, the header/hero colour).
//   node scripts/seo/generate-pwa-icons.mjs
// Writes public/icons/icon-192.png, icon-512.png, icon-maskable-512.png and public/apple-touch-icon.png.
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

const root = path.resolve(import.meta.dirname, "../..");
const source = readFileSync(path.join(root, "public/seo/safari-pinned-tab.svg"), "utf8");
const BACKGROUND = "#000000";

// Same shape, painted white, rendered large and trimmed to the delta's own bounds.
const whiteSvg = source.replace("<path ", '<path fill="#ffffff" ');
const delta = await sharp(Buffer.from(whiteSvg), { density: 600 }).resize(2048, 2048).png().toBuffer();
const trimmed = await sharp(delta).trim().png().toBuffer();

/**
 * @param {number} size  icon edge in px
 * @param {number} share delta width as a share of the edge
 * @param {string} file  output path relative to the repo root
 */
async function icon(size, share, file) {
  const width = Math.round(size * share);
  const mark = await sharp(trimmed).resize({ width }).png().toBuffer();
  const meta = await sharp(mark).metadata();
  const out = path.join(root, file);
  mkdirSync(path.dirname(out), { recursive: true });
  await sharp({ create: { width: size, height: size, channels: 4, background: BACKGROUND } })
    .composite([{ input: mark, left: Math.round((size - width) / 2), top: Math.round((size - (meta.height ?? width)) / 2) }])
    .flatten({ background: BACKGROUND })
    .png({ compressionLevel: 9 })
    .toFile(out);
  console.log(`${file} ${size}x${size} (delta ${width}x${meta.height})`);
}

await icon(192, 0.62, "public/icons/icon-192.png");
await icon(512, 0.62, "public/icons/icon-512.png");
// Maskable: launchers may cut the icon to a circle of 80% diameter (radius 0.4 × size). At 56% width the
// delta's corners sit ≈0.38 × size from the centre, so the whole mark stays inside the safe zone.
await icon(512, 0.56, "public/icons/icon-maskable-512.png");
await icon(180, 0.62, "public/apple-touch-icon.png");
