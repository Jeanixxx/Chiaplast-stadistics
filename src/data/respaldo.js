/**
 * Respaldo completo y restauración segura. Lógica pura: recibe la base y un almacén tipo localStorage.
 * No importa nada de la interfaz (se prueba en tests/respaldo.mjs).
 */
import { pasarEquipo, sanearDb, soloNumero } from '../domain/saneo.js';
import { clavePersona } from '../domain/uuid.js';
import { AJUSTES, conRol, leer, poner } from './registros.js';
import { mealVacio } from './seed.js';

export const CLAVE_DB = 'SL_CMMS_DB_v2';
export const FORMATO = 'chiaplast-statistics-respaldo';
export const FORMATO_V = 1;
/** Al archivo le faltan tipos (conteo.sin). Las versiones anteriores a la 1.8.0 no lo abren: tomarían lo que falta por vacío. */
const FORMATO_SIN = 2;
/** Diario de reserva, para equipos sin IndexedDB: guarda los valores anteriores hasta terminar. */
export const CLAVE_DIARIO = 'SL_RESTAURACION_DIARIO_V1';

export const CLAVE_CATALOGO = 'SL_MACHINE_DB_CUSTOM';
export const CLAVE_FINANZAS = 'SL_FIN_CONFIG';
export const CLAVE_FOTOS = 'CP_MAINT_NOTE_EVIDENCE_V1';
export const CLAVE_BORRADOS = 'SL_SUPABASE_PENDING_DELETIONS_V1';
export const CLAVE_HORAS_CONFIG = 'SL_SUPABASE_SINGLETON_TIMES_V1';
/** Este equipo ya usa la tabla nueva de la nube, con lo suyo ya reconocido en ella (sync/supabase-sync.js). */
export const CLAVE_TABLA = 'SL_SUPABASE_TABLA_NUEVA_V1';
export const RE_LISTA_PREVENTIVOS = /^chiaplast-preventive-checklist-v1:\d{4}-\d{2}-\d{2}$/;
export const RE_TABLERO_MES = /^mtto_pm_board_(\d{4}-\d{2})$/;
/** Copias que la app vuelve a escribir sola a partir de la base (ver monthly-import.js). */
export const ESPEJOS = ['mtto_kanban', 'mtto_reminders', 'mtto_hist', 'mtto_preventive_calendar'];

// Forma esperada de cada colección: filas como lista o como objeto.
const FILAS = {
  machines: 'objeto', workOrders: 'objeto', events: 'objeto', negligencia: 'objeto', kanban: 'objeto', reminders: 'objeto',
  technicalNotes: 'objeto', dailyChecks: 'objeto', pmChecks: 'objeto', catalogo: 'objeto',
  pm: 'lista', parts: 'lista', history: 'lista', predictive: 'lista', team: 'lista',
  cards: 'cualquiera', chassis: 'cualquiera', keywords: 'texto',
};
const COMIDAS = ['employees', 'historial', 'semanaActual'];
const OBLIGATORIAS = ['machines', 'workOrders', 'events', 'history'];
const SIEMPRE = ['machines', 'pm', 'workOrders', 'events', 'cards', 'chassis', 'predictive', 'parts', 'negligencia', 'history'];

/** Nombres para mostrar los conteos. */
export const ETIQUETAS = {
  events: 'Fallas y eventos', workOrders: 'Órdenes de trabajo', history: 'Historial', pm: 'Planes preventivos',
  parts: 'Refacciones', machines: 'Máquinas', kanban: 'Tareas', reminders: 'Recordatorios', technicalNotes: 'Notas técnicas',
  dailyChecks: 'Chequeos diarios', pmChecks: 'Chequeos preventivos', negligencia: 'Gestión financiera',
  cards: 'Tarjetas', chassis: 'Chasis', predictive: 'Mediciones',
  'meal.employees': 'Personas', 'meal.historial': 'Historial de comidas', 'meal.semanaActual': 'Rol de la semana',
  catalogo: 'Catálogo de máquinas editado', fotos: 'Fotos de notas', listas: 'Listas de preventivos del Dashboard',
};

export const esObjeto = v => !!v && typeof v === 'object' && !Array.isArray(v);
export const leerJson = (texto, vacio) => { try { return JSON.parse(texto) ?? vacio; } catch { return vacio; } };
export const claves = almacen => Array.from({ length: almacen.length }, (_, i) => almacen.key(i)).filter(k => typeof k === 'string');

