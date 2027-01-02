/** Módulo: features/lista-unica.js — avisos de la lista única en Base de máquinas: qué cambió en los totales, FLEJADORA sin precisar, choques y quitadas. */
import { services } from '../core/services.js';

import { state } from '../core/state.js';

import { CLAVE_AVISO, hayIndexedDB, recuperacion } from '../core/recuperacion.js';

import { cerrados, estaCerrado } from '../core/cerrados.js';

import { COPIA_LISTA, conversion } from '../core/convertir.js';

import { descargarArchivo, esc, escAttr, argJs, save, toast } from '../core/ui.js';

import { MACHINE_DB, SIN_PRECISAR, deFabrica, enEspera, kgDe, nombreArea } from '../domain/catalogo.js';

import { guardarEnLista } from '../domain/machines.js';

import { corregirParo } from '../domain/paros.js';

import { parosActuales } from '../domain/production.js';

import { verHoras } from '../domain/ver-numeros.js';

import { buscarParo, guardarParos } from './paros.js';

import { CLAVE_CHOQUES } from '../data/cambio-tabla.js';

import { CLAVE_COPIA, CLAVE_RESUMEN } from '../data/conversion.js';

import { abrirBase, leerCopiaPrevia } from '../data/diario.js';

import { nombreDe } from '../data/limpieza.js';

import { quitarTipos } from '../data/respaldo.js';

import { delDia, preventivos, quitar } from '../domain/preventivos.js';

import { COLECCIONES, conMarcas, conRol, horaDe, idDe, leer, poner, sinRol } from '../data/registros.js';

const leerClave = (k, vacio) => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? vacio; } catch { return vacio; } };
const FLEJADORAS = MACHINE_DB.filter(m => m.tipo === 'flejadora');
const OTRAS = ['workOrders', 'history', 'pm', 'negligencia', 'dailyChecks', 'pmChecks', 'kanban', 'reminders', 'technicalNotes'];
const SITIO = { pm: 0, history: 2 };
const maquinaDe = (ruta, f) => (Array.isArray(f) ? f[SITIO[ruta]] : f?.machine);
const datosDe = (ruta, f) => (ruta === 'history' ? [f[0], f[3]] : ruta === 'pm' ? [f[3], f[1]] : [f.date || f.fecha || f.due || '', f.desc || f.fault || f.pieza || f.title || f.notes || '']);

