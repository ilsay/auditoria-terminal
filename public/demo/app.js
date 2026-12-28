import { ejecutarComando } from "../compartido/motor.js";
import { formatoClaveValido } from "../compartido/formato-clave.js";

const $ = id => document.getElementById(id);
const claveAlmacenamiento = "auditoria.demo.v1";
const campos = ["condicion", "criterio", "causa", "efecto", "recomendacion"];
const pantallas = ["carta", "terminal", "hallazgo", "informe"];
const bienvenida = "Explora el entorno autorizado y documenta tu hallazgo. La cuenta de acceso está en la carta. Escribe help para comenzar.";
let mision;
let datos;
let pantallaAnterior = "terminal";
let posicionHistorial = 0;
let comandoPendiente = "";

function nuevaClave() {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
  return `COOP-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}`;
}

function nuevaDemo() {
  return {
    clave: nuevaClave(),
    progreso: {
      estado: {}, puntaje: 100, pistas_usadas: 0, intentos_clave: 0,
      clave_encontrada: false, autorizacion_aceptada_en: null
    },
    borrador: Object.fromEntries(campos.map(campo => [campo, ""])),
    hallazgo: null,
    lineas: [bienvenida],
    historial: []
  };
}

function avisoAlmacenamiento(texto) {
  $("aviso-almacenamiento").textContent = texto;
  $("aviso-almacenamiento").hidden = false;
}

function guardar() {
  try {
    sessionStorage.setItem(claveAlmacenamiento, JSON.stringify(datos));
    $("aviso-almacenamiento").hidden = true;
  } catch {
    avisoAlmacenamiento("No se pudo guardar el progreso en esta pestaña. Si recargas o cierras la página, podrías perderlo.");
  }
}

function datosValidos(valor) {
  const progreso = valor?.progreso;
  const textosValidos = objeto => objeto && campos.every(campo =>
    typeof objeto[campo] === "string" && objeto[campo].length <= 2000
  );
  return valor && formatoClaveValido(valor.clave) && progreso &&
    progreso.estado && typeof progreso.estado === "object" &&
    Number.isInteger(progreso.puntaje) && Number.isInteger(progreso.pistas_usadas) &&
    Number.isInteger(progreso.intentos_clave) && typeof progreso.clave_encontrada === "boolean" &&
    (progreso.autorizacion_aceptada_en === null || Number.isInteger(progreso.autorizacion_aceptada_en)) &&
    textosValidos(valor.borrador) && (valor.hallazgo === null || textosValidos(valor.hallazgo)) &&
    Array.isArray(valor.lineas) && valor.lineas.every(linea => typeof linea === "string") &&
    Array.isArray(valor.historial) && valor.historial.every(comando => typeof comando === "string");
}

function cargar() {
  let guardado;
  try {
    guardado = sessionStorage.getItem(claveAlmacenamiento);
  } catch {
    avisoAlmacenamiento("No se pudo acceder al almacenamiento de esta pestaña. El progreso se perderá al recargar o cerrar la página.");
    return nuevaDemo();
  }
  if (guardado === null) {
    const inicial = nuevaDemo();
    datos = inicial;
    guardar();
    return inicial;
  }
  try {
    const anterior = JSON.parse(guardado);
    if (!datosValidos(anterior)) throw new Error("Progreso inválido.");
    return anterior;
  } catch {
    avisoAlmacenamiento("El progreso guardado no es válido. Usa Reiniciar demo para comenzar de nuevo.");
    return null;
  }
}

