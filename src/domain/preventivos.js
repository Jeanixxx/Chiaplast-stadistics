/**
 * Registro único de preventivos. Puro: recibe db.pmChecks (tests/etapa4-unit.mjs).
 *
 * Un preventivo se escribe una vez. El tablero del mes, el plano, el Dashboard, el CSV y los informes preguntan aquí qué hay hecho;
 * nadie guarda «hecho» aparte. En db.pmChecks viven tres cosas:
 *  - registros (v:1): capturados aquí, traídos de Informes o anotados a mano. Se guardan compactos (compactar) con los campos de la
 *    1.4.0 a la vista, para que esa versión los abra;
 *  - chequeos de antes (sin v): cuentan como preventivo liberado, sin tiempo;
 *  - tableros del mes de antes (pmBoard): ya nadie los escribe. Sus marcas se leen al vuelo como registros de origen «tablero».
 *
 * Hecho en el mes = al menos un registro liberado, sin quitar, con fecha en el mes. No liberada no cuenta: sigue pendiente.
 * Un correctivo (tipo) y una actividad suelta del plan (alcance) se guardan y se ven, pero no cuentan como preventivo.
 */
import { MACHINE_DB, PM_ITEMS, casillaDe, esTablero, idPropia, marcasDelMes, nombreArea, tablerosDe } from './catalogo.js';
import { canon } from './canon.js';
import { LISTAS, SOPL, ZONAS } from './listas-preventivo.js';
import { soloNumero } from './saneo.js';

export const FORMATO_PREVENTIVOS = 'chiaplast-preventivos';

export const esRegistro = r => r?.v === 1 && typeof r.id === 'string';
/** Marca sin formato: solo dice máquina y fecha. */
export const esMarca = r => r.origen === 'mano' || r.origen === 'tablero';
/** Lo que se puede quitar en esta app: una marca, o lo que se capturó aquí. Un folio se corrige en Informes. */
export const sePuedeQuitar = r => !!r.id && !r.folio && (esMarca(r) || r.origen === 'statistics');
/** ¿Es el preventivo de una máquina? */
const cuenta = r => !r.alcance && r.tipo !== 'correctivo';

const idMano = (fecha, maquinaId) => 'mano:' + fecha + ':' + maquinaId;
const idTablero = (mes, maquinaId) => 'tablero:' + mes + ':' + maquinaId;
const ms = t => Date.parse(t || '') || 0;
/** Hora en milisegundos; una que no es posible vale 0. */
const horaPosible = t => { const n = Number(t); return n > 0 && n <= 8.64e15 ? n : 0; };
const esFecha = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T12:00')) && new Date(s + 'T12:00Z').toISOString().slice(0, 10) === s;
/** Nunca antes que lo que corrige, aunque el reloj del equipo esté atrasado. */
const despuesDe = (ahora, otra) => new Date(Math.max(ms(ahora), ms(otra) + 1)).toISOString();

/** Identificador de una máquina por su nombre de hoy. */
export const idDeMaquina = (code, lista = MACHINE_DB) => (lista.find(m => m.code === code) || MACHINE_DB.find(m => m.code === code))?.id || idPropia(code);
/** Máquina de un identificador, de hoy o anterior; undefined si no está en la lista. */
export function maquinaDe(maquinaId, lista = MACHINE_DB) {
  const id = casillaDe(maquinaId);
  return lista.find(m => m.id === id) || MACHINE_DB.find(m => m.id === id);
}

// ---------- Forma compacta ----------

const LETRA = { OK: 'O', Falla: 'F', 'N/A': 'N', '': '_' }, LETRA_PRUEBA = { OK: 'O', NO: 'X', '': '_' };
const alReves = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [v, k]));
const PALABRA = alReves(LETRA), PALABRA_PRUEBA = alReves(LETRA_PRUEBA);
const sinNumero = s => String(s ?? '').replace(/^\d+\.\s*/, '').trim().toUpperCase(); // en BSL, Informes numera las zonas

/** Una marca por cada lugar de la lista («.» = no venía), o null si los puntos no van en ese orden. */
function empacar(filas, lista, igual, marca) {
  const out = Array(lista.length).fill('.');
  let i = 0;
  for (const f of filas) {
    while (i < lista.length && !igual(f, lista[i])) i++;
    const m = marca(f);
    if (i === lista.length || m === undefined) return null;
    out[i++] = m;
  }
  while (out[out.length - 1] === '.') out.pop();
  return out;
}

