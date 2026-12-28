import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { ejecutarComando } from "../public/compartido/motor.js";

const mision = JSON.parse(await readFile(new URL("../public/demo/mision-demo.json", import.meta.url), "utf8"));
const claveAlmacenamiento = "auditoria.demo.v1";
const campos = ["condicion", "criterio", "causa", "efecto", "recomendacion"];
let instancia = 0;

function progresoInicial() {
  return {
    estado: {}, puntaje: 100, pistas_usadas: 0, intentos_clave: 0,
    clave_encontrada: false, autorizacion_aceptada_en: 1
  };
}

test("la misión se resuelve con los documentos y su política numerada", () => {
  let progreso = progresoInicial();
  function comando(texto) {
    const resultado = ejecutarComando(mision, progreso, texto);
    progreso = resultado.progreso;
    return resultado;
  }
  const { equipo, usuario, contrasena } = mision.carta.cuenta_acceso;
  assert.ok(mision.carta.permitidos.includes(equipo));
  assert.ok(mision.carta.prohibidos.length > 0);
  assert.ok(mision.pistas.length > 0);
  assert.match(comando("scan").salida, new RegExp(equipo.replaceAll(".", "\\.")));
  comando(`connect ${equipo}`);
  comando(`login ${usuario} ${contrasena}`);
  assert.match(comando("cat inicio.txt").salida, /documentos/);
  assert.match(comando("ls documentos").salida, /bajas\.txt/);
  const baja = comando("cat documentos/bajas.txt").salida;
  const cuentas = comando("cat documentos/cuentas.txt").salida;
  const politica = comando("cat documentos/politica.txt").salida;
  assert.match(baja, /B-17[\s\S]*Último día de trabajo/);
  assert.match(cuentas, /B-17[\s\S]*catalogo\.b17[\s\S]*ACTIVA[\s\S]*\{\{CLAVE\}\}/);
  assert.match(politica, /Artículo 2\.[\s\S]*desactivar[\s\S]*último día de trabajo/);
  assert.match(politica, /Artículo 3\.[\s\S]*verificar/);
});

function crearElementos() {
  const elementos = new Map();
  function elemento(id) {
    if (!elementos.has(id)) {
      let contenido = "";
      elementos.set(id, {
        hidden: false, value: "", checked: false, children: [], eventos: {},
        get textContent() { return contenido; },
        set textContent(texto) { contenido = texto; this.children = []; },
        focus() {},
        append(hijo) { this.children.push(hijo); },
        click() { this.pulsado = true; },
        addEventListener(tipo, fn) { this.eventos[tipo] = fn; }
      });
    }
    return elementos.get(id);
  }
  return elemento;
}

async function abrirDemo(almacenamiento, opciones = {}) {
  const elemento = crearElementos();
  const peticiones = [];
  globalThis.document = {
    getElementById: elemento,
    createElement: () => ({ textContent: "", click() { this.pulsado = true; } })
  };
  globalThis.window = { confirm: () => true };
  globalThis.sessionStorage = opciones.sinAlmacenamiento ? {
    getItem() { throw new Error("Almacenamiento no disponible"); },
    setItem() { throw new Error("Almacenamiento no disponible"); }
  } : {
    getItem: clave => almacenamiento.get(clave) ?? null,
    setItem: (clave, valor) => almacenamiento.set(clave, valor)
  };
  globalThis.fetch = async ruta => {
    peticiones.push(ruta);
    assert.equal(ruta, "/demo/mision-demo.json");
    return { ok: true, json: async () => structuredClone(mision) };
  };
  const url = new URL("../public/demo/app.js", import.meta.url);
  url.searchParams.set("instancia", String(++instancia));
  await import(url.href);
  await new Promise(resolve => setImmediate(resolve));
  function activar(id, tipo) {
    elemento(id).eventos[tipo]({ preventDefault() {} });
  }
  function comando(texto) {
    elemento("comando").value = texto;
    activar("form-comando", "submit");
    return elemento("salida").children.map(linea => linea.textContent).join("\n");
  }
  return { elemento, activar, comando, peticiones };
}

