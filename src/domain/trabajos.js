/**
 * Trabajos de cada persona (pantalla Equipo e informe PDF). Puro (tests/etapa5-c-unit.mjs).
 * Cada trabajo sale una vez: el paro con su orden y sus renglones del historial, la orden que no tuvo paro, el renglón suelto
 * y el preventivo. Un preventivo que además está como paro o en el historial, misma máquina y mismo día, es el mismo trabajo.
 */
import { iso, parseLocalDate } from './dates.js';
import { claseDe, enFechas, normal } from './paros.js';
import { esMarca } from './preventivos.js';

const fechaDe = f => iso(parseLocalDate(f));
const dentro = (fecha, desde, hasta) => fecha >= desde && fecha <= hasta;

/** Personas escritas en un campo: el texto completo y, si trae varias («Técnico 1, Técnico 2»), cada una. */
const personasDe = (...textos) => new Set(textos.filter(Boolean).flatMap(t => [t, ...String(t).split(/[,;/&+]|\s+y\s+/i)]).map(normal).filter(Boolean));
export const loHizo = (trabajo, persona) => trabajo.quienes.has(normal(persona));

/** Sin orden que lo diga, una falla es de dificultad media y lo demás baja. */
const prioridadDe = (clase, ordenes = []) => ordenes.find(o => o.priority)?.priority || (clase === 'falla' ? 'Media' : 'Baja');

/** Quita de «libres» los renglones del historial que escribió una orden sin paro: el de su alta y el de su cierre. */
function quitarRenglonesDe(ordenes, libres) {
  const llave = (maquina, texto) => maquina + '\n' + normal(texto), por = new Map();
  libres.forEach(r => { if (claseDe(r[1]) !== 'falla') return; const k = llave(r[2], r[3]); if (por.has(k)) por.get(k).push(r); else por.set(k, [r]); });
  ordenes.forEach(o => {
    const suyos = por.get(llave(o.machine, o.fault)) || [], fecha = fechaDe(o.date);
    const quitar = cual => { const i = suyos.findIndex(cual); if (i >= 0) libres.delete(suyos.splice(i, 1)[0]); };
    quitar(r => r[5] !== 'Cerrado' && fechaDe(r[0]) === fecha);
    if (o.status === 'Cerrada') quitar(r => r[5] === 'Cerrado' && fechaDe(r[0]) >= fecha && normal(r[4]) === normal(o.technician));
  });
}

/**
 * paros y renglones: los de parosActuales(). ordenes: todas. preventivos: lo que devuelve preventivos(). nombreDe: nombre de hoy de la máquina de un preventivo.
 * Devuelve [{ fecha, clase, tipo, maquina, texto, minutos, prioridad, estado, origen, quienes }], del más nuevo al más viejo. minutos: los de esas fechas; null = sin duración.
 */
export function armarTrabajos({ paros, renglones, ordenes, preventivos, nombreDe, desde, hasta }) {
  const conParo = new Set(paros.flatMap(p => [p, ...p.repetidos]).flatMap(p => p.ordenes)), sueltas = ordenes.filter(o => !conParo.has(o)), libres = new Set(renglones);
  quitarRenglonesDe(sueltas, libres);

  const trabajos = enFechas(paros, desde, hasta).map(({ paro, min }) => {
    const suyos = [paro, ...paro.repetidos], orden = suyos.flatMap(p => p.ordenes), filas = suyos.flatMap(p => p.renglones), e = paro.evento;
    return {
      fecha: fechaDe(e.date), clase: paro.clase, tipo: e.type || 'Paro', maquina: e.machine || '', texto: e.desc || '', minutos: min || null, prioridad: prioridadDe(paro.clase, orden),
      estado: orden[0]?.status || filas[0]?.[5] || '', origen: 'Paro', quienes: personasDe(...suyos.map(p => p.evento.tecnico), ...orden.map(o => o.technician), ...filas.map(r => r[4])),
    };
  });
  sueltas.filter(o => dentro(fechaDe(o.date), desde, hasta)).forEach(o => trabajos.push({
    fecha: fechaDe(o.date), clase: 'falla', tipo: 'Correctivo', maquina: o.machine || '', texto: o.fault || '', minutos: null, prioridad: prioridadDe('falla', [o]), estado: o.status || '', origen: 'Orden de trabajo', quienes: personasDe(o.technician),
  }));
  [...libres].filter(r => dentro(fechaDe(r[0]), desde, hasta)).forEach(r => trabajos.push({
    fecha: fechaDe(r[0]), clase: claseDe(r[1]), tipo: r[1] || 'Trabajo', maquina: r[2] || '', texto: r[3] || '', minutos: null, prioridad: prioridadDe(claseDe(r[1])), estado: r[5] || '', origen: 'Historial', quienes: personasDe(r[4]),
  }));

  const yaTiene = new Set();
  preventivos.filter(r => !esMarca(r) && r.hizo && dentro(r.fecha, desde, hasta)).forEach(r => {
    const clase = r.tipo === 'correctivo' ? 'falla' : 'preventivo', maquina = nombreDe(r), quienes = personasDe(r.hizo), minutos = Number(r.minutos) > 0 ? Number(r.minutos) : null, origen = r.folio || 'Preventivo';
    // De una falla puede haber varias el mismo día: solo es la misma si la hizo la misma persona.
    const mismo = trabajos.find(t => !yaTiene.has(t) && t.clase === clase && t.maquina === maquina && t.fecha === r.fecha && (clase === 'preventivo' || [...quienes].some(q => t.quienes.has(q))));
    if (mismo) { yaTiene.add(mismo); mismo.minutos = minutos ?? mismo.minutos; mismo.origen += ' · ' + origen; quienes.forEach(q => mismo.quienes.add(q)); return; }
    const nuevo = { fecha: r.fecha, clase, tipo: clase === 'falla' ? 'Correctivo' : 'Preventivo', maquina, texto: (r.alcance ? r.actividad : r.observaciones) || '', minutos, prioridad: prioridadDe(clase), estado: r.estado === 'no_liberada' ? 'No liberada' : 'Liberada', origen, quienes };
    yaTiene.add(nuevo);
    trabajos.push(nuevo);
  });
  return trabajos.sort((a, b) => b.fecha.localeCompare(a.fecha));
}