/** «ext:OOF_» o, si la lista no se reconoce, los puntos completos. */
function empacarPuntos(puntos) {
  if (!puntos.length) return undefined;
  const igual = (p, [zona, punto]) => sinNumero(p.zona) === sinNumero(zona) && (sinNumero(p.punto) === sinNumero(punto) || (!p.punto && zona === punto));
  for (const [nombre, lista] of Object.entries(LISTAS)) {
    const marcas = empacar(puntos, lista, igual, p => LETRA[p.resultado]);
    if (marcas) return nombre + ':' + marcas.join('');
  }
  return puntos;
}
function leerPuntos(guardado) {
  if (typeof guardado !== 'string') return Array.isArray(guardado) ? guardado : [];
  const [nombre, letras] = guardado.split(':'), lista = LISTAS[nombre] || [];
  return [...letras].flatMap((l, i) => (l === '.' || !lista[i] ? [] : [{ zona: lista[i][0], punto: lista[i][1], resultado: PALABRA[l] ?? '' }]));
}

const esMedida = v => v === null || typeof v === 'number';
function empacarMediciones(filas) {
  if (!filas.length) return undefined;
  const marcas = empacar(filas, ZONAS, (f, zona) => f.punto === zona, f => (esMedida(f.temp) && esMedida(f.amp) ? (f.temp ?? '') + '/' + (f.amp ?? '') : undefined));
  return marcas ? marcas.join('|') : filas;
}
function leerMediciones(guardado) {
  if (typeof guardado !== 'string') return Array.isArray(guardado) ? guardado : [];
  return guardado.split('|').flatMap((m, i) => { const [temp, amp] = m.split('/').map(x => (x === '' ? null : Number(x))); return m === '.' ? [] : [{ punto: ZONAS[i], temp, amp }]; });
}

function empacarPruebas(filas) {
  if (!filas.length) return undefined;
  return empacar(filas, SOPL, (f, punto) => f.punto === punto, f => LETRA_PRUEBA[f.resultado])?.join('') || filas;
}
const leerPruebas = guardado => (typeof guardado === 'string' ? [...guardado].flatMap((l, i) => (l === '.' ? [] : [{ punto: SOPL[i], resultado: PALABRA_PRUEBA[l] ?? '' }])) : Array.isArray(guardado) ? guardado : []);

/** [1,2,3,8] -> «1-3,8»; «» = lleva grasera y no se marcó ninguno. */
function empacarGrasera(puntos) {
  const tramos = [];
  puntos.forEach(n => { const t = tramos[tramos.length - 1]; if (t && t[1] === n - 1) t[1] = n; else tramos.push([n, n]); });
  return tramos.map(([a, b]) => (a === b ? String(a) : a + '-' + b)).join(',');
}
const leerGrasera = texto => (texto ? texto.split(',').flatMap(t => { const [a, b = a] = t.split('-').map(Number); return Array.from({ length: b - a + 1 }, (_, i) => a + i); }) : []);

// Inicio y fin del mismo día del preventivo: solo la hora.
const soloHora = (t, fecha) => (/^.{10}T\d\d:\d\d$/.test(t || '') && t.startsWith(fecha + 'T') ? t.slice(11) : t);
const conDia = (t, fecha) => (/^\d\d:\d\d$/.test(t || '') ? fecha + 'T' + t : t || null);

const FIRMAS = { c: 'ccm', r: 'responsable', p: 'produccion' };
const SIEMPRE = new Set(['technician', 'checks', 'completed', 'fails', 'total', 'notes']); // la 1.4.0 los lee de todos
const ligero = o => Object.fromEntries(Object.entries(o).filter(([k, v]) => SIEMPRE.has(k) || !(v === undefined || v === null || v === false || (v === '' && k !== 'grasera') || (Array.isArray(v) && !v.length))));

/** Lo que sale de los puntos. */
const avance = puntos => ({ checks: puntos.filter(p => p.resultado === 'Falla').map(p => ({ zone: p.zona, item: p.punto, v: 'Falla' })), completed: puntos.filter(p => p.resultado === 'OK').length, total: puntos.length });

