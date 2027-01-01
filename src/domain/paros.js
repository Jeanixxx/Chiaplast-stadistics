/**
 * El paro: un solo registro por paro, y las cuentas que salen de él. Puro: recibe la base y no usa la pantalla (tests/etapa5-unit.mjs).
 *
 * El registro es la fila de «events». La orden de trabajo y el renglón del historial del mismo paro llevan su clave (orden.paro,
 * renglón[6] = 'paro:<clave>') y se enseñan con los datos del paro. Lo guardado por la 1.5.0 o anterior no trae clave: se
 * reconoce al leer por fecha, máquina y texto iguales, sin escribir nada. Una orden con horas y sin paro cuenta como paro.
 */
import { iso, parseLocalDate } from './dates.js';
import { numero } from './saneo.js';
import { idFijo } from './uuid.js';
import { conMarcas, horaDe, idDe, sinMarcas } from '../data/registros.js';

const DIA = 1440;
export const normal = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase().replace(/\s+/g, ' ');
const fechaDe = f => iso(parseLocalDate(f));
const sumarDias = (fecha, n) => { const d = parseLocalDate(fecha); d.setDate(d.getDate() + n); return iso(d); };

// ---------- Cómo se cuenta: lo que la planta todavía no confirma ----------

/** db.cuenta = { horas: { Cam: 16 }, descanso: { Cam: '0' }, apagon: 'si' | 'no', mismoDia: 'dos' | 'una' }. descanso: día de la semana de '0' (domingo) a '6', o 'no' si trabaja los 7. Lo que falta se supone y se dice. */
export const HORAS_SUPUESTAS = 24;
export function leerCuenta(db) {
  const c = db?.cuenta || {}, horas = {}, descanso = {};
  Object.entries(c.horas || {}).forEach(([area, h]) => { const n = numero(h); if (n > 0 && n <= 24) horas[area] = n; });
  Object.entries(c.descanso || {}).forEach(([area, d]) => { if (/^([0-6]|no)$/.test(String(d))) descanso[area] = String(d); });
  return { horas, descanso, apagonEsFalla: c.apagon === 'si', mismoDia: c.mismoDia === 'una' ? 'una' : 'dos', confirmado: { apagon: ['si', 'no'].includes(c.apagon), mismoDia: ['una', 'dos'].includes(c.mismoDia) } };
}
export const horasDeArea = (cuenta, area) => cuenta.horas[area] || HORAS_SUPUESTAS;
/** dia: AAAA-MM-DD. Sin contestar se cuentan los 7 días. */
export const descansaEse = (cuenta, area, dia) => /^[0-6]$/.test(cuenta.descanso[area] || '') && parseLocalDate(dia).getDay() === Number(cuenta.descanso[area]);
/** Cuántos días trabaja el área entre dos fechas, las dos incluidas. */
export function diasDeTrabajo(cuenta, area, desde, hasta) {
  const dias = diasEntre(desde, hasta), d = cuenta.descanso[area] || '';
  if (!dias || !/^[0-6]$/.test(d)) return dias;
  const faltan = (Number(d) - parseLocalDate(desde).getDay() + 7) % 7; // del primer día al primer descanso
  return dias - (faltan < dias ? Math.floor((dias - 1 - faltan) / 7) + 1 : 0);
}

/** Qué es un paro según su tipo. 'otro' suma en las horas, pero no es falla ni preventivo. */
export function claseDe(tipo) {
  const t = normal(tipo);
  if (/PREVENT/.test(t)) return 'preventivo';
  if (/APAGON|SIN LUZ|CORTE DE (LUZ|ENERGIA)/.test(t)) return 'apagon';
  return /CORRECTIV|\bFALL[AO]|E-?STOP|ALARMA|SENSOR|NEUMATIC|SOBRETEMP/.test(t) ? 'falla' : 'otro';
}
export const CLASES = { falla: 'Fallas', preventivo: 'Preventivo', apagon: 'Apagones', otro: 'Otros' };
export const esFalla = (clase, cuenta) => clase === 'falla' || (clase === 'apagon' && !!cuenta?.apagonEsFalla);

// ---------- Armar los paros ----------

