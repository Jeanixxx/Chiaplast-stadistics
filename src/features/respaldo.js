/** Módulo: features/respaldo.js — exportar, juntar y restaurar el respaldo completo (botones JSON y ⇧ de la barra). */
import { services } from '../core/services.js';

import { state } from '../core/state.js';

import { descargarArchivo, esc, save, toast } from '../core/ui.js';

import { bloquearPantalla, desbloquearPantalla } from '../core/bloqueo.js';

import { cerrados, estaCerrado, nombreCerrados } from '../core/cerrados.js';

import { CLAVE_AVISO, RESTAURANDO, conCandado, hayIndexedDB, recuperacion } from '../core/recuperacion.js';

import { VERSION } from '../core/version.js';

import { esAndroid } from '../core/descargas.js';

import { iso } from '../domain/dates.js';

import { CLAVE_CATALOGO, ETIQUETAS, adoptarIds, aplicarPlan, conservar, contar, crearRespaldo, leerJson, leerLocales, leerRespaldo, planDeRestauracion, sinIdentificador } from '../data/respaldo.js';

import { planDeJuntar } from '../data/juntar.js';

import { convertirDb } from '../data/conversion.js';

import { MACHINE_DB } from '../domain/machines.js';

import { esArchivoPreventivos } from '../domain/preventivos.js';

import { recibirPreventivos } from './recibir-preventivos.js';

import { CLAVE_EN_CURSO, abrirBase, aplicarConDiario, leerCopiaPrevia } from '../data/diario.js';

const CLAVE_ULTIMO = 'SL_ULTIMO_RESPALDO';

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

/** Arma el texto del respaldo y lo entrega. Resuelve al texto, o a '' si no se pudo. */
async function guardarCopia(nombre, mensaje) {
  let texto;
  try {
    texto = crearRespaldo(state.db, localStorage, VERSION, cerrados());
    if (!leerRespaldo(texto).ok) throw new Error('El respaldo no pasó la revisión');
  } catch (error) {
    console.error('[Respaldo]', error);
    toast('No se pudo armar el respaldo', 'err');
    return '';
  }
  return await descargarArchivo(nombre, new Blob([texto], { type: 'application/json' }), mensaje) ? texto : '';
}