/** Cuenta los registros de cada colección de la base. */
export function contarDb(db) {
  const n = {};
  Object.keys(ETIQUETAS).forEach(k => {
    if (k === 'catalogo' || k === 'fotos' || k === 'listas') return;
    const filas = k.startsWith('meal.') ? db?.meal?.[k.slice(5)] : db?.[k];
    n[k] = Array.isArray(filas) ? filas.length : 0;
  });
  return n;
}

/** Cuenta la base y lo que vive fuera de ella. */
export function contar(db, locales = {}) {
  const fotos = leerJson(locales[CLAVE_FOTOS] || '{}', {});
  const catalogo = leerJson(locales[CLAVE_CATALOGO] || '[]', []);
  return {
    ...contarDb(db),
    catalogo: Array.isArray(catalogo) ? catalogo.length : 0,
    fotos: Object.values(esObjeto(fotos) ? fotos : {}).reduce((a, l) => a + (Array.isArray(l) ? l.length : 0), 0),
    listas: Object.keys(locales).filter(k => RE_LISTA_PREVENTIVOS.test(k)).length,
  };
}

export const mesesEnBase = db => new Set((Array.isArray(db?.pmChecks) ? db.pmChecks : []).filter(x => x && x._syncKind === 'pmBoard').map(x => x.month));

/**
 * Lo que la app guarda fuera de la base y no se puede volver a calcular.
 * Quedan fuera a propósito: la sesión y las llaves de Supabase, la cola de borrados, los identificadores y horas
 * de sincronización, las preferencias de pantalla y las copias que se regeneran solas.
 */
export function leerLocales(almacen, db) {
  const locales = {};
  const meses = mesesEnBase(db);
  claves(almacen).sort().forEach(k => {
    const mes = k.match(RE_TABLERO_MES)?.[1];
    if (k === CLAVE_CATALOGO || k === CLAVE_FINANZAS || k === CLAVE_FOTOS || RE_LISTA_PREVENTIVOS.test(k)
      // Tablero de un mes que una versión anterior dejó suelto y nunca entró a la base.
      || (mes && !meses.has(mes))) locales[k] = almacen.getItem(k);
  });
  return locales;
}

/** Suma de comprobación (FNV-1a de 32 bits + longitud): detecta cortes y ediciones, no es una firma. */
export function calcularSuma(r) {
  const texto = JSON.stringify([r.formato, r.v, r.version, r.creado, r.conteo, r.db, r.locales]);
  let h = 0x811c9dc5;
  for (let i = 0; i < texto.length; i++) h = Math.imul(h ^ texto.charCodeAt(i), 0x01000193);
  return texto.length + '-' + (h >>> 0).toString(16).padStart(8, '0');
}

/** Arma el texto del archivo de respaldo. cerrados: los tipos que esta cuenta no ve; no van y el archivo lo dice. */
export function crearRespaldo(db, almacen, version, cerrados = [], ahora = new Date()) {
  const locales = leerLocales(almacen, db);
  return quitarTipos({ formato: FORMATO, v: FORMATO_V, version, creado: ahora.toISOString(), conteo: contar(db, locales), db, locales }, cerrados);
}

/** El texto de un respaldo sin esos tipos. No modifica lo que recibe. */
export function quitarTipos(respaldo, cerrados) {
  const r = { ...respaldo };
  if (cerrados.length) {
    const sin = [...new Set([...(r.conteo.sin || []), ...cerrados])];
    Object.assign(r, { v: FORMATO_SIN, conteo: { ...r.conteo, sin }, db: { ...r.db, ...(r.db.meal ? { meal: { ...r.db.meal } } : {}) }, locales: { ...r.locales } });
    sin.forEach(k => { delete r.conteo[k]; if (k === 'config.finanzas') delete r.locales[CLAVE_FINANZAS]; else if (leer(r.db, AJUSTES[k] || k) !== undefined) poner(r.db, AJUSTES[k] || k, undefined); });
  }
  return JSON.stringify({ ...r, suma: calcularSuma(r) });
}

const DANADO = 'Archivo incompleto o dañado. No se cambió nada.';
const AJENO = 'Este archivo no es un respaldo de Chiaplast Statistics. No se cambió nada.';

