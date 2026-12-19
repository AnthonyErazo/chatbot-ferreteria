import { env } from '../../config/env.js';
import { openai } from './cliente.js';
import { medir } from '../../compartido/tiempos.js';

export async function generarEmbeddings(textos) {
  const respuesta = await medir('openai_embeddings', () =>
    openai.embeddings.create({
      model: env.OPENAI_EMBEDDING_MODEL,
      input: textos,
      dimensions: env.OPENAI_EMBEDDING_DIMENSIONS,
    }),
  );
  return respuesta.data.map((d) => d.embedding);
}

export async function generarEmbedding(texto) {
  const [vector] = await generarEmbeddings([texto]);
  return vector;
}
