/** Módulo: features/cerrar-sesion.js — cerrar sesión y, solo si no queda nada por enviar, ofrecer borrar los datos del equipo. */
import { services } from '../core/services.js';

import { bloquearPantalla, desbloquearPantalla } from '../core/bloqueo.js';

import { cerrados, estaCerrado, nombreCerrados } from '../core/cerrados.js';

import { conCandado, hayIndexedDB } from '../core/recuperacion.js';

import { esAndroid } from '../core/descargas.js';

import { toast } from '../core/ui.js';

import { CLAVE_CHOQUES } from '../data/cambio-tabla.js';

import { CLAVE_EN_CURSO, olvidarTodo } from '../data/diario.js';

import { enEspera } from '../domain/catalogo.js';

import { state } from '../core/state.js';

import { AJUSTES, leer } from '../data/registros.js';

import { CLAVE_BORRADOS, CLAVE_FINANZAS, claves, leerJson } from '../data/respaldo.js';

import { exportData } from './respaldo.js';

const esperar = ms => new Promise(r => setTimeout(r, ms));
/** Lo que guarda la app. La señal de que este equipo ya usa la tabla nueva no son datos y se queda. */
const ES_DE_LA_APP = /^(SL_|CP_|mtto_|chiaplast-)/;
const SE_QUEDA = 'SL_SUPABASE_TABLA_NUEVA_V1';

/** Qué falta por enviar, en palabras; '' si la nube ya tiene todo. */
function porEnviar() {
  const e = services.estadoSync();
  if (e.ocupada) return 'la sincronización sigue en curso';
  if (e.pendientes) return 'este equipo tiene cambios que la nube todavía no recibe';
  try { if (leerJson(localStorage.getItem(CLAVE_CHOQUES), []).some(c => !estaCerrado(c?.coleccion))) return 'hay registros de este equipo que chocan con la nube y faltan de revisar en Base de máquinas'; } catch {}
  if ((state.db.catalogo || []).some(enEspera)) return 'hay máquinas de este equipo que faltan de confirmar en Base de máquinas';
  return '';
}

/** Aviso si en este equipo hay algo guardado que esta cuenta no ve; '' si no. */
function quedaCerrado() {
  const hay = cerrados().some(k => (k === 'config.finanzas' ? localStorage.getItem(CLAVE_FINANZAS) : k === 'meal.rol' ? leer(state.db, k)?.some(horaDe) : leer(state.db, AJUSTES[k] || k)?.length)) || leerJson(localStorage.getItem(CLAVE_BORRADOS), []).some(b => estaCerrado(b?.collection));
  return hay ? 'En este equipo también hay ' + nombreCerrados() + ', que esta cuenta no ve. No van en el respaldo y no se sabe si la nube ya los tiene. Si puede faltar algo, entra antes con una cuenta que sí los vea.' : '';
}

/** Botón «Cerrar sesión». salir(): cierra la sesión y resuelve a true si se cerró. */
export async function pedirCierre(salir) {
  if (services.estadoSync().pendientes && navigator.onLine) await services.sincronizarAhora(); // un último intento de enviar
  for (let i = 0; services.estadoSync().ocupada && i < 50; i++) await esperar(200);
  const falta = porEnviar();
  if (falta) {
    if (confirm('Falta por enviar: ' + falta + '.\n\nSi cierras sesión no se pierde nada: se queda en este equipo y se envía cuando vuelvas a entrar.\n\n¿Cerrar sesión?')) await salir();
    return;
  }
  ventana(salir);
}

function ventana(salir) {
  const modal = document.getElementById('modal'), cuerpo = document.getElementById('modalBody');
  const queda = quedaCerrado();
  document.getElementById('modalTitle').textContent = 'Cerrar sesión';
  cuerpo.innerHTML = `<div class="success">La nube ya tiene todo lo ${queda ? 'que esta cuenta ve en' : 'de'} este equipo.</div>${queda ? `<div class="notice">${queda}</div>` : ''}
    <div class="actions mt"><button class="btn primary" type="button" id="cierreSolo">Cerrar sesión</button><button class="btn" type="button" id="cierreCancelar">Cancelar</button></div>
    <div class="item mt"><button class="btn red" type="button" id="cierreBorrar">Cerrar sesión y borrar los datos de este equipo</button>
      <div class="muted" style="font-size:13px;margin-top:6px">Para un equipo prestado o que va a usar otra persona. Solo se borra de este equipo: en la nube no cambia nada. Antes se descarga un respaldo, porque las fotos de las notas y las listas de preventivos del Dashboard no están en la nube.</div></div>`;
  document.querySelector('#modal .modal-box').onkeydown = null; // Enter no debe borrar ni cerrar sin querer
  modal.classList.add('open');
  const al = (id, hacer) => document.getElementById(id).addEventListener('click', () => { modal.classList.remove('open'); hacer(); });
  al('cierreSolo', () => salir());
  al('cierreCancelar', () => {});
  al('cierreBorrar', () => borrarEquipo(salir));
}

async function borrarEquipo(salir) {
  if (!await exportData()) { toast('Sin el respaldo no se borra nada. La sesión sigue abierta.', 'err'); return; }
  if (!esAndroid()) await esperar(1500); // que la descarga arranque antes de recargar la página
  if (!confirm('¿Borrar los datos de este equipo?\n\nSe quitan los paros, órdenes, notas, fotos y ajustes guardados aquí. Lo de la nube se queda y vuelve a bajar al iniciar sesión.\n\nLo que solo estaba aquí (fotos de las notas y listas de preventivos del Dashboard) queda nada más en el respaldo que se acaba de descargar. Revisa que esté en tus descargas antes de seguir.' + (quedaCerrado() && '\n\n' + quedaCerrado()))) { toast('No se borró nada. La sesión sigue abierta.'); return; }
  const falta = porEnviar(); // pudo cambiar algo mientras se decidía
  if (falta) { toast('No se borró nada: ' + falta + '.', 'err'); return; }
  if (!await salir()) return; // ya se avisó; los datos siguen
  await conCandado(async () => {
    bloquearPantalla('Borrando los datos de este equipo…');
    try {
      localStorage.setItem(CLAVE_EN_CURSO, 'borrar'); // las demás ventanas se tapan y recargan: no vuelven a guardar lo que tenían en memoria
      claves(localStorage).filter(k => ES_DE_LA_APP.test(k) && k !== SE_QUEDA && k !== CLAVE_EN_CURSO).forEach(k => localStorage.removeItem(k));
      if (hayIndexedDB()) await olvidarTodo(window.indexedDB).catch(error => console.warn('[Cerrar sesión]', error));
      localStorage.removeItem(CLAVE_EN_CURSO);
    } catch (error) {
      console.error('[Cerrar sesión]', error);
      try { localStorage.removeItem(CLAVE_EN_CURSO); } catch {}
      desbloquearPantalla();
      toast('No se pudieron borrar los datos', 'err');
      return;
    }
    location.reload();
    return new Promise(() => {}); // nadie guarda nada mientras la página se va
  });
}
