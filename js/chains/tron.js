// frontend/js/chains/tron.js
// Dirección y saldos de Tron.
// Requiere cargar vendor/tronweb.js ANTES de este módulo.

import { fromBaseUnits } from "../fees.js";
import { NET, TOK, PATHS } from "../config.js";
import { validateMnemonic, normalize } from "../crypto/mnemonic.js";

// ---------- Acceso a TronWeb (la forma del global puede variar) ----------
function TW() {
  const g = globalThis.TronWeb;
  if (!g) throw new Error("Falta cargar vendor/tronweb.js en index.html");
  return g.TronWeb || g; // v6: g.TronWeb; versiones viejas: g
}

// ---------- Clave privada desde la frase ----------
// Devuelve la clave privada en hex (64 caracteres, sin 0x).
// Quien la use debe descartarla justo después de firmar.
export async function getPrivateKey(phrase) {
  const clean = normalize(phrase);
  if (!(await validateMnemonic(clean))) throw new Error("Frase semilla inválida");

  const wallet = TW().fromMnemonic(clean, PATHS.tron);
  let pk = wallet.privateKey || "";
  if (pk.startsWith("0x")) pk = pk.slice(2);
  if (pk.length !== 64) throw new Error("No se pudo derivar la clave de Tron");
  return pk;
}

// ---------- Dirección ----------
export async function getAddress(phrase) {
  const pk = await getPrivateKey(phrase);
  return TW().address.fromPrivateKey(pk); // formato T...
}

export function isValidAddress(addr) {
  try {
    return TW().isAddress(addr) && addr.startsWith("T");
  } catch (_) {
    return false;
  }
}

// ---------- Saldos (TronGrid, sin TronWeb) ----------
export async function getBalances(address) {
  const out = { TRX: 0 };
  let acc = null;

  try {
    const res = await fetch(`${NET.tron.host}/v1/accounts/${address}`);
    if (!res.ok) throw new Error("TronGrid " + res.status);
    const json = await res.json();
    acc = json.data && json.data[0]; // vacío si la cuenta aún no existe
  } catch (_) {
    out.TRX = null;
    for (const symbol of Object.keys(TOK.tron)) out[symbol] = null;
    return out; // no se pudo consultar
  }

  // TRX (viene en "sun": 1 TRX = 1.000.000 sun)
  out.TRX = acc ? (acc.balance || 0) / 1e6 : 0;

  // Tokens TRC-20: lista de objetos { contrato: cantidad }
  const trc20 = (acc && acc.trc20) || [];
  for (const [symbol, t] of Object.entries(TOK.tron)) {
    if (!isValidAddress(t.contract)) { out[symbol] = null; continue; } // sin configurar
    let raw = "0";
    for (const item of trc20) {
      if (item[t.contract] !== undefined) raw = item[t.contract];
    }
    out[symbol] = Number(raw) / 10 ** t.decimals;
  }
  return out;
}

// ---------- Prueba rápida ----------
export async function selfTest() {
  const phrase = "abandon ".repeat(11) + "about";
  const a1 = await getAddress(phrase);
  const a2 = await getAddress(phrase);
  return {
    deterministic: a1 === a2,
    validFormat: isValidAddress(a1),
    address: a1,
  };
}

// =====================================================
//                       ENVÍO
// =====================================================
// En Tron una transacción solo puede tener UNA operación de contrato,
// así que el envío y la comisión del proyecto son DOS transacciones.

const TRANSFER_SELECTOR = "transfer(address,uint256)";
const SUN = 1_000_000n;                       // 1 TRX = 1.000.000 sun
const BANDWIDTH_SAFETY = 500_000n;            // 0.5 TRX por transacción (estimación prudente)
const ACTIVATION_FEE = 1_000_000n;            // 1 TRX por activar una cuenta nueva (solo TRX)
const MAX_FEE_LIMIT = 150_000_000;            // tope: 150 TRX (es un máximo, no lo que se cobra)
const POLL_TRIES = 20;
const POLL_MS = 3000;

