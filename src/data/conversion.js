/**
 * Pasa lo guardado por la 1.3.0 o anterior a la lista única de máquinas. Puro: calcula, no escribe (tests/etapa3-unit.mjs).
 * Solo cambia nombres de máquina y de dónde sale la lista; ningún registro se agrega ni se quita.
 */
import { NOMBRES_1_3, SIN_PRECISAR, actualizarFila, armarLista, cambiosDeListaVieja, maquinaActual } from '../domain/catalogo.js';
import { iso, parseLocalDate } from '../domain/dates.js';
import { numero } from '../domain/saneo.js';
import { leer, poner } from './registros.js';
import { CLAVE_CATALOGO, CLAVE_DB, CLAVE_FINANZAS, RE_LISTA_PREVENTIVOS, claves, esObjeto, leerJson } from './respaldo.js';
import { mealVacio, seed } from './seed.js';

/** Lo que cambió en los totales al pasar a la lista única, para enseñarlo una vez en Base de máquinas. */
export const CLAVE_RESUMEN = 'SL_LISTA_UNICA_RESUMEN';
/** Copia de antes, solo en equipos sin IndexedDB (lo normal es el diario: ver core/convertir.js). */
export const CLAVE_COPIA = 'SL_LISTA_UNICA_COPIA';
/** Señal dentro de la base: ya usa la lista única. Va con los datos, así que un respaldo viejo se vuelve a convertir. */
const SENAL = '"listaUnica":1';

const RUTAS = ['events', 'workOrders', 'negligencia', 'kanban', 'reminders', 'technicalNotes', 'dailyChecks', 'pmChecks', 'pm', 'history', 'predictive'];

/** Convierte una base (la modifica). listaVieja: el catálogo completo que guardaba la 1.3.0, o null. Repetirla no cambia nada. */
export function convertirDb(db, listaVieja) {
  if (db.listaUnica) return db;
  RUTAS.forEach(k => {
    const filas = leer(db, k);
    if (Array.isArray(filas)) poner(db, k, filas.map(f => actualizarFila(k, f)));
  });
  // Si una versión nueva ya guardó cambios de la lista (la conversión no se pudo hacer antes), esos mandan.
  const ya = Array.isArray(db.catalogo) ? db.catalogo : [], ids = new Set(ya.map(c => c?.id));
  // Lo de la lista vieja es de este equipo: no se comparte hasta que la persona lo confirme.
  db.catalogo = [...ya, ...cambiosDeListaVieja(listaVieja).filter(c => !ids.has(c.id)).map(c => ({ ...c, _porConfirmar: 1 }))];
  db.listaUnica = 1;
  return db;
}

/** Minutos de paro por mes: todos, y los que no entran en ningún total porque su máquina no cuenta. */
export function parosPorMes(eventos, cuenta) {
  const meses = {};
  (Array.isArray(eventos) ? eventos : []).forEach(e => {
    if (!e) return;
    const m = (meses[iso(parseLocalDate(e.date)).slice(0, 7)] ||= { total: 0, cuentan: 0, fuera: {} }), min = numero(e.minutes), maquina = e.machine || 'SIN ASIGNAR';
    m.total += min;
    if (cuenta(maquina)) m.cuentan += min; else m.fuera[maquina] = (m.fuera[maquina] || 0) + min;
  });
  return meses;
}

/** true si lo guardado es de antes de la lista única. */
export function hayQueConvertir(almacen) {
  const texto = almacen.getItem(CLAVE_DB);
  if (texto === null) return almacen.getItem(CLAVE_CATALOGO) !== null;
  return !texto.includes(SENAL) && esObjeto(leerJson(texto, null));
}

/** { db: la de antes, plan: escrituras [clave, valor], resumen }. */
export function planDeConversion(almacen, fecha = new Date().toISOString()) {
  const texto = almacen.getItem(CLAVE_DB), antes = texto === null ? { ...JSON.parse(JSON.stringify(seed)), meal: mealVacio(), listaUnica: undefined } : JSON.parse(texto);
  const lista = leerJson(almacen.getItem(CLAVE_CATALOGO) || 'null', null), propia = Array.isArray(lista) && lista.length ? lista : null;
  const db = convertirDb(JSON.parse(JSON.stringify(antes)), propia), plan = [[CLAVE_DB, JSON.stringify(db)]];

  // Listas de preventivos del Dashboard (por nombre de máquina) y la máquina de Justificación de compras.
  claves(almacen).filter(k => RE_LISTA_PREVENTIVOS.test(k)).forEach(k => {
    const marcas = leerJson(almacen.getItem(k), null);
    if (!esObjeto(marcas) || Object.keys(marcas).every(m => maquinaActual(m) === m)) return;
    const hoy = {};
    Object.entries(marcas).forEach(([m, v]) => { const n = maquinaActual(m); hoy[n] = hoy[n] || v; });
    plan.push([k, JSON.stringify(hoy)]);
  });
  const fin = leerJson(almacen.getItem(CLAVE_FINANZAS) || 'null', null);
  if (esObjeto(fin)) {
    const de = String(fin.horasDe || ''), nuevo = { ...fin, ...(fin.machine ? { machine: maquinaActual(fin.machine) } : {}), ...(de.startsWith('paros:') ? { horasDe: 'paros:' + maquinaActual(de.slice(6)) } : {}) };
    if (JSON.stringify(nuevo) !== JSON.stringify(fin)) plan.push([CLAVE_FINANZAS, JSON.stringify(nuevo)]);
  }

  const contaban = propia ? new Set(propia.map(m => m?.code)) : NOMBRES_1_3, cuentan = new Set(armarLista(db.catalogo).map(m => m.code));
  const a = parosPorMes(antes.events, m => contaban.has(m)), d = parosPorMes(db.events, m => m === SIN_PRECISAR || cuentan.has(m));
  const resumen = {
    fecha, sinPrecisar: (db.events || []).filter(e => e?.machine === SIN_PRECISAR).length,
    meses: Object.keys(d).sort().map(mes => ({ mes, total: d[mes].total, antes: a[mes].cuentan, ahora: d[mes].cuentan, entran: diferencia(a[mes].fuera, d[mes].fuera) })),
  };
  if (resumen.meses.some(m => m.antes !== m.ahora)) plan.push([CLAVE_RESUMEN, JSON.stringify(resumen)]);
  return { db: antes, plan, resumen };
}

/** Minutos que estaban fuera y ya cuentan, por el nombre que tenían: {'EXT-20': 60}. */
function diferencia(antes, ahora) {
  const out = {};
  Object.entries(antes).forEach(([m, min]) => { const quedan = ahora[maquinaActual(m)] || 0; if (min && !quedan) out[m] = min; });
  return out;
}
