/**
 * Junta con los preventivos y los pendientes de este equipo lo que las tablets dejaron en el buzón de la nube. Puro (tests/etapa6-unit.mjs, etapa7-unit.mjs).
 *
 * db.buzon = { nube, hasta, pendientes, danados, deshechos, omitidos } va dentro de la base, así que se guarda junto con los preventivos: o quedan los dos o
 * ninguno. No viaja a la nube ni se junta con el de un respaldo; restaurar un respaldo viejo lo regresa y se vuelve a leer desde ahí.
 *  - nube: de cuál nube es el avance; con otra se empieza de cero;
 *  - hasta: número del último renglón leído de los preventivos; pendientes: lo mismo de los pendientes, que llevan su propio avance;
 *  - danados: [[orden, llave, folio]] de los que no se pudieron leer;
 *  - omitidos: [id] de los deshechos que una tablet mandó y no entraron; se dicen hasta que entren;
 *  - deshechos: [[id, revisión, hora]] de los que se quitaron aquí con Deshacer. Hasta esa revisión no regresan solos; traer su archivo los
 *    regresa, y una corrección o una marca posterior entra normal.
 */
import { compactarEnvio, esMarca, prever } from '../domain/preventivos.js';
import { COLECCION, aplicar, idDeTablet, leerEnvio, soloEstado } from '../domain/pendientes.js';
import { idFijo } from '../domain/uuid.js';
import { conMarcas, horaDe, idDe, sinMarcas } from './registros.js';

const TOPE_DESHECHOS = 500, TOPE_DANADOS = 200;
const ms = t => Date.parse(t || '') || 0;
const lista = v => (Array.isArray(v) ? v : []);

/** Lo que se deshizo, cada uno una vez con su revisión y su hora más altas. */
function unir(...listas) {
  const por = new Map();
  listas.flatMap(lista).filter(x => Array.isArray(x) && typeof x[0] === 'string').forEach(([id, n, hora]) => { const ya = por.get(id) || [id, 1, '']; por.set(id, [id, Math.max(ya[1], Number(n) || 1), ms(hora) > ms(ya[2]) ? hora : ya[2]]); });
  return [...por.values()].slice(-TOPE_DESHECHOS);
}

/** El avance de este equipo para esa nube. */
export function avanceDe(db, nube) {
  const b = db?.buzon || {}, misma = b.nube === nube, numero = n => (misma && Number.isSafeInteger(n) && n > 0 ? n : 0);
  return { nube, hasta: numero(b.hasta), pendientes: numero(b.pendientes), danados: misma ? lista(b.danados).filter(Array.isArray) : [], deshechos: unir(b.deshechos), omitidos: misma ? lista(b.omitidos).filter(x => typeof x === 'string') : [] };
}

/** Anota los preventivos que se quitaron aquí con Deshacer: [[id, revisión, hora]]. */
export function anotarDeshechos(db, suyos) {
  if (suyos.length) db.buzon = { ...(db.buzon || { nube: '', hasta: 0, danados: [] }), deshechos: unir(db.buzon?.deshechos, suyos) };
}

/** Dos ventanas del mismo equipo: el avance menor (volver a leer no repite nada) y lo que se deshizo en cualquiera. */
export function juntarAvances(mio, suyo) {
  if (!mio || !suyo) return mio || suyo;
  const menor = mio.nube !== suyo.nube || mio.hasta <= suyo.hasta ? mio : suyo;
  return { ...menor, pendientes: mio.nube !== suyo.nube ? 0 : Math.min(mio.pendientes || 0, suyo.pendientes || 0), deshechos: unir(suyo.deshechos, mio.deshechos) };
}

/** 'preventivo|<id>|<revision>|<modificado>' -> [id, revision]. */
function partesDe(llave) {
  const m = String(llave || '').match(/^preventivo\|(.+)\|(\d+)\|[^|]*$/);
  return m ? [m[1], Number(m[2])] : ['', 0];
}

