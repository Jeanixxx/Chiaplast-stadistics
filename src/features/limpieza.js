/** Módulo: features/limpieza.js — «Limpiar duplicados» en Base de máquinas: ensayar, revisar dudosos y pasar a la tabla nueva. */
import { services } from '../core/services.js';

import { CERRABLES, alCambiarCerrados } from '../core/cerrados.js';

import { descargarArchivo, esc, toast } from '../core/ui.js';

import { iso } from '../domain/dates.js';

import { comprobar, ensayar, nombreDe, reporteDeEnsayo } from '../data/limpieza.js';

import { canon } from '../data/registros.js';

import { enEspera } from '../domain/catalogo.js';

import { verHoras } from '../domain/ver-numeros.js';

import { state } from '../core/state.js';

/** Respuestas a los dudosos: se guardan en este equipo para poder seguir otro día. */
const CLAVE = 'SL_LIMPIEZA_RESPUESTAS_V1';
const A_LA_VISTA = 20;

let ensayo = null;      // { filas, huella, r }
let trabajando = '';    // lo que se está haciendo, para enseñarlo
let mensaje = null;     // { mal, texto: [renglones] }
let todos = false;

const leerRespuestas = () => { try { return JSON.parse(localStorage.getItem(CLAVE) || '{}') || {}; } catch { return {}; } };
function guardarRespuestas(r) { try { localStorage.setItem(CLAVE, JSON.stringify(r)); } catch { toast('No se guardó la respuesta: la memoria de este equipo está llena', 'err'); } }
const huellaDe = filas => canon(filas.map(f => [f.id, f.actualizado_en, f.datos]).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
const miles = n => Number(n).toLocaleString('es-MX');

export function abrirLimpieza() {
  const caja = document.getElementById('limpieza');
  if (!caja) return;
  caja.hidden = !caja.hidden;
  if (!caja.hidden) { pintar(); caja.scrollIntoView({ block: 'nearest' }); }
}

// El ensayo que hizo otra cuenta trae lo que esta no ve.
alCambiarCerrados(() => { ensayo = null; pintar(); });

function pintar() {
  const caja = document.getElementById('limpieza');
  if (!caja || caja.hidden) return;
  const r = ensayo?.r, lista = services.nube && services.nube.enUso() === services.nube.TABLA_NUEVA;
  const tabla = (titulos, filas) => `<div style="overflow:auto"><table><thead><tr>${titulos.map(t => `<th>${esc(t)}</th>`).join('')}</tr></thead><tbody>${filas.map(f => `<tr>${f.map(c => `<td>${esc(String(c))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const ver = r ? (todos ? r.dudas : r.dudas.filter(d => d.respuesta === null)).slice(0, A_LA_VISTA) : [];
  const sugeridas = r ? r.dudas.filter(d => d.respuesta === null && d.sugerida) : [];
  const ocupado = trabajando ? ' disabled' : '';
  caja.innerHTML = `<div class="section-title">Limpiar duplicados</div>
    <p class="muted" style="font-size:13px;margin:4px 0 8px">Junta en la nube las máquinas, personas y paros que quedaron repetidos. La tabla de hoy no se toca: lo limpio va a una tabla nueva.</p>
    ${mensaje ? `<div class="${mensaje.mal ? 'notice' : 'success'}" role="status">${mensaje.texto.map(esc).join('<br>')}</div>` : ''}
    ${trabajando ? `<div class="notice" role="status">${esc(trabajando)}</div>` : ''}
    ${lista ? '<div class="success">Este equipo ya usa la tabla nueva. No hay nada que limpiar.</div>' : `
    <div class="item"><strong>1. Ensayar</strong><div class="muted" style="font-size:13px;margin:4px 0">Lee toda la nube y dice cuántos registros hay y cuántos quedarían. No cambia nada.</div>
      <div class="actions"><button class="btn primary" type="button" onclick="ensayarLimpieza()"${ocupado}>${r ? 'Ensayar otra vez' : 'Ensayar'}</button>${r ? '<button class="btn" type="button" onclick="bajarEnsayo()">Bajar el reporte</button>' : ''}</div>
      ${r ? tabla(['Registros', 'Hay', 'Quedan'], [...r.conteo.map(c => [nombreDe(c.coleccion), miles(c.antes), miles(c.despues)])]) + tabla(['Horas de paro', 'Hay', 'Quedan', 'De paros repetidos'], r.horas.map(m => [m.mes, verHoras(m.antes), verHoras(m.despues), verHoras(m.juntadas)]))
        + (r.avisos.length ? `<div class="muted" style="font-size:13px;margin-top:8px">${r.avisos.slice(0, 15).map(esc).join('<br>')}${r.avisos.length > 15 ? '<br>… y ' + (r.avisos.length - 15) + ' más en el reporte' : ''}</div>` : '') : ''}</div>
    ${r ? `<div class="item mt"><strong>2. Revisar dudosos</strong><div class="muted" style="font-size:13px;margin:4px 0">${r.dudas.length ? 'Faltan ' + r.faltan + ' de ' + r.dudas.length + '. Lo que no se decide no se junta ni se pasa.' : 'No hay dudosos.'}</div>
      ${r.dudas.length ? `<div class="actions">${sugeridas.length ? `<button class="btn" type="button" onclick="aceptarSugeridas()">Juntar los ${sugeridas.length} que son iguales en todo, con hora</button>` : ''}<button class="btn" type="button" onclick="verTodosDudosos()">${todos ? 'Ver solo los que faltan' : 'Ver todos'}</button></div>` : ''}
      ${ver.map(d => { const i = r.dudas.indexOf(d); return `<div class="item mt"><div><strong>${esc(d.titulo)}</strong></div>${d.detalle.map(t => `<div style="font-size:13px">${esc(t)}</div>`).join('')}<div class="actions mt">${d.opciones.map(([v, t], j) => `<button class="btn${d.respuesta === v ? ' primary' : ''}" type="button" aria-pressed="${d.respuesta === v}" onclick="responderDudoso(${i},${j})">${esc(t)}</button>`).join('')}</div></div>`; }).join('')}
      ${r.faltan > ver.length && !todos ? `<div class="muted mt" style="font-size:13px">Se enseñan ${ver.length} a la vez.</div>` : ''}</div>
    <div class="item mt"><strong>3. Pasar a la tabla nueva</strong><div class="muted" style="font-size:13px;margin:4px 0">Solo si la tabla nueva ya existe y está vacía, y la de hoy ya está cerrada (archivo 2-cerrar-tabla-vieja.sql). Antes de darla por lista se comprueba que llegaron todos los registros y las mismas horas por mes. Hazlo cuando todos los equipos estén en la versión 1.6.0 o más nueva y ninguno tenga cambios por subir.</div>
      <div class="actions"><button class="btn" type="button" onclick="pasarLimpieza()"${ocupado || (r.faltan ? ' disabled' : '')}>Pasar a la tabla nueva</button></div></div>` : ''}`}`;
}

async function trabajar(texto, hacer) {
  if (trabajando) return;
  trabajando = texto; mensaje = null;
  pintar();
  try { await hacer(); } catch (error) {
    console.error('[Limpieza]', error);
    mensaje = { mal: true, texto: [error?.message || 'No se pudo terminar. No se cambió nada.'] };
  }
  trabajando = '';
  pintar();
}

/** Lo de este equipo tiene que estar arriba antes de leer la nube. */
async function alDia() {
  const e = services.estadoSync();
  if (!services.nube || e.sinNube) throw new Error('Esta versión no se conecta a la nube.');
  if (!e.sesion) throw new Error('Inicia sesión para leer la nube.');
  for (let i = 0; services.estadoSync().ocupada && i < 100; i++) await new Promise(r => setTimeout(r, 200));
  // Con la tabla ya cerrada no se puede subir nada; leerla sí.
  const bien = await services.sincronizarAhora(), todo = await services.nube.veTodo();
  if (todo === false) throw new Error('Esta cuenta no ve costos ni comidas. Hazlo con una cuenta que sí los vea, para no dejar nada fuera.');
  if (todo === null) throw new Error('No se pudo comprobar si esta cuenta ve todo. Inténtalo en un momento. No se cambió nada.');
  return !!bien && !services.estadoSync().pendientes;
}

const leerVieja = async () => { const filas = await services.nube.leer(services.nube.TABLA_VIEJA); return { filas, huella: huellaDe(filas), r: ensayar(filas, leerRespuestas()) }; };

export const ensayarLimpieza = () => trabajar('Leyendo toda la nube…', async () => {
  const subido = await alDia();
  ensayo = await leerVieja();
  const total = ensayo.r.conteo.reduce((a, c) => a + c.antes, 0), quedan = ensayo.r.conteo.reduce((a, c) => a + c.despues, 0);
  mensaje = { mal: false, texto: ['Ensayo listo. Hay ' + miles(total) + ' registros y quedarían ' + miles(quedan) + '. No se cambió nada.', ...(subido ? [] : ['Este equipo todavía tiene cambios sin subir: no están en el ensayo.']),
    ...((state.db.catalogo || []).some(enEspera) ? ['Este equipo tiene máquinas por confirmar en Base de máquinas: confírmalas antes de pasar si deben valer para todos.'] : [])] };
});

function recalcular() { ensayo.r = ensayar(ensayo.filas, leerRespuestas()); pintar(); }

export function responderDudoso(i, j) {
  const d = ensayo?.r.dudas[i];
  if (!d || trabajando) return;
  guardarRespuestas({ ...leerRespuestas(), [d.clave]: d.opciones[j][0] });
  recalcular();
}
export function aceptarSugeridas() {
  if (!ensayo || trabajando) return;
  const r = leerRespuestas();
  ensayo.r.dudas.filter(d => d.respuesta === null && d.sugerida).forEach(d => { r[d.clave] = d.sugerida; });
  guardarRespuestas(r);
  recalcular();
}
export function verTodosDudosos() { todos = !todos; pintar(); }

export function bajarEnsayo() {
  if (!ensayo) return;
  const filas = reporteDeEnsayo(ensayo.r, new Date().toLocaleString('es-MX'));
  descargarArchivo('limpieza_ensayo_' + iso(new Date()) + '.csv', new Blob(['\uFEFF' + filas.map(f => f.map(c => '"' + String(c ?? '').replace(/"/g, '""') + '"').join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8;' }), 'Reporte descargado');
}

export const pasarLimpieza = () => trabajar('Revisando la tabla nueva…', async () => {
  const { nube } = services;
  if (!ensayo || ensayo.r.faltan) throw new Error('Faltan dudosos por decidir.');
  await alDia();
  if (!ensayo) throw new Error('Cambió la cuenta. Ensaya otra vez. No se cambió nada.');
  const estado = await nube.estadoNueva();
  if (estado === 'no') throw new Error('La tabla nueva todavía no existe en la nube. No se cambió nada.');
  if (estado === 'lista') throw new Error('La tabla nueva ya está lista: toca «Sincronizar ahora».');
  const otra = await leerVieja();
  if (otra.huella !== ensayo.huella) {
    ensayo = otra;
    throw new Error('Llegaron cambios a la nube después del ensayo. Revisa los números otra vez antes de pasar. No se cambió nada.');
  }
  const { r } = otra, filas = [...r.filas.map(f => ({ ...nube.fila(f), de_antes: f.de_antes })), ...[...r.crudas, ...r.marcas].map(({ de_antes, ...f }) => ({ ...f, de_antes: [f.id] }))]; // eslint-disable-line no-unused-vars
  if (estado === 'aMedias') {
    // Se cortó a la mitad: se sigue solo si lo que hay es de esta misma limpieza.
    const ids = new Set(filas.map(f => f.id)), ajenas = (await nube.leer(nube.TABLA_NUEVA)).filter(f => !ids.has(f.id)).length;
    if (ajenas) throw new Error('La tabla nueva no está vacía: tiene ' + miles(ajenas) + ' registro(s) que no son de esta limpieza. No se cambió nada.');
  }
  // Con la tabla de hoy abierta, un equipo sin actualizar seguiría guardando ahí lo que ya nadie lee.
  const cerrada = await nube.viejaCerrada();
  if (cerrada === 'no') throw new Error('La tabla de hoy todavía acepta cambios. Corre primero el archivo 2-cerrar-tabla-vieja.sql en el panel de la nube y vuelve a intentarlo. No se cambió nada.');
  if (cerrada !== 'si') throw new Error('No se pudo comprobar si la tabla de hoy ya está cerrada. ' + cerrada + ' Inténtalo otra vez. No se cambió nada.');
  const total = r.conteo.reduce((a, c) => a + c.despues, 0);
  if (!confirm('Se van a pasar ' + miles(total) + ' registros a la tabla nueva. Desde ese momento todos los equipos con esta versión la usan, y las versiones anteriores dejan de recibir cambios.\n\nLa tabla de hoy se queda completa.\n\n¿Pasar?')) { mensaje = { mal: true, texto: ['No se cambió nada.'] }; return; }
  trabajando = 'Pasando ' + miles(filas.length) + ' registros…'; pintar();
  await nube.subir(nube.TABLA_NUEVA, filas);
  trabajando = 'Comprobando lo que llegó…'; pintar();
  const malos = comprobar(r, await nube.leer(nube.TABLA_NUEVA));
  if ((await leerVieja()).huella !== otra.huella) malos.push('Mientras se pasaba llegaron cambios a la tabla de hoy');
  if (malos.length) { mensaje = { mal: true, texto: ['La tabla nueva no se marcó como lista; todos siguen con la de hoy. No coincide:', ...malos, 'Puedes volver a tocar «Pasar a la tabla nueva».'] }; return; }
  // Esta fila la puede leer cualquier cuenta: no dice cuántos costos ni comidas hay.
  const conteo = r.conteo.filter(c => !CERRABLES.includes(c.coleccion));
  await nube.marcarLista({ registros: conteo.reduce((a, c) => a + c.despues, 0), conteo, horas: r.horas });
  try { localStorage.removeItem(CLAVE); } catch {}
  ensayo = null;
  const cambio = await services.sincronizarAhora();
  mensaje = { mal: false, texto: ['Listo: ' + miles(filas.length) + ' registros comprobados en la tabla nueva.', cambio ? 'Este equipo ya la usa. Los demás cambian solos al sincronizar.' : 'Este equipo cambia en la siguiente sincronización.'] };
});
