import { nombraElProducto } from '../dominio/producto.js';
import { FRASE_SIN_INFORMACION, SALUDO_INICIAL } from '../dominio/respuestasFijas.js';
import { formatearSoles as soles, sinTildes } from '../compartido/texto.js';
import { pideDatoDePagoQueFalta, quierePagar } from './agente/intencion.js';
import { daNumeroDePagoAjeno, limpiarEstilo, revisarRespuesta } from './agente/guardas.js';

const normalizar = (t) => sinTildes(t).toLowerCase().replace(/[¿?¡!.,]/g, '').trim();

export function quitarSaludoRepetido(texto) {
  const sinSaludo = texto.replace(/^\s*¡?\s*hola\b[\s,.!¡]*/i, '');
  if (sinSaludo === texto) return texto;
  return sinSaludo.charAt(0).toUpperCase() + sinSaludo.slice(1);
}

export function aplicarSaludoInicial(texto, primerContacto) {
  if (!primerContacto) return [texto];
  if (normalizar(texto).startsWith(normalizar(SALUDO_INICIAL))) return [texto];
  const resto = quitarSaludoRepetido(texto).trim();
  return resto ? [SALUDO_INICIAL, resto] : [SALUDO_INICIAL];
}

export function contieneFraseSinInformacion(texto) {
  return normalizar(texto).includes(normalizar(FRASE_SIN_INFORMACION.split(',')[0]));
}

// "tu número" queda fuera: ahí se piden datos del cliente.
const SIN_DATO_DE_PAGO = /,?\s*(?:pero\s+)?(?:por ahora\s+|aún\s+|todavía\s+)?no (?:tengo|cuento con)(?![^.?!]*\btus?\b)[^.?!]*\b(?:n[uú]mero|cuenta|datos?|informaci[oó]n)[^.?!]*[.?!]*/i;

export function asegurarFraseSinInformacion(texto) {
  if (contieneFraseSinInformacion(texto) || !/yape|plin|transf|pag/i.test(texto) || !SIN_DATO_DE_PAGO.test(texto)) return texto;
  const [antes, despues] = texto.split(SIN_DATO_DE_PAGO, 2).map((t) => t.trim());
  const inicio = antes && !/[.?!]$/.test(antes) ? `${antes}.` : antes;
  return [inicio, FRASE_SIN_INFORMACION, /[\p{L}\d]/u.test(despues) ? despues : ''].filter(Boolean).join(' ');
}

export function asegurarDatosDePago(texto, { mensaje, pedido, metodosPago }) {
  const faltaDato = pideDatoDePagoQueFalta(mensaje, metodosPago);
  if (!faltaDato && !quierePagar(mensaje)) return texto;

  const nombraTodo = [pedido.codigo, soles(pedido.total), 'Yape', 'Plin'].every((dato) => texto.includes(dato));
  if (nombraTodo && contieneFraseSinInformacion(texto) === faltaDato) return texto;

  const datos = `Tu pedido ${pedido.codigo} es por ${soles(pedido.total)}.`;
  const preguntaOtraCosa = !faltaDato && mensaje.includes('?');
  const cierre = faltaDato ? FRASE_SIN_INFORMACION : preguntaOtraCosa && texto;
  return [datos, metodosPago, cierre].filter(Boolean).join(' ');
}

export function asegurarResumen(texto, verificacion) {
  if (!verificacion?.todo_disponible || !verificacion.lineas?.length) return texto;
  const montos = [...verificacion.lineas.map((l) => l.subtotal), verificacion.total].map(soles);
  if (montos.every((m) => texto.includes(m))) return texto;
  const lineas = verificacion.lineas.map((l) => `${l.cantidad_solicitada} ${l.nombre}: ${soles(l.subtotal)}`);
  const pregunta = texto.split('\n').map((l) => l.trim()).filter((l) => l.includes('?')).at(-1) ?? '¿Está bien así?';
  return ['Sería así 📦', ...lineas, `Total: ${soles(verificacion.total)}`, '', pregunta].join('\n');
}

