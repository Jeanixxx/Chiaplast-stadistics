/**
 * Qué se comparte registro por registro, cómo se reconoce cada uno y cómo se compara. Puro: recibe la base (tests/etapa3-unit.mjs).
 */
import { canon } from '../domain/canon.js';
import { actualizarFila, filaParaTodos } from '../domain/catalogo.js';
import { VACIO } from '../domain/finanzas.js';
import { TIPO, limpiar } from '../domain/pendientes.js';
import { esRegistro } from '../domain/preventivos.js';
import { sanearFila } from '../domain/saneo.js';
import { idFijo, idPersona } from '../domain/uuid.js';

/** Colecciones que viajan a la nube fila por fila. */
export const COLECCIONES = ['events', 'workOrders', 'pm', 'machines', 'catalogo', 'cards', 'chassis', 'parts', 'negligencia', 'history',
  'kanban', 'reminders', 'technicalNotes', 'dailyChecks', 'pmChecks', 'meal.employees', 'meal.rol', 'meal.historial', 'meal.semanaActual'];

/** Ajustes que viajan como un solo registro. config.finanzas vive fuera de la base (SL_FIN_CONFIG). config.cuenta: cómo se cuentan los paros (domain/paros.js). */
export const AJUSTES = { 'config.keywords': 'keywords', 'config.crew': 'crew', 'config.meal': 'meal.config', 'config.cuenta': 'cuenta' };

// ---------- Lo de cada persona que solo sirve al Rol de comidas ----------
// En la base cada persona trae todos sus campos. Solo al enviar, recibir, comparar y respaldar, estos van aparte, en «meal.rol»: con ellos se
// sabe a quién le tocó y cuándo. El grupo no: se pide también en Equipo de mantenimiento. _rolEn: la hora de estos campos; la otra es de los demás.
const DE_ROL = { ultimaFecha: '', vecesAsignado: 0, ausencias: '', turnoNoche: false, enCapacitacion: false }, CAMPOS_ROL = Object.keys(DE_ROL);
/** Identificador de la fila de comidas de una persona, por el identificador de la persona. */
export const idRol = id => idFijo('rol', id);
const traeRol = p => CAMPOS_ROL.some(c => p?.[c] !== undefined);
export const rolDe = p => Object.fromEntries(CAMPOS_ROL.map(c => [c, p?.[c] ?? DE_ROL[c]]));
export const sinRol = p => Object.fromEntries(Object.entries(p).filter(([c]) => c !== '_rolEn' && !(c in DE_ROL)));
/** Antes de la 1.8.0 la persona tenía una sola hora. */
export const horaRol = p => p?._rolEn ?? (traeRol(p) ? p._cloudUpdatedAt || '' : '');
/** La persona con lo de comidas de otra copia suya. Sin copia, como recién dada de alta. */
export const conRol = (persona, copia) => ({ ...persona, ...rolDe(copia), _rolEn: horaRol(copia) });
/** Una fila por persona. Ponerle hora a la fila se la pone a la persona. */
const filaRol = p => ({ ...rolDe(p), _supabaseId: idRol(idDe(p)), get _cloudUpdatedAt() { return horaRol(p); }, set _cloudUpdatedAt(hora) { p._rolEn = hora; } });

export const leer = (db, ruta) => {
  if (ruta === 'meal.rol') return Array.isArray(db?.meal?.employees) ? db.meal.employees.filter(idDe).map(filaRol) : undefined;
  return ruta.startsWith('meal.') ? db?.meal?.[ruta.slice(5)] : db?.[ruta];
};
export function poner(db, ruta, valor) {
  if (ruta === 'meal.rol') { // sin filas, las personas quedan sin esos campos
    const filas = new Map((valor || []).map(f => [idDe(f), f]));
    db.meal.employees = db.meal.employees.map(p => { const f = filas.get(idRol(idDe(p))); return f ? { ...p, ...rolDe(f), _rolEn: horaDe(f) } : sinRol(p); });
    return;
  }
  if (!ruta.startsWith('meal.')) { db[ruta] = valor; return; }
  if (!db.meal) db.meal = {};
  db.meal[ruta.slice(5)] = valor;
}

// ---------- Marcas de sincronización: dos campos en un objeto, dos textos al final en una lista ----------
// Un preventivo lleva además _propio cuando lo trajo o lo capturó este equipo, aunque otro también lo tenga. No viaja.
const ID = '__cloudid:', HORA = '__cloudts:';
const esMarca = x => typeof x === 'string' && (x.startsWith(ID) || x.startsWith(HORA));

export function idDe(fila) {
  if (!Array.isArray(fila)) return fila && typeof fila === 'object' ? fila._supabaseId || fila._cloudId || '' : '';
  return fila.slice(-2).find(x => typeof x === 'string' && x.startsWith(ID))?.slice(ID.length) || '';
}
export function horaDe(fila) {
  if (!Array.isArray(fila)) return fila && typeof fila === 'object' ? fila._cloudUpdatedAt || '' : '';
  return fila.slice(-2).find(x => typeof x === 'string' && x.startsWith(HORA))?.slice(HORA.length) || '';
}
/** La fila sin marcas. */
export function sinMarcas(fila) {
  if (Array.isArray(fila)) { const out = fila.slice(); while (out.length && esMarca(out[out.length - 1])) out.pop(); return out; }
  const out = { ...fila };
  delete out._supabaseId; delete out._cloudId; delete out._cloudUpdatedAt; delete out._propio; delete out._rolEn;
  return out;
}
/** Copia de la fila con ese identificador y esa hora. */
export const conMarcas = (fila, id, hora) => (Array.isArray(fila) ? [...sinMarcas(fila), ID + id, HORA + (hora || '')] : { ...sinMarcas(fila), _supabaseId: id, _cloudUpdatedAt: hora || '' });
/** Un preventivo con identificador y hora, que sigue siendo de este equipo si alguna de esas filas lo era. */
export const conMarcasDe = (registro, id, hora, ...filas) => ({ ...conMarcas(registro, id, hora), ...(filas.some(f => f?._propio) ? { _propio: 1 } : {}) });

