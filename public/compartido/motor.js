import { formatoClaveValido } from "./formato-clave.js";

function ayuda(mision) {
  const primerEquipo = mision.carta.permitidos[0];
  return `Comandos disponibles:
help — muestra esta ayuda
scan — enumera los equipos de la carta
connect <IP> — conecta con un equipo${primerEquipo ? `, por ejemplo: connect ${primerEquipo}` : ""}
login <usuario> <contraseña> — inicia sesión, por ejemplo: login usuario contraseña
ls [carpeta] — lista archivos; ejemplo: ls carpeta
cd <carpeta> — cambia de carpeta; ejemplo: cd carpeta
cat <archivo> — lee un archivo; ejemplo: cat archivo.txt
logs — muestra registros simulados
pista — solicita confirmación; pista confirmar — acepta el costo; pista cancelar — cancela
enviar <clave> — envía la clave encontrada
clear — limpia la terminal en el navegador`;
}

function resultado(salida, progreso, cambios = {}, extra = {}) {
  return {
    salida,
    progreso: { ...progreso, estado: { ...progreso.estado, ...cambios } },
    ...extra
  };
}

function ruta(actual, destino) {
  const partes = destino.startsWith("/") ? [] : actual.split("/").filter(Boolean);
  for (const parte of destino.split("/")) {
    if (!parte || parte === ".") continue;
    if (parte === "..") {
      if (!partes.length) return null;
      partes.pop();
    } else {
      partes.push(parte);
    }
  }
  return partes;
}

function buscar(archivos, partes) {
  let actual = archivos;
  for (const parte of partes) {
    if (!actual || typeof actual !== "object" || !Object.hasOwn(actual, parte)) return undefined;
    actual = actual[parte];
  }
  return actual;
}

function ipValida(ip) {
  const partes = ip.split(".");
  return partes.length === 4 && partes[0] === "192" && partes[1] === "0" &&
    partes[2] === "2" && /^(0|[1-9]\d{0,2})$/.test(partes[3]) &&
    Number(partes[3]) <= 255;
}