/** Revisa la base del archivo. Devuelve {db, omitidos} o null si no tiene la forma de la app. */
function revisarDb(db) {
  if (!esObjeto(db) || !OBLIGATORIAS.every(k => Array.isArray(db[k]))) return null;
  let omitidos = 0;
  const filtrar = (filas, tipo) => {
    const buenas = filas.filter(f => tipo === 'texto' ? typeof f === 'string' : tipo === 'lista' ? Array.isArray(f) : tipo === 'objeto' ? esObjeto(f) : !!f && typeof f === 'object');
    omitidos += filas.length - buenas.length;
    return buenas;
  };
  for (const [k, tipo] of Object.entries(FILAS)) {
    if (db[k] === undefined || db[k] === null) { if (SIEMPRE.includes(k)) db[k] = []; else delete db[k]; continue; }
    if (!Array.isArray(db[k])) return null;
    db[k] = filtrar(db[k], tipo);
  }
  if (db.crew === null) delete db.crew;
  if (db.crew !== undefined && !esObjeto(db.crew)) return null;
  if (db.meal === null) delete db.meal;
  if (db.meal !== undefined) {
    if (!esObjeto(db.meal)) return null;
    for (const k of COMIDAS) {
      if (db.meal[k] === undefined || db.meal[k] === null) { db.meal[k] = []; continue; }
      if (!Array.isArray(db.meal[k])) return null;
      db.meal[k] = filtrar(db.meal[k], 'objeto');
    }
    if (db.meal.config === null) delete db.meal.config;
    if (db.meal.config !== undefined && !esObjeto(db.meal.config)) return null;
  }
  // El personal de la lista vieja entra como personas: así se cuenta, se compara y se avisa antes de agregarlo.
  const equipo = (db.team || []).map(t => String(t[0] ?? ''));
  return { db: pasarEquipo(sanearDb(db), mealVacio), omitidos, equipo };
}

/** Deja solo claves conocidas y con la forma correcta: un archivo no puede escribir en otra parte del equipo. */
function revisarLocales(locales) {
  const out = {};
  for (const [k, texto] of Object.entries(locales)) {
    if (typeof texto !== 'string') return null;
    const valor = leerJson(texto, null);
    if (k === CLAVE_CATALOGO) {
      if (!Array.isArray(valor) || !valor.every(m => esObjeto(m) && typeof m.code === 'string')) return null;
      const limpio = m => soloNumero(m.dailyKg);
      out[k] = valor.every(m => limpio(m) === m.dailyKg) ? texto : JSON.stringify(valor.map(m => ({ ...m, dailyKg: limpio(m) })));
    } else if (k === CLAVE_FOTOS) {
      if (!esObjeto(valor) || !Object.values(valor).every(l => Array.isArray(l) && l.every(f => typeof f === 'string'))) return null;
      out[k] = texto;
    } else if (k === CLAVE_FINANZAS || RE_LISTA_PREVENTIVOS.test(k) || RE_TABLERO_MES.test(k)) {
      if (!esObjeto(valor)) return null;
      out[k] = texto;
    }
  }
  return out;
}

/**
 * Lee y comprueba un archivo sin tocar nada.
 * Devuelve {ok:false, error} o {ok:true, completo, db, locales, conteo, creado, version, omitidos, equipo}.
 * sin: los tipos que el archivo no trae porque quien lo hizo no los veía.
 * completo=false es un respaldo del formato anterior (solo la base). equipo: nombres de la lista vieja de personal, si la trae.
 */
export function leerRespaldo(texto) {
  let r;
  try { r = JSON.parse(String(texto).replace(/^\uFEFF/, '')); }
  catch { return { ok: false, error: String(texto).slice(0, 200).includes('"chiaplast-informes-respaldo"') ? AJENO : DANADO }; } // el de Informes trae un JSON por renglón
  if (!esObjeto(r)) return { ok: false, error: AJENO };
  const nuevo = 'formato' in r || 'suma' in r || 'locales' in r;
  if (!nuevo) {
    const base = revisarDb(r);
    if (!base) return { ok: false, error: OBLIGATORIAS.some(k => k in r) ? DANADO : AJENO };
    return { ok: true, completo: false, ...base, locales: {}, conteo: contar(base.db), creado: '', version: '' };
  }
  if (r.formato !== FORMATO) return { ok: false, error: AJENO };
  if (typeof r.suma !== 'string' || r.suma !== calcularSuma(r)) return { ok: false, error: DANADO };
  const sin = r.v === FORMATO_SIN && Array.isArray(r.conteo?.sin) ? r.conteo.sin.map(String) : [];
  if (r.v !== FORMATO_V && !sin.length) return { ok: false, error: 'Este respaldo es de una versión más nueva de la app. Actualiza y vuelve a intentarlo. No se cambió nada.' };
  const base = revisarDb(r.db);
  const locales = esObjeto(r.locales) ? revisarLocales(r.locales) : null;
  if (!base || !locales) return { ok: false, error: DANADO };
  return { ok: true, completo: true, ...base, locales, conteo: contar(base.db, locales), creado: String(r.creado || ''), version: String(r.version || ''), sin };
}