const AVISOS_DE_LO_HECHO = {
  registrar_pedido: ({ pedido }) => `Tu pedido ${pedido.codigo_pedido} quedó registrado ✅ Total: ${soles(pedido.total)}`,
  modificar_pedido: ({ pedido }) => `Tu pedido ${pedido.codigo_pedido} quedó actualizado ✅ Total: ${soles(pedido.total)}`,
  cancelar_pedido: ({ pedido }) => `Tu pedido ${pedido.codigo_pedido} quedó anulado.`,
  registrar_solicitud: ({ solicitud }) => `Registré tu solicitud con el código ${solicitud.codigo_solicitud}. Una persona del equipo te contactará.`,
};

export function respuestaDeRespaldo(llamadas) {
  const hechas = llamadas.filter((l) => l.resultado?.ok && AVISOS_DE_LO_HECHO[l.nombre]);
  const avisos = new Set(hechas.map((l) => AVISOS_DE_LO_HECHO[l.nombre](l.resultado)));
  return avisos.size ? [...avisos].join('\n') : null;
}

const YA_SUGIERE = /S\/ ?\d|¿cu[aá]nt/i;

export function asegurarSugerencia(texto, llamadas) {
  const busqueda = llamadas.findLast((l) => l.nombre === 'buscar_para_proyecto');
  if (!busqueda?.resultado?.productos || YA_SUGIERE.test(texto)) return texto;
  const buscados = Object.values(JSON.parse(busqueda.argumentos)).flat().filter(Boolean);
  const productos = busqueda.resultado.productos.filter((p) => buscados.some((b) => nombraElProducto(b, p.nombre)));
  if (productos.length === 0) return texto;
  const opciones = productos.slice(0, 2).map((p) => `${p.nombre} (${soles(p.precio)})`);
  return `Para ese trabajo te pueden ayudar: ${opciones.join(', ')}. ${texto}`;
}

function resumenPorMostrar(llamadas) {
  const guardado = llamadas.some((l) => ['registrar_pedido', 'modificar_pedido'].includes(l.nombre) && l.resultado?.ok);
  return guardado ? null : llamadas.findLast((l) => l.nombre === 'verificar_disponibilidad')?.resultado;
}

const CAMBIAN_EL_TURNO = ['verificar_disponibilidad', 'registrar_pedido', 'modificar_pedido', 'cancelar_pedido', 'registrar_solicitud'];

function pedidoPorPagar({ llamadas, pedidosRecientes, pedidoEnCurso }) {
  if (pedidoEnCurso || llamadas.some((l) => CAMBIAN_EL_TURNO.includes(l.nombre))) return null;
  const pendientes = pedidosRecientes.filter((p) => p.estado === 'pendiente');
  return pendientes.length === 1 ? pendientes[0] : null;
}

export function ajustarRespuesta(texto, { mensaje, llamadas, pedidosRecientes, pedidoEnCurso, metodosPago }) {
  const revision = revisarRespuesta(texto);
  let ajustada = revision.bloqueada ? respuestaDeRespaldo(llamadas) ?? revision.texto : texto;

  ajustada = asegurarFraseSinInformacion(limpiarEstilo(ajustada));
  ajustada = asegurarResumen(ajustada, resumenPorMostrar(llamadas));
  ajustada = asegurarSugerencia(ajustada, llamadas);
  const pedido = pedidoPorPagar({ llamadas, pedidosRecientes, pedidoEnCurso });
  if (pedido) ajustada = asegurarDatosDePago(ajustada, { mensaje, pedido, metodosPago });

  if (daNumeroDePagoAjeno(ajustada, metodosPago)) {
    const segura = [respuestaDeRespaldo(llamadas), metodosPago, FRASE_SIN_INFORMACION].filter(Boolean).join(' ');
    return { texto: segura, bloqueo: 'numero_de_pago_ajeno' };
  }
  return { texto: ajustada, bloqueo: revision.motivo ?? null };
}
