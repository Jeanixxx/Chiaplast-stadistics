/** Módulo: views/preventivo-detalle.js — un preventivo con todo lo que dice su registro, desde el tablero del mes o «Últimas ejecuciones». */
import { services } from '../core/services.js';

import { state } from '../core/state.js';

import { esc, escAttr, save, toast } from '../core/ui.js';

import { esMarca, preventivos, quitar, revisionesAnteriores, sePuedeQuitar } from '../domain/preventivos.js';

const el = id => document.getElementById(id);
const SIN_DATO = '<span class="muted">Sin dato</span>';
const dato = v => (v === null || v === undefined || v === '' ? SIN_DATO : esc(v));

/** '2027-01-05' -> '05/01/2027'. */
export const fechaCorta = f => { const s = String(f || ''); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : s; };
const momento = t => (t ? fechaCorta(t) + ' ' + String(t).slice(11, 16) : '');
export const verMinutos = m => (m === null || m === undefined ? 'Sin dato' : m.toLocaleString('es-MX'));
export const insigniaEstado = r => (r.estado === 'no_liberada' ? '<span class="badge b-warn">No liberada</span>' : '<span class="badge b-ok">Liberada</span>');
/** En una lista, un correctivo dice que lo es: no cuenta como preventivo. */
export const insigniaEnLista = r => (r.tipo === 'correctivo' ? '<span class="badge b-info">Correctivo</span>' : insigniaEstado(r));
/** Con qué se nombra un preventivo: su folio y revisión o, si no tiene, qué es. */
export function nombreDeRegistro(r) {
  if (r.folio) return r.folio + (r.revision > 1 ? ' · Revisión ' + r.revision : '');
  if (r.alcance) return 'Actividad del plan';
  return { mano: 'Ya se hizo, sin formato', tablero: 'Marca del tablero' }[r.origen] || 'Sin folio';
}

const lista = (titulo, filas) => (filas.length ? `<div class="pv-lista"><b>${titulo}</b><ul>${filas.map(x => `<li>${x}</li>`).join('')}</ul></div>` : '');

/** Lo que dice una revisión. */
function datosDe(r) {
  const revisados = r.puntos.filter(p => p.resultado).length, fallan = [...r.puntos.filter(p => p.resultado === 'Falla').map(p => [p.zona, p.punto]), ...r.pruebas.filter(p => p.resultado === 'NO').map(p => ['Prueba operativa', p.punto])];
  const medidas = r.mediciones.filter(m => m.temp !== null || m.amp !== null), firmas = [['ccm', 'CCM'], ['responsable', 'Responsable'], ['produccion', 'Producción']].filter(([k]) => r.firmas[k]).map(([, n]) => n);
  const filas = [
    ['Fecha', dato(fechaCorta(r.fecha) + (r.hora ? ' ' + r.hora : ''))], ...(r.alcance ? [['Actividad', dato(r.actividad)]] : []), ...(r.tipo === 'correctivo' ? [['Tipo', insigniaEnLista(r) + ' <span class="muted">No cuenta como preventivo.</span>']] : []),
    ['Máquina', dato(r.maquina)],
    ['Minutos', r.minutos === null ? SIN_DATO : esc(verMinutos(r.minutos)) + (r.inicio && r.fin ? ` <span class="muted">(${esc(momento(r.inicio))} a ${esc(momento(r.fin))})</span>` : '')],
    ['Estado', insigniaEstado(r)], ['Cómo quedó', dato(r.resultado)], ['CCM', dato(r.ccm)], ['Quién lo hizo', dato(r.hizo)], ['Quién liberó', dato(r.libero)],
    ['Puntos revisados', r.puntos.length ? revisados + ' de ' + r.puntos.length : SIN_DATO], ...(r.grasera ? [['Grasera', r.grasera.length + ' punto(s)' + (r.grasera.length ? ': ' + esc(r.grasera.join(', ')) : '')]] : []),
    ...(r.hz === null ? [] : [['Hz', esc(r.hz)]]), ['Firmas', firmas.length ? esc(firmas.join(', ')) : SIN_DATO], ...(r.fotos ? [['Fotos', esc(r.fotos) + ' <span class="muted">(se quedan en la tablet)</span>']] : []),
    ['Observaciones', dato(r.observaciones)], ...(r.comentarios ? [['Comentarios', esc(r.comentarios)]] : []),
  ];
  const num = (v, u) => (v === null ? '' : esc(v) + ' ' + u);
  return `<dl class="pv-datos">${filas.map(([n, v]) => `<div><dt>${n}</dt><dd>${v}</dd></div>`).join('')}</dl>`
    + lista(r.fallas === 1 ? '1 falla' : r.fallas + ' fallas', fallan.map(([z, p]) => `${esc(p)} <span class="muted">${esc(z)}</span>`))
    + lista('Piezas', r.piezas.map(p => esc(p.nombre) + (p.cantidad === null || p.cantidad === undefined ? '' : ' · ' + esc(p.cantidad))))
    + lista('Temperatura y consumo', medidas.map(m => esc(m.punto) + ' · ' + [num(m.temp, '°C'), num(m.amp, 'A')].filter(Boolean).join(' · ')));
}