/** Registro del contrato con Informes -> como se guarda. Lo que no tiene dato no se escribe. */
export function compactar(r, lista) {
  // Sin identificador: una máquina que Informes no reconoció; queda el nombre que se escribió, si lo hay.
  const m = maquinaDe(r.maquinaId, lista), code = m?.code || (r.maquinaId ? r.maquinaId.slice(r.maquinaId.indexOf(':') + 1) : r.maquina || ''), area = m?.area || '', puntos = r.puntos || [];
  return ligero({
    id: r.id, v: 1, _syncKind: r.baja ? 'pmBaja' : undefined, // con esto la 1.4.0 no enseña lo quitado en «Últimas ejecuciones»
    date: r.fecha, machine: code, area, machineLabel: area ? nombreArea(area) + ' · ' + code : code || 'Máquina sin identificar', technician: r.hizo || '',
    ...avance(puntos), fails: r.fallas || 0, notes: r.observaciones || '', createdAt: r.creado,
    maquinaId: casillaDe(r.maquinaId), folio: r.folio, revision: r.revision > 1 ? r.revision : undefined, hora: r.hora, inicio: soloHora(r.inicio, r.fecha), fin: soloHora(r.fin, r.fecha), minutos: r.minutos,
    noLiberada: r.estado === 'no_liberada', resultado: r.resultado, ccm: r.ccm, libero: r.libero,
    puntos: empacarPuntos(puntos), mediciones: empacarMediciones(r.mediciones || []), pruebas: empacarPruebas(r.pruebas || []), grasera: r.grasera ? empacarGrasera(r.grasera) : undefined, hz: r.hz,
    piezas: r.piezas, comentarios: r.comentarios, firmas: Object.keys(FIRMAS).filter(k => r.firmas?.[FIRMAS[k]]).join(''), fotos: r.fotos || undefined,
    origen: r.origen, modificado: r.modificado === r.creado ? undefined : r.modificado, baja: !!r.baja, tipo: r.tipo === 'correctivo' ? r.tipo : undefined, alcance: r.alcance, actividad: r.actividad, anteriores: r.anteriores,
  });
}

const revisionDe = r => r.revision || 1;
const modificadoDe = r => r.modificado || r.createdAt || '';

/** Lo guardado, como registro del contrato. Un chequeo de antes también. */
export function completo(f) {
  const deAntes = !esRegistro(f);
  return {
    v: 1, id: String(f.id ?? ''), folio: f.folio || '', revision: revisionDe(f), maquinaId: deAntes ? idDeMaquina(f.machine) : f.maquinaId || '', maquina: f.machine || '', area: f.area || '', fecha: f.date, hora: f.hora || '',
    inicio: conDia(f.inicio, f.date), fin: conDia(f.fin, f.date), minutos: f.minutos ?? null, estado: f.noLiberada ? 'no_liberada' : 'liberada', resultado: f.resultado || '', ccm: f.ccm || '', hizo: f.technician || '', libero: f.libero || '',
    puntos: deAntes ? (f.checks || []).map(c => ({ zona: c.zone, punto: c.item, resultado: c.v || '' })) : leerPuntos(f.puntos),
    mediciones: deAntes ? (f.measures || []).map(x => ({ punto: x.point, temp: x.temp === '' ? null : soloNumero(x.temp) ?? null, amp: x.amp === '' ? null : soloNumero(x.amp) ?? null })) : leerMediciones(f.mediciones),
    pruebas: deAntes ? (f.tests || []).map(x => ({ punto: x.item, resultado: x.v || '' })) : leerPruebas(f.pruebas),
    grasera: deAntes ? (f.grease?.length ? f.grease : null) : typeof f.grasera === 'string' ? leerGrasera(f.grasera) : null,
    hz: f.hz ?? null, fallas: Number(f.fails) || 0, piezas: f.piezas || [], observaciones: f.notes || '', comentarios: f.comentarios || '',
    firmas: Object.fromEntries(Object.entries(FIRMAS).map(([k, nombre]) => [nombre, String(f.firmas || '').includes(k)])), fotos: f.fotos || 0,
    origen: f.origen || 'statistics', creado: f.createdAt || '', modificado: modificadoDe(f), baja: !!f.baja,
    ...(f.tipo === 'correctivo' ? { tipo: f.tipo } : {}), ...(f.alcance ? { alcance: f.alcance, actividad: f.actividad || '' } : {}),
  };
}

// ---------- Cuál de dos versiones del mismo registro queda ----------
// Un registro guarda todas las revisiones que se conocen: la que vale arriba y las demás en «anteriores». Juntar dos versiones es
// juntar sus revisiones, así que el orden en que se encuentran los equipos no cambia el resultado y ninguna revisión se pierde.

const MAQUINA = ['machine', 'area', 'machineLabel', 'maquinaId'];
const DE_LOS_PUNTOS = ['checks', 'completed', 'total', '_syncKind']; // de la que vale; en las demás sale de sus puntos
const DEL_CONJUNTO = ['anteriores', 'regresos', '_supabaseId', '_cloudId', '_cloudUpdatedAt', '_propio'];
const sin = (o, ...campos) => Object.fromEntries(Object.entries(o).filter(([k]) => !campos.includes(k)));
const maquinaDeFila = r => Object.fromEntries(MAQUINA.map(k => [k, r[k] || '']));
const nueva = (...horas) => horas.reduce((a, b) => (a > b ? a : b), '');

