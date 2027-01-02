/**
 * Dos ventanas de la app abiertas en el mismo equipo: antes de que una guarde, junta lo suyo con lo que la otra ya guardó.
 * Puro: recibe las tres versiones de la base y modifica la de esta ventana (tests/etapa3-unit.mjs).
 */
import { esTablero, juntarTableros } from '../domain/catalogo.js';
import { esRegistro, juntarRegistros } from '../domain/preventivos.js';
import { juntarAvances } from './buzon.js';
import { AJUSTES, COLECCIONES, canon, conMarcas, conMarcasDe, horaDe, idDe, leer, poner, sinMarcas, sinRol } from './registros.js';

const ms = t => Date.parse(t || '') || 0;

/**
 * base: lo último que esta ventana guardó o leyó. mia: lo que tiene ahora. suya: lo que la otra dejó guardado.
 * Lo que solo cambió una se queda. Lo que cambiaron las dos: el cambio más reciente, que es el de esta ventana si aún no lleva hora.
 * Lo que una borró y la otra cambió, se queda. Devuelve [{ ruta, id }] con lo que se tomó de la otra.
 */
export function juntarVentanas(base, mia, suya) {
  const tomados = [], igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const rolMio = leer(mia, 'meal.rol'); // lo de comidas de cada persona se junta aparte, después de ellas
  COLECCIONES.filter(k => k !== 'machines').forEach(k => {
    const todas = db => (k === 'meal.rol' && db === mia ? rolMio : leer(db, k)) || [], filas = db => (!Array.isArray(todas(db)) ? [] : k === 'meal.employees' ? todas(db).map(sinRol) : todas(db)), por = db => new Map(filas(db).map(f => [idDe(f), f]));
    const B = por(base), M = por(mia), S = por(suya), out = [];
    const tomar = (id, fila) => { out.push(fila); if (!igual(M.get(id), fila)) tomados.push({ ruta: k, id }); };
    S.forEach((s, id) => {
      const m = M.get(id), b = B.get(id);
      if (!m) { if (!b || !igual(b, s)) tomar(id, s); return; }
      if (igual(m, s) || (b && igual(m, b))) { tomar(id, s); return; }
      if (b && igual(s, b)) { out.push(m); return; }
      if (esTablero(m) && esTablero(s)) { out.push(conMarcas(juntarTableros(s, m), id, horaDe(m))); return; }
      if (esRegistro(m) && esRegistro(s)) { out.push(conMarcasDe(juntarRegistros(sinMarcas(m), sinMarcas(s)), id, horaDe(m), m, s)); return; }
      const sinHora = horaDe(m) === (b ? horaDe(b) : '');
      if (sinHora || ms(horaDe(m)) > ms(horaDe(s))) out.push(m); else tomar(id, s);
    });
    const arriba = [], abajo = [];
    let empezo = false;
    M.forEach((m, id) => {
      if (S.has(id)) { empezo = true; return; }
      if (B.has(id) && igual(m, B.get(id))) { tomados.push({ ruta: k, id }); return; } // la otra lo borró
      (empezo ? abajo : arriba).push(m);
    });
    if (out.length + arriba.length + abajo.length || filas(mia).length) poner(mia, k, [...arriba, ...out, ...abajo]);
  });
  // Lo demás son valores sueltos: ajustes, señales.
  const sueltos = [...new Set([...Object.keys(mia), ...Object.keys(suya)])].filter(k => k !== 'meal' && k !== 'machines' && k !== 'buzon' && !COLECCIONES.includes(k));
  [...sueltos, 'meal.config'].forEach(k => {
    if (canon(leer(mia, k)) !== canon(leer(base, k)) || canon(leer(mia, k)) === canon(leer(suya, k))) return;
    if (leer(suya, k) === undefined && k !== 'meal.config') delete mia[k]; else poner(mia, k, leer(suya, k));
    if (Object.values(AJUSTES).includes(k)) tomados.push({ ruta: k, id: '' });
  });
  if (mia.buzon || suya.buzon) mia.buzon = juntarAvances(mia.buzon, suya.buzon);
  return tomados;
}
