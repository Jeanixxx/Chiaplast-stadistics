/** Módulo: features/lista-unica.js — avisos de la lista única en Base de máquinas: qué cambió en los totales, FLEJADORA sin precisar, choques y quitadas. */
import { services } from '../core/services.js';

import { state } from '../core/state.js';

import { CLAVE_AVISO, hayIndexedDB, recuperacion } from '../core/recuperacion.js';

import { COPIA_LISTA, conversion } from '../core/convertir.js';

import { descargarArchivo, esc, escAttr, argJs, save, toast } from '../core/ui.js';

import { MACHINE_DB, SIN_PRECISAR, nombreArea } from '../domain/catalogo.js';

import { numero } from '../domain/saneo.js';

import { CLAVE_CHOQUES } from '../data/cambio-tabla.js';

import { CLAVE_COPIA, CLAVE_RESUMEN } from '../data/conversion.js';

import { abrirBase, leerCopiaPrevia } from '../data/diario.js';

import { nombreDe } from '../data/limpieza.js';

import { COLECCIONES, conMarcas, horaDe, idDe, leer, poner } from '../data/registros.js';

const leerClave = (k, vacio) => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? vacio; } catch { return vacio; } };
const FLEJADORAS = MACHINE_DB.filter(m => m.tipo === 'flejadora');
const OTRAS = ['workOrders', 'history', 'pm', 'negligencia', 'dailyChecks', 'pmChecks', 'kanban', 'reminders', 'technicalNotes'];
const SITIO = { pm: 0, history: 2 };
const maquinaDe = (ruta, f) => (Array.isArray(f) ? f[SITIO[ruta]] : f?.machine);
const datosDe = (ruta, f) => (ruta === 'history' ? [f[0], f[3]] : ruta === 'pm' ? [f[3], f[1]] : [f.date || f.fecha || f.due || '', f.desc || f.fault || f.pieza || f.title || f.notes || '']);

/** Registros de una FLEJADORA que no se sabe cuál era. La orden y el historial de un paro van con él, no aparte. */
function sinPrecisarTodos() {
  const eventos = (state.db.events || []).filter(e => e.machine === SIN_PRECISAR), deParo = new Set(eventos.map(e => e.date + '\n' + e.desc));
  const filas = eventos.map(e => ({ ruta: 'events', id: idDe(e), fecha: e.date, texto: e.desc, minutos: numero(e.minutes) }));
  OTRAS.forEach(ruta => (leer(state.db, ruta) || []).forEach(f => {
    if (!f || maquinaDe(ruta, f) !== SIN_PRECISAR) return;
    const [fecha, texto] = datosDe(ruta, f);
    if ((ruta === 'workOrders' || ruta === 'history') && deParo.has(fecha + '\n' + texto)) return;
    filas.push({ ruta, id: idDe(f), fecha, texto, minutos: null });
  }));
  return filas;
}

function ponerMaquina(ruta, id, m) {
  const filas = leer(state.db, ruta) || [], i = filas.findIndex(f => idDe(f) === id);
  if (i < 0) return;
  const f = filas[i];
  if (Array.isArray(f)) { f[SITIO[ruta]] = m.code; return; }
  f.machine = m.code;
  if ('area' in f) f.area = m.area;
  if ('machineLabel' in f) f.machineLabel = nombreArea(m.area) + ' · ' + m.code;
}

/** La persona dice cuál FLEJADORA era: cambia el registro y, si es un paro, su orden y su renglón del historial. */
function precisarFlejadora(ruta, id, code) {
  const m = state.LIVE_MACHINE_DB.find(x => x.code === code), f = (leer(state.db, ruta) || []).find(x => idDe(x) === id);
  if (!m || !f) return;
  const [fecha, texto] = datosDe(ruta, f);
  ponerMaquina(ruta, id, m);
  if (ruta === 'events') ['workOrders', 'history'].forEach(otra => {
    const suya = (leer(state.db, otra) || []).find(x => maquinaDe(otra, x) === SIN_PRECISAR && datosDe(otra, x).join('\n') === [fecha, texto].join('\n'));
    if (suya) ponerMaquina(otra, idDe(suya), m);
  });
  // La versión anterior marcaba siempre la casilla de CAM: si es de ese mismo día, la marca se pasa a la que sí era.
  if (ruta === 'pmChecks' && m.id !== 'CAM:FLEJADORA') state.db.pmChecks.filter(x => x?._syncKind === 'pmBoard' && x.month === String(fecha).slice(0, 7) && x.board?.done?.['CAM:FLEJADORA']?.d === fecha).forEach(x => {
    const hechas = x.board.done;
    hechas[m.id] ||= hechas['CAM:FLEJADORA'];
    delete hechas['CAM:FLEJADORA'];
  });
  if (save()) toast('Quedó en ' + m.code);
  services.render();
}

