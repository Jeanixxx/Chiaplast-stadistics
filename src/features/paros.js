/** Módulo: features/paros.js — la ventana de un paro (ver, corregir, borrar, separar) y la de los que pueden estar repetidos. */
import { services } from '../core/services.js';

import { state } from '../core/state.js';

import { esc, escAttr, juntarOtraVentana, save, toast } from '../core/ui.js';

import { parseDuration, textoDuracion } from '../domain/duracion.js';

import { camposClasificacion } from '../domain/failure-classifier.js';

import { allMachineIds, enAlcance, iso, parseLocalDate } from '../domain/machines.js';

import { borrarParo, corregirParo, enFechas, inicioDe, juntarParos, posiblesRepetidos, quedaDe, separarParo, sonDistintos, tecnicoDe, trozosDe } from '../domain/paros.js';

import { olvidarParos, parosActuales, periodRange } from '../domain/production.js';

import { numero } from '../domain/saneo.js';

import { verHoras } from '../domain/ver-numeros.js';

import { fechaCorta } from '../views/preventivo-detalle.js';

import { TEAM } from './team.js';

const el = id => document.getElementById(id);
const TIPOS = ['CORRECTIVO', 'PREVENTIVO', 'Falla', 'Apagón', 'E-stop', 'Alarma VFD', 'Sensor', 'Neumática', 'Sobretemperatura'];
const SEVERIDADES = ['Baja', 'Media', 'Alta', 'Crítica'];
/** Lo que otra ventana de la app ya guardó, antes de enseñar o cambiar algo: si no, se corregiría sobre lo viejo. */
export const ponerAlDia = () => { juntarOtraVentana(); olvidarParos(); };
export const uno = (n, una, varias) => n + ' ' + (n === 1 ? una : varias);
const dia = fecha => iso(parseLocalDate(fecha));
/** '2026-08-02' o '02/08/2026' -> '02/08/2026'. */
export const verFecha = fecha => fechaCorta(dia(fecha));

/** El paro con esa clave; la de uno que se juntó con otro lleva al que quedó. */
export const buscarParo = clave => parosActuales().paros.find(p => p.clave === clave || p.repetidos.some(r => r.clave === clave));

/** Un paro en un renglón: fecha, máquina, horas, duración y qué fue. */
export function lineaDeParo(p) {
  const e = p.evento, reloj = e.start ? e.start + (e.end ? ' a ' + e.end : '') : 'sin hora';
  return [verFecha(e.date), e.machine || 'SIN ASIGNAR', reloj, textoDuracion(p.minutos), e.desc, tecnicoDe(p), p.ordenes.length ? 'OT ' + p.ordenes.map(o => o.id).join(', ') : ''].filter(Boolean).join(' · ');
}

/** Lo que se va a quitar al borrar esos paros, para la pregunta. */
export function queSeBorra(paros) {
  const min = paros.reduce((a, p) => a + p.minutos, 0), dias = new Set(paros.flatMap(p => trozosDe(p).map(t => t.dia))).size, juntados = paros.reduce((a, p) => a + p.repetidos.length, 0);
  return 'Se borra de Fallas y eventos, Órdenes e Historial: ' + textoDuracion(min) + ' de paro en ' + uno(dias, 'día', 'días') + '.'
    + (juntados ? '\nTambién se borra' + (juntados === 1 ? ' 1 repetido que se juntó' : 'n ' + juntados + ' repetidos que se juntaron') + ' con ' + (paros.length === 1 ? 'este' : 'estos') + '.' : '')
    + (paros.some(p => numero(p.evento.kgTarget) > 0 || numero(p.evento.kgActual) > 0) ? '\nTambién se van los kg que traía del reporte.' : '')
    + '\n\nSe quita en todos los equipos. Si fue un error, toca ↶ Deshacer antes de cerrar la app.';
}

/** Guarda lo que ya se cambió en la base y vuelve a pintar. false: no se guardó y la base volvió a como estaba. */
export function guardarParos(aviso) {
  olvidarParos();
  const bien = save();
  olvidarParos();
  if (!bien) return false;
  services.render();
  toast(aviso);
  return true;
}