const PARO = 'paro:';
/** Clave del paro: la que lleva escrita o, en lo de antes, el identificador de su fila. */
export const claveDe = evento => evento?.paro || idDe(evento);
const claveDeOrden = orden => 'orden:' + (idDe(orden) || orden.id);
export const paroDeRenglon = r => { const x = Array.isArray(r) && typeof r[6] === 'string' && r[6].startsWith(PARO) ? r[6].slice(PARO.length) : ''; return x; };
const llave = (fecha, maquina, texto) => fecha + '\n' + maquina + '\n' + normal(texto);

/**
 * { paros, renglones }. paros: uno por paro que cuenta: { clave, evento, ordenes, renglones, deOrden, clase, minutos, repetidos }.
 *  evento     la fila guardada; en una orden sin paro, uno armado con sus datos (deOrden: true).
 *  renglones  del historial que son de ese paro. repetidos: los que se juntaron con este; no cuentan y se pueden separar.
 * renglones (fuera): los del historial que no son de ningún paro.
 */
export function armarParos(db) {
  const lista = k => (Array.isArray(db?.[k]) ? db[k] : []).filter(f => f && typeof f === 'object');
  const paros = [], porClave = new Map(), porLlave = new Map();
  const poner = p => {
    paros.push(p);
    if (p.clave) porClave.set(p.clave, p);
    const k = llave(p.evento.date, p.evento.machine, p.evento.desc);
    if (porLlave.has(k)) porLlave.get(k).push(p); else porLlave.set(k, [p]);
  };
  const nuevo = (evento, clave, mas) => ({ clave, evento, ordenes: [], renglones: [], deOrden: false, clase: claseDe(evento.type), minutos: Math.max(0, numero(evento.minutes)), repetidos: [], ...mas });
  lista('events').forEach(e => poner(nuevo(e, claveDe(e))));

  const sueltas = [];
  lista('workOrders').forEach(o => {
    const libres = o.paro ? [] : (porLlave.get(llave(o.date, o.machine, o.fault)) || []).filter(x => !x.ordenes.length);
    const p = o.paro ? porClave.get(o.paro) : libres.find(x => Math.abs(x.minutos - numero(o.downtime) * 60) < 0.01) || libres[0];
    if (p) p.ordenes.push(o); else sueltas.push(o);
  });
  sueltas.forEach(o => {
    const min = Math.max(0, numero(o.downtime) * 60);
    if (!min) return;
    const clave = o.paro || claveDeOrden(o);
    poner(nuevo({ date: o.date, machine: o.machine, type: 'CORRECTIVO', severity: o.priority || 'Media', desc: o.fault || '', minutes: min, kgTarget: 0, kgActual: 0, ...(o.repetidoDe ? { repetidoDe: o.repetidoDe } : {}), ...(o.unico ? { unico: 1 } : {}) }, clave, { deOrden: true, ordenes: [o], minutos: min }));
  });
  // El paro sin minutos toma las horas de su orden.
  paros.forEach(p => { if (!p.minutos && p.ordenes.length) p.minutos = Math.max(0, ...p.ordenes.map(o => numero(o.downtime) * 60)); });

  const libres = [];
  lista('history').forEach(r => {
    const clave = paroDeRenglon(r), p = clave ? porClave.get(clave) : (porLlave.get(llave(r[0], r[2], r[3])) || []).find(x => !x.renglones.length || (x.ordenes.length && x.renglones.every(y => (y[1] === 'Correctivo') !== (r[1] === 'Correctivo')))); // el de la orden y el del evento, en cualquier orden
    if (p) p.renglones.push(r); else libres.push(r);
  });
  // «Cerrado» de una orden de antes: cerrar agregaba otro renglón, con la fecha del cierre.
  const cierres = new Map();
  paros.forEach(p => p.ordenes.filter(o => o.status === 'Cerrada').forEach(o => { const k = o.machine + '\n' + normal(o.fault) + '\n' + normal(o.technician); if (cierres.has(k)) cierres.get(k).push({ p, o }); else cierres.set(k, [{ p, o }]); }));
  const renglones = libres.filter(r => {
    if (r[1] !== 'Correctivo' || r[5] !== 'Cerrado' || paroDeRenglon(r)) return true;
    const grupo = cierres.get(r[2] + '\n' + normal(r[3]) + '\n' + normal(r[4])), i = grupo ? grupo.findIndex(x => fechaDe(x.o.date) <= fechaDe(r[0])) : -1;
    if (i < 0) return true;
    const [{ p }] = grupo.splice(i, 1);
    p.renglones.push(r);
    p.cerrado = fechaDe(r[0]);
    return false;
  });

  // La 1.5.0 corregía el texto solo en el Historial: el renglón que sobra es del paro al que le falta, si no hay otro con quien confundirlo.
  const faltos = new Map(), sobran = new Map(), sumar = (mapa, k, x) => { if (mapa.has(k)) mapa.get(k).push(x); else mapa.set(k, [x]); };
  paros.forEach(p => { if (!p.renglones.length) sumar(faltos, fechaDe(p.evento.date) + '\n' + p.evento.machine, p); });
  if (faltos.size) renglones.forEach(r => { const k = fechaDe(r[0]) + '\n' + r[2]; if (!paroDeRenglon(r) && faltos.has(k)) sumar(sobran, k, r); });
  sobran.forEach((suyos, k) => {
    const [p, otro] = faltos.get(k), r = suyos[0], clase = claseDe(r[1]);
    if (otro || suyos.length > 1 || (clase !== p.clase && r[1] !== 'Evento')) return;
    if (!textoParecido(r[3], p.evento.desc) && !(r[4] && normal(r[4]) === normal(tecnicoDe(p)))) return;
    p.renglones.push(r);
    renglones.splice(renglones.indexOf(r), 1);
  });

  // Los juntados como repetidos cuelgan del que queda. Si ese ya no está, vuelven a contar: no se pierden horas sin que nadie lo decida.
  const raiz = p => { const vistos = new Set([p.clave]); let x = p; while (x.evento.repetidoDe && porClave.has(x.evento.repetidoDe)) { x = porClave.get(x.evento.repetidoDe); if (vistos.has(x.clave)) return null; vistos.add(x.clave); } return x; };
  const enCiclo = new Set();
  paros.forEach(p => { if (p.evento.repetidoDe && !raiz(p)) enCiclo.add(p); });
  const quedan = paros.filter(p => {
    const r = enCiclo.has(p) ? p : raiz(p);
    if (r === p) return true;
    if (enCiclo.has(r)) return true;
    r.repetidos.push(p);
    return false;
  });
  return { paros: quedan, renglones };
}

