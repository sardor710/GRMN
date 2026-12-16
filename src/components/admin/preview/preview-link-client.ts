// Client for the private-link actions of POST /api/admin/content ({ action: "preview_link", op, kind, id }).
export type PreviewKind = "product" | "blog" | "page";
export interface PreviewLink { token: string; path: string }

/**
 * A failed private-link request. `code` names the fixed message in `preview.errors` (translated by the panel);
 * "server" carries the server's own text, which is shown as it came. `message` stays English for logs.
 */
export class PreviewLinkError extends Error {
  readonly code: "network" | "http" | "noLink" | "server";
  readonly status?: number;
  constructor(code: "network" | "http" | "noLink" | "server", message: string, status?: number) {
    super(message);
    this.name = "PreviewLinkError";
    this.code = code;
    this.status = status;
  }
}

async function send(op: "get" | "regenerate" | "revoke", kind: PreviewKind, id: string): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch("/api/admin/content", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "preview_link", op, kind, id }),
    });
  } catch {
    throw new PreviewLinkError("network", "The preview link request could not reach the server. Check your connection and try again.");
  }
  const body = (await response.json().catch(() => null)) as { error?: string | { message?: string }; message?: string } | null;
  if (!response.ok) {
    const fromServer = typeof body?.error === "string" ? body.error : body?.error?.message ?? body?.message;
    if (fromServer) throw new PreviewLinkError("server", fromServer, response.status);
    throw new PreviewLinkError("http", `The preview link request failed (HTTP ${response.status}).`, response.status);
  }
  return body;
}

function asLink(body: unknown): PreviewLink | null {
  const value = body as { token?: unknown; path?: unknown } | null;
  return value && typeof value.token === "string" && typeof value.path === "string" ? { token: value.token, path: value.path } : null;
}

/** The current link of an item in any status (created on first use). */
export async function getPreviewLink(kind: PreviewKind, id: string): Promise<PreviewLink | null> {
  return asLink(await send("get", kind, id));
}

/** Issues a new link; the previous one stops working. */
export async function regeneratePreviewLink(kind: PreviewKind, id: string): Promise<PreviewLink> {
  const link = asLink(await send("regenerate", kind, id));
  if (!link) throw new PreviewLinkError("noLink", "The server did not return a preview link.");
  return link;
}

export async function revokePreviewLink(kind: PreviewKind, id: string): Promise<void> {
  await send("revoke", kind, id);
}
