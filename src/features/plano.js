/**
 * Plano de la planta, abierto desde Base de máquinas y Ficha de máquina. Lo dibuja plano/plano.js, el mismo archivo que en Informes.
 * Aquí se decide el color de cada máquina con los datos que la app ya tiene y se abre su ficha. Sin plano-datos.js no se ofrece.
 */
import { services } from '../core/services.js';

import { state } from '../core/state.js';

import { esc, escAttr } from '../core/format.js';

import { MACHINE_DB, PM_ITEMS } from '../domain/catalogo.js';

import { iso } from '../domain/machines.js';

import { estadoDelMes, preventivos } from '../domain/preventivos.js';

import { enFechas, esFalla } from '../domain/paros.js';

import { numerosDe, parosActuales, periodRange } from '../domain/production.js';

import { textoFallas } from '../domain/ver-numeros.js';

const el = id => document.getElementById(id);
const cuantos = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios);

/** Máquina de la Base de máquinas a la que apunta una caja del plano; undefined si se quitó o no existe. */
function filaDelPlano(id) {
  const fabrica = MACHINE_DB.find(m => m.id === id || m.antes.includes(id)), propio = fabrica?.id || id;
  return state.LIVE_MACHINE_DB.find(m => m.id === propio);
}

/** Lo que la app sabe de cada máquina en el periodo elegido: nombre -> {numeros, ots}. Las OT abiertas cuentan sin importar su fecha, como en la Ficha. */
function datosPorMaquina() {
  const periodo = services.getDashPeriod(), { start, end } = periodRange(periodo, state.dashRefDate), datos = new Map();
  const de = code => { if (!datos.has(code)) datos.set(code, { ots: 0 }); return datos.get(code); };
  new Set(enFechas(parosActuales().paros, iso(start), iso(end)).map(x => x.paro.evento.machine)).forEach(code => { if (code) de(code).numeros = numerosDe([code], periodo, state.dashRefDate); });
  (state.db.workOrders || []).forEach(x => { if (x.machine && x.status !== 'Cerrada') de(x.machine).ots++; });
  return datos;
}

/** El estado más grave gana: falla, luego por atender (también un preventivo no liberado), luego preventivo hecho. Sin dato no hay color. preventivo: cómo va en el mes, o undefined. */
function estadoDe(dato, preventivo) {
  const { numeros: n, ots = 0 } = dato || {}, fallas = n && n.fallas + n.vienen, otros = n && Object.keys(n.clases).reduce((a, c) => a + (esFalla(c, n.cuenta) ? 0 : n.clases[c].n), 0);
  if (fallas || ots) return { clase: 'falla', texto: [ots && cuantos(ots, 'OT abierta', 'OT abiertas'), fallas && textoFallas(n)].filter(Boolean).join(', ') };
  const sinLiberar = preventivo && !preventivo.hecho, dia = preventivo ? preventivo.registro.fecha.slice(8, 10) + '/' + preventivo.registro.fecha.slice(5, 7) : '';
  if (otros || sinLiberar) return { clase: 'aten', texto: [otros && cuantos(otros, 'evento', 'eventos'), sinLiberar && 'preventivo no liberado ' + dia].filter(Boolean).join(', ') };
  if (preventivo) return { clase: 'bien', texto: 'Preventivo ' + dia };
  return { clase: '', texto: 'sin datos' };
}

function decirDuda(nombre, duda, fila) {
  const punto = /[.!?]$/.test(duda) ? '' : '.';
  el('planoDuda').innerHTML = `<strong>${esc(nombre)}: por confirmar.</strong> ${esc(duda)}${punto}` + (fila ? ` <button type="button" class="btn" data-maquina="${escAttr(fila.code)}" onclick="abrirFichaDudosa(this)">Abrir la ficha de ${esc(fila.code)}</button>` : '');
  el('planoDuda').querySelector('button')?.focus();
}

/** Abre la ficha que ya existe, con esa máquina elegida. */
function abrirFicha(code) {
  cerrarPlano();
  services.fillFichaMachineSelect();
  const sel = el('fichaMachineSelect');
  sel.value = code;
  services.navigateToView('fichaMaquina');
  sel.focus();
}
export const abrirFichaDudosa = boton => abrirFicha(boton.dataset.maquina);

