export function crearColaPorClave() {
  const colas = new Map();

  return function encolar(clave, trabajo) {
    const anterior = colas.get(clave) ?? Promise.resolve();
    const actual = anterior.then(trabajo);
    const marcador = actual
      .catch(() => {})
      .then(() => {
        if (colas.get(clave) === marcador) colas.delete(clave);
      });
    colas.set(clave, marcador);
    return actual;
  };
}
