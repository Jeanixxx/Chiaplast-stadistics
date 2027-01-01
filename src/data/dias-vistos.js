/**
 * Los últimos días de recorridos que se vieron, para verlos sin internet. Van en la IndexedDB de la app, no en la base: 100 máquinas por
 * día llenarían la memoria del equipo. Se borran con «Cerrar sesión y borrar los datos de este equipo».
 */
import { abrirBase } from './diario.js';

export const DIAS = 7;
const LISTA = 'recorridos_dias', clave = (nube, dia) => 'recorridos:' + nube + ':' + dia;
const base = idb => abrirBase(idb, 10000);

/** Guarda un día como se vio y quita los que ya no son de los últimos siete. */
export const guardarDia = (idb, nube, dia, filas, ahora = Date.now()) => base(idb).cambiar([LISTA], ([antes]) => {
  const k = clave(nube, dia), dias = [{ k, visto: ahora }, ...(Array.isArray(antes) ? antes : []).filter(d => d.k !== k)];
  return [[k, { visto: ahora, filas }], [LISTA, dias.slice(0, DIAS)], ...dias.slice(DIAS).map(d => [d.k, null])];
});

/** { visto, filas } o null. */
export const leerDia = async (idb, nube, dia) => (await base(idb).cambiar([clave(nube, dia)]))[0] || null;