/** Registros de una FLEJADORA que no se sabe cuál era. La orden y el historial de un paro van con él, no aparte. */
function sinPrecisarTodos() {
  const { paros } = parosActuales(), deParo = new Set(paros.flatMap(p => [p, ...p.repetidos]).flatMap(p => [...p.ordenes, ...p.renglones]));
  const filas = paros.filter(p => p.evento.machine === SIN_PRECISAR).map(p => ({ ruta: 'events', id: p.clave, fecha: p.evento.date, texto: p.evento.desc, minutos: Math.round(p.minutos * 100) / 100 }));
  OTRAS.filter(ruta => !estaCerrado(ruta)).forEach(ruta => (leer(state.db, ruta) || []).forEach(f => {
    if (!f || maquinaDe(ruta, f) !== SIN_PRECISAR || deParo.has(f)) return;
    const [fecha, texto] = datosDe(ruta, f);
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

/** La persona dice cuál FLEJADORA era: cambia el registro y, si es un paro (id: su clave), su orden y su renglón del historial. */
function precisarFlejadora(ruta, id, code) {
  const paro = ruta === 'events' && buscarParo(id);
  if (paro) {
    corregirParo(state.db, paro, { machine: code }, new Date().toISOString());
    guardarParos('Quedó en ' + code);
    return;
  }
  const m = state.LIVE_MACHINE_DB.find(x => x.code === code), f = (leer(state.db, ruta) || []).find(x => idDe(x) === id);
  if (!m || !f) return;
  const [fecha] = datosDe(ruta, f);
  ponerMaquina(ruta, id, m);
  // La versión anterior marcaba siempre la casilla de CAM: si es de ese mismo día, se quita. La que sí era cuenta por su propio registro.
  if (ruta === 'pmChecks' && m.id !== 'CAM:FLEJADORA') {
    const marca = delDia(preventivos(state.db.pmChecks), fecha).get('CAM:FLEJADORA')?.find(r => r.origen === 'tablero');
    if (marca) state.db.pmChecks = quitar(state.db.pmChecks, marca, state.LIVE_MACHINE_DB);
  }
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
  const partes = Array.isArray(r) ? r : Object.entries(sinRol(r)).filter(([k, v]) => !/^_|^id$|palabras_clave/.test(k) && v !== '' && v !== null && typeof v !== 'object').map(([k, v]) => k + ': ' + v);
  return partes.join(' · ').slice(0, 300);
}

/** cual: 'aqui' o 'nube'. Deja esa versión y quita el choque de la lista. */
export function resolverChoque(i, cual) {
  const choques = leerClave(CLAVE_CHOQUES, []), c = choques[i];
  if (!c || estaCerrado(c.coleccion)) return;
  if (cual !== c.gana && COLECCIONES.includes(c.coleccion)) {
    const filas = leer(state.db, c.coleccion) || [], j = filas.findIndex(f => idDe(f) === c.id), otra = c[cual];
    if (otra === null) poner(state.db, c.coleccion, filas.filter(f => idDe(f) !== c.id));
    else if (j >= 0) { const queda = conMarcas(otra, c.id, horaDe(filas[j])); filas[j] = c.coleccion === 'meal.employees' ? conRol(queda, filas[j]) : queda; }
    else filas.push(conMarcas(otra, c.id, ''));
    if (!save()) return;
  }
  choques.splice(i, 1);
  try { if (choques.length) localStorage.setItem(CLAVE_CHOQUES, JSON.stringify(choques)); else localStorage.removeItem(CLAVE_CHOQUES); } catch {}
  services.render();
  toast(cual === 'aqui' ? 'Quedó lo de este equipo' : 'Quedó lo de la nube');
}

export function cerrarResumenLista() { try { localStorage.removeItem(CLAVE_RESUMEN); } catch {} services.renderAvisosLista(); }

// ---------- Máquinas de la lista que se editó aquí con la versión anterior, sin confirmar ----------

const sinConfirmar = () => (state.db.catalogo || []).filter(enEspera);
const kilos = kg => (kgDe(kg) === null ? 'sin dato' : kgDe(kg).toLocaleString('es-MX'));

/** Qué dice este equipo distinto de la nube o, si ahí no hay nada de esa máquina, de la lista de fábrica. */
function enQueDifiere(c) {
  const fabrica = deFabrica(c.id), otra = c._enNube || (fabrica && { ...fabrica, kg: fabrica.dailyKg }), donde = c._enNube ? 'en la nube' : 'en la lista';
  if (c.baja) return 'Quitada' + (c._enNube ? ' (en la nube sigue: ' + nombreArea(otra.area) + ', kg por día: ' + kilos(otra.kg) + ')' : '');
  if (!otra) return 'Agregada en ' + nombreArea(c.area) + ', kg por día: ' + kilos(c.kg);
  if (otra.baja) return 'Está en este equipo (' + nombreArea(c.area) + ', kg por día: ' + kilos(c.kg) + ') y quitada ' + donde;
  return [
    kgDe(c.kg) !== kgDe(otra.kg) ? 'Kg por día: ' + kilos(c.kg) + ' (' + donde + ': ' + kilos(otra.kg) + ')' : '',
    c.area !== otra.area ? 'Área: ' + nombreArea(c.area) + ' (' + donde + ': ' + nombreArea(otra.area) + ')' : '',
    c.code !== otra.code ? 'Nombre: ' + c.code + ' (' + donde + ': ' + otra.code + ')' : '',
  ].filter(Boolean).join('. ') || 'Igual que ' + donde;
}
const comoCambio = c => ({ id: c.id, area: c.area, code: c.code, dailyKg: c.kg, baja: !!c.baja });

/** Comparte las que no chocan con la nube. Las que sí se deciden una por una. */
export function compartirLista() {
  const van = sinConfirmar().filter(c => !c._enNube), quitadas = van.filter(c => c.baja), otras = van.filter(c => !c.baja), nombres = l => l.map(c => c.code).join(', ');
  if (!van.length) return;
  if (!confirm('Estos cambios van a llegar a todos los equipos.\n' + (quitadas.length ? '\nSe quitan de la lista: ' + nombres(quitadas) + '.\n' : '') + (otras.length ? '\nSe agregan o cambian: ' + nombres(otras) + '.\n' : '') + '\n¿Compartir?')) return;
  const bien = guardarEnLista(van.map(comoCambio));
  services.render();
  services.renderAvisosLista();
  if (bien) toast('Listo: se comparten al sincronizar');
}

/** cual: 'aqui' comparte lo de este equipo; 'otra' deja lo de la nube o lo de la lista. */
export function decidirMaquina(id, cual) {
  const c = sinConfirmar().find(x => x.id === id);
  if (!c) return;
  const bien = cual === 'aqui' ? guardarEnLista([comoCambio(c)]) : c._enNube ? guardarEnLista([comoCambio({ ...c._enNube, id })]) : guardarEnLista([], [id]);
  services.render();
  services.renderAvisosLista();
  if (bien) toast(c.code + (cual === 'aqui' ? ': se comparte lo de este equipo' : c._enNube ? ': quedó lo de la nube' : ': quedó como en la lista'));
}

function avisoSinConfirmar() {
  const filas = sinConfirmar(), solas = filas.filter(c => !c._enNube).length, chocan = filas.length - solas;
  if (!filas.length) return '';
  return `<div class="notice" id="mdbSinConfirmar"><strong>${filas.length} máquina(s) de este equipo no están igual que en la lista de todos.</strong> Vienen de la lista que se editó aquí con la versión anterior. En este equipo siguen valiendo; los demás no las reciben hasta que las confirmes.${chocan ? ' <strong>' + chocan + ' no coinciden con lo que ya hay en la nube: di cuál vale.</strong>' : ''}
      <div style="overflow:auto;max-height:360px"><table><thead><tr><th>Máquina</th><th>Qué cambia</th><th>¿Cuál vale?</th></tr></thead><tbody>${[...filas].sort((a, b) => Number(!!b._enNube) - Number(!!a._enNube)).map(c => `<tr data-maquina="${escAttr(c.id)}"><td><strong>${esc(c.code)}</strong></td><td>${esc(enQueDifiere(c))}</td>
        <td><div class="actions"><button class="btn" type="button" onclick="decidirMaquina(${argJs(c.id)},'aqui')">La de este equipo</button><button class="btn" type="button" onclick="decidirMaquina(${argJs(c.id)},'otra')">${c._enNube ? 'La de la nube' : deFabrica(c.id) ? 'La de la lista' : 'Quitarla de aquí'}</button></div></td></tr>`).join('')}</tbody></table></div>
      ${solas ? `<div class="actions mt"><button class="btn primary" type="button" onclick="compartirLista()">Confirmar y compartir ${solas === 1 ? 'la que no choca' : 'las ' + solas}${chocan && solas !== 1 ? ' que no chocan' : ''}</button></div>` : ''}</div>`;
}

let hayCopia = false;

/** La copia de los datos como estaban antes de la lista única. */
export async function bajarCopiaLista() {
  let texto = '';
  try { texto = localStorage.getItem(CLAVE_COPIA) || (hayIndexedDB() ? await leerCopiaPrevia(abrirBase(window.indexedDB, 30000), COPIA_LISTA) : ''); } catch (error) { console.error('[Lista única]', error); }
  if (!texto) { toast('No se encontró la copia', 'err'); return; }
  if (cerrados().length) texto = quitarTipos(JSON.parse(texto), cerrados());
  await descargarArchivo('Chiaplast_Statistics_antes_de_la_lista_unica.json', new Blob([texto], { type: 'application/json' }), 'Copia descargada');
}

export function renderAvisosLista() {
  const caja = document.getElementById('mdbAvisos');
  if (!caja) return;
  const resumen = leerClave(CLAVE_RESUMEN, null), dudosas = sinPrecisarTodos(), choques = leerClave(CLAVE_CHOQUES, []).map((c, i) => ({ ...c, i })).filter(c => !estaCerrado(c.coleccion));
  const bajas = (state.db.catalogo || []).filter(c => c?.baja && !enEspera(c) && (MACHINE_DB.some(m => m.id === c.id) || c.code));
  const opciones = state.LIVE_MACHINE_DB.filter(m => FLEJADORAS.some(f => f.id === m.id)).map(m => `<option value="${escAttr(m.code)}">${esc(nombreArea(m.area))} · ${esc(m.code)}</option>`).join('');
  const bajar = hayCopia ? '<button class="btn" type="button" onclick="bajarCopiaLista()">Bajar la copia de antes</button>' : '';
  caja.innerHTML = [
    resumen?.meses ? `<div class="success"><strong>La app ya usa la lista única de máquinas.</strong> Los totales de paro pueden subir: entran máquinas que antes quedaban fuera. No se cambió ningún minuto.
      <div style="overflow:auto"><table><thead><tr><th>Mes</th><th>Antes contaban</th><th>Ahora cuentan</th><th>Lo que entró</th></tr></thead><tbody>${resumen.meses.filter(m => m.antes !== m.ahora).map(m => `<tr><td>${esc(m.mes)}</td><td>${verHoras(m.antes)}</td><td>${verHoras(m.ahora)}</td><td>${esc(Object.entries(m.entran).map(([k, min]) => k + ' ' + verHoras(min)).join(', '))}</td></tr>`).join('')}</tbody></table></div>
      <div class="actions mt">${bajar}<button class="btn" type="button" onclick="cerrarResumenLista()">Entendido</button></div></div>` : '',
    avisoSinConfirmar(),
    dudosas.length ? `<div class="notice"><strong>${dudosas.length} registro(s) de una FLEJADORA que no se sabe cuál era.</strong> Siguen contando en el total de la planta. Di cuál era si lo recuerdas; si no, se quedan así.
      ${dudosas.slice(0, 20).map(d => `<div class="item mt" data-ruta="${escAttr(d.ruta)}" data-id="${escAttr(d.id)}"><div style="font-size:13px">${esc([nombreDe(d.ruta), d.fecha, d.minutos === null ? '' : d.minutos + ' min', d.texto].filter(Boolean).join(' · '))}</div>
        <div class="actions mt"><select aria-label="Cuál era"><option value="">¿Cuál era?</option>${opciones}</select><button class="btn" type="button" onclick="precisarDesdeFila(this)">Guardar</button></div></div>`).join('')}${dudosas.length > 20 ? `<div class="muted mt" style="font-size:13px">Se enseñan 20 a la vez.</div>` : ''}</div>` : '',
    choques.length ? `<div class="notice"><strong>${choques.length} registro(s) que este equipo no había subido chocan con la nube.</strong> Queda el que se cambió más tarde. Si no es el correcto, elige el otro.
      ${choques.slice(0, 20).map(c => `<div class="item mt"><strong>${esc(nombreDe(c.coleccion))}</strong><div style="font-size:13px">En este equipo: ${esc(resumir(c.aqui))}</div><div style="font-size:13px">En la nube: ${esc(resumir(c.nube))}</div>
        <div class="actions mt"><button class="btn${c.gana === 'aqui' ? ' primary' : ''}" type="button" onclick="resolverChoque(${c.i},'aqui')">${c.aqui ? 'Dejar lo de este equipo' : 'Borrarlo'}</button><button class="btn${c.gana === 'nube' ? ' primary' : ''}" type="button" onclick="resolverChoque(${c.i},'nube')">Dejar lo de la nube</button></div></div>`).join('')}</div>` : '',
    bajas.length ? `<div class="item"><span class="muted" style="font-size:13px">Quitadas de la lista:</span> ${bajas.map(c => `<button class="btn" type="button" onclick="regresarMaquinaDB(${argJs(c.id)})">Regresar ${esc(c.code)}</button>`).join(' ')}</div>` : '',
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
    if (!otro) toast(r || sinConfirmar().length ? 'Lista única de máquinas lista. Ve qué cambió en Base de máquinas.' : 'Lista única de máquinas lista');
  }
  await recuperacion.revisada;
  try { hayCopia = !!localStorage.getItem(CLAVE_COPIA) || (hayIndexedDB() && !!await leerCopiaPrevia(abrirBase(window.indexedDB, 10000), COPIA_LISTA + '_fecha')); } catch {}
  if (hayCopia) renderAvisosLista();
}
