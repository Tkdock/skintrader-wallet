// frontend/js/views/history.js
// Historial: envíos hechos desde esta wallet + enlaces para ver todo en el explorador.

import { h, navigate, state } from "../app.js";
import { NET, IS_TESTNET } from "../config.js";
import { CHAINS, LABEL, ICON } from "../chains/meta.js";
import { loadHistory, clearHistory } from "../history.js";

const DATE = new Intl.DateTimeFormat("es", { dateStyle: "medium", timeStyle: "short" });

const short = (s) => (s.length > 14 ? `${s.slice(0, 6)}…${s.slice(-6)}` : s);

function txUrl(chain, txid) {
  const n = NET[chain];
  return `${n.explorer}${encodeURIComponent(txid)}${n.explorerSuffix || ""}`;
}

// La misma página del explorador, pero de una dirección (muestra también lo que recibes)
function addressUrl(chain, address) {
  const n = NET[chain];
  const base = n.explorer.replace("/transaction/", "/address/").replace("/tx/", "/address/");
  return `${base}${encodeURIComponent(address)}${n.explorerSuffix || ""}`;
}

const ext = (href, text, cls = "") =>
  h("a", { class: cls, href, target: "_blank", rel: "noopener noreferrer" }, text);

export async function render(root) {
  if (!state.addresses) return navigate("pin", { next: "history" });

  let confirmClear = false;
  let timer = null;

  function entries() {
    // Solo los de la red actual (pruebas o real) y de redes que existen
    return loadHistory().filter((e) => CHAINS.includes(e.chain) && !!e.testnet === IS_TESTNET);
  }

  function itemEl(e) {
    const links = e.txids.map((id, i) =>
      ext(txUrl(e.chain, id),
        e.txids.length > 1 ? (i === 0 ? "Ver envío" : "Ver comisión") : "Ver transacción"));
    return h("li", { class: "history-item" },
      h("img", { class: "history-ico", src: `./icons/${ICON[e.chain]}.png`, alt: LABEL[e.chain] }),
      h("div", { class: "history-main" },
        h("p", { class: "history-title" }, `Enviado ${e.amount} ${e.symbol}`),
        h("p", { class: "history-sub" }, `${LABEL[e.chain]} — ${DATE.format(new Date(e.time))}`),
        h("p", { class: "history-sub" }, `Para ${short(e.to)}`),
        e.fee ? h("p", { class: "history-sub" }, `Comisión del proyecto: ${e.fee}`) : null,
        e.note ? h("p", { class: "history-note" }, e.note) : null,
        h("p", { class: "history-links" }, ...links)
      )
    );
  }

  function paint() {
    const list = entries();

    const clearBtn = h("button", { class: "btn btn-link history-clear", type: "button" },
      confirmClear ? "Toca otra vez para borrar" : "Borrar historial");
    clearBtn.addEventListener("click", () => {
      if (!confirmClear) {
        confirmClear = true;
        clearTimeout(timer);
        timer = setTimeout(() => { confirmClear = false; paint(); }, 4000);
        paint();
        return;
      }
      clearTimeout(timer);
      confirmClear = false;
      clearHistory();
      paint();
    });

    root.replaceChildren(
      h("main", { class: "screen history" },
        h("header", { class: "screen-head" },
          h("button", { class: "btn btn-link", type: "button", onclick: () => navigate("home") }, "← Volver"),
          h("h1", {}, "Historial")
        ),

        h("h2", {}, "Tus envíos"),
        list.length
          ? h("ul", { class: "history-list" }, ...list.map(itemEl))
          : h("p", { class: "history-empty" },
              "Aún no hay envíos. Cuando envíes desde esta wallet aparecerán aquí."),
        h("p", { class: "legal-note" },
          "Esta lista se guarda solo en este dispositivo y solo incluye los envíos hechos desde la wallet. " +
          "Si borras los datos del navegador se pierde la lista, pero no tu dinero."),
        list.length ? clearBtn : null,

        h("h2", {}, "Todo en el explorador"),
        h("p", { class: "legal-note" },
          "Para ver también lo que recibes, abre tu dirección en el explorador de cada red."),
        h("ul", { class: "history-explorers" },
          ...CHAINS.map((c) =>
            h("li", {},
              h("a", {
                class: "history-explorer",
                href: addressUrl(c, state.addresses[c]),
                target: "_blank", rel: "noopener noreferrer",
              },
                h("img", { class: "history-ico", src: `./icons/${ICON[c]}.png`, alt: "" }),
                h("span", { class: "history-explorer-name" }, LABEL[c]),
                h("span", { class: "history-explorer-go" }, "Abrir")
              )
            )
          )
        )
      )
    );
  }

  paint();
}