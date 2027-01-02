/**
 * Paso de un equipo a la tabla nueva de la nube. Puro: no escribe nada (tests/etapa3-unit.mjs).
 *
 * Cada fila de la tabla nueva dice de cuáles viejas salió (de_antes). Con eso el equipo reconoce sus registros aunque la limpieza
 * los haya juntado. Lo que este equipo tenía sin subir se sabe comparando con la tabla vieja, que sigue completa:
 *  - nuevo: se queda y sube a la tabla nueva;
 *  - cambiado aquí y distinto en la nube: queda el que se cambió más tarde y se enseñan los dos, para que la persona decida.
 */
import { enEspera, esTablero, juntarTableros } from '../domain/catalogo.js';
import { paroDeRenglon } from '../domain/paros.js';
import { esRegistro, juntarRegistros } from '../domain/preventivos.js';
import { clavePersona, idPersona } from '../domain/uuid.js';
import { numero } from '../domain/saneo.js';
import { COLECCIONES, asegurarIds, compararEnEspera, conMarcas, conMarcasDe, conRol, firma, horaDe, horaRol, idDe, idRol, leer, leerFilaNube, poner, sinMarcas, sinRol } from './registros.js';

/** Registros sin subir que chocaron con la nube y faltan de revisar. */
export const CLAVE_CHOQUES = 'SL_CHOQUES_TABLA_NUEVA_V1';

const ms = t => Date.parse(t || '') || 0;

