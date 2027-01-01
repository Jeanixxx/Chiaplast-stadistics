/** Módulo: views/tablets.js — tarjeta «Tablets» (Preventivo y Chequeo diario) y recorridos del día. Lo que llega de una tablet es texto de otra app: todo se escapa. */
import { services } from '../core/services.js';

import { state } from '../core/state.js';

import { esc } from '../core/ui.js';

import { hayIndexedDB } from '../core/recuperacion.js';

import { guardarDia, leerDia } from '../data/dias-vistos.js';

import { iso, parseLocalDate } from '../domain/dates.js';

import { acomodarDia, comoRecibe, comoVa, cuandoFue, esFalla } from '../domain/tablets.js';

import { fechaCorta } from './preventivo-detalle.js';

const el = id => document.getElementById(id);
const aviso = (texto, clase = 'notice') => `<div class="${clase}">${texto}</div>`;
/** Solo vuelve a pintar lo que cambió: no quita el foco de donde está la persona. */
const pintado = new WeakMap();
function poner(caja, html) { if (pintado.get(caja) !== html) { caja.innerHTML = html; pintado.set(caja, html); } }
const cuantos = (n, uno, varios) => n.toLocaleString('es-MX') + ' ' + (n === 1 ? uno : varios);

// ---------- Tarjeta «Tablets» ----------

const SIN_LISTA = {
  cargando: 'Revisando si hay tablets conectadas…',
  sinNube: 'Esta versión de prueba no está conectada a ninguna nube. El archivo de Informes sigue sirviendo.',
  sinSesion: 'Entra con tu cuenta para ver las tablets.',
  sinPermiso: 'Tu cuenta no tiene permiso para ver las tablets. El archivo de Informes sigue sirviendo.',
  sinRed: 'Sin internet: no se sabe cómo van las tablets.',
  error: 'No se pudo revisar cómo van las tablets. Se vuelve a intentar en la siguiente sincronización.',
};
const NINGUNA = 'Todavía no hay tablets conectadas. Los preventivos se siguen trayendo con el archivo de Informes.';

function tarjeta(t) {
  const notas = [];
  if (t.nuevos) notas.push(aviso(`${cuantos(t.nuevos, 'preventivo llegó', 'preventivos llegaron')} de una versión más nueva de Informes y no se ${t.nuevos === 1 ? 'puede' : 'pueden'} leer todavía. Actualiza Statistics: entran solos después.`));
  if (t.danados?.length) {
    const folios = t.danados.map(d => d[2]).filter(Boolean);
    notas.push(aviso(`${cuantos(t.danados.length, 'preventivo llegó dañado y no se guardó', 'preventivos llegaron dañados y no se guardaron')}${folios.length ? ': ' + esc(folios.slice(0, 3).join(', ')) + (folios.length > 3 ? '…' : '') : ''}. Corrígelo en Informes con el mismo folio, o trae su archivo.`));
  }
  if (t.omitidos) notas.push(aviso(`${cuantos(t.omitidos, 'preventivo se quitó', 'preventivos se quitaron')} antes con Deshacer y no regresa${t.omitidos === 1 ? '' : 'n'} solo${t.omitidos === 1 ? '' : 's'}. Para ponerlo otra vez, trae el archivo de Informes.`));
  if (t.pendientesNuevos) notas.push(aviso(`${cuantos(t.pendientesNuevos, 'pendiente llegó', 'pendientes llegaron')} de una versión más nueva de Informes. Actualiza Statistics: ${t.pendientesNuevos === 1 ? 'entra solo' : 'entran solos'} después.`));
  if (t.pendientesDanados) notas.push(aviso(`${cuantos(t.pendientesDanados, 'cambio de Kanban o Recordatorios llegó dañado y no se guardó', 'cambios de Kanban o Recordatorios llegaron dañados y no se guardaron')}. Revisa en la tablet que estén como los dejaron.`));
  const filas = (t.filas || []).map(x => {
    const v = comoVa(x);
    return `<div class="item tablet"><div class="flex"><strong>${esc(x.nombre)}</strong><span class="badge ${v.clase}">${esc(v.estado)}</span></div><div class="muted">${[v.senal, x.activa === false ? '' : v.faltan ? 'dijo que le faltan ' + v.faltan + ' por enviar' : x.visto_en ? (t.conPendientes ? 'nada por enviar' : 'sin pendientes') : '', t.conPendientes ? comoRecibe(x) : '', x.version ? 'Informes ' + esc(x.version) : ''].filter(Boolean).join(' · ')}</div></div>`;
  }).join('');
  const vieja = t.estado === 'sinRed' && t.leido ? aviso('Sin internet. Así estaban ' + esc(cuandoFue(t.leido)) + '.') : '';
  return `<div class="section-title">Tablets</div>${vieja}${filas ? `<div class="item-list mt">${filas}</div>` : `<p class="muted">${esc(SIN_LISTA[t.estado] || NINGUNA)}</p>`}${notas.join('')}`;
}

