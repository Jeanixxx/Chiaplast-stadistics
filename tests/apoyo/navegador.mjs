// Un equipo de prueba en el navegador: sirve dist/ con la nube falsa (supabase-falso.js) y deja mover el reloj y llenar la memoria.
// No se conecta a nada. Requiere `npm run build` y Playwright; si no está, termina con aviso.
import { build } from 'esbuild';
import { createServer } from 'node:http';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const DIST = resolve('dist');
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
export const espera = ms => new Promise(r => setTimeout(r, ms));

/** Tabla de la nube en memoria. */
export class Nube {
  filas = new Map();
  sinSubida = false; // true: la red falla al subir
  leer(texto) {
    const { desde, orden, limite } = JSON.parse(texto);
    let filas = [...this.filas.values()];
    if (orden) filas.sort((a, b) => (a.id < b.id ? -1 : 1));
    if (desde !== null) filas = filas.filter(f => f.id > desde);
    return JSON.stringify({ total: this.filas.size, filas: filas.slice(0, Math.min(1000, limite ?? Infinity)) });
  }
  escribir(texto, soloNuevas) { if (this.sinSubida) throw new Error('Failed to fetch'); JSON.parse(texto).forEach(f => { if (!soloNuevas || !this.filas.has(f.id)) this.filas.set(f.id, f); }); }
  de(coleccion, borrados = false) { return [...this.filas.values()].filter(f => f.datos.collection === coleccion && !!f.datos.deleted === borrados); }
}

/** Corre antes que la app: reloj corrido según localStorage['prueba-salto'] y memoria llena si window.__lleno. */
function trucos() {
  const Real = Date, salto = () => { try { return Number(localStorage.getItem('prueba-salto') || 0); } catch { return 0; } };
  window.Date = class Date extends Real {
    constructor(...a) { if (a.length) super(...a); else super(Real.now() + salto()); }
    static now() { return Real.now() + salto(); }
  };
  const guardar = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) {
    if (window.__lleno && this === window.localStorage) throw new DOMException('lleno', 'QuotaExceededError');
    return guardar.call(this, k, v);
  };
}

