// Plan 2026-12-01 (compare PDF): a long comparison PDF takes seconds of CPU (in a worker thread since M5, so pages
// keep being served, but parallel renders would share the app's CPU and all get slow). Renders run `concurrency` at a
// time with a short waiting line; past it, run() returns null and the route answers 503 + Retry-After.

export interface PdfGate {
  /**
   * The job's result, or null when the waiting line is full (the job never ran). A failing job rethrows. The job's
   * signal aborts at the deadline, so it can stop its own work (render.ts terminates its worker).
   */
  run<T>(job: (signal: AbortSignal) => Promise<T>): Promise<T | null>;
}

/** Thrown when a job outlives the gate's deadline; its slot is freed so a hung render cannot block the feature. */
export class PdfGateTimeout extends Error {}

export function createPdfGate({ concurrency, queue, timeoutMs = 0 }: { concurrency: number; queue: number; timeoutMs?: number }): PdfGate {
  let running = 0;
  const waiting: (() => void)[] = [];
  const release = () => {
    running -= 1;
    const next = waiting.shift();
    if (next) {
      running += 1;
      next();
    }
  };
  return {
    async run<T>(job: (signal: AbortSignal) => Promise<T>): Promise<T | null> {
      if (running >= concurrency) {
        if (waiting.length >= queue) return null;
        await new Promise<void>((resolve) => waiting.push(resolve));
      } else {
        running += 1;
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      const controller = new AbortController();
      try {
        if (!timeoutMs) return await job(controller.signal);
        const deadline = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            const timeout = new PdfGateTimeout(`PDF job exceeded ${timeoutMs} ms`);
            controller.abort(timeout);
            reject(timeout);
          }, timeoutMs);
        });
        return await Promise.race([job(controller.signal), deadline]);
      } finally {
        if (timer) clearTimeout(timer);
        release();
      }
    },
  };
}

/**
 * The process-wide gate for /{lang}/compare/pdf: one render at a time, two waiting. The longest PDF (five products,
 * RU/KZ, ~580 rows) takes ~12 s, so the last in line still answers before nginx's 60 s proxy timeout.
 */
export const comparePdfGate = createPdfGate({ concurrency: 1, queue: 2, timeoutMs: 30_000 });