/** Revisiones de un registro guardado, cada una completa: Map de número a revisión. */
function revisiones(r) {
  const comun = { id: r.id, v: 1, ...maquinaDeFila(r) };
  return [sin(r, ...DEL_CONJUNTO), ...(r.anteriores || []).map(x => ({ ...comun, ...x }))].reduce(sumarRevision, new Map());
}
function sumarRevision(por, x) {
  const n = revisionDe(x), ya = por.get(n);
  if (!ya) return por.set(n, x);
  const queda = gana(ya, x) ? ya : x, recibido = nueva(ya.recibido || '', x.recibido || '');
  return por.set(n, recibido && recibido !== queda.recibido ? { ...queda, recibido } : queda);
}
/** La misma revisión con dos contenidos: la modificada más tarde. En un empate todos los equipos eligen igual. */
function gana(a, b) {
  if (ms(modificadoDe(a)) !== ms(modificadoDe(b))) return ms(modificadoDe(a)) > ms(modificadoDe(b));
  const texto = x => canon({ ...sin(x, 'id', 'v', 'recibido', ...DE_LOS_PUNTOS), ...maquinaDeFila(x) });
  return texto(a) >= texto(b);
}

/**
 * Deshacer deja en «regresos» { regresoDe: n, a: m, hora }: se deshizo hasta la revisión n y se regresó a la m. Las que están entre
 * las dos no valen, salvo que se hayan vuelto a traer después (recibido). Una revisión mayor que n entra normal.
 */
const deshecha = (x, regresos) => regresos.some(g => revisionDe(x) > g.a && revisionDe(x) <= g.regresoDe && g.hora > (x.recibido || ''));
const regresosDe = (...rs) => {
  const todos = [...new Map(rs.flatMap(r => r.regresos || []).map(g => [canon(g), g])).entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, g]) => g);
  return todos.filter(g => !todos.some(h => h !== g && h.a <= g.a && h.regresoDe >= g.regresoDe && h.hora >= g.hora && (h.a !== g.a || h.regresoDe !== g.regresoDe || h.hora !== g.hora)));
};

/** Registro como se guarda: la revisión más alta que vale y las demás sin repetir lo que ya dice esa. */
function armar(por, regresos) {
  const todas = [...por.values()].sort((a, b) => revisionDe(a) - revisionDe(b)), vale = todas.filter(x => !deshecha(x, regresos)).pop() || todas[0], suya = canon(maquinaDeFila(vale));
  const otras = todas.filter(x => x !== vale).map(x => sin(x, 'id', 'v', ...DE_LOS_PUNTOS, ...(canon(maquinaDeFila(x)) === suya ? MAQUINA : [])));
  const arriba = vale.checks ? vale : ligero({ ...vale, ...avance(leerPuntos(vale.puntos)), _syncKind: vale.baja ? 'pmBaja' : undefined });
  return { ...arriba, ...(otras.length ? { anteriores: otras } : {}), ...(regresos.length ? { regresos } : {}) };
}

/** Junta dos versiones guardadas del mismo registro, sin marcas de sincronización. */
export const juntarRegistros = (a, b) => armar([...revisiones(b).values()].reduce(sumarRevision, revisiones(a)), regresosDe(a, b));

/** Deshacer: lo que se guarda para que, al sincronizar, no regrese lo que se acaba de deshacer. */
export function alDeshacer(antes, despues, ahora = new Date().toISOString()) {
  if (!esRegistro(antes) || !esRegistro(despues)) return antes;
  const a = revisionDe(antes), n = revisionDe(despues);
  if (a >= n) return { ...antes, modificado: despuesDe(ahora, modificadoDe(despues)) };
  const por = revisiones(antes), deshechas = [...revisiones(despues).values()], otra = deshechas.find(x => revisionDe(x) === a), mia = por.get(a);
  if (otra && !gana(mia, otra)) por.set(a, { ...mia, modificado: despuesDe(ahora, modificadoDe(otra)) });
  deshechas.filter(x => revisionDe(x) > a).forEach(x => sumarRevision(por, x));
  const hora = despuesDe(ahora, nueva(...deshechas.map(x => x.recibido || '')));
  return armar(por, regresosDe(antes, despues, { regresos: [{ regresoDe: n, a, hora }] }));
}
/** Para saber si un registro dice lo mismo: no cuentan las horas ni lo que dejó Deshacer. */
export function sinHoras(f) {
  if (!esRegistro(f)) return f;
  const anteriores = (f.anteriores || []).filter(x => revisionDe(x) < revisionDe(f)).map(x => sin(x, 'recibido'));
  return { ...sin(f, 'anteriores', 'regresos', 'recibido'), modificado: '', ...(anteriores.length ? { anteriores } : {}) };
}
/** Revisiones anteriores a la que vale, de la más nueva a la primera. Una que se deshizo no se enseña. */
export const revisionesAnteriores = f => [...revisiones(f).values()].filter(x => revisionDe(x) < revisionDe(f)).map(completo).sort((a, b) => b.revision - a.revision);

// ---------- Qué preventivos hay ----------

