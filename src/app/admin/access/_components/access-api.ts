import type { StaffUserDTO, RoleDTO } from "@/server/auth/access-service";

export type { StaffUserDTO, RoleDTO };
export interface UsersPayload { users: StaffUserDTO[]; currentUserId: string }
export interface RolesPayload { roles: RoleDTO[]; currentRoleIds: string[] }

/** One request to the Access Control API. Throws an Error with the server's message (never a raw status). */
export async function accessRequest<T>(path: "users" | "roles" | `roles&id=${string}` | `users&id=${string}`, init: { method?: "GET" | "POST" | "PATCH" | "DELETE"; body?: unknown } = {}): Promise<T> {
  const response = await fetch(`/api/admin/access?area=${path}`, {
    method: init.method ?? "GET", cache: "no-store",
    headers: init.body === undefined ? undefined : { "Content-Type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const body = await response.json().catch(() => null) as (T & { error?: { message?: string } }) | null;
  if (!response.ok || !body) throw new Error(body?.error?.message ?? `Request failed (${response.status})`);
  return body;
}

export const roleLabel = (role: Pick<RoleDTO, "name">) => role.name;
export const timeLabel = (iso: string | null) => iso
  ? new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Almaty", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })
  : "Never";
