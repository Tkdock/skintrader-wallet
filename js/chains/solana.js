// frontend/js/chains/solana.js
// Derivación de clave (SLIP-0010 ed25519) + dirección + saldos.
// Requiere cargar vendor/solana-web3.min.js ANTES (crea window.solanaWeb3).

import { fromBaseUnits } from "../fees.js";
import { NET, TOK, PATHS } from "../config.js";
import { mnemonicToSeed } from "../crypto/mnemonic.js";

const enc = new TextEncoder();

function web3() {
  if (!globalThis.solanaWeb3) {
    throw new Error("Falta cargar vendor/solana-web3.min.js en index.html");
  }
  return globalThis.solanaWeb3;
}

// ---------- HMAC-SHA512 con Web Crypto ----------
async function hmac512(keyBytes, dataBytes) {
  const key = await crypto.subtle.importKey(
    "raw", keyBytes, { name: "HMAC", hash: "SHA-512" }, false, ["sign"]
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, dataBytes));
}

// ---------- SLIP-0010 para ed25519 (todo derivación endurecida) ----------
export async function slip10Ed25519(seed, path) {
  const parts = path.split("/");
  if (parts[0] !== "m") throw new Error("Ruta inválida");

  let I = await hmac512(enc.encode("ed25519 seed"), seed);
  let k = I.slice(0, 32);
  let c = I.slice(32);

  for (const p of parts.slice(1)) {
    if (!p.endsWith("'")) throw new Error("ed25519 solo admite rutas endurecidas (')");
    const index = (parseInt(p, 10) + 0x80000000) >>> 0;

    const data = new Uint8Array(37);
    data[0] = 0;
    data.set(k, 1);
    new DataView(data.buffer).setUint32(33, index, false);

    I = await hmac512(c, data);
    k.fill(0);
    k = I.slice(0, 32);
    c = I.slice(32);
  }
  c.fill(0);
  return k; // 32 bytes = clave privada
}

// ---------- Clave y dirección ----------
export async function getKeypair(phrase) {
  const seed = await mnemonicToSeed(phrase);
  const priv = await slip10Ed25519(seed, PATHS.solana);
  const kp = await web3().Keypair.fromSeed(priv); // en versiones nuevas es asíncrono
  seed.fill(0);
  priv.fill(0);
  return kp; // quien lo use debe hacer kp.secretKey.fill(0) al terminar
}

export async function getAddress(phrase) {
  const kp = await getKeypair(phrase);
  const address = kp.publicKey.toBase58();
  kp.secretKey.fill(0);
  return address;
}

export function isValidAddress(addr) {
  try {
    new (web3().PublicKey)(addr);
    return true;
  } catch (_) {
    return false;
  }
}

// ---------- Saldos ----------
let conn = null;
export function getConnection() {
  if (!conn) conn = new (web3().Connection)(NET.solana.rpc, "confirmed");
  return conn;
}

export async function getBalances(address) {
  const { PublicKey } = web3();
  const owner = new PublicKey(address);
  const c = getConnection();
  const out = { SOL: 0 };

  // SOL
  try {
    out.SOL = Number(await c.getBalance(owner)) / 1e9; // puede venir como BigInt
  } catch (_) {
    out.SOL = null; // null = no se pudo consultar
  }

  // Tokens (USDT, ST...)
  for (const [symbol, t] of Object.entries(TOK.solana)) {
    if (!isValidAddress(t.mint)) { out[symbol] = null; continue; } // aún sin configurar
    try {
      const res = await c.getParsedTokenAccountsByOwner(owner, { mint: new PublicKey(t.mint) });
    out[symbol] = res.value.reduce((sum, a) => {
      const ta = a.account.data.parsed.info.tokenAmount;
      return sum + Number(ta.uiAmountString ?? ta.uiAmount ?? 0);
      }, 0);
    } catch (_) {
      out[symbol] = null;
    }
  }
  return out;
}

// ---------- Prueba rápida ----------
export async function selfTest() {
  // 1) Vector oficial SLIP-0010 (ed25519): semilla 000102...0f, ruta m/0'
  const seed = Uint8Array.from(
    "000102030405060708090a0b0c0d0e0f".match(/../g).map((h) => parseInt(h, 16))
  );
  const k = await slip10Ed25519(seed, "m/0'");
  const hex = Array.from(k, (b) => b.toString(16).padStart(2, "0")).join("");
  const vectorOk =
    hex === "68e0fe46dfb67e368c75379acec591dad19df3cde26e63b93a8e704f1dade7a3";

  // 2) Dirección: válida y siempre la misma para la misma frase
  const phrase = "abandon ".repeat(11) + "about";
  const a1 = await getAddress(phrase);
  const a2 = await getAddress(phrase);
  const addrOk = a1 === a2 && isValidAddress(a1);

  return { vectorOk, addrOk, address: a1 };
}
// =====================================================
//                       ENVÍO
// =====================================================
// Sin @solana/spl-token: las instrucciones se arman a mano.

