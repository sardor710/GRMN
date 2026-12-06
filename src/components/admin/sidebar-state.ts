"use client";

// Owner 2026-12-06 (plan M4): the admin side menu can be folded to an icon rail; the choice is remembered in this
// browser. Read through useSyncExternalStore so the server render (expanded) and the client agree on hydration.
import { useSyncExternalStore } from "react";

const KEY = "grmn-admin-sidebar";
const listeners = new Set<() => void>();
/** Used when this browser refuses localStorage (private mode): the choice lasts until the page reloads. */
let memory: boolean | null = null;

function read(): boolean {
  if (memory !== null) return memory;
  try { return window.localStorage.getItem(KEY) === "collapsed"; } catch { return false; }
}
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => { if (event.key === KEY) listener(); };
  window.addEventListener("storage", onStorage);
  return () => { listeners.delete(listener); window.removeEventListener("storage", onStorage); };
}

export function setSidebarCollapsed(collapsed: boolean): void {
  try { window.localStorage.setItem(KEY, collapsed ? "collapsed" : "expanded"); memory = null; } catch { memory = collapsed; }
  for (const listener of listeners) listener();
}

export function useSidebarCollapsed(): boolean {
  return useSyncExternalStore(subscribe, read, () => false);
}
