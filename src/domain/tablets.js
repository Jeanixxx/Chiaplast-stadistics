/** Las tablets de Informes y sus recorridos: qué se dice de cada una y cómo se acomoda un día. Puro (tests/etapa6-unit.mjs). */
import { nombreArea } from './catalogo.js';
import { maquinaDe } from './preventivos.js';

const DIA = 24 * 60 * 60 * 1000, MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const mismoDia = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** «hace 4 min», «hoy 9:05 a. m.», «ayer 6:12 p. m.», «28 dic 6:12 p. m.». Con la hora de este equipo; una hora adelantada es «hace un momento». */
export function cuandoFue(t, ahora = new Date()) {
  const d = new Date(t), min = Math.floor((ahora - d) / 60000);
  if (isNaN(d)) return '';
  if (min < 1) return 'hace un momento';
  if (min < 60) return 'hace ' + min + ' min';
  const hora = (d.getHours() % 12 || 12) + ':' + String(d.getMinutes()).padStart(2, '0') + (d.getHours() < 12 ? ' a. m.' : ' p. m.'), ayer = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() - 1);
  const dia = mismoDia(d, ahora) ? 'hoy' : mismoDia(d, ayer) ? 'ayer' : d.getDate() + ' ' + MESES[d.getMonth()] + (d.getFullYear() === ahora.getFullYear() ? '' : ' ' + d.getFullYear());
  return dia + ' ' + hora;
}

/** Cómo va una tablet: { clase del color, estado, senal, faltan }. El color siempre va con su palabra. */
export function comoVa(t, ahora = new Date()) {
  const faltan = Math.max(0, Math.trunc(Number(t.pendientes)) || 0), visto = Date.parse(t.visto_en || ''), callada = !isNaN(visto) && ahora - visto > DIA;
  return {
    faltan, senal: isNaN(visto) ? 'Todavía no manda señal' : 'Última señal: ' + cuandoFue(visto, ahora),
    ...(t.activa === false ? { clase: 'b-gris', estado: 'Desactivada' } : isNaN(visto) ? { clase: 'b-warn', estado: 'Sin conectar' } : callada ? { clase: 'b-warn', estado: 'Más de un día sin señal' } : faltan ? { clase: 'b-warn', estado: faltan === 1 ? 'Falta 1 por enviar' : 'Faltan ' + faltan + ' por enviar' } : { clase: 'b-ok', estado: 'Al corriente' }),
  };
}

/** Cuándo recogió los pendientes, solo si dice algo que no diga su última señal: todavía no los pide o lleva más de un día sin pedirlos. Y si ahí los avisos no suenan. */
export function comoRecibe(t, ahora = new Date()) {
  const pidio = Date.parse(t.pendientes_en || '');
  if (t.activa === false || !t.visto_en) return '';
  return [isNaN(pidio) ? 'todavía no recibe pendientes de Statistics' : ahora - pidio > DIA ? 'recibió pendientes ' + cuandoFue(pidio, ahora) : '', t.suena === false ? 'ahí no suenan los avisos: falta un permiso en la tablet' : ''].filter(Boolean).join(' · ');
}

const texto = v => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '').trim();

/** Un renglón del buzón -> recorrido de una máquina, o null si no se entiende. Es texto de otra app: quien lo pinte lo escapa. */
export function leerRecorrido(fila, lista) {
  const r = fila?.registro;
  if (!r || typeof r !== 'object' || r.v !== 1 || !(texto(r.maquinaId) || texto(r.maquina))) return null;
  const m = maquinaDe(texto(r.maquinaId), lista), filas = (Array.isArray(r.filas) ? r.filas : []).filter(Array.isArray).map(([campo, valor, tipo]) => ({ campo: texto(campo), valor: texto(valor), titulo: Number(tipo) === 1 }));
  return {
    orden: Number(fila.orden), folio: texto(r.folio), lugar: Number(r.lugar) || 0, de: Number(r.de) || 0, fecha: texto(r.fecha) || texto(fila.fecha), hora: texto(r.hora), maquina: m?.code || texto(r.maquina) || texto(r.maquinaId),
    area: nombreArea(m?.area || texto(r.area)) || 'Sin área', estado: texto(r.estado), fallas: Math.max(0, Math.trunc(Number(r.fallas)) || 0), observaciones: texto(r.observaciones), reporto: texto(r.reporto), filas,
  };
}

/** El dato de un renglón que cuenta como falla en Informes. */
export const esFalla = valor => /^(NO|FALLA|EN PARO)$/i.test(valor);

/** Recorridos de un día por área, con las máquinas que tienen falla primero. areas: en qué orden van. Devuelve { areas: [{ area, recorridos }], maquinas, conFalla, folios, danados, nuevos }. */
export function acomodarDia(filas, lista, areas = []) {
  const nuevos = filas.filter(f => Number(f?.registro?.v) > 1).length, buenos = filas.map(f => leerRecorrido(f, lista)).filter(Boolean), por = new Map();
  buenos.forEach(r => por.set(r.area, [...(por.get(r.area) || []), r]));
  const lugar = a => { const i = areas.map(nombreArea).indexOf(a); return i < 0 ? areas.length : i; }, comparar = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  return {
    areas: [...por].sort(([a], [b]) => lugar(a) - lugar(b) || comparar(a, b)).map(([area, recorridos]) => ({ area, recorridos: recorridos.sort((a, b) => b.fallas - a.fallas || comparar(a.hora, b.hora) || a.orden - b.orden) })),
    maquinas: new Set(buenos.map(r => r.area + '|' + r.maquina)).size, conFalla: new Set(buenos.filter(r => r.fallas).map(r => r.area + '|' + r.maquina)).size, folios: new Set(buenos.map(r => r.folio)).size,
    danados: filas.length - buenos.length - nuevos, nuevos,
  };
}
