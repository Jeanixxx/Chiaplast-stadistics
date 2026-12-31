/** Módulo: features/respaldo.js — exportar y restaurar el respaldo completo (botones JSON y ⇧ de la barra). */
import { services } from '../core/services.js';

import { state } from '../core/state.js';

import { bloquearGuardado, descargarArchivo, toast } from '../core/ui.js';

import { VERSION } from '../core/version.js';

import { esAndroid } from '../core/descargas.js';

import { iso } from '../domain/dates.js';

import { ETIQUETAS, aplicarPlan, contar, crearRespaldo, leerLocales, leerRespaldo, planDeRestauracion } from '../data/respaldo.js';

const CLAVE_ULTIMO = 'SL_ULTIMO_RESPALDO';
/** Mensaje para mostrar después de recargar (sessionStorage). */
export const CLAVE_AVISO = 'SL_AVISO_AL_ABRIR';

const esperar = ms => new Promise(r => setTimeout(r, ms));
const dos = n => String(n).padStart(2, '0');
const sello = (d = new Date()) => iso(d) + '_' + dos(d.getHours()) + dos(d.getMinutes()) + dos(d.getSeconds());
const fechaLegible = s => { const d = new Date(s); return isNaN(d) ? '' : d.toLocaleString('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };

/** Muestra la fecha del último respaldo al dejar el puntero en el botón. */
export function mostrarUltimoRespaldo() {
  const boton = document.getElementById('exportBtn');
  let fecha = '';
  try { fecha = fechaLegible(localStorage.getItem(CLAVE_ULTIMO) || ''); } catch {}
  if (boton) boton.title = 'Exportar respaldo JSON' + (fecha ? ' · último: ' + fecha : '');
}

async function guardarCopia(nombre, mensaje) {
  let texto;
  try {
    texto = crearRespaldo(state.db, localStorage, VERSION);
    if (!leerRespaldo(texto).ok) throw new Error('El respaldo no pasó la revisión');
  } catch (error) {
    console.error('[Respaldo]', error);
    toast('No se pudo armar el respaldo', 'err');
    return false;
  }
  return descargarArchivo(nombre, new Blob([texto], { type: 'application/json' }), mensaje);
}

/** Descarga el respaldo completo. Resuelve a true si se entregó el archivo. */
export async function exportData() {
  const listo = await guardarCopia('Chiaplast_Statistics_respaldo_' + sello() + '.json', 'Respaldo descargado');
  if (listo) { try { localStorage.setItem(CLAVE_ULTIMO, new Date().toISOString()); } catch {} mostrarUltimoRespaldo(); }
  return listo;
}

function leerTexto(archivo) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsText(archivo);
  });
}

function preguntaRestaurar(respaldo) {
  const aqui = contar(state.db, leerLocales(localStorage, state.db));
  const alla = respaldo.conteo;
  const solo = respaldo.completo ? () => true : k => k !== 'catalogo' && k !== 'fotos' && k !== 'listas';
  const filas = Object.keys(ETIQUETAS).filter(k => solo(k) && (aqui[k] || alla[k])).map(k => ETIQUETAS[k] + ': ' + (aqui[k] || 0) + ' / ' + (alla[k] || 0));
  const sync = services.estadoSync();
  return [
    'Restaurar respaldo' + (respaldo.creado ? ' del ' + fechaLegible(respaldo.creado) : ' de una versión anterior') + (respaldo.version ? ' (versión ' + respaldo.version + ')' : ''),
    '',
    'En este equipo / En el archivo',
    ...filas,
    ...(respaldo.omitidos ? ['Renglones dañados que se omiten: ' + respaldo.omitidos] : []),
    '',
    'Lo de este equipo se cambia por lo del archivo. Antes se descarga una copia de lo actual.',
    ...(sync.pendientes ? ['Hay cambios de este equipo que aún no suben a la nube: solo quedarán en esa copia.'] : []),
    'En la nube no se borra nada: al sincronizar, lo más nuevo que haya ahí vuelve a bajar y lo que ya se borró ahí sigue borrado.',
    '',
    '¿Restaurar?',
  ].join('\n');
}

let restaurando = false;

/** Restaura un respaldo: revisa, pregunta, descarga una copia de lo actual, aplica todo o nada y recarga la app. */
export async function importData(e) {
  const campo = e?.target, archivo = campo?.files?.[0];
  if (!archivo || restaurando) return;
  restaurando = true;
  try {
    let texto;
    try { texto = await leerTexto(archivo); } catch { toast('No se pudo leer el archivo. No se cambió nada.', 'err'); return; }
    const respaldo = leerRespaldo(texto);
    if (!respaldo.ok) { toast(respaldo.error, 'err'); return; }
    if (!confirm(preguntaRestaurar(respaldo))) { toast('Restauración cancelada. No se cambió nada.'); return; }
    if (!await guardarCopia('Chiaplast_Statistics_antes_de_restaurar_' + sello() + '.json', 'Copia de lo actual descargada')) {
      await esperar(1500);
      toast('Sin la copia de lo actual no se restaura. No se cambió nada.', 'err');
      return;
    }
    if (!esAndroid()) await esperar(1500); // que la descarga arranque antes de recargar la página
    for (let i = 0; services.estadoSync().ocupada && i < 100; i++) await esperar(200);
    if (services.estadoSync().ocupada) { toast('La sincronización sigue en curso. Inténtalo en un momento. No se cambió nada.', 'err'); return; }
    // Desde aquí hasta recargar no se cede el turno: nada puede guardar encima.
    try {
      aplicarPlan(localStorage, planDeRestauracion(localStorage, state.db, respaldo));
    } catch (error) {
      console.error('[Respaldo]', error);
      if (error.pendiente) { bloquearGuardado(); location.reload(); return; }
      const lleno = error?.name === 'QuotaExceededError' || error?.code === 22;
      toast(lleno ? 'No hay espacio suficiente en este equipo para restaurar. No se cambió nada.' : 'No se pudo restaurar. No se cambió nada.', 'err');
      return;
    }
    bloquearGuardado();
    try { sessionStorage.setItem(CLAVE_AVISO, 'Respaldo restaurado'); } catch {}
    location.reload();
  } finally {
    restaurando = false;
    if (campo && 'value' in campo) campo.value = ''; // permite volver a elegir el mismo archivo
  }
}