const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPSXZb";
const ATA_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const SYSTEM_PROGRAM = "11111111111111111111111111111111";
const TOKEN_ACCOUNT_SIZE = 165; // bytes de una cuenta de token estándar

function safeNumber(big) {
  if (big > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("Monto demasiado grande.");
  return Number(big);
}

function u64LE(big) {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, big, true);
  return b;
}

// ¿El token usa el programa estándar o Token-2022?
async function tokenProgramFor(mintPk) {
  const { PublicKey } = web3();
  const info = await getConnection().getAccountInfo(mintPk);
  if (!info) throw new Error("Ese token no existe en esta red.");
  const owner = info.owner.toBase58();
  if (owner !== TOKEN_PROGRAM && owner !== TOKEN_2022_PROGRAM) {
    throw new Error("Tipo de token no soportado.");
  }
  return new PublicKey(owner);
}

// Cuenta de token asociada (ATA) de un dueño para un token
// (en versiones nuevas de la librería la derivación es asíncrona)
async function findAta(ownerPk, mintPk, tokenProgramPk) {
  const { PublicKey } = web3();
  const seeds = [ownerPk.toBytes(), tokenProgramPk.toBytes(), mintPk.toBytes()];
  const programId = new PublicKey(ATA_PROGRAM);
  const res = PublicKey.findProgramAddressSync
    ? PublicKey.findProgramAddressSync(seeds, programId)
    : await PublicKey.findProgramAddress(seeds, programId);
  return res[0];
}

// Crear la cuenta de token del destinatario SI no existe (no falla si ya existe)
function ixCreateAta(payer, ata, owner, mint, tokenProgram) {
  const { TransactionInstruction, PublicKey } = web3();
  return new TransactionInstruction({
    programId: new PublicKey(ATA_PROGRAM),
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: ata, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: new PublicKey(SYSTEM_PROGRAM), isSigner: false, isWritable: false },
      { pubkey: tokenProgram, isSigner: false, isWritable: false },
    ],
    data: Uint8Array.of(1), // CreateIdempotent
  });
}

// TransferChecked: la red verifica que los decimales coincidan
function ixTransferChecked(source, mint, dest, owner, amount, decimals, tokenProgram) {
  const { TransactionInstruction } = web3();
  const data = new Uint8Array(10);
  data[0] = 12; // TransferChecked
  data.set(u64LE(amount), 1);
  data[9] = decimals;
  return new TransactionInstruction({
    programId: tokenProgram,
    keys: [
      { pubkey: source, isSigner: false, isWritable: true },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: dest, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: false },
    ],
    data,
  });
}

// Arma las instrucciones: envío + comisión del proyecto (una sola transacción)
async function buildSend({ ownerPk, symbol, to, amountBase, feeBase, feeTo }) {
  const { PublicKey, SystemProgram } = web3();
  const toPk = new PublicKey(to);
  const feePk = feeBase > 0n ? new PublicKey(feeTo) : null;
  const conn = getConnection();
  const ixs = [];
  let rentBase = 0n; // lo que cuesta abrir cuentas de token nuevas

  // --- SOL ---
  if (symbol === "SOL") {
    ixs.push(SystemProgram.transfer({
      fromPubkey: ownerPk, toPubkey: toPk, lamports: safeNumber(amountBase),
    }));
    if (feeBase > 0n) {
      ixs.push(SystemProgram.transfer({
        fromPubkey: ownerPk, toPubkey: feePk, lamports: safeNumber(feeBase),
      }));
    }
    return { ixs, rentBase };
  }

  // --- Tokens (USDT, ST...) ---
  const t = TOK.solana[symbol];
  if (!t || !isValidAddress(t.mint)) throw new Error("Token no configurado.");
  const mintPk = new PublicKey(t.mint);
  const tp = await tokenProgramFor(mintPk);
  const source = await findAta(ownerPk, mintPk, tp);
  const rent = BigInt(await conn.getMinimumBalanceForRentExemption(TOKEN_ACCOUNT_SIZE));

  const targets = [{ pk: toPk, amount: amountBase }];
  if (feeBase > 0n) targets.push({ pk: feePk, amount: feeBase });

  for (const tg of targets) {
    const dest = await findAta(tg.pk, mintPk, tp);
    if (!(await conn.getAccountInfo(dest))) {
      rentBase += rent;
      ixs.push(ixCreateAta(ownerPk, dest, tg.pk, mintPk, tp));
    }
    ixs.push(ixTransferChecked(source, mintPk, dest, ownerPk, tg.amount, t.decimals, tp));
  }
  return { ixs, rentBase };
}