/**
 * filas: renglones leídos del buzón, por número. todo: se leyó desde el principio. borrados: los que la nube tiene como borrados o que
 * aquí están por borrarse, { hora, revision } por identificador; sin revisión (versiones anteriores) y en las marcas, que no tienen revisiones, vale lo modificado hasta esa hora.
 * horas: con qué hora tiene la nube cada registro, vivo o borrado.
 * Devuelve { checks, buzon, tocados: [id], ids: los que venían, nuevos: de formato más nuevo }. No cambia nada de lo que recibe.
 */
export function juntarBuzon({ checks, buzon, filas, todo = false, lista: maquinas, borrados = new Map(), horas = new Map() }) {
  const por = new Map(), recibido = new Map(), danados = new Map(todo ? [] : buzon.danados.map(d => [Number(d[0]), d]));
  let hasta = 0, nuevos = 0;
  filas.forEach(fila => {
    const orden = Number(fila.orden);
    // De uno más nuevo no se pasa: cuando se actualice Statistics se lee otra vez desde ahí. Los que siguen sí entran.
    if (Number(fila.registro?.v) > 1) { nuevos++; return; }
    if (!nuevos) hasta = orden;
    let id = '';
    try { id = compactarEnvio(por, fila.registro, maquinas); } catch (error) { console.warn('[Tablets] Renglón dañado:', error); }
    if (!id) { danados.set(orden, [orden, String(fila.llave || '').slice(0, 300), String(fila.registro?.folio || '').slice(0, 40)]); return; }
    danados.delete(orden);
    if (ms(fila.recibido_en) > (recibido.get(id) || 0)) recibido.set(id, ms(fila.recibido_en));
  });
  const aqui = new Set(checks.map(f => f?.id)), deshechos = buzon.deshechos.filter(([id]) => !aqui.has(id)), quitados = new Map(deshechos.map(([id, revision, hora]) => [id, { revision, hora }]));
  const seQuito = f => {
    const alcanza = b => !!b && (b.revision && !esMarca(f) ? (f.revision || 1) <= b.revision : ms(f.modificado || f.createdAt) <= ms(b.hora));
    return alcanza(quitados.get(f.id)) || alcanza(borrados.get(idFijo('preventivo', f.id)));
  };
  const entran = [...por.values()].filter(f => aqui.has(f.id) || !seQuito(f));
  const r = prever(checks, entran, maquinas, undefined, { solo: true }), tocados = new Set(r.tocados);
  // La hora sale de la nube, no de este equipo: los que leen el mismo buzón a la vez suben exactamente lo mismo.
  const conHora = r.checks.map(f => (tocados.has(f?.id) ? { ...f, _supabaseId: f._supabaseId || idFijo('preventivo', f.id), _cloudUpdatedAt: new Date(Math.max(recibido.get(f.id) || Date.now(), ...[horaDe(f), horas.get(f._supabaseId || idFijo('preventivo', f.id))].map(h => (ms(h) ? ms(h) + 1 : 0)))).toISOString() } : f));
  // Un dañado deja de avisarse cuando ya está aquí esa revisión o una mayor, por la corrección o por el archivo.
  const revision = new Map(conHora.filter(f => f?.v === 1).map(f => [f.id, f.revision || 1]));
  const faltan = [...danados.values()].filter(d => { const [id, n] = partesDe(d[1]); return !(revision.get(id) >= n); });
  const estan = new Set(conHora.map(f => f?.id)), entraron = new Set(entran.map(f => f.id)), omitidos = [...new Set([...(todo ? [] : buzon.omitidos || []), ...[...por.keys()].filter(id => !entraron.has(id))])].filter(id => !estan.has(id)).slice(-TOPE_DANADOS);
  return { checks: conHora, buzon: { ...buzon, hasta, danados: faltan.slice(-TOPE_DANADOS), deshechos, omitidos }, tocados: [...tocados], ids: [...por.keys()], nuevos };
}

