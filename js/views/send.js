// frontend/js/views/send.js
// Enviar: formulario -> revisión -> PIN -> firma -> resultado.

import { h, navigate, state } from "../app.js";
import { NET, TOK, IS_TESTNET } from "../config.js";
import { calcBreakdown, describeBreakdown, fromBaseUnits } from "../fees.js";
import { getPrices } from "../api.js";
import { tryUnlock, getPhrase } from "../crypto/pin.js";
import { MODS } from "../chains/registry.js";
import { addEntry } from "../history.js";
import { CHAINS, NATIVE, NATIVE_DEC, LABEL, ICON } from "../chains/meta.js";

const assetsOf = (chain) => [NATIVE[chain], ...Object.keys(TOK[chain])].filter((s) => s !== "ST"); // ST: próximamente

// Saldo (número) -> unidades enteras. null si no es un número válido.
function balToBase(bal, decimals) {
  if (typeof bal !== "number" || !isFinite(bal) || bal < 0) return null;
  const [w, f = ""] = bal.toFixed(decimals).split(".");
  return BigInt(w + f.padEnd(decimals, "0"));
}

// ---------- Validación y preparación (lanza Error con mensaje para el usuario) ----------
async function prepare(chain, symbol, toRaw, amountStr) {
  const mod = MODS[chain];
  const to = toRaw.trim();
  const from = state.addresses[chain];

  if (!to) throw new Error("Escribe la dirección de destino.");
  if (!mod.isValidAddress(to)) {
    throw new Error(`Esa dirección no es válida en ${LABEL[chain]}.`);
  }
  if (to === from) throw new Error("No puedes enviarte a tu propia dirección.");
  if (!amountStr.trim()) throw new Error("Escribe el monto.");

  // Desglose con la comisión del proyecto (lanza si el monto es inválido)
  const prices = await getPrices().catch(() => ({}));
  const b = calcBreakdown({ chain, symbol, amount: amountStr, priceUsd: prices[symbol] ?? null });

  // Saldo REAL, directo de la red
  let fresh;
  try {
    fresh = await mod.getBalances(from);
  } catch (_) {
    throw new Error("No se pudo comprobar tu saldo en la red. Inténtalo de nuevo.");
  }
  const tokenBal = balToBase(fresh[symbol], b.decimals);
  const nativeBal = balToBase(fresh[NATIVE[chain]], NATIVE_DEC[chain]);
  if (tokenBal === null) {
    throw new Error("No se pudo comprobar tu saldo de ese activo. Inténtalo de nuevo.");
  }
  if (tokenBal < b.totalBase) {
    throw new Error(
      `Saldo insuficiente. Necesitas ${b.total} ${symbol} (monto + comisión) ` +
      `y tienes ${fromBaseUnits(tokenBal, b.decimals)}.`
    );
  }

  // Fee de la red
  let est;
  try {
    est = await mod.estimateNetworkFee({
      symbol, to, from, amountBase: b.amountBase, feeBase: b.feeBase, feeTo: b.recipient,
    });
  } catch (_) {
    throw new Error("No se pudo calcular el fee de la red. Inténtalo de nuevo.");
  }

  const nat = NATIVE[chain];
  const isNative = symbol === nat;
  const needNative = isNative ? b.totalBase + est.nativeBase : est.nativeBase;
  if (nativeBal === null || nativeBal < needNative) {
    throw new Error(
      isNative
        ? `Saldo insuficiente para el monto, la comisión y el fee de la red (${est.text}).`
        : `Necesitas ${nat} para pagar el fee de la red (${est.text}).`
    );
  }

  return { chain, symbol, to, b, est };
}

