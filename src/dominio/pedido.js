import { ErrorNegocio } from '../compartido/errores.js';
import { redondear2 } from '../compartido/texto.js';

export const ESTADO_PEDIDO = { PENDIENTE: 'pendiente', CANCELADO: 'cancelado' };

export function normalizarCelular(valor) {
  const digitos = String(valor ?? '').replace(/[^\d]/g, '').replace(/^51(?=9\d{8}$)/, '');
  return /^9\d{8}$/.test(digitos) ? digitos : null;
}

export function validarDatosEntrega({ nombre, celular, direccion }) {
  const celularNormalizado = normalizarCelular(celular);
  if (!celularNormalizado) {
    throw new ErrorNegocio('El celular debe tener 9 dígitos y empezar con 9 (por ejemplo 987654321).');
  }
  if (!nombre?.trim() || nombre.trim().length < 3) throw new ErrorNegocio('Falta el nombre completo del cliente.');
  if (!direccion?.trim() || direccion.trim().length < 5) throw new ErrorNegocio('Falta una dirección de entrega válida.');
  return { nombre: nombre.trim(), celular: celularNormalizado, direccion: direccion.trim() };
}

export function agruparItems(items) {
  const cantidades = new Map();
  for (const { producto_id, cantidad } of items) {
    cantidades.set(producto_id, (cantidades.get(producto_id) ?? 0) + cantidad);
  }
  return [...cantidades].map(([productoId, cantidad]) => ({ productoId, cantidad }));
}

export function armarResumen(items, productosPorId) {
  const lineas = items.map(({ productoId, cantidad }) => {
    const p = productosPorId.get(productoId);
    if (!p) return { producto_id: productoId, disponible: false, motivo: 'Producto no existe en el catálogo' };
    const alcanza = p.stock >= cantidad;
    return {
      producto_id: p.id,
      nombre: p.nombre,
      cantidad_solicitada: cantidad,
      stock_disponible: p.stock,
      precio_unitario: p.precio,
      subtotal: redondear2(p.precio * cantidad),
      disponible: alcanza,
      ...(alcanza ? {} : { motivo: `Solo hay ${p.stock} ${p.unidad}(s) disponibles` }),
    };
  });
  const total = redondear2(lineas.filter((l) => l.disponible).reduce((s, l) => s + l.subtotal, 0));
  return { lineas, total, todo_disponible: lineas.every((l) => l.disponible) };
}

export function detalleParaGuardar(resumen) {
  return resumen.lineas.map((l) => ({
    productoId: l.producto_id,
    cantidad: l.cantidad_solicitada,
    precioUnitario: l.precio_unitario,
    subtotal: l.subtotal,
  }));
}

export function exigirPendiente(pedido, codigo) {
  if (!pedido) throw new ErrorNegocio(`No encontré el pedido ${codigo} entre los pedidos de este cliente.`);
  if (pedido.estado !== ESTADO_PEDIDO.PENDIENTE) {
    throw new ErrorNegocio(
      `El pedido ${codigo} está "${pedido.estado}" y ya no se puede cambiar por este medio. Ofrece registrar una solicitud.`,
    );
  }
  return pedido;
}
