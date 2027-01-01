/** Órdenes de trabajo: su folio y su cierre. Puro: recibe la base (tests/etapa5-a-unit.mjs). */
import { normal, armarParos, corregirParo, fijar, paroDeRenglon } from './paros.js';
import { iso, parseLocalDate } from './dates.js';
import { azar, idDe } from '../data/registros.js';

/**
 * Folio que no se repite: la fecha y cinco letras o números al azar («OT-270101-7F3A9»). usados: Set con los que ya hay; agrega el nuevo.
 * Los anteriores eran los últimos dígitos del reloj y se repetían; esos no cambian.
 */
export function folioNuevo(usados, prefijo = 'OT-', hoy = new Date()) {
  let folio;
  do folio = prefijo + iso(hoy).slice(2).replace(/-/g, '') + '-' + azar().replace(/-/g, '').slice(0, 5).toUpperCase(); while (usados.has(folio));
  usados.add(folio);
  return folio;
}
export const foliosDe = db => new Set((db.workOrders || []).map(o => o?.id));

/** El paro de una orden, también si se juntó con otro; undefined si no tiene horas. */
export const paroDeOrden = (paros, orden) => paros.flatMap(p => [p, ...p.repetidos]).find(p => p.ordenes.includes(orden));

/** Renglón del historial de una orden sin paro: por su liga o, en lo de antes, el que se escribió al crearla. */
function renglonSuelto(renglones, orden) {
  if (orden.paro) return renglones.find(r => paroDeRenglon(r) === orden.paro);
  const fecha = f => iso(parseLocalDate(f));
  return renglones.find(r => !paroDeRenglon(r) && r[1] === 'Correctivo' && r[5] === 'Abierta' && fecha(r[0]) === fecha(orden.date) && r[2] === orden.machine && normal(r[3]) === normal(orden.fault));
}

/**
 * Cierra una orden (esa fila, no su folio) y deja «Cerrado» en su renglón del historial. Si ya estaba cerrada conserva su fecha de cierre.
 * minutos: los del paro si se escribieron; undefined = no se tocan. datos: lo que lleva un paro nuevo además de lo que dice la orden.
 */
export function cerrarOrden(db, orden, { fecha, minutos, datos = {}, cuando }) {
  let armado = armarParos(db), paro = paroDeOrden(armado.paros, orden);
  if (minutos !== undefined) {
    if (paro) corregirParo(db, paro, { minutes: minutos }, cuando);
    else if (minutos > 0) {
      orden.downtime = minutos / 60;
      armado = armarParos(db); paro = paroDeOrden(armado.paros, orden);
      Object.assign(fijar(db, paro).evento, datos);
    }
  }
  // Con su paro ligado, lo que otro equipo corrija en el paro no deja la orden suelta con sus horas.
  if (paro) { if (!paro.deOrden) fijar(db, paro); if (!paro.deOrden) paro.evento.cerrada = orden.cerrada || fecha; }
  orden.status = 'Cerrada';
  orden.cerrada ||= fecha;
  const suyos = paro ? paro.renglones : [renglonSuelto(armado.renglones, orden)].filter(Boolean);
  const r = suyos.find(x => x[5] === 'Abierta') || suyos.find(x => x[1] === 'Correctivo') || suyos[0];
  if (r) { if (!suyos.some(x => x[5] === 'Cerrado')) r[5] = 'Cerrado'; return paro; }
  orden.paro ||= paro?.clave || 'orden:' + idDe(orden);
  db.history.unshift([orden.date, 'Correctivo', orden.machine, orden.fault, orden.technician, 'Cerrado', 'paro:' + orden.paro]);
  return paro;
}
