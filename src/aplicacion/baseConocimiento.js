import { env } from '../config/env.js';
import { qdrant } from '../infraestructura/qdrant/cliente.js';
import { generarEmbedding } from '../infraestructura/openai/embeddings.js';
import { fusionarRRF } from '../compartido/fusion.js';
import { reintentarUnaVez } from '../compartido/reintento.js';
import { medir } from '../compartido/tiempos.js';
import { buscarPreguntasPorPalabras, obtenerPreguntasPorIds } from '../infraestructura/mysql/conocimientoRepositorio.js';
import { buscarProductosPorPalabras } from '../infraestructura/mysql/productosRepositorio.js';

async function busquedaSemantica(coleccion, consulta, umbral, limite) {
  const vector = await generarEmbedding(consulta);
  const parametros = { query: vector, limit: limite, score_threshold: umbral, with_payload: false };
  const { points } = await medir('qdrant', () => reintentarUnaVez(() => qdrant.query(coleccion, parametros)));
  return points.map((p) => ({ id: Number(p.id), similitud: Number(p.score.toFixed(3)) }));
}

async function busquedaHibrida({ coleccion, umbral, buscarPorPalabras, consulta, limite }) {
  const [semantica, palabras] = await Promise.all([
    busquedaSemantica(coleccion, consulta, umbral, limite + 2),
    medir('mysql_fulltext', () => buscarPorPalabras(consulta, limite + 2)),
  ]);
  const similitudes = new Map(semantica.map((s) => [s.id, s.similitud]));
  return fusionarRRF([semantica.map((s) => s.id), palabras])
    .slice(0, limite)
    .map((id) => ({ id, similitud: similitudes.get(id) ?? null, por_palabras: palabras.includes(id) }));
}

export async function buscarEnFaq(consulta, limite = 3) {
  const candidatos = await busquedaHibrida({
    coleccion: env.QDRANT_COLECCION_FAQ,
    umbral: env.UMBRAL_SIMILITUD_FAQ,
    buscarPorPalabras: buscarPreguntasPorPalabras,
    consulta,
    limite,
  });
  const porId = new Map((await obtenerPreguntasPorIds(candidatos.map((c) => c.id))).map((f) => [f.id, f]));
  return candidatos
    .filter((c) => porId.has(c.id))
    .map((c) => ({
      pregunta: porId.get(c.id).pregunta,
      respuesta: porId.get(c.id).respuesta,
      categoria: porId.get(c.id).categoria,
      similitud: c.similitud,
      coincide_por_palabras: c.por_palabras,
    }));
}

export async function obtenerMetodosDePago() {
  const [id] = await buscarPreguntasPorPalabras('métodos de pago', 1);
  if (!id) return null;
  return (await obtenerPreguntasPorIds([id]))[0]?.respuesta ?? null;
}

export async function buscarCandidatosProductos(consulta, limite = 5) {
  return busquedaHibrida({
    coleccion: env.QDRANT_COLECCION_PRODUCTOS,
    umbral: env.UMBRAL_SIMILITUD_PRODUCTOS,
    buscarPorPalabras: buscarProductosPorPalabras,
    consulta,
    limite,
  });
}
