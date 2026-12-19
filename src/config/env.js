import 'dotenv/config';
import { z } from 'zod';

const esquema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z.string().default('info'),

  OPENAI_API_KEY: z.string().min(1, 'Falta OPENAI_API_KEY'),
  OPENAI_MODEL: z.string().default('gpt-6-luna'),
  OPENAI_REASONING_EFFORT: z.enum(['', 'none', 'minimal', 'low', 'medium', 'high']).default(''),
  OPENAI_VERBOSITY: z.enum(['', 'low', 'medium', 'high']).default('low'),
  OPENAI_EMBEDDING_MODEL: z.string().default('text-embedding-3-small'),
  OPENAI_EMBEDDING_DIMENSIONS: z.coerce.number().int().positive().default(1536),
  OPENAI_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
  OPENAI_TRANSCRIPTION_MODEL: z.string().default('gpt-transcribe'),
  MAX_AUDIO_MB: z.coerce.number().positive().max(25).default(10),

  MYSQL_HOST: z.string().default('localhost'),
  MYSQL_PORT: z.coerce.number().int().positive().default(3306),
  MYSQL_USER: z.string().default('ferreteria'),
  MYSQL_PASSWORD: z.string().min(1, 'Falta MYSQL_PASSWORD'),
  MYSQL_DATABASE: z.string().default('ferreteria'),
  MYSQL_SSL: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),

  QDRANT_URL: z.string().url().default('http://localhost:6333'),
  QDRANT_API_KEY: z.string().optional(),
  QDRANT_COLECCION_FAQ: z.string().default('faq_ferreteria'),
  QDRANT_COLECCION_PRODUCTOS: z.string().default('productos_ferreteria'),
  UMBRAL_SIMILITUD_FAQ: z.coerce.number().min(0).max(1).default(0.4),
  UMBRAL_SIMILITUD_PRODUCTOS: z.coerce.number().min(0).max(1).default(0.3),

  META_VERIFY_TOKEN: z.string().optional(),
  META_APP_SECRET: z.string().optional(),
  META_PAGE_ACCESS_TOKEN: z.string().optional(),
  META_GRAPH_VERSION: z.string().default('v27.0'),
  META_GRAPH_URL: z.string().url().default('https://graph.facebook.com'),
  META_HOSTS_ADJUNTOS: z
    .string()
    .default('fbcdn.net,fbsbx.com,facebook.com')
    .transform((v) => v.split(',').map((h) => h.trim().toLowerCase()).filter(Boolean)),

  REDIS_URL: z.string().optional(),
  ESPERA_AGRUPACION_MS: z.coerce.number().int().min(0).default(8000),
  COLA_CONCURRENCIA: z.coerce.number().int().positive().default(5),

  API_KEY: z.string().min(16, 'API_KEY debe tener al menos 16 caracteres'),

  CONVERSACION_EXPIRA_HORAS: z.coerce.number().positive().default(12),
  CONVERSACION_ARRASTRE_DIAS: z.coerce.number().min(0).default(7),
  MAX_MENSAJES_CONTEXTO: z.coerce.number().int().positive().default(20),
  MAX_PASOS_AGENTE: z.coerce.number().int().positive().default(6),
  ZONA_HORARIA: z.string().default('America/Lima'),
});

const resultado = esquema.safeParse(process.env);
if (!resultado.success) {
  const detalle = resultado.error.issues.map((i) => `- ${i.path.join('.')}: ${i.message}`).join('\n');
  console.error(`Configuración inválida. Revisa tu archivo .env:\n${detalle}`);
  process.exit(1);
}

export const env = Object.freeze(resultado.data);

export const messengerConfigurado = Boolean(
  env.META_VERIFY_TOKEN && env.META_APP_SECRET && env.META_PAGE_ACCESS_TOKEN,
);
