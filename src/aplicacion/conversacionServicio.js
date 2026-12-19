import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { ejecutarAgente } from './agente/agente.js';
import { crearEjecutores } from './agente/herramientas/index.js';
import { describirTurno, INSTRUCCIONES } from './agente/prompt.js';
import { MENSAJE_ERROR_TECNICO } from '../dominio/respuestasFijas.js';
import { ajustarRespuesta, aplicarSaludoInicial, contieneFraseSinInformacion, respuestaDeRespaldo } from './respuestas.js';
import { dentroDeHorario } from '../dominio/horario.js';
import { openai } from '../infraestructura/openai/cliente.js';
import { obtenerOCrearCliente } from '../infraestructura/mysql/clientesRepositorio.js';
import {
  cerrarConversacion,
  esPrimerContacto,
  obtenerConversacion,
  registrarActividad,
} from '../infraestructura/mysql/conversacionesRepositorio.js';
import { abrirConversacion } from './conversacionActiva.js';
import { actualizarResumenSiHaceFalta } from './resumenServicio.js';
import { obtenerMetodosDePago } from './baseConocimiento.js';
import { indicacionDelTurno } from './agente/intencion.js';
import { sugerenciasEnOrden } from './agente/sugerencias.js';
import { buscarTurnoGuardado, guardarMensaje, obtenerAccionesHechas, obtenerBusquedasRecientes, obtenerContexto, obtenerProductosVistos } from '../infraestructura/mysql/mensajesRepositorio.js';
import { conTiempos } from '../compartido/tiempos.js';
import { registrarConsultaPendiente } from '../infraestructura/mysql/consultasRepositorio.js';
import { contarPedidosCliente, listarPedidosCliente } from '../infraestructura/mysql/pedidosRepositorio.js';
import { listarSolicitudesCliente } from '../infraestructura/mysql/solicitudesRepositorio.js';
import { crearColaPorClave } from '../compartido/colaPorClave.js';

const encolarPorCliente = crearColaPorClave();

