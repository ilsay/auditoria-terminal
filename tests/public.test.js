import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const archivo = nombre => readFile(new URL(`../public/${nombre}`, import.meta.url), "utf8");

test("los recursos estáticos aplican CSP estricta y evitan ejecución o inserción HTML dinámica", async () => {
  const [headers, html, js] = await Promise.all([
    archivo("_headers"), archivo("index.html"), archivo("app.js")
  ]);
  assert.match(headers, /^\/\*$/m);
  for (const directiva of [
    "default-src 'none'", "script-src 'self'", "style-src 'self'", "connect-src 'self'",
    "img-src 'self'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"
  ]) assert.ok(headers.includes(directiva), `Falta ${directiva}`);
  assert.match(headers, /X-Content-Type-Options:\s*nosniff/i);
  assert.match(headers, /Referrer-Policy:\s*no-referrer/i);
  assert.doesNotMatch(html, /<style\b|\sstyle\s*=|<script(?![^>]*\bsrc=)|\son\w+\s*=/i);
  assert.doesNotMatch(js, /\binnerHTML\b/);
  assert.match(html, /aria-live="polite"/);
  assert.match(html, /autocapitalize="off".*autocorrect="off".*spellcheck="false"/);
});

test("la cuenta de la misión coincide con un usuario autorizado y no figura en la descripción", async () => {
  const mision = JSON.parse(await readFile(new URL("./fixtures/mision.json", import.meta.url), "utf8"));
  const { equipo, usuario, contrasena } = mision.carta.cuenta_acceso;
  assert.ok(mision.carta.permitidos.includes(equipo));
  assert.equal(mision.equipos[equipo].usuarios[usuario], contrasena);
  for (const dato of [equipo, usuario, contrasena]) assert.ok(!mision.carta.descripcion.includes(dato));
});

test("las ayudas solicitan evidencia, criterio específico y una recomendación accionable", async () => {
  const html = await archivo("index.html");
  assert.match(html, /id="ayuda-condicion"[^>]*>[^<]*equipo, la cuenta y el archivo[^<]*evidencia/);
  assert.match(html, /id="ayuda-criterio"[^>]*>[^<]*artículo o control específico[^<]*no solo el nombre de la norma/);
  assert.match(html, /id="ayuda-recomendacion"[^>]*>[^<]*acción concreta[^<]*responsable y el plazo/);
});

test("la carta presenta la cuenta y los marcadores se ocultan al ingresar y salir", async () => {
  const [html, js] = await Promise.all([archivo("index.html"), archivo("app.js")]);
  assert.match(html, /id="marcadores"[^>]*\bhidden/);
  assert.match(html, /Tu cuenta de acceso<\/h3>\s*<p>Equipo: <span id="cuenta-equipo"><\/span><\/p>\s*<p>Usuario: <span id="cuenta-usuario"><\/span><\/p>\s*<p>Contraseña: <span id="cuenta-contrasena"><\/span><\/p>/);

  const elementos = new Map();
  function elemento(id) {
    if (!elementos.has(id)) {
      elementos.set(id, {
        hidden: false, value: "", checked: false, disabled: false, textContent: "", children: [], eventos: {},
        focus() {},
        reset() {},
        append(hijo) { this.children.push(hijo); },
        addEventListener(tipo, fn) { this.eventos[tipo] = fn; }
      });
    }
    return elementos.get(id);
  }
  const almacenamiento = new Map();
  const datos = {
    codigo_estudiante: "ESTUDIANTE123", contexto_sesion: "contexto",
    titulo: "Misión", carta: {
      descripcion: "Descripción", permitidos: ["192.0.2.31", "192.0.2.32"], prohibidos: [],
      cuenta_acceso: { equipo: "192.0.2.31", usuario: "lector", contrasena: "entrada" }
    },
    autorizacion_aceptada: false, hallazgo_registrado: false, clave_encontrada: false,
    puntaje: 100, pistas_usadas: 0, intentos_clave: 0,
    estado: { equipo: null, usuario: null, carpeta: "/" }
  };
  let sesion = false;
  const document = {
    getElementById: elemento,
    createElement: () => ({ textContent: "" }),
    querySelectorAll: () => [],
    body: { setAttribute() {} }
  };
  const fetch = async ruta => {
    if (ruta === "/api/ingreso") sesion = true;
    if (ruta === "/api/salir") sesion = false;
    if (ruta === "/api/autorizacion") datos.autorizacion_aceptada = true;
    if (ruta === "/api/estado" && !sesion) return { status: 401, ok: false };
    return { status: 200, ok: true, json: async () => datos };
  };
  runInNewContext(js, {
    document, fetch,
    sessionStorage: {
      getItem: clave => almacenamiento.get(clave) ?? null,
      setItem: (clave, valor) => almacenamiento.set(clave, valor),
      removeItem: clave => almacenamiento.delete(clave)
    },
    window: {}, setTimeout, URL
  });
  const esperar = () => new Promise(resolve => setImmediate(resolve));
  const activar = async (id, tipo) => {
    elemento(id).eventos[tipo]({ preventDefault() {} });
    await esperar();
  };
  await esperar();
  assert.equal(elemento("pantalla-ingreso").hidden, false);
  assert.equal(elemento("marcadores").hidden, true);

  await activar("form-ingreso", "submit");
  assert.equal(elemento("pantalla-carta").hidden, false);
  assert.equal(elemento("marcadores").hidden, false);
  assert.equal(elemento("cuenta-equipo").textContent, "192.0.2.31");
  assert.equal(elemento("cuenta-usuario").textContent, "lector");
  assert.equal(elemento("cuenta-contrasena").textContent, "entrada");
  assert.match(elemento("salida").children[0].textContent, /cuenta de acceso está en la carta/);
  await activar("form-autorizacion", "submit");
  assert.equal(elemento("pantalla-terminal").hidden, false);
  assert.equal(elemento("marcadores").hidden, false);
  await activar("consultar-carta", "click");
  assert.equal(elemento("pantalla-carta").hidden, false);
  await activar("salir", "click");
  assert.equal(elemento("pantalla-ingreso").hidden, false);
  assert.equal(elemento("marcadores").hidden, true);
});
