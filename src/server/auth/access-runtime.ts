import "server-only";
import { z } from "zod";
import { getDatabase } from "../db/client.ts";
import { cmsBackend } from "../cms/source.ts";
import type { Permission } from "../context.ts";
import { AuthFailure } from "./config.ts";
import { authErrorResponse } from "./http.ts";
import { adminJSON, readAdminJSON } from "./admin-service.ts";
import { requestURL } from "./request-url.ts";
import { requirePermission, requireStaffPrincipal } from "./principal.ts";
import { getAuthRuntime } from "./runtime.ts";
import { createAccessService, type AccessService } from "./access-service.ts";

// Owner 2026-12-16, PostgreSQL mode only. Staff and roles are managed by their own permissions (staff:manage, roles:manage);
// changes also need fresh MFA (see requirePermission).
// One route, the area chosen by ?area=users|roles:
//   GET    /api/admin/access?area=users                                  list staff
//   POST   /api/admin/access?area=users   {action:"create",name,email,roleId} | {action:"reset-password"|"revoke-sessions",id}
//   PATCH  /api/admin/access?area=users   {id, roleId?, status?: "active"|"disabled"}
//   GET    /api/admin/access?area=roles                                  list roles with their permissions
//   POST   /api/admin/access?area=roles   {name,description?,permissions[]}
//   PATCH  /api/admin/access?area=roles   {id, name?, description?, permissions?}
//   DELETE /api/admin/access?area=roles&id=<uuid>   (roles:delete)
//   DELETE /api/admin/access?area=users&id=<uuid>   (staff:delete)
const userAction = z.discriminatedUnion("action", [
  z.looseObject({ action: z.literal("create") }),
  z.strictObject({ action: z.literal("reset-password"), id: z.uuid() }),
  z.strictObject({ action: z.literal("revoke-sessions"), id: z.uuid() }),
]);
const withId = z.looseObject({ id: z.uuid() });

function fail(): never { throw new AuthFailure("INVALID_INPUT", 400, "Invalid or unknown input fields"); }
function body(raw: unknown): Record<string, unknown> { return raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : fail(); }
function omit(value: Record<string, unknown>, key: string) { return Object.fromEntries(Object.entries(value).filter(([name]) => name !== key)); }

/** The request handler, given its service (so tests can supply their own). */
export function createAccessHandler({ service, baseURL }: { service: AccessService; baseURL: string }) {
  return async function handle(request: Request): Promise<Response> {
    try {
      const url = requestURL(request, baseURL);
      if (url.origin !== baseURL) fail();
      const area = url.searchParams.get("area");
      if (area !== "users" && area !== "roles") fail();
      const read = request.method === "GET";
      if (!read && request.headers.get("origin") !== baseURL) throw new AuthFailure("FORBIDDEN", 403, "Invalid request origin");
      if (area === "users") {
        if (read) return adminJSON(await service.listUsers(request.headers));
        if (request.method === "DELETE") {
          const id = z.uuid().safeParse(url.searchParams.get("id"));
          if (!id.success) fail();
          return adminJSON(await service.deleteUser(request.headers, id.data));
        }
        if (request.method !== "POST" && request.method !== "PATCH") throw new AuthFailure("METHOD_NOT_ALLOWED", 405, "Method not allowed");
        const raw = body(await readAdminJSON(request));
        if (request.method === "PATCH") {
          const { id } = withId.parse(raw);
          return adminJSON(await service.updateUser(request.headers, id, omit(raw, "id")));
        }
        if (request.method === "POST") {
          const parsed = userAction.safeParse(raw);
          if (!parsed.success) fail();
          if (parsed.data.action === "create") return adminJSON(await service.createUser(request.headers, omit(raw, "action")), 201);
          if (parsed.data.action === "reset-password") return adminJSON(await service.resetPassword(request.headers, parsed.data.id));
          return adminJSON(await service.revokeSessions(request.headers, parsed.data.id));
        }
      } else if (area === "roles") {
        if (read) return adminJSON(await service.listRoles(request.headers));
        if (request.method === "DELETE") {
          const id = z.uuid().safeParse(url.searchParams.get("id"));
          if (!id.success) fail();
          return adminJSON(await service.deleteRole(request.headers, id.data));
        }
        if (request.method !== "POST" && request.method !== "PATCH") throw new AuthFailure("METHOD_NOT_ALLOWED", 405, "Method not allowed");
        const raw = body(await readAdminJSON(request));
        if (request.method === "POST") return adminJSON(await service.createRole(request.headers, raw), 201);
        if (request.method === "PATCH") {
          const { id } = withId.parse(raw);
          return adminJSON(await service.updateRole(request.headers, id, omit(raw, "id")));
        }
      }
      throw new AuthFailure("METHOD_NOT_ALLOWED", 405, "Method not allowed");
    } catch (error) {
      if (error instanceof z.ZodError) return authErrorResponse(new AuthFailure("INVALID_INPUT", 400, "Invalid or unknown input fields"));
      return authErrorResponse(error);
    }
  };
}

export async function handleAccessRequest(request: Request): Promise<Response> {
  try {
    if (cmsBackend() !== "postgres") throw new AuthFailure("DEPENDENCY_UNAVAILABLE", 503, "Access Control is not available");
    const runtime = getAuthRuntime();
    const authorize = async (headers: Headers, permission: Permission, write: boolean) => {
      const staff = await requireStaffPrincipal(runtime, headers);
      if (write) return requirePermission(runtime, headers, permission);
      if (!staff.permissions.includes(permission)) throw new AuthFailure("FORBIDDEN", 403, "Permission is required");
      return staff;
    };
    const service = createAccessService({ pool: getDatabase().pool, authorize });
    return await createAccessHandler({ service, baseURL: new URL(process.env.AUTH_BASE_URL!).origin })(request);
  } catch (error) { return authErrorResponse(error); }
}
