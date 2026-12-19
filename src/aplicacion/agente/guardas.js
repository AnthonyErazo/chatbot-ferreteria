import { FRASE_FUERA_DE_ALCANCE } from '../../dominio/respuestasFijas.js';
import { DEFINICIONES_HERRAMIENTAS } from './herramientas/index.js';

const NOMBRES_HERRAMIENTAS = DEFINICIONES_HERRAMIENTAS.map((h) => h.name);
const SECCIONES_PROMPT = ['<rol>', '<fuentes>', '<seguridad>', '<datos_turno>', 'Datos guardados del cliente'];
const PATRONES_CODIGO = [
  /```/,
  /^\s*(def|class|function|const|let|var|public\s+static)\s+\w+.*[(:={]/m,
  /^\s*(import\s+[\w.{]+|from\s+[\w.]+\s+import\s|#include\s*<|require\()/m,
  /^\s*(SELECT|INSERT|UPDATE|DELETE|DROP)\s.+\b(FROM|INTO|SET|TABLE)\b/im,
];

const inicioDeFrase = (texto, posicion) => posicion === 0 || /[.!?¿¡]\s*$/.test(texto.slice(0, posicion));

function sinFuenteInterna(texto) {
  return texto
    .replace(/\b(?:la|nuestra) guía (?:recomienda|sugiere|indica)\b/gi, (_m, pos, t) => (inicioDeFrase(t, pos) ? 'Te recomiendo' : 'te recomiendo'))
    .replace(/\bsegún (?:la|nuestra) (?:guía|información|base de datos),?\s*(.)/gi, (_m, letra, pos, t) =>
      inicioDeFrase(t, pos) ? letra.toUpperCase() : letra);
}

export function limpiarEstilo(texto) {
  return sinFuenteInterna(texto)
    .replace(/\*\*|__/g, '')
    .replace(/^[ \t]*[•·▪*–—-][ \t]+/gm, '')
    .replace(/[ \t]*—[ \t]*/g, ', ')
    .replace(/;(?=\s)/g, ',')
    .replace(/[“”«»]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/…/g, '...');
}

// Un número inventado haría que el cliente pague a otra persona.
export function daNumeroDePagoAjeno(texto, metodosPago) {
  const oficiales = String(metodosPago ?? '').replace(/\D/g, '');
  const menciones = texto.matchAll(/(?:yape|plin|pag(?:ar|o|a)|transf|dep[oó]sit|cuenta|cci)[^.\n?!]*?(\+?\d[\d -]{7,}\d)/gi);
  return [...menciones].some(([, numero]) => !oficiales.includes(numero.replace(/\D/g, '')));
}

export function revisarRespuesta(texto) {
  if (PATRONES_CODIGO.some((p) => p.test(texto))) {
    return { texto: FRASE_FUERA_DE_ALCANCE, bloqueada: true, motivo: 'codigo' };
  }
  if (NOMBRES_HERRAMIENTAS.some((n) => texto.includes(n)) || SECCIONES_PROMPT.some((s) => texto.includes(s))) {
    return { texto: FRASE_FUERA_DE_ALCANCE, bloqueada: true, motivo: 'detalles_internos' };
  }
  return { texto, bloqueada: false };
}