// ---------- Un paro repartido entre sus días ----------

/** Minuto del día en que empezó, o null si no se sabe: «08:00», «3:15 p. m.», 0.3333 de Excel. */
export function inicioDe(texto) {
  const s = normal(texto).replace(/[\s.]/g, '');
  const m = s.match(/^(\d{1,2}):([0-5]\d)(?::[0-5]\d)?(AM|PM|H|HRS)?$/);
  if (m) {
    let h = Number(m[1]);
    if ((m[3] === 'AM' || m[3] === 'PM') && (h < 1 || h > 12)) return null;
    if (m[3] === 'PM' && h < 12) h += 12;
    if (m[3] === 'AM' && h === 12) h = 0;
    return h < 24 ? h * 60 + Number(m[2]) : null;
  }
  const f = String(texto ?? '').trim();
  return /^0?\.\d{2,}$/.test(f) ? Math.round(Number(f) * DIA) % DIA : null;
}

/** [{ dia, min }]: los minutos en cada día del calendario. Sin hora de inicio se cuenta desde el comienzo de su fecha, y nunca más de 24 h en un día. */
export function trozosDe(paro) {
  const inicio = inicioDe(paro.evento.start), fecha = fechaDe(paro.evento.date), desde = inicio === null ? 0 : inicio, out = [];
  let falta = paro.minutos, dia = 0, libre = DIA - desde;
  if (falta <= libre || falta > 3 * 366 * DIA) return [{ dia: fecha, min: falta }];
  while (falta > 0) {
    const min = Math.min(falta, libre);
    out.push({ dia: dia ? sumarDias(fecha, dia) : fecha, min });
    falta -= min; dia++; libre = DIA;
  }
  return out;
}

