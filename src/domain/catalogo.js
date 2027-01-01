/**
 * Lista única de máquinas. Sale de data/catalogo-maquinas.json, el mismo archivo que usa Informes. Puro (tests/etapa3-unit.mjs).
 *
 * En los registros la máquina es un texto, único en toda la planta: el `nombre` del catálogo. Solo cambian las dos FLEJADORA
 * sueltas, que aquí se llaman «FLEJADORA CAM» y «FLEJADORA BSL». Las áreas se guardan como siempre (Cam, Dim, Bsl) y se
 * enseñan con las palabras de Informes (CAM, DIM, BSL).
 */
import catalogo from '../data/catalogo-maquinas.json';
import { soloNumero } from './saneo.js';
import { idFijo } from './uuid.js';

export const CATALOGO = catalogo;

const AREA_APP = { CAM: 'Cam', IMP: 'Cam', DIM: 'Dim', BSL: 'Bsl', EXT1: 'Extrusión 1', EXT2: 'Extrusión 2' };
const ZONA = { Cam: 'CAM', Dim: 'DIM', Bsl: 'BSL', 'Extrusión 1': 'EXT1', 'Extrusión 2': 'EXT2' };

/** FLEJADORA escrita sin área: no se adivina cuál era. Cuenta en el total de la planta y la persona dice cuál fue. */
export const SIN_PRECISAR = 'FLEJADORA (sin precisar)';

const clave = s => String(s ?? '').trim().toUpperCase().replace(/\s+/g, ' ');
const compacta = s => clave(s).replace(/[^A-Z0-9Ñ]/g, '');

