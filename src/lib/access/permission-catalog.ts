import type { Permission } from "../../server/context.ts";

export interface PermissionEntry { code: Permission; label: string; description: string }
export interface PermissionArea { area: string; label: string; permissions: readonly PermissionEntry[] }

/** Permissions grouped by what they unlock, in the order the role editor shows them. Every code appears exactly once.
 *  The text here is the English fallback; the admin screens show messages/admin/<locale>/access.json (permissions.<code>, permissionAreas.<area>). */
export const permissionAreas: readonly PermissionArea[] = [
  { area: "catalog", label: "Catalog", permissions: [
    { code: "catalog:read", label: "View catalog", description: "Open products, categories and discounts, and read catalog data." },
    { code: "catalog:write", label: "Edit catalog", description: "Create and change products, variants and categories; import from garmin.com." },
    { code: "inventory:write", label: "Adjust stock", description: "Change stock levels and reservations." },
    { code: "discounts:write", label: "Edit discounts", description: "Create and change promotions and discount rules." },
  ] },
  { area: "content", label: "Content", permissions: [
    { code: "content:write", label: "Edit content", description: "Homepage, banners, blog, footer and info pages, SEO sources and campaign links." },
  ] },
  { area: "sales", label: "Sales", permissions: [
    { code: "orders:read", label: "View orders", description: "Open orders and sales reports." },
    { code: "orders:fulfill", label: "Fulfil orders", description: "Move orders through packing, shipping and delivery." },
    { code: "payments:confirm", label: "Confirm payments", description: "Mark manual payments as received. Needs recent MFA." },
    { code: "payments:refund", label: "Refund payments", description: "Issue refunds. Needs recent MFA." },
    { code: "customers:read", label: "View clients", description: "Open client accounts and their activity." },
    { code: "customers:write", label: "Edit clients", description: "Change client records." },
  ] },
  { area: "insight", label: "Insight", permissions: [
    { code: "traffic:read", label: "View traffic", description: "Open the traffic dashboard and campaign link results." },
  ] },
  { area: "system", label: "System", permissions: [
    { code: "settings:write", label: "Store settings", description: "Change store-wide settings. Needs recent MFA." },
    { code: "exports:create", label: "Create exports", description: "Export orders and catalog data. Needs recent MFA." },
  ] },
  { area: "access", label: "Access Control", permissions: [
    { code: "staff:manage", label: "Manage identities", description: "Add staff, change their role, disable them, reset passwords. Needs recent MFA." },
    { code: "roles:manage", label: "Manage roles", description: "Create roles and change what each role may do. Needs recent MFA." },
    { code: "staff:delete", label: "Delete identities", description: "Permanently remove a staff member who has no recorded activity. Needs recent MFA." },
    { code: "roles:delete", label: "Delete roles", description: "Delete a role nobody holds. Needs recent MFA." },
  ] },
];
