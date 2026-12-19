// frontend/js/config.js
// Configuración central de la wallet.
// Cambiar MODE a "mainnet" SOLO cuando todo esté probado y auditado.

export const MODE = "mainnet"; // "testnet" | "mainnet"

// ---------- Redes ----------
const NETWORKS = {
  testnet: {
    solana: {
      name: "Solana Devnet",
      rpc: "https://api.devnet.solana.com",
      explorer: "https://explorer.solana.com/tx/",
      explorerSuffix: "?cluster=devnet",
    },
    tron: {
      name: "Tron Nile",
      host: "https://nile.trongrid.io",
      explorer: "https://nile.tronscan.org/#/transaction/",
      explorerSuffix: "",
    },
    bitcoin: {
      name: "Bitcoin Testnet",
      api: "https://mempool.space/testnet4/api",
      explorer: "https://mempool.space/testnet4/tx/",
      explorerSuffix: "",
    },
    bnb: {
      name: "BNB Testnet",
      rpc: "https://data-seed-prebsc-1-s1.bnbchain.org:8545",
      chainId: 97,
      explorer: "https://testnet.bscscan.com/tx/",
      explorerSuffix: "",
    },
    ethereum: {
      name: "Ethereum Sepolia",
      rpc: "https://ethereum-sepolia-rpc.publicnode.com",
      chainId: 11155111,
      explorer: "https://sepolia.etherscan.io/tx/",
      explorerSuffix: "",
    },
  },
  mainnet: {
    solana: {
      name: "Solana",
      rpc: "https://api.mainnet-beta.solana.com",
      explorer: "https://explorer.solana.com/tx/",
      explorerSuffix: "",
    },
    tron: {
      name: "Tron",
      host: "https://api.trongrid.io",
      explorer: "https://tronscan.org/#/transaction/",
      explorerSuffix: "",
    },
    bitcoin: {
      name: "Bitcoin",
      api: "https://mempool.space/api",
      explorer: "https://mempool.space/tx/",
      explorerSuffix: "",
    },
    bnb: {
      name: "BNB Chain",
      rpc: "https://bsc-dataseed.bnbchain.org",
      chainId: 56,
      explorer: "https://bscscan.com/tx/",
      explorerSuffix: "",
    },
    ethereum: {
      name: "Ethereum",
      rpc: "https://ethereum-rpc.publicnode.com",
      chainId: 1,
      explorer: "https://etherscan.io/tx/",
      explorerSuffix: "",
    },
  },
};

// ---------- Tokens ----------
// IMPORTANTE: verifica cada dirección en el explorador oficial
// antes de pasar a mainnet. Una dirección equivocada = fondos perdidos.
const TOKENS = {
  testnet: {
    solana: {
      USDT: { mint: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU", decimals: 6 },
      ST: { mint: "PEGAR_MINT_DE_PRUEBA_ST", decimals: 9 },
    },
    tron: {
      USDT: { contract: "TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf", decimals: 6 },
    },
    bitcoin: {},
    bnb: {
      USDT: { contract: "0x337610d27c682E347C9cD60BD4b3b107C9d34dDd", decimals: 18 },
    },
    ethereum: {
      USDT: { contract: "0xaA8E23Fb1079EA71e0a56F48a2aA51851D8433D0", decimals: 6 },
    }, 
  },
  mainnet: {
    solana: {
      USDT: { mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", decimals: 6 },
      ST: { mint: "PEGAR_MINT_REAL_ST", decimals: 9 },
    },
    tron: {
      USDT: { contract: "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t", decimals: 6 },
    },
    bitcoin: {},
    bnb: {
      USDT: { contract: "0x55d398326f99059fF775485246999027B3197955", decimals: 18 },
    },
    ethereum: {
      USDT: { contract: "0xdAC17F958D2ee523a2206206994597C13D831ec7", decimals: 6 },
    },
  },
};

// ---------- Comisión del proyecto ----------
// Pequeña y siempre visible para el usuario antes de confirmar.
export const FEES = {
  percent: { solana: 0.5, tron: 0, bitcoin: 0.5, bnb: 0.5, ethereum: 0 },
  minUsd: 0,
  recipients: {
    solana: "byyhFoT4YsY2Re8HMDnviehwYfpNokU9C3RsiCFZATU",
    tron: "TRhR2W3txtgzePhcri9ytxc2P6tpYxHTz3",
    bitcoin: "bc1ppy58z85rumc2ljqlgpy23sts6y5xa4a8nzdhnm50cwstrvavmvhsnxerm8",
    // Dirección 0x... del proyecto para BNB (la de Ethereum no cobra por ahora)
    bnb: "0xa902692D0A178657d9f018bD9bccA3D5c718625a",
    ethereum: "0xa902692D0A178657d9f018bD9bccA3D5c718625a",
  },
};

// ---------- Derivación de claves (frase semilla -> direcciones) ----------
export const PATHS = {
  solana: "m/44'/501'/0'/0'",
  tron: "m/44'/195'/0'/0/0",
  // BTC: direcciones modernas bc1q... (BIP84). En pruebas se usa el tipo de moneda 1.
  bitcoin: MODE === "testnet" ? "m/84'/1'/0'/0/0" : "m/84'/0'/0'/0/0",
  bnb: "m/44'/60'/0'/0/0",
  ethereum: "m/44'/60'/0'/0/0",
};

// ---------- Seguridad ----------
export const SECURITY = {
  pinLength: 6,
  maxPinAttempts: 5,        // tras esto, bloqueo temporal
  lockMinutes: 15,
  autoLockSeconds: 120,     // bloquear tras inactividad
  pbkdf2Iterations: 600000, // coste del cifrado del PIN
};

// ---------- Backend (saldos y precios) ----------
export const API_URL = "https://skintrader-backend.onrender.com"; // cambiar al desplegar

// ---------- Exportaciones calculadas ----------
export const NET = NETWORKS[MODE];
export const TOK = TOKENS[MODE];
export const IS_TESTNET = MODE === "testnet";