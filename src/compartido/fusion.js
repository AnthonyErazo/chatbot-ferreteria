export function fusionarRRF(listas, k = 60) {
  const puntajes = new Map();
  for (const lista of listas) {
    lista.forEach((id, posicion) => {
      puntajes.set(id, (puntajes.get(id) ?? 0) + 1 / (k + posicion + 1));
    });
  }
  return [...puntajes.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}
