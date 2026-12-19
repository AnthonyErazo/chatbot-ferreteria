import http from 'node:http';
import crypto from 'node:crypto';

const DIMENSIONES = 1536;

export function embeddingFalso(texto) {
  const limpio = ` ${texto.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ')} `;
  const vector = new Array(DIMENSIONES).fill(0);
  for (let i = 0; i < limpio.length - 2; i++) {
    const h = crypto.createHash('md5').update(limpio.slice(i, i + 3)).digest();
    vector[h.readUInt32LE(0) % DIMENSIONES] += 1;
  }
  const norma = Math.hypot(...vector) || 1;
  return vector.map((v) => v / norma);
}

function leerCuerpo(req) {
  return new Promise((resolve) => {
    let datos = '';
    req.on('data', (c) => (datos += c));
    req.on('end', () => {
      try {
        resolve(datos ? JSON.parse(datos) : {});
      } catch {
        resolve({ crudo: datos });
      }
    });
  });
}

const esDatosDelTurno = (m) => m.role === 'developer' && m.content.startsWith('<datos_turno>');
export const datosDelTurno = (peticion) => peticion.input.find(esDatosDelTurno).content;
export const conversacion = (peticion) => peticion.input.filter((m) => !esDatosDelTurno(m));

export async function iniciarSimuladores() {
  const estado = { guion: [], peticionesModelo: [], enviadosMessenger: [], resumenesPedidos: [], transcripciones: 0, fallosEnvio: 0, codigoFallo: null };

  const servidor = http.createServer(async (req, res) => {
    const cuerpo = await leerCuerpo(req);
    const responder = (json) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(json));
    };

    if (req.url.startsWith('/adjuntos/')) {
      res.writeHead(200, { 'content-type': 'audio/mp4' });
      return res.end(`AUDIO:${decodeURIComponent(req.url.split('/adjuntos/')[1])}:FIN`);
    }

    if (req.url.startsWith('/v1/audio/transcriptions')) {
      estado.transcripciones++;
      const dicho = /AUDIO:(.*?):FIN/.exec(cuerpo.crudo ?? '')?.[1] ?? '';
      return responder({ text: dicho });
    }

    if (req.url.startsWith('/v1/embeddings')) {
      const entradas = Array.isArray(cuerpo.input) ? cuerpo.input : [cuerpo.input];
      return responder({
        object: 'list',
        data: entradas.map((t, index) => ({ object: 'embedding', index, embedding: embeddingFalso(t) })),
        model: cuerpo.model,
      });
    }

    if (req.url.startsWith('/v1/responses')) {
      if (cuerpo.instructions?.startsWith('Resume')) {
        estado.resumenesPedidos.push(cuerpo.input);
        const texto = 'RESUMEN: el cliente pregunta por productos.';
        return responder({ id: 'resp_r', object: 'response', status: 'completed', model: cuerpo.model,
          output: [{ type: 'message', id: 'msg_r', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: texto, annotations: [] }] }] });
      }
      estado.peticionesModelo.push(cuerpo);
      const paso = estado.guion.shift();
      if (!paso) throw new Error('El guion del modelo se quedó sin pasos');
      const salida = paso(cuerpo);
      if (salida.estadoHttp) {
        res.writeHead(salida.estadoHttp, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ error: { message: 'fallo simulado' } }));
      }
      const output = typeof salida === 'string'
        ? [{ type: 'message', id: 'msg_1', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: salida, annotations: [] }] }]
        : salida.map((l, i) => ({ type: 'function_call', id: `fc_${i}`, call_id: `call_${Date.now()}_${i}`, status: 'completed', name: l.name, arguments: JSON.stringify(l.args) }));
      return responder({ id: 'resp_1', object: 'response', status: 'completed', model: cuerpo.model, output });
    }

    if (req.url.includes('/me/messages')) {
      if (cuerpo.message && estado.fallosEnvio > 0) {
        estado.fallosEnvio--;
        res.writeHead(400, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ error: { code: estado.codigoFallo, message: 'envío rechazado' } }));
      }
      if (cuerpo.message) estado.enviadosMessenger.push(cuerpo);
      return responder({ recipient_id: cuerpo.recipient?.id, message_id: 'm_x' });
    }

    res.writeHead(404).end();
  });

  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${servidor.address().port}`;
  return { url, estado, cerrar: () => new Promise((r) => servidor.close(r)) };
}

export function resultadosHerramientas(peticion) {
  return peticion.input.filter((i) => i.type === 'function_call_output').map((i) => JSON.parse(i.output));
}
