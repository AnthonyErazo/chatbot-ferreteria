// Solo para lecturas: Qdrant puede cerrar una conexión inactiva justo al usarla.
export async function reintentarUnaVez(leer) {
  try {
    return await leer();
  } catch {
    return leer();
  }
}
