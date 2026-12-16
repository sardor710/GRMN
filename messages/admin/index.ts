// Plan 2026-12-06 M2: admin messages, one file per section per locale, so parallel work never edits the same JSON.
// A new section: add its three files here and to ADMIN_SECTIONS (tests/unit/admin-i18n.test.mjs checks both).

import enCommon from "./en/common.json" with { type: "json" };
import enProducts from "./en/products.json" with { type: "json" };
import enOrders from "./en/orders.json" with { type: "json" };
import enClients from "./en/clients.json" with { type: "json" };
import enStaff from "./en/staff.json" with { type: "json" };
import enHomepage from "./en/homepage.json" with { type: "json" };
import enBanners from "./en/banners.json" with { type: "json" };
import enBlog from "./en/blog.json" with { type: "json" };
import enSeo from "./en/seo.json" with { type: "json" };
import enDashboard from "./en/dashboard.json" with { type: "json" };
import enTraffic from "./en/traffic.json" with { type: "json" };
import enDiscounts from "./en/discounts.json" with { type: "json" };
import enSettings from "./en/settings.json" with { type: "json" };
import enCategories from "./en/categories.json" with { type: "json" };
import enAccess from "./en/access.json" with { type: "json" };
import enLogs from "./en/logs.json" with { type: "json" };
import enFooter from "./en/footer.json" with { type: "json" };
import enPreview from "./en/preview.json" with { type: "json" };
import ruCommon from "./ru/common.json" with { type: "json" };
import ruProducts from "./ru/products.json" with { type: "json" };
import ruOrders from "./ru/orders.json" with { type: "json" };
import ruClients from "./ru/clients.json" with { type: "json" };
import ruStaff from "./ru/staff.json" with { type: "json" };
import ruHomepage from "./ru/homepage.json" with { type: "json" };
import ruBanners from "./ru/banners.json" with { type: "json" };
import ruBlog from "./ru/blog.json" with { type: "json" };
import ruSeo from "./ru/seo.json" with { type: "json" };
import ruDashboard from "./ru/dashboard.json" with { type: "json" };
import ruTraffic from "./ru/traffic.json" with { type: "json" };
import ruDiscounts from "./ru/discounts.json" with { type: "json" };
import ruSettings from "./ru/settings.json" with { type: "json" };
import ruCategories from "./ru/categories.json" with { type: "json" };
import ruAccess from "./ru/access.json" with { type: "json" };
import ruLogs from "./ru/logs.json" with { type: "json" };
import ruFooter from "./ru/footer.json" with { type: "json" };
import ruPreview from "./ru/preview.json" with { type: "json" };
import kkCommon from "./kk/common.json" with { type: "json" };
import kkProducts from "./kk/products.json" with { type: "json" };
import kkOrders from "./kk/orders.json" with { type: "json" };
import kkClients from "./kk/clients.json" with { type: "json" };
import kkStaff from "./kk/staff.json" with { type: "json" };
import kkHomepage from "./kk/homepage.json" with { type: "json" };
import kkBanners from "./kk/banners.json" with { type: "json" };
import kkBlog from "./kk/blog.json" with { type: "json" };
import kkSeo from "./kk/seo.json" with { type: "json" };
import kkDashboard from "./kk/dashboard.json" with { type: "json" };
import kkTraffic from "./kk/traffic.json" with { type: "json" };
import kkDiscounts from "./kk/discounts.json" with { type: "json" };
import kkSettings from "./kk/settings.json" with { type: "json" };
import kkCategories from "./kk/categories.json" with { type: "json" };
import kkAccess from "./kk/access.json" with { type: "json" };
import kkLogs from "./kk/logs.json" with { type: "json" };
import kkFooter from "./kk/footer.json" with { type: "json" };
import kkPreview from "./kk/preview.json" with { type: "json" };

export const ADMIN_SECTIONS = ["common", "products", "orders", "clients", "staff", "homepage", "banners", "blog", "seo", "dashboard", "traffic", "discounts", "settings", "categories", "access", "logs", "footer", "preview"] as const;
export type AdminSection = (typeof ADMIN_SECTIONS)[number];

export const adminCatalogs = {
  en: { common: enCommon, products: enProducts, orders: enOrders, clients: enClients, staff: enStaff, homepage: enHomepage, banners: enBanners, blog: enBlog, seo: enSeo, dashboard: enDashboard, traffic: enTraffic, discounts: enDiscounts, settings: enSettings, categories: enCategories, access: enAccess, logs: enLogs, footer: enFooter, preview: enPreview },
  ru: { common: ruCommon, products: ruProducts, orders: ruOrders, clients: ruClients, staff: ruStaff, homepage: ruHomepage, banners: ruBanners, blog: ruBlog, seo: ruSeo, dashboard: ruDashboard, traffic: ruTraffic, discounts: ruDiscounts, settings: ruSettings, categories: ruCategories, access: ruAccess, logs: ruLogs, footer: ruFooter, preview: ruPreview },
  kk: { common: kkCommon, products: kkProducts, orders: kkOrders, clients: kkClients, staff: kkStaff, homepage: kkHomepage, banners: kkBanners, blog: kkBlog, seo: kkSeo, dashboard: kkDashboard, traffic: kkTraffic, discounts: kkDiscounts, settings: kkSettings, categories: kkCategories, access: kkAccess, logs: kkLogs, footer: kkFooter, preview: kkPreview },
};
