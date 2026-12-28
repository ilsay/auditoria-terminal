import { crearClave, verificarClave } from "./claves.js";
import { ejecutarComando } from "../public/compartido/motor.js";
import { guardarResultado, leerProgreso, registrarIntentoClave } from "./progreso.js";
import { contextoSesion, crearSesion, eliminarSesion, obtenerSesion } from "./sesiones.js";

const MISION_ID = "mision-1";
const MAX_CUERPO = 65536;
const CABECERAS = {
  "Cache-Control": "no-store",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer"
};
const RUTAS = {
  "/api/ingreso": "POST",
  "/api/autorizacion": "POST",
  "/api/comando": "POST",
  "/api/hallazgo": "POST",
  "/api/salir": "POST",
  "/api/estado": "GET",
  "/api/informe": "GET"
};

function respuesta(datos, estado = 200, adicionales = {}) {
  return new Response(JSON.stringify(datos), {
    status: estado,
    headers: { ...CABECERAS, "Content-Type": "application/json; charset=utf-8", ...adicionales }
  });
}

function error(mensaje, estado) {
  return respuesta({ error: mensaje }, estado);
}

function camposExactos(datos, campos) {
  return datos !== null && typeof datos === "object" && !Array.isArray(datos) &&
    Object.keys(datos).length === campos.length && campos.every(campo => Object.hasOwn(datos, campo));
}

async function leerCuerpo(request) {
  const longitud = request.headers.get("Content-Length");
  if (longitud !== null && (!/^\d+$/.test(longitud) || Number(longitud) > MAX_CUERPO)) return null;
  if (!request.body) return null;
  const lector = request.body.getReader();
  const partes = [];
  let total = 0;
  while (true) {
    const { done, value } = await lector.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_CUERPO) {
      await lector.cancel();
      return null;
    }
    partes.push(value);
  }
  const bytes = new Uint8Array(total);
  let posicion = 0;
  for (const parte of partes) {
    bytes.set(parte, posicion);
    posicion += parte.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
}

function resumen(progreso) {
  return {
    puntaje: progreso.puntaje,
    pistas_usadas: progreso.pistas_usadas,
    intentos_clave: progreso.intentos_clave,
    clave_encontrada: Boolean(progreso.clave_encontrada),
    autorizacion_aceptada: progreso.autorizacion_aceptada_en != null
  };
}

function estadoVisible(progreso) {
  return {
    equipo: progreso.estado.equipo || null,
    usuario: progreso.estado.usuario || null,
    carpeta: progreso.estado.carpeta || "/"
  };
}

async function ingreso(db, datos) {
  if (!camposExactos(datos, ["codigo"]) || typeof datos.codigo !== "string") {
    return error("No se pudo iniciar sesión.", 401);
  }
  const codigo = datos.codigo.replace(/\s/g, "");
  if (!/^[A-Za-z0-9-]{10,128}$/.test(codigo)) return error("No se pudo iniciar sesión.", 401);
  const estudiante = await db.prepare("SELECT codigo FROM estudiantes WHERE codigo = ?").bind(codigo.toUpperCase()).first();
  if (!estudiante) return error("No se pudo iniciar sesión.", 401);
  await db.prepare(
    "INSERT OR IGNORE INTO progreso (codigo_estudiante, mision_id) VALUES (?, ?)"
  ).bind(estudiante.codigo, MISION_ID).run();
  const cookie = await crearSesion(db, estudiante.codigo);
  return respuesta({ mensaje: "Sesión iniciada." }, 200, { "Set-Cookie": cookie });
}