/** Cada paro con algo dentro de esas fechas (AAAA-MM-DD): { paro, min, trozos, empieza }. empieza: su primer día está dentro. */
export function enFechas(paros, desde, hasta) {
  const out = [];
  paros.forEach(paro => {
    const todos = (paro.trozos ||= trozosDe(paro)), trozos = todos.filter(t => t.dia >= desde && t.dia <= hasta);
    if (trozos.length) out.push({ paro, trozos, min: trozos.reduce((a, t) => a + t.min, 0), empieza: trozos[0] === todos[0] });
  });
  return out;
}

// ---------- Las fórmulas ----------

/** Días promedio entre una falla y la siguiente. null con menos de 2. mismoDia 'una': varias fallas de un día son una sola. */
export function intervaloMedio(fechas, mismoDia = 'dos') {
  const dias = (mismoDia === 'una' ? [...new Set(fechas.map(fechaDe))] : fechas.map(fechaDe)).sort();
  if (dias.length < 2) return null;
  const total = Math.round((parseLocalDate(dias[dias.length - 1]) - parseLocalDate(dias[0])) / 86400000);
  return { dias: total / (dias.length - 1), suma: total, tramos: dias.length - 1, n: dias.length, primera: dias[0], ultima: dias[dias.length - 1] };
}

const contarFallas = (fallas, cuenta) => (cuenta.mismoDia === 'una' ? new Set(fallas.map(p => p.evento.machine + '\n' + fechaDe(p.evento.date))).size : fallas.length);
const diasEntre = (desde, hasta) => (hasta < desde ? 0 : Math.round((parseLocalDate(hasta) - parseLocalDate(desde)) / 86400000) + 1);

/**
 * Los números de unas máquinas en unas fechas. Única fuente de paro total, MTTR, MTBF y disponibilidad.
 * maquinas: [{ id, area, soloSuma, fuera }]; soloSuma: sus horas entran al total, pero no se sabe qué máquina es (ni MTBF ni disponibilidad).
 * fuera: no cuenta en el número de máquinas; suma horas y tiene MTBF, pero no entra en la disponibilidad. hoy: el periodo en curso se cuenta hasta hoy.
 * hayRegistros: alguna máquina de la planta tiene paros en esas fechas. Sin ninguno no se sabe si no pararon o no se capturó: no hay disponibilidad.
 */