/** Abre la ventana de siempre con ese título y contenido. */
export function abrirVentana(titulo, html) {
  services.revisarDia();
  el('modalTitle').textContent = titulo;
  el('modalBody').innerHTML = html;
  const caja = document.querySelector('#modal .modal-box');
  caja.onkeydown = null; // Enter sobre «Borrar» no debe tocar otro botón
  caja.scrollTop = 0;
  el('modal').classList.add('open');
}

// ---------- Ventana «Paro» ----------

const CAMPOS = { date: 'pa_fecha', machine: 'pa_maquina', type: 'pa_tipo', severity: 'pa_severidad', minutes: 'pa_tiempo', start: 'pa_inicio', end: 'pa_fin', tecnico: 'pa_tecnico', desc: 'pa_desc' };
const NOMBRES = { date: 'Fecha', machine: 'Máquina', type: 'Tipo', severity: 'Severidad', minutes: 'Tiempo de paro', start: 'Inicio', end: 'Fin', tecnico: 'Técnico', desc: 'Descripción', minutosOrden: 'Tiempo que decía la orden' };
const valoresDe = p => ({ date: dia(p.evento.date), machine: p.evento.machine || 'SIN ASIGNAR', type: p.evento.type || '', severity: p.evento.severity || '', minutes: textoDuracion(p.minutos), start: p.evento.start || '', end: p.evento.end || '', tecnico: tecnicoDe(p), desc: p.evento.desc || '' });
const opciones = (lista, actual) => [...new Set([...lista, actual])].map(x => `<option value="${escAttr(x)}"${x === actual ? ' selected' : ''}>${esc(x || 'Sin dato')}</option>`).join('');

