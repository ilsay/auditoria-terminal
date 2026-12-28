import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import worker from "../src/index.js";
import { crearClave } from "../src/claves.js";

const demo = JSON.parse(await readFile(new URL("./fixtures/mision.json", import.meta.url), "utf8"));
const migracion1 = await readFile(new URL("../migrations/0001_inicial.sql", import.meta.url), "utf8");
const migracion2 = await readFile(new URL("../migrations/0002_estado.sql", import.meta.url), "utf8");
const codigo = "ESTUDIANTE123";
const codigo2 = "ESTUDIANTE456";
const origen = "https://simulador.example";
const secreto = "secreto exclusivamente de prueba";
const hallazgo = {
  condicion: "Texto de condición de prueba.",
  criterio: "Texto de criterio de prueba.",
  causa: "Texto de causa de prueba.",
  efecto: "Texto de efecto de prueba.",
  recomendacion: "Texto de recomendación de prueba."
};

function entorno() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`${migracion1}\n${migracion2}`);
  sqlite.prepare("INSERT INTO estudiantes (codigo) VALUES (?), (?)").run(codigo, codigo2);
  let interceptar = null;
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async first() {
              if (interceptar && /^\s*UPDATE progreso SET estado =/i.test(sql) && interceptar()) return null;
              return sqlite.prepare(sql).get(...args) || null;
            },
            async run() {
              return sqlite.prepare(sql).run(...args);
            }
          };
        }
      };
    }
  };
  const env = { DB: db, FLAG_KEY: secreto, MISIONES: { async get() { return { ...demo, id: "mision-1" }; } } };
  return { sqlite, env, interceptar(fn) { interceptar = fn; } };
}

async function peticion(env, ruta, { metodo = "GET", cookie, datos, headers = {}, cuerpo } = {}) {
  const cabeceras = { ...headers };
  if (cookie) cabeceras.Cookie = cookie;
  if (metodo === "POST") {
    if (!Object.hasOwn(cabeceras, "Origin")) cabeceras.Origin = origen;
    if (!Object.hasOwn(cabeceras, "Content-Type")) cabeceras["Content-Type"] = "application/json";
  }
  const request = new Request(`${origen}${ruta}`, {
    method: metodo,
    headers: cabeceras,
    ...(metodo === "POST" ? { body: cuerpo ?? JSON.stringify(datos ?? {}) } : {})
  });
  const response = await worker.fetch(request, env);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  return response;
}

