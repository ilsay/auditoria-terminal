"use strict";

const $ = id => document.getElementById(id);
const campos = ["condicion", "criterio", "causa", "efecto", "recomendacion"];
const pantallas = ["ingreso", "carta", "terminal", "hallazgo", "informe"];
const prefijoBorrador = "auditoria.borrador.";
const claveActivo = "auditoria.estudiante.activo";
let estadoActual = null;
let estudianteActual = null;
let pantallaAnterior = "terminal";
let ocupado = false;
let historial = [];
let posicionHistorial = 0;
let comandoPendiente = "";

class SesionCaducada extends Error {}
class ErrorSolicitud extends Error {}

function avisoAlmacenamiento() {
  $("aviso-almacenamiento").textContent = "No se pudo acceder al borrador guardado en esta pestaña. Conserva una copia de tu trabajo.";
  $("aviso-almacenamiento").hidden = false;
}

function leerAlmacenamiento(clave) {
  try {
    return sessionStorage.getItem(clave);
  } catch {
    avisoAlmacenamiento();
    return null;
  }
}

function guardarAlmacenamiento(clave, valor) {
  try {
    sessionStorage.setItem(clave, valor);
  } catch {
    avisoAlmacenamiento();
  }
}

function borrarAlmacenamiento(clave) {
  try {
    sessionStorage.removeItem(clave);
  } catch {
    avisoAlmacenamiento();
  }
}

function mensaje(texto) {
  $("mensaje").textContent = texto;
}

function mostrarPantalla(nombre) {
  for (const pantalla of pantallas) $(`pantalla-${pantalla}`).hidden = pantalla !== nombre;
  $("marcadores").hidden = nombre === "ingreso";
  const titulo = $(`titulo-${nombre}`);
  titulo.focus();
}

function actualizarContadores() {
  for (const campo of campos) $(`cuenta-${campo}`).textContent = `${$(campo).value.length} / 2000`;
}

function limpiarFormulario() {
  $("form-hallazgo").reset();
  actualizarContadores();
}

function guardarBorrador() {
  if (!estudianteActual) return;
  const datos = Object.fromEntries(campos.map(campo => [campo, $(campo).value]));
  guardarAlmacenamiento(prefijoBorrador + estudianteActual, JSON.stringify(datos));
}

function restaurarBorrador() {
  limpiarFormulario();
  const guardado = leerAlmacenamiento(prefijoBorrador + estudianteActual);
  if (!guardado) return;
  try {
    const datos = JSON.parse(guardado);
    if (!datos || typeof datos !== "object" || campos.some(campo => typeof datos[campo] !== "string" || datos[campo].length > 2000)) {
      throw new Error("Borrador inválido");
    }
    for (const campo of campos) $(campo).value = datos[campo];
    actualizarContadores();
  } catch {
    avisoAlmacenamiento();
  }
}

function cerrarVistaSesion(avisar) {
  estadoActual = null;
  estudianteActual = null;
  historial = [];
  posicionHistorial = 0;
  comandoPendiente = "";
  $("salida").textContent = "";
  $("comando").value = "";
  $("codigo").value = "";
  $("aceptacion").checked = false;
  $("aceptar").disabled = true;
  $("salir").hidden = true;
  $("puntaje").textContent = "—";
  $("pistas").textContent = "—";
  $("intentos").textContent = "—";
  limpiarFormulario();
  borrarAlmacenamiento(claveActivo);
  mostrarPantalla("ingreso");
  mensaje(avisar || "");
}

async function solicitar(ruta, datos) {
  let respuesta;
  const headers = {};
  if (estadoActual?.contexto_sesion && ruta !== "/api/ingreso") {
    headers["X-Contexto-Sesion"] = estadoActual.contexto_sesion;
  }
  if (datos !== undefined) headers["Content-Type"] = "application/json";
  try {
    respuesta = await fetch(ruta, {
      ...(datos === undefined ? {} : { method: "POST", body: JSON.stringify(datos) }),
      headers,
      cache: "no-store"
    });
  } catch {
    throw new ErrorSolicitud("No se pudo conectar. Comprueba tu conexión e inténtalo de nuevo.");
  }
  if (respuesta.status === 401 && ruta !== "/api/ingreso") {
    const avisar = Boolean(estudianteActual || leerAlmacenamiento(claveActivo));
    cerrarVistaSesion(avisar ? "Tu sesión venció. Vuelve a ingresar con el mismo código para recuperar tu borrador en esta pestaña." : "");
    throw new SesionCaducada();
  }
  if (!respuesta.ok) {
    let detalle;
    try {
      detalle = await respuesta.json();
    } catch {
      throw new ErrorSolicitud("No se pudo completar la solicitud.");
    }
    if (respuesta.status === 409 && detalle.sesion_cambiada === true) {
      cerrarVistaSesion("La sesión cambió. Vuelve a ingresar con el mismo código para recuperar tu borrador en esta pestaña.");
      throw new SesionCaducada();
    }
    throw new ErrorSolicitud(typeof detalle.error === "string" ? detalle.error : "No se pudo completar la solicitud.");
  }
  return respuesta;
}

