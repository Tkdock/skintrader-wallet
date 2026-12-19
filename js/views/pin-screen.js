// frontend/js/views/pin-screen.js
// Crear el PIN (modo "create") o desbloquear con él (modo "unlock").

import { h, navigate, loadAddresses } from "../app.js";
import { SECURITY } from "../config.js";
import { createVault, deleteVault } from "../crypto/vault.js";
import { tryUnlock, getLockStatus, resetAttempts, lock } from "../crypto/pin.js";

const MIN = SECURITY.pinLength;
const COMMON = new Set([
  "123456", "1234567", "12345678", "654321", "000000", "111111",
  "123123", "121212", "112233", "696969", "159753", "123321",
]);

// ---------- PIN demasiado fácil ----------
function weakReason(pin) {
  if (pin.length < MIN) return `Mínimo ${MIN} caracteres.`;
  if (/^(.)\1+$/.test(pin)) return "No repitas el mismo carácter.";
  if (COMMON.has(pin)) return "Ese PIN es demasiado fácil de adivinar.";
  if (/^\d+$/.test(pin)) {
    const d = [...pin].map(Number);
    const up = d.every((n, i) => i === 0 || n === d[i - 1] + 1);
    const down = d.every((n, i) => i === 0 || n === d[i - 1] - 1);
    if (up || down) return "No uses números seguidos.";
  }
  return null;
}

function fmtTime(ms) {
  const s = Math.ceil(ms / 1000);
  const m = Math.floor(s / 60);
  const r = String(s % 60).padStart(2, "0");
  return `${m}:${r}`;
}

export async function render(root, params = {}) {
  const mode = params.mode === "create" ? "create" : "unlock";
  let timer = null;

  function cleanup() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  // Sin frase no se puede crear nada
  if (mode === "create" && !params.phrase) {
    return navigate("welcome");
  }

  // ---------- Campo de PIN con botón para ver/ocultar ----------
  function pinField(label, id) {
    const input = h("input", {
      id,
      class: "pin-input",
      type: "password",
      inputmode: "text",
      autocomplete: "off",
      autocapitalize: "none",
      autocorrect: "off",
      spellcheck: "false",
      "aria-label": label,
    });
    const eye = h("button", { class: "btn btn-link", type: "button" }, "Ver");
    eye.addEventListener("click", () => {
      const hidden = input.type === "password";
      input.type = hidden ? "text" : "password";
      eye.textContent = hidden ? "Ocultar" : "Ver";
    });
    const row = h("div", { class: "pin-row" },
      h("label", { for: id }, label), input, eye);
    return { input, row };
  }

  async function finish() {
    cleanup();
    await loadAddresses();
    await navigate(params.next || "home", params.nextParams || {});
  }

  // =====================================================
  //                      MODO CREAR
  // =====================================================
  if (mode === "create") {
    const a = pinField("Crea tu PIN", "pin1");
    const b = pinField("Repite el PIN", "pin2");
    const errorBox = h("p", { class: "form-error", role: "alert" });
    const submit = h("button", { class: "btn btn-primary", type: "button" }, "Guardar PIN");

    submit.addEventListener("click", async () => {
      errorBox.textContent = "";
      const p1 = a.input.value;
      const p2 = b.input.value;

      const weak = weakReason(p1);
      if (weak) { errorBox.textContent = weak; return; }
      if (p1 !== p2) { errorBox.textContent = "Los PIN no coinciden."; return; }

      submit.disabled = true;
      submit.textContent = "Protegiendo tu wallet…";
      try {
        await createVault(params.phrase, p1);
        params.phrase = null;          // la frase ya no hace falta en memoria
        resetAttempts();
        await tryUnlock(p1);           // abre la sesión
        a.input.value = "";
        b.input.value = "";
        await finish();
      } catch (e) {
        console.error(e);
        errorBox.textContent = "No se pudo guardar la wallet. Inténtalo de nuevo.";
                submit.disabled = false;
        submit.textContent = "Guardar PIN";
      }
    });

    root.replaceChildren(
      h("main", { class: "screen pin-create" },
        h("h1", {}, "Protege tu wallet"),
        h("p", {},
          "Este PIN cifra tu frase en este teléfono y lo usarás para abrir la wallet."),
        h("p", { class: "warning" },
          "Mejor largo: letras y números es mucho más seguro que 6 dígitos. " +
          "Si lo olvidas, solo podrás recuperar tu wallet con la frase semilla."),
        a.row, b.row, errorBox, submit
      )
    );
    a.input.focus();
    return;
  }

  // =====================================================
  //                    MODO DESBLOQUEAR
  // =====================================================
  const p = pinField("PIN", "pin-unlock");
  const errorBox = h("p", { class: "form-error", role: "alert" });
  const lockBox = h("p", { class: "lock-note", role: "status" });
  const submit = h("button", { class: "btn btn-primary", type: "button" }, "Abrir");

  function startCountdown(ms) {
    cleanup();
    const until = Date.now() + ms;
    submit.disabled = true;
    p.input.disabled = true;

    function tick() {
      const left = until - Date.now();
      if (left <= 0) {
        cleanup();
        lockBox.textContent = "";
        submit.disabled = false;
        p.input.disabled = false;
        p.input.focus();
        return;
      }
      lockBox.textContent = `Demasiados intentos. Vuelve a probar en ${fmtTime(left)}.`;
    }
    tick();
    timer = setInterval(tick, 1000);
  }

  submit.addEventListener("click", async () => {
    errorBox.textContent = "";
    const pin = p.input.value;
    if (!pin) { errorBox.textContent = "Escribe tu PIN."; return; }

    submit.disabled = true;
    try {
      await tryUnlock(pin);
      p.input.value = "";
      await finish();
    } catch (e) {
      p.input.value = "";
      if (e.code === "LOCKED") {
        errorBox.textContent = "";
        startCountdown(e.remainingMs);
        return;
      }
      if (e.code === "WRONG_PIN") {
        errorBox.textContent = `PIN incorrecto. Te quedan ${e.attemptsLeft} intentos.`;
      } else {
        errorBox.textContent = "No se pudo abrir la wallet.";
      }
      submit.disabled = false;
      p.input.focus();
    }
  });

  // Enter para enviar
  p.input.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" && !submit.disabled) submit.click();
  });

  // ---------- Olvidé mi PIN: borrar la wallet de este dispositivo ----------
  const forgot = h("button", { class: "btn btn-link", type: "button" },
    "Olvidé mi PIN");
  forgot.addEventListener("click", async () => {
    const ok = window.confirm(
      "Esto BORRA la wallet de este dispositivo.\n\n" +
      "Solo podrás recuperarla con tu frase semilla. " +
      "Si no la tienes apuntada, perderás el acceso a tus fondos.\n\n" +
      "¿Quieres borrarla?"
    );
    if (!ok) return;
    cleanup();
    await deleteVault();
    resetAttempts();
    lock();
    await navigate("welcome");
  });

  root.replaceChildren(
    h("main", { class: "screen pin-unlock" },
    h("img", { class: "brand-logo", src: "./icons/logo.png", alt: "SkinTrader Wallet" }),
    h("h1", {}, "SkinTrader Wallet"),
      p.row, errorBox, lockBox, submit, forgot
    )
  );

  // Si ya venía bloqueada de antes, seguir la cuenta atrás
  const st = getLockStatus();
  if (st.locked) startCountdown(st.remainingMs);
  else p.input.focus();
}