"use client";

// Previous suppliers, for quick reuse on the maintenance approval and the
// expense invoice forms. The API stores a supplier on each approved request
// (`supplier: {name, address, lat, lng}`) but has no suppliers list yet
// (backend ask), so the ones used before are remembered in this browser only
// (localStorage). When the backend ships GET /suppliers this file is the one
// place to swap.

import { useSyncExternalStore } from "react";

export type Supplier = {
  name: string;
  /** Where the supplier is (free text), when known. */
  address?: string;
  /** Map location, when known (always both or neither). */
  lat?: number;
  lng?: number;
};

/** Older saved entries used `location` (text) and `map` (link or "lat,lng"). */
type Stored = Supplier & { location?: string; map?: string };

function upgrade(s: Stored): Supplier {
  const p = s.lat == null || s.lng == null ? (s.map ? parseLatLng(s.map) : null) : { lat: s.lat, lng: s.lng };
  return { name: s.name, address: s.address ?? s.location, ...(p ? { lat: p.lat, lng: p.lng } : {}) };
}

const KEY = "tareg.suppliers";
const MAX = 30;
const EMPTY: Supplier[] = [];

let cache: Supplier[] | null = null;
const listeners = new Set<() => void>();

function read(): Supplier[] {
  if (cache) return cache;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    cache = Array.isArray(raw) ? raw.filter((s): s is Stored => typeof s?.name === "string" && s.name.trim().length > 0).map(upgrade) : [];
  } catch {
    cache = [];
  }
  return cache;
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Puts the supplier first (case-insensitive by name), keeping what was known about it. */
export function rememberSupplier(s: Supplier) {
  const name = s.name.trim();
  if (!name) return;
  const list = read();
  const old = list.find((x) => x.name.toLowerCase() === name.toLowerCase());
  const point = s.lat != null && s.lng != null ? { lat: s.lat, lng: s.lng } : old?.lat != null && old?.lng != null ? { lat: old.lat, lng: old.lng } : null;
  const merged: Supplier = { name, address: s.address?.trim() || old?.address, ...(point ?? {}) };
  cache = [merged, ...list.filter((x) => x !== old)].slice(0, MAX);
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    // Blocked storage: the list just won't survive a reload.
  }
  listeners.forEach((l) => l());
}

export function useSuppliers() {
  const list = useSyncExternalStore(subscribe, read, () => EMPTY);
  return { suppliers: list, remember: rememberSupplier };
}

/** Coordinates from "24.71, 46.67" or a Google Maps link (…@24.71,46.67… or …q=24.71,46.67…). */
export function parseLatLng(input: string): { lat: number; lng: number } | null {
  const m = input.match(/(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

/** Google Maps for a point. */
export const pointHref = (lat: number, lng: number) => `https://www.google.com/maps?q=${lat},${lng}`;