function pintarTarjetas() {
  const html = tarjeta(services.tablets.estado());
  document.querySelectorAll('[data-tablets]').forEach(caja => poner(caja, html));
}

// ---------- Recorridos del día ----------

const FRESCO = 60 * 1000;
let elegido = '';  // '' = hoy
let hoja = { dia: '', estado: '', filas: [], visto: 0, pedido: 0, cargando: false };
let recorridos = []; // los que están a la vista, para abrir uno

const hoy = () => iso(new Date());
const dia = () => elegido || hoy();
const nombreDia = d => (d === hoy() ? 'Hoy, ' : d === correr(hoy(), -1) ? 'Ayer, ' : '') + parseLocalDate(d).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', ...(d.slice(0, 4) === hoy().slice(0, 4) ? {} : { year: 'numeric' }) });
function correr(d, cuanto) { const f = parseLocalDate(d); f.setDate(f.getDate() + cuanto); return iso(f); }
const aLaVista = () => state.currentView === 'mtDaily';

/** Trae de la nube el día que se está viendo. Sin internet, enseña lo último que se vio de ese día en este equipo. */
async function cargar() {
  const d = dia(), pedido = hoja.pedido + 1, mismo = hoja.dia === d;
  hoja = { dia: d, estado: mismo ? hoja.estado : '', filas: mismo ? hoja.filas : [], visto: mismo ? hoja.visto : 0, pedido, cargando: true };
  pintarRecorridos();
  const nube = services.tablets.nube(), { estado, filas } = await services.tablets.recorridos(d).catch(() => ({ estado: 'error', filas: [] }));
  if (hoja.pedido !== pedido) return; // mientras tanto se eligió otro día
  let queda = { estado, filas, visto: Date.now() };
  if (estado !== 'ok' && hayIndexedDB()) {
    const copia = ['sinRed', 'error'].includes(estado) ? await leerDia(window.indexedDB, nube, d).catch(() => null) : null;
    if (hoja.pedido !== pedido) return;
    queda = copia ? { estado, filas: copia.filas, visto: copia.visto } : { estado, filas: [], visto: 0 };
  }
  hoja = { ...hoja, ...queda, cargando: false, leido: Date.now() };
  pintarRecorridos();
  if (estado === 'ok' && hayIndexedDB()) guardarDia(window.indexedDB, nube, d, filas).catch(error => console.warn('[Recorridos] No se guardó el día para verlo sin internet:', error));
}

const SIN_DIA = {
  sinNube: 'Esta versión de prueba no está conectada a ninguna nube.',
  sinSesion: 'Entra con tu cuenta para ver los recorridos.',
  sinBuzon: 'Todavía no hay tablets conectadas. Cuando lo estén, sus recorridos se ven aquí.',
  sinPermiso: 'Tu cuenta no tiene permiso para ver los recorridos.',
  sinRed: 'Sin internet, y este día no se había visto en este equipo.',
  error: 'No se pudieron leer los recorridos. Toca «Actualizar» para intentarlo otra vez.',
};

