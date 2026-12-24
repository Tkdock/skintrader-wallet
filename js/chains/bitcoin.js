// frontend/js/chains/bitcoin.js
// Bitcoin (direcciones bc1q... "SegWit nativo", BIP84).
// Usa vendor/bip32.js (derivación) y vendor/btc-signer.js (transacciones).
// Saldos, UTXOs y envío por la API pública de mempool.space.

import * as btc from "../../vendor/btc-signer.js";
import { HDKey } from "../../vendor/bip32.js";
import { NET, PATHS, IS_TESTNET } from "../config.js";
import { mnemonicToSeed } from "../crypto/mnemonic.js";
import { fromBaseUnits } from "../fees.js";

const NETWORK = IS_TESTNET ? btc.TEST_NETWORK : btc.NETWORK;

const DUST = 546n;            // por debajo de esto la red rechaza una salida
const VB_OVERHEAD = 11n;      // tamaño fijo de la transacción (vbytes)
const VB_INPUT = 68n;         // cada entrada P2WPKH
const VB_OUTPUT = 43n;        // salida de destino/comisión (peor caso, cualquier tipo)
const VB_CHANGE = 31n;        // salida de cambio P2WPKH
const MAX_NET_FEE = 100000n;  // tope de seguridad: 0.001 BTC de fee de red
const TIMEOUT_MS = 15000;

