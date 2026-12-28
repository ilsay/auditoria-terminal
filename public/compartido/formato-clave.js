export function formatoClaveValido(candidata) {
  return typeof candidata === "string" && /^COOP-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/i.test(candidata);
}
