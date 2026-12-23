// frontend/js/app.js
// Router, estado global y arranque de la wallet.

import { hasVault } from "./crypto/vault.js";
import { startAutoLock, isUnlocked, getPhrase } from "./crypto/pin.js";
import { MODS } from "./chains/registry.js";
import { IS_TESTNET } from "./config.js";
import "./install.js"; // guarda el aviso de instalacion del navegador desde el arranque

// ---------- Estado (solo datos públicos; NUNCA la frase ni claves) ----------
export const state = { addresses: null };

// ---------- Crear elementos del DOM de forma SEGURA ----------
// Usa textContent, nunca innerHTML: así un texto raro no puede ejecutar código.
// h("button", { class: "btn", onclick: fn }, "Enviar")
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, val] of Object.entries(props || {})) {
    if (val === null || val === undefined || val === false) continue;
    if (key === "class") el.className = val;
    else if (key.startsWith("on") && typeof val === "function") {
      el.addEventListener(key.slice(2).toLowerCase(), val);
    } else el.setAttribute(key, val === true ? "" : String(val));
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

// ---------- Aviso breve en pantalla ----------
export function toast(message, ms = 2500) {
  const t = h("div", { class: "toast", role: "status" }, message);
  document.body.append(t);
  setTimeout(() => t.remove(), ms);
}

// ---------- Pantallas ----------
const VIEWS = {
  welcome: "welcome",
  seed: "seed",
  pin: "pin-screen",
  home: "home",
  send: "send",
  receive: "receive",
  history: "history",
};
const PROTECTED = new Set(["home", "send", "receive", "history"]);

let root = null;
let current = null;

// navigate("home")  |  navigate("send", { chain: "solana" })
export async function navigate(name, params = {}) {
  if (!VIEWS[name]) throw new Error(`Pantalla desconocida: ${name}`);

  // Pantallas protegidas: si la wallet está bloqueada, pedir el PIN primero
  if (PROTECTED.has(name) && !isUnlocked()) {
    return navigate("pin", { next: name, nextParams: params });
  }

  current = name;
  root.replaceChildren(); // limpiar la pantalla anterior
  window.scrollTo(0, 0);

  try {
    const view = await import(`./views/${VIEWS[name]}.js`);
    await view.render(root, params);
  } catch (e) {
    console.error(e);
    root.replaceChildren(
      h("div", { class: "error-box" },
      h("p", { class: "legal-note" }, String((e && e.message) || e)), 
      h("button", { class: "btn", onclick: () => navigate("home") }, "Volver al inicio")
      )
    );
  }
}

export function currentView() {
  return current;
}

// ---------- Direcciones (se calculan al desbloquear) ----------
// Las pantallas de PIN y de crear wallet llaman a esto cuando la sesión ya está abierta.
export async function loadAddresses() {
  const phrase = getPhrase();
  const addrs = {};
  for (const [id, mod] of Object.entries(MODS)) addrs[id] = await mod.getAddress(phrase);
  state.addresses = addrs;
  return state.addresses;
}

// ---------- Bloqueo automático ----------
function onAutoLock() {
  state.addresses = null; // lo borramos también al bloquear
  navigate("pin", { next: "home" });
}

// ---------- Service worker (para poder instalar la PWA) ----------
async function registerSW() {
  if (!("serviceWorker" in navigator)) return;
  try {
    await navigator.serviceWorker.register("./sw.js");
  } catch (e) {
    console.warn("No se pudo registrar el service worker", e);
  }
}

// ---------- Arranque ----------
async function init() {
  root = document.getElementById("app");
  if (!root) throw new Error('Falta <div id="app"></div> en index.html');

  // Aviso fijo mientras estemos en pruebas, para que nadie use dinero real
  if (IS_TESTNET) {
    document.body.prepend(
      h("div", { class: "testnet-banner" }, "MODO DE PRUEBA: no uses dinero real")
    );
  }

  startAutoLock(onAutoLock);
  registerSW();

  if (await hasVault()) await navigate("pin", { next: "home" });
  else await navigate("welcome");
}

init().catch((e) => {
  console.error(e);
  document.body.append(h("p", {}, "Error al iniciar la wallet."));
});