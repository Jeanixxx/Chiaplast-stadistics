/**
 * Módulo: features/actualizacion.js — aviso de versión nueva y revisión de conteos tras actualizar.
 * El aviso sale de statistics.json en el almacén privado de Supabase. Si falta, falla o viene mal, no se dice nada.
 */
import { services } from '../core/services.js';

import { state } from '../core/state.js';

import { toast } from '../core/ui.js';

import { VERSION, compararVersiones } from '../core/version.js';

import { abrirFuera, esAndroid } from '../core/descargas.js';

import { contarDb, faltantes } from '../data/respaldo.js';

import { exportData } from './respaldo.js';

const CLAVE_VISTA = 'SL_VERSION_VISTA';
const CADA = 6 * 60 * 60 * 1000;

const plataforma = () => esAndroid() ? 'android' : /\bElectron\//.test(navigator.userAgent) ? 'windows' : 'web';

/** Valida el archivo publicado. Devuelve {version, notas, archivo} para esta plataforma, o null. */
export function leerAviso(texto, tipo, actual) {
  let r;
  try { r = JSON.parse(texto); } catch { return null; }
  if (!r || typeof r !== 'object' || typeof r.version !== 'string') return null;
  if (!(compararVersiones(r.version, actual) > 0)) return null;
  const notas = typeof r.notas === 'string' ? r.notas.trim().slice(0, 300) : '';
  if (tipo === 'web') return { version: r.version, notas, archivo: '' };
  const a = r[tipo];
  const bien = a && typeof a === 'object' && typeof a.archivo === 'string' && /^[\w][\w.-]{0,120}\.(exe|apk)$/i.test(a.archivo)
    && typeof a.sha256 === 'string' && /^[0-9a-f]{64}$/i.test(a.sha256);
  return bien ? { version: r.version, notas, archivo: a.archivo } : null;
}

let aviso = null;
let ultimaRevision = 0;
let ocupado = false;

async function revisarVersion() {
  if (Date.now() - ultimaRevision < CADA) return;
  ultimaRevision = Date.now();
  try {
    const nuevo = leerAviso(await services.leerVersionPublicada(), plataforma(), VERSION);
    if (!nuevo) return;
    const primera = aviso?.version !== nuevo.version;
    aviso = nuevo;
    const caja = document.getElementById('updateNotice'), texto = document.getElementById('updateNoticeText');
    if (!caja || !texto) return;
    texto.textContent = 'Hay una versión nueva (' + nuevo.version + ').' + (nuevo.notas ? ' ' + nuevo.notas : '');
    caja.hidden = false;
    if (primera) toast('Hay una versión nueva (' + nuevo.version + ')');
  } catch { /* sin red o sin publicar: silencio */ }
}

async function actualizar() {
  if (!aviso || ocupado) return;
  ocupado = true;
  try {
    if (services.estadoSync().pendientes) await services.sincronizarAhora();
    const estado = services.estadoSync();
    if (!estado.sesion || estado.ocupada || estado.pendientes) {
      toast('Faltan cambios por subir a la nube. Sincroniza y vuelve a intentarlo.', 'err');
      return;
    }
    if (!await exportData()) return;
    if (plataforma() === 'web') {
      toast('Respaldo descargado. Cierra esta página y vuelve a abrirla para usar la versión nueva.');
      return;
    }
    const enlace = await services.enlaceInstalador(aviso.archivo).catch(() => null);
    const abierto = enlace && (await abrirFuera(enlace)).ok;
    if (abierto) toast('Se descarga el instalador. Ábrelo cuando termine, sin desinstalar la app.');
    else toast('No se pudo abrir la descarga. Inténtalo más tarde.', 'err');
  } finally { ocupado = false; }
}

/** Guarda cuántos registros había con esta versión; se llama en cada guardado. */
function anotarConteo() {
  try { localStorage.setItem(CLAVE_VISTA, JSON.stringify({ version: VERSION, conteo: contarDb(state.db) })); } catch {}
}

/** Al abrir por primera vez una versión distinta: compara con lo último que se anotó. Llamar antes del primer guardado. */
function revisarTrasActualizar() {
  let antes = null;
  try { antes = JSON.parse(localStorage.getItem(CLAVE_VISTA) || 'null'); } catch {}
  if (!antes || typeof antes.version !== 'string' || antes.version === VERSION) return;
  const menos = faltantes(antes.conteo, contarDb(state.db));
  if (!menos.length) return;
  const modal = document.getElementById('modal'), titulo = document.getElementById('modalTitle'), cuerpo = document.getElementById('modalBody');
  if (!modal || !titulo || !cuerpo) return;
  titulo.textContent = 'Faltan datos después de actualizar';
  const p = document.createElement('p');
  p.textContent = 'Con la versión ' + antes.version + ' había más registros: ' + menos.map(m => m.etiqueta + ' ' + m.antes + ' (ahora ' + m.ahora + ')').join(', ') + '. Si tienes un respaldo, puedes restaurarlo.';
  const acciones = document.createElement('div');
  acciones.className = 'actions mt';
  const boton = document.createElement('button');
  boton.className = 'btn primary';
  boton.textContent = 'Restaurar un respaldo';
  boton.addEventListener('click', () => { services.closeModal(); document.getElementById('importFile')?.click(); });
  acciones.append(boton);
  cuerpo.replaceChildren(p, acciones);
  modal.classList.add('open');
}

export function iniciarActualizacion() {
  revisarTrasActualizar();
  document.getElementById('updateNoticeBtn')?.addEventListener('click', actualizar);
  Object.assign(services, { trasSincronizar: revisarVersion, anotarConteo });
}