// ---------- Pendientes y recordatorios ----------

/** Un registro cambió por otro que trae menos envíos (una versión anterior, un respaldo) o volvió después de borrarse: se vuelve a leer desde ahí. Releer no repite nada. */
export function regresarAvance(db, envio) {
  if (db.buzon?.pendientes > envio) db.buzon = { ...db.buzon, pendientes: envio };
}

/**
 * filas: renglones leídos, por número. borrados: identificadores que la nube tiene como borrados o que aquí están por borrarse. horas: con qué
 * hora tiene la nube cada registro. Devuelve { kanban, reminders, hasta, tocados: [{ ruta, id }], quitados: [{ ruta, id, hora }],
 * ids: [{ ruta, id }] de los que venían, nuevos: de formato más nuevo, danados: [renglón] }. No cambia nada de lo que recibe.
 */
export function juntarPendientes({ kanban = [], reminders = [], filas, borrados = new Set(), horas = new Map() }) {
  const listas = { kanban: new Map(), reminders: new Map() }, porId = { kanban: new Map(), reminders: new Map() }, ids = new Map(), recibido = new Map(), danados = [];
  Object.entries({ kanban, reminders }).forEach(([ruta, suyas]) => suyas.forEach((f, i) => { const id = idDe(f) || 'sin ' + i; listas[ruta].set(id, f); if (!porId[ruta].has(f?.id)) porId[ruta].set(f?.id, id); }));
  const antes = { kanban: new Map(listas.kanban), reminders: new Map(listas.reminders) };
  let hasta = 0, nuevos = 0;
  filas.forEach(fila => {
    if (Number(fila.registro?.v) > 1) { nuevos++; return; } // como con los preventivos: de uno más nuevo no se pasa
    if (!nuevos) hasta = Number(fila.orden);
    const envio = leerEnvio(fila);
    if (!envio) { console.warn('[Tablets] Pendiente dañado:', fila.llave); danados.push(fila); return; }
    const ruta = COLECCION[envio.tipo], suyos = listas[ruta], fijo = idDeTablet(envio.tipo, envio.id);
    const id = [envio.nube, fijo, porId[ruta].get(envio.id)].find(x => suyos.has(x)) || fijo, actual = suyos.get(id) || null;
    const queda = aplicar(actual, id === fijo ? envio : soloEstado(envio), !actual && (borrados.has(envio.nube) || borrados.has(fijo)));
    ids.set(ruta + '\n' + id, { ruta, id });
    if (queda === actual) return;
    recibido.set(id, Math.max(recibido.get(id) || 0, ms(fila.recibido_en)));
    if (queda) suyos.set(id, queda); else suyos.delete(id);
  });
  // La hora sale de la nube, no de este equipo: los que leen el mismo buzón a la vez suben exactamente lo mismo.
  const horaNueva = (id, mia) => new Date(Math.max(recibido.get(id) || Date.now(), ...[horaDe(mia), horas.get(id)].map(h => (ms(h) ? ms(h) + 1 : 0)))).toISOString();
  const tocados = [], quitados = [], sale = {};
  Object.keys(listas).forEach(ruta => {
    const nacen = [], siguen = [];
    listas[ruta].forEach((f, id) => {
      const mia = antes[ruta].get(id);
      if (f === mia) { siguen.push(f); return; }
      tocados.push({ ruta, id });
      (mia ? siguen : nacen).push(conMarcas(sinMarcas(f), id, horaNueva(id, mia)));
    });
    antes[ruta].forEach((mia, id) => { if (!listas[ruta].has(id)) quitados.push({ ruta, id, hora: horaNueva(id, mia) }); });
    sale[ruta] = [...nacen.reverse(), ...siguen]; // lo nuevo, arriba
  });
  return { ...sale, hasta, tocados, quitados, ids: [...ids.values()], nuevos, danados };
}