/**
 * Lo que el archivo no trae (sin) o esta cuenta no ve (cerrados) se queda como está en el equipo: no entra, no se vacía y no cuenta como
 * borrado. Lo pone en el respaldo leído y anota los tipos en respaldo.quedan. Se puede repetir.
 */
export function conservar(respaldo, dbActual, cerrados = []) {
  respaldo.quedan = [...new Set([...(respaldo.sin || []), ...cerrados])];
  respaldo.quedan.forEach(k => {
    if (k === 'config.finanzas') { delete respaldo.locales?.[CLAVE_FINANZAS]; return; }
    if (k === 'meal.rol') { // va dentro de cada persona: la del archivo lleva lo que la misma tiene aquí
      const aqui = dbActual?.meal?.employees || [], porId = new Map(aqui.map(p => [idDe(p), p])), porNombre = new Map(aqui.map(p => [clavePersona(p.nombre), p]));
      if (respaldo.db.meal?.employees) respaldo.db.meal.employees = respaldo.db.meal.employees.map(p => conRol(p, (idDe(p) && porId.get(idDe(p))) || porNombre.get(clavePersona(p.nombre))));
      return;
    }
    const ruta = AJUSTES[k] || k, hoy = leer(dbActual, ruta);
    if (hoy !== undefined) poner(respaldo.db, ruta, JSON.parse(JSON.stringify(hoy)));
    else if (leer(respaldo.db, ruta) !== undefined) poner(respaldo.db, ruta, Array.isArray(leer(respaldo.db, ruta)) ? [] : undefined);
  });
  return respaldo.quedan;
}

export const idDe = fila => {
  if (!Array.isArray(fila)) return fila?._supabaseId || fila?._cloudId || '';
  const marca = fila.slice(-2).find(x => typeof x === 'string' && x.startsWith('__cloudid:'));
  return marca ? marca.slice(10) : '';
};

function idsDe(db) {
  const ids = new Set();
  [...Object.values(db), ...Object.values(db.meal || {})].forEach(filas => {
    if (Array.isArray(filas)) filas.forEach(f => { const id = f && typeof f === 'object' && idDe(f); if (id) ids.add(id); });
  });
  return ids;
}

export const MARCAS = /^__cloud(id|ts):/;
export const listasDe = db => [...Object.entries(db || {}), ...Object.entries(db?.meal || {}).map(([k, v]) => ['meal.' + k, v])].filter(([, v]) => Array.isArray(v));

/** Con qué se reconoce que dos filas son el mismo registro: código de máquina, nombre de persona o contenido completo. */
export function huella(coleccion, fila) {
  if (coleccion === 'machines') return String(fila.id);
  if (coleccion === 'meal.employees') return String(fila.nombre).trim().toUpperCase();
  if (Array.isArray(fila)) return JSON.stringify(fila.filter(x => !(typeof x === 'string' && MARCAS.test(x))));
  return JSON.stringify(Object.entries(fila).filter(([k]) => !['_supabaseId', '_cloudId', '_cloudUpdatedAt', '_propio'].includes(k)).sort(([a], [b]) => (a < b ? -1 : 1)));
}

/**
 * Los respaldos de antes de la sincronización no traen identificadores. Si el mismo registro ya está en este equipo,
 * toma el suyo; si no, al sincronizar se subiría repetido. Por eso el equipo debe tener ya lo de la nube.
 * Devuelve cuántos registros siguen sin identificador, por colección: entran como nuevos.
 */