// ---------- Fee de la red (lo que pide send.js) ----------
export async function estimateNetworkFee({ symbol, from, to, amountBase, feeBase, feeTo }) {
  const { Transaction, PublicKey } = web3();
  const ownerPk = new PublicKey(from);
  const conn = getConnection();

  const { ixs, rentBase } = await buildSend({ ownerPk, symbol, to, amountBase, feeBase, feeTo });

  const tx = new Transaction();
  tx.add(...ixs);
  tx.feePayer = ownerPk;
  tx.recentBlockhash = (await conn.getLatestBlockhash("confirmed")).blockhash;

  const res = await conn.getFeeForMessage(tx.compileMessage(), "confirmed");
  const txFee = BigInt(res.value ?? 5000); // 5000 lamports = fee base por firma

  const total = txFee + rentBase;
  const text =
    `≈ ${fromBaseUnits(total, 9)} SOL` +
    (rentBase > 0n ? " (incluye abrir cuenta de token)" : "");
  return { text, nativeBase: total };
}

// ---------- Esperar confirmación (consultando, sin WebSocket) ----------
// Devuelve "ok" | "failed" | "expired" | "pending"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForSignature(conn, sig, lastValidBlockHeight) {
  const limit = Number(lastValidBlockHeight);
  for (let i = 0; i < 45; i++) {
    let st = null;
    try {
      st = (await conn.getSignatureStatuses([sig])).value[0];
    } catch (_) { /* un fallo puntual de red: reintentar */ }

    if (st) {
      if (st.err) return "failed";
      if (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized") return "ok";
    } else {
      // Si la transacción no entró y ya pasó su plazo, nunca va a entrar
      try {
        const height = Number(await conn.getBlockHeight("confirmed"));
        if (limit && height > limit) {
          const last = (await conn.getSignatureStatuses([sig])).value[0];
          if (!last) return "expired";
        }
      } catch (_) {}
    }
    await sleep(1500);
  }
  return "pending";
}

// ---------- Enviar ----------
// Devuelve { txids: [firma], note?: "..." }
export async function send({ phrase, symbol, to, amountBase, feeBase, feeTo }) {
  const { Transaction } = web3();
  const conn = getConnection();
  const kp = await getKeypair(phrase);

  try {
    const { ixs } = await buildSend({
      ownerPk: kp.publicKey, symbol, to, amountBase, feeBase, feeTo,
    });

    const tx = new Transaction();
    tx.add(...ixs);
    tx.feePayer = kp.publicKey;
    const latest = await conn.getLatestBlockhash("confirmed");
    tx.recentBlockhash = latest.blockhash;
    await tx.sign(kp);                       // asíncrono en versiones nuevas
    const raw = await tx.serialize();        // idem

    // La red simula la transacción antes de aceptarla (preflight)
    let sig;
    try {
      sig = await conn.sendRawTransaction(raw, {
        preflightCommitment: "confirmed",
        maxRetries: 3,
      });
    } catch (e) {
      console.error(e);
      throw new Error("La red rechazó el envío. No se movió nada. Revisa tu saldo e inténtalo de nuevo.");
    }

    const status = await waitForSignature(conn, sig, latest.lastValidBlockHeight);
    if (status === "failed") {
      throw new Error("La red rechazó la transacción. Revisa el explorador para ver el detalle.");
    }
    if (status === "expired") {
      throw new Error("La transacción no llegó a entrar en la red. No se movió nada: puedes intentarlo de nuevo.");
    }
    if (status === "pending") {
      return {
        txids: [sig],
        note: "Aún no se pudo confirmar. Revisa el estado en el explorador antes de repetir el envío.",
      };
    }
    return { txids: [sig] };
  } finally {
    kp.secretKey.fill(0); // borrar la clave privada de memoria
  }
}