async function ejecutar(db, env, mision, codigo, comando) {
  if (typeof comando !== "string" || !comando.trim() || comando.length > 200) {
    return error("El comando debe tener entre 1 y 200 caracteres.", 400);
  }
  for (let reintentos = 0; reintentos <= 3; reintentos++) {
    const progreso = await leerProgreso(db, codigo, MISION_ID);
    if (!progreso) return error("No se pudo completar la solicitud.", 409);
    const resultado = ejecutarComando(mision, progreso, comando);
    if (resultado.accion?.tipo === "enviar_clave") {
      const correcta = await verificarClave(env.FLAG_KEY, codigo, MISION_ID, resultado.accion.valor);
      const intento = await registrarIntentoClave(db, codigo, MISION_ID, correcta);
      if (!intento) continue;
      const actualizado = await leerProgreso(db, codigo, MISION_ID);
      return respuesta({
        salida: correcta ? "Clave correcta. Ya puedes registrar el hallazgo." : "Clave incorrecta.",
        ...resumen(actualizado),
        estado: estadoVisible(actualizado)
      });
    }
    const guardado = await guardarResultado(db, codigo, MISION_ID, progreso, resultado);
    if (guardado === "conflicto") continue;
    let salida = resultado.salida;
    if (salida.includes("{{CLAVE}}")) {
      salida = salida.replaceAll("{{CLAVE}}", await crearClave(env.FLAG_KEY, codigo, MISION_ID));
    }
    return respuesta({ salida, ...resumen(resultado.progreso), estado: estadoVisible(resultado.progreso) });
  }
  return error("El estado cambió durante la operación. Vuelve a intentarlo.", 409);
}

async function guardarHallazgo(db, codigo, datos) {
  const campos = ["condicion", "criterio", "causa", "efecto", "recomendacion"];
  if (!camposExactos(datos, campos) || campos.some(campo =>
    typeof datos[campo] !== "string" || !datos[campo].trim() || datos[campo].length > 2000
  )) return error("Completa los cinco campos con un máximo de 2000 caracteres cada uno.", 400);
  const valores = campos.map(campo => datos[campo].trim());
  const fila = await db.prepare(
    `INSERT OR IGNORE INTO hallazgos
       (codigo_estudiante, mision_id, condicion, criterio, causa, efecto, recomendacion, creado_en)
     SELECT codigo_estudiante, mision_id, ?, ?, ?, ?, ?, ? FROM progreso
     WHERE codigo_estudiante = ? AND mision_id = ? AND clave_encontrada = 1
     RETURNING creado_en`
  ).bind(...valores, Math.floor(Date.now() / 1000), codigo, MISION_ID).first();
  if (!fila) return error("No se puede registrar el hallazgo.", 409);
  return respuesta({ mensaje: "Hallazgo registrado." }, 201);
}

async function informe(db, codigo, mision) {
  const fila = await db.prepare(
    `SELECT p.puntaje, p.pistas_usadas, h.condicion, h.criterio, h.causa, h.efecto, h.recomendacion, h.creado_en
     FROM hallazgos h JOIN progreso p
       ON p.codigo_estudiante = h.codigo_estudiante AND p.mision_id = h.mision_id
     WHERE h.codigo_estudiante = ? AND h.mision_id = ?`
  ).bind(codigo, MISION_ID).first();
  if (!fila) return error("El informe todavía no está disponible.", 404);
  const fecha = new Intl.DateTimeFormat("es-DO", {
    timeZone: "America/Santo_Domingo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23"
  }).format(new Date(fila.creado_en * 1000));
  const texto = `Informe de auditoría simulada
Misión: ${mision.titulo}
Código del estudiante: ${codigo}
Fecha y hora de registro: ${fecha} (America/Santo_Domingo)
Puntaje: ${fila.puntaje}
Pistas usadas: ${fila.pistas_usadas}

Condición: ${fila.condicion}
Criterio: ${fila.criterio}
Causa: ${fila.causa}
Efecto: ${fila.efecto}
Recomendación: ${fila.recomendacion}

Puntaje orientativo, sujeto a revisión del docente
`;
  return new Response(texto, {
    headers: {
      ...CABECERAS,
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Disposition": 'attachment; filename="informe.txt"'
    }
  });
}

