/**
 * Módulo: sync/nube-prueba.js — la nube a la que puede conectarse la versión de prueba. La versión normal no usa nada de aquí.
 * La persona escribe la dirección y la clave pública. La nube de trabajo no se acepta nunca, y su nombre no va escrito: se compara su huella.
 * Se guarda solo en este equipo, aparte de los datos: no va en el respaldo.
 */
import { esc, toast } from '../core/ui.js';

const CLAVE = 'SL_NUBE_PRUEBA_V1';
const HUELLA_DE_TRABAJO = '402082b1560d2dc330d9f7943f9d29f496c8bea022f321efd9ba69bf5f9cc144';
/** Lo que este equipo sabía de otra nube: borrados sin subir, tabla en uso, horas. Con una nueva se empieza de cero. */
const DE_OTRA_NUBE = ['SL_SUPABASE_PENDING_DELETIONS_V1', 'SL_SUPABASE_REVIVIDOS_V1', 'SL_SUPABASE_TABLEROS_V1', 'SL_SUPABASE_TABLA_NUEVA_V1'];

/** SHA-256 en el acto: crypto.subtle no existe al abrir la app como archivo. */
export function sha256(texto) {
  const primos = [];
  for (let n = 2; primos.length < 64; n++) if (!primos.some(p => n % p === 0)) primos.push(n);
  const fraccion = x => ((x - Math.floor(x)) * 4294967296) | 0, K = primos.map(p => fraccion(Math.cbrt(p))), h = primos.slice(0, 8).map(p => fraccion(Math.sqrt(p))), giro = (n, b) => (n >>> b) | (n << (32 - b));
  const bytes = new TextEncoder().encode(texto), total = ((bytes.length + 8 >> 6) + 1) * 64, b = new Uint8Array(total), v = new DataView(b.buffer);
  b.set(bytes);
  b[bytes.length] = 0x80;
  v.setUint32(total - 4, bytes.length * 8);
  for (let i = 0; i < total; i += 64) {
    const w = Array.from({ length: 16 }, (_, j) => v.getInt32(i + j * 4));
    for (let j = 16; j < 64; j++) w[j] = (w[j - 16] + (giro(w[j - 15], 7) ^ giro(w[j - 15], 18) ^ (w[j - 15] >>> 3)) + w[j - 7] + (giro(w[j - 2], 17) ^ giro(w[j - 2], 19) ^ (w[j - 2] >>> 10))) | 0;
    const s = h.slice();
    w.forEach((palabra, j) => {
      const t1 = (s[7] + (giro(s[4], 6) ^ giro(s[4], 11) ^ giro(s[4], 25)) + ((s[4] & s[5]) ^ (~s[4] & s[6])) + K[j] + palabra) | 0, t2 = ((giro(s[0], 2) ^ giro(s[0], 13) ^ giro(s[0], 22)) + ((s[0] & s[1]) ^ (s[0] & s[2]) ^ (s[1] & s[2]))) | 0;
      s.pop(); s.unshift((t1 + t2) | 0); s[4] = (s[4] + t1) | 0;
    });
    s.forEach((n, j) => { h[j] = (h[j] + n) | 0; });
  }
  return h.map(n => (n >>> 0).toString(16).padStart(8, '0')).join('');
}

