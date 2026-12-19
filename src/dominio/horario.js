export const HORARIO_ATENCION = { diasCerrados: ['Sun'], apertura: 8, cierre: 18 };

export function dentroDeHorario(fecha, zonaHoraria) {
  const formato = new Intl.DateTimeFormat('en-US', { timeZone: zonaHoraria, weekday: 'short', hour: 'numeric', hourCycle: 'h23' });
  const partes = Object.fromEntries(formato.formatToParts(fecha).map((p) => [p.type, p.value]));
  const hora = Number(partes.hour);
  return !HORARIO_ATENCION.diasCerrados.includes(partes.weekday) && hora >= HORARIO_ATENCION.apertura && hora < HORARIO_ATENCION.cierre;
}