/** Hasta qué hora se quitó cada marca en los tableros de un mes: { casilla: ms }. */
function quitadasDe(checks, mes) {
  const out = {};
  tablerosDe(checks, mes).forEach(t => Object.entries(t.board?.quitadas || {}).forEach(([k, h]) => { const id = casillaDe(k); out[id] = Math.max(out[id] || 0, horaPosible(h)); }));
  return out;
}

/** Marcas de los tableros de un mes, por máquina: { maquinaId: { d, t } }. Si dos casillas de antes son hoy la misma máquina, queda la fecha más nueva. */
function marcasDe(checks, mes) {
  const out = {};
  Object.entries(marcasDelMes(checks, mes)).filter(([k]) => k.includes(':')).forEach(([k, v]) => {
    const id = casillaDe(k), d = String(v?.d || ''), x = { d: esFecha(d) && d.startsWith(mes + '-') ? d : mes + '-01', t: horaPosible(v?.t) }, ya = out[id];
    if (!ya || x.d > ya.d || (x.d === ya.d && x.t > ya.t)) out[id] = x;
  });
  return out;
}

/** Hace algo con cada elemento. Uno dañado se salta: no deja a los demás sin verse. */
const conCada = (lista, hacer) => lista.forEach(x => { try { hacer(x); } catch (error) { console.warn('[Preventivos] Registro dañado:', error); } });

/** Todos los preventivos vigentes, con las marcas de antes al vuelo: [{...registro, fila}]. fila = lo guardado, o null si es una marca del tablero de antes. */
export function preventivos(checks) {
  const filas = (Array.isArray(checks) ? checks : []).filter(r => r && typeof r === 'object'), out = [], marcasGuardadas = new Map(), quitadas = new Map(), marcas = new Map();
  conCada(filas.filter(esRegistro), f => {
    if (f.origen === 'tablero') marcasGuardadas.set(f.id, f);
    if (!f.baja) out.push({ ...completo(f), fila: f });
  });
  conCada([...new Set(filas.filter(esTablero).map(t => String(t.month)))].filter(mes => /^\d{4}-\d{2}$/.test(mes)), mes => marcas.set(mes, marcasDe(filas, mes)));
  conCada(filas.filter(f => !esRegistro(f) && !f._syncKind), f => {
    const r = completo(f), mes = String(r.fecha).slice(0, 7);
    if (!quitadas.has(mes)) quitadas.set(mes, quitadasDe(filas, mes));
    const quitada = quitadas.get(mes)[r.maquinaId];
    if (quitada && quitada >= ms(r.creado) && !marcas.get(mes)?.[r.maquinaId]) return; // con la 1.4.0 quitaron su palomita: lo quitado sigue quitado
    out.push({ ...r, fila: f });
  });
  marcas.forEach((hechas, mes) => conCada(Object.entries(hechas), ([maquinaId, { d, t }]) => {
    const id = idTablero(mes, maquinaId), guardada = marcasGuardadas.get(id);
    if (guardada && (!guardada.baja || t <= ms(modificadoDe(guardada)))) return; // quitada aquí; una puesta después con la 1.4.0 sí se ve
    out.push({ ...completo({ id, v: 1, maquinaId, machine: maquinaDe(maquinaId)?.code, area: maquinaDe(maquinaId)?.area, date: d, origen: 'tablero', createdAt: new Date(t).toISOString() }), fila: null });
  }));
  return out;
}

const comparar = (x, y) => (x < y ? -1 : x > y ? 1 : 0);
/** Del más viejo al más nuevo: fecha y hora; en un empate, el modificado más tarde y luego el identificador. Igual que en Informes. */
export const porFecha = (a, b) => comparar(a.fecha + a.hora, b.fecha + b.hora) || comparar(ms(a.modificado), ms(b.modificado)) || comparar(a.id, b.id);

/**
 * Cómo va cada máquina en un mes: Map de maquinaId a { hecho, registro, todos }. lista: lo que devuelve preventivos().
 * registro = el que manda: liberado antes que no liberado, folio antes que marca, y el más reciente, igual que en Informes.
 */
export function estadoDelMes(lista, mes) {
  const por = new Map();
  lista.filter(r => String(r.fecha).startsWith(mes) && cuenta(r)).sort(porFecha).forEach(r => { if (por.has(r.maquinaId)) por.get(r.maquinaId).push(r); else por.set(r.maquinaId, [r]); });
  return new Map([...por].map(([id, todos]) => {
    const liberados = todos.filter(r => r.estado === 'liberada'), folio = liberados.filter(r => !esMarca(r)).pop();
    // Con folio liberado, la marca a mano o de antes de ese mismo mes ya no dice nada.
    return [id, { hecho: liberados.length > 0, registro: folio || liberados[liberados.length - 1] || todos[todos.length - 1], todos: folio ? todos.filter(r => !esMarca(r)) : todos }];
  }));
}

