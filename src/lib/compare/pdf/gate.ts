// Plan 2026-12-01 (compare PDF): a long comparison PDF takes seconds of CPU (react-pdf yields, so other requests
// keep being served, but parallel renders would share the CPU and all get slow). Renders run `concurrency` at a
// time with a short waiting line; past it, run() returns null and the route answers 503 + Retry-After.

export interface PdfGate {
  /** The job's result, or null when the waiting line is full (the job never ran). A failing job rethrows. */
  run<T>(job: () => Promise<T>): Promise<T | null>;
}

export function createPdfGate({ concurrency, queue }: { concurrency: number; queue: number }): PdfGate {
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
    async run<T>(job: () => Promise<T>): Promise<T | null> {
      if (running >= concurrency) {
        if (waiting.length >= queue) return null;
        await new Promise<void>((resolve) => waiting.push(resolve));
      } else {
        running += 1;
      }
      try {
        return await job();
      } finally {
        release();
      }
    },
  };
}

/**
 * The process-wide gate for /{lang}/compare/pdf: one render at a time, two waiting. The longest PDF (five products,
 * RU/KZ, ~580 rows) takes ~12 s, so the last in line still answers before nginx's 60 s proxy timeout.
 */
export const comparePdfGate = createPdfGate({ concurrency: 1, queue: 2 });