/** Área como se guarda. Reconoce las formas de Informes («CAM», «EXT1») y las mayúsculas; lo desconocido se queda igual. */
export function areaDe(texto) {
  const t = compacta(String(texto ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
  const a = { CAM: 'Cam', DIM: 'Dim', BSL: 'Bsl', EXT1: 'Extrusión 1', EXTRUSION1: 'Extrusión 1', EXT2: 'Extrusión 2', EXTRUSION2: 'Extrusión 2' }[t];
  return a || String(texto ?? '').trim();
}
/** Área como se enseña. */
export const nombreArea = area => ({ Cam: 'CAM', Dim: 'DIM', Bsl: 'BSL' })[area] || String(area ?? '');
/** «Cam · BK-1» guardado antes se enseña «CAM · BK-1». */
export const verEtiqueta = texto => String(texto ?? '').replace(/^(Cam|Dim|Bsl)(?= · )/, nombreArea);
/** Zona del tablero mensual y de la columna `area` de la nube: CAM, DIM, BSL, EXT1 o EXT2; '' si es otra. */
export const zonaDe = area => ZONA[areaDe(area)] || '';

/** Lista con la que viene la app. id no cambia aunque cambie el nombre; dailyKg null = sin dato; fuera = existe pero no cuenta en las 101. */
export const MACHINE_DB = catalogo.maquinas.map(m => ({
  id: m.id, area: AREA_APP[m.area], code: m.nombre === 'FLEJADORA' ? 'FLEJADORA ' + m.area : m.nombre, dailyKg: m.kg,
  tipo: m.tipo, antes: m.antes, porConfirmar: m.porConfirmar, fuera: !!m.fuera,
}));
const FABRICA = new Map(MACHINE_DB.map(m => [m.id, m]));

// Nombre (el de hoy, el del catálogo o uno anterior) -> máquinas que se han llamado así. Solo FLEJADORA tiene varias.
const POR_NOMBRE = new Map();
catalogo.maquinas.forEach((m, i) => {
  const propia = MACHINE_DB[i];
  new Set([propia.code, m.nombre, ...m.antes.map(a => a.slice(a.indexOf(':') + 1))].map(clave)).forEach(n => POR_NOMBRE.set(n, [...(POR_NOMBRE.get(n) || []), propia]));
});
const POR_COMPACTA = new Map();
POR_NOMBRE.forEach((filas, n) => { if (!POR_COMPACTA.has(compacta(n))) POR_COMPACTA.set(compacta(n), filas); });

function elegir(filas, area) {
  if (filas.length === 1) return filas[0].code;
  return filas.find(m => m.area === areaDe(area))?.code || SIN_PRECISAR;
}

/** Nombre de hoy de una máquina escrita con un nombre anterior. Un nombre que no está en la lista se queda como está. */
export function maquinaActual(texto, area = '') {
  const filas = POR_NOMBRE.get(clave(texto));
  return filas ? elegir(filas, area) : texto;
}

/** Nombre de la lista para lo que se escribe en un reporte («BK1», «horno 2», «RF»); null si no se reconoce. */
export function maquinaEscrita(texto, area = '') {
  const filas = POR_NOMBRE.get(clave(texto)) || POR_COMPACTA.get(compacta(texto));
  return filas ? elegir(filas, area) : null;
}

/** Kg por día: número, o null si no hay dato. */
export function kgDe(valor) {
  const n = soloNumero(valor);
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null;
}

// ---------- Lo que la persona cambió en la Base de máquinas ----------
// state.db.catalogo guarda solo las diferencias con la lista de fábrica, una fila por máquina: {id, area, code, kg, baja}.
// Viaja a los demás equipos como cualquier registro. Una baja es una fila, no un hueco: si no, la lista de fábrica la regresaría.

export const idPropia = code => 'PROPIA:' + clave(code);

export function filaDeLista({ id, area, code, dailyKg }, baja = false) {
  return { id, area: areaDe(area) || 'Sin área', code: String(code).trim(), kg: kgDe(dailyKg), baja, _supabaseId: idFijo('lista', id) };
}

/** Lista de trabajo: la de fábrica con los cambios encima y las agregadas al final. Nunca repite un nombre. */
export function armarLista(cambios) {
  const buenos = (Array.isArray(cambios) ? cambios : []).filter(c => c && typeof c === 'object' && c.id), por = new Map(buenos.map(c => [c.id, c])), filas = [], vistos = new Set();
  const poner = (fila, c) => {
    const f = c ? { ...fila, area: areaDe(c.area) || fila.area, code: String(c.code || fila.code), dailyKg: kgDe(c.kg) } : { ...fila };
    if (!f.code || vistos.has(clave(f.code))) return;
    vistos.add(clave(f.code));
    filas.push(f);
  };
  MACHINE_DB.forEach(m => { if (!por.get(m.id)?.baja) poner(m, por.get(m.id)); });
  por.forEach((c, id) => { if (!c.baja && !FABRICA.has(id)) poner({ id, area: 'Sin área', code: '', dailyKg: null, propia: true }, c); });
  return filas;
}

// Lo que sale de la lista que alguien editó con la 1.3.0 vale en ese equipo, pero no viaja hasta que la persona lo confirma
// (features/lista-unica.js). Mientras tanto la fila lleva _porConfirmar y, si la nube ya dice otra cosa de esa máquina, _enNube.
export const enEspera = c => !!c?._porConfirmar;
/** La fila como viaja. */
export function filaParaTodos(c) {
  const { _porConfirmar, _enNube, ...fila } = c; // eslint-disable-line no-unused-vars
  return fila;
}
/** La lista de fábrica, por identificador. */
export const deFabrica = id => FABRICA.get(id);

// Las que la app no traía hasta la 1.3.0. Si no están en la lista que alguien personalizó, es porque no existían, no porque las quitara.
const NUEVAS = new Set(['DIM:FLEJADORA-2', 'DIM:HORNO-1', 'DIM:HORNO-2', 'DIM:HORNO-3', 'DIM:HORNO-4', 'DIM:HORNO-5', 'EXT1:EXT-7', 'EXT1:EXT-20', 'EXT1:EXT-21', 'EXT1:EXT-22', 'EXT1:EXT-A1', 'EXT1:EXT-A2',
  'EXT1:EXT-N1', 'EXT1:EXT-N2', 'EXT1:EXT-A3', 'EXT1:RF-1', 'EXT1:RF-2', 'EXT1:FUELLADORA 1', 'EXT1:FUELLADORA 2', 'EXT1:SILO 1', 'EXT1:SILO 2', 'EXT1:SILO 3']);

/** Nombres que contaban en los totales hasta la 1.3.0 sin personalizar la lista. */
export const NOMBRES_1_3 = new Set(MACHINE_DB.filter(m => !NUEVAS.has(m.id)).map(m => (m.tipo === 'flejadora' ? 'FLEJADORA' : m.code === 'ELEVADOR' ? 'ELEVADOR H' : m.code)));

/** Pasa la lista completa que guardaba la 1.3.0 ({area, code, dailyKg}) a diferencias. Nadie pierde su lista: lo desconocido se queda. */
export function cambiosDeListaVieja(lista) {
  const filas = (Array.isArray(lista) ? lista : []).filter(r => r && typeof r === 'object' && clave(r.code));
  if (!filas.length) return [];
  const usadas = new Set(), cambios = new Map();
  filas.forEach(r => {
    const area = areaDe(r.area), kg = kgDe(r.dailyKg) || null; // el 0 de antes era «sin capturar»
    const iguales = POR_NOMBRE.get(clave(r.code)) || [], m = iguales.length === 1 ? iguales[0] : iguales.find(x => x.area === area);
    if (m) {
      if (usadas.has(m.id)) return;
      usadas.add(m.id);
      if (area !== m.area || kg !== (m.dailyKg || null)) cambios.set(m.id, filaDeLista({ id: m.id, area, code: m.code, dailyKg: kg }));
      return;
    }
    const code = iguales.length ? clave(r.code) + ' ' + nombreArea(area).toUpperCase() : String(r.code).trim(), id = idPropia(code);
    if (!cambios.has(id)) cambios.set(id, filaDeLista({ id, area, code, dailyKg: kg }));
  });
  MACHINE_DB.forEach(m => { if (!usadas.has(m.id) && !NUEVAS.has(m.id)) cambios.set(m.id, filaDeLista(m, true)); });
  return [...cambios.values()];
}

// ---------- Registros ----------

const CON_MAQUINA = new Set(['events', 'workOrders', 'negligencia', 'kanban', 'reminders', 'technicalNotes', 'dailyChecks', 'pmChecks']);
const POSICION = { pm: 0, history: 2, predictive: 1 };

/**
 * Devuelve la misma fila, o una copia con el nombre de hoy de su máquina. No cambia nada más.
 * El área «Cam» junto a FLEJADORA no dice nada: las versiones anteriores ponían siempre la primera de la lista. Dim y Bsl sí.
 */
export function actualizarFila(coleccion, fila) {
  if (!fila || typeof fila !== 'object') return fila;
  if (Array.isArray(fila)) {
    const i = POSICION[coleccion], hoy = i === undefined || typeof fila[i] !== 'string' ? undefined : maquinaActual(fila[i]);
    if (hoy === undefined || hoy === fila[i]) return fila;
    const copia = fila.slice();
    copia[i] = hoy;
    return copia;
  }
  if (!CON_MAQUINA.has(coleccion) || typeof fila.machine !== 'string' || !fila.machine) return fila;
  const area = areaDe(fila.area), hoy = maquinaActual(fila.machine, area === 'Cam' ? '' : area);
  if (hoy === fila.machine) return fila;
  const copia = { ...fila, machine: hoy };
  if (typeof fila.machineLabel === 'string' && fila.machineLabel.endsWith(fila.machine)) copia.machineLabel = hoy === SIN_PRECISAR ? hoy : fila.machineLabel.slice(0, -fila.machine.length) + hoy;
  return copia;
}

// ---------- Tablero mensual ----------

const casilla = (m, corto) => ({ id: m.id, antes: m.antes, zona: ZONA[m.area], name: m.code, short: corto || m.code });
const LUGAR = ['imprenta', 'selladora', 'horno', 'flejadora', 'elevador']; // van al final y en este orden, donde han estado
/** Casillas de una zona, en el orden del catálogo. Selladoras y hornos van juntos en su recuadro, como siempre. */
function zonaDelTablero(code, title, cols, grupos = []) {
  const orden = MACHINE_DB.filter(m => !m.fuera && ZONA[m.area] === code).sort((a, b) => LUGAR.indexOf(a.tipo) - LUGAR.indexOf(b.tipo)), items = [], puestos = new Set();
  orden.forEach(m => {
    const g = grupos.find(x => x.tipo === m.tipo);
    if (!g) { items.push(casilla(m)); return; }
    if (puestos.has(g)) return;
    puestos.add(g);
    items.push({ group: g.nombre, span: g.span, cols: g.cols, subs: orden.filter(x => x.tipo === g.tipo).map(x => casilla(x, x.code.match(/\d+$/)[0])) });
  });
  return { code, title, cols, items };
}
export const PM_LAYOUT = [
  zonaDelTablero('CAM', 'CAM', 4),
  zonaDelTablero('DIM', 'DIM', 4, [{ tipo: 'selladora', nombre: 'SELLADORA', span: 4, cols: 5 }, { tipo: 'horno', nombre: 'HORNO', span: 2, cols: 3 }]),
  zonaDelTablero('BSL', 'BSL', 4),
  zonaDelTablero('EXT1', 'Extrusión 1', 7),
  zonaDelTablero('EXT2', 'Extrusión 2', 7),
];
/** Las 101. */
export const PM_ITEMS = PM_LAYOUT.flatMap(z => z.items.flatMap(it => it.subs || [it]));

/** Marca de una casilla en las marcas de un mes, aunque se haya puesto con un identificador anterior. */
export function marcaDe(hechas, item) {
  const id = [item.id, ...item.antes].find(k => hechas?.[k]);
  return id ? hechas[id] : undefined;
}
/** Marcas de un mes. Dos equipos que empezaron el mes sin verse dejan dos tableros: cuentan las de los dos. */
export const tablerosDe = (checks, mes) => (checks || []).filter(x => x && x._syncKind === 'pmBoard' && x.month === mes);
export const marcasDelMes = (checks, mes) => Object.assign({}, ...tablerosDe(checks, mes).map(r => r.board?.done).reverse());
/** Quita la marca de una casilla con cualquiera de sus identificadores. */
export function quitarMarca(hechas, item) { [item.id, ...item.antes].forEach(k => { delete hechas[k]; }); }

const HOY = new Map(PM_ITEMS.flatMap(it => it.antes.map(a => [a, it.id])));
const casillaDe = k => HOY.get(k) || k;
/** Las mismas marcas con los identificadores de hoy. Una que no es de ninguna casilla (CAM:BC-1#2) se queda como está. */
export function marcasActuales(hechas) {
  const out = {};
  Object.entries(hechas || {}).forEach(([k, v]) => { const id = casillaDe(k); if (!out[id] || String(v?.d || '') < String(out[id]?.d || '')) out[id] = v; });
  return out;
}

// Una marca quitada deja su hora en board.quitadas ({casilla: ms}): si no, al juntar dos tableros la marca vieja del otro la regresaría.
// Un tablero de antes no trae quitadas y una marca sin hora cuenta como la más vieja.
export const esTablero = r => r?._syncKind === 'pmBoard';
const horaMarca = v => Number(v?.t) || 0;
/** Hasta qué hora está quitada cada casilla, con su identificador de hoy. */
function quitadasHasta(quitadas) {
  const out = new Map();
  Object.entries(quitadas || {}).forEach(([k, t]) => out.set(casillaDe(k), Math.max(out.get(casillaDe(k)) || 0, Number(t) || 0)));
  return out;
}
const sigue = (hasta, k, v) => !hasta.has(casillaDe(k)) || horaMarca(v) > hasta.get(casillaDe(k));

/** Suma las marcas de dos tableros del mismo mes. Lo demás del registro sale del segundo. La misma marca con dos fechas: queda la primera. */
export function juntarTableros(a, b) {
  const quitadas = {}, done = {};
  [a, b].forEach(r => Object.entries(r.board?.quitadas || {}).forEach(([k, t]) => { quitadas[k] = Math.max(quitadas[k] || 0, Number(t) || 0); }));
  const hasta = quitadasHasta(quitadas), antes = (x, y) => (String(x?.d || '') !== String(y?.d || '') ? String(x?.d || '') < String(y?.d || '') : horaMarca(x) < horaMarca(y));
  [b, a].forEach(r => Object.entries(r.board?.done || {}).forEach(([k, v]) => { if (sigue(hasta, k, v) && (!done[k] || antes(v, done[k]))) done[k] = v; }));
  return { ...b, board: { v: 1, month: b.month, ...b.board, done, ...(Object.keys(quitadas).length ? { quitadas } : {}) } };
}

/** Anota en el tablero qué marcas se quitaron desde como estaba antes, y le pone hora nueva a la que volvió (Deshacer). Lo modifica. */
export function anotarQuitadas(antes, tablero, ahora = Date.now()) {
  const previas = antes?.board?.done || {}, hechas = tablero.board?.done;
  if (!hechas) return;
  const quitadas = { ...antes?.board?.quitadas, ...tablero.board.quitadas }, hasta = quitadasHasta(quitadas);
  Object.keys(previas).forEach(k => { if (!hechas[k]) quitadas[k] = Math.max(ahora, horaMarca(previas[k])); });
  Object.entries(hechas).forEach(([k, v]) => { if (!previas[k] && !sigue(hasta, k, v)) hechas[k] = { ...v, t: hasta.get(casillaDe(k)) + 1 }; });
  if (Object.keys(quitadas).length) tablero.board.quitadas = quitadas;
}