/** ¿Es una llave que da permiso para todo? Esas nunca van en una app. */
function esSecreta(clave) {
  if (/^sb_secret_/i.test(clave)) return true;
  try { return JSON.parse(atob(clave.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role === 'service_role'; } catch { return false; }
}

/** { ok:true, url, clave } o { ok:false, error }. */
export function revisarNube(direccion, clavePublica) {
  const url = String(direccion || '').trim().toLowerCase().replace(/\/+$/, ''), clave = String(clavePublica || '').trim(), mal = error => ({ ok: false, error });
  const proyecto = url.match(/^https:\/\/([a-z0-9]{20})\.supabase\.co$/)?.[1];
  if (!proyecto && !/^http:\/\/localhost:\d{2,5}$/.test(url)) return mal('Esa dirección no es de un proyecto de Supabase. Cópiala completa del panel: empieza con https:// y termina en .supabase.co');
  if (proyecto && sha256(proyecto) === HUELLA_DE_TRABAJO) return mal('Esa es la nube de trabajo. La versión de prueba no se conecta a ella: usa otro proyecto.');
  if (!clave) return mal('Falta la clave pública del proyecto.');
  if (esSecreta(clave)) return mal('Esa es una clave secreta: da permiso para todo. Usa la clave pública (publishable o anon).');
  return { ok: true, url, clave };
}

/** La nube guardada en este equipo, revisada otra vez, o null. */
export function leerNubeDePrueba() {
  let guardada = null;
  try { guardada = JSON.parse(localStorage.getItem(CLAVE) || 'null'); } catch {}
  const r = guardada && revisarNube(guardada.url, guardada.clave);
  return r?.ok ? r : null;
}

/** Un renglón y un botón en el panel de sincronización. salir(): cierra la sesión en este equipo. */
export function ponerNubeDePrueba(actual, salir) {
  const panel = document.querySelector('#cpSyncPopover .cp-dock-actions');
  if (!panel) return;
  const caja = document.createElement('div');
  caja.id = 'nubePrueba';
  caja.style.marginTop = '8px';
  caja.innerHTML = actual ? `<p>Nube de prueba: ${esc(actual.url.replace(/^https?:\/\//, ''))}</p><div class="cp-dock-actions"><button type="button" data-quitar-nube>Quitar la nube de prueba</button></div>`
    : '<div class="cp-dock-actions"><button type="button" id="nubePruebaConectar">Conectar a una nube de prueba</button></div>';
  panel.after(caja);
  document.getElementById('nubePruebaConectar')?.addEventListener('click', preguntar);
  // La pantalla de acceso tapa el panel: sin cuenta en esa nube también hay que poder salir.
  if (actual) document.querySelector('#chiaplastAuthGate .cp-auth-foot')?.insertAdjacentHTML('beforeend', `<p>Nube de prueba: ${esc(actual.url.replace(/^https?:\/\//, ''))}</p><button type="button" class="btn" data-quitar-nube>Quitar la nube de prueba</button>`);
  document.querySelectorAll('[data-quitar-nube]').forEach(b => b.addEventListener('click', async () => {
    if (!confirm('¿Quitar la nube de prueba?\n\nLos datos se quedan en este dispositivo y ya no se envían a ningún lado.')) return;
    try { await salir(); } catch {}
    localStorage.removeItem(CLAVE);
    location.reload();
  }));
}

function preguntar() {
  const modal = document.getElementById('modal');
  document.getElementById('chiaplastSyncDock').dataset.open = 'false';
  document.getElementById('modalTitle').textContent = 'Conectar a una nube de prueba';
  document.getElementById('modalBody').innerHTML = `<p class="muted">Para probar con un proyecto de Supabase aparte. Nunca se conecta a la nube de trabajo.</p>
    <div class="field"><label for="npUrl">Dirección del proyecto</label><input id="npUrl" type="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://….supabase.co"></div>
    <div class="field mt"><label for="npClave">Clave pública</label><input id="npClave" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
    <div class="notice mt">Al entrar con una cuenta de esa nube, los datos de este dispositivo se suben ahí.</div>
    <div class="alert mt" id="npError" role="alert" hidden></div>
    <div class="actions mt"><button class="btn primary" type="button" id="npConectar">Conectar</button><button class="btn" type="button" id="npCancelar">Cancelar</button></div>`;
  modal.classList.add('open');
  document.getElementById('npCancelar').addEventListener('click', () => modal.classList.remove('open'));
  document.getElementById('npConectar').addEventListener('click', () => {
    const r = revisarNube(document.getElementById('npUrl').value, document.getElementById('npClave').value), aviso = document.getElementById('npError');
    aviso.hidden = r.ok;
    if (!r.ok) { aviso.textContent = r.error; return; }
    try { localStorage.setItem(CLAVE, JSON.stringify({ url: r.url, clave: r.clave })); } catch { toast('No se guardó: la memoria de este equipo está llena', 'err'); return; }
    DE_OTRA_NUBE.forEach(k => localStorage.removeItem(k));
    location.reload();
  });
}
