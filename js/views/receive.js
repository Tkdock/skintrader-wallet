// frontend/js/views/receive.js
// Mostrar la dirección para recibir, con QR y avisos de red.

import { h, navigate, state, toast } from "../app.js";
import { NET, TOK, IS_TESTNET } from "../config.js";
import { CHAINS, NATIVE, LABEL, ICON } from "../chains/meta.js";

// Avisos específicos de cada red
function chainWarnings(chain) {
  const tokens = [NATIVE[chain], ...Object.keys(TOK[chain])].join(", ");
  const common = [`En esta dirección solo envíes: ${tokens}.`];

    if (chain === "bnb") {
    return [
      ...common,
      "El USDT debe ser de la red BNB Chain (BEP-20). Si lo mandas por otra red, se pierde.",
      "Esta dirección 0x... es la misma que la de Ethereum, pero son redes distintas: envía solo por BNB Chain.",
    ];
  }
  if (chain === "ethereum") {
    return [
      ...common,
      "El USDT debe ser de la red Ethereum (ERC-20). Si lo mandas por otra red, se pierde.",
      "Esta dirección 0x... es la misma que la de BNB Chain, pero son redes distintas: envía solo por Ethereum.",
    ];
  }
  if (chain === "bitcoin") {
    return [
      ...common,
      "Es una dirección Bitcoin moderna (empieza con bc1q; en pruebas, con tb1q). Si la otra wallet no la acepta, usa una que soporte SegWit nativo.",
      "Un depósito de Bitcoin tarda en confirmarse; verás el saldo cuando la red lo confirme.",
    ];
  }
  if (chain === "tron") {
    return [
      ...common,
      "El USDT debe ser de la red TRON (TRC-20). Si lo mandas por otra red, se pierde.",
      "Una dirección nueva de Tron se activa al recibir su primer depósito. Es normal que aparezca vacía hasta entonces.",
    ];
  }
  return [
    ...common,
    "El USDT debe ser de la red SOLANA. Si lo mandas por otra red, se pierde.",
    "Para recibir un token por primera vez, quien lo envía crea tu cuenta de ese token automáticamente.",
  ];
}

// ---------- QR (opcional) ----------
// Funciona solo si cargaste vendor/qrcode.js (librería "qrcode-generator").
// Sin ella, la pantalla sigue funcionando, solo que sin el QR.
function drawQR(text) {
  const lib = globalThis.qrcode;
  if (typeof lib !== "function") return null;

  try {
    const qr = lib(0, "M"); // tamaño automático, corrección media
    qr.addData(text);
    qr.make();

    const n = qr.getModuleCount();
    const cell = 6;
    const margin = 4 * cell; // zona blanca alrededor (necesaria para que se lea)
    const size = n * cell + margin * 2;

    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    canvas.className = "qr-canvas";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", "Código QR de la dirección");

    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = "#000000";
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (qr.isDark(r, c)) ctx.fillRect(margin + c * cell, margin + r * cell, cell, cell);
      }
    }
    return canvas;
  } catch (_) {
    return null;
  }
}

export async function render(root, params = {}) {
  if (!state.addresses) return navigate("pin", { next: "receive", nextParams: params });

  let chain = CHAINS.includes(params.chain) ? params.chain : "solana";

  function paint() {
    const address = state.addresses[chain];
    const qr = drawQR(address);

    // ---------- Selector de red ----------
    const tabs = CHAINS.map((c) =>
      h("button", {
        class: "btn btn-small" + (c === chain ? " btn-primary" : " btn-secondary"),
        type: "button",
        "aria-pressed": c === chain ? "true" : "false",
        onclick: () => { chain = c; paint(); },
      }, h("img", { class: "tab-ico", src: `./icons/${ICON[c]}.png`, alt: LABEL[c], title: LABEL[c] }))
        );

    // ---------- Copiar ----------
    async function copy() {
      try {
        await navigator.clipboard.writeText(address);
        toast("Dirección copiada");
      } catch (_) {
        toast("No se pudo copiar. Mantén pulsada la dirección para copiarla.");
      }
    }

    root.replaceChildren(
      h("main", { class: "screen receive" },
        h("header", { class: "screen-head" },
          h("button", { class: "btn btn-link", type: "button", onclick: () => navigate("home") }, "← Volver"),
          h("h1", {}, "Recibir")
        ),

        h("div", { class: "tab-row", role: "group", "aria-label": "Red" }, ...tabs),

        IS_TESTNET
          ? h("p", { class: "warning" },
              "Modo de prueba: esta dirección es solo para redes de prueba. No envíes dinero real.")
          : null,

        h("p", { class: "receive-network" }, `Red: ${LABEL[chain]}`),

        qr
          ? h("div", { class: "qr-box" }, qr)
          : h("p", { class: "legal-note" },
              "QR no disponible (falta vendor/qrcode.js). Puedes copiar la dirección."),

        // Dirección completa, seleccionable y legible
        h("p", { class: "address-full", "aria-label": "Tu dirección" }, address),

        h("button", { class: "btn btn-primary", type: "button", onclick: copy }, "Copiar dirección"),

        h("ul", { class: "seed-rules" },
          ...chainWarnings(chain).map((t) => h("li", {}, t))
        ),

        h("p", { class: "legal-note" },
          "Comprueba siempre los primeros y últimos caracteres de la dirección " +
          "antes de enviar fondos desde otra wallet.")
      )
    );
  }

  paint();
}