export function indicadores({ paros, maquinas, desde, hasta, hoy, cuenta, hayRegistros = true }) {
  const suyas = new Map(maquinas.map(m => [m.id, m])), dentro = enFechas(paros.filter(p => suyas.has(p.evento.machine)), desde, hasta);
  const clases = Object.fromEntries(Object.keys(CLASES).map(c => [c, { n: 0, min: 0 }]));
  const fallas = [], vienen = [], porMaquina = new Map(), porDia = new Map(), limite = hoy && hoy < hasta ? hoy : hasta;
  let total = 0, minDeFalla = 0;
  dentro.forEach(({ paro, min, trozos, empieza }) => {
    total += min;
    clases[paro.clase].n++; clases[paro.clase].min += min;
    const m = paro.evento.machine, { soloSuma } = suyas.get(m);
    if (esFalla(paro.clase, cuenta)) { minDeFalla += min; (empieza ? fallas : vienen).push(paro); if (empieza && !soloSuma) porMaquina.set(m, [...(porMaquina.get(m) || []), paro.evento.date]); }
    if (!soloSuma) trozos.forEach(t => { const k = m + '\n' + t.dia; porDia.set(k, (porDia.get(k) || 0) + t.min); });
  });

  // Cuántas fallas: dos del mismo día en la misma máquina son dos o una, según lo que se defina.
  const cuantas = contarFallas(fallas, cuenta);
  const conDuracion = fallas.filter(p => p.minutos > 0), minFallas = conDuracion.reduce((a, p) => a + p.minutos, 0);
  const nReparaciones = contarFallas(conDuracion, cuenta);
  let suma = 0, tramos = 0;
  porMaquina.forEach(f => { const i = intervaloMedio(f, cuenta.mismoDia); if (i) { suma += i.suma; tramos += i.tramos; } });

  // Disponibilidad: cada máquina-día no puede perder más horas de las que trabaja su área, y en su día de descanso no pierde ninguna.
  const dias = diasEntre(desde, limite);
  let programadas = 0, perdidas = 0, sobrante = 0, enDescanso = 0;
  const encimados = []; // más de 24 h de paro en un día de una máquina
  maquinas.forEach(m => { if (!m.soloSuma && !m.fuera) programadas += diasDeTrabajo(cuenta, m.area, desde, limite) * horasDeArea(cuenta, m.area) * 60; });
  porDia.forEach((min, k) => {
    const [maquina, dia] = k.split('\n'), m = suyas.get(maquina), tope = horasDeArea(cuenta, m.area) * 60;
    if (min > DIA + 1e-6) encimados.push({ maquina, dia, min });
    if (m.fuera || dia > limite) return;
    if (descansaEse(cuenta, m.area, dia)) { enDescanso += min; return; }
    perdidas += Math.min(min, tope); sobrante += Math.max(0, min - tope);
  });
  return {
    paros: dentro.length, total, clases, dentro,
    fallas: cuantas, vienen: contarFallas(vienen, cuenta), minDeFalla, sinDuracion: fallas.length - conDuracion.length,
    mttr: nReparaciones ? minFallas / 60 / nReparaciones : null, minFallas, nReparaciones,
    mtbf: suma ? suma / tramos : null, sumaDias: suma, tramos,
    sinRegistros: !hayRegistros, encimados,
    disponibilidad: hayRegistros && programadas > 0 ? Math.max(0, 100 * (programadas - perdidas) / programadas) : null,
    programadas: programadas / 60, perdidas: perdidas / 60, sobrante: sobrante / 60, enDescanso: enDescanso / 60, descansan: dias > 0 && !programadas && maquinas.some(m => !m.soloSuma && !m.fuera), dias, hasta: limite, enCurso: limite < hasta,
  };
}

// ---------- Repetidos ----------

const palabras = s => new Set(normal(s).split(/[^A-Z0-9Ñ]+/).filter(p => p.length > 2));
/** Textos que pueden ser el mismo paro: uno contiene al otro o comparten más de la mitad de las palabras. */
function textoParecido(a, b) {
  const x = palabras(a), y = palabras(b);
  if (!x.size || !y.size) return normal(a) === normal(b);
  const comunes = [...x].filter(p => y.has(p)).length;
  return comunes / Math.min(x.size, y.size) > 0.5;
}
/** 'igual' (no hay forma de distinguirlos), 'parecido' (hay que preguntar) o ''. a y b: { date, machine, start, minutes, desc }. */
export function compararParos(a, b) {
  if (fechaDe(a.date) !== fechaDe(b.date) || a.machine !== b.machine) return '';
  const ia = inicioDe(a.start), ib = inicioDe(b.start), mismosMin = Math.abs(numero(a.minutes) - numero(b.minutes)) < 0.01, mismoTexto = normal(a.desc) === normal(b.desc);
  if (ia !== null && ib !== null) return ia !== ib ? '' : mismosMin && mismoTexto ? 'igual' : mismosMin || textoParecido(a.desc, b.desc) ? 'parecido' : '';
  if (mismosMin && mismoTexto) return 'igual';
  return mismosMin && numero(a.minutes) > 0 && textoParecido(a.desc, b.desc) ? 'parecido' : '';
}

const porDiaYMaquina = (lista, datos) => { const m = new Map(); lista.forEach(x => { const d = datos(x), k = fechaDe(d.date) + '\n' + d.machine; if (m.has(k)) m.get(k).push(x); else m.set(k, [x]); }); return m; };
const comoParo = p => ({ ...p.evento, minutes: p.minutos });
/** Un paro corregido se reconoce también como se capturó primero: si no, volver a pegar su reporte lo agregaría otra vez. */
const comoSePego = p => [{ p, como: comoParo(p) }, ...(p.evento.capturado ? [{ p, como: { date: p.evento.date, machine: p.evento.machine, start: '', minutes: 0, desc: '', ...p.evento.capturado } }] : [])];