export { canon } from '../domain/canon.js';

/** Huella de un registro (ya sin marcas). Lo de comidas de una persona va aparte. En Justificación de compras no cuenta la máquina que se está viendo ni las horas que salen de ella. */
export function firma(coleccion, registro) {
  if (coleccion === 'meal.employees' && registro) return canon(sinRol(registro));
  if (coleccion !== 'config.finanzas' || !registro || typeof registro !== 'object') return canon(registro);
  const { machine, horasDe, ...datos } = registro; // eslint-disable-line no-unused-vars
  if (String(horasDe || '').startsWith('paros:') || ['', VACIO].includes(String(datos.horasHombre ?? ''))) delete datos.horasHombre; else datos.horasDe = horasDe;
  return canon(datos);
}

/** Con la misma hora y distinto contenido todos los equipos deben elegir igual, o se lo pasarían uno a otro sin parar. */
export function ganaRemoto(coleccion, local, remoto) {
  if (coleccion === 'catalogo' && !!local?.baja !== !!remoto?.baja) return !!local?.baja; // ante la duda, la máquina se queda
  const a = firma(coleccion, local), b = firma(coleccion, remoto);
  return b.length !== a.length ? b.length > a.length : b > a;
}

/** Una máquina sin confirmar y lo que la nube dice de ella: true si es lo mismo; si no, se guarda lo de la nube en la fila para preguntar. */
export function compararEnEspera(fila, remota) {
  if (firma('catalogo', sinMarcas(filaParaTodos(fila))) === firma('catalogo', remota)) return true;
  fila._enNube = remota;
  return false;
}

/** Identificador al azar. */
export const azar = () => {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16); });
};

/** Identificador fijo de un ajuste: el mismo en todos los equipos. */
export const idAjuste = clave => idFijo('ajuste', clave);

/** Pone identificador a lo que no lo tenga y quita de los pendientes lo que la nube no acepta. Máquinas, personas y preventivos, siempre el mismo en todos los equipos; lo demás, uno al azar. */
export function asegurarIds(db) {
  if (!db) return;
  COLECCIONES.forEach(k => {
    const filas = leer(db, k);
    if (!Array.isArray(filas)) return;
    if (TIPO[k]) filas.forEach(f => { const bien = limpiar(f); if (bien !== f) Object.assign(f, bien); });
    if (k === 'meal.employees') filas.forEach(f => { if (f && typeof f === 'object' && f._rolEn === undefined) Object.assign(f, rolDe(f), { _rolEn: horaRol(f) }); }); // antes de que su otra hora cambie
    let usados = null;
    filas.forEach(f => {
      if (!f || typeof f !== 'object' || idDe(f)) return;
      let id = '';
      if (k === 'machines') id = idFijo('maquina', f.lista || f.id);
      if (k === 'catalogo') id = idFijo('lista', f.id);
      if (k === 'pmChecks' && esRegistro(f)) id = idFijo('preventivo', f.id);
      if (k === 'meal.employees') {
        usados ||= new Set(filas.map(idDe));
        id = idPersona(f.nombre);
        if (usados.has(id)) id = ''; // dos personas con el mismo nombre: la segunda lleva uno propio
        usados.add(id);
      }
      id ||= azar();
      if (Array.isArray(f)) f.splice(0, f.length, ...conMarcas(f, id, '')); else f._supabaseId = id;
    });
  });
}

/** Lee una fila de la nube: {id, collection, record, deleted, updatedAt}, o null si no es de la app. Corrige números y nombres de máquina. rol: lo de comidas que una versión anterior dejó dentro de la persona. */
export function leerFilaNube(fila) {
  const datos = fila?.datos, hora = datos?.clientUpdatedAt || fila?.actualizado_en || '';
  const limpio = (coleccion, r) => actualizarFila(coleccion, sanearFila(coleccion, r));
  if (datos && datos._syncVersion === 1 && datos.collection) {
    if (datos.deleted) return { id: fila.id, collection: datos.collection, deleted: true, updatedAt: hora, ...(Number(datos.revision) > 0 ? { revision: Number(datos.revision) } : {}) };
    if ('record' in datos) {
      const r = { id: fila.id, collection: datos.collection, record: limpio(datos.collection, datos.record), deleted: false, updatedAt: hora };
      return r.collection === 'meal.employees' && r.record ? { ...r, record: sinRol(r.record), ...(traeRol(r.record) ? { rol: rolDe(r.record) } : {}) } : r;
    }
  }
  // Primera versión: el evento iba directo en datos.
  if (fila?.tipo === 'falla' && datos && typeof datos === 'object') {
    return { id: fila.id, collection: 'events', record: limpio('events', sinMarcas(datos)), deleted: false, updatedAt: fila.actualizado_en || '' };
  }
  return null;
}
