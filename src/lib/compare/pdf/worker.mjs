// Plan 2026-12-01 (compare PDF) M5: the render worker thread. react-pdf's layout of a long comparison takes seconds
// of CPU; here it runs off the app's main thread, so pages keep being served while a PDF is built. One message per
// job: { id, job } in, { id, pdf } or { id, error } out. Started by render.ts with execArgv [] (the client React
// build, which react-pdf's reconciler needs).
import { parentPort } from "node:worker_threads";
import { renderPdfBytes } from "./document.mjs";

if (!parentPort) throw new Error("compare-pdf worker.mjs must run as a worker thread");
const port = parentPort;

port.on("message", async ({ id, job }) => {
  try {
    // Buffers arrive as plain Uint8Arrays; react-pdf only embeds Buffer image data.
    const images = job.images.map((image) => (image ? Buffer.from(image.buffer, image.byteOffset, image.byteLength) : null));
    const bytes = await renderPdfBytes({ ...job, images });
    // Copy into a fresh, exactly sized buffer and transfer it (no second copy back to the main thread).
    const pdf = new Uint8Array(bytes);
    port.postMessage({ id, pdf }, [pdf.buffer]);
  } catch (error) {
    port.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
  }
});
