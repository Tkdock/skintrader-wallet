// frontend/js/install.js
// Botón "Instalar app": guarda el aviso de instalación que manda el navegador
// y lo usa cuando el usuario toca el botón.

let deferred = null;

// El navegador manda este evento una sola vez; lo guardamos para usarlo después.
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferred = e;
});
window.addEventListener("appinstalled", () => { deferred = null; });

// ¿Ya está abierta como app instalada?
export function isInstalled() {
  try {
    return window.matchMedia("(display-mode: standalone)").matches
      || window.navigator.standalone === true;
  } catch (_) {
    return false;
  }
}

// ¿Podemos mostrar el aviso de instalación directo?
export function canPrompt() {
  return !!deferred;
}

// Devuelve "accepted", "dismissed" o "unavailable".
export async function promptInstall() {
  if (!deferred) return "unavailable";
  const ev = deferred;
  deferred = null;
  try {
    ev.prompt();
    const choice = await ev.userChoice;
    return choice && choice.outcome ? choice.outcome : "dismissed";
  } catch (_) {
    return "unavailable";
  }
}

// Pasos manuales para cuando el navegador no deja instalar con un toque.
export function installSteps() {
  const ua = navigator.userAgent || "";
  const ios = /iphone|ipad|ipod/i.test(ua);
  if (ios) {
    return "En iPhone ábrela con Safari, toca Compartir y elige «Añadir a pantalla de inicio».";
  }
  return "En el navegador abre el menú (⋮) y elige «Instalar aplicación» o «Añadir a pantalla de inicio».";
}