// Plan 2026-12-01 (compare PDF) M2: product photos for the PDF. react-pdf embeds only JPEG and PNG, and the
// catalog's photos are large, so every photo is read (site file first, else fetched), shrunk and flattened to
// a white JPEG with sharp. Anything that goes wrong returns null: the PDF then shows a grey box, never fails.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { resolveUploadFile } from "../../media/storage.js";

const FETCH_TIMEOUT_MS = 5_000;
const MAX_BYTES = 10 * 1024 * 1024;
/** Photos are drawn at most ~150 pt wide; 600 px keeps them sharp in print and the file small. */
const MAX_EDGE_PX = 600;

function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}
function isPng(bytes: Uint8Array): boolean {
  return bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
}

/** A site path inside public/ ("/images/x.jpg"), or null when the path would leave it or does not exist. */
async function readPublicFile(src: string, publicDir: string): Promise<Buffer | null> {
  try {
    const pathname = decodeURIComponent(src.split(/[?#]/)[0] ?? "");
    const file = path.resolve(publicDir, `.${pathname}`);
    if (!file.startsWith(publicDir + path.sep)) return null;
    return await readFile(file);
  } catch {
    return null;
  }
}

/** "/uploads/a/b.webp" from UPLOAD_DIR (admin uploads live there, not in public/), as /uploads/... serves it. */
async function readUploadFile(src: string): Promise<Buffer | null> {
  try {
    const segments = (src.split(/[?#]/)[0] ?? "").replace(/^\/uploads\//, "").split("/").filter(Boolean);
    const file = resolveUploadFile(segments);
    return file ? await readFile(file) : null;
  } catch {
    return null;
  }
}

async function fetchBytes(url: string): Promise<Buffer | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), redirect: "follow" });
    if (!response.ok) return null;
    const declared = Number(response.headers.get("content-length") ?? "0");
    if (declared > MAX_BYTES) return null;
    const bytes = Buffer.from(await response.arrayBuffer());
    return bytes.length > MAX_BYTES ? null : bytes;
  } catch {
    return null;
  }
}

/** Shrinks and flattens to JPEG; when sharp is missing, a JPEG/PNG passes through as it is, anything else is dropped. */
export async function normalizePdfImage(bytes: Buffer): Promise<Buffer | null> {
  try {
    const { default: sharp } = await import("sharp");
    return await sharp(bytes, { failOn: "none" })
      .rotate()
      .resize({ width: MAX_EDGE_PX, height: MAX_EDGE_PX, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 85 })
      .toBuffer();
  } catch {
    return isJpeg(bytes) || isPng(bytes) ? bytes : null;
  }
}

/**
 * The photo at `src` (a site path or an absolute URL) as JPEG/PNG bytes, or null. A site path is read from
 * `publicDir` first and otherwise fetched from `origin` (uploads live outside the app's public/ in production).
 */
export async function loadPdfImage(src: string, origin: string, publicDir = path.join(process.cwd(), "public")): Promise<Buffer | null> {
  if (!src) return null;
  try {
    let bytes: Buffer | null = null;
    if (/^https?:\/\//i.test(src)) bytes = await fetchBytes(src);
    else if (src.startsWith("/uploads/")) bytes = (await readUploadFile(src)) ?? (await fetchBytes(`${origin}${src}`));
    else if (src.startsWith("/") && !src.startsWith("//")) bytes = (await readPublicFile(src, publicDir)) ?? (await fetchBytes(`${origin}${src}`));
    return bytes ? await normalizePdfImage(bytes) : null;
  } catch {
    return null;
  }
}
