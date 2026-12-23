// frontend/sw.js
// Guarda la app para que abra rápido y sin conexión.
// REGLA: nunca se guarda nada de las redes (saldos, RPC, precios).

const VERSION = "stw-v1.4";   // súbelo (v2, v3...) cada vez que cambies archivos

const SHELL = [
  "./", "./index.html", "./manifest.json", "./css/style.css",
  "./vendor/solana-web3.min.js", "./vendor/tronweb.js",
  "./vendor/qrcode.js", "./vendor/bip39-english.txt",
  "./js/app.js", "./js/config.js", "./js/fees.js", "./js/api.js",
  "./js/crypto/mnemonic.js", "./js/crypto/vault.js", "./js/crypto/pin.js",
  "./js/chains/solana.js", "./js/chains/tron.js",
  "./js/views/welcome.js", "./js/views/seed.js", "./js/views/pin-screen.js",
  "./js/views/home.js", "./js/views/send.js", "./js/views/receive.js",
  "./icons/icon-192.png", "./icons/icon-512.png",
  "./icons/logo.png",
  "./icons/sol.png", "./icons/usdt.png", "./icons/trx.png",
  "./icons/btc.png",
  "./icons/st.png",
  "./icons/bnb.png", "./icons/eth.png", "./vendor/ethers.js",
  "./js/chains/evm.js", "./js/chains/bnb.js", "./js/chains/ethereum.js",
  "./vendor/btc-signer.js", "./vendor/bip32.js",
  "./js/chains/bitcoin.js", "./js/chains/registry.js", "./js/chains/meta.js",
  "./js/install.js", "./js/history.js", "./js/view/history.js,"
];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    // Uno a uno: si falta un archivo (p. ej. los iconos), no se cae todo
    await Promise.all(SHELL.map((url) => cache.add(url).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // Solo GET de nuestro propio sitio. Todo lo demás (redes, backend) va directo.
  if (req.method !== "GET" || url.origin !== self.location.origin) return;

  // Primero la red (así siempre ves la versión nueva); si no hay conexión, la copia guardada
  event.respondWith((async () => {
    try {
      const fresh = await fetch(req);
      if (fresh.ok) {
        const cache = await caches.open(VERSION);
        cache.put(req, fresh.clone());
      }
      return fresh;
    } catch (_) {
      const cached = await caches.match(req);
      if (cached) return cached;
      throw _;
    }
  })());
});