/**
 * Riesgo de falla por recurrencia. Puro: recibe los paros ya armados (domain/paros.js) y no usa la pantalla (tests/etapa5-c-unit.mjs).
 * El intervalo medio es el mismo del MTBF. Solo cuentan fallas: ni preventivos, ni otros, ni los repetidos que se juntaron.
 */
import { iso, parseLocalDate } from './dates.js';
import { esFalla, intervaloMedio } from './paros.js';
import { fijo } from './ver-numeros.js';

const DIA = 86400000;
/** Fallas de una misma máquina que hacen falta para estimar. */
export const MINIMO_FALLAS = 3;
/** Después de este número de intervalos sin fallar, el patrón de antes ya no sirve para avisar. */
export const TOPE_INTERVALOS = 3;

/**
 * Próxima falla: última falla + intervalo medio entre fallas.
 * @param {Date[]} fechas fechas de fallas de una máquina
 * @returns {{proxima: Date, primera: Date, ultima: Date, promedioDias: number, n: number} | null} null si hay menos fallas que el mínimo
 */
export function calcularProximaFalla(fechas, mismoDia = 'dos', minimo = MINIMO_FALLAS) {
  const orden = fechas.filter(d => d instanceof Date && !isNaN(d)).sort((a, b) => a - b), medio = intervaloMedio(orden.map(iso), mismoDia);
  if (!medio || medio.n < minimo) return null;
  const ultima = orden[orden.length - 1];
  return { proxima: new Date(ultima.getTime() + medio.dias * DIA), primera: orden[0], ultima, promedioDias: medio.dias, n: medio.n };
}

const diasDe = (desde, hasta) => Math.round((parseLocalDate(hasta) - parseLocalDate(desde)) / DIA);
const sumarDias = (fecha, n) => { const d = parseLocalDate(fecha); d.setDate(d.getDate() + n); return iso(d); };

/** Qué tan cerca está la siguiente falla. null sin fallas suficientes, o si todas son del mismo día (no hay intervalo). */
export function riesgoDe(fechas, { hoy, mismoDia, minimo }) {
  const r = calcularProximaFalla(fechas.map(parseLocalDate), mismoDia, minimo);
  if (!r || !(r.promedioDias > 0)) return null;
  const ultima = iso(r.ultima), diasDesde = diasDe(ultima, hoy), ratio = diasDesde / r.promedioDias, proxima = sumarDias(ultima, Math.round(r.promedioDias));
  return {
    n: r.n, primera: iso(r.primera), ultima, promedio: Math.round(r.promedioDias * 10) / 10, diasDesde, ratio, proxima,
    faltan: diasDe(hoy, proxima), // negativo: ya pasó
    vieja: ratio > TOPE_INTERVALOS,
    nivel: ratio > TOPE_INTERVALOS ? 'baja' : ratio >= 1 ? 'alta' : ratio >= 0.7 ? 'media' : 'baja',
    confianza: r.n >= 6 ? 'alta' : r.n >= 4 ? 'media' : 'baja',
  };
}

const porUrgencia = (a, b) => !!a.vieja - !!b.vieja || b.ratio - a.ratio || b.n - a.n || a.machine.localeCompare(b.machine);

/**
 * Las predicciones de unas máquinas (Set de nombres).
 *  maquinas     una por máquina, con todas sus fallas: el mismo intervalo que su MTBF.
 *  componentes  una por máquina y componente, con las fallas de los últimos «dias» y al menos «minimo».
 * revisadas: máquinas con fallas suficientes para estimar. mismoDia: las que tienen 3 o más, pero todas de un solo día.
 */
export function predecir({ paros, maquinas, cuenta, hoy, dias, minimo = MINIMO_FALLAS, componenteDe }) {
  const desde = sumarDias(hoy, -dias), deMaquina = new Map(), dePar = new Map();
  const sumar = (mapa, clave, datos, fecha) => { if (!mapa.has(clave)) mapa.set(clave, { ...datos, fechas: [] }); mapa.get(clave).fechas.push(fecha); };
  paros.forEach(p => {
    const { machine, date } = p.evento, fecha = date ? iso(parseLocalDate(date)) : '';
    if (!fecha || fecha > hoy || !maquinas.has(machine) || !esFalla(p.clase, cuenta)) return;
    sumar(deMaquina, machine, { machine }, fecha);
    const componente = fecha >= desde && componenteDe(p);
    if (componente) sumar(dePar, machine + '\n' + componente, { machine, componente }, fecha);
  });
  const estimar = (mapa, min) => [...mapa.values()].map(({ fechas, ...datos }) => { const r = riesgoDe(fechas, { hoy, mismoDia: cuenta.mismoDia, minimo: min }); return r && { ...datos, ...r }; }).filter(Boolean).sort(porUrgencia);
  const lista = estimar(deMaquina, MINIMO_FALLAS);
  return {
    maquinas: lista, componentes: estimar(dePar, minimo), revisadas: lista.length, desde, hoy,
    mismoDia: [...deMaquina.values()].filter(({ fechas }) => fechas.length >= MINIMO_FALLAS && new Set(fechas).size === 1).length,
  };
}

/** Un aviso por máquina: su riesgo alto o medio (de la máquina y de sus componentes) y sus mediciones fuera de normal. Lo medido va primero; lo demás, por urgencia. */
export function avisosDe({ maquinas, componentes }, mediciones) {
  const por = new Map(), de = machine => { if (!por.has(machine)) por.set(machine, { machine, nivel: '', ratio: 0, riesgos: [], mediciones: [] }); return por.get(machine); };
  mediciones.forEach(m => de(m[1]).mediciones.push(m));
  [...maquinas, ...componentes].filter(r => r.nivel !== 'baja').forEach(r => { const a = de(r.machine); a.riesgos.push(r); if (r.nivel === 'alta' || !a.nivel) a.nivel = r.nivel; a.ratio = Math.max(a.ratio, r.ratio); });
  return [...por.values()].sort((a, b) => (b.mediciones.length > 0) - (a.mediciones.length > 0) || porUrgencia({ ...a, n: 0 }, { ...b, n: 0 }));
}

const enDias = n => n + (n === 1 ? ' día' : ' días');
/** Cuándo, en palabras. Una fecha que ya pasó no se dice como próxima. */
export const cuandoFalla = r => (r.vieja ? 'lleva ' + enDias(r.diasDesde) + ' sin fallar' : r.faltan < 0 ? 'debía fallar hace ' + enDias(-r.faltan) : r.faltan ? 'podría fallar en ' + enDias(r.faltan) + ', hacia el ' + r.proxima : 'podría fallar hoy');
/** Cada cuánto falla y cuánto lleva. Es una medida, no una probabilidad. */
export const vaEn = r => (r.vieja ? 'más de ' + TOPE_INTERVALOS + ' veces su intervalo: el patrón de antes ya no sirve para avisar' : 'suele fallar cada ' + fijo(r.promedio) + ' días y ya lleva ' + r.diasDesde);
/** De dónde sale, con sus fechas: la Ficha enseña el MTBF de un periodo y puede ser otro. */
export const deDonde = r => 'intervalo medio ' + fijo(r.promedio) + ' días (' + r.n + ' fallas, del ' + r.primera + ' al ' + r.ultima + ')';
