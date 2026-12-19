import crypto from 'node:crypto';

export function firmaValida(cuerpoCrudo, cabeceraFirma, appSecret) {
  if (!cuerpoCrudo || !cabeceraFirma?.startsWith('sha256=') || !appSecret) return false;
  const esperada = crypto.createHmac('sha256', appSecret).update(cuerpoCrudo).digest('hex');
  const recibida = cabeceraFirma.slice('sha256='.length);
  const a = Buffer.from(esperada, 'hex');
  const b = Buffer.from(recibida, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
