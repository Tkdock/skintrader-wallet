// frontend/js/views/seed.js
// Crear la frase semilla, mostrarla y confirmar que el usuario la guardó.

import { h, navigate } from "../app.js";
import { generateMnemonic } from "../crypto/mnemonic.js";

const WORD_COUNT = 12;
const CHECK_COUNT = 3;

// Elige N posiciones distintas al azar (con el generador seguro del navegador)
function pickIndices(total, count) {
  const chosen = new Set();
  const buf = new Uint32Array(1);
  while (chosen.size < count) {
    crypto.getRandomValues(buf);
    chosen.add(buf[0] % total);
  }
  return [...chosen].sort((a, b) => a - b);
}

export async function render(root) {
  let phrase = null;   // solo vive en esta función, nunca se guarda en otro sitio
  let words = [];
  let revealed = false;
  let onVisibility = null;

  // ---------- Limpieza al salir de la pantalla ----------
  function cleanup() {
    if (onVisibility) document.removeEventListener("visibilitychange", onVisibility);
    onVisibility = null;
    phrase = null;
    words = [];
  }

  function goBack() {
    cleanup();
    navigate("welcome");
  }

  // ---------- Generar ----------
  try {
    phrase = await generateMnemonic(WORD_COUNT);
    words = phrase.split(" ");
  } catch (e) {
    root.replaceChildren(
      h("main", { class: "screen" },
        h("p", { class: "form-error", role: "alert" },
          "No se pudo generar la frase. Recarga la app e inténtalo de nuevo."),
        h("button", { class: "btn", onclick: goBack }, "Volver")
      )
    );
    return;
  }

  // ---------- Paso 1: mostrar la frase ----------
  function showPhrase() {
    const grid = h("ol", { class: "seed-grid", "aria-label": "Frase semilla" });
    const toggle = h("button", { class: "btn btn-secondary", type: "button" });
    const saved = h("input", { type: "checkbox", id: "saved-check" });
    const next = h("button", { class: "btn btn-primary", type: "button", disabled: true },
      "Continuar");

    function paintGrid() {
      grid.replaceChildren(
        ...words.map((w, i) =>
          h("li", { class: "seed-word" },
            h("span", { class: "seed-num" }, String(i + 1)),
            // Oculta: no ponemos la palabra en pantalla hasta que se pida
            h("span", { class: "seed-text" }, revealed ? w : "••••••")
          )
        )
      );
      toggle.textContent = revealed ? "Ocultar frase" : "Mostrar frase";
    }

    toggle.addEventListener("click", () => {
      revealed = !revealed;
      paintGrid();
    });

    // Si la app pasa a segundo plano, ocultar
    onVisibility = () => {
      if (document.hidden && revealed) {
        revealed = false;
        paintGrid();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    saved.addEventListener("change", () => { next.disabled = !saved.checked; });
    next.addEventListener("click", () => {
      revealed = false;
      showConfirm();
    });

    paintGrid();

    root.replaceChildren(
      h("main", { class: "screen seed" },
        h("h1", {}, "Tu frase semilla"),
        h("p", { class: "warning" },
          "Estas palabras son la ÚNICA forma de recuperar tu wallet. " +
          "Quien las tenga puede quedarse con tus fondos."),
        h("ul", { class: "seed-rules" },
          h("li", {}, "Apúntalas en papel, en orden."),
          h("li", {}, "No hagas captura de pantalla ni las copies."),
          h("li", {}, "No las guardes en notas, chats ni en la nube."),
          h("li", {}, "Nadie del proyecto te las pedirá jamás.")
        ),
        grid,
        toggle,
        h("label", { class: "check-row", for: "saved-check" },
          saved, " Ya las apunté en un lugar seguro"),
        next,
        h("button", { class: "btn btn-link", type: "button", onclick: goBack }, "Cancelar")
      )
    );
  }

  // ---------- Paso 2: confirmar con palabras al azar ----------
  function showConfirm() {
    const positions = pickIndices(words.length, CHECK_COUNT);
    const errorBox = h("p", { class: "form-error", role: "alert" });

    const inputs = positions.map((pos) =>
      h("input", {
        class: "seed-check-input",
        type: "text",
        autocomplete: "off",
        autocapitalize: "none",
        autocorrect: "off",
        spellcheck: "false",
        "aria-label": `Palabra número ${pos + 1}`,
      })
    );

    const rows = positions.map((pos, i) =>
      h("label", { class: "check-word" }, `Palabra #${pos + 1}`, inputs[i])
    );

    const submit = h("button", { class: "btn btn-primary", type: "button" }, "Confirmar");

    submit.addEventListener("click", () => {
      const ok = positions.every(
        (pos, i) => inputs[i].value.trim().toLowerCase() === words[pos]
      );
      if (!ok) {
        errorBox.textContent =
          "Alguna palabra no coincide. Vuelve a mirar tu frase y revisa el papel.";
        return;
      }
      const p = phrase;
      cleanup();
      navigate("pin", { mode: "create", phrase: p });
    });

    root.replaceChildren(
      h("main", { class: "screen seed-confirm" },
        h("h1", {}, "Confirma tu frase"),
        h("p", {}, "Escribe las palabras que te pedimos, tal como las apuntaste."),
        ...rows,
        errorBox,
        submit,
        h("button", {
          class: "btn btn-link",
          type: "button",
          onclick: () => showPhrase(),
        }, "Ver la frase otra vez")
      )
    );
    inputs[0].focus();
  }

  showPhrase();
}