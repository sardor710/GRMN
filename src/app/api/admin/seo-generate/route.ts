import { handleSeoRequest } from "../../../../server/seo/generate-runtime.ts";

// AI-written SEO title, description and keywords for the product and blog editors (nothing is saved here).
export const runtime = "nodejs";
export async function POST(request: Request) {
  return handleSeoRequest(request);
}
