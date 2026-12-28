export async function leerProgreso(db, codigo, misionId) {
  const fila = await db.prepare(
    `SELECT estado, puntaje, pistas_usadas, intentos_clave, clave_encontrada, autorizacion_aceptada_en
     FROM progreso WHERE codigo_estudiante = ? AND mision_id = ?`
  ).bind(codigo, misionId).first();
  if (!fila) return null;
  return { ...fila, estado_serializado: fila.estado, estado: JSON.parse(fila.estado) };
}

export async function guardarResultado(db, codigo, misionId, anterior, resultado) {
  const nuevo = resultado.progreso;
  const estadoNuevo = JSON.stringify(nuevo.estado);
  const pistas = nuevo.pistas_usadas - anterior.pistas_usadas;
  const penalizacion = resultado.penalizacion ?? 0;
  if (estadoNuevo === JSON.stringify(anterior.estado) && pistas === 0 && penalizacion === 0) return "sin_cambios";
  if (!Number.isInteger(penalizacion) || penalizacion < 0 || !Number.isInteger(pistas) || pistas < 0 ||
      nuevo.puntaje !== Math.max(0, anterior.puntaje - penalizacion)) {
    throw new Error("Resultado de motor inválido.");
  }
  const fila = await db.prepare(
    `UPDATE progreso SET estado = ?, puntaje = MAX(0, puntaje - ?), pistas_usadas = pistas_usadas + ?
     WHERE codigo_estudiante = ? AND mision_id = ? AND estado = ?
       AND puntaje = ? AND pistas_usadas = ? AND autorizacion_aceptada_en IS ?
     RETURNING estado`
  ).bind(estadoNuevo, penalizacion, pistas, codigo, misionId, anterior.estado_serializado,
    anterior.puntaje, anterior.pistas_usadas, anterior.autorizacion_aceptada_en).first();
  // Ante un conflicto, no debe mostrarse la salida: hay que releer y reevaluar.
  return fila ? "actualizado" : "conflicto";
}

export async function registrarIntentoClave(db, codigo, misionId, correcta) {
  if (typeof correcta !== "boolean") throw new TypeError("Resultado de verificación inválido.");
  const fila = await db.prepare(
    `UPDATE progreso SET intentos_clave = intentos_clave + 1, clave_encontrada = ?
     WHERE codigo_estudiante = ? AND mision_id = ? AND intentos_clave < 10
       AND clave_encontrada = 0 AND autorizacion_aceptada_en IS NOT NULL
     RETURNING intentos_clave, clave_encontrada`
  ).bind(correcta ? 1 : 0, codigo, misionId).first();
  return fila || null;
}