const insignia = n => (n ? `<span class="badge b-bad">${cuantos(n, 'falla', 'fallas')}</span>` : '<span class="badge b-ok">Sin fallas</span>');

function cuerpo() {
  const { estado, filas, visto, cargando } = hoja;
  if (!visto) return cargando || !estado ? '<p class="muted" role="status">Leyendo los recorridos…</p>' : SIN_DIA[estado] ? `<p class="muted">${SIN_DIA[estado]}</p>` : '';
  const d = acomodarDia(filas, state.LIVE_MACHINE_DB, state.AREA_ORDER), notas = [];
  if (!cargando && estado !== 'ok') notas.push(aviso((estado === 'sinRed' ? 'Sin internet' : 'No se pudo leer la nube') + '. Esto se vio ' + esc(cuandoFue(visto)) + ' en este equipo.'));
  if (d.nuevos) notas.push(aviso(cuantos(d.nuevos, 'máquina llegó', 'máquinas llegaron') + ' de una versión más nueva de Informes. Actualiza Statistics para verlas.'));
  if (d.danados) notas.push(aviso(cuantos(d.danados, 'máquina llegó dañada y no se puede leer.', 'máquinas llegaron dañadas y no se pueden leer.')));
  recorridos = d.areas.flatMap(a => a.recorridos);
  if (!recorridos.length) return notas.join('') + (filas.length ? '' : `<p class="muted">${hoja.dia === hoy() ? 'Hoy todavía no llega ningún recorrido.' : 'Ese día no llegó ningún recorrido.'}</p>`);
  let i = 0;
  return notas.join('') + `<p id="recResumen"><strong>${cuantos(d.maquinas, 'máquina revisada', 'máquinas revisadas')}</strong>, ${d.conFalla ? cuantos(d.conFalla, 'con falla', 'con fallas') : 'ninguna con falla'}, en ${cuantos(d.folios, 'recorrido', 'recorridos')}.</p>`
    + d.areas.map(a => `<section class="rec-area"><h3>${esc(a.area)} <span class="muted">${a.recorridos.length.toLocaleString('es-MX')}</span></h3><div class="rec-lista">${a.recorridos.map(r => `<button type="button" class="rec-fila" data-recorrido="${i++}"><strong>${esc(r.maquina)}</strong>${insignia(r.fallas)}<span>${esc([r.hora, r.estado, r.reporto || 'Sin dato de quién'].filter(Boolean).join(' · '))}</span></button>`).join('')}</div></section>`).join('');
}

function pintarRecorridos() {
  if (!el('recCuerpo')) return;
  const d = dia();
  poner(el('recDia'), esc(nombreDia(d).replace(/^./, c => c.toUpperCase())));
  if (document.activeElement !== el('recFecha')) el('recFecha').value = d;
  el('recSiguiente').disabled = d >= hoy();
  el('recActualizar').disabled = hoja.cargando;
  el('recActualizar').textContent = hoja.cargando ? 'Leyendo…' : 'Actualizar';
  poner(el('recCuerpo'), cuerpo());
}

/** Con la fecha se puede ir a cualquier día, también a uno futuro: ahí queda lo de una tablet con la fecha adelantada. */
function elegirDia(d) { elegido = d === hoy() ? '' : d; cargar(); }

