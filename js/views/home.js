// frontend/js/views/home.js
// Pantalla principal: saldos, valor total, enviar y recibir.

import { h, navigate, state, toast, currentView } from "../app.js";
import { TOK } from "../config.js";
import { CHAINS, NATIVE, LABEL as NETWORK_LABEL } from "../chains/meta.js";
import { getBalances, getPrices, totalUsd } from "../api.js";
import { lock } from "../crypto/pin.js";
import { isInstalled, canPrompt, promptInstall, installSteps } from "../install.js";

const REFRESH_MS = 30 * 1000;

// Qué activos se muestran en cada red (el nativo primero)
const ASSETS = Object.fromEntries(
  CHAINS.map((c) => [c, [NATIVE[c], ...Object.keys(TOK[c])]])
);

// ---------- Formato ----------
function fmtAmount(n) {
  if (n === null || n === undefined) return "—";
  return n.toLocaleString("en-US", { maximumFractionDigits: 6 });
}
function fmtUsd(n) {
  if (n === null || n === undefined) return "—";
  return "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function shortAddr(a) {
  return a.length > 14 ? `${a.slice(0, 6)}…${a.slice(-6)}` : a;
}

export async function render(root) {
  // Si no hay direcciones, algo falló al desbloquear: volver al PIN
  if (!state.addresses) {
    return navigate("pin", { next: "home" });
  }

  let timer = null;
  let loading = false;
 const data = { prices: {}, failed: {} };
  for (const c of CHAINS) { data[c] = null; data.failed[c] = false; }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  // ---------- Elementos que se repintan ----------
  const totalEl = h("p", { class: "total-amount" }, "—");
  const noteEl = h("p", { class: "home-note", role: "status" });
  const refreshBtn = h("button", { class: "btn btn-link", type: "button" }, "Actualizar");
  const lists = Object.fromEntries(
    CHAINS.map((c) => [c, h("ul", { class: "asset-list" })])
  );

  // ---------- Pintar ----------
  function paintChain(chain) {
    const bal = data[chain];
    const rows = ASSETS[chain].map((sym) => {
      const amount = bal ? bal[sym] : null;
      const price = data.prices[sym];
      const usd = typeof amount === "number" && typeof price === "number" ? amount * price : null;
      if (sym === "ST") {
        return h("li", { class: "asset-item asset-soon" },
          h("div", { class: "asset-row" },
            h("span", { class: "asset-icon asset-icon-ST", "aria-hidden": "true" }, "ST"),
            h("span", { class: "asset-main" },
              h("span", { class: "asset-symbol" }, "ST"),
              h("span", { class: "asset-net" }, "Token SkinTrader")
            ),
            h("span", { class: "asset-right" },
              h("span", { class: "soon-badge" }, "Próximamente")
            )
          )
        );
      }
      return h("li", { class: "asset-item" },
        h("button", {
          class: "asset-row", type: "button",
          "aria-label": `Enviar ${sym}`,
          onclick: () => navigate("send", { chain, symbol: sym }),
        },
          h("span", { class: `asset-icon asset-icon-${sym}`, "aria-hidden": "true" },
            sym === "USDT" ? "$" : sym.slice(0, 2)),
          h("span", { class: "asset-main" },
            h("span", { class: "asset-symbol" }, sym),
            h("span", { class: "asset-net" }, NETWORK_LABEL[chain])
          ),
          h("span", { class: "asset-right" },
            h("span", { class: "asset-amount" }, bal ? fmtAmount(amount) : "…"),
            h("span", { class: "asset-usd" }, usd === null ? "" : fmtUsd(usd))
          )
        )
      );
    });
    lists[chain].replaceChildren(...rows);
  }

  function paintAll() {
     for (const c of CHAINS) paintChain(c);

    // Total en USD: solo con lo que se pudo consultar
    let total = 0;
    let any = false;
    for (const chain of CHAINS) {
    if (data[chain]) { total += totalUsd(data[chain], data.prices); any = true; }
    }
    totalEl.textContent = any ? fmtUsd(total) : "—";

    // Avisos honestos sobre la calidad de los datos
    const notes = [];
    if (CHAINS.some((c) => data.failed[c])) {
    notes.push("No se pudieron consultar algunos saldos. Se muestra lo que hay disponible.");
    }
    if (Object.values(data.prices).every((p) => p === null || p === undefined)) {
      notes.push("Sin precios por ahora: el total en USD puede estar incompleto.");
    }
    noteEl.textContent = notes.join(" ");
  }

  // ---------- Cargar datos ----------
  async function load(force = false) {
    if (loading) return;
    loading = true;
    refreshBtn.disabled = true;
    refreshBtn.textContent = "Actualizando…";

    const jobs = CHAINS.map(async (chain) => {
    try {
        data[chain] = await getBalances(chain, state.addresses[chain]);
        data.failed[chain] = false;
      } catch (_) {
        data.failed[chain] = true; // conservamos el dato anterior si lo había
      }
    });

    try {
      const [prices] = await Promise.all([getPrices(force), ...jobs]);
      data.prices = prices || {};
    } catch (_) { /* los fallos ya se anotaron arriba */ }

    // Si el usuario salió de esta pantalla mientras cargaba, no tocar nada
    if (currentView() === "home") paintAll();
    loading = false;
    refreshBtn.disabled = false;
    refreshBtn.textContent = "Actualizar";
  }

  refreshBtn.addEventListener("click", () => load(true));

  // ---------- Copiar dirección (las direcciones son públicas) ----------
  async function copyAddress(chain) {
    try {
      await navigator.clipboard.writeText(state.addresses[chain]);
      toast("Dirección copiada");
    } catch (_) {
      toast("No se pudo copiar. Usa Recibir para verla completa.");
    }
  }

  // ---------- Tarjeta de red ----------
  function chainCard(chain) {
    return h("section", { class: `chain-card chain-${chain}` },
        h("div", { class: "chain-head" },
        h("h2", {}, NETWORK_LABEL[chain]),
        h("button", {
          class: "btn btn-link", type: "button",
          onclick: () => copyAddress(chain),
          "aria-label": `Copiar dirección de ${NETWORK_LABEL[chain]}`,
        }, shortAddr(state.addresses[chain]))
      ),
      lists[chain]
    );
  }

  // ---------- Instalar la app ----------
  // No aparece si la wallet ya está abierta como app instalada
  function installCard() {
    if (isInstalled()) return null;
    const hint = h("p", { class: "install-hint", hidden: true }, installSteps());
    const btn = h("button", { class: "btn btn-secondary install-btn", type: "button" },
      "Instalar app");
    const card = h("section", { class: "install-card" }, btn, hint);
    btn.addEventListener("click", async () => {
      if (canPrompt()) {
        const r = await promptInstall();
        if (r === "accepted") { toast("Instalando..."); card.remove(); }
        return;
      }
      hint.hidden = !hint.hidden; // el navegador no lo permite con un toque: mostrar los pasos
    });
    return card;
  }

  // ---------- Bloquear ----------
  function lockNow() {
    stop();
    lock();
    state.addresses = null;
    navigate("pin", { next: "home" });
  }

  // ---------- Pantalla ----------
  root.replaceChildren(
    h("main", { class: "screen home" },
      h("header", { class: "home-head" },
      h("h1", {}, "SkinTrader Wallet"),
        h("button", { class: "btn btn-link", type: "button", onclick: lockNow }, "Bloquear")
      ),
      h("section", { class: "total-card" },
        h("p", { class: "total-label" }, "Valor total"),
        totalEl,
        refreshBtn,
        noteEl
      ),
           h("div", { class: "quick-actions" },
        h("button", { class: "qa qa-send", type: "button", onclick: () => navigate("send", { chain: "solana", symbol: "SOL" }) },
          h("span", { class: "qa-ico", "aria-hidden": "true" }, "↑"), h("span", {}, "Enviar")),
        h("button", { class: "qa qa-receive", type: "button", onclick: () => navigate("receive", { chain: "solana" }) },
          h("span", { class: "qa-ico", "aria-hidden": "true" }, "↓"), h("span", {}, "Recibir")),
        h("button", { class: "qa qa-history", type: "button", onclick: () => navigate("history") },
          h("span", { class: "qa-ico", "aria-hidden": "true" }, "\u2261"), h("span", {}, "Historial"))  
      ),
      installCard(),
      
   ...CHAINS.map((c) => chainCard(c)),
      h("p", { class: "legal-note" },
        "Los saldos y precios son informativos. Antes de cada envío se comprueba tu saldo en la red.")
    )
  );

  paintAll();
  await load();

  // Refresco automático mientras esta pantalla esté abierta
  timer = setInterval(() => {
    if (currentView() !== "home") { stop(); return; }
    if (!document.hidden) load();
  }, REFRESH_MS);
}