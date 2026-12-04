// Plan 2026-12-01 (compare PDF) M2/M5: renders the comparison PDF in a worker thread (worker.mjs → document.mjs),
// so a long render never stalls the pages other visitors are loading. One long-lived worker: its fonts and modules
// stay warm between downloads; it keeps the process alive only while a job is in flight. Aborting a render (the
// gate's deadline) terminates the worker, which really stops the CPU work; the next render starts a fresh one.
import path from "node:path";
import { Worker } from "node:worker_threads";
import QRCode from "qrcode";
// Not used here: keeps react-pdf (a server-external package) and its dependencies in the standalone image's traced
// node_modules, where worker.mjs resolves it at runtime.
import "@react-pdf/renderer";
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

export interface RenderOptions {
  /** Aborting rejects the render and terminates the worker. */
  signal?: AbortSignal;
  /** Holds Roboto-{Regular,Medium,Bold}.ttf. */
  fontDir?: string;
}

/** "https://garmin.2well.cloud/en/compare?item=…" → "garmin.2well.cloud/en/compare". */
export function displayUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.host}${parsed.pathname}`;
  } catch {
    return url;
  }
}

/** Resolved from the working directory: the repo root in dev/tests, /app in the standalone image (traced there). */
const WORKER_FILE = path.join(process.cwd(), "src", "lib", "compare", "pdf", "worker.mjs");
const DEFAULT_FONT_DIR = path.join(process.cwd(), "public", "fonts", "pdf");

interface Pending {
  resolve: (pdf: Buffer) => void;
  reject: (error: Error) => void;
}
type Reply = { id: number; pdf?: Uint8Array; error?: string };
/** A worker and the jobs in flight in it: when it dies, only its own jobs fail (not the next worker's). */
interface PdfWorker {
  thread: Worker;
  jobs: Map<number, Pending>;
}

let current: PdfWorker | null = null;
let nextId = 1;

function getWorker(): PdfWorker {
  if (current) return current;
  // execArgv []: no --conditions=react-server in the worker (react-pdf needs the client React build).
  const thread = new Worker(WORKER_FILE, { execArgv: [], resourceLimits: { maxOldGenerationSizeMb: 512 } });
  const self: PdfWorker = { thread, jobs: new Map() };
  const fail = (error: Error) => {
    if (current === self) current = null;
    for (const job of self.jobs.values()) job.reject(error);
    self.jobs.clear();
  };
  thread.on("message", ({ id, pdf, error }: Reply) => {
    const job = self.jobs.get(id);
    if (!job) return;
    self.jobs.delete(id);
    if (self.jobs.size === 0) thread.unref();
    if (pdf) job.resolve(Buffer.from(pdf.buffer, pdf.byteOffset, pdf.byteLength));
    else job.reject(new Error(error ?? "PDF render failed"));
  });
  thread.on("error", fail);
  thread.on("exit", (code) => fail(new Error(`PDF worker exited (${code})`)));
  thread.unref();
  current = self;
  return self;
}

/** Stops the worker (and any render in it); the next render starts a new one. */
export async function stopPdfWorker(): Promise<void> {
  const stopping = current;
  current = null;
  if (stopping) await stopping.thread.terminate();
}

/** The finished PDF bytes, rendered in the worker thread. */
export async function renderComparePdf(model: PdfModel, labels: PdfLabels, images: PdfImages, { signal, fontDir = DEFAULT_FONT_DIR }: RenderOptions = {}): Promise<Buffer> {
  signal?.throwIfAborted();
  const qr = await QRCode.toDataURL(model.url, { margin: 0, width: 480, errorCorrectionLevel: "L" });
  // An abort while the QR was being made would otherwise be missed (the listener below is not yet attached).
  signal?.throwIfAborted();
  const target = getWorker();
  const id = nextId++;
  return new Promise<Buffer>((resolve, reject) => {
    const onAbort = () => {
      target.jobs.delete(id);
      reject(signal?.reason instanceof Error ? signal.reason : new Error("PDF render aborted"));
      // The worker is still busy with this job: stop it so the CPU is really freed. A render that starts right
      // after gets a new worker; this one's exit fails only its own (already removed) jobs.
      if (current === target) current = null;
      void target.thread.terminate();
    };
    const done = () => signal?.removeEventListener("abort", onAbort);
    target.jobs.set(id, {
      resolve: (pdf) => { done(); resolve(pdf); },
      reject: (error) => { done(); reject(error); },
    });
    signal?.addEventListener("abort", onAbort, { once: true });
    target.thread.ref();
    target.thread.postMessage({ id, job: { model, labels, images: images.map((image) => (image ? new Uint8Array(image) : null)), qr, logoPath: GARMIN_LOGO_PATH, fontDir } });
  });
}