export async function preparar(nombre) {
  let chromium;
  try {
    const spec = process.env.PLAYWRIGHT_MODULE || 'playwright';
    const mod = await import(isAbsolute(spec) ? pathToFileURL(spec).href : spec);
    chromium = mod.chromium ?? mod.default?.chromium;
  } catch {
    console.log(`[${nombre}] Playwright no disponible: prueba omitida.`);
    process.exit(0);
  }
  const { version } = JSON.parse(await readFile('package.json', 'utf8'));
  const paquete = join(await mkdtemp(join(tmpdir(), 'chiaplast-' + nombre + '-')), 'app.js');
  await build({
    entryPoints: [resolve('src/main.js')], bundle: true, format: 'iife', target: ['es2020'], outfile: paquete, logLevel: 'warning',
    define: { __CHIAPLAST_VERSION__: JSON.stringify(version) },
    alias: { '@supabase/supabase-js': resolve('tests/apoyo/supabase-falso.js') },
  });
  const server = createServer(async (req, res) => {
    const path = req.url.split('?')[0] === '/' ? '/index.html' : req.url.split('?')[0];
    try {
      const body = await readFile(path === '/app.js' ? paquete : join(DIST, path));
      res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' });
      res.end(body);
    } catch { res.writeHead(404).end(); }
  }).listen(0);
  await new Promise(r => server.once('listening', r));
  const base = `http://localhost:${server.address().port}`;
  const browser = await chromium.launch({ args: ['--no-sandbox'] });

  /** Un equipo: contexto propio (su propio localStorage), hora de México. fecha: «2026-12-14T21:00» de ese equipo. */
  async function equipo(nube = new Nube(), { sesion = false, guardado = {}, fecha = '', ancho = 1280, alto = 900 } = {}) {
    const context = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: true, viewport: { width: ancho, height: alto }, timezoneId: 'America/Mexico_City' });
    await context.addInitScript(trucos);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const e = { context, page, errores: [], preguntas: [] };
    page.on('pageerror', err => e.errores.push(err.message));
    page.on('dialog', d => { e.preguntas.push(d.message()); d.accept().catch(() => {}); });
    await page.exposeFunction('nubeLeer', t => nube.leer(t));
    await page.exposeFunction('nubeEscribir', (t, soloNuevas) => nube.escribir(t, soloNuevas));
    await page.exposeFunction('nubeVersion', () => null);
    e.abrir = async () => {
      await page.goto(base + '/index.html', { waitUntil: 'load' });
      await page.waitForFunction(() => typeof window.saveEvent === 'function' && typeof window.mtAddTask === 'function');
    };
    /** Pone el reloj del equipo en esa fecha y hora locales. */
    e.reloj = f => page.evaluate(t => {
      localStorage.removeItem('prueba-salto');
      const [y, m, d, h, min] = t.split(/\D/).map(Number);
      localStorage.setItem('prueba-salto', String(new Date(y, m - 1, d, h, min).getTime() - Date.now()));
    }, f);
    await page.goto(base + '/icons/chiaplast.svg');
    await page.evaluate(g => { for (const [k, v] of Object.entries(g)) localStorage.setItem(k, v); },
      { SL_CMMS_STATE: JSON.stringify({ area: '__ALL__', period: 'day' }), ...guardado, ...(sesion ? { 'prueba-sesion': '1' } : {}) });
    if (fecha) await e.reloj(fecha);
    await e.abrir();
    e.db = () => page.evaluate(() => JSON.parse(localStorage.getItem('SL_CMMS_DB_v2')));
    e.ir = v => page.evaluate(x => { document.querySelector(`.nav button[data-view="${x}"]`).click(); }, v);
    /** Con sesión: espera a que se quiten la pantalla de acceso y el cargador. */
    e.despejar = () => page.waitForFunction(() => document.getElementById('chiaplastAuthGate').hidden && !document.getElementById('bootLoader'));
    e.texto = id => page.evaluate(x => (document.getElementById(x)?.textContent || '').replace(/\s+/g, ' ').trim(), id);
    e.valor = id => page.evaluate(x => document.getElementById(x)?.value, id);
    /** Escribe en los campos como la persona (avisa del cambio). */
    e.poner = campos => page.evaluate(c => { for (const [id, v] of Object.entries(c)) { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); } }, campos);
    /** Toca un botón por su texto exacto dentro de un elemento. */
    e.boton = (texto, dentro = 'body') => page.evaluate(([t, s]) => {
      const b = [...document.querySelector(s).querySelectorAll('button')].find(x => x.textContent.trim() === t);
      if (!b) throw new Error('No está el botón «' + t + '» en ' + s);
      b.click();
    }, [texto, dentro]);
    e.llena = si => page.evaluate(x => { window.__lleno = x; }, si);
    e.sincronizar = async () => {
      await page.evaluate(() => document.getElementById('cpSyncManual').click());
      await espera(300);
      await page.waitForFunction(() => /completada|Error/.test(document.getElementById('supabaseSyncStatus').textContent));
    };
    e.respaldo = async () => {
      const [descarga] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => { window.exportData(); })]);
      return readFile(await descarga.path(), 'utf8');
    };
    e.elegir = texto => page.setInputFiles('#importFile', { name: 'respaldo.json', mimeType: 'application/json', buffer: Buffer.from(texto) });
    /** Elige el archivo y espera la ventana «Esto va a cambiar». Devuelve sus números: {events: 'nuevos/cambian/quedan', ...}. */
    e.ventana = async texto => {
      await e.elegir(texto);
      await page.waitForFunction(() => document.querySelector('#modal.open #importarJuntar'));
      return page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#importarTabla tr')].map(t => [t.dataset.clave, [...t.querySelectorAll('td')].slice(1).map(x => x.textContent).join('/')])));
    };
    e.tocar = id => page.evaluate(x => document.getElementById(x).click(), id);
    e.aviso = texto => page.waitForFunction(t => document.getElementById('toast')?.textContent.includes(t), texto);
    e.evento = (desc, minutos = 30) => page.evaluate(([d, m]) => { window.openModal('event'); document.getElementById('e_min').value = m; document.getElementById('e_d').value = d; window.saveEvent(); }, [desc, minutos]);
    return e;
  }

  const failures = [];
  const check = (ok, msg) => { if (!ok) failures.push(msg); console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); };
  /** Un grupo de pruebas: si se rompe a la mitad cuenta como falla y sigue con el siguiente. */
  const caso = async (titulo, hacer) => { console.log('\n' + titulo); try { await hacer(); } catch (error) { check(false, titulo + ': ' + (error?.message || error)); } };
  const terminar = async () => {
    await browser.close();
    server.close();
    if (failures.length) { console.error(`\n${failures.length} prueba(s) fallida(s)`); process.exit(1); }
    console.log(`\n${nombre} OK`);
    process.exit(0);
  };
  return { equipo, check, caso, terminar, conPantalla: !chromium.sinPantalla };
}
