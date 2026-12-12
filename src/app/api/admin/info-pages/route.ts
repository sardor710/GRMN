import { handleAdminRequest } from "../../../../server/auth/admin-runtime.ts";

// Admin info pages (footer pages, plan M2): list/get, create, update, delete.
export const runtime = "nodejs";
export async function GET(request: Request) { return handleAdminRequest("info-pages", request); }
export async function POST(request: Request) { return handleAdminRequest("info-pages", request); }
export async function PATCH(request: Request) { return handleAdminRequest("info-pages", request); }
export async function DELETE(request: Request) { return handleAdminRequest("info-pages", request); }
