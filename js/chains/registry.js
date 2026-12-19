// frontend/js/chains/registry.js
// Lista central de redes. Si una red falla al cargar (p. ej. una librería),
// las demás siguen funcionando.

import * as solana from "./solana.js";
import * as tron from "./tron.js";

const found = { solana, tron };
for (const id of ["bitcoin", "bnb", "ethereum"]) {
  try {
    found[id] = await import(`./${id}.js`);
  } catch (e) {
    console.warn(`${id} no disponible:`, e);
  }
}

export const MODS = found;
export const CHAIN_IDS = Object.keys(MODS);