import OpenAI from 'openai';
import { env } from '../../config/env.js';
import { medirCliente } from './uso.js';

export const openai = medirCliente(
  new OpenAI({
    apiKey: env.OPENAI_API_KEY,
    timeout: env.OPENAI_TIMEOUT_MS,
    maxRetries: 2,
  }),
);