test("la demo conserva el recorrido local, genera informe y reinicia sin llamar a la API", async t => {
  const anteriores = {
    document: globalThis.document, window: globalThis.window,
    sessionStorage: globalThis.sessionStorage, fetch: globalThis.fetch,
    createObjectURL: URL.createObjectURL
  };
  t.after(() => {
    Object.assign(globalThis, {
      document: anteriores.document, window: anteriores.window,
      sessionStorage: anteriores.sessionStorage, fetch: anteriores.fetch
    });
    URL.createObjectURL = anteriores.createObjectURL;
  });
  const almacenamiento = new Map([["otra-aplicacion", "conservar"]]);
  let demo = await abrirDemo(almacenamiento);
  assert.equal(demo.elemento("pantalla-carta").hidden, false);
  const inicial = JSON.parse(almacenamiento.get(claveAlmacenamiento));
  assert.match(inicial.clave, /^COOP-(?:[0-9A-F]{4}-){2}[0-9A-F]{4}$/);
  demo.elemento("aceptacion").checked = true;
  demo.activar("form-autorizacion", "submit");
  assert.equal(demo.elemento("pantalla-terminal").hidden, false);
  assert.match(demo.comando("connect 192.0.2.32"), /penalización/);
  demo.comando("pista");
  demo.comando("pista confirmar");
  assert.equal(demo.elemento("puntaje").textContent, "75");
  const incorrecta = inicial.clave === "COOP-0000-0000-0000" ? "COOP-0000-0000-0001" : "COOP-0000-0000-0000";
  assert.match(demo.comando(`enviar ${incorrecta}`), /Clave incorrecta/);
  assert.equal(demo.elemento("intentos").textContent, "9");

  demo = await abrirDemo(almacenamiento);
  assert.equal(demo.elemento("puntaje").textContent, "75");
  assert.equal(demo.elemento("intentos").textContent, "9");
  assert.equal(JSON.parse(almacenamiento.get(claveAlmacenamiento)).clave, inicial.clave);
  const cuenta = mision.carta.cuenta_acceso;
  demo.comando(`connect ${cuenta.equipo}`);
  demo.comando(`login ${cuenta.usuario} ${cuenta.contrasena}`);
  assert.ok(demo.comando("cat documentos/cuentas.txt").includes(inicial.clave));
  assert.match(demo.comando(`enviar ${inicial.clave.toLowerCase()}`), /Clave correcta/);
  assert.equal(demo.elemento("pantalla-hallazgo").hidden, false);
  assert.equal(demo.elemento("intentos").textContent, "8");
  for (const campo of campos) {
    demo.elemento(campo).value = `Respuesta ${campo}`;
    demo.activar(campo, "input");
  }
  demo = await abrirDemo(almacenamiento);
  assert.equal(demo.elemento("condicion").value, "Respuesta condicion");
  demo.activar("form-hallazgo", "submit");
  assert.equal(demo.elemento("pantalla-informe").hidden, false);
  let blob;
  URL.createObjectURL = contenido => { blob = contenido; return "blob:demo"; };
  demo.activar("descargar", "click");
  const informe = await blob.text();
  assert.match(informe, /DEMOSTRACIÓN/);
  assert.match(informe, /Puntaje de demo: 75/);
  assert.match(informe, /Respuesta condicion/);
  assert.doesNotMatch(informe, /estudiante/i);
  assert.ok(!informe.includes(inicial.clave));
  assert.deepEqual(demo.peticiones, ["/demo/mision-demo.json"]);

  demo.activar("reiniciar", "click");
  const reiniciada = JSON.parse(almacenamiento.get(claveAlmacenamiento));
  assert.equal(reiniciada.progreso.puntaje, 100);
  assert.equal(reiniciada.progreso.intentos_clave, 0);
  assert.equal(reiniciada.hallazgo, null);
  assert.equal(reiniciada.borrador.condicion, "");
  assert.equal(demo.elemento("pantalla-carta").hidden, false);
  assert.equal(almacenamiento.get("otra-aplicacion"), "conservar");
});