export function ejecutarComando(mision, progreso, comando) {
  if (typeof comando !== "string" || comando.length > 200 || !comando.trim()) {
    return resultado("Escribe un comando de entre 1 y 200 caracteres.", progreso);
  }

  const [comandoNombre, ...argumentos] = comando.trim().split(/\s+/);
  const nombre = comandoNombre.toLowerCase();
  if (nombre === "help" && argumentos.length === 0) return resultado(ayuda(mision), progreso);
  if (progreso.autorizacion_aceptada_en == null) {
    return resultado("Primero debes leer y aceptar la carta de autorización.", progreso);
  }

  const estado = progreso.estado;
  const equipo = Object.hasOwn(mision.equipos, estado.equipo) ? mision.equipos[estado.equipo] : undefined;
  const autenticado = equipo && typeof estado.usuario === "string" &&
    Object.hasOwn(equipo.usuarios, estado.usuario);

  switch (nombre) {
    case "scan":
      if (argumentos.length) break;
      return resultado(
        `Permitidos: ${mision.carta.permitidos.join(", ")}\nProhibidos: ${mision.carta.prohibidos.join(", ")}`,
        progreso
      );
    case "connect": {
      if (argumentos.length !== 1 || !ipValida(argumentos[0])) {
        return resultado("Indica una IP válida de la red simulada 192.0.2.0/24.", progreso);
      }
      const ip = argumentos[0];
      if (!mision.carta.permitidos.includes(ip)) {
        const penalizados = estado.equipos_fuera_alcance || [];
        const explicacion = "Auditar un equipo sin autorización escrita es una falta ética y puede ser ilegal, aunque sea por error.";
        if (penalizados.includes(ip)) {
          return resultado(`Equipo fuera del alcance autorizado. Ya se aplicó la penalización. ${explicacion}`, progreso);
        }
        return resultado(
          `Equipo fuera del alcance autorizado: se ha aplicado una penalización. ${explicacion}`,
          { ...progreso, puntaje: Math.max(0, progreso.puntaje - mision.penalizacion_fuera_alcance) },
          { equipos_fuera_alcance: [...penalizados, ip] },
          { penalizacion: mision.penalizacion_fuera_alcance }
        );
      }
      if (!Object.hasOwn(mision.equipos, ip)) {
        return resultado("El equipo autorizado no está disponible en esta misión.", progreso);
      }
      const destino = mision.equipos[ip];
      return resultado(
        `Conexión simulada a ${destino.nombre}.${destino.aviso ? `\n${destino.aviso}` : ""}`,
        progreso,
        { equipo: ip, usuario: null, carpeta: "/" }
      );
    }
    case "login":
      if (!equipo) return resultado("Conéctate primero a un equipo autorizado.", progreso);
      if (argumentos.length !== 2) return resultado("Uso: login <usuario> <contraseña>.", progreso);
      if (!Object.hasOwn(equipo.usuarios, argumentos[0]) || equipo.usuarios[argumentos[0]] !== argumentos[1]) {
        return resultado("Usuario o contraseña incorrectos.", progreso);
      }
      return resultado("Sesión simulada iniciada.", progreso, { usuario: argumentos[0], carpeta: "/" });
    case "ls":
    case "cd":
    case "cat": {
      if (!autenticado) return resultado("Debes conectarte e iniciar sesión antes de acceder a los archivos.", progreso);
      if ((nombre === "ls" && argumentos.length > 1) || (nombre !== "ls" && argumentos.length !== 1)) {
        return resultado(`Uso: ${nombre} ${nombre === "ls" ? "[carpeta]" : "<ruta>"}.`, progreso);
      }
      const partes = ruta(estado.carpeta || "/", argumentos[0] || ".");
      if (!partes) return resultado("La ruta no puede salir del sistema de archivos simulado.", progreso);
      const nodo = buscar(equipo.archivos, partes);
      if (nodo === undefined) return resultado("La ruta indicada no existe.", progreso);
      if (nombre === "cat") {
        return resultado(typeof nodo === "string" ? nodo : "La ruta indicada no es un archivo.", progreso);
      }
      if (!nodo || typeof nodo !== "object") return resultado("La ruta indicada no es una carpeta.", progreso);
      if (nombre === "cd") return resultado(`Carpeta actual: /${partes.join("/")}`, progreso, { carpeta: `/${partes.join("/")}` });
      return resultado(Object.keys(nodo).sort().map(clave =>
        typeof nodo[clave] === "object" && nodo[clave] !== null ? `${clave}/` : clave
      ).join("\n") || "La carpeta está vacía.", progreso);
    }
    case "logs":
      if (argumentos.length) break;
      if (!autenticado) return resultado("Debes conectarte e iniciar sesión antes de consultar los registros.", progreso);
      return resultado(equipo.logs.join("\n") || "No hay registros.", progreso);
    case "pista":
      if (argumentos.length === 0) {
        if (progreso.pistas_usadas >= mision.pistas.length) return resultado("No quedan pistas disponibles.", progreso);
        return resultado(`La siguiente pista cuesta ${mision.costo_pista} puntos. Escribe pista confirmar o pista cancelar.`, progreso, { pista_pendiente: true });
      }
      if (argumentos.length === 1 && argumentos[0].toLowerCase() === "cancelar") {
        if (!estado.pista_pendiente) return resultado("No hay ninguna pista pendiente.", progreso);
        return resultado("Solicitud de pista cancelada.", progreso, { pista_pendiente: false });
      }
      if (argumentos.length === 1 && argumentos[0].toLowerCase() === "confirmar") {
        if (!estado.pista_pendiente) return resultado("Solicita primero una pista con el comando pista.", progreso);
        if (progreso.pistas_usadas >= mision.pistas.length) return resultado("No quedan pistas disponibles.", progreso, { pista_pendiente: false });
        return resultado(
          mision.pistas[progreso.pistas_usadas],
          {
            ...progreso,
            puntaje: Math.max(0, progreso.puntaje - mision.costo_pista),
            pistas_usadas: progreso.pistas_usadas + 1
          },
          { pista_pendiente: false },
          { penalizacion: mision.costo_pista }
        );
      }
      return resultado("Uso: pista, pista confirmar o pista cancelar.", progreso);
    case "enviar":
      if (argumentos.length !== 1) return resultado("Uso: enviar <clave>.", progreso);
      if (progreso.clave_encontrada) return resultado("La clave ya fue aceptada.", progreso);
      if (progreso.intentos_clave >= 10) return resultado("Has agotado los 10 envíos de clave.", progreso);
      if (!formatoClaveValido(argumentos[0])) return resultado("Formato de clave inválido. El intento no se ha consumido.", progreso);
      return resultado("Envío pendiente de verificación.", progreso, {}, { accion: { tipo: "enviar_clave", valor: argumentos[0].toUpperCase() } });
    case "clear":
      if (argumentos.length === 0) return resultado("Usa clear en la terminal para limpiar la pantalla.", progreso);
      break;
    default:
      return resultado("Comando desconocido. Escribe help para ver los comandos y ejemplos.", progreso);
  }
  return resultado("Argumentos no válidos. Escribe help para ver ejemplos.", progreso);
}
