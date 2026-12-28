import { randomInt } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";

const cantidad = Number(process.argv[2]);
const grupo = process.argv[3] ?? "";
if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > 500 || !/^[a-z0-9-]{1,40}$/.test(grupo)) {
  console.error("Uso: node herramientas/generar-codigos.js 40 grupo-01");
  process.exit(1);
}

const letras = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const codigos = new Set();
while (codigos.size < cantidad) {
  codigos.add(Array.from({ length: 16 }, () => letras[randomInt(letras.length)]).join(""));
}

const lista = [...codigos];
const sql = lista.map(c => `INSERT INTO estudiantes (codigo) VALUES ('${c}');`).join("\n");
const csv = ["numero,codigo,estudiante", ...lista.map((c, i) => `${i + 1},${c},`)].join("\r\n");

mkdirSync("privado", { recursive: true });
writeFileSync(`privado/${grupo}.sql`, sql + "\n", { flag: "wx" });
writeFileSync(`privado/${grupo}.csv`, "\uFEFF" + csv + "\r\n", { flag: "wx" });
console.log(`Listo: ${cantidad} códigos en privado/${grupo}.sql y privado/${grupo}.csv`);
