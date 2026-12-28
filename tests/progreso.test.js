import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { ejecutarComando } from "../public/compartido/motor.js";
import { leerProgreso, guardarResultado, registrarIntentoClave } from "../src/progreso.js";

const mision = JSON.parse(await readFile(new URL("./fixtures/mision.json", import.meta.url), "utf8"));
const migracion1 = await readFile(new URL("../migrations/0001_inicial.sql", import.meta.url), "utf8");
const migracion2 = await readFile(new URL("../migrations/0002_estado.sql", import.meta.url), "utf8");
const codigo = "ESTUDIANTE123";

function base() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`${migracion1}\n${migracion2}`);
  sqlite.prepare("INSERT INTO estudiantes (codigo) VALUES (?)").run(codigo);
  sqlite.prepare("INSERT INTO progreso (codigo_estudiante, mision_id, autorizacion_aceptada_en) VALUES (?, ?, 1)").run(codigo, mision.id);
  let escrituras = 0;
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async first() {
              if (/^\s*UPDATE/i.test(sql)) escrituras++;
              return sqlite.prepare(sql).get(...args) || null;
            }
          };
        }
      };
    }
  };
  return { sqlite, db, escrituras: () => escrituras };
}

test("guarda solamente cambios y detecta resultados concurrentes obsoletos", async t => {
  const { sqlite, db, escrituras } = base();
  t.after(() => sqlite.close());
  const original = await leerProgreso(db, codigo, mision.id);
  assert.equal(await guardarResultado(db, codigo, mision.id, original, ejecutarComando(mision, original, "scan")), "sin_cambios");
  assert.equal(escrituras(), 0);
  const intento1 = ejecutarComando(mision, original, "connect 192.0.2.20");
  const intento2 = ejecutarComando(mision, original, "connect 192.0.2.20");
  assert.equal(await guardarResultado(db, codigo, mision.id, original, intento1), "actualizado");
  assert.equal(await guardarResultado(db, codigo, mision.id, original, intento2), "conflicto");
  const guardado = await leerProgreso(db, codigo, mision.id);
  assert.equal(guardado.puntaje, 85);
  assert.deepEqual(guardado.estado.equipos_fuera_alcance, ["192.0.2.20"]);
  assert.equal(await guardarResultado(db, codigo, mision.id, guardado, ejecutarComando(mision, guardado, "connect 192.0.2.20")), "sin_cambios");
  const cambio = ejecutarComando(mision, guardado, "connect 192.0.2.10");
  sqlite.prepare("UPDATE progreso SET autorizacion_aceptada_en = NULL WHERE codigo_estudiante = ?").run(codigo);
  assert.equal(await guardarResultado(db, codigo, mision.id, guardado, cambio), "conflicto");
});

test("la confirmación de pista es atómica y conserva el mínimo de cero", async t => {
  const { sqlite, db } = base();
  t.after(() => sqlite.close());
  sqlite.prepare("UPDATE progreso SET puntaje = 5 WHERE codigo_estudiante = ?").run(codigo);
  let anterior = await leerProgreso(db, codigo, mision.id);
  assert.equal(await guardarResultado(db, codigo, mision.id, anterior, ejecutarComando(mision, anterior, "pista")), "actualizado");
  anterior = await leerProgreso(db, codigo, mision.id);
  const confirmacion = ejecutarComando(mision, anterior, "pista confirmar");
  assert.equal(await guardarResultado(db, codigo, mision.id, anterior, confirmacion), "actualizado");
  assert.equal(await guardarResultado(db, codigo, mision.id, anterior, confirmacion), "conflicto");
  const guardado = await leerProgreso(db, codigo, mision.id);
  assert.equal(guardado.puntaje, 0);
  assert.equal(guardado.pistas_usadas, 1);
  assert.equal(guardado.estado.pista_pendiente, false);
});

test("los envíos tienen límite persistente y se detienen tras acertar", async t => {
  const { sqlite, db } = base();
  t.after(() => sqlite.close());
  sqlite.prepare("UPDATE progreso SET autorizacion_aceptada_en = NULL WHERE codigo_estudiante = ?").run(codigo);
  assert.equal(await registrarIntentoClave(db, codigo, mision.id, false), null);
  sqlite.prepare("UPDATE progreso SET autorizacion_aceptada_en = 1 WHERE codigo_estudiante = ?").run(codigo);
  for (let i = 1; i <= 10; i++) {
    const resultado = await registrarIntentoClave(db, codigo, mision.id, false);
    assert.equal(resultado.intentos_clave, i);
  }
  assert.equal(await registrarIntentoClave(db, codigo, mision.id, true), null);
  assert.equal((await leerProgreso(db, codigo, mision.id)).intentos_clave, 10);
  sqlite.prepare("UPDATE progreso SET intentos_clave = 9 WHERE codigo_estudiante = ?").run(codigo);
  const simultaneos = await Promise.all([
    registrarIntentoClave(db, codigo, mision.id, false),
    registrarIntentoClave(db, codigo, mision.id, false)
  ]);
  assert.equal(simultaneos.filter(Boolean).length, 1);
  assert.equal((await leerProgreso(db, codigo, mision.id)).intentos_clave, 10);
  sqlite.prepare("UPDATE progreso SET intentos_clave = 0 WHERE codigo_estudiante = ?").run(codigo);
  const acierto = await registrarIntentoClave(db, codigo, mision.id, true);
  assert.equal(acierto.clave_encontrada, 1);
  assert.equal(await registrarIntentoClave(db, codigo, mision.id, false), null);
  assert.equal((await leerProgreso(db, codigo, mision.id)).intentos_clave, 1);
});