/** Descarga el respaldo completo. Resuelve a true si se entregó el archivo. */
export async function exportData() {
  const listo = !!await guardarCopia('Chiaplast_Statistics_respaldo_' + sello() + '.json', 'Respaldo descargado' + (cerrados().length ? ', sin ' + nombreCerrados().replace(' y ', ' ni ') : ''));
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

/** Lee y comprueba un archivo; si es de antes de la lista única de máquinas, lo pasa a ella para poder compararlo con lo de aquí. */
function leerArchivo(texto) {
  const r = leerRespaldo(texto);
  // Un archivo que solo trae la base no dice nada de la lista: vale la de este equipo.
  if (r.ok) {
    convertirDb(r.db, leerJson((r.completo ? r.locales[CLAVE_CATALOGO] : localStorage.getItem(CLAVE_CATALOGO)) || 'null', null));
    conservar(r, state.db, cerrados());
  }
  return r;
}

/** Por qué algunos tipos no cambian, o ''. */
function textoQuedan({ quedan }) {
  const nombre = nombreCerrados(quedan);
  return nombre && 'Se quedan como están en este equipo: ' + nombre + '. ' + (quedan.some(estaCerrado) ? 'Esta cuenta no los ve.' : 'El archivo no los trae.');
}

function preguntaRestaurar(respaldo, nuevos, titulo) {
  const aqui = contar(state.db, leerLocales(localStorage, state.db));
  const alla = respaldo.conteo;
  const solo = respaldo.completo ? () => true : k => k !== 'catalogo' && k !== 'fotos' && k !== 'listas';
  const filas = Object.keys(ETIQUETAS).filter(k => solo(k) && !respaldo.quedan.includes(k) && (aqui[k] || alla[k])).map(k => ETIQUETAS[k] + ': ' + (aqui[k] || 0) + ' / ' + (alla[k] || 0));
  const sync = services.estadoSync();
  const total = Object.values(nuevos).reduce((a, n) => a + n, 0);
  return [
    titulo || 'Restaurar respaldo' + (respaldo.creado ? ' del ' + fechaLegible(respaldo.creado) : ' de una versión anterior') + (respaldo.version ? ' (versión ' + respaldo.version + ')' : ''),
    '',
    'En este equipo / En el archivo',
    ...filas,
    ...(respaldo.quedan.length ? [textoQuedan(respaldo)] : []),
    ...(respaldo.omitidos ? ['Renglones dañados que se omiten: ' + respaldo.omitidos] : []),
    ...(total && !sync.sinNube ? ['', 'Este archivo es de una versión antigua. Se agregarán como nuevos ' + total + ' registros que no se encontraron iguales aquí ('
      + Object.keys(nuevos).map(k => ETIQUETAS[k] + ': ' + nuevos[k]).join(', ') + '). Si alguno solo cambió después del archivo, quedará repetido.'] : []),
    '',
    'Lo de este equipo se cambia por lo del archivo. Antes se guarda una copia de lo actual, en la app y en tus descargas.',
    ...(sync.pendientes ? ['Hay cambios de este equipo que aún no suben a la nube: solo quedarán en esa copia.'] : []),
    sync.sinNube ? 'Esta versión no se conecta a la nube: ahí no cambia nada.'
      : 'En la nube no se borra nada: al sincronizar, lo más nuevo que haya ahí vuelve a bajar y lo que ya se borró ahí sigue borrado, salvo lo que se corrigió después de borrarse'
        + (total ? ' y los registros que se agregan como nuevos.' : '.'),
    '',
    '¿Restaurar?',
  ].join('\n');
}

/** Motivo para no restaurar que se le muestra a la persona. Quien lo lanza no cambió nada. */
class Alto extends Error {}

const SIN_IDS = 'Este archivo es de una versión antigua y sus registros se repetirían en la nube. Inicia sesión y sincroniza antes de restaurarlo. No se cambió nada.';

async function esperarSincronizacion() {
  for (let i = 0; services.estadoSync().ocupada && i < 100; i++) await esperar(200);
  if (services.estadoSync().ocupada) throw new Alto('La sincronización sigue en curso. Inténtalo en un momento. No se cambió nada.');
}

/** Sin identificadores, solo se reconoce un registro si este equipo ya tiene lo de la nube. La versión de prueba nunca sube nada. */
async function prepararIds(respaldo) {
  if (services.estadoSync().sinNube || !Object.keys(sinIdentificador(respaldo.db)).length) return {};
  if (!services.estadoSync().sesion) throw new Alto(SIN_IDS);
  await esperarSincronizacion();
  if (!await services.sincronizarAhora()) throw new Alto(SIN_IDS);
  return adoptarIds(respaldo.db, state.db);
}

const lleno = error => error?.name === 'QuotaExceededError' || error?.code === 22;
/** Todo lo que se va a guardar en la copia: si cambia antes de escribir, la copia ya no sirve. */
const huellaActual = () => JSON.stringify([state.db, leerLocales(localStorage, state.db)]);

/** Con la pantalla tapada: copia lo actual, revisa que nada cambió y escribe todo o nada. hacerPlan() se llama al final, con los datos ya quietos. */
async function escribirDatos(hacerPlan) {
  if (recuperacion.otraGuardo) throw new Alto('Hay cambios hechos en otra ventana de la app. Cierra las demás, vuelve a abrir esta e inténtalo de nuevo. No se cambió nada.');
  const antes = huellaActual(), igual = () => huellaActual() === antes && !recuperacion.otraGuardo;
  const nombre = 'Chiaplast_Statistics_antes_de_restaurar_' + sello() + '.json';
  const copia = await guardarCopia(nombre, 'Copia de lo actual descargada');
  if (!copia) { await esperar(1500); throw new Alto('Sin la copia de lo actual no se importa. No se cambió nada.'); }
  if (!esAndroid()) await esperar(1500); // que la descarga arranque antes de recargar la página
  const plan = hacerPlan();
  try {
    if (!hayIndexedDB()) throw Object.assign(new Error('Sin IndexedDB'), { sinDiario: true });
    await aplicarConDiario({ almacen: localStorage, base: abrirBase(window.indexedDB, 60000), plan, copia, igual });
    return;
  } catch (error) {
    if (!error.sinDiario) throw error;
    console.warn('[Respaldo] Sin diario en IndexedDB:', error);
  }
  // Un navegador no avisa si la descarga se canceló, y esta vez no hay copia dentro de la app.
  if (!esAndroid() && !confirm('No se pudo guardar la copia de lo actual dentro de la app.\n\n¿Ya está en tus descargas el archivo ' + nombre + '?')) {
    throw new Alto('Sin la copia de lo actual no se importa. No se cambió nada.');
  }
  if (!igual()) throw Object.assign(new Error('Los datos cambiaron'), { cambio: true });
  aplicarPlan(localStorage, plan);
  localStorage.removeItem(CLAVE_EN_CURSO);
}

/** Pregunta y deja el equipo igual que el archivo. */
async function restaurar(respaldo, titulo) {
  const nuevos = await prepararIds(respaldo);
  if (!confirm(preguntaRestaurar(respaldo, nuevos, titulo))) { toast('Restauración cancelada. No se cambió nada.'); return; }
  await aplicarYRecargar(() => planDeRestauracion(localStorage, state.db, respaldo, cerrados()), 'Respaldo restaurado');
}

/** Tapa la pantalla, escribe y recarga. Solo una ventana a la vez; las demás se tapan al ver la señal. */
async function aplicarYRecargar(hacerPlan, aviso) {
  await esperarSincronizacion();
  const hecho = await conCandado(async () => {
    bloquearPantalla(RESTAURANDO);
    try {
      localStorage.setItem(CLAVE_EN_CURSO, String(Date.now()));
      await escribirDatos(hacerPlan);
      try { sessionStorage.setItem(CLAVE_AVISO, aviso); } catch {}
    } catch (error) {
      if (!error.pendiente) {
        localStorage.removeItem(CLAVE_EN_CURSO);
        if (desbloquearPantalla()) save();
        throw error;
      }
      console.error('[Respaldo]', error); // la señal se queda: al recargar se recupera antes de abrir
    }
    location.reload();
    return new Promise(() => {}); // el candado y el bloqueo duran hasta que la página se va
  }, false);
  if (hecho === false) throw new Alto('Otra ventana está restaurando un respaldo. No se cambió nada.');
}

/** Ventana «Esto va a cambiar». Resuelve a 'juntar', 'igual' (dejar el equipo como el archivo) o null si se cierra. */
function ventanaJuntar(respaldo, j, avisos) {
  const modal = document.getElementById('modal'), cuerpo = document.getElementById('modalBody');
  const filas = Object.keys(ETIQUETAS).filter(k => j.resumen[k] && (j.resumen[k].nuevos || j.resumen[k].cambian || j.resumen[k].quedan))
    .sort((a, b) => Number(!!(j.resumen[b].nuevos + j.resumen[b].cambian)) - Number(!!(j.resumen[a].nuevos + j.resumen[a].cambian)));
  const num = n => (n ? `<strong>${n}</strong>` : '<span class="muted">0</span>');
  const nada = !j.nuevos && !j.cambian && !j.ajustes.length;
  document.getElementById('modalTitle').textContent = 'Esto va a cambiar';
  cuerpo.innerHTML = `<p class="muted" style="margin:0 0 8px">Respaldo ${esc(respaldo.creado ? 'del ' + fechaLegible(respaldo.creado) : 'de una versión anterior')}</p>
    <div class="success"><strong>${nada ? 'Este equipo ya tiene todo lo del archivo.' : 'Se junta con lo que ya hay aquí.'}</strong> No se borra nada, ni en este equipo ni en la nube. Si un registro está en los dos, queda el que se cambió más tarde.</div>
    ${avisos.map(a => `<div class="notice">${esc(a)}</div>`).join('')}
    <div style="overflow:auto"><table><thead><tr><th>En este equipo</th><th>Nuevos</th><th>Cambian</th><th>Se quedan igual</th></tr></thead><tbody id="importarTabla">${filas.map(k => `<tr data-clave="${esc(k)}"><td>${esc(ETIQUETAS[k])}</td><td>${num(j.resumen[k].nuevos)}</td><td>${num(j.resumen[k].cambian)}</td><td>${j.resumen[k].quedan}</td></tr>`).join('')}</tbody></table></div>
    <div class="actions mt"><button class="btn primary" type="button" id="importarJuntar"${nada ? ' disabled' : ''}>Juntar</button><button class="btn" type="button" id="importarCancelar">Cancelar</button></div>
    <div class="item mt"><button class="btn" type="button" id="importarIgual">Dejar este equipo igual que el archivo</button>
      <div class="muted" style="font-size:13px;margin-top:6px">Para un equipo nuevo o recién instalado. Aquí solo queda lo del archivo: lo que este equipo tenga de más se quita de él.</div></div>`;
  document.querySelector('#modal .modal-box').onkeydown = null; // Enter sobre «Cancelar» no debe juntar
  modal.classList.add('open');
  return new Promise(resolve => {
    const fin = valor => { vigia.disconnect(); resolve(valor); };
    // Cerrar, Escape u otra ventana encima cuentan como cancelar.
    const vigia = new MutationObserver(() => { if (!modal.classList.contains('open') || !document.getElementById('importarJuntar')) fin(null); });
    vigia.observe(modal, { attributes: true, attributeFilter: ['class'] });
    vigia.observe(cuerpo, { childList: true });
    [['importarJuntar', 'juntar'], ['importarIgual', 'igual'], ['importarCancelar', null]].forEach(([id, valor]) =>
      document.getElementById(id).addEventListener('click', () => { fin(valor); modal.classList.remove('open'); }));
  });
}

/** Enseña qué cambiaría y junta. La nube se consulta antes para no regresar lo que ya se borró ahí. */
async function juntar(respaldo) {
  const sync = services.estadoSync(), nuevosSinId = Object.values(await prepararIds(respaldo)).reduce((a, n) => a + n, 0);
  let conNube = false;
  if (sync.sesion && !sync.sinNube) { await esperarSincronizacion(); conNube = !!await services.sincronizarAhora(); }
  const calcular = () => planDeJuntar(localStorage, state.db, respaldo, { enNube: services.borradosEnNube(), conNube, fabrica: MACHINE_DB, cerrados: cerrados() });
  // La lista vieja de personal no trae identificadores: no se puede saber si alguien se borró a propósito, así que se dice quién entra.
  const nombre = s => String(s).trim().toUpperCase(), viejos = new Set(respaldo.equipo.map(nombre));
  const entran = () => { const aqui = new Set((state.db.meal?.employees || []).map(p => nombre(p.nombre))); return respaldo.db.meal.employees.filter(p => !p._supabaseId && viejos.has(nombre(p.nombre)) && !aqui.has(nombre(p.nombre))).map(p => p.nombre); };
  const visto = j => JSON.stringify([j.resumen, j.ajustes]);
  for (;;) {
    const j = calcular(), deAntes = viejos.size ? entran() : [];
    const quien = await ventanaJuntar(respaldo, j, [
      j.borrados ? j.borrados + ' registro(s) del archivo ya se borraron o están fuera del catálogo de este equipo: no regresan.' : '',
      j.nuevos && services.nube?.enUso() === services.nube?.TABLA_NUEVA ? 'Este equipo ya usa la tabla nueva. Si el respaldo es de antes de la limpieza, lo que ahí se juntó o ya se había borrado sale aquí como nuevo, pero al sincronizar se reconoce y no queda repetido.' : '',
      textoQuedan(respaldo),
      j.resumen['meal.semanaActual']?.aparte ? 'El rol de comidas de la semana se queda como está aquí.' : '',
      deAntes.length ? 'De la lista de personal de ese archivo entran: ' + deAntes.join(', ') + '. Si alguien ya se había borrado, hay que volver a quitarlo.' : '',
      j.ajustes.length ? 'Se toman del archivo porque aquí siguen de fábrica: ' + j.ajustes.join(', ') + '.' : '',
      nuevosSinId ? 'El archivo es de una versión antigua: ' + nuevosSinId + ' registro(s) no se encontraron iguales. Si alguno se corrigió o se borró después del respaldo, quedará repetido.' : '',
      respaldo.omitidos ? 'Renglones dañados que se omiten: ' + respaldo.omitidos + '.' : '',
      !conNube && !sync.sinNube ? 'No se pudo consultar la nube. Si algo de esto ya se borró o se corrigió en otro equipo, se acomodará al sincronizar.' : '',
    ].filter(Boolean));
    if (quien === 'igual') return restaurar(respaldo);
    if (quien !== 'juntar') { toast('Importación cancelada. No se cambió nada.'); return; }
    await esperarSincronizacion();
    if (visto(calcular()) !== visto(j)) { toast('Mientras veías la ventana llegaron cambios. Revisa los números otra vez.', 'err'); continue; }
    return aplicarYRecargar(() => calcular().plan, 'Respaldo juntado');
  }
}

let restaurando = false;

async function intentar(hacer) {
  if (restaurando) return;
  restaurando = true;
  try {
    await recuperacion.revisada; // el diario de la restauración anterior ya quedó resuelto
    await hacer();
  } catch (error) {
    if (!(error instanceof Alto)) console.error('[Respaldo]', error);
    toast(error instanceof Alto ? error.message
      : error.cambio ? 'Los datos cambiaron mientras se hacía la copia. Inténtalo de nuevo. No se cambió nada.'
        : lleno(error) ? 'No hay espacio suficiente en este equipo para importar. No se cambió nada.' : 'No se pudo importar. No se cambió nada.', 'err');
  } finally { restaurando = false; }
}

/** Importa un respaldo elegido: revisa, enseña qué cambiaría, guarda una copia de lo actual, aplica todo o nada y recarga la app. */
export async function importData(e) {
  const campo = e?.target, archivo = campo?.files?.[0];
  if (!archivo) return;
  await intentar(async () => {
    let texto;
    try { texto = await leerTexto(archivo); } catch { throw new Alto('No se pudo leer el archivo. No se cambió nada.'); }
    if (esArchivoPreventivos(texto)) { recibirPreventivos(texto); return; } // no es un respaldo: tiene su propia ventana
    const respaldo = leerArchivo(texto);
    if (!respaldo.ok) throw new Alto(respaldo.error);
    await juntar(respaldo);
  });
  if (campo && 'value' in campo) campo.value = ''; // permite volver a elegir el mismo archivo
}

/** Botón del panel de sincronización: solo se ve si hay una copia de antes de la última restauración. */
export async function iniciarCopiaPrevia() {
  const caja = document.getElementById('copiaPrevia'), boton = document.getElementById('copiaPreviaBtn');
  if (!caja || !boton) return;
  await recuperacion.revisada;
  if (!recuperacion.fechaCopia) return;
  const titulo = 'Volver a lo que había antes de importar (' + fechaLegible(recuperacion.fechaCopia) + ')';
  boton.textContent = titulo;
  caja.hidden = false;
  boton.addEventListener('click', () => intentar(async () => {
    const respaldo = leerArchivo(await leerCopiaPrevia(abrirBase(window.indexedDB, 30000)));
    if (!respaldo.ok) throw new Alto(respaldo.error);
    await restaurar(respaldo, titulo);
  }));
}
