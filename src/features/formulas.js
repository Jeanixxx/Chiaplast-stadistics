/**
 * Módulo: features/formulas.js — los números de los paros como botones, la ventana que enseña de dónde sale cada uno y la de
 * «Cómo se cuentan los paros». Las cuentas no están aquí: vienen de numerosDe (domain/production.js).
 */
import { services } from '../core/services.js';

import { state } from '../core/state.js';

import { argJs, esc, escAttr, save, toast } from '../core/ui.js';

import { tomarBase } from '../core/deshacer.js';

import { canon } from '../domain/canon.js';

import { iso, isAllAreas, nombreArea, parseLocalDate } from '../domain/machines.js';

import { seComparan } from '../domain/numeros-anteriores.js';

import { CLASES, HORAS_SUPUESTAS, diasDeTrabajo, esFalla, horasDeArea, leerCuenta } from '../domain/paros.js';

import { en90Dias, esCorto, numerosDe, numerosDeAntes, razonesDe } from '../domain/production.js';

import { MISMO_DIA, notaSinParos, soloMismoDia, textoAparte, textoVienen, verComoAntes, verHoras, verNumero, verValor } from '../domain/ver-numeros.js';

const el = id => document.getElementById(id);
const num = (n, d = 1) => Number(n).toLocaleString('es-MX', { maximumFractionDigits: d });
const cuantos = (n, uno, varios) => num(n, 0) + ' ' + (n === 1 ? uno : varios);
const listar = l => (l.length > 1 ? l.slice(0, -1).join(', ') + ' y ' + l[l.length - 1] : l.join(''));
const DIAS = ['domingos', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados'];
const POR_CONFIRMAR = 'Supuesto, falta confirmar';

const NOMBRES = { total: 'Paro total', mttr: 'MTTR', mtbf: 'MTBF', disponibilidad: 'Disponibilidad' };
const EN_PALABRAS = { total: 'Paro total', mttr: 'Tiempo promedio de reparación (MTTR)', mtbf: 'Días promedio entre fallas (MTBF)', disponibilidad: 'Disponibilidad' };

const deMaquinas = n => n.maquinas.filter(m => !m.soloSuma);
/** Las que entran en la disponibilidad. */
const conHorario = n => n.maquinas.filter(m => !m.soloSuma && !m.fuera);
function notaMtbf(n) {
  if (n.mtbf !== null) return 'días promedio entre fallas';
  const falta = soloMismoDia(n) ? MISMO_DIA : 'hacen falta 2 fallas' + (deMaquinas(n).length > 1 ? ' de una misma máquina' : '');
  return esCorto(n) ? falta + ' · últimos 90 días: ' + verNumero('mtbf', en90Dias(n)) : falta;
}
/** Las que tienen paros, pero no cuentan en el número de máquinas ni en la disponibilidad del área o de la planta. */
const fueraConParos = n => n.maquinas.filter(m => m.fuera && n.dentro.some(x => x.paro.evento.machine === m.id)).map(m => m.id);
function notaDisponibilidad(n) {
  const falta = notaSinParos(n), fuera = fueraConParos(n);
  if (n.disponibilidad === null) return falta || 'sin máquinas';
  return (falta || 'del tiempo que trabaja') + (n.enCurso ? ', hasta hoy' : '') + (fuera.length ? ' · sin contar ' + listar(fuera) : '');
}
const NOTAS = {
  total: n => cuantos(n.paros, 'evento', 'eventos') + (n.clases.preventivo.min ? ' · de eso, ' + verHoras(n.clases.preventivo.min) + ' de preventivo' : ''),
  mttr: n => 'tiempo promedio de reparación' + (n.mttr !== null ? '' : n.vienen && !n.fallas ? ' · la falla que viene de antes cuenta en el periodo en que empezó' : ' · sin fallas con minutos'),
  mtbf: notaMtbf,
  disponibilidad: notaDisponibilidad,
};

/**
 * Un número como botón: al tocarlo se abre su cuenta. maquina: '' = lo que se está viendo (área o máquina elegida).
 * antes: enseña también lo que decía la cuenta anterior, si era otra cosa. nota: en vez de la de siempre. mas: se agrega a la nota.
 */
export function tarjeta(que, n, maquina, { antes = false, mas = '', nombre = NOMBRES[que], valor = verNumero(que, n), nota: otra = '' } = {}) {
  const deAntes = antes ? textoDeAntes(que, n) : '', nota = (otra || NOTAS[que](n)) + mas;
  return `<button type="button" class="card kpi kpi-cuenta" data-que="${que}" aria-haspopup="dialog" aria-label="${escAttr(nombre + ': ' + valor + '. ' + nota + '. ' + (deAntes ? deAntes + '. ' : '') + 'Ver la cuenta')}" onclick="verFormula(${argJs(que)},${argJs(maquina)})">
    <span class="label">${esc(nombre)}</span><span class="value">${esc(valor)}</span><span class="sub">${esc(nota)}</span>${deAntes ? `<span class="sub kpi-antes">${esc(deAntes)}</span>` : ''}<span class="kpi-ver">Ver la cuenta</span></button>`;
}

export const tarjetaSimple = (nombre, valor, nota) => `<div class="card kpi"><div class="label">${esc(nombre)}</div><div class="value" style="font-size:22px">${esc(String(valor))}</div><div class="sub">${esc(nota)}</div></div>`;
/** Cuántas fallas empezaron en el periodo, las que ya venían y, aparte, los paros que no lo son: «1 que viene de antes · aparte: 1 preventivo». */
export function tarjetaDeFallas(n) {
  const otros = textoAparte(n);
  return tarjetaSimple('Fallas', n.fallas, [textoVienen(n), otros && 'aparte: ' + otros].filter(Boolean).join(' · ') || (n.sinRegistros && n.dias ? notaSinParos(n) : 'en el periodo'));
}

// ---------- El número de antes, durante el primer mes ----------

/** Día en que este equipo abrió por primera vez la versión con las cuentas nuevas; «no» si entonces no tenía datos. No viaja ni va en el respaldo. */
const CLAVE_DESDE = 'SL_CUENTA_NUEVA_DESDE';
function estreno() {
  try {
    const ya = localStorage.getItem(CLAVE_DESDE);
    if (ya) return ya;
    const valor = ['events', 'workOrders', 'history'].some(k => state.db[k]?.length) ? iso(new Date()) : 'no';
    localStorage.setItem(CLAVE_DESDE, valor);
    return valor;
  } catch { return 'no'; }
}
const DESDE = estreno();
/** De un área solo se enseñaba el paro total; lo demás era de una máquina. */
const seCompara = (que, n) => seComparan(DESDE, iso(new Date())) && (que === 'total' || n.maquinas.length === 1);
function textoDeAntes(que, n) {
  if (!seCompara(que, n)) return '';
  const antes = numerosDeAntes(n)[que];
  return verValor(que, antes) === verNumero(que, n) ? '' : 'Antes: ' + verComoAntes(que, antes);
}

const aparte = n => listar(['preventivo', 'apagon', 'otro'].filter(c => n.clases[c].n && !esFalla(c, n.cuenta)).map(c => ({ preventivo: 'los preventivos', apagon: 'los apagones', otro: 'otros eventos' })[c])) || 'otros eventos';
const RAZONES = {
  ordenes: () => 'Ya cuentan las horas de las órdenes de trabajo que no estaban en Fallas y eventos.',
  repetidos: () => 'Los paros repetidos que alguien juntó cuentan una sola vez.',
  dias: () => 'Un paro de varios días reparte sus horas entre esos días: aquí entran solo las de este periodo.',
  clases: n => 'Las fallas van solas: antes se mezclaban con ' + aparte(n) + '.',
  sinDuracion: () => 'Las fallas sin minutos capturados ya no bajan el promedio.',
  mismoDia: n => (n.cuenta.mismoDia === 'una' ? 'Dos fallas el mismo día en la misma máquina cuentan como una.' : 'Dos fallas el mismo día cuentan las dos: antes ese tramo de 0 días se saltaba.'),
  hoy: () => 'El periodo sigue en curso: se cuenta hasta hoy. Antes entraban también los días que faltan.',
  horas: n => 'Se usan las ' + num(horasDeArea(n.cuenta, n.maquinas[0].area)) + ' h que trabaja el área al día, no 24.',
  descanso: n => 'El área descansa los ' + DIAS[n.cuenta.descanso[n.maquinas[0].area]] + ': ese día no cuenta como de trabajo.',
  tope: () => 'En un día no se pierden más horas de las que trabaja el área.',
  sinRegistros: () => 'Nadie capturó paros en esas fechas, en ninguna máquina: no se sabe si no pararon o si falta capturarlos.',
};
function porQue(que, n) {
  if (!textoDeAntes(que, n)) return '';
  const { antes, pasos } = razonesDe(que, n), ver = valor => verValor(que, valor), decia = verComoAntes(que, antes), movieron = pasos.filter(p => ver(p.antes) !== ver(p.despues));
  return `<section class="cuenta-parte"><h3>Por qué cambió</h3><p>Antes decía <strong>${esc(decia)}</strong>. Ahora dice <strong>${esc(verNumero(que, n))}</strong>.</p>
    <ul>${movieron.map((p, i) => `<li data-razon="${p.razon}">${esc(RAZONES[p.razon](n))} <span class="muted">De ${esc(i ? ver(p.antes) : decia)} a ${esc(ver(p.despues))}.</span></li>`).join('')}</ul></section>`;
}

// ---------- La cuenta de cada número, en palabras ----------

/** Áreas de esas máquinas que nadie ha contestado. que: 'horas' o 'descanso'. */
const sinContestar = (n, que) => [...new Set(conHorario(n).map(m => m.area))].filter(a => !n.cuenta[que][a]).map(x => nombreArea(x) || 'Sin área');
const supuestoHoras = n => [['horas', HORAS_SUPUESTAS + ' h al día'], ['descanso', 'los 7 días de la semana']].map(([que, cuanto]) => [sinContestar(n, que), cuanto]).filter(([a]) => a.length)
  .map(([a, cuanto]) => listar(a) + (a.length > 1 ? ' trabajan ' : ' trabaja ') + cuanto + '.');
const supuestoFallas = n => [
  ...(n.cuenta.confirmado.mismoDia ? [] : ['Dos fallas el mismo día en la misma máquina son dos fallas.']),
  ...(n.cuenta.confirmado.apagon ? [] : ['Un apagón no cuenta como falla.']),
];
const conHoras = (n, min) => num(n, 0) + ' · ' + verHoras(min);
const sumaDe = (lista, de) => lista.reduce((a, x) => a + de(x), 0);

const AVISOS = 5;
/** «BM-3, 11/08: los paros suman 25.0 h en un día; hay paros encimados». Solo avisa: no cambia la cuenta. */
function avisosDeEncimados(n, hasta = n.hastaPeriodo) {
  const dias = n.encimados.filter(x => x.dia <= hasta).sort((a, b) => b.min - a.min);
  return [...dias.slice(0, AVISOS).map(({ maquina, dia, min }) => maquina + ', ' + dia.slice(8) + '/' + dia.slice(5, 7) + ': los paros suman ' + verHoras(Math.max(min, 1446)) + ' en un día; hay paros encimados'), // 1446: pasa de 24 h, no se escribe «24.0 h»
    ...(dias.length > AVISOS ? ['Y ' + cuantos(dias.length - AVISOS, 'día más con paros encimados', 'días más con paros encimados')] : [])];
}

/**
 * { formula, cuenta: [renglones], entra: [[qué, cuánto]], fuera: [[qué, cuánto]], paros, supuestos, avisos } de un número. n: lo que devolvió numerosDe.
 */
export function explicar(que, n) {
  const deFalla = x => esFalla(x.paro.clase, n.cuenta), una = deMaquinas(n).length === 1, conocida = new Set(deMaquinas(n).map(m => m.id));
  const fallas = n.dentro.filter(x => deFalla(x) && x.empieza);
  const clases = Object.keys(CLASES).filter(c => n.clases[c].n), fila = c => [CLASES[c], conHoras(n.clases[c].n, n.clases[c].min)];
  const juntados = sumaDe(n.dentro, x => x.paro.repetidos.length), repetidos = juntados ? [['Repetidos ya juntados', num(juntados, 0)]] : [];
  const noSonFalla = [...clases.filter(c => !esFalla(c, n.cuenta)).map(fila), ...(n.vienen ? [['Fallas que empezaron antes de este periodo', num(n.vienen, 0)]] : []), ...repetidos];
  const nombreFallas = n.cuenta.apagonEsFalla ? 'Fallas y apagones' : 'Fallas';

  if (que === 'total') {
    const ceros = n.dentro.filter(x => !x.min).length;
    return {
      formula: 'Se suman los minutos de todos los paros del periodo, de cualquier tipo, y se pasan a horas.',
      cuenta: [(clases.map(c => num(n.clases[c].min) + ' min de ' + ({ falla: 'fallas', preventivo: 'preventivo', apagon: 'apagones', otro: 'otros' })[c]).join(' + ') || '0 min') + (clases.length > 1 ? ' = ' + num(n.total) + ' min' : '') + ' ÷ 60 = ' + verHoras(n.total)],
      entra: clases.map(fila), fuera: [...(ceros ? [['Sin minutos capturados', num(ceros, 0)]] : []), ...repetidos], paros: n.dentro, supuestos: [], avisos: avisosDeEncimados(n),
    };
  }
  if (que === 'mttr') {
    const van = fallas.filter(x => x.paro.minutos > 0);
    return {
      formula: 'Se suman los minutos de las fallas y se dividen entre cuántas fallas fueron.',
      cuenta: [n.mttr === null ? 'No hay fallas con minutos capturados en el periodo.' : num(n.minFallas) + ' min de ' + cuantos(van.length, 'falla', 'fallas') + ' ÷ ' + num(n.nReparaciones, 0) + ' = ' + verNumero('mttr', n),
        ...(van.length !== n.nReparaciones ? ['Son ' + num(van.length, 0) + ' paros, pero las del mismo día en la misma máquina cuentan como una.'] : []),
        ...(van.some(x => x.min !== x.paro.minutos) ? ['Un paro que sigue después del periodo entra con todos sus minutos.'] : [])],
      entra: [[nombreFallas, conHoras(van.length, n.minFallas)]], fuera: [...(n.sinDuracion ? [['Fallas sin minutos capturados', num(n.sinDuracion, 0)]] : []), ...noSonFalla], paros: van, supuestos: supuestoFallas(n),
    };
  }
  if (que === 'mtbf') {
    const van = fallas.filter(x => conocida.has(x.paro.evento.machine)), otras = fallas.length - van.length, fechas = van.map(x => iso(parseLocalDate(x.paro.evento.date))).sort();
    const cuenta = soloMismoDia(n) ? ['Son ' + cuantos(van.length, 'falla', 'fallas') + (una ? '' : ', y las de cada máquina') + ' en el mismo día: no hay días entre una y otra que promediar.']
      : n.mtbf === null ? ['Hacen falta 2 fallas' + (una ? '' : ' de una misma máquina') + (n.cuenta.mismoDia === 'una' ? ', en días distintos,' : '') + ' para contar los días entre una y otra. En el periodo hay ' + num(van.length, 0) + '.']
      : una ? ['Del ' + fechas[0] + ' al ' + fechas[fechas.length - 1] + ' hay ' + cuantos(n.sumaDias, 'día', 'días') + ' y ' + cuantos(n.tramos + 1, 'falla', 'fallas') + '.', cuantos(n.sumaDias, 'día', 'días') + ' ÷ ' + cuantos(n.tramos, 'tramo entre fallas', 'tramos entre fallas') + ' = ' + verNumero('mtbf', n)]
        : ['Se cuentan los días de una falla a la siguiente en cada máquina y se juntan todas.', cuantos(n.sumaDias, 'día', 'días') + ' ÷ ' + cuantos(n.tramos, 'tramo entre fallas', 'tramos entre fallas') + ' = ' + verNumero('mtbf', n)];
    if (n.mtbf === null && esCorto(n)) { const m = en90Dias(n); cuenta.push('En los últimos 90 días (' + m.desde + ' a ' + m.hasta + '): ' + verNumero('mtbf', m) + (m.mtbf === null ? '.' : ', con ' + cuantos(m.tramos, 'tramo', 'tramos') + '.')); }
    return {
      formula: 'Se cuentan los días que pasan entre una falla y la siguiente de la misma máquina, y se saca el promedio.', cuenta,
      entra: [[nombreFallas, num(van.length, 0)]], fuera: [...(otras ? [['De una FLEJADORA que no se sabe cuál era', num(otras, 0)]] : []), ...noSonFalla], paros: van, supuestos: supuestoFallas(n),
    };
  }
  const cuentan = new Set(conHorario(n).map(m => m.id)), suyos = n.dentro.filter(x => cuentan.has(x.paro.evento.machine)), noCuentan = fueraConParos(n);
  const porArea = new Map(), van = suyos.filter(x => x.trozos.some(t => t.dia <= n.hasta)), sinSaber = sumaDe(n.dentro.filter(x => !conocida.has(x.paro.evento.machine)), x => x.min);
  const despues = sumaDe(suyos, x => sumaDe(x.trozos.filter(t => t.dia > n.hasta), t => t.min)), faltan = Math.round((parseLocalDate(n.hastaPeriodo) - parseLocalDate(n.hasta)) / 86400000);
  conHorario(n).forEach(m => { const h = horasDeArea(n.cuenta, m.area), d = diasDeTrabajo(n.cuenta, m.area, n.desde, n.hasta), k = h + '·' + d, g = porArea.get(k) || { h, d, k: 0 }; g.k++; porArea.set(k, g); });
  const descansos = [...new Set(conHorario(n).map(m => m.area))].filter(a => diasDeTrabajo(n.cuenta, a, n.desde, n.hasta) < n.dias);
  return {
    formula: 'De las horas que trabaja la planta se quitan las horas de paro de cualquier tipo. Lo que queda, en porcentaje, es la disponibilidad.',
    cuenta: n.disponibilidad === null ? [!n.dias ? 'El periodo aún no empieza.' : n.descansan ? 'El área descansa ese día: no hay horas de trabajo que contar.' : n.sinRegistros ? 'No hay paros capturados en estas fechas, en ninguna máquina. No se sabe si no pararon o si falta capturarlos.' : 'No hay máquinas en lo que se está viendo.']
      : [...[...porArea.values()].filter(g => g.d).map(({ h, d, k }) => cuantos(k, 'máquina', 'máquinas') + ' × ' + cuantos(d, 'día', 'días') + ' × ' + num(h) + ' h = ' + num(k * d * h) + ' h de trabajo'),
        ...descansos.map(a => nombreArea(a) + ' descansa los ' + DIAS[n.cuenta.descanso[a]] + ': ese día no cuenta.'),
        '(' + num(n.programadas) + ' h − ' + num(n.perdidas) + ' h de paro) ÷ ' + num(n.programadas) + ' h = ' + verNumero('disponibilidad', n), ...(n.paros ? [] : ['Sin paros capturados: de otras máquinas sí hay en estas fechas.'])],
    entra: clases.map(c => [c, sumaDe(van.filter(x => x.paro.clase === c), x => sumaDe(x.trozos.filter(t => t.dia <= n.hasta), t => t.min)), van.filter(x => x.paro.clase === c).length]).filter(([, , k]) => k).map(([c, min, k]) => [CLASES[c], conHoras(k, min)]),
    fuera: [...(n.enDescanso ? [['Paros en el día de descanso del área', verHoras(n.enDescanso * 60)]] : []), ...(n.sobrante ? [['Horas que pasan de las que trabaja el área en un día', num(n.sobrante) + ' h']] : []), ...(faltan > 0 && n.dias ? [['Días que faltan del periodo', num(faltan, 0)]] : []),
      ...(despues ? [['Horas de paro con fecha posterior a hoy', verHoras(despues)]] : []), ...(sinSaber ? [['De una FLEJADORA que no se sabe cuál era', verHoras(sinSaber)]] : []),
      ...(noCuentan.length ? [[listar(noCuentan) + ': por confirmar, no ' + (noCuentan.length > 1 ? 'cuentan' : 'cuenta') + ' en el total de máquinas', verHoras(sumaDe(n.dentro.filter(x => noCuentan.includes(x.paro.evento.machine)), x => x.min))]] : []), ...repetidos],
    paros: van, supuestos: supuestoHoras(n), avisos: avisosDeEncimados(n, n.hasta),
  };
}

// ---------- Ventanas ----------

const A_LA_VISTA = 40;
function abrirVentana(titulo, html) {
  services.revisarDia();
  el('modalTitle').textContent = titulo;
  el('modalBody').innerHTML = html;
  const caja = document.querySelector('#modal .modal-box');
  caja.onkeydown = null; // Enter sobre un paro o sobre «Cerrar» no debe tocar otro botón
  caja.scrollTop = 0;
  el('modal').classList.add('open');
  caja.querySelector('button')?.focus();
}

const alcance = maquina => maquina || state.selectedMachine || (isAllAreas() ? 'Toda la planta' : nombreArea(state.currentArea));
function renglonDeParo({ paro, min }, conMaquina) {
  const e = paro.evento, parte = min !== paro.minutos ? ' de ' + num(paro.minutos) + ' en total' : '';
  return `<button type="button" class="cuenta-paro" onclick="window.abrirParo?.(${argJs(paro.clave)})"><strong>${esc([iso(parseLocalDate(e.date)), ...(conMaquina ? [e.machine] : []), num(min) + ' min' + parte].join(' · '))}</strong><span>${esc(e.type || 'Sin tipo')} · ${esc(e.desc || 'Sin descripción')}</span></button>`;
}

let vista = null; // { que, maquina }: la cuenta que se estaba viendo, para regresar a ella

/** Abre la cuenta de un número: 'total', 'mttr', 'mtbf' o 'disponibilidad'. maquina: '' = lo que se está viendo. */
export function verFormula(que, maquina = '') {
  if (!(que in NOMBRES)) return;
  const n = numerosDe(maquina ? [maquina] : null, services.getDashPeriod(), state.dashRefDate), x = explicar(que, n);
  const tabla = (filas, vacio) => (filas.length ? `<dl class="cuenta-tabla">${filas.map(([a, b]) => `<div><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl>` : `<p class="muted">${vacio}</p>`);
  const paros = [...x.paros].sort((a, b) => (a.trozos[0].dia < b.trozos[0].dia ? 1 : -1)), botones = l => l.map(p => renglonDeParo(p, n.maquinas.length > 1)).join('');
  vista = { que, maquina };
  abrirVentana(EN_PALABRAS[que], `<p class="muted cuenta-alcance">${esc(alcance(maquina))} · ${esc(n.desde === n.hastaPeriodo ? n.desde : n.desde + ' a ' + n.hastaPeriodo)}${n.enCurso && n.dias ? ', hasta hoy' : ''}</p>
    <p class="cuenta-valor">${esc(verNumero(que, n))}</p>
    ${(x.avisos || []).map(a => `<div class="notice" data-encimados>${esc(a)}.</div>`).join('')}
    <section class="cuenta-parte"><h3>Cómo se calcula</h3><p>${esc(x.formula)}</p><div class="item" id="cuentaNumeros">${x.cuenta.map(c => `<div>${esc(c)}</div>`).join('')}</div></section>
    ${porQue(que, n)}
    <div class="cuenta-dos"><section class="cuenta-parte"><h3>Qué entró</h3>${tabla(x.entra, 'Nada en este periodo.')}</section><section class="cuenta-parte"><h3>Qué no entró</h3>${tabla(x.fuera, 'Nada quedó fuera.')}</section></div>
    ${x.supuestos.length ? `<section class="cuenta-parte"><h3>${POR_CONFIRMAR}</h3><ul id="cuentaSupuestos">${x.supuestos.map(s => `<li>${esc(s)}</li>`).join('')}</ul></section>` : ''}
    <div class="actions mt"><button type="button" class="btn" onclick="verComoSeCuenta(true)">Cómo se cuentan los paros</button></div>
    <section class="cuenta-parte"><h3>Paros que entraron (${num(paros.length, 0)})</h3>${paros.length ? '<p class="muted">Toca uno para verlo o corregirlo.</p>' + botones(paros.slice(0, A_LA_VISTA)) + (paros.length > A_LA_VISTA ? `<details><summary>Ver los otros ${num(paros.length - A_LA_VISTA, 0)}</summary>${botones(paros.slice(A_LA_VISTA))}</details>` : '') : '<p class="muted">Ninguno.</p>'}</section>`);
}

// ---------- Cómo se cuentan los paros ----------

const DESCANSOS = [['', 'Sin contestar (se cuentan los 7 días)'], ['no', 'No descansa, trabaja los 7 días'], ...['1', '2', '3', '4', '5', '6', '0'].map(d => [d, 'Descansa los ' + DIAS[d]])];
const opcionesDe = (opciones, puesta) => opciones.map(([v, t]) => `<option value="${v}"${v === puesta ? ' selected' : ''}>${esc(t)}</option>`).join('');
const PREGUNTAS = [
  ['apagon', '¿Un apagón cuenta como falla?', [['', 'Sin contestar (se cuenta como que no)'], ['no', 'No, solo suma horas de paro'], ['si', 'Sí, cuenta como falla']]],
  ['mismoDia', 'Dos fallas el mismo día en la misma máquina', [['', 'Sin contestar (se cuentan como dos)'], ['dos', 'Son dos fallas'], ['una', 'Son una sola falla']]],
];
let pintado = {}; // lo que traía cada campo al abrir: solo se guarda lo que la persona cambió

const estadoDe = contestado => (contestado ? '<span class="badge b-ok">Contestado</span>' : `<span class="badge b-warn">${POR_CONFIRMAR}</span>`);

/** Ventana «Cómo se cuentan los paros». regreso: se abrió desde la cuenta de un número. */
export function verComoSeCuenta(regreso = false) {
  if (!regreso) vista = null;
  const c = leerCuenta(state.db), areas = state.AREA_ORDER;
  pintado = { apagon: c.confirmado.apagon ? (c.apagonEsFalla ? 'si' : 'no') : '', mismoDia: c.confirmado.mismoDia ? c.mismoDia : '', horas: Object.fromEntries(areas.map(a => [a, c.horas[a] ? String(c.horas[a]) : ''])), descanso: Object.fromEntries(areas.map(a => [a, c.descanso[a] || ''])) };
  abrirVentana('Cómo se cuentan los paros', `<p class="muted">Cambiar esto vuelve a calcular los números en todos los equipos. No toca ningún paro.</p>
    <form onsubmit="guardarCuenta(event)" novalidate>
      <section class="cuenta-parte"><h3>Cuánto trabaja cada área</h3><p class="muted">Vacío = ${HORAS_SUPUESTAS} h, mientras nadie lo confirme. Si de verdad trabaja las ${HORAS_SUPUESTAS} h, escribe ${HORAS_SUPUESTAS}. Un paro en el día de descanso suma horas de paro, pero no baja la disponibilidad.</p>
        ${areas.map((a, i) => `<div class="cuenta-pregunta" data-pregunta="horas-${i}"><label for="cuentaHoras${i}">${esc(nombreArea(a))}, horas al día</label><input id="cuentaHoras${i}" type="number" inputmode="decimal" min="0.5" max="24" step="0.5" placeholder="${HORAS_SUPUESTAS}" value="${escAttr(pintado.horas[a])}">${estadoDe(c.horas[a])}</div>
          <div class="cuenta-pregunta" data-pregunta="descanso-${i}"><label for="cuentaDescanso${i}">${esc(nombreArea(a))}, descanso</label><select id="cuentaDescanso${i}">${opcionesDe(DESCANSOS, pintado.descanso[a])}</select>${estadoDe(c.descanso[a])}</div>`).join('')}</section>
      ${PREGUNTAS.map(([campo, texto, opciones]) => `<div class="cuenta-pregunta" data-pregunta="${campo}"><label for="cuenta_${campo}">${esc(texto)}</label><select id="cuenta_${campo}">${opcionesDe(opciones, pintado[campo])}</select>${estadoDe(c.confirmado[campo])}</div>`).join('')}
      <div class="actions mt"><button type="submit" class="btn primary">Guardar</button>${vista ? '<button type="button" class="btn" onclick="volverAFormula()">Volver a la cuenta</button>' : ''}</div>
    </form>`);
}

export function volverAFormula() { if (vista) verFormula(vista.que, vista.maquina); }

/** Guarda solo lo que se cambió en la ventana: lo que otro equipo contestó mientras estaba abierta se queda. */
export function guardarCuenta(e) {
  e?.preventDefault();
  const actual = state.db.cuenta || {}, nueva = { ...actual, horas: { ...actual.horas }, descanso: { ...actual.descanso } };
  let mala = null;
  state.AREA_ORDER.forEach((a, i) => {
    const d = el('cuentaDescanso' + i).value;
    if (d !== pintado.descanso[a]) { if (d) nueva.descanso[a] = d; else delete nueva.descanso[a]; }
    const campo = el('cuentaHoras' + i), texto = campo.value.trim(), h = Number(texto), mal = campo.validity?.badInput || (texto !== '' && !(h > 0 && h <= 24));
    campo.setAttribute('aria-invalid', mal ? 'true' : 'false');
    if (mal) { mala ||= campo; return; }
    if (texto === pintado.horas[a]) return;
    if (texto === '') delete nueva.horas[a]; else nueva.horas[a] = h;
  });
  if (mala) { mala.focus(); toast('Las horas van de más de 0 a 24, o vacío si no se sabe', 'err'); return; }
  PREGUNTAS.forEach(([campo]) => { const v = el('cuenta_' + campo).value; if (v === pintado[campo]) return; if (v) nueva[campo] = v; else delete nueva[campo]; });
  ['horas', 'descanso'].forEach(k => { if (!Object.keys(nueva[k]).length) delete nueva[k]; });
  if (canon(nueva) === canon(actual)) { toast('No cambió nada'); return; }
  // La primera vez se parte de «nada contestado», no de «no existe»: así deshacer también llega a los demás equipos.
  if (!state.db.cuenta) { state.db.cuenta = {}; tomarBase(state.db); }
  state.db.cuenta = nueva;
  if (!save()) return; // la ventana sigue abierta con lo escrito
  services.render();
  verComoSeCuenta(!!vista);
  toast('Guardado. Los números se volvieron a calcular');
}