async function entrar(env, estudiante = codigo) {
  const response = await peticion(env, "/api/ingreso", { metodo: "POST", datos: { codigo: estudiante } });
  assert.equal(response.status, 200);
  const cabecera = response.headers.get("Set-Cookie");
  assert.match(cabecera, /HttpOnly/);
  assert.match(cabecera, /Secure/);
  assert.match(cabecera, /SameSite=Strict/);
  assert.match(cabecera, /Path=\//);
  assert.match(cabecera, /Max-Age=14400/);
  assert.match(cabecera, /Expires=/);
  return cabecera.split(";")[0];
}

async function post(env, ruta, cookie, datos = {}) {
  return peticion(env, ruta, { metodo: "POST", cookie, datos });
}

async function comando(env, cookie, texto) {
  const respuesta = await post(env, "/api/comando", cookie, { comando: texto });
  return { respuesta, datos: await respuesta.json() };
}

test("sesión necesaria, ingreso genérico y seguridad de los POST", async t => {
  const { sqlite, env } = entorno();
  t.after(() => sqlite.close());
  assert.equal((await peticion(env, "/api/estado")).status, 401);
  assert.equal((await post(env, "/api/comando", null, { comando: "help" })).status, 401);
  const invalido = await post(env, "/api/ingreso", null, { codigo: "mal" });
  const desconocido = await post(env, "/api/ingreso", null, { codigo: "DESCONOCIDO99" });
  assert.equal(invalido.status, 401);
  assert.deepEqual(await invalido.json(), await desconocido.json());
  assert.equal((await peticion(env, "/api/ingreso", {
    metodo: "POST", datos: { codigo }, headers: { Origin: "https://ajeno.example" }
  })).status, 403);
  assert.equal((await peticion(env, "/api/ingreso", {
    metodo: "POST", datos: { codigo }, headers: { Origin: "" }
  })).status, 403);
  assert.equal((await peticion(env, "/api/ingreso", {
    metodo: "POST", datos: { codigo }, headers: { "Content-Type": "text/plain" }
  })).status, 415);
  assert.equal((await peticion(env, "/api/ingreso", { metodo: "POST", cuerpo: "{".repeat(65537) })).status, 400);
  assert.equal((await peticion(env, "/api/ingreso", { metodo: "POST", cuerpo: "{" })).status, 400);
  const sinOrigen = new Request(`${origen}/api/ingreso`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ codigo })
  });
  assert.equal((await worker.fetch(sinOrigen, env)).status, 403);
  const flujo = new ReadableStream({
    start(control) {
      control.enqueue(new Uint8Array(40000));
      control.enqueue(new Uint8Array(40000));
      control.close();
    }
  });
  const sinLongitud = new Request(`${origen}/api/ingreso`, {
    method: "POST", headers: { Origin: origen, "Content-Type": "application/json" }, body: flujo, duplex: "half"
  });
  assert.equal((await worker.fetch(sinLongitud, env)).status, 400);
  const cookie = await entrar(env);
  assert.equal((await peticion(env, "/api/estado?codigo=ESTUDIANTE456", { cookie })).status, 400);
  assert.equal((await post(env, "/api/comando", cookie, { comando: "help", codigo: codigo2 })).status, 400);
  assert.equal((await post(env, "/api/comando", cookie, { comando: "x".repeat(201) })).status, 400);
  const fila = sqlite.prepare("SELECT id_hash, vence_en, creada_en FROM sesiones").get();
  assert.notEqual(fila.id_hash, cookie.split("=")[1]);
  assert.equal(fila.vence_en - fila.creada_en, 14400);
});

test("sesión vencida y eliminación de vencidas al ingresar", async t => {
  const { sqlite, env } = entorno();
  t.after(() => sqlite.close());
  const antigua = await entrar(env);
  sqlite.exec("UPDATE sesiones SET vence_en = 0");
  assert.equal((await peticion(env, "/api/estado", { cookie: antigua })).status, 401);
  const nueva = await entrar(env);
  assert.notEqual(nueva, antigua);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM sesiones").get().n, 1);
  assert.equal((await peticion(env, "/api/estado", { cookie: nueva })).status, 200);
});

test("ingreso normaliza espacios y mayúsculas sin aceptar otros caracteres", async t => {
  const { sqlite, env } = entorno();
  t.after(() => sqlite.close());
  const cookie = await entrar(env, `  estudiante \t123  `);
  const estado = await (await peticion(env, "/api/estado", { cookie })).json();
  assert.equal(estado.codigo_estudiante, codigo);
  assert.equal(estado.hallazgo_registrado, false);
  assert.deepEqual(estado.carta.cuenta_acceso, demo.carta.cuenta_acceso);
  assert.equal((await post(env, "/api/ingreso", null, { codigo: "ESTUDIANTE#123" })).status, 401);
});

