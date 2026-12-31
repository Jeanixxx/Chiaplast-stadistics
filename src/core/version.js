/** Versión de la app. La fija scripts/build-web.mjs a partir de package.json; sin compilar queda "0.0.0". */
/* global __CHIAPLAST_VERSION__ */
export const VERSION = typeof __CHIAPLAST_VERSION__ === 'string' ? __CHIAPLAST_VERSION__ : '0.0.0';

/** Compara dos versiones "1.2.0": >0 si a es mayor, <0 si es menor, 0 si son iguales, null si alguna no es válida. */
export function compararVersiones(a, b) {
  const partes = v => /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(v) ? v.split('.').map(Number) : null;
  const x = partes(a), y = partes(b);
  if (!x || !y) return null;
  return (x[0] - y[0]) || (x[1] - y[1]) || (x[2] - y[2]);
}

/** Valida statistics.json (tipo: 'windows', 'android' o 'web'). Devuelve {version, notas, archivo} para esta plataforma, o null. */
export function leerAviso(texto, tipo, actual) {
  let r;
  try { r = JSON.parse(texto); } catch { return null; }
  if (!r || typeof r !== 'object' || typeof r.version !== 'string') return null;
  if (!(compararVersiones(r.version, actual) > 0)) return null;
  const notas = typeof r.notas === 'string' ? r.notas.trim().slice(0, 300) : '';
  if (tipo === 'web') return { version: r.version, notas, archivo: '' };
  const a = r[tipo];
  const bien = a && typeof a === 'object' && typeof a.archivo === 'string' && /^[\w][\w.-]{0,120}\.(exe|apk)$/i.test(a.archivo)
    && typeof a.sha256 === 'string' && /^[0-9a-f]{64}$/i.test(a.sha256);
  return bien ? { version: r.version, notas, archivo: a.archivo } : null;
}
