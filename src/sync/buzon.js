/**
 * Módulo: sync/buzon.js — lee lo que dejan las tablets de Informes en la nube (supabase/etapa-6/1-tablets.sql y etapa-7/1-pendientes.sql). Solo lee: nunca escribe ahí.
 * Ninguna falla de aquí detiene la sincronización de siempre: cada lectura contesta { estado, ... } y no lanza errores.
 * estado: 'ok', 'sinBuzon' (esa nube todavía no lo tiene), 'sinPermiso', 'sinRed' o 'error'.
 */
import { deRed, noExiste, pedir, sinPermiso } from './consultas.js';

export const ENVIOS = 'chiaplast_tablet_envios';
const TABLETS = 'chiaplast_tablets', COLUMNAS = 'orden,llave,clase,fecha,registro,equipo,recibido_en', PAGINA = 1000;

/** La nube numera al empezar a guardar, no al terminar: un renglón puede aparecer después que otros con número mayor. Siempre se vuelve a leer este tramo. */
export const MARGEN = 300;

const estadoDe = error => (noExiste(error) ? 'sinBuzon' : sinPermiso(error) ? 'sinPermiso' : deRed(error) ? 'sinRed' : 'error');

/** Lee todos los renglones a partir de un número. pagina(): la consulta ya filtrada, sin orden ni tope. */
async function porPaginas(pagina, desde) {
  const filas = [];
  for (let ultimo = desde; ;) {
    const { data, error } = await pedir(pagina().gt('orden', ultimo).order('orden', { ascending: true }).limit(PAGINA));
    if (error) { if (!noExiste(error)) console.warn('[Tablets]', error); return { estado: estadoDe(error), filas: [] }; }
    if (!data?.length) return { estado: 'ok', filas };
    const mayor = Number(data[data.length - 1].orden);
    if (!(mayor > ultimo)) return { estado: 'error', filas: [] }; // no avanza: daría vueltas sin fin
    filas.push(...data);
    ultimo = mayor;
  }
}

/** Renglones de una clase ('preventivo' o 'pendiente') desde el avance de este equipo, con su margen. */
async function leerClase(nube, clase, hasta) {
  const leer = desde => porPaginas(() => nube.from(ENVIOS).select(COLUMNAS).eq('clase', clase), desde), r = await leer(Math.max(0, hasta - MARGEN));
  // El renglón hasta el que se leyó siempre sigue ahí, porque el buzón solo crece. Si no está, es otro buzón: se lee desde el principio.
  return r.estado === 'ok' && hasta > 0 && !r.filas.some(f => Number(f.orden) === hasta) ? { ...await leer(0), todo: true } : { ...r, todo: !(hasta > MARGEN) };
}

export const leerPreventivos = (nube, hasta) => leerClase(nube, 'preventivo', hasta);
export const leerPendientes = (nube, hasta) => leerClase(nube, 'pendiente', hasta);

/** Números de esa clase en el tramo que siempre se vuelve a leer: para saber, sin bajarlos, si hay alguno nuevo. */
export async function numerosDelBuzon(nube, clase, hasta) {
  const { estado, filas } = await porPaginas(() => nube.from(ENVIOS).select('orden').eq('clase', clase), Math.max(0, hasta - MARGEN));
  return estado === 'ok' ? filas.map(f => Number(f.orden)) : [];
}

/** Recorridos de un día ('2027-01-05'), completos. */
export const leerRecorridos = (nube, dia) => porPaginas(() => nube.from(ENVIOS).select(COLUMNAS).eq('clase', 'recorrido').eq('fecha', dia), 0);

/** conPendientes: esa nube ya les manda los pendientes a las tablets (supabase/etapa-7). Sin eso, o sin la columna suena, la lista se lee como antes. */
export async function leerTablets(nube) {
  const leer = columnas => pedir(nube.from(TABLETS).select('nombre,activa,equipo,version,pendientes,visto_en,ultimo_envio' + columnas).order('nombre', { ascending: true }));
  const sinColumna = error => error?.code === '42703';
  let { data, error } = await leer(',pendientes_en,areas,suena');
  if (sinColumna(error)) ({ data, error } = await leer(',pendientes_en,areas'));
  const conPendientes = !sinColumna(error);
  if (!conPendientes) ({ data, error } = await leer(''));
  return error ? { estado: estadoDe(error), filas: [], conPendientes: false } : { estado: 'ok', filas: data || [], conPendientes };
}

/** ¿La cuenta que entró es de una tablet? true o false; null si no hay red; undefined si la nube contestó otra cosa. Una nube sin esa función no tiene tablets. */
export async function esCuentaDeTablet(nube) {
  const { data, error } = await pedir(nube.rpc('chiaplast_es_tablet'));
  return !error ? data === true : noExiste(error) ? false : deRed(error) ? null : undefined;
}