// ---------- Red (mempool.space) ----------
async function api(path, options = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${NET.bitcoin.api}${path}`, { ...options, signal: ctrl.signal });
    if (!res.ok) throw new Error(`Bitcoin API ${res.status}`);
    return res;
  } finally {
    clearTimeout(timer);
  }
}

// ---------- Claves y dirección ----------
async function derive(phrase, path = PATHS.bitcoin) {
  const seed = await mnemonicToSeed(phrase);
  const node = HDKey.fromMasterSeed(seed).derive(path);
  seed.fill(0);
  const priv = Uint8Array.from(node.privateKey);
  const pub = Uint8Array.from(node.publicKey);
  try { node.wipePrivateData(); } catch (_) { /* no todas las versiones lo tienen */ }
  return { priv, pub };
}

export async function getAddress(phrase) {
  const { priv, pub } = await derive(phrase);
  priv.fill(0);
  return btc.p2wpkh(pub, NETWORK).address;
}

export function isValidAddress(addr) {
  try {
    if (typeof addr !== "string" || addr.length < 14 || addr.length > 100) return false;
    btc.Address(NETWORK).decode(addr); // lanza si es inválida o de otra red
    return true;
  } catch (_) {
    return false;
  }
}

// ---------- Saldo ----------
export async function getBalances(address) {
  try {
    const j = await (await api(`/address/${address}`)).json();
    const sats = (s) => BigInt(s.funded_txo_sum) - BigInt(s.spent_txo_sum);
    const total = sats(j.chain_stats) + sats(j.mempool_stats);
    return { BTC: Number(total) / 1e8 };
  } catch (_) {
    return { BTC: null };
  }
}

// ---------- UTXOs y tarifa ----------
async function getUtxos(address) {
  const list = await (await api(`/address/${address}/utxo`)).json();
  return list
    .filter((u) => u.status && u.status.confirmed) // solo monedas ya confirmadas
    .map((u) => ({ txid: u.txid, vout: u.vout, value: BigInt(u.value) }));
}

async function getFeeRate() {
  const j = await (await api("/v1/fees/recommended")).json();
  const r = Number(j.halfHourFee);
  if (!isFinite(r) || r <= 0) throw new Error("Tarifa inválida");
  return Math.max(r, 1); // sat por vbyte
}

// ---------- Elegir entradas (puro: se puede probar sin red) ----------
export function planInputs(utxos, amountBase, feeBase, rate) {
  const withFee = feeBase >= DUST; // si es menor que el polvo, no se cobra
  const outs = 1n + (withFee ? 1n : 0n);
  const sorted = [...utxos].sort((a, b) => (a.value < b.value ? 1 : a.value > b.value ? -1 : 0));

  const picked = [];
  let sum = 0n;
  for (const u of sorted) {
    picked.push(u);
    sum += u.value;
    const vsize = VB_OVERHEAD + VB_INPUT * BigInt(picked.length) + VB_OUTPUT * outs + VB_CHANGE;
    let netFee = BigInt(Math.ceil(Number(vsize) * rate));
    const need = amountBase + (withFee ? feeBase : 0n) + netFee;
    if (sum >= need) {
      let change = sum - need;
      if (change < DUST) { netFee += change; change = 0n; } // el resto va al fee de red
      return { inputs: picked, netFee, change, feeOut: withFee ? feeBase : 0n };
    }
  }
  throw new Error("Saldo insuficiente (solo cuentan las monedas ya confirmadas).");
}

// ---------- Fee de red (para mostrar antes de confirmar) ----------
export async function estimateNetworkFee({ amountBase, feeBase, from }) {
  const [utxos, rate] = await Promise.all([getUtxos(from), getFeeRate()]);
  const p = planInputs(utxos, amountBase, feeBase, rate);
  return {
    nativeBase: p.netFee,
    text: `≈ ${fromBaseUnits(p.netFee, 8)} BTC (${rate} sat/vB)`,
  };
}

// ---------- Envío ----------
export async function send({ phrase, to, amountBase, feeBase, feeTo }) {
  if (!isValidAddress(to)) throw new Error("Dirección de destino inválida");
  if (amountBase < DUST) throw new Error("El monto es demasiado pequeño para Bitcoin.");

  const { priv, pub } = await derive(phrase);
  try {
    const me = btc.p2wpkh(pub, NETWORK);
    const [utxos, rate] = await Promise.all([getUtxos(me.address), getFeeRate()]);
    const p = planInputs(utxos, amountBase, feeBase, rate);
    if (p.netFee > MAX_NET_FEE) throw new Error("El fee de red es demasiado alto ahora. Inténtalo más tarde.");
    if (p.feeOut > 0n && !isValidAddress(feeTo)) throw new Error("Dirección de comisión no configurada");

    const tx = new btc.Transaction();
    for (const u of p.inputs) {
      tx.addInput({
        txid: u.txid,
        index: u.vout,
        witnessUtxo: { script: me.script, amount: u.value },
      });
    }
    tx.addOutputAddress(to, amountBase, NETWORK);
    if (p.feeOut > 0n) tx.addOutputAddress(feeTo, p.feeOut, NETWORK);
    if (p.change > 0n) tx.addOutputAddress(me.address, p.change, NETWORK);

    tx.sign(priv);
    tx.finalize();

    // Comprobación final: lo que sale = lo planeado
    const inSum = p.inputs.reduce((s, u) => s + u.value, 0n);
    const outSum = amountBase + p.feeOut + p.change;
    if (inSum - outSum !== p.netFee) throw new Error("La transacción no cuadra. No se envió.");

  // El id lo calculamos nosotros: es el mismo que tendra la red.
  let txid = tx.id;
  try {
    const res = await api("/tx", { method: "POST", headers: { "Content-Type": "text/plain" }, body: tx.hex });
    const back = (await res.text()).trim();
    if (/^[0-9a-f]{64}$/i.test(back)) txid = back; // si la red responde raro, nos quedamos con el nuestro
  } catch (e) {
    // 4xx: la red rechazó la transacción de forma clara, no salió nada.
    if (/Bitcoin API 4\d\d/.test(String((e && e.message) || ""))) throw e;
    // Otro fallo (se cortó la conexión, tardó demaciado): puede haber salido
    return {
      txids: [txid],
      note: "No se pudo confirmar que la red recibió el envío. Revisa el explorador antes de repetirlo.",
    };
  }
  return { txids: [txid] };
  } finally {
    priv.fill(0);
  }
}

// ---------- Autoprueba (vector oficial BIP84) ----------
// Frase de prueba pública "abandon ... about" -> primera dirección conocida.
export async function selfTest() {
  const phrase = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
  const { priv, pub } = await derive(phrase, "m/84'/0'/0'/0/0");
  priv.fill(0);
  const address = btc.p2wpkh(pub, btc.NETWORK).address;
  return { addrOk: address === "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu", address };
}