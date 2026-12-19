import { pool } from './conexion.js';

// Lo que Messenger no entregó no cuenta como dicho al cliente.
const LLEGO_AL_CLIENTE = "metadatos->'$.entregado' IS NULL";

export async function guardarMensaje({ conversacionId, rol, contenido, metadatos = null, idExterno = null }) {
  try {
    const [resultado] = await pool.execute(
      'INSERT INTO mensajes (conversacion_id, rol, contenido, metadatos, id_externo) VALUES (?, ?, ?, ?, ?)',
      [conversacionId, rol, contenido, metadatos ? JSON.stringify(metadatos) : null, idExterno],
    );
    return resultado.insertId;
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return null;
    throw error;
  }
}

export async function registrarEntrega(mensajeId, entregado) {
  await pool.execute('UPDATE mensajes SET metadatos = ? WHERE id = ?', [entregado ? null : JSON.stringify({ entregado }), mensajeId]);
}

// Incluye lo que el resumen aún no cubre; el tope evita que crezca sin fin si el resumen falla.
export async function obtenerContexto(conversacionId, limite, resumidoHastaId = 0) {
  const [filas] = await pool.query(
    `SELECT id, rol, contenido FROM (
        SELECT id, rol, contenido FROM mensajes
         WHERE conversacion_id = ? AND rol IN ('usuario', 'asistente') AND id > ? AND ${LLEGO_AL_CLIENTE}
         ORDER BY id DESC LIMIT ?
     ) ultimos ORDER BY id ASC`,
    [conversacionId, resumidoHastaId, limite * 2],
  );
  return filas;
}

export async function buscarTurnoGuardado(mids) {
  if (mids.length === 0) return null;
  const [turnos] = await pool.query(
    `SELECT conversacion_id, MAX(id) AS ultimo_id FROM mensajes
      WHERE id_externo IN (?) GROUP BY conversacion_id ORDER BY ultimo_id DESC LIMIT 1`,
    [mids],
  );
  if (!turnos[0]) return null;
  const { conversacion_id: conversacionId, ultimo_id: ultimoId } = turnos[0];
  const [respuestas] = await pool.query(
    "SELECT id, contenido FROM mensajes WHERE conversacion_id = ? AND rol = 'asistente' AND id > ? ORDER BY id LIMIT 1",
    [conversacionId, ultimoId],
  );
  return { conversacionId, respuesta: respuestas[0] ?? null };
}

export async function ultimoMensajeAsistente(conversacionId) {
  const [filas] = await pool.query(
    `SELECT contenido FROM mensajes WHERE conversacion_id = ? AND rol = 'asistente' AND ${LLEGO_AL_CLIENTE} ORDER BY id DESC LIMIT 1`,
    [conversacionId],
  );
  return filas[0]?.contenido ?? '';
}

export async function ultimosMensajes(conversacionId, limite) {
  const [filas] = await pool.query(
    `SELECT rol, contenido FROM mensajes
      WHERE conversacion_id = ? AND rol IN ('usuario', 'asistente') AND ${LLEGO_AL_CLIENTE}
      ORDER BY id DESC LIMIT ?`,
    [conversacionId, limite],
  );
  return filas.reverse();
}

export async function mensajesSinResponder(conversacionId) {
  const [filas] = await pool.query(
    `SELECT contenido FROM mensajes WHERE conversacion_id = ? AND rol = 'usuario'
        AND id > (SELECT COALESCE(MAX(id), 0) FROM mensajes WHERE conversacion_id = ? AND rol = 'asistente')
      ORDER BY id`,
    [conversacionId, conversacionId],
  );
  return filas.map((f) => f.contenido).join('\n');
}

export async function listarMensajesCliente(clienteId, { limite, desde = 0 }) {
  const [filas] = await pool.query(
    `SELECT m.id, m.conversacion_id, m.rol, m.contenido, m.metadatos, m.creado_en
       FROM mensajes m JOIN conversaciones c ON c.id = m.conversacion_id
      WHERE c.cliente_id = ?
      ORDER BY m.id DESC LIMIT ? OFFSET ?`,
    [clienteId, limite, desde],
  );
  return filas;
}

export async function mensajesFueraDeContexto(conversacionId, tamanoVentana, despuesDeId) {
  const [filas] = await pool.query(
    `SELECT id, rol, contenido FROM mensajes
      WHERE conversacion_id = ? AND rol IN ('usuario', 'asistente') AND id > ? AND ${LLEGO_AL_CLIENTE}
        AND id < COALESCE((
          SELECT MIN(id) FROM (
            SELECT id FROM mensajes
             WHERE conversacion_id = ? AND rol IN ('usuario', 'asistente')
             ORDER BY id DESC LIMIT ?
          ) ventana
        ), 0)
      ORDER BY id ASC`,
    [conversacionId, despuesDeId, conversacionId, tamanoVentana],
  );
  return filas;
}

export async function obtenerAccionesHechas(conversacionId, desdeId) {
  const [filas] = await pool.query(
    `SELECT id, contenido, metadatos FROM mensajes
      WHERE conversacion_id = ? AND id > ? AND rol = 'herramienta'
        AND contenido IN ('registrar_pedido', 'modificar_pedido', 'cancelar_pedido', 'registrar_solicitud')
        AND JSON_EXTRACT(metadatos, '$.resultado.ok') = TRUE
      ORDER BY id`,
    [conversacionId, desdeId],
  );
  return filas.map((f) => ({ id: f.id, nombre: f.contenido, resultado: f.metadatos.resultado }));
}

export async function obtenerBusquedasRecientes(conversacionId) {
  const [filas] = await pool.query(
    `SELECT rol, contenido, metadatos FROM mensajes
      WHERE conversacion_id = ? AND creado_en > NOW() - INTERVAL 1 HOUR AND ${LLEGO_AL_CLIENTE}
        AND (rol = 'asistente' OR contenido IN ('buscar_productos', 'buscar_para_proyecto', 'verificar_disponibilidad'))
      ORDER BY id`,
    [conversacionId],
  );
  return filas;
}

export async function obtenerProductosVistos(conversacionId, limite = 10) {
  const [filas] = await pool.query(
    `SELECT metadatos FROM mensajes
      WHERE conversacion_id = ? AND rol = 'herramienta' AND contenido IN ('buscar_productos', 'buscar_para_proyecto')
      ORDER BY id DESC LIMIT 20`,
    [conversacionId],
  );
  const vistos = new Map();
  for (const { metadatos } of filas) {
    for (const p of metadatos?.resultado?.productos ?? []) {
      if (!vistos.has(p.producto_id)) vistos.set(p.producto_id, { producto_id: p.producto_id, nombre: p.nombre, precio: p.precio, descripcion: p.descripcion });
    }
  }
  return [...vistos.values()].slice(0, limite);
}