/** Meses con algún preventivo, del más nuevo al más viejo. */
export const mesesConPreventivo = lista => [...new Set(lista.filter(cuenta).map(r => String(r.fecha).slice(0, 7)))].filter(m => /^\d{4}-\d{2}$/.test(m)).sort().reverse();

/** Cuántas casillas del tablero van en un mes. area: solo las de esa área; code: solo esa máquina, por su nombre en la lista. */
export function cuantasDelMes(lista, mes, { area = '', code = '', maquinas } = {}) {
  const estado = estadoDelMes(lista, mes), id = code && idDeMaquina(code, maquinas), suyas = PM_ITEMS.filter(i => (code ? i.id === id : !area || maquinaDe(i.id, maquinas)?.area === area));
  const hechas = suyas.filter(i => estado.get(i.id)?.hecho).length;
  return { total: suyas.length, hechas, sinLiberar: suyas.filter(i => estado.has(i.id)).length - hechas };
}

/** Preventivos de un día: Map de maquinaId a [registros]. */
export function delDia(lista, fecha) {
  const por = new Map();
  lista.filter(r => r.fecha === fecha && cuenta(r)).forEach(r => por.set(r.maquinaId, [...(por.get(r.maquinaId) || []), r]));
  return por;
}

/** Fecha de la última vez que se hizo una actividad del plan maestro ([máquina, actividad, frecuencia, última, ...]). */
export function ultimaDelPlan(lista, plan) {
  const suyas = lista.filter(r => r.alcance === 'actividad' && r.maquina === plan[0] && r.actividad === plan[1]).map(r => r.fecha);
  return [String(plan[3] || ''), ...suyas].sort().pop();
}

const EJECUCIONES = 100;
/**
 * «Últimas ejecuciones», de la más reciente a la más vieja: los 100 folios y capturas más recientes y, contadas aparte, las
 * actividades del plan. Las marcas sin formato no salen: no dicen más que la fecha, y eso ya se ve en el tablero.
 */
export function ultimasEjecuciones(lista) {
  const todas = lista.filter(r => !esMarca(r)).sort(porFecha).reverse(), primeras = si => todas.filter(r => !!r.alcance === si).slice(0, EJECUCIONES), ver = new Set([...primeras(false), ...primeras(true)]);
  return { filas: todas.filter(r => ver.has(r)), total: todas.length };
}

// ---------- Anotar y quitar ----------

const VACIO = { v: 1, folio: '', revision: 1, hora: '', inicio: null, fin: null, minutos: null, estado: 'liberada', resultado: '', ccm: '', hizo: '', libero: '', puntos: [], mediciones: [], pruebas: [], grasera: null, hz: null, fallas: 0, piezas: [], observaciones: '', comentarios: '', firmas: {}, fotos: 0, baja: false };
export const nuevoRegistro = (datos, ahora = new Date().toISOString()) => ({ ...VACIO, origen: 'statistics', creado: ahora, modificado: ahora, ...datos });
/** «Ya se hizo, sin formato»: solo máquina y fecha. Con el mismo identificador en todos los equipos no se duplica. */
export const aMano = (maquinaId, fecha, ahora) => nuevoRegistro({ id: idMano(fecha, maquinaId), maquinaId, fecha, origen: 'mano' }, ahora);

const DE_LA_FILA = ['_supabaseId', '_cloudUpdatedAt', '_propio', 'anteriores', 'regresos', 'recibido'];
/** Lista nueva con ese registro puesto: arriba si no estaba, en su lugar si ya estaba (por ejemplo, quitado). */
export function poner(checks, registro, lista) {
  const i = checks.findIndex(f => f?.id === registro.id && (esRegistro(f) || !f._syncKind));
  if (i < 0) return [compactar(registro, lista), ...checks];
  const mia = checks[i], suyo = Object.fromEntries(DE_LA_FILA.filter(k => k in mia).map(k => [k, mia[k]]));
  return checks.map((f, j) => (j === i ? { ...compactar({ ...registro, modificado: despuesDe(registro.modificado, modificadoDe(mia)) }, lista), ...suyo } : f));
}

/** Quita una marca o una captura de aquí (un registro de preventivos()). No se borra: queda dicho que se quitó, para que no regrese de otro equipo. */
export const quitar = (checks, registro, lista, ahora = new Date().toISOString()) => poner(checks, { ...registro, baja: true, modificado: despuesDe(ahora, registro.modificado) }, lista);

// ---------- Archivo «Enviar archivo a Statistics» de Informes ----------

const esObjeto = v => !!v && typeof v === 'object' && !Array.isArray(v);
const texto = v => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
/** Número, o null: un dato que falta nunca se vuelve 0. */
const cifra = v => { const n = typeof v === 'string' ? soloNumero(v) : v; return typeof n === 'number' && Number.isFinite(n) ? n : null; };
const ORIGENES = new Set(['informes', 'historial', 'mano', 'tablero', 'statistics']);