function safeNumber(big) {
  if (big > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("Monto demasiado grande.");
  return Number(big);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Instancia de TronWeb (con clave solo cuando se firma)
function makeTw(privateKey) {
  const T = TW();
  return privateKey
    ? new T({ fullHost: NET.tron.host, privateKey })
    : new T({ fullHost: NET.tron.host });
}

function tokenOf(symbol) {
  const t = TOK.tron[symbol];
  if (!t || !isValidAddress(t.contract)) throw new Error("Token no configurado.");
  return t;
}

// Precio de la energía en sun (consulta la red; si falla, valor prudente)
async function energyPrice(tw) {
  try {
    const params = await tw.trx.getChainParameters();
    const p = params.find((x) => x.key === "getEnergyFee");
    if (p && p.value > 0) return BigInt(p.value);
  } catch (_) {}
  return 420n;
}

async function accountExists(tw, address) {
  try {
    const acc = await tw.trx.getUnconfirmedAccount(address);
    return !!(acc && acc.address);
  } catch (_) {
    return false;
  }
}

// ---------- Fee de la red (lo que pide send.js) ----------
export async function estimateNetworkFee({ symbol, from, to, amountBase, feeBase, feeTo }) {
  const tw = makeTw(null);
  const txCount = feeBase > 0n ? 2n : 1n;
  let total = BANDWIDTH_SAFETY * txCount;

  if (symbol === "TRX") {
    // Activar una cuenta nueva cuesta 1 TRX extra
    if (!(await accountExists(tw, to))) total += ACTIVATION_FEE;
    if (feeBase > 0n && !(await accountExists(tw, feeTo))) total += ACTIVATION_FEE;
  } else {
    const t = tokenOf(symbol);
    const price = await energyPrice(tw);

    // Energía real que gastaría cada transferencia (simulación, no envía nada)
    async function energyFor(dest, amount) {
      const res = await tw.transactionBuilder.triggerConstantContract(
        t.contract,
        TRANSFER_SELECTOR,
        {},
        [
          { type: "address", value: dest },
          { type: "uint256", value: amount.toString() },
        ],
        from
      );
      if (!res || !res.result || !res.result.result) throw new Error("Simulación fallida");
      return BigInt(res.energy_used || 0);
    }

    const e1 = await energyFor(to, amountBase);
    const e2 = feeBase > 0n ? await energyFor(feeTo, feeBase) : 0n;
    // +20% de margen: el gasto real puede variar un poco
    total += ((e1 + e2) * price * 120n) / 100n;
  }

  return { text: `≈ ${fromBaseUnits(total, 6)} TRX (máximo estimado)`, nativeBase: total };
}

// ---------- Esperar confirmación de una transacción ----------
// Devuelve "ok" | "failed" | "pending"
async function waitConfirm(tw, txid, isContract) {
  for (let i = 0; i < POLL_TRIES; i++) {
    await sleep(POLL_MS);
    let info;
    try { info = await tw.trx.getUnconfirmedTransactionInfo(txid); } catch (_) { continue; } // nodo completo: confirma en ~3 s
    if (!info || !info.id) continue;                    // aún no entra en un bloque
    if (info.result === "FAILED") return "failed";
    if (isContract) {
      const r = info.receipt && info.receipt.result;
      return r === "SUCCESS" ? "ok" : "failed";
    }
    return "ok";
  }
  return "pending";
}

// ---------- Firmar y emitir UNA transacción ----------
async function sendOne(tw, pk, { symbol, from, to, amount, feeLimit }) {
  let tx;
  let isContract = false;

  if (symbol === "TRX") {
    tx = await tw.transactionBuilder.sendTrx(to, safeNumber(amount), from);
  } else {
    isContract = true;
    const t = tokenOf(symbol);
    const built = await tw.transactionBuilder.triggerSmartContract(
      t.contract,
      TRANSFER_SELECTOR,
      { feeLimit, callValue: 0 },
      [
        { type: "address", value: to },
        { type: "uint256", value: amount.toString() },
      ],
      from
    );
    if (!built || !built.result || !built.result.result) {
      throw new Error("No se pudo preparar la transacción.");
    }
    tx = built.transaction;
  }

  const signed = await tw.trx.sign(tx, pk);
  const sent = await tw.trx.sendRawTransaction(signed);
  if (!sent || sent.result !== true) {
    throw new Error("La red rechazó la transacción.");
  }
  const txid = sent.txid || signed.txID;
  const status = await waitConfirm(tw, txid, isContract);
  return { txid, status };
}

// ---------- Enviar ----------
// Devuelve { txids: [envío, comisión?], note?: "..." }
export async function send({ phrase, symbol, to, amountBase, feeBase, feeTo }) {
  const pk = await getPrivateKey(phrase);
  const tw = makeTw(pk);
  const from = TW().address.fromPrivateKey(pk);

  // Límite de gasto por transacción: el doble de la estimación, con tope
  let feeLimit = MAX_FEE_LIMIT;
  if (symbol !== "TRX") {
    try {
      const est = await estimateNetworkFee({ symbol, from, to, amountBase, feeBase, feeTo });
      feeLimit = Math.min(safeNumber(est.nativeBase) * 2, MAX_FEE_LIMIT);
    } catch (_) { /* nos quedamos con el tope */ }
  }

  const txids = [];
  const notes = [];

  // 1) El envío al destinatario
  let first;
  try {
    first = await sendOne(tw, pk, { symbol, from, to, amount: amountBase, feeLimit });
  } catch (e) {
    console.error(e);
    throw new Error("La red rechazó el envío. No se movió nada. Revisa tu saldo e inténtalo de nuevo.");
  }
  txids.push(first.txid);

  if (first.status === "failed") {
    throw new Error("La transacción falló en la red. Revisa el explorador antes de repetir el envío.");
  }
  if (first.status === "pending") {
    notes.push("El envío aún no se pudo confirmar. Revisa el explorador antes de repetirlo.");
  }

  // 2) La comisión del proyecto (solo si el envío salió)
  if (feeBase > 0n && first.status === "ok") {
    try {
      const second = await sendOne(tw, pk, { symbol, from, to: feeTo, amount: feeBase, feeLimit });
      txids.push(second.txid);
      if (second.status !== "ok") {
        notes.push("La comisión del proyecto no se pudo confirmar. Tu envío sí salió.");
      }
    } catch (e) {
      console.error(e);
      notes.push("Tu envío salió, pero la comisión del proyecto no se pudo cobrar.");
    }
  }

  return { txids, note: notes.length ? notes.join(" ") : undefined };
}