function marcarOcupado(valor) {
  ocupado = valor;
  document.body.setAttribute("aria-busy", String(valor));
  $("comando").disabled = valor;
  for (const boton of document.querySelectorAll("button")) boton.disabled = valor;
  if (!valor) $("aceptar").disabled = !$("aceptacion").checked;
}

async function accion(funcion) {
  if (ocupado) return;
  marcarOcupado(true);
  try {
    await funcion();
  } catch (error) {
    if (!(error instanceof SesionCaducada)) {
      mensaje(error instanceof ErrorSolicitud ? error.message : "No se pudo completar la solicitud.");
    }
  } finally {
    marcarOcupado(false);
    if (!$("pantalla-terminal").hidden) $("comando").focus();
  }
}

function agregarSalida(texto) {
  const linea = document.createElement("p");
  linea.textContent = texto;
  $("salida").append(linea);
  $("salida").scrollTop = $("salida").scrollHeight;
}

function actualizarResumen(datos) {
  $("puntaje").textContent = String(datos.puntaje);
  $("pistas").textContent = String(datos.pistas_usadas);
  $("intentos").textContent = String(Math.max(0, 10 - datos.intentos_clave));
  const entorno = datos.estado;
  $("prompt").textContent = `${entorno.usuario || "sin-usuario"}@${entorno.equipo || "sin-equipo"}:${entorno.carpeta} $`;
}

function mostrarLista(id, elementos) {
  const lista = $(id);
  lista.textContent = "";
  for (const elemento of elementos) {
    const item = document.createElement("li");
    item.textContent = elemento;
    lista.append(item);
  }
}

function mostrarEstado(datos) {
  if (estudianteActual !== datos.codigo_estudiante) {
    estudianteActual = datos.codigo_estudiante;
    historial = [];
    posicionHistorial = 0;
    comandoPendiente = "";
    $("salida").textContent = "";
    agregarSalida("Explora el entorno autorizado y documenta tu hallazgo. Tu cuenta de acceso está en la carta. Escribe help para comenzar.");
    restaurarBorrador();
  }
  guardarAlmacenamiento(claveActivo, estudianteActual);
  estadoActual = datos;
  $("salir").hidden = false;
  $("nombre-mision").textContent = datos.titulo;
  $("descripcion-carta").textContent = datos.carta.descripcion;
  $("cuenta-equipo").textContent = datos.carta.cuenta_acceso.equipo;
  $("cuenta-usuario").textContent = datos.carta.cuenta_acceso.usuario;
  $("cuenta-contrasena").textContent = datos.carta.cuenta_acceso.contrasena;
  mostrarLista("permitidos", datos.carta.permitidos);
  mostrarLista("prohibidos", datos.carta.prohibidos);
  $("form-autorizacion").hidden = datos.autorizacion_aceptada;
  $("volver-carta").hidden = !datos.autorizacion_aceptada;
  $("abrir-hallazgo").hidden = !datos.clave_encontrada || datos.hallazgo_registrado;
  if (datos.hallazgo_registrado) {
    borrarAlmacenamiento(prefijoBorrador + estudianteActual);
    limpiarFormulario();
  }
  actualizarResumen(datos);
  if (!datos.autorizacion_aceptada) mostrarPantalla("carta");
  else if (datos.hallazgo_registrado) mostrarPantalla("informe");
  else if (datos.clave_encontrada) mostrarPantalla("hallazgo");
  else mostrarPantalla("terminal");
}