/**
 * Compara lo pegado con lo que ya está. filas: [{ date, machine, start, minutes, desc }]. Devuelve por fila { estado, con }:
 *  'nuevo'; 'ya', está igual (con: el paro); 'parecido', puede ser el mismo (con: el paro); 'doble', igual a otra fila de lo pegado (con: su lugar).
 * Cada paro guardado responde por una sola fila: si el reporte trae dos iguales y hay uno, la segunda no se da por vista.
 */
export function compararPegado(filas, paros) {
  const grupos = porDiaYMaquina(paros.flatMap(p => [p, ...p.repetidos]).flatMap(comoSePego), x => x.como), usados = new Set(), out = filas.map(() => null);
  const claves = filas.map(f => fechaDe(f.date) + '\n' + f.machine), vistas = new Map(); // vistas: las filas anteriores de esa fecha y máquina
  const buscar = (i, como) => (grupos.get(claves[i]) || []).find(x => !usados.has(x.p) && compararParos(filas[i], x.como) === como)?.p;
  filas.forEach((_, i) => { const p = buscar(i, 'igual'); if (p) { usados.add(p); out[i] = { estado: 'ya', con: p }; } });
  filas.forEach((f, i) => {
    const previas = vistas.get(claves[i]) || [];
    vistas.set(claves[i], [...previas, i]);
    if (out[i]) return;
    const p = buscar(i, 'parecido');
    if (p) { usados.add(p); out[i] = { estado: 'parecido', con: p }; return; }
    const j = previas.find(k => compararParos(f, filas[k]) === 'igual');
    out[i] = j === undefined ? { estado: 'nuevo', con: null } : { estado: 'doble', con: j };
  });
  return out;
}

/** Paros ya guardados que pueden ser el mismo: [{ tipo: 'igual' | 'parecido', paros }]. Los que alguien ya dijo que son distintos no salen. */
export function posiblesRepetidos(paros) {
  const out = [];
  porDiaYMaquina(paros, p => p.evento).forEach(grupo => {
    const libres = grupo.slice();
    while (libres.length > 1) {
      const a = libres.shift(), suyos = [a], como = [];
      for (let i = 0; i < libres.length;) { const c = compararParos(comoParo(a), comoParo(libres[i])); if (c && !(a.evento.unico && libres[i].evento.unico)) { como.push(c); suyos.push(libres.splice(i, 1)[0]); } else i++; }
      if (como.length) out.push({ tipo: como.every(c => c === 'igual') ? 'igual' : 'parecido', paros: suyos });
    }
  });
  return out;
}

// ---------- Cambiar un paro: siempre en todos sus lugares a la vez ----------

const reemplazar = (filas, fila, otra) => { const i = filas.indexOf(fila); if (i >= 0) filas[i] = otra; };
const conClave = (r, clave) => { const limpio = sinMarcas(r).slice(0, 6); while (limpio.length < 6) limpio.push(''); return conMarcas([...limpio, PARO + clave], idDe(r), horaDe(r)); };

/** Agrega un paro con su renglón del historial y, si se pide, su orden. datos: los campos del evento. Devuelve la clave. */
export function agregarParo(db, { clave, datos, renglon, orden }) {
  db.events.unshift({ ...datos, paro: clave });
  if (renglon) db.history.unshift([...renglon.slice(0, 6), PARO + clave]);
  if (orden) db.workOrders.unshift({ ...orden, paro: clave });
  return clave;
}

/** Deja escritas las ligas del paro y, si era de una orden que solo tenía horas, su registro. El identificador sale de la orden: dos equipos hacen el mismo. */
export function fijar(db, paro) {
  if (paro.deOrden) {
    const evento = { ...paro.evento, paro: paro.clave, _supabaseId: idFijo('paro', paro.clave) };
    db.events.unshift(evento);
    paro.evento = evento; paro.deOrden = false;
  }
  if (!paro.evento.paro) paro.evento.paro = paro.clave;
  paro.ordenes.forEach(o => { o.paro = paro.clave; });
  paro.renglones = paro.renglones.map(r => { if (paroDeRenglon(r) === paro.clave) return r; const otra = conClave(r, paro.clave); reemplazar(db.history, r, otra); return otra; });
  return paro;
}