const formatoFecha = new Intl.DateTimeFormat('es-PE', {
  timeZone: env.ZONA_HORARIA,
  weekday: 'long',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const usoConExito = (llamadas, nombre) => llamadas.some((l) => l.nombre === nombre && l.resultado?.ok);

async function guardarNuevos(conversacionId, nuevos, esReintento) {
  const guardados = [];
  for (const m of nuevos) {
    const id = await guardarMensaje({ conversacionId, rol: 'usuario', contenido: m.texto, idExterno: m.mid ?? null });
    if (id !== null || esReintento) guardados.push(m.texto);
  }
  return guardados;
}

async function armarHistorial(conversacionId, resumidoHastaId) {
  const recientes = await obtenerContexto(conversacionId, env.MAX_MENSAJES_CONTEXTO, resumidoHastaId ?? 0);
  const acciones = await obtenerAccionesHechas(conversacionId, recientes[0].id);
  return [
    ...recientes,
    ...acciones.map((a) => ({ id: a.id, rol: 'sistema', contenido: `Operación completada en el sistema: ${respuestaDeRespaldo([a])}` })),
  ].sort((a, b) => a.id - b.id);
}

async function reunirContexto(conversacionId, clienteId) {
  const { resumen, resumen_hasta_id: resumidoHastaId, pedido_en_curso: pedidoEnCurso } = await obtenerConversacion(conversacionId);
  const historial = await armarHistorial(conversacionId, resumidoHastaId);
  const [productosVistos, busquedas, pedidosRecientes, solicitudes, conteoPedidos, metodosPago] = await Promise.all([
    obtenerProductosVistos(conversacionId),
    obtenerBusquedasRecientes(conversacionId),
    listarPedidosCliente(clienteId, { limite: 3 }),
    listarSolicitudesCliente(clienteId),
    contarPedidosCliente(clienteId),
    obtenerMetodosDePago().catch(() => null),
  ]);
  const datosTurno = { resumen, pedidoEnCurso, productosVistos, sugerencias: sugerenciasEnOrden(busquedas), pedidosRecientes, solicitudes, totalPedidos: conteoPedidos.total, metodosPago };
  return { historial, datosTurno };
}

async function generarRespuesta({ cliente, conversacionId, primerContacto, mensaje }) {
  const { historial, datosTurno } = await reunirContexto(conversacionId, cliente.id);
  const ahora = new Date();
  try {
    const { resultado, tiempos } = await conTiempos(() => ejecutarAgente({
      openai,
      modelo: env.OPENAI_MODEL,
      esfuerzoRazonamiento: env.OPENAI_REASONING_EFFORT,
      verbosidad: env.OPENAI_VERBOSITY,
      instrucciones: INSTRUCCIONES,
      datosTurno: describirTurno({
        ...datosTurno,
        ahora: formatoFecha.format(ahora),
        abierto: dentroDeHorario(ahora, env.ZONA_HORARIA),
        primerContacto,
        cliente,
      }),
      indicacion: indicacionDelTurno(mensaje, datosTurno),
      historial,
      ejecutores: crearEjecutores({ clienteId: cliente.id, conversacionId }),
      maxPasos: env.MAX_PASOS_AGENTE,
      logger,
    }));
    const { llamadas } = resultado;
    const borrador = resultado.texto || respuestaDeRespaldo(llamadas) || MENSAJE_ERROR_TECNICO;
    const { texto, bloqueo } = ajustarRespuesta(borrador, { mensaje, llamadas, ...datosTurno });
    if (bloqueo) logger.warn({ clienteId: cliente.id, motivo: bloqueo }, 'Respuesta del modelo reemplazada por una guarda');
    return { texto, llamadas, tiempos };
  } catch (error) {
    logger.error({ err: error, clienteId: cliente.id }, 'Error del agente');
    const llamadas = error.llamadas ?? [];
    return { texto: respuestaDeRespaldo(llamadas) ?? MENSAJE_ERROR_TECNICO, llamadas, tiempos: {} };
  }
}

async function guardarTurno({ clienteId, conversacionId, mensaje, texto, respuestas, llamadas }) {
  for (const { nombre, argumentos, resultado } of llamadas) {
    await guardarMensaje({ conversacionId, rol: 'herramienta', contenido: nombre, metadatos: { argumentos, resultado } });
  }
  const mensajeId = await guardarMensaje({ conversacionId, rol: 'asistente', contenido: respuestas.join('\n\n') });

  if (contieneFraseSinInformacion(texto) && !usoConExito(llamadas, 'registrar_consulta_pendiente')) {
    await registrarConsultaPendiente({ clienteId, conversacionId, pregunta: mensaje });
  }
  await registrarActividad(conversacionId);
  return mensajeId;
}

async function atenderTurno(cliente, { nuevos, reintento }) {
  const turnoPrevio = reintento ? await buscarTurnoGuardado(nuevos.map((m) => m.mid).filter(Boolean)) : null;
  if (turnoPrevio?.respuesta) {
    const { id: mensajeId, contenido } = turnoPrevio.respuesta;
    return { respuestas: [contenido], duplicado: false, mensajeId };
  }

  const conversacionId = turnoPrevio?.conversacionId ?? (await abrirConversacion(cliente.id));
  const primerContacto = await esPrimerContacto(cliente.id);
  const guardados = await guardarNuevos(conversacionId, nuevos, Boolean(turnoPrevio));
  if (guardados.length === 0) {
    logger.info({ mids: nuevos.map((m) => m.mid) }, 'Mensajes duplicados ignorados');
    return { respuestas: [], duplicado: true };
  }

  const inicio = Date.now();
  const mensaje = guardados.join('\n');
  const { texto, llamadas, tiempos } = await generarRespuesta({ cliente, conversacionId, primerContacto, mensaje });
  const respuestas = aplicarSaludoInicial(texto, primerContacto);
  const mensajeId = await guardarTurno({ clienteId: cliente.id, conversacionId, mensaje, texto, respuestas, llamadas });

  if (usoConExito(llamadas, 'registrar_pedido')) {
    await cerrarConversacion(conversacionId);
  } else {
    encolarPorCliente(cliente.id, () => actualizarResumenSiHaceFalta(conversacionId));
  }

  logger.info(
    { clienteId: cliente.id, conversacionId, mensajes: guardados.length, herramientas: llamadas.map((l) => l.nombre), ms: Date.now() - inicio, tiempos },
    'Turno procesado',
  );
  return { respuestas, duplicado: false, conversacionId, mensajeId, tiempos };
}

export async function procesarMensaje({ canal, idExterno, texto, idMensajeExterno = null, mensajes, reintento = false }) {
  const nuevos = mensajes ?? [{ texto, mid: idMensajeExterno }];
  const cliente = await obtenerOCrearCliente(canal, idExterno);
  return encolarPorCliente(cliente.id, () => atenderTurno(cliente, { nuevos, reintento }));
}
