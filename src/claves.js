import { formatoClaveValido } from "../public/compartido/formato-clave.js";

export async function crearClave(secreto, codigo, misionId) {
  if (typeof secreto !== "string" || !secreto || typeof codigo !== "string" || codigo.length < 10 ||
      typeof misionId !== "string" || !misionId) {
    throw new TypeError("Datos inválidos para generar la clave.");
  }
  const encoder = new TextEncoder();
  const llave = await crypto.subtle.importKey("raw", encoder.encode(secreto), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mensaje = encoder.encode(JSON.stringify([codigo, misionId]));
  const firma = new Uint8Array(await crypto.subtle.sign("HMAC", llave, mensaje));
  const hex = Array.from(firma.slice(0, 6), byte => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
  return `COOP-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}`;
}

export async function verificarClave(secreto, codigo, misionId, candidata) {
  if (!formatoClaveValido(candidata)) return false;
  candidata = candidata.toUpperCase();
  const esperada = await crearClave(secreto, codigo, misionId);
  let diferencia = 0;
  for (let i = 0; i < esperada.length; i++) diferencia |= esperada.charCodeAt(i) ^ candidata.charCodeAt(i);
  return diferencia === 0;
}
