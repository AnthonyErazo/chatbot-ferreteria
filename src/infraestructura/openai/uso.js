const uso = new Map();

function registro(modelo) {
  if (!uso.has(modelo)) {
    uso.set(modelo, { llamadas: 0, entrada: 0, entradaCache: 0, salida: 0, razonamiento: 0, segundosAudio: 0 });
  }
  return uso.get(modelo);
}

export function registrarUso(modelo, usage) {
  const r = registro(modelo ?? 'desconocido');
  r.llamadas += 1;
  if (!usage) return;
  if (usage.type === 'duration') {
    r.segundosAudio += usage.seconds ?? 0;
    return;
  }
  r.entrada += usage.input_tokens ?? usage.prompt_tokens ?? 0;
  r.entradaCache += usage.input_tokens_details?.cached_tokens ?? 0;
  r.salida += usage.output_tokens ?? 0;
  r.razonamiento += usage.output_tokens_details?.reasoning_tokens ?? 0;
}

export function obtenerUso() {
  return Object.fromEntries([...uso].map(([m, r]) => [m, { ...r }]));
}

export function reiniciarUso() {
  uso.clear();
}

export function medirCliente(cliente) {
  const envolver = (objeto, metodo) => {
    const original = objeto[metodo].bind(objeto);
    objeto[metodo] = async (params, ...resto) => {
      const respuesta = await original(params, ...resto);
      registrarUso(respuesta?.model ?? params?.model, respuesta?.usage);
      return respuesta;
    };
  };
  envolver(cliente.responses, 'create');
  envolver(cliente.embeddings, 'create');
  envolver(cliente.audio.transcriptions, 'create');
  return cliente;
}
