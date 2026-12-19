// frontend/js/chains/ethereum.js
import { makeEvm } from "./evm.js";
const m = makeEvm("ethereum");
export const { getAddress, isValidAddress, getBalances, estimateNetworkFee, send, selfTest } = m;