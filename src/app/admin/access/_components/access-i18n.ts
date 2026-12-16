"use client";

import { useTranslations } from "next-intl";
import type { PermissionArea, PermissionEntry } from "@/lib/access/permission-catalog";
import type { RoleDTO } from "./access-api";

// The Access Control API answers in English. These are its fixed messages (access-service.ts, access-runtime.ts,
// principal.ts, admin-service.ts) mapped to message keys; anything not listed is shown as the server sent it.
const SERVER_ERRORS: Readonly<Record<string, string>> = {
  "Invalid or unknown input fields": "invalidInput",
  "Sign in is required": "signInRequired",
  "Staff MFA verification is required": "mfaRequired",
  "Fresh MFA verification is required": "freshMfaRequired",
  "Staff access is required": "staffAccessRequired",
  "Super admin access is required": "superAdminRequired",
  "Permission is required": "permissionRequired",
  "Invalid request origin": "invalidOrigin",
  "Method not allowed": "methodNotAllowed",
  "Access Control is not available": "unavailable",
  "You cannot grant access you do not hold": "grantAccess",
  "You cannot change your own account here": "ownAccount",
  "That email cannot be used for a staff account": "emailUnavailable",
  "The last active super admin cannot be disabled or demoted": "lastSuperAdminDisable",
  "A suspended account cannot be enabled here": "suspendedEnable",
  "This account has no password sign-in to reset": "noPasswordSignIn",
  "A role with that name already exists": "roleNameExists",
  "System roles are locked": "systemRoleLocked",
  "You cannot edit your own role": "ownRole",
  "You cannot edit a role with access you do not hold": "editStrongerRole",
  "Adding access to a role in use also needs permission to manage staff": "addAccessNeedsStaff",
  "The last active super admin cannot be deleted": "lastSuperAdminDelete",
  "This person has recorded activity and cannot be deleted. Disable the account instead.": "hasActivity",
  "Move its users to another role first": "moveUsersFirst",
  "You cannot delete a role with access you do not hold": "deleteStrongerRole",
  "Role was not found": "roleNotFound",
  "Staff member was not found": "staffNotFound",
  "JSON input is required": "jsonRequired",
  "Input is too large": "inputTooLarge",
  "Invalid JSON input": "invalidJson",
};
const REQUEST_FAILED = /^Request failed \((\d+)\)$/;

// bootstrap.ts seeds these names; a stored name that still equals its seed is shown in the admin language.
const SEED_NAMES: Readonly<Record<string, string>> = {
  super_admin: "Super Admin", owner: "Owner", product_manager: "Product Manager", editor: "Editor", support: "Support",
  store_manager: "Store Manager", order_manager: "Order Manager", marketing: "Marketing", accountant: "Accountant",
};

/** Translated text for the Access Control screens. Every lookup falls back to the stored or English text. */
export function useAccessText() {
  const t = useTranslations("access");
  return {
    /** A server or network error in the admin language (the raw message when it is not a known one). */
    error(failure: unknown): string {
      const message = failure instanceof Error ? failure.message : String(failure);
      const key = SERVER_ERRORS[message];
      if (key && t.has(`errors.${key}`)) return t(`errors.${key}`);
      const status = REQUEST_FAILED.exec(message)?.[1];
      return status ? t("errors.requestFailed", { status }) : message;
    },
    roleName(role: Pick<RoleDTO, "code" | "name">): string {
      return SEED_NAMES[role.code] === role.name && t.has(`systemRoles.${role.code}.name`) ? t(`systemRoles.${role.code}.name`) : role.name;
    },
    areaLabel(area: PermissionArea): string {
      return t.has(`permissionAreas.${area.area}`) ? t(`permissionAreas.${area.area}`) : area.label;
    },
    permissionLabel(entry: PermissionEntry): string {
      return t.has(`permissions.${entry.code}.label`) ? t(`permissions.${entry.code}.label`) : entry.label;
    },
    permissionDescription(entry: PermissionEntry): string {
      return t.has(`permissions.${entry.code}.description`) ? t(`permissions.${entry.code}.description`) : entry.description;
    },
  };
}