export async function atenderApi(request, env) {
  try {
    const url = new URL(request.url);
    if (!Object.hasOwn(RUTAS, url.pathname)) return error("Ruta no disponible.", 404);
    if (url.search) return error("Parámetros de consulta no permitidos.", 400);
    if (request.method !== RUTAS[url.pathname]) return error("Método no permitido.", 405);
    let datos;
    if (request.method === "POST") {
      if (request.headers.get("Origin") !== url.origin) return error("Solicitud no permitida.", 403);
      if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("Content-Type") || "")) {
        return error("Se requiere contenido JSON.", 415);
      }
      datos = await leerCuerpo(request);
      if (datos === null) return error("Cuerpo de solicitud inválido o demasiado grande.", 400);
    }
    if (typeof env.FLAG_KEY !== "string" || !env.FLAG_KEY.trim()) {
      return error("Servicio no disponible.", 503);
    }
    const mision = await env.MISIONES.get(MISION_ID, "json");
    if (!mision || mision.id !== MISION_ID) return error("Servicio no disponible.", 503);
    const db = env.DB;
    if (url.pathname === "/api/ingreso") return await ingreso(db, datos);
    const sesion = await obtenerSesion(db, request);
    if (!sesion) return error("Sesión no válida o vencida.", 401);
    const contextoSolicitado = request.headers.get("X-Contexto-Sesion");
    const contexto = contextoSolicitado !== null || url.pathname === "/api/estado"
      ? await contextoSesion(sesion.hash) : null;
    if (contextoSolicitado !== null && contextoSolicitado !== contexto) {
      return respuesta({ error: "La sesión cambió. Vuelve a ingresar.", sesion_cambiada: true }, 409);
    }
    const codigo = sesion.codigo;
    if (url.pathname === "/api/salir") {
      if (!camposExactos(datos, [])) return error("Cuerpo de solicitud inválido.", 400);
      const cookie = await eliminarSesion(db, sesion.hash);
      return respuesta({ mensaje: "Sesión cerrada." }, 200, { "Set-Cookie": cookie });
    }
    if (url.pathname === "/api/autorizacion") {
      if (!camposExactos(datos, ["aceptada"]) || datos.aceptada !== true) return error("Debes aceptar la autorización.", 400);
      await db.prepare(
        `UPDATE progreso SET autorizacion_aceptada_en = ?
         WHERE codigo_estudiante = ? AND mision_id = ? AND autorizacion_aceptada_en IS NULL`
      ).bind(Math.floor(Date.now() / 1000), codigo, MISION_ID).run();
      return respuesta({ mensaje: "Autorización aceptada." });
    }
    if (url.pathname === "/api/comando") {
      if (!camposExactos(datos, ["comando"])) return error("Cuerpo de solicitud inválido.", 400);
      return await ejecutar(db, env, mision, codigo, datos.comando);
    }
    if (url.pathname === "/api/hallazgo") return await guardarHallazgo(db, codigo, datos);
    if (url.pathname === "/api/informe") return await informe(db, codigo, mision);
    const progreso = await leerProgreso(db, codigo, MISION_ID);
    if (!progreso) return error("No se pudo completar la solicitud.", 409);
    const hallazgo = await db.prepare(
      "SELECT EXISTS(SELECT 1 FROM hallazgos WHERE codigo_estudiante = ? AND mision_id = ?) AS registrado"
    ).bind(codigo, MISION_ID).first();
    return respuesta({
      titulo: mision.titulo,
      carta: mision.carta,
      codigo_estudiante: codigo,
      contexto_sesion: contexto,
      hallazgo_registrado: Boolean(hallazgo.registrado),
      ...resumen(progreso),
      estado: estadoVisible(progreso)
    });
  } catch {
    console.error("Error interno de la API.");
    return error("Servicio no disponible.", 503);
  }
}
