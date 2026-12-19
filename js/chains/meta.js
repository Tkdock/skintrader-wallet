// frontend/js/chains/meta.js
// Datos comunes de cada red, para no repetirlos en cada pantalla.

import { NET } from "../config.js";
import { CHAIN_IDS } from "./registry.js";

export const CHAINS = CHAIN_IDS;
export const NATIVE = { solana: "SOL", tron: "TRX", bitcoin: "BTC", bnb: "BNB", ethereum: "ETH" };
export const NATIVE_DEC = { solana: 9, tron: 6, bitcoin: 8, bnb: 18, ethereum: 18 };
export const LABEL = Object.fromEntries(CHAINS.map((c) => [c, NET[c].name]));
export const ICON = { solana: "sol", tron: "trx", bitcoin: "btc", bnb: "bnb", ethereum: "eth" };