async function cargarEstado() {
  try {
    const respuesta = await solicitar("/api/estado");
    mostrarEstado(await respuesta.json());
    $("reintentar").hidden = true;
  } catch (error) {
    if (!(error instanceof SesionCaducada)) $("reintentar").hidden = false;
    throw error;
  }
}

$("form-ingreso").addEventListener("submit", evento => {
  evento.preventDefault();
  accion(async () => {
    mensaje("");
    await solicitar("/api/ingreso", { codigo: $("codigo").value });
    $("codigo").value = "";
    await cargarEstado();
  });
});

$("form-autorizacion").addEventListener("submit", evento => {
  evento.preventDefault();
  accion(async () => {
    mensaje("");
    await solicitar("/api/autorizacion", { aceptada: $("aceptacion").checked });
    await cargarEstado();
  });
});

$("aceptacion").addEventListener("change", () => {
  $("aceptar").disabled = !$("aceptacion").checked;
});

$("consultar-carta").addEventListener("click", () => {
  pantallaAnterior = "terminal";
  mostrarPantalla("carta");
});
$("volver-carta").addEventListener("click", () => mostrarPantalla(pantallaAnterior));
$("abrir-hallazgo").addEventListener("click", () => mostrarPantalla("hallazgo"));
$("terminal-desde-hallazgo").addEventListener("click", () => mostrarPantalla("terminal"));
$("reintentar").addEventListener("click", () => accion(cargarEstado));

$("comando").addEventListener("keydown", evento => {
  if (evento.key === "ArrowUp") {
    if (posicionHistorial === historial.length) comandoPendiente = $("comando").value;
    if (posicionHistorial > 0) posicionHistorial--;
    if (historial.length) $("comando").value = historial[posicionHistorial];
    evento.preventDefault();
  } else if (evento.key === "ArrowDown") {
    if (posicionHistorial < historial.length) posicionHistorial++;
    $("comando").value = posicionHistorial === historial.length ? comandoPendiente : historial[posicionHistorial];
    evento.preventDefault();
  }
});

$("form-comando").addEventListener("submit", evento => {
  evento.preventDefault();
  const texto = $("comando").value.trim();
  if (!texto || ocupado) return;
  historial.push(texto);
  posicionHistorial = historial.length;
  comandoPendiente = "";
  $("comando").value = "";
  if (texto.toLowerCase() === "clear") {
    $("salida").textContent = "";
    return;
  }
  accion(async () => {
    mensaje("");
    agregarSalida(`${$("prompt").textContent} ${texto}`);
    const respuesta = await solicitar("/api/comando", { comando: texto });
    const datos = await respuesta.json();
    agregarSalida(datos.salida);
    estadoActual = { ...estadoActual, ...datos };
    actualizarResumen(estadoActual);
    if (datos.clave_encontrada) await cargarEstado();
  });
});

for (const campo of campos) {
  $(campo).addEventListener("input", () => {
    actualizarContadores();
    guardarBorrador();
  });
}

$("form-hallazgo").addEventListener("submit", evento => {
  evento.preventDefault();
  const datos = Object.fromEntries(campos.map(campo => [campo, $(campo).value]));
  if (campos.some(campo => !datos[campo].trim())) {
    mensaje("Completa todos los campos antes de enviar.");
    return;
  }
  if (!window.confirm("El hallazgo solo se puede enviar una vez. ¿Deseas enviarlo?")) return;
  accion(async () => {
    mensaje("");
    await solicitar("/api/hallazgo", datos);
    borrarAlmacenamiento(prefijoBorrador + estudianteActual);
    limpiarFormulario();
    estadoActual.hallazgo_registrado = true;
    mostrarPantalla("informe");
    mensaje("Hallazgo registrado.");
  });
});

$("descargar").addEventListener("click", () => accion(async () => {
  mensaje("");
  const respuesta = await solicitar("/api/informe");
  const enlace = document.createElement("a");
  const url = URL.createObjectURL(await respuesta.blob());
  enlace.href = url;
  enlace.download = "informe.txt";
  enlace.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}));

$("salir").addEventListener("click", () => accion(async () => {
  mensaje("");
  await solicitar("/api/salir", {});
  borrarAlmacenamiento(prefijoBorrador + estudianteActual);
  cerrarVistaSesion("");
  mensaje("Sesión cerrada.");
}));

accion(cargarEstado);