/** Un registro completo, con sus revisiones anteriores y, si es una marca o se capturó aquí, el botón para quitarlo. */
function bloque(r) {
  const anteriores = r.fila ? revisionesAnteriores(r.fila) : [];
  const pie = sePuedeQuitar(r) ? `<button class="btn" type="button" data-quitar="${escAttr(r.id)}">${esMarca(r) ? 'Quitar esta marca' : 'Quitar este registro'}</button>`
    : r.folio ? '<p class="muted">Un folio no se quita desde aquí: se corrige en Informes con el mismo folio y se vuelve a traer el archivo.</p>' : '';
  return `<section class="item pv-registro"><div class="flex"><strong>${esc(nombreDeRegistro(r))}</strong></div>${datosDe(r)}${anteriores.map(a => `<details><summary>Ver revisión ${a.revision}</summary>${datosDe(a)}</details>`).join('')}${pie}</section>`;
}

/**
 * Abre la ventana con los preventivos que elija buscar(lista). Se vuelve a llamar al quitar uno; si ya no queda ninguno, se cierra.
 * alAnotar: lo que hace «Ya se hizo, sin formato» cuando la máquina sigue pendiente; null = no se ofrece.
 */
export function abrirPreventivo(titulo, buscar, alAnotar = null) {
  const pintar = () => {
    const registros = buscar(preventivos(state.db.pmChecks));
    if (!registros.length) { services.closeModal(); return false; }
    const pendiente = alAnotar && !registros.some(r => r.estado === 'liberada');
    el('modalTitle').textContent = titulo;
    el('modalBody').innerHTML = (pendiente ? '<div class="notice">No liberada: no cuenta como hecha y la máquina sigue pendiente este mes.</div>' : '') + registros.map(bloque).join('')
      + (pendiente ? '<div class="actions mt"><button class="btn" type="button" id="pvAnotar">Ya se hizo, sin formato</button></div>' : '');
    el('pvAnotar')?.addEventListener('click', () => { services.closeModal(); alAnotar(); });
    el('modalBody').querySelectorAll('[data-quitar]').forEach(b => b.addEventListener('click', () => {
      const r = registros.find(x => x.id === b.dataset.quitar), marca = esMarca(r);
      if (!confirm('¿Quitar ' + (marca ? 'la marca' : r.alcance ? 'la actividad' : 'el preventivo') + ' de ' + r.maquina + ' del ' + fechaCorta(r.fecha) + '?' + (marca ? '' : '\n\nSe quita en todos los equipos, con lo que se capturó. Si fue un error, toca ↶ Deshacer antes de cerrar la app.'))) return;
      state.db.pmChecks = quitar(state.db.pmChecks, r, state.LIVE_MACHINE_DB);
      if (!save()) return;
      pintar();
      services.render();
      toast(marca ? 'Marca quitada' : 'Registro quitado');
    }));
    return true;
  };
  services.revisarDia();
  document.querySelector('#modal .modal-box').onkeydown = null; // Enter no debe tocar un botón de la ventana anterior
  if (pintar()) el('modal').classList.add('open');
}

/** Detalle de una fila guardada, desde «Últimas ejecuciones». */
export const verPreventivo = id => abrirPreventivo('Preventivo', todos => todos.filter(r => r.fila && r.id === id).slice(0, 1));

