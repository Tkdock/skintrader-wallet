// frontend/js/crypto/vault.js
// Guarda la frase semilla CIFRADA con el PIN.
// Cifrado: AES-256-GCM. Clave derivada del PIN con PBKDF2-SHA256.

import { SECURITY } from "../config.js";

const DB_NAME = "stwallet";
const STORE = "vault";
const MAIN = "main";
const enc = new TextEncoder();
const dec = new TextDecoder();

// ---------- IndexedDB ----------
function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbOp(mode, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => { db.close(); resolve(req.result); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

const dbGet = (slot) => dbOp("readonly", (s) => s.get(slot));
const dbPut = (slot, val) => dbOp("readwrite", (s) => s.put(val, slot));
const dbDelete = (slot) => dbOp("readwrite", (s) => s.delete(slot));

// ---------- Clave a partir del PIN ----------
async function deriveKey(pin, salt, iterations) {
  const base = await crypto.subtle.importKey(
    "raw", enc.encode(pin), "PBKDF2", false, ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false, // clave no exportable
    ["encrypt", "decrypt"]
  );
}

// ---------- API pública ----------
export async function hasVault(slot = MAIN) {
  return !!(await dbGet(slot));
}

export async function createVault(phrase, pin, slot = MAIN) {
  if (typeof pin !== "string" || pin.length < SECURITY.pinLength) {
    throw new Error(`El PIN debe tener al menos ${SECURITY.pinLength} caracteres`);
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const iterations = SECURITY.pbkdf2Iterations;

  const key = await deriveKey(pin, salt, iterations);
  const data = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(phrase))
  );

  await dbPut(slot, { v: 1, salt, iv, data, iterations });

  // Pedir al navegador que no borre estos datos solo
  try { await navigator.storage?.persist?.(); } catch (_) {}
}

// Devuelve la frase. Si el PIN es incorrecto lanza "PIN incorrecto".
export async function unlockVault(pin, slot = MAIN) {
  const rec = await dbGet(slot);
  if (!rec) throw new Error("No hay wallet guardada");

  const key = await deriveKey(pin, rec.salt, rec.iterations);
  try {
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: rec.iv }, key, rec.data
    );
    return dec.decode(plain);
  } catch (_) {
    throw new Error("PIN incorrecto");
  }
}

export async function changePin(oldPin, newPin, slot = MAIN) {
  const phrase = await unlockVault(oldPin, slot);
  await createVault(phrase, newPin, slot);
}

export async function deleteVault(slot = MAIN) {
  await dbDelete(slot);
}

// ---------- Prueba rápida (usa un espacio aparte, no toca tu wallet) ----------
export async function selfTest() {
  const slot = "test";
  const phrase = "abandon ".repeat(11) + "about";
  await createVault(phrase, "123456", slot);
  const back = await unlockVault("123456", slot);
  let wrongRejected = false;
  try { await unlockVault("000000", slot); } catch { wrongRejected = true; }
  await deleteVault(slot);
  return back === phrase && wrongRejected;
}