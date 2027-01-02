/**
 * Deshacer registro por registro. Cada guardado de la persona anota qué registros agregó, cambió o quitó; deshacer repone solo
 * esos, y solo si siguen como ella los dejó. Lo que llega de otros equipos no se anota ni se toca. No usa la pantalla (tests/etapa3-unit.mjs).
 */
import { alCambiarCerrados, estaCerrado } from './cerrados.js';
import { TIPO, alRegresar, loQueDice } from '../domain/pendientes.js';
import { alDeshacer, sinHoras } from '../domain/preventivos.js';
import { regresarAvance } from '../data/buzon.js';
import { AJUSTES, canon, conMarcas, conRol, horaDe, idDe, idRol, leer, poner, rolDe, sinMarcas, sinRol } from '../data/registros.js';

const TOPE = 15;
const pila = [];   // [{ cambios: [{ ruta, id, antes, despues, lugar, hora }] }]; antes o despues null = no existía
let base = null;   // foto de lo último guardado o recibido: clave -> { ruta, id, texto, lugar }

// db.machines no: sale sola de la lista de máquinas.
const RUTAS = ['events', 'workOrders', 'pm', 'catalogo', 'cards', 'chassis', 'parts', 'negligencia', 'history', 'kanban', 'reminders', 'technicalNotes', 'dailyChecks', 'pmChecks',
  'meal.employees', 'meal.rol', 'meal.historial', 'meal.semanaActual'];
const SUELTOS = Object.values(AJUSTES);

// Otra cuenta ve otra cosa: los pasos de la anterior, que pueden traer lo que esta no ve, ya no se deshacen.
alCambiarCerrados(() => { pila.length = 0; });

/** La fila como se compara: sin marcas, y una persona sin lo de comidas, que va aparte. */
const sola = (ruta, fila) => (ruta === 'meal.employees' ? sinRol(sinMarcas(fila)) : sinMarcas(fila));

function foto(db) {
  const f = new Map();
  RUTAS.forEach(ruta => {
    const filas = leer(db, ruta);
    if (!Array.isArray(filas)) return;
    filas.forEach((fila, lugar) => { const id = idDe(fila); if (id) f.set(ruta + '\n' + id, { ruta, id, lugar, hora: horaDe(fila), texto: JSON.stringify(sola(ruta, fila)) }); });
  });
  SUELTOS.forEach(ruta => { const v = leer(db, ruta); if (v !== undefined && v !== null) f.set(ruta, { ruta, id: '', lugar: 0, texto: JSON.stringify(v) }); });
  return f;
}

/** Punto de partida: lo que hay ahora ya está guardado. */
export function tomarBase(db) { base = foto(db); }

/** Después de un guardado de la persona: anota lo que cambió desde el anterior. */
export function anotarCambios(db) {
  const ahora = foto(db), cambios = [];
  if (base) {
    ahora.forEach((x, k) => { const a = base.get(k); if (a?.texto !== x.texto) cambios.push({ ruta: x.ruta, id: x.id, lugar: x.lugar, antes: a ? a.texto : null, despues: x.texto }); });
    base.forEach((a, k) => { if (!ahora.has(k)) cambios.push({ ruta: a.ruta, id: a.id, lugar: a.lugar, antes: a.texto, despues: null, hora: a.hora }); });
  }
  base = ahora;
  if (!cambios.length) return;
  pila.push({ cambios });
  if (pila.length > TOPE) pila.shift();
}

/** Lo recibido de otro equipo ([{ruta, id}]) no es un cambio de la persona: el siguiente guardado no debe anotarlo como suyo. */
export function anotarRecibido(db, recibidos) {
  if (!base || !recibidos.length) return;
  const ahora = foto(db);
  recibidos.forEach(({ ruta, id }) => { const k = id ? ruta + '\n' + id : ruta; if (ahora.has(k)) base.set(k, ahora.get(k)); else base.delete(k); });
}

/** Los registros cambiaron de identificador (paso a la tabla nueva): viejo -> nuevo. */
export function cambiarIds(db, mapa) {
  pila.forEach(p => p.cambios.forEach(c => { c.id = mapa.get(c.id) || c.id; }));
  tomarBase(db);
}

export const hayParaDeshacer = () => pila.length > 0;
/** Quita el último paso, ya deshecho y guardado. */
export function olvidarUltimo(db) { pila.pop(); tomarBase(db); }

/** Deshace el último paso sobre la base (la modifica). Devuelve cuántos registros repuso y cuántos no, porque ya no están como la persona los dejó. */
export function deshacerUltimo(db) {
  const { cambios } = pila[pila.length - 1], ahora = new Date().toISOString();
  let hechos = 0, ajenos = 0;
  const igual = (actual, esperado, ruta) => { const dice = f => canon(TIPO[ruta] ? loQueDice(f) : sinHoras(f)); return (actual === undefined || actual === null ? null : dice(actual)) === (esperado === null ? null : dice(JSON.parse(esperado))); };
  const comoEstaba = (ruta, antes, actual) => (TIPO[ruta] ? alRegresar(ruta, antes, actual, ahora) : alDeshacer(antes, actual));
  // Primero lo que sobra, al final lo que falta: cada cosa vuelve a su lugar.
  const orden = c => (c.ruta === 'meal.rol' ? 3 : c.antes === null ? 0 : c.despues === null ? 2 : 1);
  // Lo de comidas sigue a su persona aunque esta cuenta no lo vea: si la quitó y la regresa, regresa completa.
  cambios.filter(c => c.ruta === 'meal.rol' || !estaCerrado(c.ruta)).sort((a, b) => orden(a) - orden(b) || a.lugar - b.lugar).forEach(c => {
    if (!c.id) {
      if (!igual(leer(db, c.ruta), c.despues)) { ajenos++; return; }
      poner(db, c.ruta, c.antes === null ? undefined : JSON.parse(c.antes));
      hechos++;
      return;
    }
    if (c.ruta === 'meal.rol') {
      const p = (db.meal?.employees || []).find(x => idRol(idDe(x)) === c.id);
      if (!p || c.antes === null || (c.despues === null && p._rolEn !== undefined)) return; // se fue o llegó con su persona
      if (c.despues !== null && !igual(rolDe(p), c.despues)) { ajenos++; return; }
      Object.assign(p, JSON.parse(c.antes), { _rolEn: c.hora || p._rolEn || '' });
      hechos++;
      return;
    }
    const filas = Array.isArray(leer(db, c.ruta)) ? leer(db, c.ruta) : [], i = filas.findIndex(f => idDe(f) === c.id);
    if (!igual(i < 0 ? null : sola(c.ruta, filas[i]), c.despues, c.ruta)) { ajenos++; return; }
    if (c.antes === null) filas.splice(i, 1);
    else if (i < 0) {
      const regresa = JSON.parse(c.antes);
      filas.splice(Math.min(c.lugar, filas.length), 0, conMarcas(regresa, c.id, ''));
      if (TIPO[c.ruta]) regresarAvance(db, Number(regresa.envio) || 0); // lo que las tablets le hicieron mientras no estaba
    }
    else {
      const regresa = conMarcas(comoEstaba(c.ruta, JSON.parse(c.antes), sola(c.ruta, filas[i])), c.id, horaDe(filas[i]));
      filas[i] = c.ruta === 'meal.employees' ? conRol(regresa, filas[i]) : regresa;
    }
    poner(db, c.ruta, filas);
    hechos++;
  });
  return { hechos, ajenos };
}