/** Una máquina del recorrido, con sus renglones por sección. */
function abrir(r) {
  const datos = [['Fecha', fechaCorta(r.fecha) + (r.hora ? ' ' + r.hora : '')], ['Área', r.area], ['Estado', r.estado], ['Quién lo hizo', r.reporto], ['Folio', r.folio + (r.de > 1 && r.lugar ? ', máquina ' + r.lugar + ' de ' + r.de : '')], ['Observaciones', r.observaciones]];
  const secciones = [];
  r.filas.forEach(f => { if (f.titulo || !secciones.length) secciones.push({ titulo: f.titulo ? f.campo || f.valor : '', filas: [] }); if (!f.titulo) secciones[secciones.length - 1].filas.push(f); });
  el('modalTitle').textContent = r.maquina;
  el('modalBody').innerHTML = `<section class="pv-registro">${insignia(r.fallas)}<dl class="pv-datos">${datos.map(([n, v]) => `<div><dt>${n}</dt><dd>${v ? esc(v) : '<span class="muted">Sin dato</span>'}</dd></div>`).join('')}</dl>
    ${secciones.filter(s => s.titulo || s.filas.length).map(s => `<div class="rec-seccion">${s.titulo ? `<h3>${esc(s.titulo)}</h3>` : ''}<dl class="pv-datos">${s.filas.map(f => `<div><dt>${esc(f.campo)}</dt><dd>${esFalla(f.valor) ? `<span class="badge b-bad">${esc(f.valor)}</span>` : f.valor ? esc(f.valor) : '<span class="muted">Sin dato</span>'}</dd></div>`).join('')}</dl></div>`).join('') || '<p class="muted">Este recorrido llegó sin renglones.</p>'}
    <p class="muted">Las fotos se quedan en la tablet.</p></section>`;
  document.querySelector('#modal .modal-box').onkeydown = null;
  el('modal').classList.add('open');
}

// ---------- Dónde va ----------

/** Lo que se agrega a «Preventivo» y a «Chequeo diario». */
export const CAJA_TABLETS = '<div class="card mt" data-tablets></div>';
export const CAJA_RECORRIDOS = `<div class="card mt" id="recorridos"><div class="section-title">Recorridos de las tablets</div>
  <div class="rec-barra"><button class="btn" type="button" id="recAnterior" aria-label="Día anterior">‹</button><strong id="recDia" aria-live="polite"></strong><button class="btn" type="button" id="recSiguiente" aria-label="Día siguiente">›</button><input type="date" id="recFecha" aria-label="Ir a un día"><button class="btn" type="button" id="recActualizar">Actualizar</button></div><div id="recCuerpo"></div></div>`;

/** Al pintar «Preventivo» o «Chequeo diario». El día se lee de la nube al abrirlo y al volver después de un rato, no en cada pintada. */
export function pintarTablets() {
  pintarTarjetas();
  if (!aLaVista() || !el('recCuerpo')) return;
  const cambio = services.tablets.estado().estado !== 'sinSesion' && hoja.estado === 'sinSesion';
  if (!hoja.cargando && (hoja.dia !== dia() || cambio || Date.now() - (hoja.leido || 0) > FRESCO)) cargar(); else pintarRecorridos();
}

let porLlegar = null;
services.pintarTablets = fecha => {
  if (!fecha) { services.pintarLlegadas(); if (aLaVista() || state.currentView === 'mtPreventive') pintarTablets(); else pintarTarjetas(); return; }
  if (!aLaVista() || fecha !== dia()) return;
  clearTimeout(porLlegar); // un recorrido llega máquina por máquina: se lee una vez
  porLlegar = setTimeout(cargar, 1500);
};

document.addEventListener('click', e => {
  const b = e.target.closest?.('#recorridos button');
  if (!b) return;
  if (b.dataset.recorrido) { const r = recorridos[Number(b.dataset.recorrido)]; if (r) abrir(r); return; }
  ({ recAnterior: () => elegirDia(correr(dia(), -1)), recSiguiente: () => elegirDia(correr(dia(), 1)), recActualizar: cargar })[b.id]?.();
});

document.addEventListener('change', e => { if (e.target.id === 'recFecha' && /^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) elegirDia(e.target.value); });
