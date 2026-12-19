export function dividirTexto(texto, max = 1900) {
  const partes = [];
  let resto = texto.trim();
  while (resto.length > max) {
    let corte = resto.lastIndexOf('\n', max);
    if (corte < max * 0.5) corte = resto.lastIndexOf(' ', max);
    if (corte <= 0) corte = max;
    partes.push(resto.slice(0, corte).trim());
    resto = resto.slice(corte).trim();
  }
  if (resto) partes.push(resto);
  return partes;
}

export const sinTildes = (texto) => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export const redondear2 = (n) => Math.round(n * 100) / 100;

export const formatearSoles = (n) => `S/ ${Number(n).toFixed(2)}`;

const PALABRAS_VACIAS = new Set(
  ('a al algo alguna alguno con como cual cuanto cuesta de del el ella en es esta este hay la las lo los me mi ' +
   'necesito no o para pero por precio que quiero se si sin su tienen tiene un una uno unos y ya tengo hola ' +
   'favor busco vende venden quisiera cuánto cuál qué cómo')
    .split(' '),
);

export function palabrasClave(texto) {
  return String(texto)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((p) => p.length >= 3 && !PALABRAS_VACIAS.has(p))
    .join(' ');
}