function mostrarPantalla(nombre) {
  for (const pantalla of pantallas) $(`pantalla-${pantalla}`).hidden = pantalla !== nombre;
  $(`titulo-${nombre}`).focus();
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

function mostrarCarta() {
  $("nombre-mision").textContent = mision.titulo;
  $("descripcion-carta").textContent = mision.carta.descripcion;
  $("cuenta-equipo").textContent = mision.carta.cuenta_acceso.equipo;
  $("cuenta-usuario").textContent = mision.carta.cuenta_acceso.usuario;
  $("cuenta-contrasena").textContent = mision.carta.cuenta_acceso.contrasena;
  mostrarLista("permitidos", mision.carta.permitidos);
  mostrarLista("prohibidos", mision.carta.prohibidos);
  $("form-autorizacion").hidden = datos.progreso.autorizacion_aceptada_en !== null;
  $("volver-carta").hidden = datos.progreso.autorizacion_aceptada_en === null;
}

function mostrarResumen() {
  const progreso = datos.progreso;
  $("puntaje").textContent = String(progreso.puntaje);
  $("pistas").textContent = String(progreso.pistas_usadas);
  $("intentos").textContent = String(Math.max(0, 10 - progreso.intentos_clave));
  $("prompt").textContent = `${progreso.estado.usuario || "sin-usuario"}@${progreso.estado.equipo || "sin-equipo"}:${progreso.estado.carpeta || "/"} $`;
  $("abrir-hallazgo").hidden = !progreso.clave_encontrada || datos.hallazgo !== null;
}

function mostrarSalida() {
  $("salida").textContent = "";
  for (const texto of datos.lineas) {
    const linea = document.createElement("p");
    linea.textContent = texto;
    $("salida").append(linea);
  }
  $("salida").scrollTop = $("salida").scrollHeight;
}

function mostrarBorrador() {
  for (const campo of campos) {
    $(campo).value = datos.borrador[campo];
    $(`cuenta-${campo}`).textContent = `${datos.borrador[campo].length} / 2000`;
  }
}

function mostrarDemo() {
  mostrarCarta();
  mostrarResumen();
  mostrarSalida();
  mostrarBorrador();
  posicionHistorial = datos.historial.length;
  if (datos.progreso.autorizacion_aceptada_en === null) mostrarPantalla("carta");
  else if (datos.hallazgo) mostrarPantalla("informe");
  else if (datos.progreso.clave_encontrada) mostrarPantalla("hallazgo");
  else mostrarPantalla("terminal");
}

$("reiniciar").addEventListener("click", () => {
  if (!mision || !window.confirm("Se borrará el progreso de esta demo en esta pestaña. ¿Deseas reiniciar?")) return;
  datos = nuevaDemo();
  $("aceptacion").checked = false;
  $("comando").value = "";
  $("mensaje").textContent = "";
  pantallaAnterior = "terminal";
  comandoPendiente = "";
  guardar();
  mostrarDemo();
});

$("form-autorizacion").addEventListener("submit", evento => {
  evento.preventDefault();
  if (!datos || !$("aceptacion").checked) return;
  datos.progreso.autorizacion_aceptada_en = Math.floor(Date.now() / 1000);
  guardar();
  mostrarCarta();
  mostrarPantalla("terminal");
});

$("consultar-carta").addEventListener("click", () => {
  pantallaAnterior = "terminal";
  mostrarPantalla("carta");
});
$("volver-carta").addEventListener("click", () => mostrarPantalla(pantallaAnterior));
$("abrir-hallazgo").addEventListener("click", () => mostrarPantalla("hallazgo"));
$("terminal-desde-hallazgo").addEventListener("click", () => mostrarPantalla("terminal"));

$("comando").addEventListener("keydown", evento => {
  if (!datos) return;
  if (evento.key === "ArrowUp") {
    if (posicionHistorial === datos.historial.length) comandoPendiente = $("comando").value;
    if (posicionHistorial > 0) posicionHistorial--;
    if (datos.historial.length) $("comando").value = datos.historial[posicionHistorial];
    evento.preventDefault();
  } else if (evento.key === "ArrowDown") {
    if (posicionHistorial < datos.historial.length) posicionHistorial++;
    $("comando").value = posicionHistorial === datos.historial.length ? comandoPendiente : datos.historial[posicionHistorial];
    evento.preventDefault();
  }
});

$("form-comando").addEventListener("submit", evento => {
  evento.preventDefault();
  if (!datos) return;
  const texto = $("comando").value.trim();
  if (!texto) return;
  datos.historial.push(texto);
  posicionHistorial = datos.historial.length;
  comandoPendiente = "";
  $("comando").value = "";
  $("mensaje").textContent = "";
  if (texto.toLowerCase() === "clear") {
    datos.lineas = [];
  } else {
    datos.lineas.push(`${$("prompt").textContent} ${texto}`);
    const resultado = ejecutarComando(mision, datos.progreso, texto);
    datos.progreso = resultado.progreso;
    let salida = resultado.salida;
    if (resultado.accion?.tipo === "enviar_clave") {
      const correcta = resultado.accion.valor === datos.clave;
      datos.progreso.intentos_clave++;
      datos.progreso.clave_encontrada = correcta;
      salida = correcta ? "Clave correcta. Ya puedes registrar el hallazgo." : "Clave incorrecta.";
    }
    datos.lineas.push(salida.replaceAll("{{CLAVE}}", datos.clave));
  }
  guardar();
  mostrarResumen();
  mostrarSalida();
  if (datos.progreso.clave_encontrada) mostrarPantalla("hallazgo");
  else $("comando").focus();
});

for (const campo of campos) {
  $(campo).addEventListener("input", () => {
    if (!datos) return;
    datos.borrador[campo] = $(campo).value;
    $(`cuenta-${campo}`).textContent = `${$(campo).value.length} / 2000`;
    guardar();
  });
}

$("form-hallazgo").addEventListener("submit", evento => {
  evento.preventDefault();
  if (!datos || !datos.progreso.clave_encontrada || datos.hallazgo) return;
  const hallazgo = Object.fromEntries(campos.map(campo => [campo, $(campo).value.trim()]));
  if (campos.some(campo => !hallazgo[campo] || hallazgo[campo].length > 2000)) {
    $("mensaje").textContent = "Completa los cinco campos con un máximo de 2000 caracteres cada uno.";
    return;
  }
  if (!window.confirm("El hallazgo solo se puede registrar una vez en esta demo. ¿Deseas continuar?")) return;
  datos.hallazgo = hallazgo;
  guardar();
  $("mensaje").textContent = "Hallazgo registrado solo en esta pestaña.";
  mostrarPantalla("informe");
});

$("descargar").addEventListener("click", () => {
  if (!datos?.hallazgo) return;
  const hallazgo = datos.hallazgo;
  const texto = `Informe de auditoría simulada - DEMOSTRACIÓN
Misión: ${mision.titulo}
Puntaje de demo: ${datos.progreso.puntaje}
Pistas usadas: ${datos.progreso.pistas_usadas}

Condición: ${hallazgo.condicion}
Criterio: ${hallazgo.criterio}
Causa: ${hallazgo.causa}
Efecto: ${hallazgo.efecto}
Recomendación: ${hallazgo.recomendacion}

Puntaje de demostración: no es una calificación y no se envía a nadie.
`;
  const enlace = document.createElement("a");
  const url = URL.createObjectURL(new Blob([texto], { type: "text/plain;charset=utf-8" }));
  enlace.href = url;
  enlace.download = "informe-demo.txt";
  enlace.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

async function iniciar() {
  try {
    const respuesta = await fetch("/demo/mision-demo.json", { cache: "no-store" });
    if (!respuesta.ok) throw new Error("No se pudo cargar la misión.");
    mision = await respuesta.json();
    datos = cargar();
    if (datos) mostrarDemo();
  } catch {
    $("mensaje").textContent = "No se pudo cargar la demostración. Recarga la página para intentarlo de nuevo.";
  }
}

iniciar();
