import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHmac } from "node:crypto";
import { ejecutarComando } from "../public/compartido/motor.js";
import { crearClave, verificarClave } from "../src/claves.js";

const mision = JSON.parse(await readFile(new URL("./fixtures/mision.json", import.meta.url), "utf8"));

function inicial(autorizado = true) {
  return {
    estado: {},
    puntaje: 100,
    pistas_usadas: 0,
    intentos_clave: 0,
    clave_encontrada: 0,
    autorizacion_aceptada_en: autorizado ? 1 : null
  };
}

function secuencia(progreso, comandos) {
  let salida;
  for (const comando of comandos) {
    const resultado = ejecutarComando(mision, progreso, comando);
    progreso = resultado.progreso;
    salida = resultado.salida;
  }
  return { progreso, salida };
}

test("sin autorización solo funciona help y las entradas se validan", () => {
  const progreso = inicial(false);
  assert.match(ejecutarComando(mision, progreso, "HeLp").salida, /connect.*ejemplo/);
  for (const comando of ["scan", "pista", "enviar clave", "connect 192.0.2.10"]) {
    const resultado = ejecutarComando(mision, progreso, comando);
    assert.match(resultado.salida, /autorización/);
    assert.deepEqual(resultado.progreso, progreso);
  }
  for (const comando of [null, "", "x".repeat(201)]) {
    assert.match(ejecutarComando(mision, progreso, comando).salida, /200 caracteres/);
  }
  assert.match(ejecutarComando(mision, inicial(), "desconocido").salida, /help/);
});

test("help ejemplifica connect con el primer equipo permitido de cada misión", () => {
  for (const permitidos of [["192.0.2.31", "192.0.2.32"], ["192.0.2.45"]]) {
    const ejercicio = { ...mision, carta: { ...mision.carta, permitidos } };
    const ayuda = ejecutarComando(ejercicio, inicial(false), "help").salida;
    assert.ok(ayuda.includes(`por ejemplo: connect ${permitidos[0]}`));
    assert.ok(!ayuda.includes("192.0.2.10"));
    if (permitidos[1]) assert.ok(!ayuda.includes(permitidos[1]));
  }
  const sinEquipos = { ...mision, carta: { ...mision.carta, permitidos: [] } };
  assert.doesNotMatch(ejecutarComando(sinEquipos, inicial(), "help").salida, /connect undefined/);
});

test("cat conserva las líneas de un archivo anidado", () => {
  const { equipo, usuario, contrasena } = mision.carta.cuenta_acceso;
  const progreso = secuencia(inicial(), [`connect ${equipo}`, `login ${usuario} ${contrasena}`, "cd orbita"]).progreso;
  assert.equal(ejecutarComando(mision, progreso, "cat mapa.txt").salida, mision.equipos[equipo].archivos.orbita["mapa.txt"]);
});

