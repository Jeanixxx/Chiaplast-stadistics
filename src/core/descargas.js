/**
 * Entrega de archivos en un solo lugar.
 * - Web y Windows: descarga normal del navegador.
 * - Android: el WebView no descarga blobs, así que el archivo viaja en partes al código nativo
 *   (objeto ChiaplastAndroid, visible solo para la página de la app) y queda en Descargas/Chiaplast.
 */
const ANDROID_HOST = 'appassets.androidplatform.net';
const TROZO = 384 * 1024;

export function esAndroid() { return location.hostname === ANDROID_HOST; }

let turno = 0;
let puenteListo = null;
const esperando = new Map();

function puente() {
  const p = window.ChiaplastAndroid;
  if (!p || typeof p.postMessage !== 'function') return null;
  if (puenteListo !== p) {
    puenteListo = p;
    p.onmessage = ev => {
      let r;
      try { r = JSON.parse(ev.data); } catch { return; }
      const resolver = esperando.get(r.turno);
      if (resolver) { esperando.delete(r.turno); resolver(r); }
    };
  }
  return p;
}

/** Manda un mensaje al código nativo y espera su respuesta. limite=0: sin límite (la persona está eligiendo carpeta). */
function pedir(mensaje, limite = 30000) {
  const p = puente();
  if (!p) return Promise.resolve({ ok: false, error: 'Actualiza «Android System WebView» en Play Store para poder guardar archivos' });
  return new Promise(resolve => {
    const t = ++turno;
    esperando.set(t, resolve);
    if (limite) setTimeout(() => { if (esperando.delete(t)) resolve({ ok: false, error: 'El teléfono no respondió' }); }, limite);
    p.postMessage(JSON.stringify({ ...mensaje, turno: t }));
  });
}

function aBase64(blob) {
  return new Promise((resolve, reject) => {
    const lector = new FileReader();
    lector.onerror = () => reject(new Error('No se pudo leer el archivo'));
    lector.onload = () => { const s = String(lector.result); resolve(s.slice(s.indexOf(',') + 1)); };
    lector.readAsDataURL(blob);
  });
}

async function guardarEnAndroid(nombre, blob) {
  const id = String(Date.now()) + '-' + (turno + 1);
  const tipo = String(blob.type || '').split(';')[0].trim() || 'application/octet-stream';
  let r = await pedir({ op: 'iniciar', id, nombre, tipo, bytes: blob.size });
  for (let i = 0; r.ok && i < blob.size; i += TROZO) {
    r = await pedir({ op: 'parte', id, datos: await aBase64(blob.slice(i, i + TROZO)) });
  }
  if (r.ok) return pedir({ op: 'terminar', id }, 0);
  pedir({ op: 'cancelar', id });
  return r;
}

let cola = Promise.resolve();

/** Entrega el archivo. Resuelve a {ok, donde?, error?}; nunca lanza. En web el clic ocurre en el mismo instante, como antes. */
export function entregarArchivo(nombre, blob) {
  if (esAndroid()) {
    const tarea = cola.then(() => guardarEnAndroid(nombre, blob)).catch(e => ({ ok: false, error: e?.message || 'No se pudo guardar' }));
    cola = tarea;
    return tarea;
  }
  try {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = nombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 40000);
    return Promise.resolve({ ok: true });
  } catch (e) {
    return Promise.resolve({ ok: false, error: e?.message || 'No se pudo descargar' });
  }
}

/** Abre un enlace https en el navegador del sistema (instalador de una versión nueva). */
export function abrirFuera(url) {
  if (!/^https:\/\//.test(url)) return Promise.resolve({ ok: false });
  if (esAndroid()) return pedir({ op: 'abrir', url });
  window.open(url, '_blank', 'noopener');
  return Promise.resolve({ ok: true });
}
