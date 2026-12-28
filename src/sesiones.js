const NOMBRE_COOKIE = "sesion";
const DURACION = 4 * 60 * 60;

function hex(bytes) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

async function hashIdentificador(id) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(id))));
}

export async function contextoSesion(hash) {
  return hashIdentificador(`contexto:${hash}`);
}

function identificador(request) {
  const cookies = (request.headers.get("Cookie") || "").split(";").map(parte => parte.trim());
  const valores = cookies.filter(parte => parte.startsWith(`${NOMBRE_COOKIE}=`));
  if (valores.length !== 1) return null;
  const id = valores[0].slice(NOMBRE_COOKIE.length + 1);
  return /^[a-f0-9]{64}$/.test(id) ? id : null;
}

export async function crearSesion(db, codigo) {
  const ahora = Math.floor(Date.now() / 1000);
  const vence = ahora + DURACION;
  const id = hex(crypto.getRandomValues(new Uint8Array(32)));
  const hash = await hashIdentificador(id);
  await db.prepare("DELETE FROM sesiones WHERE vence_en <= ?").bind(ahora).run();
  await db.prepare(
    "INSERT INTO sesiones (id_hash, codigo_estudiante, vence_en, creada_en) VALUES (?, ?, ?, ?)"
  ).bind(hash, codigo, vence, ahora).run();
  return `${NOMBRE_COOKIE}=${id}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${DURACION}; Expires=${new Date(vence * 1000).toUTCString()}`;
}

export async function obtenerSesion(db, request) {
  const id = identificador(request);
  if (!id) return null;
  const hash = await hashIdentificador(id);
  const fila = await db.prepare(
    "SELECT codigo_estudiante FROM sesiones WHERE id_hash = ? AND vence_en > ?"
  ).bind(hash, Math.floor(Date.now() / 1000)).first();
  return fila ? { codigo: fila.codigo_estudiante, hash } : null;
}

export async function eliminarSesion(db, hash) {
  await db.prepare("DELETE FROM sesiones WHERE id_hash = ?").bind(hash).run();
  return `${NOMBRE_COOKIE}=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`;
}