test("solo se accede a archivos y registros tras conectar y autenticarse", () => {
  const progreso = inicial();
  for (const comando of ["ls", "cat agenda.txt", "cd orbita", "logs"]) {
    assert.match(ejecutarComando(mision, progreso, comando).salida, /conectarte e iniciar sesión/);
  }
  const conectado = secuencia(progreso, ["connect 192.0.2.10"]).progreso;
  assert.match(ejecutarComando(mision, conectado, "cat agenda.txt").salida, /iniciar sesión/);
  assert.match(ejecutarComando(mision, conectado, "login cartografa incorrecta").salida, /incorrectos/);
  const autenticado = secuencia(conectado, ["login cartografa luna-papel"]).progreso;
  assert.match(ejecutarComando(mision, autenticado, "LS").salida, /orbita\//);
  assert.match(ejecutarComando(mision, autenticado, "logs").salida, /SIMULADO/);
  assert.match(secuencia(autenticado, ["cd orbita", "cat mapa.txt"]).salida, /\{\{CLAVE\}\}/);
  assert.deepEqual(progreso, inicial());
});

test("las rutas no escapan de la raíz y no atraviesan propiedades heredadas", () => {
  const autenticado = secuencia(inicial(), ["connect 192.0.2.10", "login cartografa luna-papel"]).progreso;
  for (const comando of ["cd ..", "cat ../../agenda.txt", "ls /orbita/../../"]) {
    assert.match(ejecutarComando(mision, autenticado, comando).salida, /no puede salir/);
  }
  assert.match(ejecutarComando(mision, autenticado, "cat /constructor").salida, /no existe/);
  assert.match(secuencia(autenticado, ["cd orbita", "cat ../agenda.txt"]).salida, /Agenda ficticia/);
});

test("fuera de alcance se penaliza una vez por equipo sin bajar de cero", () => {
  const progreso = { ...inicial(), puntaje: 5 };
  const primero = ejecutarComando(mision, progreso, "connect 192.0.2.20");
  assert.equal(primero.progreso.puntaje, 0);
  assert.match(primero.salida, /sin autorización escrita.*falta ética.*puede ser ilegal.*por error/);
  assert.equal(primero.penalizacion, mision.penalizacion_fuera_alcance);
  const repetido = ejecutarComando(mision, primero.progreso, "connect 192.0.2.20");
  assert.match(repetido.salida, /Ya se aplicó/);
  assert.equal(repetido.penalizacion, undefined);
  assert.deepEqual(repetido.progreso.estado.equipos_fuera_alcance, ["192.0.2.20"]);
  assert.match(ejecutarComando(mision, progreso, "connect 203.0.113.1").salida, /red simulada/);
  assert.deepEqual(progreso.estado, {});
});

test("las pistas requieren confirmación, descuentan una vez y se pueden cancelar", () => {
  const progreso = { ...inicial(), puntaje: 5 };
  assert.match(ejecutarComando(mision, progreso, "pista confirmar").salida, /Solicita primero/);
  const pendiente = ejecutarComando(mision, progreso, "pista").progreso;
  assert.equal(pendiente.puntaje, 5);
  assert.equal(pendiente.pistas_usadas, 0);
  const cancelada = ejecutarComando(mision, pendiente, "pista cancelar").progreso;
  assert.equal(cancelada.pistas_usadas, 0);
  const confirmada = ejecutarComando(mision, pendiente, "pista confirmar");
  assert.equal(confirmada.salida, mision.pistas[0]);
  assert.equal(confirmada.progreso.puntaje, 0);
  assert.equal(confirmada.progreso.pistas_usadas, 1);
  assert.match(ejecutarComando(mision, confirmada.progreso, "pista confirmar").salida, /Solicita primero/);
  const ultima = secuencia(confirmada.progreso, ["pista", "pista confirmar"]);
  assert.equal(ultima.salida, mision.pistas[1]);
  assert.match(ejecutarComando(mision, ultima.progreso, "pista").salida, /No quedan/);
});

test("enviar produce una acción sin validar la clave ni modificar el progreso", () => {
  const progreso = inicial();
  const resultado = ejecutarComando(mision, progreso, "enviar COOP-1234-5678-90AB");
  assert.deepEqual(resultado.accion, { tipo: "enviar_clave", valor: "COOP-1234-5678-90AB" });
  assert.deepEqual(resultado.progreso, progreso);
  assert.deepEqual(ejecutarComando(mision, progreso, "EnViAr coop-1234-5678-90ab").accion, resultado.accion);
  assert.match(ejecutarComando(mision, progreso, "enviar mal").salida, /no se ha consumido/);
  assert.equal(ejecutarComando(mision, progreso, "enviar mal").accion, undefined);
  assert.match(ejecutarComando(mision, { ...progreso, intentos_clave: 10 }, "enviar prueba").salida, /agotado/);
  assert.match(ejecutarComando(mision, { ...progreso, clave_encontrada: 1 }, "enviar prueba").salida, /aceptada/);
});

test("claves HMAC dependen del secreto, código y misión", async () => {
  const clave = await crearClave("secreto de prueba", "ESTUDIANTE123", "mision-demo");
  assert.match(clave, /^COOP-(?:[0-9A-F]{4}-){2}[0-9A-F]{4}$/);
  const hex = createHmac("sha256", "secreto de prueba")
    .update(JSON.stringify(["ESTUDIANTE123", "mision-demo"])).digest("hex").slice(0, 12).toUpperCase();
  assert.equal(clave, `COOP-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}`);
  assert.equal(await crearClave("secreto de prueba", "ESTUDIANTE123", "mision-demo"), clave);
  assert.notEqual(await crearClave("otro secreto", "ESTUDIANTE123", "mision-demo"), clave);
  assert.notEqual(await crearClave("secreto de prueba", "ESTUDIANTE456", "mision-demo"), clave);
  assert.notEqual(await crearClave("secreto de prueba", "ESTUDIANTE123", "otra-mision"), clave);
  assert.equal(await verificarClave("secreto de prueba", "ESTUDIANTE123", "mision-demo", clave), true);
  assert.equal(await verificarClave("secreto de prueba", "ESTUDIANTE123", "mision-demo", clave.toLowerCase()), true);
  assert.equal(await verificarClave("secreto de prueba", "ESTUDIANTE456", "mision-demo", clave), false);
  assert.equal(await verificarClave("secreto de prueba", "ESTUDIANTE123", "mision-demo", null), false);
  await assert.rejects(crearClave("", "ESTUDIANTE123", "mision-demo"));
});

test("al cambiar de equipo se reinician la sesión y la carpeta", () => {
  const ejercicio = {
    carta: {
      descripcion: "Consulta ficticia de dos colecciones musicales.",
      cuenta_acceso: { equipo: "192.0.2.31", usuario: "viola", contrasena: "ritmo-azul" },
      permitidos: ["192.0.2.31", "192.0.2.32"],
      prohibidos: ["192.0.2.33"]
    },
    penalizacion_fuera_alcance: 10,
    costo_pista: 5,
    pistas: [],
    equipos: {
      "192.0.2.31": {
        nombre: "Colección de cuerdas",
        usuarios: { viola: "ritmo-azul" },
        archivos: {
          partituras: {
            "allegro.txt": "Allegro en do.",
            "andante.txt": "Andante en sol."
          }
        },
        logs: []
      },
      "192.0.2.32": {
        nombre: "Colección de vientos",
        usuarios: { flauta: "melodia-verde" },
        archivos: { "sonata.txt": "Sonata en re. {{CLAVE}}" },
        logs: []
      }
    }
  };
  assert.deepEqual(ejercicio.carta.cuenta_acceso, { equipo: "192.0.2.31", usuario: "viola", contrasena: "ritmo-azul" });
  let progreso = inicial();
  for (const comando of ["connect 192.0.2.31", "login viola ritmo-azul", "cd partituras"]) {
    progreso = ejecutarComando(ejercicio, progreso, comando).progreso;
  }
  assert.match(ejecutarComando(ejercicio, progreso, "cat allegro.txt").salida, /Allegro en do/);
  assert.match(ejecutarComando(ejercicio, progreso, "cat andante.txt").salida, /Andante en sol/);
  progreso = ejecutarComando(ejercicio, progreso, "connect 192.0.2.32").progreso;
  assert.equal(progreso.estado.usuario, null);
  assert.equal(progreso.estado.carpeta, "/");
  assert.match(ejecutarComando(ejercicio, progreso, "cat sonata.txt").salida, /iniciar sesión/);
  progreso = ejecutarComando(ejercicio, progreso, "login flauta melodia-verde").progreso;
  assert.match(ejecutarComando(ejercicio, progreso, "cat sonata.txt").salida, /Sonata en re.*\{\{CLAVE\}\}/);
});
