// Access Control seed (plan docs/plans/2026-12-16-access-control-roles-users-xl.md, M4): creates the owner's reviewed roles and
// staff accounts on a store that already has staff. Safe to repeat: a role or an email that already exists is left untouched
// (so roles edited in Access Control are never reset). A generated password per new account is written only to a new private file
// (mode 0600), never to stdout. Each person enrolls TOTP MFA at first sign-in.
//   DATABASE_URL=… node --conditions=react-server scripts/ops/access-seed.ts <config.json> --output <new private file>
import { randomBytes, randomUUID } from "node:crypto";
import { readFile, unlink, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { hashPassword } from "better-auth/crypto";
import { z } from "zod";
import type { DatabaseHandle } from "../../src/server/db/client.ts";
import { createDatabase } from "../../src/server/db/client.ts";
import { parseServerEnv } from "../../src/server/config/env.ts";
import { allPermissions } from "../../src/server/auth/bootstrap.ts";

const schema = z.strictObject({
  emailDomain: z.string().regex(/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/),
  roles: z.array(z.strictObject({ name: z.string().trim().min(1).max(60), description: z.string().trim().max(300), permissions: z.array(z.enum(allPermissions)).min(1) })).min(1).max(20),
  accounts: z.array(z.strictObject({ role: z.string(), name: z.string().trim().min(1).max(200), login: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/) })).min(1).max(20),
}).refine(c => new Set(c.roles.map(r => r.name.toLowerCase())).size === c.roles.length, "role names must be unique")
  .refine(c => c.accounts.every(a => c.roles.some(r => r.name === a.role)), "every account needs a defined role")
  .refine(c => new Set(c.accounts.map(a => a.login)).size === c.accounts.length, "logins must be unique");

const slugify = (name: string) => { const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 34); return /^[a-z]/.test(slug) ? slug : `r_${slug}`; };
export interface SeededAccount { name: string; email: string; role: string; roleCode: string; password: string }

export async function seedAccess(database: DatabaseHandle, input: unknown): Promise<{ accounts: SeededAccount[]; skipped: string[] }> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new Error("Invalid access configuration: " + parsed.error.issues.map(i => i.message).join("; "));
  const config = parsed.data, accounts: SeededAccount[] = [], skipped: string[] = [];
  const prepared = await Promise.all(config.accounts.map(async account => {
    const password = randomBytes(24).toString("base64url");
    return { ...account, email: `${account.login}@${config.emailDomain}`, password, hash: await hashPassword(password) };
  }));
  const client = await database.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('grmn-access-control'))");
    const codes = new Map<string, string>();
    const audit = (action: string, targetType: "user" | "role", targetId: string, changes: object) => client.query("INSERT INTO audit_events(id,legacy_actor_label,action,target_type,target_id,dedupe_key,redacted_changes) VALUES($1,'ops:access-seed',$2,$3,$4,$5,$6)", [randomUUID(), action, targetType, targetId, `${action}:${randomUUID()}`, JSON.stringify(changes)]);
    for (const role of config.roles) {
      // A role that already exists (by code or display name) is reused untouched; a locked system role is never a match.
      const existing = (await client.query<{ code: string; is_system: boolean }>("SELECT code,is_system FROM roles WHERE code=$1 OR lower(name)=lower($2)", [slugify(role.name), role.name])).rows[0];
      if (existing?.is_system) throw new Error(`Invalid access configuration: role "${role.name}" collides with a system role`);
      if (existing) { codes.set(role.name, existing.code); continue; }
      const code = slugify(role.name); codes.set(role.name, code);
      const id = randomUUID();
      await client.query("INSERT INTO roles(id,code,name,description,is_system) VALUES($1,$2,$3,$4,false)", [id, code, role.name, role.description]);
      await client.query("INSERT INTO role_permissions(role_id,permission_id) SELECT $1,id FROM permissions WHERE code=ANY($2::text[])", [id, role.permissions]);
      await audit("access.seeded", "role", id, { code, permissions: role.permissions });
    }
    for (const account of prepared) {
      const roleCode = codes.get(account.role)!, id = randomUUID();
      const inserted = await client.query("INSERT INTO users(id,name,email) VALUES($1,$2,$3) ON CONFLICT(email) DO NOTHING", [id, account.name, account.email]);
      if (!inserted.rowCount) { skipped.push(account.email); continue; }
      await client.query("INSERT INTO auth_accounts(id,user_id,account_id,provider_id,password) VALUES($1,$2,$2::uuid::text,'credential',$3)", [randomUUID(), id, account.hash]);
      await client.query("INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code=$2", [id, roleCode]);
      await audit("access.seeded", "user", id, { role: roleCode });
      accounts.push({ name: account.name, email: account.email, role: account.role, roleCode, password: account.password });
    }
    await client.query("COMMIT");
    return { accounts, skipped };
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2), handle = createDatabase(parseServerEnv({ ...process.env, DATABASE_POOL_MAX: "1" }));
  let reserved: string | null = null;
  try {
    if (args.length !== 3 || args[1] !== "--output") throw new Error("Invalid access configuration: pass <config.json> --output <new private file>");
    const output = resolve(args[2]);
    await writeFile(output, "", { flag: "wx", mode: 0o600 }); // reserve first: never overwrite an existing credential file
    reserved = output;
    const result = await seedAccess(handle, JSON.parse(await readFile(args[0], "utf8")));
    await writeFile(output, JSON.stringify({ createdAt: new Date().toISOString(), note: "Hand each password to its person privately." + (process.env.STAFF_MFA_REQUIRED === "0" ? "" : " Each must enroll MFA (authenticator app) at first sign-in on /admin/login.") + " Delete this file after handover.", accounts: result.accounts.map(({ role, name, email, password }) => ({ role, name, email, password })) }, null, 2) + "\n", { mode: 0o600 });
    process.stdout.write(JSON.stringify({ created: result.accounts.map(({ role, email }) => ({ role, email })), skipped: result.skipped, credentials: output }) + "\n");
  } catch (error) {
    if (reserved) await unlink(reserved).catch(() => undefined); // never leave an empty credentials file behind
    process.stderr.write((error instanceof Error && /^Invalid access configuration/.test(error.message) ? error.message : (error as NodeJS.ErrnoException)?.code === "EEXIST" ? "The output file already exists; choose a new path" : "Access seed failed") + "\n");
    process.exitCode = 1;
  } finally { await handle.close(); }
}
