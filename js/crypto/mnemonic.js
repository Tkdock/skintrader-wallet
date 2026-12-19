// frontend/js/crypto/mnemonic.js
// Frase semilla BIP39 usando solo Web Crypto (sin librerías externas).

const WORDLIST_URL = "./vendor/bip39-english.txt";
const VALID_LENGTHS = [12, 15, 18, 21, 24];

let WORDS = null;
let INDEX = null;

// ---------- Lista de palabras ----------
export async function loadWordlist() {
  if (WORDS) return WORDS;
  const res = await fetch(WORDLIST_URL);
  if (!res.ok) throw new Error("No se pudo cargar la lista de palabras");
  const text = await res.text();
  const words = text.split("\n").map((w) => w.trim()).filter(Boolean);

  // Comprobaciones de integridad
  if (words.length !== 2048 || words[0] !== "abandon" || words[2047] !== "zoo") {
    throw new Error("Lista de palabras inválida o alterada");
  }
  WORDS = words;
  INDEX = new Map(words.map((w, i) => [w, i]));
  return WORDS;
}

// ---------- Utilidades ----------
const toBits = (bytes) =>
  Array.from(bytes, (b) => b.toString(2).padStart(8, "0")).join("");

async function sha256(bytes) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
}

export function normalize(phrase) {
  return phrase.normalize("NFKD").trim().toLowerCase().split(/\s+/).join(" ");
}

// ---------- Generar frase ----------
// words: 12 (recomendado) o 24
export async function generateMnemonic(words = 12) {
  if (words !== 12 && words !== 24) throw new Error("Usa 12 o 24 palabras");
  await loadWordlist();

  const entropy = crypto.getRandomValues(new Uint8Array((words * 11 * 32) / 33 / 8));
  const hash = await sha256(entropy);
  const checksumBits = (entropy.length * 8) / 32;
  const bits = toBits(entropy) + toBits(hash).slice(0, checksumBits);

  const out = [];
  for (let i = 0; i < bits.length; i += 11) {
    out.push(WORDS[parseInt(bits.slice(i, i + 11), 2)]);
  }
  entropy.fill(0); // limpiar de memoria lo que se pueda
  return out.join(" ");
}

// ---------- Validar frase ----------
export async function validateMnemonic(phrase) {
  await loadWordlist();
  const words = normalize(phrase).split(" ");
  if (!VALID_LENGTHS.includes(words.length)) return false;

  let bits = "";
  for (const w of words) {
    const idx = INDEX.get(w);
    if (idx === undefined) return false;
    bits += idx.toString(2).padStart(11, "0");
  }

  const checksumLen = (words.length * 11) / 33;
  const entropyBits = bits.slice(0, bits.length - checksumLen);
  const checksum = bits.slice(bits.length - checksumLen);

  const entropy = new Uint8Array(entropyBits.length / 8);
  for (let i = 0; i < entropy.length; i++) {
    entropy[i] = parseInt(entropyBits.slice(i * 8, i * 8 + 8), 2);
  }
  const hash = await sha256(entropy);
  return toBits(hash).slice(0, checksumLen) === checksum;
}

// ---------- Frase -> semilla de 64 bytes ----------
export async function mnemonicToSeed(phrase, passphrase = "") {
  const clean = normalize(phrase);
  if (!(await validateMnemonic(clean))) throw new Error("Frase semilla inválida");

  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw", enc.encode(clean), "PBKDF2", false, ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: enc.encode("mnemonic" + passphrase.normalize("NFKD")),
      iterations: 2048,
      hash: "SHA-512",
    },
    key,
    512
  );
  return new Uint8Array(bits);
}

// ---------- Prueba rápida (solo desarrollo) ----------
// Vector oficial de BIP39: 11 veces "abandon" + "about"
export async function selfTest() {
  const phrase = "abandon ".repeat(11) + "about";
  const ok = await validateMnemonic(phrase);
  const seed = await mnemonicToSeed(phrase);
  const hex = Array.from(seed, (b) => b.toString(16).padStart(2, "0")).join("");
  const expected =
    "5eb00bbddcf069084889a8ab9155568165f5c453ccb85e70811aaed6f6da5fc" +
    "19a5ac40b389cd370d086206dec8aa6c43daea6690f20ad3d8d48b2d2ce9e38e4";
  return ok && hex === expected;
}