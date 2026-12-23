// frontend/js/history.js
// Historial de envíos. Se guarda SOLO en este dispositivo.
// Guarda datos públicos (red, monto, destino, id de la transacción).
// Nunca guarda la frase, el PIN ni claves.

import { IS_TESTNET } from "./config.js";

const KEY = "stw-history-v1";
const MAX = 200; // los más antiguos se descartan

function isValid(e) {
  return !!e && typeof e === "object"
    && typeof e.chain === "string"
    && typeof e.symbol === "string"
    && typeof e.amount === "string"
    && typeof e.to === "string"
    && typeof e.time === "number"
    && Array.isArray(e.txids)
    && e.txids.length > 0
    && e.txids.every((t) => typeof t === "string");
}

// Todos los envíos guardados, del más nuevo al más antiguo.
export function loadHistory() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(list) ? list.filter(isValid) : [];
  } catch (_) {
    return [];
  }
}

// Anota un envío. Si no se puede guardar, no pasa nada: el envío ya salió.
export function addEntry({ chain, symbol, amount, to, txids, fee = "", note = "" }) {
  try {
    if (!Array.isArray(txids) || txids.length === 0) return;
    const list = loadHistory();
    list.unshift({
      time: Date.now(),
      testnet: IS_TESTNET,
      chain: String(chain),
      symbol: String(symbol),
      amount: String(amount),
      to: String(to),
      txids: txids.map(String),
      fee: String(fee),
      note: String(note),
    });
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
  } catch (_) { /* nada */ }
}

export function clearHistory() {
  try { localStorage.removeItem(KEY); } catch (_) { /* nada */ }
}