export function precisarDesdeFila(boton) {
  const fila = boton.closest('[data-ruta]'), code = fila.querySelector('select').value;
  if (!code) { toast('Elige cuál era', 'err'); return; }
  precisarFlejadora(fila.dataset.ruta, fila.dataset.id, code);
}

/** Un registro como texto corto, para comparar las dos versiones de un choque. */
function resumir(r) {
  if (!r) return 'Borrado en este equipo';
  const partes = Array.isArray(r) ? r : Object.entries(r).filter(([k, v]) => !/^_|^id$|palabras_clave/.test(k) && v !== '' && v !== null && typeof v !== 'object').map(([k, v]) => k + ': ' + v);
  return partes.join(' · ').slice(0, 300);
}

/** cual: 'aqui' o 'nube'. Deja esa versión y quita el choque de la lista. */
export function resolverChoque(i, cual) {
  const choques = leerClave(CLAVE_CHOQUES, []), c = choques[i];
  if (!c) return;
  if (cual !== c.gana && COLECCIONES.includes(c.coleccion)) {
    const filas = leer(state.db, c.coleccion) || [], j = filas.findIndex(f => idDe(f) === c.id), otra = c[cual];
    if (otra === null) poner(state.db, c.coleccion, filas.filter(f => idDe(f) !== c.id));
    else if (j >= 0) filas[j] = conMarcas(otra, c.id, horaDe(filas[j]));
    else filas.push(conMarcas(otra, c.id, ''));
    if (!save()) return;
  }
  choques.splice(i, 1);
  try { if (choques.length) localStorage.setItem(CLAVE_CHOQUES, JSON.stringify(choques)); else localStorage.removeItem(CLAVE_CHOQUES); } catch {}
  services.render();
  toast(cual === 'aqui' ? 'Quedó lo de este equipo' : 'Quedó lo de la nube');
}

export function cerrarResumenLista() { try { localStorage.removeItem(CLAVE_RESUMEN); } catch {} services.renderAvisosLista(); }

let hayCopia = false;

/** La copia de los datos como estaban antes de la lista única. */
export async function bajarCopiaLista() {
  let texto = '';
  try { texto = localStorage.getItem(CLAVE_COPIA) || (hayIndexedDB() ? await leerCopiaPrevia(abrirBase(window.indexedDB, 30000), COPIA_LISTA) : ''); } catch (error) { console.error('[Lista única]', error); }
  if (!texto) { toast('No se encontró la copia', 'err'); return; }
  await descargarArchivo('Chiaplast_Statistics_antes_de_la_lista_unica.json', new Blob([texto], { type: 'application/json' }), 'Copia descargada');
}