/** Revisa un registro del archivo y lo deja con la forma del contrato; null si está dañado. */
function revisar(r) {
  if (!esObjeto(r) || r.v !== 1 || !texto(r.id) || !/^([^:]+:.+)?$/.test(texto(r.maquinaId)) || !esFecha(texto(r.fecha)) || !['liberada', 'no_liberada'].includes(r.estado)) return null;
  const revision = r.revision === undefined ? 1 : r.revision, listas = ['puntos', 'mediciones', 'pruebas', 'piezas'].map(k => r[k] ?? []);
  // Una revisión o una hora imposibles taparían para siempre a las buenas.
  if (/^[+-]/.test(texto(r.modificado)) || /^[+-]/.test(texto(r.creado)) || !Number.isInteger(revision) || revision < 1 || revision > 999 || !listas.every(l => Array.isArray(l) && l.every(esObjeto)) || !(r.grasera == null || (Array.isArray(r.grasera) && r.grasera.every(Number.isInteger)))) return null;
  const [puntos, mediciones, pruebas, piezas] = listas, minutos = cifra(r.minutos), de = (v, buenos) => (buenos.includes(v) ? v : '');
  const limpio = {
    v: 1, id: texto(r.id), folio: texto(r.folio), revision, maquinaId: casillaDe(texto(r.maquinaId)), ...(texto(r.maquinaId) ? {} : { maquina: texto(r.maquina).trim() }), fecha: r.fecha, hora: texto(r.hora), inicio: texto(r.inicio) || null, fin: texto(r.fin) || null,
    minutos: minutos !== null && minutos >= 0 ? minutos : null, estado: r.estado, resultado: texto(r.resultado), ccm: texto(r.ccm), hizo: texto(r.hizo), libero: texto(r.libero),
    puntos: puntos.map(p => ({ zona: texto(p.zona), punto: texto(p.punto), resultado: de(p.resultado, ['OK', 'Falla', 'N/A']) })),
    mediciones: mediciones.map(m => ({ punto: texto(m.punto), temp: cifra(m.temp), amp: cifra(m.amp) })), pruebas: pruebas.map(p => ({ punto: texto(p.punto), resultado: de(p.resultado, ['OK', 'NO']) })),
    grasera: r.grasera ? [...new Set(r.grasera)].filter(n => n > 0 && n < 1000).sort((a, b) => a - b) : null, hz: cifra(r.hz),
    piezas: piezas.map(p => ({ nombre: texto(p.nombre), cantidad: cifra(p.cantidad) })), observaciones: texto(r.observaciones), comentarios: texto(r.comentarios),
    firmas: Object.fromEntries(Object.values(FIRMAS).map(k => [k, r.firmas?.[k] === true])), fotos: cifra(r.fotos) || 0,
    origen: ORIGENES.has(r.origen) ? r.origen : 'informes', creado: texto(r.creado), modificado: texto(r.modificado) || texto(r.creado), baja: r.baja === true, ...(r.tipo === 'correctivo' ? { tipo: r.tipo } : {}),
  };
  return { ...limpio, fallas: cifra(r.fallas) ?? puntos.filter(p => p.resultado === 'Falla').length + pruebas.filter(p => p.resultado === 'NO').length };
}

/** Una revisión anterior: lo que no dice es lo mismo que en la última. */
const revisarAnterior = (x, ultima) => revisar(esObjeto(x) ? { ...x, id: ultima.id, ...(x.maquinaId || x.maquina ? {} : { maquinaId: ultima.maquinaId, maquina: ultima.maquina }) } : x);

/** Revisa un registro de Informes y lo suma, ya compacto, a los demás: Map de identificador a guardable. Devuelve su identificador, o '' si está dañado. */
export function compactarEnvio(por, r, lista) {
  const ultima = revisar(r);
  if (!ultima) return '';
  const anteriores = (Array.isArray(r.anteriores) ? r.anteriores : []).map(x => revisarAnterior(x, ultima)).filter(Boolean);
  const junta = anteriores.map(x => compactar(x, lista)).reduce((todo, x) => (revisionDe(x) < revisionDe(todo) ? juntarRegistros(todo, x) : todo), compactar(ultima, lista));
  por.set(ultima.id, por.has(ultima.id) ? juntarRegistros(por.get(ultima.id), junta) : junta);
  return ultima.id;
}

/** ¿Es el archivo de preventivos de Informes, aunque venga cortado? */
export const esArchivoPreventivos = t => String(t).slice(0, 400).includes('"' + FORMATO_PREVENTIVOS + '"');

