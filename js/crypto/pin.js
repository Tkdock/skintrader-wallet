// frontend/js/crypto/pin.js
// Control de intentos, bloqueo temporal y bloqueo por inactividad.

import { SECURITY } from "../config.js";
import { unlockVault } from "./vault.js";

const HIDDEN_LOCK_SECONDS = 30; // bloquear si la app estuvo en segundo plano más de esto
const MAX_LOCK_MINUTES = 24 * 60;

// ---------- Estado de intentos (persistente) ----------
const stateKey = (slot) => `stw_pinstate_${slot}`;
const EMPTY = { fails: 0, lockUntil: 0, locks: 0 };

function readState(slot) {
  try {
    return { ...EMPTY, ...(JSON.parse(localStorage.getItem(stateKey(slot))) || {}) };
  } catch (_) {
    return { ...EMPTY };
  }
}

function writeState(slot, state) {
  try { localStorage.setItem(stateKey(slot), JSON.stringify(state)); } catch (_) {}
}

export function resetAttempts(slot = "main") {
  try { localStorage.removeItem(stateKey(slot)); } catch (_) {}
}

// ---------- Estado de bloqueo ----------
export function getLockStatus(slot = "main") {
  const s = readState(slot);
  const remainingMs = Math.max(0, s.lockUntil - Date.now());
  return {
    locked: remainingMs > 0,
    remainingMs,
    attemptsLeft: Math.max(0, SECURITY.maxPinAttempts - s.fails),
  };
}

// ---------- Sesión en memoria ----------
let session = null; // { phrase }

export function isUnlocked() {
  return session !== null;
}

// Devuelve la frase solo mientras la sesión esté abierta.
// Úsala para derivar las claves y NO la guardes en variables globales.
export function getPhrase() {
  if (!session) throw new Error("Wallet bloqueada");
  return session.phrase;
}

export function lock() {
  session = null;
}

// ---------- Desbloquear con PIN ----------
export async function tryUnlock(pin, slot = "main") {
  const status = getLockStatus(slot);
  if (status.locked) {
    const err = new Error("Demasiados intentos. Espera para volver a probar.");
    err.code = "LOCKED";
    err.remainingMs = status.remainingMs;
    throw err;
  }

  try {
    const phrase = await unlockVault(pin, slot);
    session = { phrase };
    resetAttempts(slot);
    return true;
  } catch (e) {
    if (e.message !== "PIN incorrecto") throw e; // otros errores, tal cual

    const s = readState(slot);
    s.fails += 1;

    if (s.fails >= SECURITY.maxPinAttempts) {
      // El bloqueo se duplica cada vez que se repite
      const minutes = Math.min(
        SECURITY.lockMinutes * 2 ** Math.min(s.locks, 10),
        MAX_LOCK_MINUTES
      );
      s.locks += 1;
      s.fails = 0;
      s.lockUntil = Date.now() + minutes * 60 * 1000;
      writeState(slot, s);
      const err = new Error("PIN incorrecto. Wallet bloqueada temporalmente.");
      err.code = "LOCKED";
      err.remainingMs = minutes * 60 * 1000;
      throw err;
    }

    writeState(slot, s);
    const err = new Error("PIN incorrecto");
    err.code = "WRONG_PIN";
    err.attemptsLeft = SECURITY.maxPinAttempts - s.fails;
    throw err;
  }
}

// ---------- Bloqueo automático ----------
let timer = null;
let hiddenAt = 0;
let onLockCb = null;
const ACTIVITY = ["pointerdown", "keydown", "touchstart", "scroll"];

function doLock() {
  if (!session) return;
  lock();
  if (onLockCb) onLockCb();
}

function resetTimer() {
  clearTimeout(timer);
  if (!session) return;
  timer = setTimeout(doLock, SECURITY.autoLockSeconds * 1000);
}

function onVisibility() {
  if (document.hidden) {
    hiddenAt = Date.now();
  } else if (hiddenAt && Date.now() - hiddenAt > HIDDEN_LOCK_SECONDS * 1000) {
    doLock();
    hiddenAt = 0;
  } else {
    hiddenAt = 0;
  }
}

export function startAutoLock(onLock) {
  onLockCb = onLock;
  ACTIVITY.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));
  document.addEventListener("visibilitychange", onVisibility);
  resetTimer();
}

export function stopAutoLock() {
  clearTimeout(timer);
  ACTIVITY.forEach((ev) => window.removeEventListener(ev, resetTimer));
  document.removeEventListener("visibilitychange", onVisibility);
  onLockCb = null;
}

// ---------- Prueba rápida (espacio aparte, no toca tu wallet) ----------
export async function selfTest() {
  const { createVault, deleteVault } = await import("./vault.js");
  const slot = "test-pin";
  await createVault("abandon ".repeat(11) + "about", "123456", slot);
  resetAttempts(slot);

  // PIN correcto abre la sesión
  const okFirst = await tryUnlock("123456", slot);
  const hasSession = isUnlocked();
  lock();

  // Fallar hasta bloquear
  let locked = false;
  for (let i = 0; i < SECURITY.maxPinAttempts; i++) {
    try { await tryUnlock("000000", slot); }
    catch (e) { if (e.code === "LOCKED") locked = true; }
  }

  // Con el bloqueo activo, hasta el PIN correcto debe rechazarse
  let rejectedWhileLocked = false;
  try { await tryUnlock("123456", slot); }
  catch (e) { rejectedWhileLocked = e.code === "LOCKED"; }

  resetAttempts(slot);
  await deleteVault(slot);
  return okFirst && hasSession && locked && rejectedWhileLocked && !isUnlocked();
}