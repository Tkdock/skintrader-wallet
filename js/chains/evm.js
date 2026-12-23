// frontend/js/chains/evm.js
// Redes tipo Ethereum (BNB Chain y Ethereum): misma dirección 0x..., mismo código.
// Usa vendor/ethers.js. Cada red se crea con makeEvm("bnb") o makeEvm("ethereum").

import * as ethers from "../../vendor/ethers.js";
import { NET, TOK, PATHS } from "../config.js";
import { mnemonicToSeed } from "../crypto/mnemonic.js";

const ERC20 = [
  "function balanceOf(address) view returns (uint256)",
  "function transfer(address,uint256) returns (bool)",
];
const IFACE = new ethers.Interface(ERC20);

const SYMBOL = { bnb: "BNB", ethereum: "ETH" };
const NATIVE_GAS = 21000n;
const TOKEN_GAS_FALLBACK = 100000n;
const MAX_GAS_PRICE = ethers.parseUnits("500", "gwei"); // tope de seguridad
const WAIT_MS = 120000;

export function makeEvm(key) {
  const cfg = () => NET[key];
  const native = SYMBOL[key];
  let provider = null;
  const prov = () => {
    if (!provider) {
      provider = new ethers.JsonRpcProvider(cfg().rpc, cfg().chainId, { staticNetwork: true });
    }
    return provider;
  };

  // ---------- Claves y dirección ----------
  async function wallet(phrase, path = PATHS[key]) {
    const seed = await mnemonicToSeed(phrase);
    const root = ethers.HDNodeWallet.fromSeed(seed);
    seed.fill(0);
    return root.derivePath(path.replace(/^m\//, ""));
  }

  async function getAddress(phrase) {
    return (await wallet(phrase)).address;
  }

  function isValidAddress(addr) {
    try {
      return typeof addr === "string" && addr.startsWith("0x") && ethers.isAddress(addr);
    } catch (_) {
      return false;
    }
  }

  // ---------- Saldos ----------
  async function getBalances(address) {
    const out = {};
    try {
      out[native] = Number(ethers.formatEther(await prov().getBalance(address)));
    } catch (_) {
      out[native] = null;
    }
    for (const [sym, t] of Object.entries(TOK[key] || {})) {
      if (!isValidAddress(t.contract)) { out[sym] = null; continue; }
      try {
        const c = new ethers.Contract(t.contract, ERC20, prov());
        out[sym] = Number(ethers.formatUnits(await c.balanceOf(address), t.decimals));
      } catch (_) {
        out[sym] = null;
      }
    }
    return out;
  }

  // ---------- Gas ----------
  async function gasParams() {
    const fd = await prov().getFeeData();
    let params;
    let price;
    // BNB Chain usa precio de gas simple; Ethereum usa el formato nuevo (EIP-1559)
    if (key !== "bnb" && fd.maxFeePerGas != null && fd.maxPriorityFeePerGas != null) {
      params = { type: 2, maxFeePerGas: fd.maxFeePerGas, maxPriorityFeePerGas: fd.maxPriorityFeePerGas };
      price = fd.maxFeePerGas;
    } else {
      price = fd.gasPrice;
      params = { gasPrice: fd.gasPrice };
    }
    if (!price || price <= 0n) throw new Error("No se pudo leer el precio del gas");
    if (price > MAX_GAS_PRICE) throw new Error("El gas está carísimo ahora. Inténtalo más tarde.");
    return { params, price };
  }

  async function gasFor(symbol, dest, from, amount) {
    try {
      if (symbol === native) {
        return await prov().estimateGas({ from, to: dest, value: amount });
      }
      const t = TOK[key][symbol];
      const c = new ethers.Contract(t.contract, ERC20, prov());
      return await c.transfer.estimateGas(dest, amount, { from });
    } catch (_) {
      return symbol === native ? NATIVE_GAS : TOKEN_GAS_FALLBACK;
    }
  }

  // ---------- Fee de red (para mostrar antes de confirmar) ----------
  async function estimateNetworkFee({ symbol, to, from, amountBase, feeBase, feeTo }) {
    const { price } = await gasParams();
    let gas = await gasFor(symbol, to, from, amountBase);
    if (feeBase > 0n) gas += await gasFor(symbol, feeTo, from, feeBase);
    gas = (gas * 12n) / 10n; // 20% de margen
    const total = gas * price;
    return {
      nativeBase: total,
      text: `≈ ${Number(ethers.formatEther(total)).toFixed(8)} ${native}`,
    };
  }

  // ---------- Envío ----------
  // Si hay comisión del proyecto son DOS transacciones, una detrás de otra:
  // primero el envío; solo si sale bien, la comisión.
  async function send({ phrase, symbol, to, amountBase, feeBase, feeTo }) {
    if (!isValidAddress(to)) throw new Error("Dirección de destino inválida");
    if (feeBase > 0n && !isValidAddress(feeTo)) throw new Error("Dirección de comisión no configurada");

    const isNative = symbol === native;
    const token = isNative ? null : (TOK[key] || {})[symbol];
    if (!isNative && !token) throw new Error(`Activo no soportado: ${symbol}`);
    if (token && to.toLowerCase() === token.contract.toLowerCase()) {
      throw new Error("No envíes tokens a la dirección del propio token: se pierden.");
    }

    const w = await wallet(phrase);
    const signer = w.connect(prov());
    const from = w.address;
    const { params } = await gasParams();
    let nonce = await prov().getTransactionCount(from, "pending");
    const txids = [];

    // Devuelve "ok" o "pending" (no confirmó a tiempo); lanza si la red la rechaza
    async function one(dest, amount, label) {
      const gas = ((await gasFor(symbol, dest, from, amount)) * 12n) / 10n;
      const req = isNative
        ? { to: ethers.getAddress(dest), value: amount }
        : { to: token.contract, data: IFACE.encodeFunctionData("transfer", [ethers.getAddress(dest), amount]), value: 0n };
      const tx = await signer.sendTransaction({
        ...req, ...params, gasLimit: gas, nonce: nonce++, chainId: cfg().chainId,
      });
      txids.push(tx.hash);
      let rc;
      try {
        rc = await tx.wait(1, WAIT_MS);
      } catch (e) {
        // la transacción YA salió. Si falla la consulta de confirmación (el nodo público
        // se satura, se cae la conexión...) no es un error del envío: queda "pendiente".
        // Solo es rechazo si la red lo dice de forma clara.
        if (e && (e.code === "CALL_EXCEPTION" || e.code === "TRANSACTION_REPLACED")
            && e.receipt && e.receipt.status === 0){
          throw new Error(`La red rechazó la transacción (${label}).`);
        }
         return "pending";
      }   
      if (!rc || rc.status !== 1) throw new Error(`La red rechazó la transacción (${label}).`);
      return "ok";
    }

    const main = await one(to, amountBase, "envío");
    if (main === "pending") {
      return { txids, note: "El envío aún no se confirma. La comisión del proyecto no se cobró." };
    }
    let note;
    if (feeBase > 0n) {
      try {
        const st = await one(feeTo, feeBase, "comisión");
        if (st === "pending") note = "La comisión del proyecto aún no se confirma.";
      } catch (_) {
        note = "El envío salió bien, pero no se pudo cobrar la comisión del proyecto.";
      }
    }
    return { txids, note };
  }

  // ---------- Autoprueba (vector conocido) ----------
  async function selfTest() {
    const phrase = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
    const w = await wallet(phrase, "m/44'/60'/0'/0/0");
    return { addrOk: w.address === "0x9858EfFD232B4033E47d90003D41EC34EcaEda94", address: w.address };
  }

  return { getAddress, isValidAddress, getBalances, estimateNetworkFee, send, selfTest };
}