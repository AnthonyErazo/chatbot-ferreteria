import * as buscarInformacion from './buscarInformacion.js';
import * as buscarProductos from './buscarProductos.js';
import * as buscarParaProyecto from './buscarParaProyecto.js';
import * as verificarDisponibilidad from './verificarDisponibilidad.js';
import * as registrarPedido from './registrarPedido.js';
import * as registrarConsultaPendiente from './registrarConsultaPendiente.js';
import * as consultarMisPedidos from './consultarMisPedidos.js';
import * as cancelarPedido from './cancelarPedido.js';
import * as modificarPedido from './modificarPedido.js';
import * as registrarSolicitud from './registrarSolicitud.js';

const HERRAMIENTAS = [
  buscarInformacion,
  buscarProductos,
  buscarParaProyecto,
  verificarDisponibilidad,
  registrarPedido,
  registrarConsultaPendiente,
  consultarMisPedidos,
  cancelarPedido,
  modificarPedido,
  registrarSolicitud,
];

const porNombre = new Map(HERRAMIENTAS.map((h) => [h.definicion.name, h]));

export const DEFINICIONES_HERRAMIENTAS = HERRAMIENTAS.map((h) => h.definicion);

export function crearEjecutores(contexto) {
  return Object.fromEntries(HERRAMIENTAS.map((h) => [h.definicion.name, (argumentos) => h.ejecutar(argumentos, contexto)]));
}

export function validarArgumentos(nombre, argumentos) {
  const herramienta = porNombre.get(nombre);
  if (!herramienta) return { ok: false, error: `Herramienta desconocida: ${nombre}` };
  const resultado = herramienta.validador.safeParse(argumentos);
  if (!resultado.success) {
    return {
      ok: false,
      error: `Argumentos inválidos: ${resultado.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`,
    };
  }
  return { ok: true, datos: resultado.data };
}