function capturado(p) {
  const c = p.evento.capturado;
  if (!c) return '';
  const ver = (k, v) => (k === 'minutes' || k === 'minutosOrden' ? textoDuracion(v) : k === 'date' ? verFecha(v) : v);
  return `<details class="item mt pv-registro"><summary>Lo que se capturó primero</summary><dl class="pv-datos">${Object.keys(NOMBRES).filter(k => c[k] !== undefined).map(k => `<div><dt>${NOMBRES[k]}</dt><dd>${esc(ver(k, c[k]))}</dd></div>`).join('')}</dl>${p.evento.corregido ? `<p class="muted" style="font-size:13px">Última corrección: ${esc(new Date(p.evento.corregido).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' }))}</p>` : ''}</details>`;
}

function juntados(p) {
  if (!p.repetidos.length) return '';
  return `<div class="item mt"><strong>${p.repetidos.length === 1 ? '1 repetido que se juntó' : p.repetidos.length + ' repetidos que se juntaron'} con este</strong><div class="muted" style="font-size:13px">No suman en las horas.</div>
    ${p.repetidos.map(r => `<div class="flex mt" style="flex-wrap:wrap"><span style="font-size:13px;overflow-wrap:anywhere;flex:1 1 220px">${esc(lineaDeParo(r))}</span><button class="btn" type="button" data-separar="${escAttr(r.clave)}">Separar</button></div>`).join('')}</div>`;
}

function htmlParo(p, v) {
  const trozos = trozosDe(p), campo = (k, dentro, clase = '') => `<div class="field${clase}"><label for="${CAMPOS[k]}">${NOMBRES[k]}</label>${dentro}</div>`, texto = (k, mas = '') => campo(k, `<input id="${CAMPOS[k]}" value="${escAttr(v[k])}"${mas}>`);
  return `${trozos.length > 1 ? `<div class="notice">Duró ${trozos.length} días. Cada día cuenta lo suyo: ${trozos.slice(0, 7).map(t => esc(fechaCorta(t.dia)) + ', ' + textoDuracion(t.min)).join('; ')}${trozos.length > 7 ? '; y ' + uno(trozos.length - 7, 'día más', 'días más') : ''}.</div>` : ''}
    ${p.ordenes.length ? `<p class="muted" style="font-size:13px;margin:6px 0">Orden ${p.ordenes.map(o => esc(o.id) + ' · ' + esc(o.status) + (o.cerrada ? ' el ' + esc(fechaCorta(o.cerrada)) : '')).join('; ')}</p>` : ''}
    <div class="formgrid mt">${texto('date', ' type="date"')}
      ${campo('machine', `<select id="pa_maquina">${opciones(allMachineIds(), v.machine)}</select>`)}
      ${campo('type', `<select id="pa_tipo">${opciones(TIPOS, v.type)}</select>`)}
      ${campo('severity', `<select id="pa_severidad">${opciones(SEVERIDADES, v.severity)}</select>`)}
      ${texto('minutes', ' placeholder="Ej. 2 h 30"')}${texto('start', ' placeholder="Ej. 08:00"')}${texto('end')}
      ${texto('tecnico', ' list="pa_equipo"')}<datalist id="pa_equipo">${TEAM().map(x => `<option value="${escAttr(x[0])}"></option>`).join('')}</datalist>
      ${campo('desc', `<textarea id="pa_desc">${esc(v.desc)}</textarea>`, ' full')}</div>
    <p class="muted" style="font-size:13px;margin:8px 0 0">El tiempo se puede escribir como «2 h 30», «01:30» o «90» (minutos).</p>
    ${capturado(p)}${juntados(p)}
    <div class="actions mt"><button class="btn primary" type="button" id="paGuardar">Guardar</button><button class="btn red" type="button" id="paBorrar">Borrar paro</button></div>`;
}

/** Ventana de un paro: se ve, se corrige o se borra completo, esté en Fallas y eventos, Órdenes o Historial. */
export function abrirParo(clave) {
  ponerAlDia();
  const p = buscarParo(clave);
  if (!p) { toast('Ese paro ya no está: se borró o se cambió en otro equipo', 'err'); return; }
  const antes = valoresDe(p), otraVez = () => { ponerAlDia(); const hoy = buscarParo(p.clave); if (!hoy) { services.closeModal(); services.render(); toast('Ese paro ya no está: se borró en otro equipo', 'err'); } return hoy; };
  abrirVentana('Paro', htmlParo(p, antes));
  el('paGuardar').addEventListener('click', () => {
    // Solo lo que se tocó: lo demás pudo cambiar en otro equipo con la ventana abierta.
    const cambios = Object.fromEntries(Object.entries(CAMPOS).map(([k, id]) => [k, el(id).value.trim()]).filter(([k, x]) => x !== antes[k].trim()));
    if (!Object.keys(cambios).length) { services.closeModal(); toast('No cambió nada'); return; }
    const falta = 'date' in cambios && !cambios.date ? ['pa_fecha', 'Falta la fecha'] : 'desc' in cambios && !cambios.desc ? ['pa_desc', 'Falta la descripción'] : 'tecnico' in cambios && !cambios.tecnico ? ['pa_tecnico', 'Falta el técnico'] : null;
    const tiempo = 'minutes' in cambios ? parseDuration(cambios.minutes) : null, malo = falta || (tiempo && !tiempo.ok ? ['pa_tiempo', 'No se entiende el tiempo de paro. Escríbelo como «2 h 30», «01:30» o «90» (minutos)'] : null);
    if (malo) { el(malo[0]).focus(); toast(malo[1], 'err'); return; }
    if (tiempo) { cambios.duration = cambios.minutes; cambios.minutes = tiempo.minutes; }
    if ('desc' in cambios) Object.assign(cambios, camposClasificacion(cambios.desc));
    const hoy = otraVez();
    if (!hoy) return;
    corregirParo(state.db, hoy, cambios, new Date().toISOString());
    if (guardarParos('Paro corregido')) services.closeModal(); // si no, la ventana sigue abierta con lo escrito
  });
  el('paBorrar').addEventListener('click', () => {
    const hoy = otraVez();
    if (!hoy || !confirm('¿Borrar el paro de ' + (hoy.evento.machine || 'SIN ASIGNAR') + ' del ' + verFecha(hoy.evento.date) + '?\n\n' + queSeBorra([hoy]))) return;
    borrarParo(state.db, hoy);
    if (guardarParos('Paro borrado')) services.closeModal();
  });
  el('modalBody').querySelectorAll('[data-separar]').forEach(b => b.addEventListener('click', () => {
    const hoy = otraVez(), r = hoy?.repetidos.find(x => x.clave === b.dataset.separar);
    if (!r) return;
    separarParo(state.db, r, hoy);
    if (guardarParos('Separado: vuelve a contar')) abrirParo(hoy.clave);
  }));
}

// ---------- Posibles repetidos ----------

/** Lo que sobraría si cada grupo fuera un solo paro: { n, min }. */
const deMas = grupos => grupos.reduce((a, g) => ({ n: a.n + g.paros.length - 1, min: a.min + g.paros.reduce((s, p) => s + p.minutos, 0) - quedaDe(g.paros).minutos }), { n: 0, min: 0 });
/** Iguales en todo, con hora de inicio: sin hora pueden ser dos trabajos iguales del mismo día, y eso lo dice la persona. */
const seguros = grupos => grupos.filter(g => g.tipo === 'igual' && g.paros.every(p => inicioDe(p.evento.start) !== null));

/** Grupos de lo que se está viendo (área, máquina y periodo), o de todo lo guardado. */
function gruposRepetidos(todo) {
  const { paros } = parosActuales();
  if (todo) return posiblesRepetidos(paros);
  const scope = enAlcance(), { start, end } = periodRange(services.getDashPeriod(), state.dashRefDate);
  const suyos = paros.filter(p => (state.selectedMachine ? p.evento.machine === state.selectedMachine : scope.has(p.evento.machine) || p.evento.machine === 'SIN ASIGNAR'));
  return posiblesRepetidos(enFechas(suyos, iso(start), iso(end)).map(x => x.paro));
}

const cuantos = ({ n, min }) => uno(n, 'paro puede', 'paros pueden') + ' estar ' + (n === 1 ? 'repetido' : 'repetidos') + ' (' + verHoras(min) + ')';

/** Aviso de Fallas y eventos. '' si no hay nada que revisar. */
export function avisoRepetidos() {
  const aqui = deMas(gruposRepetidos(false)), total = deMas(gruposRepetidos(true));
  if (!total.n) return '';
  return `<div class="notice" id="avisoRepetidos"><strong>${aqui.n ? cuantos(aqui) + '.' : 'En este periodo no hay paros que parezcan repetidos.'}</strong> ${total.n !== aqui.n ? 'En todo lo guardado: ' + total.n + ' (' + verHoras(total.min) + '). ' : ''}Mientras no lo decidas, cuentan todos.
    <div class="actions mt"><button class="btn" type="button" onclick="revisarRepetidos(${aqui.n ? 'false' : 'true'})">Revisar</button></div></div>`;
}

const POR_VEZ = 20;

/** Ventana para decidir grupo por grupo. todo: de todo lo guardado, no solo del área y periodo a la vista. */
export function revisarRepetidos(todo = false) {
  const grupos = gruposRepetidos(todo), total = gruposRepetidos(true), juntables = seguros(grupos), sobran = deMas(juntables);
  const buscar = claves => { const por = new Map(parosActuales().paros.map(p => [p.clave, p])), lista = claves.map(c => por.get(c)); return lista.every(Boolean) ? lista : null; };
  const repintar = () => { revisarRepetidos(todo); };
  abrirVentana('Paros que pueden estar repetidos', `<p class="muted" style="font-size:14px;margin:6px 0">${grupos.length ? esc(cuantos(deMas(grupos))) + (todo ? ', en todo lo guardado.' : ', en lo que estás viendo.') : 'No queda nada por revisar' + (todo ? '.' : ' en lo que estás viendo.')} Juntar no borra: el repetido deja de sumar y se puede separar desde la ventana del paro. Se queda el que trae kg u orden de trabajo; si son iguales también en eso, uno de ellos.</p>
    <div class="actions">${sobran.n ? `<button class="btn primary" type="button" id="repTodos">Juntar ${sobran.n === 1 ? 'el que es igual' : 'los ' + sobran.n + ' que son iguales'} en todo, con hora</button>` : ''}${todo || total.length === grupos.length ? '' : `<button class="btn" type="button" id="repVerTodo">Ver los de todo lo guardado (${deMas(total).n})</button>`}</div>
    ${grupos.slice(0, POR_VEZ).map((g, i) => `<div class="item mt" data-grupo="${i}"><strong>${esc(g.paros[0].evento.machine || 'SIN ASIGNAR')} · ${esc(verFecha(g.paros[0].evento.date))}</strong> <span class="badge ${g.tipo === 'igual' ? 'b-warn' : 'b-info'}">${g.tipo === 'igual' ? 'Iguales' : 'Parecidos'}</span>
      ${g.paros.map(p => (g.paros.length > 2 ? `<label style="display:flex;gap:8px;align-items:center;min-height:42px;font-size:13px;overflow-wrap:anywhere"><input type="checkbox" checked value="${escAttr(p.clave)}" style="width:20px;height:20px;flex:none">${esc(lineaDeParo(p))}</label>` : `<div style="font-size:13px;margin-top:6px;overflow-wrap:anywhere">${esc(lineaDeParo(p))}</div>`)).join('')}
      <div class="actions mt"><button class="btn" type="button" data-junta>Es el mismo: juntar</button><button class="btn" type="button" data-distintos>Son distintos</button></div></div>`).join('')}
    ${grupos.length > POR_VEZ ? `<p class="muted" style="font-size:13px">Se enseñan ${POR_VEZ} a la vez, de ${grupos.length}.</p>` : ''}`);
  el('repVerTodo')?.addEventListener('click', () => revisarRepetidos(true));
  el('repTodos')?.addEventListener('click', () => {
    if (!confirm('Se ' + (sobran.n === 1 ? 'va a juntar 1 paro' : 'van a juntar ' + sobran.n + ' paros') + ' con su repetido: misma fecha, máquina, hora, duración y texto. El total de paro baja ' + verHoras(sobran.min) + '.\n\nNo se borra nada: se pueden separar desde la ventana de cada paro. ¿Juntar?')) return;
    const hoy = seguros(gruposRepetidos(todo));
    if (deMas(hoy).n !== sobran.n) { repintar(); toast('Mientras veías la ventana llegaron cambios. Revisa otra vez.', 'err'); return; }
    hoy.forEach(g => juntarParos(state.db, g.paros));
    if (guardarParos(sobran.n === 1 ? '1 repetido juntado' : sobran.n + ' repetidos juntados')) repintar();
  });
  el('modalBody').querySelectorAll('[data-grupo]').forEach(caja => {
    const claves = grupos[caja.dataset.grupo].paros.map(p => p.clave), decidir = (elegidas, hacer, aviso) => {
      const paros = buscar(elegidas);
      if (!paros) { repintar(); toast('Mientras veías la ventana llegaron cambios. Revisa otra vez.', 'err'); return; }
      hacer(state.db, paros);
      if (guardarParos(aviso)) repintar();
    };
    caja.querySelector('[data-junta]').addEventListener('click', () => {
      const casillas = [...caja.querySelectorAll('input')], elegidas = casillas.length ? casillas.filter(c => c.checked).map(c => c.value) : claves;
      if (elegidas.length < 2) { toast('Marca por lo menos dos', 'err'); return; }
      decidir(elegidas, juntarParos, 'Juntados: cuentan una sola vez');
    });
    caja.querySelector('[data-distintos]').addEventListener('click', () => decidir(claves, sonDistintos, 'Quedan como paros distintos'));
  });
}