const NADA = ' No se cambió nada.';
/** Lee el archivo sin tocar nada: { ok:false, error } o { ok:true, creado, equipo, registros: [guardables], danados }. */
export function leerArchivo(contenido, lista) {
  const t = String(contenido).replace(/^\uFEFF/, '');
  if (/"chiaplast-informes-respaldo"/.test(t.slice(0, 400))) return { ok: false, error: 'Este es el respaldo de Informes, no el archivo de preventivos. En Informes toca «Enviar archivo a Statistics».' + NADA };
  if (/"chiaplast-statistics-respaldo"/.test(t.slice(0, 400))) return { ok: false, error: 'Este es un respaldo de Statistics. Ábrelo con el botón ⇧ de la barra de arriba.' + NADA };
  let a;
  try { a = JSON.parse(t); } catch { return { ok: false, error: (esArchivoPreventivos(t) ? 'El archivo de preventivos está incompleto o dañado. Vuelve a enviarlo desde Informes.' : 'Este archivo no es de preventivos de Informes.') + NADA }; }
  if (a?.formato !== FORMATO_PREVENTIVOS) return { ok: false, error: 'Este archivo no es de preventivos de Informes.' + NADA };
  if (Number(a.v) > 1) return { ok: false, error: 'Este archivo es de una versión más nueva de Informes. Actualiza Statistics y vuelve a intentarlo.' + NADA };
  if (a.v !== 1 || !Array.isArray(a.registros) || (a.total !== undefined && a.total !== a.registros.length)) return { ok: false, error: 'El archivo de preventivos está incompleto o dañado. Vuelve a enviarlo desde Informes.' + NADA };
  const por = new Map();
  let danados = 0;
  a.registros.forEach(r => {
    const id = compactarEnvio(por, r, lista);
    danados += id ? (Array.isArray(r.anteriores) ? r.anteriores : []).filter(x => !revisarAnterior(x, r)).length : 1;
  });
  return { ok: true, creado: texto(a.creado), equipo: texto(a.equipo), registros: [...por.values()], danados };
}

/**
 * Qué pasaría al recibir esos registros: no cambia nada. Devuelve la lista nueva y los números que se enseñan antes de confirmar.
 * Mayor revisión: se actualiza y la de antes queda en anteriores. La misma: solo si se modificó después. Lo demás no se toca.
 * desconocidas: nombres de las máquinas que no están en la lista.
 * solo: llegó solo de una tablet, nadie lo trajo a propósito. Una revisión que aquí se deshizo sigue sin valer, una anterior que
 * faltaba se guarda, y «tocados» dice cuáles registros cambiaron de verdad.
 */
export function prever(checks, registros, lista, ahora = new Date().toISOString(), { solo = false } = {}) {
  const lugar = new Map(checks.map((f, i) => [esRegistro(f) ? f.id : '', i])), out = checks.slice(), nuevas = [], desconocidas = new Set(), r = { nuevos: 0, corregidos: 0, iguales: 0, quitadas: 0, sinMaquina: 0 }, tocados = [];
  registros.forEach(f => {
    const i = lugar.get(f.id), mia = out[i];
    if (!maquinaDe(f.maquinaId, lista)) { r.sinMaquina++; desconocidas.add(f.machine || 'Sin nombre'); }
    if (i === undefined) { nuevas.push(f); tocados.push(f.id); if (f.baja) r.quitadas++; else r.nuevos++; return; }
    const { _supabaseId, _cloudUpdatedAt, _propio, ...propia } = mia, sube = revisionDe(f) > revisionDe(mia);
    const dice = x => canon(sin(sinHoras(x), 'anteriores')), cambio = revisionDe(f) === revisionDe(mia) && ms(modificadoDe(f)) > ms(modificadoDe(mia)) && dice(f) !== dice(propia);
    const faltaba = () => { const hay = revisiones(propia); return solo && [...revisiones(f).keys()].some(n => !hay.has(n)); };
    if (!sube && !cambio && !faltaba()) { r.iguales++; return; }
    // Una que aquí se deshizo y se vuelve a traer a propósito vuelve a valer.
    const regresos = propia.regresos || [], otraVez = !solo && sube && deshecha(f, regresos) ? { ...f, recibido: despuesDe(ahora, nueva(...regresos.map(g => g.hora))) } : f;
    const junta = juntarRegistros(propia, otraVez);
    if (solo && canon(junta) === canon(propia)) { r.iguales++; return; }
    out[i] = { ...junta, ...(_supabaseId ? { _supabaseId, _cloudUpdatedAt: _cloudUpdatedAt || '' } : {}), ...(_propio ? { _propio } : {}) };
    tocados.push(f.id);
    if (f.baja && !mia.baja) r.quitadas++; else r.corregidos++;
  });
  return { ...r, desconocidas: [...desconocidas], ...(solo ? { tocados } : {}), checks: [...nuevas, ...out] };
}
