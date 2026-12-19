export const PRECIOS = {
  'gpt-6-luna': { entrada: 0.1, entradaCache: 0.01, salida: 0.5 },
  'text-embedding-3-small': { entrada: 0.02, entradaCache: 0.02, salida: 0 },
  'gpt-transcribe': { porMinuto: 0.0045 },
};

function precioDe(modelo) {
  const clave = Object.keys(PRECIOS).find((k) => modelo === k || modelo.startsWith(`${k}-`));
  return clave ? PRECIOS[clave] : null;
}

export function calcularCosto(uso) {
  let total = 0;
  const detalle = {};
  for (const [modelo, r] of Object.entries(uso)) {
    const p = precioDe(modelo);
    let costo = null;
    if (p?.porMinuto !== undefined) costo = (r.segundosAudio / 60) * p.porMinuto;
    else if (p) costo = ((r.entrada - r.entradaCache) * p.entrada + r.entradaCache * p.entradaCache + r.salida * p.salida) / 1e6;
    detalle[modelo] = { ...r, costoUsd: costo };
    total += costo ?? 0;
  }
  return { total, detalle };
}

export function formatoUsd(n) {
  return n === null ? 'sin precio' : `USD ${n.toFixed(5)}`;
}
