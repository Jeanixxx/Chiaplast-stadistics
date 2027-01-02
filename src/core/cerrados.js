/**
 * Lo que la cuenta con sesión no puede ver (supabase/etapa-7/4-costos-y-comidas.sql). Qué tipos de registro son lo dice la nube en cada
 * sincronización; aquí solo va qué pantalla usa cada uno. Lo cerrado que ya estaba en el equipo no se borra: no se enseña, no sale en
 * ningún archivo y no se compara con la nube. No importa nada, para poder usarse en cualquier capa.
 */
const CLAVE = 'SL_CERRADOS_V1'; // { de: la última cuenta, cuentas: { 'nube|cuenta': [tipos] } }

const PANTALLAS = { financiero: ['config.finanzas'], comidas: ['meal.historial', 'meal.semanaActual', 'meal.rol'], negligencia: ['negligencia'] };
/** Los tipos que alguna nube puede cerrar. Lo que otras cuentas pueden leer no debe decir ni cuántos hay. */
export const CERRABLES = Object.values(PANTALLAS).flat();
const NOMBRES = { costos: [...PANTALLAS.financiero, ...PANTALLAS.negligencia], comidas: PANTALLAS.comidas };

function leerGuardado() {
  let g = null;
  try { g = JSON.parse(localStorage.getItem(CLAVE) || 'null'); } catch {}
  return { de: String(g?.de || ''), cuentas: { ...g?.cuentas } };
}
const listaDe = g => (Array.isArray(g.cuentas[g.de]) ? g.cuentas[g.de] : []);

// Al abrir vale lo último que se supo: así ya está escondido aunque no haya red.
const inicio = leerGuardado();
let cuenta = inicio.de, tipos = new Set(listaDe(inicio));
const oyentes = [];

export const estaCerrado = tipo => tipos.has(tipo);
export const cerrados = () => [...tipos];
export const pantallaCerrada = vista => !!PANTALLAS[vista]?.some(estaCerrado);
/** ¿Esta nube ya contestó alguna vez qué no ve la cuenta con sesión? */
export const yaContesto = () => Array.isArray(leerGuardado().cuentas[cuenta]);
/** De quién es lo que se ve y qué le falta: si cambia a media sincronización, esa vuelta ya no sirve. */
export const huellaCerrados = () => cuenta + '|' + cerrados().sort();
/** hacer(antes): cambió lo que se puede ver. antes: los tipos que estaban cerrados. primero: antes que lo que pinta la pantalla. */
export const alCambiarCerrados = (hacer, primero = false) => { if (primero) oyentes.unshift(hacer); else oyentes.push(hacer); };

/** Entró esa cuenta (nube y usuario). lista: lo que la nube contestó; null = no contestó y vale lo último que dijo de ella. */
export function usarCerrados(quien, lista = null) {
  const g = leerGuardado(), antes = tipos, texto = JSON.stringify(g);
  g.de = cuenta = quien;
  if (lista) g.cuentas[quien] = lista;
  if (JSON.stringify(g) !== texto) { try { localStorage.setItem(CLAVE, JSON.stringify(g)); } catch {} }
  const hoy = new Set(lista || listaDe(g));
  if (hoy.size === antes.size && [...hoy].every(t => antes.has(t))) return;
  tipos = hoy;
  oyentes.forEach(hacer => { try { hacer(antes); } catch (error) { console.error('[Permisos]', error); } });
}

/** «costos y comidas», para decir qué no se ve. */
export function nombreCerrados(lista = cerrados()) {
  const conocidos = Object.values(NOMBRES).flat(), n = Object.keys(NOMBRES).filter(k => NOMBRES[k].some(t => lista.includes(t)));
  if (lista.some(t => !conocidos.includes(t))) n.push('otros datos');
  return n.join(', ').replace(/, ([^,]*)$/, ' y $1');
}
