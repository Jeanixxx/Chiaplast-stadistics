/** Módulo: features/recibir-preventivos.js — trae el archivo «Enviar archivo a Statistics» de Informes: revisa, enseña qué va a pasar y guarda todo o nada. */
import { services } from '../core/services.js';

import { state } from '../core/state.js';

import { esc, save, toast } from '../core/ui.js';

import { PM_ITEMS } from '../domain/catalogo.js';

import { estadoDelMes, leerArchivo, preventivos, prever } from '../domain/preventivos.js';

const el = id => document.getElementById(id);
const nombreMes = mes => { const t = new Date(+mes.slice(0, 4), +mes.slice(5) - 1, 1).toLocaleDateString('es-MX', { month: 'long', year: 'numeric' }); return t.charAt(0).toUpperCase() + t.slice(1); };
const fechaLegible = s => { const d = new Date(s); return isNaN(d) ? '' : d.toLocaleString('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };
const hechas = (lista, mes) => { const e = estadoDelMes(lista, mes); return PM_ITEMS.filter(i => e.get(i.id)?.hecho).length; };

/** Cómo cambia el tablero de cada mes: [[mes, antes, después]], solo los que cambian. */
function meses(registros, despues) {
  const antes = preventivos(state.db.pmChecks), luego = preventivos(despues);
  return [...new Set(registros.map(r => String(r.date).slice(0, 7)))].sort().reverse().map(mes => [mes, hechas(antes, mes), hechas(luego, mes)]).filter(([, a, d]) => a !== d);
}

const FILAS = [
  ['nuevos', 'Nuevos', ''], ['corregidos', 'Corregidos', 'La revisión anterior queda guardada.'], ['iguales', 'Ya estaban', 'No se tocan.'], ['quitadas', 'Marcas quitadas en Informes', ''],
  ['sinMaquina', 'De máquinas que no están en la lista', 'Se guardan, pero no cuentan en el tablero.'], ['danados', 'Dañados', 'No se guardan.'],
];
const nombres = l => (l.length ? ' ' + esc(l.slice(0, 8).join(', ')) + (l.length > 8 ? ' y ' + (l.length - 8) + ' más' : '') + '.' : '');
const tabla = n => `<table><thead><tr><th>Preventivos</th><th>Cuántos</th></tr></thead><tbody id="recibirTabla">${FILAS.filter(([k]) => n[k] || ['nuevos', 'corregidos', 'iguales'].includes(k)).map(([k, t, nota]) => `<tr data-clave="${k}"><td>${t}${nota ? ` <span class="muted">${nota}${k === 'sinMaquina' ? nombres(n.desconocidas) : ''}</span>` : ''}</td><td><strong>${n[k]}</strong></td></tr>`).join('')}</tbody></table>`;
const avance = filas => filas.map(([mes, a, d]) => `<div class="item mt">${esc(nombreMes(mes))}: de ${a} a <strong>${d} de ${PM_ITEMS.length}</strong> con preventivo</div>`).join('');

/** Ventana «Preventivos de Informes». No cambia nada hasta que la persona toca «Guardar». */
function ensenar(archivo) {
  const calcular = () => ({ ...prever(state.db.pmChecks, archivo.registros, state.LIVE_MACHINE_DB), danados: archivo.danados }), r = calcular(), cambian = r.nuevos + r.corregidos + r.quitadas;
  const numeros = x => FILAS.map(([k]) => x[k]).join();
  el('modalTitle').textContent = 'Preventivos de Informes';
  el('modalBody').innerHTML = `<p class="muted" style="margin:0 0 8px">Archivo${archivo.creado ? ' del ' + esc(fechaLegible(archivo.creado)) : ''}${archivo.equipo ? ', equipo ' + esc(archivo.equipo) : ''}</p>
    <div class="${cambian ? 'notice' : 'success'}">${cambian ? 'Todavía no se guarda nada. Revisa los números y confirma.' : 'Este equipo ya tiene todo lo de este archivo.'}</div>
    ${tabla(r)}${avance(meses(archivo.registros, r.checks))}
    <div class="actions mt"><button class="btn primary" type="button" id="recibirGuardar"${cambian ? '' : ' disabled'}>Guardar ${cambian}</button><button class="btn" type="button" id="recibirCancelar">Cancelar</button></div>`;
  document.querySelector('#modal .modal-box').onkeydown = null; // Enter sobre «Cancelar» no debe guardar
  el('modal').classList.add('open');
  el('recibirCancelar').addEventListener('click', () => { services.closeModal(); toast('No se guardó nada'); });
  el('recibirGuardar').addEventListener('click', () => {
    const ya = calcular();
    if (numeros(ya) !== numeros(r)) { ensenar(archivo); toast('Mientras veías la ventana llegaron cambios. Revisa los números otra vez.', 'err'); return; }
    const filas = meses(archivo.registros, ya.checks);
    state.db.pmChecks = ya.checks;
    if (!save()) return; // no cupo: la memoria ya volvió a como estaba y el aviso está a la vista
    el('modalBody').innerHTML = `<div class="success"><strong>Listo.</strong> ${ya.nuevos} nuevo(s), ${ya.corregidos} corregido(s), ${ya.iguales} ya estaban.${ya.quitadas ? ` ${ya.quitadas} marca(s) quitadas.` : ''}${ya.danados ? ` ${ya.danados} dañado(s) sin guardar.` : ''}</div>${avance(filas)}
      <p class="muted">Si no era este archivo, toca ↶ Deshacer en la barra de arriba.</p><div class="actions mt"><button class="btn primary" type="button" id="recibirListo">Cerrar</button></div>`;
    el('recibirListo').addEventListener('click', () => services.closeModal());
    services.render();
  });
}

/** Revisa el texto de un archivo y abre la ventana, o dice por qué no sirve. */
export function recibirPreventivos(texto) {
  const archivo = leerArchivo(texto, state.LIVE_MACHINE_DB);
  if (!archivo.ok) { toast(archivo.error, 'err'); return; }
  services.navigateToView('mtPreventive');
  ensenar(archivo);
}

/** Botón «Traer preventivos de Informes». */
export function traerPreventivos(e) {
  const campo = e.target, archivo = campo.files?.[0];
  if (!archivo) return;
  const r = new FileReader();
  r.onload = () => recibirPreventivos(String(r.result));
  r.onerror = () => toast('No se pudo leer el archivo. No se cambió nada.', 'err');
  r.readAsText(archivo);
  if ('value' in campo) campo.value = ''; // permite volver a elegir el mismo archivo
}
