// Client for the draft preview-link actions of POST /api/admin/content ({ action: "preview_link", op, kind, id }).
export type PreviewKind = "product" | "blog";
export interface PreviewLink { token: string; path: string }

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
    throw new Error("The preview link request could not reach the server. Check your connection and try again.");
  }
  const body = (await response.json().catch(() => null)) as { error?: string | { message?: string }; message?: string } | null;
  if (!response.ok) {
    const fromServer = typeof body?.error === "string" ? body.error : body?.error?.message ?? body?.message;
    if (fromServer) throw new Error(fromServer);
    if (response.status === 409) throw new Error("Only drafts have a preview link. This item is no longer a draft.");
    throw new Error(`The preview link request failed (HTTP ${response.status}).`);
  }
  return body;
}

function asLink(body: unknown): PreviewLink | null {
  const value = body as { token?: unknown; path?: unknown } | null;
  return value && typeof value.token === "string" && typeof value.path === "string" ? { token: value.token, path: value.path } : null;
}

/** The current link of a draft, or null when the item is not a draft. */
export async function getPreviewLink(kind: PreviewKind, id: string): Promise<PreviewLink | null> {
  return asLink(await send("get", kind, id));
}

/** Issues a new link; the previous one stops working. */
export async function regeneratePreviewLink(kind: PreviewKind, id: string): Promise<PreviewLink> {
  const link = asLink(await send("regenerate", kind, id));
  if (!link) throw new Error("The server did not return a preview link.");
  return link;
}

export async function revokePreviewLink(kind: PreviewKind, id: string): Promise<void> {
  await send("revoke", kind, id);
}
