/**
 * Las cuentas de la 1.5.0 y anteriores, tal como salían, para enseñarlas junto a las nuevas durante el primer mes.
 * Nada más las usa. Puro: recibe los eventos guardados.
 */
import { iso, parseLocalDate } from './dates.js';

export const DIAS_DE_COMPARACION = 31;
/** true mientras no pasen 31 días desde que este equipo abrió por primera vez la versión con las cuentas nuevas. */
export const seComparan = (desde, hoy) => !!desde && (parseLocalDate(hoy) - parseLocalDate(desde)) / 86400000 < DIAS_DE_COMPARACION;

/** maquinas: Set de nombres. desde y hasta: AAAA-MM-DD. */
export function numerosAnteriores(eventos, maquinas, desde, hasta) {
  const evs = (eventos || []).filter(e => e && maquinas.has(e.machine) && iso(parseLocalDate(e.date)) >= desde && iso(parseLocalDate(e.date)) <= hasta);
  const orden = evs.map(e => ({ d: parseLocalDate(e.date), min: Number(e.minutes) || 0 })).sort((a, b) => a.d - b.d);
  const total = orden.reduce((a, x) => a + x.min, 0), dias = Math.round((parseLocalDate(hasta) - parseLocalDate(desde)) / 86400000) + 1;
  let suma = 0, n = 0;
  for (let i = 1; i < orden.length; i++) { const dif = (orden[i].d - orden[i - 1].d) / 86400000; if (dif > 0 && dif < 400) { suma += dif; n++; } }
  return {
    total, paros: evs.length, mtbf: n ? suma / n : null, mttr: orden.length ? total / orden.length / 60 : null,
    disponibilidad: maquinas.size === 1 ? Math.max(0, 100 - total / (dias * 1440) * 100) : null,
  };
}
