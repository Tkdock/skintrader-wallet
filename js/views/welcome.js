// frontend/js/views/welcome.js
// Primera pantalla: crear wallet nueva o importar una existente.

import { h, navigate } from "../app.js";
import { validateMnemonic, normalize } from "../crypto/mnemonic.js";

export async function render(root, params = {}) {
  // ---------- Pantalla principal ----------
  function showMain() {
    root.replaceChildren(
      h("main", { class: "screen welcome" },
      h("img", { class: "brand-logo", src: "./icons/logo.png", alt: "SkinTrader Wallet" }),
      h("h1", {}, "SkinTrader Wallet"),
      h("p", { class: "subtitle" },
          "Tú controlas tus claves. Nadie más puede mover tus fondos."),

        h("button", { class: "btn btn-primary", onclick: () => navigate("seed") },
          "Crear wallet nueva"),
        h("button", { class: "btn btn-secondary", onclick: showImport },
          "Ya tengo una frase semilla"),

        h("p", { class: "legal-note" },
          "Esta wallet no guarda tu frase ni puede recuperarla. " +
          "Si la pierdes, pierdes el acceso a tus fondos.")
      )
    );
  }

  // ---------- Importar ----------
  function showImport() {
    const input = h("textarea", {
      class: "seed-input",
      rows: "4",
      placeholder: "Escribe tus 12 o 24 palabras separadas por espacios",
      autocomplete: "off",
      autocapitalize: "none",
      autocorrect: "off",
      spellcheck: "false",
      "aria-label": "Frase semilla",
    });

    const errorBox = h("p", { class: "form-error", role: "alert" });
    const submit = h("button", { class: "btn btn-primary", type: "button" }, "Continuar");

    async function onSubmit() {
      errorBox.textContent = "";
      const phrase = normalize(input.value);

      if (!phrase) {
        errorBox.textContent = "Escribe tu frase semilla.";
        return;
      }

      submit.disabled = true;
      try {
        const ok = await validateMnemonic(phrase);
        if (!ok) {
          errorBox.textContent =
            "La frase no es válida. Revisa que las palabras estén bien escritas y en orden.";
          submit.disabled = false;
          return;
        }
        input.value = ""; // no dejar la frase en el campo
        // La frase viaja solo en memoria hacia la pantalla del PIN
        await navigate("pin", { mode: "create", phrase });
      } catch (e) {
        errorBox.textContent = "No se pudo validar la frase. Inténtalo de nuevo.";
        submit.disabled = false;
      }
    }

    submit.addEventListener("click", onSubmit);

    root.replaceChildren(
      h("main", { class: "screen import" },
        h("h1", {}, "Importar wallet"),
        h("p", { class: "warning" },
          "Escribe tu frase solo aquí. Nunca la pegues en otra página, " +
          "ni se la des a nadie, aunque diga ser de soporte."),
        input,
        errorBox,
        submit,
        h("button", {
          class: "btn btn-link",
          type: "button",
          onclick: () => { input.value = ""; showMain(); },
        }, "Volver")
      )
    );
    input.focus();
  }

  showMain();
}