test("reingreso conserva puntaje, pistas, intentos y autorización", async t => {
  const { sqlite, env } = entorno();
  t.after(() => sqlite.close());
  const primera = await entrar(env);
  assert.match((await comando(env, primera, "scan")).datos.salida, /autorización/);
  assert.equal((await post(env, "/api/autorizacion", primera, { aceptada: true })).status, 200);
  await comando(env, primera, "connect 192.0.2.20");
  await comando(env, primera, "pista");
  await comando(env, primera, "pista confirmar");
  await comando(env, primera, "enviar COOP-0000-0000-0000");
  const antes = await (await peticion(env, "/api/estado", { cookie: primera })).json();
  assert.equal(antes.puntaje, 75);
  assert.equal(antes.pistas_usadas, 1);
  assert.equal(antes.intentos_clave, 1);
  const segunda = await entrar(env);
  const despues = await (await peticion(env, "/api/estado", { cookie: segunda })).json();
  assert.notEqual(despues.contexto_sesion, antes.contexto_sesion);
  assert.deepEqual({ ...despues, contexto_sesion: antes.contexto_sesion }, antes);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM progreso").get().n, 1);
});

test("el contexto impide enviar el borrador cuando otra pestaña cambia de sesión", async t => {
  const { sqlite, env } = entorno();
  t.after(() => sqlite.close());
  const primera = await entrar(env);
  const estado = await (await peticion(env, "/api/estado", { cookie: primera })).json();
  const segunda = await entrar(env, codigo2);
  sqlite.prepare("UPDATE progreso SET clave_encontrada = 1 WHERE codigo_estudiante = ?").run(codigo2);
  const respuesta = await peticion(env, "/api/hallazgo", {
    metodo: "POST", cookie: segunda, datos: hallazgo, headers: { "X-Contexto-Sesion": estado.contexto_sesion }
  });
  assert.equal(respuesta.status, 409);
  assert.equal((await respuesta.json()).sesion_cambiada, true);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM hallazgos").get().n, 0);
  assert.equal((await post(env, "/api/hallazgo", segunda, hallazgo)).status, 201);
});

test("formato inválido no consume intento y el intento 11 no se ejecuta", async t => {
  const { sqlite, env } = entorno();
  t.after(() => sqlite.close());
  const cookie = await entrar(env);
  await post(env, "/api/autorizacion", cookie, { aceptada: true });
  assert.match((await comando(env, cookie, "EnViAr formato-mal")).datos.salida, /no se ha consumido/);
  assert.equal(sqlite.prepare("SELECT intentos_clave FROM progreso").get().intentos_clave, 0);
  const correcta = await crearClave(secreto, codigo, "mision-1");
  const incorrecta = correcta === "COOP-0000-0000-0000" ? "COOP-0000-0000-0001" : "COOP-0000-0000-0000";
  for (let i = 1; i <= 10; i++) {
    const resultado = await comando(env, cookie, `ENVIAR ${incorrecta.toLowerCase()}`);
    assert.match(resultado.datos.salida, /incorrecta/);
    assert.equal(resultado.datos.intentos_clave, i);
  }
  const once = await comando(env, cookie, `enviar ${correcta}`);
  assert.match(once.datos.salida, /agotado/);
  assert.equal(once.datos.intentos_clave, 10);
  assert.equal(once.datos.clave_encontrada, false);
});