export function renderAvisosLista() {
  const caja = document.getElementById('mdbAvisos');
  if (!caja) return;
  const h = min => (min / 60).toFixed(1) + ' h', resumen = leerClave(CLAVE_RESUMEN, null), dudosas = sinPrecisarTodos(), choques = leerClave(CLAVE_CHOQUES, []);
  const bajas = (state.db.catalogo || []).filter(c => c?.baja && (MACHINE_DB.some(m => m.id === c.id) || c.code));
  const opciones = state.LIVE_MACHINE_DB.filter(m => FLEJADORAS.some(f => f.id === m.id)).map(m => `<option value="${escAttr(m.code)}">${esc(nombreArea(m.area))} · ${esc(m.code)}</option>`).join('');
  const bajar = hayCopia ? '<button class="btn" type="button" onclick="bajarCopiaLista()">Bajar la copia de antes</button>' : '';
  caja.innerHTML = [
    resumen?.meses ? `<div class="success"><strong>La app ya usa la lista única de máquinas.</strong> Los totales de paro pueden subir: entran máquinas que antes quedaban fuera. No se cambió ningún minuto.
      <div style="overflow:auto"><table><thead><tr><th>Mes</th><th>Antes contaban</th><th>Ahora cuentan</th><th>Lo que entró</th></tr></thead><tbody>${resumen.meses.filter(m => m.antes !== m.ahora).map(m => `<tr><td>${esc(m.mes)}</td><td>${h(m.antes)}</td><td>${h(m.ahora)}</td><td>${esc(Object.entries(m.entran).map(([k, min]) => k + ' ' + h(min)).join(', '))}</td></tr>`).join('')}</tbody></table></div>
      <div class="actions mt">${bajar}<button class="btn" type="button" onclick="cerrarResumenLista()">Entendido</button></div></div>` : '',
    dudosas.length ? `<div class="notice"><strong>${dudosas.length} registro(s) de una FLEJADORA que no se sabe cuál era.</strong> Siguen contando en el total de la planta. Di cuál era si lo recuerdas; si no, se quedan así.
      ${dudosas.slice(0, 20).map(d => `<div class="item mt" data-ruta="${escAttr(d.ruta)}" data-id="${escAttr(d.id)}"><div style="font-size:12px">${esc([nombreDe(d.ruta), d.fecha, d.minutos === null ? '' : d.minutos + ' min', d.texto].filter(Boolean).join(' · '))}</div>
        <div class="actions mt"><select aria-label="Cuál era"><option value="">¿Cuál era?</option>${opciones}</select><button class="btn" type="button" onclick="precisarDesdeFila(this)">Guardar</button></div></div>`).join('')}${dudosas.length > 20 ? `<div class="muted mt" style="font-size:12px">Se enseñan 20 a la vez.</div>` : ''}</div>` : '',
    choques.length ? `<div class="notice"><strong>${choques.length} registro(s) que este equipo no había subido chocan con la nube.</strong> Queda el que se cambió más tarde. Si no es el correcto, elige el otro.
      ${choques.slice(0, 20).map((c, i) => `<div class="item mt"><strong>${esc(nombreDe(c.coleccion))}</strong><div style="font-size:12px">En este equipo: ${esc(resumir(c.aqui))}</div><div style="font-size:12px">En la nube: ${esc(resumir(c.nube))}</div>
        <div class="actions mt"><button class="btn${c.gana === 'aqui' ? ' primary' : ''}" type="button" onclick="resolverChoque(${i},'aqui')">${c.aqui ? 'Dejar lo de este equipo' : 'Borrarlo'}</button><button class="btn${c.gana === 'nube' ? ' primary' : ''}" type="button" onclick="resolverChoque(${i},'nube')">Dejar lo de la nube</button></div></div>`).join('')}</div>` : '',
    bajas.length ? `<div class="item"><span class="muted" style="font-size:12px">Quitadas de la lista:</span> ${bajas.map(c => `<button class="btn" type="button" onclick="regresarMaquinaDB(${argJs(c.id)})">Regresar ${esc(c.code)}</button>`).join(' ')}</div>` : '',
    bajar && !resumen ? `<div class="actions mt">${bajar}</div>` : '',
  ].join('');
}

Object.assign(services, { renderAvisosLista });

/** Al abrir: qué pasó con la conversión y si hay copia de antes. */
export async function iniciarListaUnica() {
  if (conversion === 'fallo') toast('No se pudo poner la lista nueva de máquinas en tus datos. No se cambió nada; se intenta otra vez al volver a abrir.', 'err');
  if (conversion === 'hecha') {
    const r = leerClave(CLAVE_RESUMEN, null);
    let otro = null;
    try { otro = sessionStorage.getItem(CLAVE_AVISO); } catch {}
    if (!otro) toast(r ? 'Lista única de máquinas lista. Ve qué cambió en Base de máquinas.' : 'Lista única de máquinas lista');
  }
  await recuperacion.revisada;
  try { hayCopia = !!localStorage.getItem(CLAVE_COPIA) || (hayIndexedDB() && !!await leerCopiaPrevia(abrirBase(window.indexedDB, 10000), COPIA_LISTA + '_fecha')); } catch {}
  if (hayCopia) renderAvisosLista();
}