export function adoptarIds(db, dbActual) {
  const actuales = new Map(listasDe(dbActual));
  const usados = idsDe(db);
  listasDe(db).forEach(([coleccion, filas]) => {
    const libres = new Map();
    if (!filas.some(f => f && typeof f === 'object' && !idDe(f))) return;
    (actuales.get(coleccion) || []).forEach(f => {
      if (!f || typeof f !== 'object' || !idDe(f) || usados.has(idDe(f))) return;
      const h = huella(coleccion, f);
      libres.set(h, [...(libres.get(h) || []), f]);
    });
    filas.forEach(f => {
      if (!f || typeof f !== 'object' || idDe(f)) return;
      const igual = libres.get(huella(coleccion, f))?.shift();
      if (!igual) return;
      if (Array.isArray(f)) f.push(...igual.filter(x => typeof x === 'string' && MARCAS.test(x)));
      else {
        f._supabaseId = idDe(igual);
        // Máquinas y personas pueden traer datos distintos: sin hora, gana lo que tenga la nube.
        if (igual._cloudUpdatedAt && coleccion !== 'machines' && coleccion !== 'meal.employees') f._cloudUpdatedAt = igual._cloudUpdatedAt;
      }
    });
  });
  return sinIdentificador(db);
}

// Lo que se sincroniza fila por fila (COLLECTIONS en sync/supabase-sync.js).
const SINCRONIZADAS = ['events', 'workOrders', 'pm', 'machines', 'cards', 'chassis', 'parts', 'negligencia', 'history', 'kanban', 'reminders',
  'technicalNotes', 'dailyChecks', 'pmChecks', 'meal.employees', 'meal.historial', 'meal.semanaActual'];

/** Cuántos registros de los que van a la nube no traen identificador: {coleccion: n}, vacío si todos lo traen. */
export function sinIdentificador(db) {
  const n = {};
  listasDe(db).forEach(([coleccion, filas]) => {
    const faltan = SINCRONIZADAS.includes(coleccion) ? filas.filter(f => f && typeof f === 'object' && !idDe(f)).length : 0;
    if (faltan) n[coleccion] = faltan;
  });
  return n;
}

/**
 * Lista de escrituras [clave, valor|null] para dejar el equipo como el archivo.
 * La nube no pierde nada: los registros conservan su identificador y su fecha de cambio, no se genera ningún borrado
 * y la configuración restaurada queda sin hora, así que al sincronizar gana lo más nuevo que haya en la nube.
 * cerrados: los tipos que esta cuenta no ve (ver conservar).
 * Lo que solo existe en este equipo y el archivo no trae (fotos, listas por fecha, tableros sueltos) se conserva.
 */
export function planDeRestauracion(almacen, dbActual, respaldo, cerrados = []) {
  const plan = new Map(), quedan = conservar(respaldo, dbActual, cerrados);
  const { db, locales, completo } = respaldo;
  const actuales = leerLocales(almacen, dbActual);
  adoptarIds(db, dbActual);
  plan.set(CLAVE_DB, JSON.stringify(db));
  if (completo) plan.set(CLAVE_CATALOGO, locales[CLAVE_CATALOGO] ?? null);
  if (locales[CLAVE_FINANZAS]) plan.set(CLAVE_FINANZAS, locales[CLAVE_FINANZAS]);
  if (locales[CLAVE_FOTOS]) {
    const propias = leerJson(actuales[CLAVE_FOTOS] || '{}', {});
    const extra = Object.keys(esObjeto(propias) ? propias : {}).some(id => !(id in leerJson(locales[CLAVE_FOTOS], {})));
    plan.set(CLAVE_FOTOS, extra ? JSON.stringify({ ...propias, ...leerJson(locales[CLAVE_FOTOS], {}) }) : locales[CLAVE_FOTOS]);
  }
  // Copias que se regeneran: hay que quitarlas o al abrir volverían a mezclarse con lo restaurado.
  ESPEJOS.forEach(k => plan.set(k, null));
  claves(almacen).forEach(k => { if (RE_TABLERO_MES.test(k) && !(k in actuales)) plan.set(k, null); });
  const meses = mesesEnBase(db);
  Object.keys(locales).forEach(k => {
    const mes = k.match(RE_TABLERO_MES)?.[1];
    if (RE_LISTA_PREVENTIVOS.test(k) || (mes && !meses.has(mes))) plan.set(k, locales[k]);
  });
  // Sincronización: la configuración restaurada no debe pasar por más nueva que la de la nube.
  const horas = leerJson(almacen.getItem(CLAVE_HORAS_CONFIG) || '{}', {});
  Object.keys(AJUSTES).filter(k => !quedan.includes(k)).forEach(k => delete horas[k]);
  if (locales[CLAVE_FINANZAS]) delete horas['config.finanzas'];
  if (almacen.getItem(CLAVE_HORAS_CONFIG) !== null) plan.set(CLAVE_HORAS_CONFIG, JSON.stringify(horas));
  // Un borrado que aún no subía se cancela si el archivo trae de vuelta ese registro.
  const borrados = leerJson(almacen.getItem(CLAVE_BORRADOS) || '[]', []);
  if (Array.isArray(borrados) && borrados.length) {
    const ids = idsDe(db);
    plan.set(CLAVE_BORRADOS, JSON.stringify(borrados.filter(b => b && (quedan.includes(b.collection) || !ids.has(b.id) && !String(b.collection).startsWith('config.')))));
  }
  plan.set(CLAVE_TABLA, null); // el archivo puede ser de antes de la limpieza: al recargar se vuelve a reconocer registro por registro
  // Van también las que hoy ya son iguales: si se corta la luz, en el disco puede haber quedado un valor anterior.
  return [...plan];
}

