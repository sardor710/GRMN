import { handleTranslationJobRequest } from "../../../../../server/i18n/translation-jobs-http.ts";

export const runtime = "nodejs";
// Background auto-translate (owner 2026-12-13): POST queues a job for a saved product, GET reads its status.
export async function GET(request: Request) { return handleTranslationJobRequest(request); }
export async function POST(request: Request) { return handleTranslationJobRequest(request); }
