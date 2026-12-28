# Auditoría simulada

Simulador de terminal para aprender auditoría de TI. El estudiante explora los servidores de una cooperativa ficticia, encuentra una debilidad de control y la documenta como lo haría un auditor: condición, criterio, causa, efecto y recomendación.

La mayoría de los juegos de hacking terminan al entrar al sistema. Este termina cuando el estudiante explica qué falló y cómo corregirlo, sin salirse del alcance autorizado.

[![Tener acceso no es tener permiso](public/demo/vista-previa.png)](https://auditoria-terminal.sayelojimenez-e.workers.dev/demo/)

**[Probar la demo, sin registro](https://auditoria-terminal.sayelojimenez-e.workers.dev/demo/)** · [Versión para clases](https://auditoria-terminal.sayelojimenez-e.workers.dev) (requiere código del docente)

La terminal interpreta comandos sobre datos ficticios; no se conecta a equipos reales.

**Tecnologías:** JavaScript, Cloudflare Workers, D1, KV y pruebas con Node.js.

## Flujo de la práctica

El estudiante ingresa con el código entregado por su docente, lee y acepta la carta de autorización y explora el entorno simulado dentro del alcance indicado. Tras localizar y enviar la evidencia requerida, documenta el hallazgo y descarga su informe. Las pistas y las acciones fuera de alcance afectan el puntaje orientativo.

## Demo abierta

En `/demo/` se puede probar, sin código, una misión ficticia de una biblioteca: carta, terminal, hallazgo e informe. La misión y la clave aleatoria de cada partida se procesan en el navegador; la demo no llama a la API, D1 ni KV. Solo carga sus recursos estáticos del mismo origen.

El puntaje, las pistas y los intentos son de demostración, no una calificación. Nada se envía ni se guarda en el servidor: el progreso y el borrador permanecen en `sessionStorage` de la pestaña y pueden perderse al cerrarla o si el almacenamiento no está disponible. **Reiniciar demo** borra el progreso de esa demo en la pestaña y genera otra clave. El informe se descarga localmente.

## Arquitectura

- `public/index.html` y `public/app.js`: interfaz de la práctica con ingreso y API.
- `public/demo/`: HTML, JavaScript y misión propios de la demo abierta; no comparten la interfaz de la práctica.
- `public/compartido/motor.js` y `public/compartido/formato-clave.js`: motor y validación de formato compartidos por el Worker y la demo. `public/estilos.css` es común a ambas interfaces.
- `src/`: Worker de Cloudflare, API, generación y verificación de claves, sesiones y progreso.
- D1: estudiantes, sesiones, progreso y hallazgos.
- KV (`MISIONES`): definición de la misión de la práctica. La demo pública usa una misión ficticia independiente en `public/demo/mision-demo.json`.
- `herramientas/`: generador de códigos de estudiante por grupo.
- `migrations/`: esquema de D1. `tests/`: pruebas con el ejecutor integrado de Node.js y una misión ficticia independiente para regresiones.

La misión y los estudiantes de la práctica se administran fuera de los recursos públicos. Los archivos de `privado/`, `.dev.vars`, el estado local de Wrangler y las dependencias están excluidos de Git. El estado local de Wrangler puede contener copias de la misión y de los datos de estudiantes; protégelo y no lo compartas.

## Decisiones de seguridad

La sesión usa una cookie `HttpOnly`, `Secure` y `SameSite=Strict`, de cuatro horas; en D1 se guarda un hash del identificador. Los POST validan el origen y el formato de la solicitud. Una cabecera de contexto evita enviar el trabajo de una pestaña bajo otra sesión. La interfaz aplica CSP, usa texto en lugar de HTML dinámico y mantiene el borrador en el almacenamiento de la pestaña. La API valida el alcance y conserva el progreso en el servidor; la evidencia se genera por estudiante mediante un secreto del entorno.

## Instalación local

Se requiere Node.js 22.19 o posterior con `node:sqlite` y npm. Desde PowerShell en la raíz del proyecto:

```powershell
npm ci
npx wrangler d1 migrations apply DB --local
npx wrangler d1 execute DB --local --file .\privado\estudiantes.sql
npx wrangler kv key put mision-1 --binding MISIONES --path .\privado\mision-1.json --local
npx wrangler dev --local
```

Antes de iniciar el servidor, proporciona un secreto independiente y aleatorio en la variable `FLAG_KEY` de `.dev.vars`, usando el formato de variables de Wrangler. Necesitarás también los archivos privados de misión y estudiantes; no se distribuyen en el repositorio. Usa las mismas opciones de persistencia en los comandos de carga y en el servidor si cambias la ubicación predeterminada de Wrangler. Abre la dirección local indicada por Wrangler.

## Publicación

En una cuenta de Cloudflare autorizada, crea una base D1 y un espacio KV, y configura sus identificadores y los enlaces `DB` y `MISIONES` en `wrangler.jsonc`. Autentica Wrangler, aplica las migraciones a D1 con `--remote`, carga los estudiantes y la misión en los recursos remotos con las opciones equivalentes a las locales y `--remote`, y configura `FLAG_KEY` mediante `npx wrangler secret put FLAG_KEY`. Finalmente, ejecuta `npx wrangler deploy`. Verifica los recursos y permisos antes de cada operación; la publicación y la carga de datos son acciones separadas.

## Códigos para un grupo

```powershell
node herramientas/generar-codigos.js 40 grupo-01
```

Crea en `privado/` un archivo SQL para cargar en D1 y un CSV para que el docente anote a quién entrega cada código. Ese CSV no debe publicarse.

## Pruebas

Ejecuta `npm test`. Las pruebas utilizan escenarios ficticios independientes de la misión privada.

## Limitaciones y uso ético

Es una simulación educativa, no una herramienta de auditoría real ni una evaluación automática definitiva. El código de estudiante es el único factor de ingreso, se almacena en D1 y no hay limitación de frecuencia de ingreso implementada; por eso los códigos deben ser largos y aleatorios, como los que crea el generador incluido. No uses nombres, cédulas ni otros datos sensibles. El borrador depende de la pestaña y puede perderse. El informe y el puntaje requieren revisión docente.

Practica únicamente dentro del alcance autorizado. No uses las técnicas o datos de la actividad para acceder a sistemas reales sin permiso.

## Autor

**Sayelo Emmanuel Jiménez Espinal**  
[LinkedIn](https://www.linkedin.com/in/sayelojimenez)

## Licencia

Publicado bajo la licencia MIT. Consulta el archivo [LICENSE](LICENSE).