// Diario: {"v":1,"claves":[[clave, longitud | -1 si no existía], ...]}\n + valores anteriores uno tras otro.
// Sin escapar los valores, para que ocupe lo mismo que ellos.
function armarDiario(previo) {
  return JSON.stringify({ v: 1, claves: previo.map(([k, valor]) => [k, valor === null ? -1 : valor.length]) }) + '\n' + previo.map(([, valor]) => valor ?? '').join('');
}

function leerDiario(texto) {
  const corte = texto.indexOf('\n');
  const cabeza = leerJson(texto.slice(0, corte), null);
  if (corte < 0 || !esObjeto(cabeza) || !Array.isArray(cabeza.claves)) return null;
  let pos = corte + 1;
  const previo = cabeza.claves.map(([k, largo]) => { if (largo < 0) return [k, null]; const valor = texto.slice(pos, pos + largo); pos += largo; return [k, valor]; });
  return pos === texto.length ? previo : null;
}

function regresar(almacen, previo) {
  const cambiadas = previo.filter(([k, valor]) => almacen.getItem(k) !== valor);
  cambiadas.forEach(([k]) => almacen.removeItem(k)); // primero libera espacio; el diario sigue guardado
  cambiadas.forEach(([k, valor]) => { if (valor !== null) almacen.setItem(k, valor); });
}

/**
 * Solo para equipos sin IndexedDB (lo normal es data/diario.js): guarda el diario en el mismo localStorage.
 * Aplica el plan completo o nada. Si algo falla regresa a los valores exactos de antes y lanza el error.
 * Si ni siquiera se pudo regresar, el diario se queda y error.pendiente=true: se corrige al volver a abrir.
 */
export function aplicarPlan(almacen, planCompleto) {
  const plan = planCompleto.filter(([k, valor]) => almacen.getItem(k) !== valor);
  const previo = plan.map(([k]) => [k, almacen.getItem(k)]);
  almacen.setItem(CLAVE_DIARIO, armarDiario(previo)); // si no cabe, aún no se ha cambiado nada
  try {
    plan.forEach(([k, valor]) => { if (valor === null) almacen.removeItem(k); });
    plan.forEach(([k, valor]) => { if (valor !== null) almacen.setItem(k, valor); });
    almacen.removeItem(CLAVE_DIARIO);
  } catch (error) {
    try { regresar(almacen, previo); almacen.removeItem(CLAVE_DIARIO); } catch { error.pendiente = true; }
    throw error;
  }
}

/** Al abrir: si una restauración quedó a medias (cierre, apagón), regresa a lo de antes. 'nada' | 'revertida' | 'fallida' */
export function recuperarRestauracion(almacen) {
  let texto;
  try { texto = almacen.getItem(CLAVE_DIARIO); } catch { return 'nada'; }
  if (texto === null || texto === undefined) return 'nada';
  try {
    const previo = leerDiario(texto);
    if (previo) regresar(almacen, previo);
    almacen.removeItem(CLAVE_DIARIO);
    return previo ? 'revertida' : 'nada';
  } catch { return 'fallida'; }
}

/** Colecciones que tienen menos registros que antes: [{clave, etiqueta, antes, ahora}] */
export function faltantes(antes, ahora) {
  if (!esObjeto(antes)) return [];
  return Object.keys(ETIQUETAS).filter(k => Number.isFinite(antes[k]) && antes[k] > (ahora[k] || 0))
    .map(clave => ({ clave, etiqueta: ETIQUETAS[clave], antes: antes[clave], ahora: ahora[clave] || 0 }));
}