/** La persona tocó una máquina. Si algo de ella falta por confirmar se dice, y ella decide si abre la ficha. */
function tocar(id, duda) {
  const fila = filaDelPlano(id), nombre = fila?.code || id.slice(id.indexOf(':') + 1), falta = duda || fila?.porConfirmar;
  if (!fila) decirDuda(nombre, 'No está en la Base de máquinas de este equipo');
  else if (falta) decirDuda(nombre, falta, fila);
  else abrirFicha(fila.code);
}

function pintar() {
  const periodo = services.getDashPeriod(), { start, end } = periodRange(periodo, state.dashRefDate), mes = iso(state.dashRefDate).slice(0, 7);
  const nombreMes = new Date(+mes.slice(0, 4), +mes.slice(5) - 1, 1).toLocaleDateString('es-MX', { month: 'long' });
  const datos = datosPorMaquina(), hechos = estadoDelMes(preventivos(state.db.pmChecks), mes), estados = new Map();
  const estado = id => {
    if (!estados.has(id)) {
      const fila = filaDelPlano(id), cuenta = fila && PM_ITEMS.some(i => i.id === fila.id);
      estados.set(id, fila ? { ...estadoDe(datos.get(fila.code), cuenta ? hechos.get(fila.id) : undefined), code: fila.code } : { clase: '', texto: 'no está en la Base de máquinas' });
    }
    return estados.get(id);
  };
  el('planoPeriodo').textContent = { day: 'Día ', week: 'Semana del ', month: 'Mes del ' }[periodo] + iso(start) + (periodo === 'day' ? '' : ' al ' + iso(end)) + '. Se cambia en Periodo y Fecha ref. de la pantalla.';
  el('planoReglas').innerHTML = [
    ['falla', 'Falla', 'falla o correctivo en el periodo, u orden de trabajo (OT) abierta de cualquier fecha.'],
    ['aten', 'Por atender', `otro evento o paro en el periodo, o preventivo de ${nombreMes} no liberado, sin falla ni OT abierta.`],
    ['bien', 'Preventivo hecho', `preventivo de ${nombreMes} hecho, sin eventos en el periodo ni OT abierta. Es lo que cuenta el número de cada área.`],
    ['', 'Sin color', 'no hay datos. No quiere decir que esté bien.'],
  ].map(([clase, nombre, regla]) => `<li class="${clase}"><i></i><span><b>${nombre}:</b> ${esc(regla)}</span></li>`).join('');

  globalThis.dibujarPlano(el('planoDibujo'), { estado, alTocar: tocar });

  // Lo mismo con palabras: en toda la planta las cajas no llevan texto. Lo que no tiene caja se dice aparte y no se pinta en otra.
  const plano = globalThis.PLANO_DATOS, enPlano = [...new Set([...plano.bloques.map(b => b[5]), ...plano.sinLugar.map(m => m[0])].filter(Boolean))].map(estado);
  const dibujadas = new Set(enPlano.map(e => e.code)), fuera = [...datos].filter(([code]) => !dibujadas.has(code)).map(([code, dato]) => ({ code, texto: estadoDe(dato).texto }));
  const renglon = (titulo, lista) => (lista.length ? `<p><b>${titulo} (${lista.length}):</b> ${lista.map(e => esc(e.code + ', ' + e.texto)).join('; ')}.</p>` : '');
  const de = clase => enPlano.filter(e => e.code && e.clase === clase);
  el('planoLista').innerHTML = renglon('Falla', de('falla')) + renglon('Por atender', de('aten')) + renglon('Preventivo hecho', de('bien')) + `<p><b>Sin color:</b> ${de('').length}.</p>` + renglon('Con datos, pero no están en el plano', fuera);
}

export function abrirPlano() {
  if (!globalThis.dibujarPlano) return;
  services.revisarDia();
  el('planoDuda').innerHTML = '';
  el('planoVentana').showModal(); // antes de pintar: el dibujo mide el ancho de la ventana
  pintar();
}

export function cerrarPlano() { el('planoVentana').close(); }

/** Si llegan datos con el plano abierto, se vuelve a pintar. */
export function refrescarPlano() { if (el('planoVentana')?.open) pintar(); }

if (globalThis.dibujarPlano) {
  document.querySelectorAll('[data-plano]').forEach(b => { b.hidden = false; });
  el('planoDibujo').addEventListener('click', e => { if (e.target.closest('[data-area],[data-duda]')) el('planoDuda').innerHTML = ''; });
  el('planoVentana').addEventListener('keydown', e => e.stopPropagation()); // los atajos de la app (Ctrl+N, Ctrl+Z) no corren detrás
}