test("la demo aplica diez intentos y comunica errores de almacenamiento", async t => {
  const anteriores = {
    document: globalThis.document, window: globalThis.window,
    sessionStorage: globalThis.sessionStorage, fetch: globalThis.fetch
  };
  t.after(() => Object.assign(globalThis, anteriores));
  const almacenamiento = new Map();
  let demo = await abrirDemo(almacenamiento);
  demo.elemento("aceptacion").checked = true;
  demo.activar("form-autorizacion", "submit");
  const clave = JSON.parse(almacenamiento.get(claveAlmacenamiento)).clave;
  const incorrecta = clave === "COOP-0000-0000-0000" ? "COOP-0000-0000-0001" : "COOP-0000-0000-0000";
  demo.comando("enviar incorrecto");
  assert.equal(demo.elemento("intentos").textContent, "10");
  for (let i = 0; i < 10; i++) demo.comando(`enviar ${incorrecta}`);
  assert.match(demo.comando(`enviar ${clave}`), /agotado/);
  assert.equal(demo.elemento("intentos").textContent, "0");
  assert.equal(JSON.parse(almacenamiento.get(claveAlmacenamiento)).progreso.clave_encontrada, false);

  demo = await abrirDemo(new Map(), { sinAlmacenamiento: true });
  assert.equal(demo.elemento("aviso-almacenamiento").hidden, false);
  assert.match(demo.elemento("aviso-almacenamiento").textContent, /perderá/);
  demo.elemento("aceptacion").checked = true;
  demo.activar("form-autorizacion", "submit");
  assert.match(demo.elemento("aviso-almacenamiento").textContent, /No se pudo guardar/);
  assert.deepEqual(demo.peticiones, ["/demo/mision-demo.json"]);
});

test("la demo no pide datos personales y mantiene la CSP sin HTML dinámico", async () => {
  const [html, js, misionTexto, ingreso] = await Promise.all([
    readFile(new URL("../public/demo/index.html", import.meta.url), "utf8"),
    readFile(new URL("../public/demo/app.js", import.meta.url), "utf8"),
    readFile(new URL("../public/demo/mision-demo.json", import.meta.url), "utf8"),
    readFile(new URL("../public/index.html", import.meta.url), "utf8")
  ]);
  assert.doesNotMatch(`${html}\n${js}\n${misionTexto}`, /estudiante/i);
  assert.match(ingreso, /href="\/demo\/"[^>]*>Probar la demo sin código/);
  assert.doesNotMatch(html, /<style\b|\sstyle\s*=|<script(?![^>]*\bsrc=)|\son\w+\s*=/i);
  assert.doesNotMatch(js, /\binnerHTML\b|\/api\//);
  assert.match(js, /textContent/);
});

test("la demo incluye metadatos para compartir y una imagen con las dimensiones declaradas", async () => {
  const [html, imagen] = await Promise.all([
    readFile(new URL("../public/demo/index.html", import.meta.url), "utf8"),
    readFile(new URL("../public/demo/vista-previa.png", import.meta.url))
  ]);
  const cabecera = html.split("</head>")[0];
  const etiquetas = new Map(
    Array.from(cabecera.matchAll(/<meta\s+(?:name|property)="([^"]+)"\s+content="([^"]*)"\s*\/?>/g),
      ([, nombre, contenido]) => [nombre, contenido])
  );
  const descripcion = "Investiga un sistema ficticio, encuentra la debilidad y documenta el hallazgo como auditor. Sin registro.";
  const esperadas = {
    description: descripcion,
    "og:title": "Simulador de auditoría de TI: demo abierta",
    "og:description": descripcion,
    "og:type": "website",
    "og:url": "https://auditoria-terminal.sayelojimenez-e.workers.dev/demo/",
    "og:locale": "es_DO",
    "og:image": "https://auditoria-terminal.sayelojimenez-e.workers.dev/demo/vista-previa.png",
    "og:image:width": "1200",
    "og:image:height": "627",
    "og:image:alt": "Una terminal simulada advierte que un equipo está fuera del alcance autorizado: tener acceso no es tener permiso.",
    "twitter:card": "summary_large_image"
  };
  for (const [nombre, contenido] of Object.entries(esperadas)) {
    assert.equal(etiquetas.get(nombre), contenido, nombre);
  }
  assert.deepEqual(imagen.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  assert.equal(imagen.toString("ascii", 12, 16), "IHDR");
  assert.equal(imagen.readUInt32BE(16), 1200);
  assert.equal(imagen.readUInt32BE(20), 627);
});
