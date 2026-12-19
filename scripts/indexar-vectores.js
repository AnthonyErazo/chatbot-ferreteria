import { env } from '../src/config/env.js';
import { pool } from '../src/infraestructura/mysql/conexion.js';
import { qdrant } from '../src/infraestructura/qdrant/cliente.js';
import { generarEmbeddings } from '../src/infraestructura/openai/embeddings.js';
import { listarProductos } from '../src/infraestructura/mysql/productosRepositorio.js';
import { listarPreguntasFrecuentes } from '../src/infraestructura/mysql/conocimientoRepositorio.js';
import { obtenerUso } from '../src/infraestructura/openai/uso.js';
import { calcularCosto, formatoUsd } from './costos.js';

// OpenAI acepta hasta 2048 textos por llamada.
const TAMANO_LOTE = 500;

async function prepararColeccion(nombre) {
  const { exists } = await qdrant.collectionExists(nombre);
  if (exists) {
    const info = await qdrant.getCollection(nombre);
    if (info.config.params.vectors.size === env.OPENAI_EMBEDDING_DIMENSIONS) return;
    await qdrant.deleteCollection(nombre);
  }
  await qdrant.createCollection(nombre, {
    vectors: { size: env.OPENAI_EMBEDDING_DIMENSIONS, distance: 'Cosine' },
  });
  console.log(`Colección ${nombre} creada`);
}

async function indexar(nombre, documentos) {
  const vectores = await generarEmbeddings(documentos.map((d) => d.texto));
  await qdrant.upsert(nombre, {
    wait: true,
    points: documentos.map((d, i) => ({ id: d.id, vector: vectores[i], payload: d.payload })),
  });
}

async function indexarProductos() {
  let total = 0;
  for (;;) {
    const productos = await listarProductos({ limite: TAMANO_LOTE, desde: total });
    if (productos.length === 0) return total;
    await indexar(
      env.QDRANT_COLECCION_PRODUCTOS,
      productos.map((p) => ({
        id: p.id,
        texto: `${p.nombre}. ${p.descripcion}. ${p.palabras_clave}`,
        payload: { sku: p.sku, nombre: p.nombre },
      })),
    );
    total += productos.length;
  }
}

try {
  await prepararColeccion(env.QDRANT_COLECCION_FAQ);
  await prepararColeccion(env.QDRANT_COLECCION_PRODUCTOS);

  const faq = await listarPreguntasFrecuentes();
  await indexar(
    env.QDRANT_COLECCION_FAQ,
    faq.map((f) => ({
      id: f.id,
      texto: `Pregunta: ${f.pregunta}\nRespuesta: ${f.respuesta}`,
      payload: { pregunta: f.pregunta, respuesta: f.respuesta, categoria: f.categoria },
    })),
  );
  console.log(`${faq.length} preguntas frecuentes y ${await indexarProductos()} productos indexados`);

  const { total, detalle } = calcularCosto(obtenerUso());
  for (const [modelo, d] of Object.entries(detalle)) {
    console.log(`Consumo ${modelo}: ${d.llamadas} llamadas, ${d.entrada} tokens, ${formatoUsd(d.costoUsd)}`);
  }
  console.log(`Costo total de la indexación: ${formatoUsd(total)}`);
} finally {
  await pool.end();
}