export async function render(root, params = {}) {
  if (!state.addresses) return navigate("pin", { next: "send", nextParams: params });

  let chain = CHAINS.includes(params.chain) ? params.chain : "solana";
  let symbol = assetsOf(chain).includes(params.symbol) ? params.symbol : NATIVE[chain];
  let sending = false;
  const form = { to: "", amount: "" };

  const backBtn = () =>
    h("button", { class: "btn btn-link", type: "button", onclick: () => navigate("home") }, "← Volver");

  // =====================================================
  //                      1. FORMULARIO
  // =====================================================
  function showForm(errorMsg = "") {
    const chips = assetsOf(chain).map((s) => {
      const chip = h("button", {
        class: "asset-chip" + (s === symbol ? " is-active" : ""),
        type: "button", role: "radio", "aria-checked": s === symbol ? "true" : "false",
      },
        h("span", { class: `asset-icon asset-icon-${s}`, "aria-hidden": "true" }, s === "USDT" ? "$" : s.slice(0, 2)),
        h("span", {}, s)
      );
      chip.addEventListener("click", () => {
        symbol = s;
        for (const c of picker.children) {
          const on = c === chip;
          c.classList.toggle("is-active", on);
          c.setAttribute("aria-checked", on ? "true" : "false");
        }
      });
      return chip;
    });
    const picker = h("div", { class: "asset-picker", role: "radiogroup", "aria-label": "Activo" }, ...chips);
    const to = h("input", {
      id: "to", class: "address-input", type: "text", value: form.to,
      placeholder: "Dirección de destino",
      autocomplete: "off", autocapitalize: "none", autocorrect: "off", spellcheck: "false",
      "aria-label": "Dirección de destino",
    });
    const amount = h("input", {
      id: "amount", class: "amount-input", type: "text", inputmode: "decimal",
      value: form.amount, placeholder: "0.00", autocomplete: "off",
      "aria-label": "Monto",
    });

    const errorBox = h("p", { class: "form-error", role: "alert" }, errorMsg);
    const submit = h("button", { class: "btn btn-primary", type: "button" }, "Revisar envío");

    const tabs = CHAINS.map((c) =>
      h("button", {
        class: "btn btn-small" + (c === chain ? " btn-primary" : " btn-secondary"),
        type: "button", "aria-pressed": c === chain ? "true" : "false",
        onclick: () => {
          form.to = ""; // la dirección de una red no sirve en la otra
          form.amount = amount.value;
          chain = c;
          if (!assetsOf(chain).includes(symbol)) symbol = NATIVE[chain];
          showForm();
        },
      }, h("img", { class: "tab-ico", src: `./icons/${ICON[c]}.png`, alt: LABEL[c], title: LABEL[c] }))
            );
    submit.addEventListener("click", async () => {
      form.to = to.value;
      form.amount = amount.value;
      errorBox.textContent = "";
      submit.disabled = true;
      submit.textContent = "Comprobando…";
      try {
        const ctx = await prepare(chain, symbol, form.to, form.amount);
        showReview(ctx);
      } catch (e) {
        errorBox.textContent = e.message || "No se pudo preparar el envío.";
        submit.disabled = false;
        submit.textContent = "Revisar envío";
      }
    });

    root.replaceChildren(
      h("main", { class: "screen send" },
        h("header", { class: "screen-head" }, backBtn(), h("h1", {}, "Enviar")),
        IS_TESTNET
          ? h("p", { class: "warning" }, "Modo de prueba: no envíes dinero real.")
          : null,
        h("div", { class: "tab-row", role: "group", "aria-label": "Red" }, ...tabs),
        h("label", {}, "Activo"), picker,
        h("label", { for: "to" }, "Para"), to,
        h("label", { for: "amount" }, "Monto"), amount,
        errorBox, submit
      )
    );
  }

  // =====================================================
  //                      2. REVISIÓN
  // =====================================================
  function showReview(ctx) {
    const { b, est } = ctx;
    const rows = describeBreakdown(b, est.text).map((r) =>
      h("li", { class: "review-row" + (r.strong ? " review-strong" : "") },
        h("span", { class: "review-label" }, r.label),
        h("span", { class: "review-value" }, r.value)));

    root.replaceChildren(
      h("main", { class: "screen review" },
        h("header", { class: "screen-head" }, h("h1", {}, "Revisa el envío")),
        h("p", { class: "receive-network" }, `Red: ${LABEL[ctx.chain]}`),
        h("p", { class: "review-label" }, "Destino"),
        h("p", { class: "address-full" }, ctx.to),
        h("ul", { class: "review-list" }, ...rows),
        h("ul", { class: "seed-rules" },
          h("li", {}, "Comprueba el principio y el final de la dirección."),
          h("li", {}, "Los envíos no se pueden deshacer."),
          (ctx.chain === "tron" || ctx.chain === "bnb") && ctx.b.feeBase > 0n
            ? h("li", {}, "Se hacen dos transacciones: el envío y la comisión del proyecto.")
            : null
          ? h("li", {}, "En Tron se hacen dos transacciones: el envío y la comisión del proyecto.")
            : null
        ),
        h("button", { class: "btn btn-primary", type: "button", onclick: () => showPin(ctx) },
          "Continuar"),
        h("button", { class: "btn btn-link", type: "button", onclick: () => showForm() }, "Editar")
      )
    );
  }

  // =====================================================
  //                      3. PIN + FIRMA
  // =====================================================
  function showPin(ctx, errorMsg = "") {
    const pin = h("input", {
      id: "pin-confirm", class: "pin-input", type: "password",
      autocomplete: "off", autocapitalize: "none", autocorrect: "off", spellcheck: "false",
      "aria-label": "PIN",
    });
    const errorBox = h("p", { class: "form-error", role: "alert" }, errorMsg);
    const go = h("button", { class: "btn btn-primary", type: "button" },
      `Enviar ${ctx.b.amount} ${ctx.symbol}`);

    go.addEventListener("click", async () => {
      if (sending) return;                 // evita doble envío
      errorBox.textContent = "";
      if (!pin.value) { errorBox.textContent = "Escribe tu PIN."; return; }

      sending = true;
      go.disabled = true;
      go.textContent = "Enviando…";

      // 1) Confirmar PIN (cuenta intentos como en el desbloqueo normal)
      try {
        await tryUnlock(pin.value);
        pin.value = "";
      } catch (e) {
        pin.value = "";
        sending = false;
        if (e.code === "LOCKED") {
          navigate("pin", { next: "home" });
          return;
        }
        errorBox.textContent = e.code === "WRONG_PIN"
          ? `PIN incorrecto. Te quedan ${e.attemptsLeft} intentos.`
          : "No se pudo comprobar el PIN.";
        go.disabled = false;
        go.textContent = `Enviar ${ctx.b.amount} ${ctx.symbol}`;
        return;
      }

      // 2) Firmar y enviar
      try {
        const phrase = getPhrase(); // variable local, no se guarda en otro sitio
        const res = await MODS[ctx.chain].send({
          phrase,
          symbol: ctx.symbol,
          to: ctx.to,
          amountBase: ctx.b.amountBase,
          feeBase: ctx.b.feeBase,
          feeTo: ctx.b.recipient,
        });
      // Anotar en el historial (solo si la red devolvio el id de la transacción)
      if (res && Array.isArray(res.txids) && res.txids.length) {
        addEntry({
          chain: ctx.chain, symbol: ctx.symbol, amount: ctx.b.amount, to: ctx.to,
          txids: res.txids,
          feed: ctx.b.feeBase > On ? `${ctx.b.fee} ${ctx.symbol}` : "",
          note: res.note || "",
        });
      }
      showResult(ctx, res);
    } catch (e) {
        console.error(e);
        showResult(ctx, null, e);
      } finally {
        sending = false;
      }
    });

    pin.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" && !go.disabled) go.click();
    });

    root.replaceChildren(
      h("main", { class: "screen pin-confirm" },
        h("h1", {}, "Confirma con tu PIN"),
        h("p", {}, `Vas a enviar ${ctx.b.amount} ${ctx.symbol}` +
          (ctx.b.feeBase > 0n ? ` (total ${ctx.b.total} con comisión).` : ".")),
        h("label", { for: "pin-confirm" }, "PIN"), pin, errorBox, go,
        h("button", { class: "btn btn-link", type: "button", onclick: () => showReview(ctx) },
          "Volver")
      )
    );
    pin.focus();
  }

  // =====================================================
  //                      4. RESULTADO
  // =====================================================
  function explorerLink(chainName, txid) {
    const n = NET[chainName];
    return h("a", {
      href: `${n.explorer}${encodeURIComponent(txid)}${n.explorerSuffix || ""}`,
      target: "_blank", rel: "noopener noreferrer",
    }, `${txid.slice(0, 8)}…${txid.slice(-8)}`);
  }

  function showResult(ctx, res, err) {
    if (err) {
      root.replaceChildren(
        h("main", { class: "screen result" },
          h("h1", {}, "No se pudo completar"),
          h("p", { class: "form-error", role: "alert" }, err.message || "Error desconocido."),
          h("p", { class: "warning" },
            "No repitas el envío todavía: mira primero tu saldo, por si la transacción llegó a salir."),
          h("button", { class: "btn btn-primary", type: "button", onclick: () => navigate("home") },
            "Ir al inicio")
        )
      );
      return;
    }

    const ids = (res && res.txids) || [];
    root.replaceChildren(
      h("main", { class: "screen result" },
        h("h1", {}, "Enviado"),
        h("p", {}, `${ctx.b.amount} ${ctx.symbol} enviados en ${LABEL[ctx.chain]}.`),
        h("p", { class: "legal-note" },
          "La red puede tardar unos segundos en confirmar. Tu saldo se actualiza solo."),
        ids.length
          ? h("ul", { class: "review-list" },
              ...ids.map((id, i) =>
                h("li", { class: "review-row" },
                  h("span", { class: "review-label" },
                    ids.length > 1 ? (i === 0 ? "Envío" : "Comisión") : "Transacción"),
                  explorerLink(ctx.chain, id))))
          : null,
        res && res.note ? h("p", { class: "warning" }, res.note) : null,
        h("button", { class: "btn btn-primary", type: "button", onclick: () => navigate("home") },
          "Ir al inicio")
      )
    );
  }

  showForm();
}