test("el hallazgo requiere clave, es único y genera un informe propio", async t => {
  const { sqlite, env } = entorno();
  t.after(() => sqlite.close());
  const cookie = await entrar(env);
  await post(env, "/api/autorizacion", cookie, { aceptada: true });
  assert.equal((await post(env, "/api/hallazgo", cookie, hallazgo)).status, 409);
  assert.equal((await peticion(env, "/api/informe", { cookie })).status, 404);
  assert.equal((await post(env, "/api/hallazgo", cookie, { ...hallazgo, causa: "  " })).status, 400);
  assert.equal((await post(env, "/api/hallazgo", cookie, { ...hallazgo, causa: "a".repeat(2001) })).status, 400);
  const clave = await crearClave(secreto, codigo, "mision-1");
  for (const texto of ["connect 192.0.2.10", "login cartografa luna-papel", "cd orbita"]) {
    assert.equal((await comando(env, cookie, texto)).respuesta.status, 200);
  }
  const archivo = await comando(env, cookie, "cat mapa.txt");
  assert.ok(archivo.datos.salida.includes(clave));
  assert.doesNotMatch(archivo.datos.salida, /\{\{CLAVE\}\}/);
  assert.ok(!sqlite.prepare("SELECT estado FROM progreso").get().estado.includes(clave));
  const aceptada = await comando(env, cookie, `enviar ${clave.toLowerCase()}`);
  assert.match(aceptada.datos.salida, /Clave correcta/);
  assert.equal(aceptada.datos.clave_encontrada, true);
  assert.equal((await post(env, "/api/hallazgo", cookie, hallazgo)).status, 201);
  assert.equal((await post(env, "/api/hallazgo", cookie, hallazgo)).status, 409);
  const estadoFinal = await (await peticion(env, "/api/estado", { cookie })).json();
  assert.equal(estadoFinal.hallazgo_registrado, true);
  sqlite.prepare("UPDATE hallazgos SET creado_en = ? WHERE codigo_estudiante = ?")
    .run(Date.parse("2026-01-01T02:05:06Z") / 1000, codigo);
  const reporte = await peticion(env, "/api/informe", { cookie });
  assert.equal(reporte.status, 200);
  assert.match(reporte.headers.get("Content-Type"), /text\/plain/);
  assert.match(reporte.headers.get("Content-Disposition"), /attachment/);
  const texto = await reporte.text();
  assert.match(texto, /Puntaje orientativo, sujeto a revisión del docente/);
  assert.match(texto, /Texto de condición de prueba/);
  assert.match(texto, /Código del estudiante: ESTUDIANTE123/);
  assert.match(texto, /31\/12\/2025.*22:05:06.*America\/Santo_Domingo/);
  assert.ok(!texto.includes(clave));
  const otro = await entrar(env, codigo2);
  await post(env, "/api/autorizacion", otro, { aceptada: true });
  assert.match((await comando(env, otro, `enviar ${clave}`)).datos.salida, /incorrecta/);
  assert.equal((await peticion(env, "/api/informe", { cookie: otro })).status, 404);
  const salida = await post(env, "/api/salir", cookie);
  assert.match(salida.headers.get("Set-Cookie"), /Max-Age=0/);
  assert.equal((await peticion(env, "/api/estado", { cookie })).status, 401);
  assert.equal((await peticion(env, "/api/estado", { cookie: otro })).status, 200);
});

test("los conflictos descartan la salida y reevalúan hasta tres veces", async t => {
  const { sqlite, env, interceptar } = entorno();
  t.after(() => sqlite.close());
  const cookie = await entrar(env);
  await post(env, "/api/autorizacion", cookie, { aceptada: true });
  await comando(env, cookie, "pista");
  let interceptados = 0;
  interceptar(() => {
    if (interceptados++ !== 0) return false;
    sqlite.prepare(
      "UPDATE progreso SET estado = ?, pistas_usadas = 1, puntaje = 90 WHERE codigo_estudiante = ?"
    ).run(JSON.stringify({ pista_pendiente: false }), codigo);
    return true;
  });
  const resultado = await comando(env, cookie, "pista confirmar");
  assert.match(resultado.datos.salida, /Solicita primero/);
  assert.ok(!resultado.datos.salida.includes(demo.pistas[0]));
  interceptados = 0;
  interceptar(() => { interceptados++; return true; });
  const agotado = await comando(env, cookie, "connect 192.0.2.10");
  assert.equal(agotado.respuesta.status, 409);
  assert.equal(interceptados, 4);
});

test("dependencias ausentes producen errores genéricos", async t => {
  const { sqlite, env } = entorno();
  t.after(() => sqlite.close());
  for (const incompleto of [
    { ...env, FLAG_KEY: "" },
    { ...env, MISIONES: { async get() { return null; } } }
  ]) {
    const response = await peticion(incompleto, "/api/estado");
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: "Servicio no disponible." });
  }
});
