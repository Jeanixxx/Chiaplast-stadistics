/**
 * Cómo se escriben los números de los paros: el mismo redondeo y las mismas palabras en todas las pantallas y en el PDF.
 * Puro: recibe lo que devuelve indicadores() (domain/paros.js).
 */
import { esFalla } from './paros.js';

export const SIN_DATO = 'sin dato';
/** Un decimal, y la mitad sube: 69 min son 1.2 h. El millonésimo es por cuentas como 4.35 × 10 = 43.4999… */
const aDecimas = n => Math.round(n * 10 + 1e-6);
const conDecimal = d => (d / 10).toLocaleString('es-MX', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const fijo = n => conDecimal(aDecimas(n));
export const verHoras = min => fijo(min / 60) + ' h';

/** La disponibilidad en décimas. Con algún paro nunca se escribe 100.0: 99.98 es 99.9. */
const decimasLibres = p => (p < 100 - 1e-9 ? Math.min(999, aDecimas(p)) : 1000);
const ESCRIBIR = {
  total: verHoras,
  mttr: h => fijo(h) + ' h',
  mtbf: d => fijo(d) + ' d',
  disponibilidad: p => conDecimal(decimasLibres(p)) + ' %',
};
export const verValor = (que, valor) => (valor === null ? SIN_DATO : ESCRIBIR[que](valor));
/** «98.7 %», «2.0 h», «5.0 d» o «sin dato». que: 'total', 'mttr', 'mtbf' o 'disponibilidad'. */
export const verNumero = (que, n) => verValor(que, n[que]);
/** Lo que falta para 100 en la disponibilidad que se enseña, para que las dos sumen 100. null = sin dato. */
export const parado = n => (n.disponibilidad === null ? null : (1000 - decimasLibres(n.disponibilidad)) / 10);
export const verParado = n => (n.disponibilidad === null ? SIN_DATO : fijo(parado(n)) + ' %');

/** Como los escribía la 1.5.0, para que «Antes» diga lo que la persona veía. */
const DE_LA_150 = {
  total: min => (min / 60).toFixed(1) + ' h',
  mttr: h => h.toFixed(2) + ' h',
  mtbf: d => d.toFixed(1) + ' d',
  disponibilidad: p => p.toFixed(1) + '%',
};
export const verComoAntes = (que, valor) => (valor === null ? '—' : DE_LA_150[que](valor));

// ---------- Lo que acompaña al número ----------

const cuantos = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios);
/** «1 que viene de antes»: fallas que empezaron antes del periodo y siguen en él. '' si no hay. */
export const textoVienen = n => (n.vienen ? cuantos(n.vienen, 'que viene de antes', 'que vienen de antes') : '');
/** «3 fallas», «3 fallas y 1 que viene de antes» o «1 que viene de antes»: una máquina parada no dice «0 fallas» a secas. */
export const textoFallas = n => [(n.fallas || !n.vienen) && cuantos(n.fallas, 'falla', 'fallas'), textoVienen(n)].filter(Boolean).join(' y ');
/** Los paros que no son falla: «1 preventivo, 2 apagones». */
export const textoAparte = n => [['preventivo', 'preventivo', 'preventivos'], ['apagon', 'apagón', 'apagones'], ['otro', 'otro evento', 'otros eventos']]
  .filter(([c]) => n.clases[c].n && !esFalla(c, n.cuenta)).map(([c, uno, varios]) => cuantos(n.clases[c].n, uno, varios)).join(', ');

/** Por qué no hay disponibilidad, o que es de 100 porque nadie capturó un paro. '' si salió de paros. */
export function notaSinParos(n) {
  if (!n.dias) return 'el periodo aún no empieza';
  if (n.descansan) return 'día de descanso';
  if (n.sinRegistros) return 'no hay paros capturados en estas fechas';
  return n.paros ? '' : 'sin paros capturados';
}
/** Hay fallas que comparar, pero las de cada máquina fueron el mismo día: 0 días no es un intervalo. */
export const MISMO_DIA = 'las fallas fueron el mismo día';
export const soloMismoDia = n => n.mtbf === null && n.tramos > 0;
