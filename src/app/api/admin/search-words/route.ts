import { handleSearchWordsRequest } from "../../../../server/search/generate-runtime.ts";

// Smart search M2: AI-suggested search words for the product editor (staff with catalog:write; nothing is saved here).
export const runtime = "nodejs";
export async function POST(request: Request) {
  return handleSearchWordsRequest(request);
}
