// frontend/js/chains/bnb.js
import { makeEvm } from "./evm.js";
const m = makeEvm("bnb");
export const { getAddress, isValidAddress, getBalances, estimateNetworkFee, send, selfTest } = m;