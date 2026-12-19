// frontend/js/api.js
// Comunicación con el backend (SOLO saldos y precios).
// REGLA: nunca se envía al backend la frase, el PIN ni claves privadas.

import { API_URL } from "./config.js";
import { MODS as CHAINS } from "./chains/registry.js";

const TIMEOUT_MS = 8000;
const PRICE_CACHE_MS = 60 * 1000;


// ---------- Petición con tiempo máximo ----------
async function request(path) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${API_URL}${path}`, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`Backend respondió ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// ---------- Saldos ----------
// Devuelve { SOL: 1.2, USDT: 10, ST: null }  (null = no disponible)
// Primero intenta el backend; si falla, consulta la red directamente.
export async function getBalances(chain, address) {
  const mod = CHAINS[chain];
  if (!mod) throw new Error(`Red no soportada: ${chain}`);
  if (!mod.isValidAddress(address)) throw new Error("Dirección inválida");

  try {
    const data = await request(
      `/api/balances/${encodeURIComponent(chain)}/${encodeURIComponent(address)}`
    );
    if (data && typeof data === "object" && data.balances) {
      return { ...data.balances, _source: "backend" };
    }
    throw new Error("Respuesta inesperada");
  } catch (_) {
    const direct = await mod.getBalances(address);
    return { ...direct, _source: "direct" };
  }
}

// ---------- Precios ----------
// Devuelve { SOL: 150, TRX: 0.25, USDT: 1, ST: null }  (en USD)
let priceCache = { at: 0, data: null };

export async function getPrices(force = false) {
  const fresh = Date.now() - priceCache.at < PRICE_CACHE_MS;
  if (!force && fresh && priceCache.data) return priceCache.data;

  try {
    const data = await request("/api/prices");
    if (!data || typeof data.prices !== "object") throw new Error("Respuesta inesperada");

    // Solo aceptamos números positivos; cualquier otra cosa pasa a null
    const clean = {};
    for (const [sym, val] of Object.entries(data.prices)) {
      clean[sym] = typeof val === "number" && isFinite(val) && val > 0 ? val : null;
    }
    priceCache = { at: Date.now(), data: clean };
    return clean;
  } catch (_) {
    // Sin precios: devolvemos lo último que tengamos (aunque esté viejo) o vacío.
    return priceCache.data || {};
  }
}

// ---------- Utilidad: valor total en USD ----------
// balances: { SOL: 1.2, USDT: 10 }  prices: { SOL: 150, USDT: 1 }
export function totalUsd(balances, prices) {
  let total = 0;
  for (const [sym, amount] of Object.entries(balances)) {
    if (sym.startsWith("_")) continue;
    const p = prices[sym];
    if (typeof amount === "number" && typeof p === "number") total += amount * p;
  }
  return total;
}

// ---------- ¿Está vivo el backend? ----------
export async function backendOnline() {
  try {
    await request("/api/health");
    return true;
  } catch (_) {
    return false;
  }
}