/** nuevas y viejas: filas completas de cada tabla. toca(tipo): cuáles se reconocen; los demás se quedan como están. Devuelve { db, mapa: viejo -> nuevo, pendientes, choques }. */
export function pasarATablaNueva({ db: actual, nuevas, viejas, pendientes = [], toca = () => true, ahora }) {
  const db = JSON.parse(JSON.stringify(actual)), mapa = new Map(), choques = [], directas = new Map(), origen = new Map(), antes = new Map();
  nuevas.forEach(fila => {
    const n = leerFilaNube(fila);
    if (!n) return;
    directas.set(fila.id, n);
    (fila.de_antes || []).forEach(id => { if (id !== fila.id) origen.set(id, { n, juntos: fila.de_antes.length }); });
  });
  viejas.forEach(fila => { const v = leerFilaNube(fila); if (v) antes.set(v.id, v); });

  COLECCIONES.filter(k => k !== 'machines' && k !== 'meal.rol' && toca(k)).forEach(k => {
    const filas = leer(db, k);
    if (!Array.isArray(filas)) return;
    const out = [], lugar = new Map();
    const dejar = fila => {
      const id = idDe(fila), i = lugar.get(id);
      if (i === undefined) { lugar.set(id, out.length); out.push(fila); }
      else if (esTablero(fila) && esTablero(out[i])) {
        const junta = sinMarcas(juntarTableros(fila, out[i]));
        if (firma(k, junta) !== firma(k, sinMarcas(out[i]))) out[i] = conMarcas(junta, id, ahora);
      } else if (ms(horaDe(fila)) > ms(horaDe(out[i]))) out[i] = fila;
    };
    filas.forEach(f => {
      if (!f || typeof f !== 'object') return;
      const id = idDe(f), mio = k === 'meal.employees' ? sinRol(sinMarcas(f)) : sinMarcas(f), hora = ms(horaDe(f)), vieja = antes.get(id), propio = esRegistro(mio) && !!f._propio; // lo trajo este equipo: el borrado de otro no lo quita
      const sinSubir = !vieja || (vieja.deleted ? hora > ms(vieja.updatedAt) || propio : hora > ms(vieja.updatedAt) && firma(k, vieja.record) !== firma(k, mio));
      // Una persona sin subir puede estar ya en la nube con otro identificador.
      const n = directas.get(id) || origen.get(id)?.n || (k === 'meal.employees' ? directas.get(idPersona(mio.nombre)) : undefined);
      if (enEspera(f)) { // falta que la persona la confirme: no es un cambio suyo ni choca
        dejar(n && !n.deleted && compararEnEspera(f, n.record) ? conMarcas(n.record, n.id, n.updatedAt) : f);
        return;
      }
      if (!n || n.collection !== k) {
        if (vieja?.deleted && !sinSubir) return; // ya estaba borrado en la nube
        const fijo = k === 'meal.employees' && clavePersona(mio.nombre) ? idPersona(mio.nombre) : '';
        if (fijo && fijo !== id && !lugar.has(fijo)) { mapa.set(id, fijo); dejar(conMarcas(mio, fijo, horaDe(f))); } else dejar(f);
        return;
      }
      if (n.id !== id) mapa.set(id, n.id);
      if (n.deleted) { if ((sinSubir && hora > ms(n.updatedAt)) || propio) dejar(f); return; }
      const suya = propio ? conMarcasDe(n.record, n.id, n.updatedAt, f) : conMarcas(n.record, n.id, n.updatedAt);
      if (!sinSubir || firma(k, n.record) === firma(k, mio)) { dejar(suya); return; }
      if (k === 'pmChecks' && esTablero(mio) && esTablero(n.record)) { // el tablero del mes se suma
        const junta = juntarTableros(mio, n.record);
        dejar(firma(k, junta) === firma(k, n.record) ? suya : conMarcas({ ...junta, updatedAt: ahora }, n.id, ahora));
        return;
      }
      if (k === 'pmChecks' && esRegistro(mio) && esRegistro(n.record)) { // de un preventivo queda la última revisión: no hay nada que preguntar
        const junta = juntarRegistros(mio, n.record);
        dejar(firma(k, junta) === firma(k, n.record) ? suya : conMarcasDe(junta, n.id, ahora, f));
        return;
      }
      const aqui = k === 'meal.employees' ? { ...mio, id: numero(n.record.id) || mio.id } : mio, gana = hora > ms(n.updatedAt) ? 'aqui' : 'nube';
      if (firma(k, aqui) === firma(k, n.record)) { dejar(suya); return; }
      // Si la nube sigue como este equipo la conocía, es un cambio normal sin subir: no choca con nadie.
      const choca = !vieja || vieja.deleted || firma(k, vieja.record) !== firma(k, n.record);
      if (choca) choques.push({ coleccion: k, id: n.id, aqui, nube: n.record, gana });
      dejar(!choca || gana === 'aqui' ? conMarcas(aqui, n.id, horaDe(f)) : suya);
    });
    poner(db, k, k === 'meal.employees' ? out.map(p => conRol(p, suRol(filas, idDe(p)))) : out);
  });
  // Lo de comidas de cada persona la sigue, el más reciente si eran dos; contra la nube se compara al sincronizar.
  function suRol(filas, id) {
    const eran = filas.filter(f => f && (mapa.get(idDe(f)) || idDe(f)) === id);
    eran.forEach(f => { if (idDe(f) !== id) mapa.set(idRol(idDe(f)), idRol(id)); });
    return eran.reduce((a, b) => (a && ms(horaRol(a)) >= ms(horaRol(b)) ? a : b), undefined);
  }
  // La orden, el renglón o el repetido que apuntaba a un paro que se juntó apunta al que queda.
  const claves = new Map(), clave = (r, id) => r?.paro || id;
  nuevas.forEach(fila => { const n = directas.get(fila.id); if (n?.collection === 'events' && !n.deleted) (fila.de_antes || []).forEach(id => { if (id !== fila.id) claves.set(clave(antes.get(id)?.record, id), clave(n.record, n.id)); }); });
  if (claves.size) {
    (db.workOrders || []).forEach(o => { if (claves.has(o?.paro)) o.paro = claves.get(o.paro); });
    (db.events || []).forEach(e => { if (claves.has(e?.repetidoDe)) e.repetidoDe = claves.get(e.repetidoDe); });
    (db.history || []).forEach(r => { const c = paroDeRenglon(r); if (claves.has(c)) r[6] = 'paro:' + claves.get(c); });
  }
  asegurarIds(db);

  // Un borrado sin subir vale si era justo ese registro. Si se juntó con otros, no se borra lo de los demás: se pregunta.
  const quedan = [];
  pendientes.forEach(p => {
    if (!p || p.collection === 'machines') return;
    const o = directas.has(p.id) || !toca(p.collection) ? null : origen.get(p.id);
    if (!o) { quedan.push(p); return; }
    if (o.juntos <= 1) { quedan.push({ ...p, id: o.n.id }); return; }
    if (!o.n.deleted && p.collection !== 'meal.rol') choques.push({ coleccion: p.collection, id: o.n.id, aqui: null, nube: o.n.record, gana: 'nube' });
  });
  // Lo que se borró aquí no está en la base: la sincronización lo volvería a bajar si no siguiera en la lista de borrados.
  return { db, mapa, pendientes: quedan, choques };
}

/** Suma choques a los que faltan de revisar, sin repetir registro. */
export function juntarChoques(texto, otros) {
  let hoy = [];
  try { hoy = JSON.parse(texto || '[]') || []; } catch {}
  const ids = new Set(otros.map(c => c.id));
  return [...(Array.isArray(hoy) ? hoy : []).filter(c => !ids.has(c?.id)), ...otros];
}