/** Quién lo atendió, venga de donde venga. */
export const tecnicoDe = p => p.evento.tecnico || p.ordenes.find(o => o.technician)?.technician || p.renglones.find(r => r[4])?.[4] || '';

const DE_LA_CAPTURA = ['date', 'machine', 'type', 'severity', 'minutes', 'start', 'end', 'desc', 'tecnico', 'minutosOrden'];
/** Corrige un paro. cambios: campos del evento, y tecnico. Lo que se capturó primero queda en evento.capturado. */
export function corregirParo(db, paro, cambios, cuando) {
  const deOrden = Math.max(0, ...paro.ordenes.map(o => numero(o.downtime) * 60)), antes = { ...paro.evento, minutes: paro.minutos, tecnico: tecnicoDe(paro), ...(deOrden && Math.abs(deOrden - paro.minutos) > 0.01 ? { minutosOrden: deOrden } : {}) }, { tecnico, ...campos } = cambios;
  fijar(db, paro);
  const e = paro.evento;
  if (!e.capturado) e.capturado = Object.fromEntries(DE_LA_CAPTURA.filter(k => antes[k] !== undefined && antes[k] !== '').map(k => [k, antes[k]]));
  // Sin minutos propios, los suyos son los de su orden: corregir otra cosa no los borra.
  Object.assign(e, { minutes: antes.minutes }, campos, tecnico ? { tecnico } : {}, { corregido: cuando });
  paro.ordenes.forEach(o => { o.corregido = cuando; o.date = e.date; o.machine = e.machine; o.fault = e.desc; o.downtime = numero(e.minutes) / 60; if (campos.severity) o.priority = campos.severity; if (tecnico) o.technician = tecnico; });
  paro.renglones = paro.renglones.map(r => {
    const otra = r.slice();
    if (r[5] !== 'Cerrado' || fechaDe(r[0]) === fechaDe(antes.date)) otra[0] = e.date; // el «Cerrado» de antes lleva la fecha del cierre
    if (campos.type && campos.type !== antes.type) otra[1] = e.type;
    otra[2] = e.machine; otra[3] = e.desc;
    if (tecnico) otra[4] = tecnico;
    reemplazar(db.history, r, otra);
    return otra;
  });
  return paro;
}

/** Borra un paro de todos lados, con los que se habían juntado con él. Devuelve cuántas filas quitó. */
export function borrarParo(db, paro) {
  const fuera = new Set([paro, ...paro.repetidos].flatMap(p => [p.evento, ...p.ordenes, ...p.renglones]));
  let n = 0;
  ['events', 'workOrders', 'history'].forEach(k => { const antes = db[k].length; db[k] = db[k].filter(f => !fuera.has(f)); n += antes - db[k].length; });
  return n;
}

/** El que se queda al juntar: el que trae kg; si no, el que trae orden; si no, siempre el mismo en todos los equipos, aunque cada uno los junte por su lado. */
export const quedaDe = paros => paros.reduce((a, b) => { const v = p => (numero(p.evento.kgTarget) > 0 ? 2 : 0) + (p.ordenes.length && !p.deOrden ? 1 : 0); return v(b) !== v(a) ? (v(b) > v(a) ? b : a) : b.clave < a.clave ? b : a; });

/** Junta paros que son el mismo: los demás quedan guardados, sin contar, colgados del que queda. */
export function juntarParos(db, paros, queda = quedaDe(paros)) {
  fijar(db, queda);
  delete queda.evento.repetidoDe; // dos equipos pudieron juntarlos al revés
  paros.filter(p => p !== queda).forEach(p => { fijar(db, p); p.evento.repetidoDe = queda.clave; delete p.evento.unico; });
  return queda;
}
/** Regresa uno juntado: vuelve a contar y no se vuelve a proponer. */
export function separarParo(db, repetido, queda) { delete repetido.evento.repetidoDe; repetido.evento.unico = 1; if (queda) queda.evento.unico = 1; }
/** «Son distintos»: no se vuelven a proponer. */
export function sonDistintos(db, paros) { paros.forEach(p => { fijar(db, p); p.evento.unico = 1; }); }
