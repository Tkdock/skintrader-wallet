// frontend/js/fees.js
// Cálculo y desglose de la comisión del proyecto.
// La comisión se SUMA al monto: el destinatario recibe el monto completo
// y el usuario paga monto + comisión (+ el fee de red, aparte).

import { FEES, TOK } from "./config.js";

const NATIVE = {
  solana: { symbol: "SOL", decimals: 9 },
  tron: { symbol: "TRX", decimals: 6 },
  bitcoin: { symbol: "BTC", decimals: 8 },
  bnb: { symbol: "BNB", decimals: 18 },
  ethereum: { symbol: "ETH", decimals: 18 },
};

// Comisión mínima que la red acepta como salida (unidades enteras)
const MIN_FEE_BASE = { bitcoin: 546n };

// ---------- Datos de un activo ----------
export function getAssetInfo(chain, symbol) {
  if (NATIVE[chain] && NATIVE[chain].symbol === symbol) {
    return { decimals: NATIVE[chain].decimals, native: true };
  }
  const t = TOK[chain] && TOK[chain][symbol];
  if (!t) throw new Error(`Activo no soportado: ${symbol} en ${chain}`);
  return { decimals: t.decimals, native: false };
}

// ---------- Conversión texto <-> unidades enteras ----------
// "1.5" con 6 decimales -> 1500000n
export function toBaseUnits(amountStr, decimals) {
  const s = String(amountStr).trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(s)) throw new Error("Monto inválido");
  const [whole, frac = ""] = s.split(".");
  if (frac.length > decimals) {
    throw new Error(`Máximo ${decimals} decimales para este activo`);
  }
  const big = BigInt(whole + frac.padEnd(decimals, "0"));
  if (big <= 0n) throw new Error("El monto debe ser mayor que 0");
  return big;
}

// 1500000n con 6 decimales -> "1.5"
export function fromBaseUnits(big, decimals) {
  const s = big.toString().padStart(decimals + 1, "0");
  const whole = s.slice(0, s.length - decimals);
  const frac = s.slice(s.length - decimals).replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole;
}

// ---------- ¿Está la comisión bien configurada? ----------
export function isFeeConfigured(chain) {
  const addr = FEES.recipients[chain];
  return !!addr && !addr.startsWith("PEGAR");
}

// ---------- Desglose ----------
// priceUsd: precio de 1 unidad del activo en USD (solo hace falta si minUsd > 0)
export function calcBreakdown({ chain, symbol, amount, priceUsd = null }) {
  const { decimals } = getAssetInfo(chain, symbol);
  const amountBase = toBaseUnits(amount, decimals);

  // Porcentaje de esta red (0 = esta red no cobra comisión)
  const percent = FEES.percent[chain] ?? 0;
  let feeBase = 0n;

  if (percent > 0) {
    if (!isFeeConfigured(chain)) {
      throw new Error(`Falta configurar la dirección de comisión de ${chain}`);
    }

    // Porcentaje en puntos básicos (0.5% = 50), redondeando la comisión hacia arriba
    const bps = BigInt(Math.round(percent * 100));
    feeBase = (amountBase * bps + 9999n) / 10000n;

    // Mínimo en USD (solo si hay mínimo y se conoce el precio)
    if (FEES.minUsd > 0) {
      if (!priceUsd || priceUsd <= 0) {
        throw new Error("Falta el precio para aplicar la comisión mínima");
      }
      const minUnits = FEES.minUsd / priceUsd;
      const minBase = BigInt(Math.ceil(minUnits * 10 ** decimals));
      if (feeBase < minBase) feeBase = minBase;
    }

    // La comisión nunca puede ser 0 si hay porcentaje configurado
    if (feeBase === 0n) feeBase = 1n;
       
    // Bitcoin rechaza salidas menores a ~546 sat: en envíos muy pequeños no se cobra comisión
    const minOut = MIN_FEE_BASE[chain] ?? 0n;
    if (minOut > 0n && feeBase < minOut) feeBase = 0n;
  }

  const totalBase = amountBase + feeBase;

  return {
    chain,
    symbol,
    decimals,
    recipient: FEES.recipients[chain],
    percent,
    // En unidades enteras (para construir las transacciones)
    amountBase,
    feeBase,
    totalBase,
    // En texto (para mostrar en pantalla)
    amount: fromBaseUnits(amountBase, decimals),
    fee: fromBaseUnits(feeBase, decimals),
    total: fromBaseUnits(totalBase, decimals),
  };
}

// ---------- Texto para la pantalla de confirmación ----------
// networkFeeText: texto del fee de red, p. ej. "≈ 0.000005 SOL"
export function describeBreakdown(b, networkFeeText = "se calcula al enviar") {
  const rows = [{ label: "Envías", value: `${b.amount} ${b.symbol}` }];
  if (b.feeBase > 0n) {
    rows.push({ label: `Comisión del proyecto (${b.percent}%)`, value: `${b.fee} ${b.symbol}` });
    rows.push({ label: "Total a pagar", value: `${b.total} ${b.symbol}`, strong: true });
  }
  rows.push({ label: "Fee de la red", value: networkFeeText });
  return rows;
}

// ---------- ¿Le alcanza el saldo? ----------
// balance: número que devuelve getBalances (en unidades normales)
export function hasEnough(b, balance) {
  if (balance === null || balance === undefined) return false;
  const balBase = toBaseUnits(String(balance), b.decimals);
  return balBase >= b.totalBase;
}