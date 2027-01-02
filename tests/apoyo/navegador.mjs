// Un equipo de prueba en el navegador: sirve dist/ con la nube falsa (supabase-falso.js) y deja mover el reloj y llenar la memoria.
// No se conecta a nada. Requiere `npm run build` y Playwright; si no está, termina con aviso.
import { build } from 'esbuild';
import { createServer } from 'node:http';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
// La prueba y el navegador usan la misma hora: la de la planta. Si no, de noche en GitHub ya es mañana y «hoy» no coincide.
process.env.TZ = 'America/Mexico_City';

const DIST = resolve('dist');
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
export const espera = ms => new Promise(r => setTimeout(r, ms));

/** jsonb devuelve los campos en otro orden (por longitud del nombre). */
const comoJsonb = v => (Array.isArray(v) ? v.map(comoJsonb) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort((a, b) => a.length - b.length || (a < b ? -1 : 1)).map(k => [k, comoJsonb(v[k])])) : v);

/** La nube en memoria: la tabla de siempre (filas) y, si se crea, la nueva (nuevas). */
export class Nube {
  filas = new Map();
  nuevas = null;       // new Map() al «correr» 1-tabla-nueva.sql
  tope = 1000;         // filas por respuesta, como la API real
  sinSubida = false;   // true: la red falla al subir
  soloLectura = false; // true: 2-cerrar-tabla-vieja.sql
  jsonb = false;
  cortarEn = 0;        // la red se corta en esa lectura, contando desde ahora
  alGuardar = null;    // se llama con cada fila que sí entra: (fila, usuario)
  alLeer = null;       // se llama antes de cada lectura: (tabla, desde)
  lecturas = 0;
  envios = [];         // [{ tabla, n }]
  buzon = null;        // [] al «correr» supabase/etapa-6/1-tablets.sql: lo que mandan las tablets
  tablets = [];        // las dadas de alta: { nombre, activa, equipo, version, pendientes, visto_en, ultimo_envio }
  etapa7 = false;      // true al «correr» supabase/etapa-7/1-pendientes.sql: la clase pendiente y las columnas pendientes_en, areas y suena
  sinSuena = false;    // true: se corrió cuando todavía no traía la columna suena
  cuentas = {};        // correo -> usuario, para entrar; un usuario que empieza con «tablet» es de una tablet
  sinBuzon = '';       // 'red' o 'permiso': falla solo la lectura de lo de las tablets
  lecturasBuzon = 0;
  permisos = null;     // new Set() al «correr» supabase/etapa-7/4-costos-y-comidas.sql: las cuentas que ven todo; vacía = nadie ha cerrado nada
  cerrados = ['config.finanzas', 'meal.historial', 'meal.semanaActual', 'meal.rol'];
  rpcCaida = '';       // la pregunta de permisos falla con ese mensaje
  /** ¿Esa cuenta no ve ni cambia esa fila? */
  oculta(usuario, fila) { return !!this.permisos?.size && !this.permisos.has(usuario) && this.cerrados.includes(fila?.datos?.collection); }
  /** Una tablet deja renglones: { llave, clase, fecha, registro, orden?, recibido_en?, usuario? }. La llave repetida no entra otra vez. usuario: nombre de la tablet; sin él, una activa. */
  dejar(...renglones) {
    if (!this.etapa7 && renglones.some(r => r.clase === 'pendiente')) throw new Error('Esa nube no recibe pendientes: falta la etapa 7');
    if (renglones.some(r => r.clase === 'pendiente' && Buffer.byteLength(JSON.stringify(r.registro)) > 20000)) throw new Error('violates check constraint "chiaplast_tablet_envios_pendiente_corto"');
    renglones.forEach(r => { if (!this.buzon.some(x => x.llave === r.llave)) this.buzon.push({ equipo: 'K7', recibido_en: new Date(Date.UTC(2027, 0, 9, 12, 0, this.buzon.length)).toISOString(), orden: Math.max(0, ...this.buzon.map(x => x.orden)) + 1, ...r }); });
  }
  /** Un cambio que una tablet le hace a un pendiente, como renglón del buzón. */
  static pendiente(tipo, id, cambios, mas = {}, suyo = {}) {
    const modificado = mas.modificado || new Date(Date.UTC(2027, 0, 9, 12, 0, 0, Nube.hechos++)).toISOString(), registro = { v: 1, tipo, id, modificado, cambios, ...mas };
    return { llave: ['pendiente', tipo, id, modificado, String(Nube.hechos).padStart(6, '0')].join('|'), clase: 'pendiente', fecha: '2027-01-09', registro, ...suyo };
  }
  static hechos = 0;
  /** Lo que recibe la tablet, con los mismos campos que chiaplast_tablet_pendientes (supabase/etapa-7); queda anotado cuándo lo pidió. suena: si en ella un aviso puede sonar. */
  pedirPendientes(nombre, areas, ahora = new Date().toISOString(), suena = null) {
    const t = this.tablets.find(x => x.nombre === nombre), tipo = { kanban: 'tarea', reminders: 'recordatorio' }, seVe = ['id', 'title', 'machine', 'machineLabel', 'due', 'owner', 'details', 'status', 'date', 'time', 'done', 'createdAt', 'tarea', 'estadoEn', 'editadoEn', 'updatedAt'], filas = [...(this.nuevas || this.filas).values()].filter(f => tipo[f.datos.collection]).sort((a, b) => (a.actualizado_en > b.actualizado_en ? -1 : 1));
    if (!t || t.activa === false) throw Object.assign(new Error('Esta cuenta no es de una tablet activa.'), { code: '42501' });
    Object.assign(t, { pendientes_en: ahora, visto_en: ahora, areas, ...(this.sinSuena ? {} : { suena }) });
    const hace = dias => new Date(Date.parse(ahora) - dias * 86400000).toISOString(), por = new Map(filas.map(f => [f.id, f.datos])), cuantos = new Map();
    // Sin lo que una computadora ya recogió, sin las tablets desactivadas y hasta 400 por tablet, los más nuevos.
    const sueltos = this.buzon.filter(f => { const d = f.clase === 'pendiente' ? por.get(f.registro?.nube) : null; return f.clase === 'pendiente' && this.tablets.find(x => x.nombre === f.usuario)?.activa !== false && !d?.deleted && !(d?.record.envio >= f.orden); })
      .sort((a, b) => b.orden - a.orden).filter(f => { const n = (cuantos.get(f.usuario) || 0) + 1; cuantos.set(f.usuario, n); return n <= 400; }).reverse();
    return { hora: ahora, pendientes: filas.filter(f => !f.datos.deleted && !((f.datos.record.status === 'done' || f.datos.record.done === true) && f.actualizado_en < hace(30))).slice(0, 1000).map(f => ({ nube: f.id, tipo: tipo[f.datos.collection], actualizado: f.datos.clientUpdatedAt, envio: f.datos.record.envio ?? null, registro: Object.fromEntries(Object.entries(f.datos.record).filter(([k]) => seVe.includes(k))) })),
      borrados: filas.filter(f => f.datos.deleted && f.actualizado_en > hace(90)).slice(0, 2000).map(f => f.id), envios: sueltos.map(({ orden, recibido_en, registro }) => ({ orden, recibido_en, registro })) };
  }
  leerDeTablets({ tabla, igual, mayor, por, limite, columnas = '' }) {
    this.lecturasBuzon++;
    if (this.sinBuzon === 'red') return JSON.stringify({ error: 'Failed to fetch' });
    if (this.sinBuzon === 'permiso') return JSON.stringify({ error: { code: '42501', message: 'permission denied for table ' + tabla } });
    if (!this.buzon) return JSON.stringify({ error: { code: 'PGRST205', message: 'Could not find the table' } });
    const falta = tabla !== 'chiaplast_tablets' ? '' : !this.etapa7 && /pendientes_en/.test(columnas) ? 'pendientes_en' : (!this.etapa7 || this.sinSuena) && /suena/.test(columnas) ? 'suena' : '';
    if (falta) return JSON.stringify({ error: { code: '42703', message: `column chiaplast_tablets.${falta} does not exist` } });
    const filas = (tabla === 'chiaplast_tablets' ? this.tablets : this.buzon).filter(f => Object.entries(igual).every(([k, v]) => f[k] === v) && Object.entries(mayor).every(([k, v]) => f[k] > v));
    return JSON.stringify({ total: filas.length, filas: filas.sort((a, b) => (a[por] < b[por] ? -1 : 1)).slice(0, Math.min(this.tope, limite ?? Infinity)) });
  }
  rpc(nombre, usuario) {
    if (this.sinBuzon === 'red') return JSON.stringify({ data: null, error: { message: 'Failed to fetch' } });
    if (nombre === 'chiaplast_cerrado_para_mi' && this.rpcCaida) return JSON.stringify({ data: null, error: { message: this.rpcCaida } });
    if (nombre === 'chiaplast_cerrado_para_mi' && this.permisos) return JSON.stringify({ data: this.permisos.size && !this.permisos.has(usuario) ? this.cerrados : [], error: null });
    return JSON.stringify(this.buzon && nombre === 'chiaplast_es_tablet' ? { data: usuario.startsWith('tablet'), error: null } : { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } });
  }
  tabla(nombre) { return nombre === 'chiaplast_registros' ? this.nuevas : this.filas; }
  async leer(texto) {
    const pide = JSON.parse(texto), { tabla, desde, orden, limite, id } = pide, filasTabla = this.tabla(tabla);
    if (/^chiaplast_tablet/.test(tabla)) return this.leerDeTablets(pide);
    this.lecturas++;
    await this.alLeer?.(tabla, desde);
    if (this.cortarEn && --this.cortarEn === 0) return JSON.stringify({ error: 'Failed to fetch' });
    if (!filasTabla) return JSON.stringify({ error: { code: 'PGRST205', message: 'Could not find the table' } });
    let filas = [...filasTabla.values()].filter(f => !this.oculta(pide.usuario, f)); // ni salen ni se cuentan
    if (id !== null) filas = filas.filter(f => f.id === id);
    const total = filas.length;
    if (orden) filas.sort((a, b) => (a.id < b.id ? -1 : 1));
    if (desde !== null) filas = filas.filter(f => f.id > desde);
    return JSON.stringify({ total, filas: filas.slice(0, Math.min(this.tope, limite ?? Infinity)) });
  }
  async escribir(texto, soloNuevas, tabla, usuario = '') {
    if (this.sinSubida) throw new Error('Failed to fetch');
    const destino = this.tabla(tabla), pide = JSON.parse(texto);
    if (!destino) return { error: { code: 'PGRST205', message: 'Could not find the table' } };
    if (this.soloLectura && destino === this.filas) return { error: { code: '42501', message: 'permission denied for table chiaplast_reportes' } };
    if (new Set(pide.map(f => f.id)).size < pide.length) return { error: { code: '21000', message: 'ON CONFLICT DO UPDATE command cannot affect row a second time' } };
    this.envios.push({ tabla, n: pide.length });
    await this.alEscribir?.(pide, tabla);
    const filas = pide.filter(f => !this.oculta(usuario, f)); // lo cerrado se ignora sin error
    if (filas.some(f => this.oculta(usuario, destino.get(f.id)))) return { error: { code: '42501', message: 'new row violates row-level security policy' } };
    filas.forEach(f => { if (soloNuevas && destino.has(f.id)) return; this.alGuardar?.(f, usuario); destino.set(f.id, { ...destino.get(f.id), ...f, datos: this.jsonb ? comoJsonb(f.datos) : f.datos }); });
  }
  /** Cambiar por identificador. Como en PostgreSQL, el permiso se revisa aunque no haya ninguna fila con ese identificador. */
  async cambiar(texto, id, tabla, usuario = '') {
    if (this.sinSubida) throw new Error('Failed to fetch');
    const destino = this.tabla(tabla);
    if (this.soloLectura && destino === this.filas) return { error: { code: '42501', message: 'permission denied for table chiaplast_reportes' } };
    if (destino.has(id) && !this.oculta(usuario, destino.get(id))) destino.set(id, { ...destino.get(id), ...JSON.parse(texto) });
  }
  de(coleccion, borrados = false, tabla = this.filas) { return [...tabla.values()].filter(f => f.datos.collection === coleccion && !!f.datos.deleted === borrados); }
  nueva(coleccion, borrados = false) { return this.de(coleccion, borrados, this.nuevas); }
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
  const paquete = join(await mkdtemp(join(tmpdir(), 'chiaplast-' + nombre + '-')), 'app.js'), armar = (outfile, prueba) => build({
    entryPoints: [resolve('src/main.js')], bundle: true, format: 'iife', target: ['es2020'], outfile, logLevel: 'warning',
    define: { __CHIAPLAST_VERSION__: JSON.stringify(version), ...(prueba ? { __CHIAPLAST_PRUEBA__: 'true' } : {}) },
    alias: { '@supabase/supabase-js': resolve('tests/apoyo/supabase-falso.js') },
  });
  await armar(paquete);
  let paquetePrueba = null; // la compilación de prueba, en /prueba/
  const server = createServer(async (req, res) => {
    const dePrueba = req.url.startsWith('/prueba/'), pedido = req.url.split('?')[0].replace(/^\/prueba(?=\/)/, ''), path = pedido === '/' ? '/index.html' : pedido;
    try {
      const body = await readFile(path === '/app.js' ? (dePrueba ? paquetePrueba : paquete) : join(DIST, path));
      res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' });
      res.end(body);
    } catch { res.writeHead(404).end(); }
  }).listen(0);
  await new Promise(r => server.once('listening', r));
  const base = `http://localhost:${server.address().port}`;
  const browser = await chromium.launch({ args: ['--no-sandbox'] });

  /** Un equipo: contexto propio (su propio localStorage), hora de México. fecha: «2026-12-14T21:00» de ese equipo. */
  async function equipo(nube = new Nube(), { sesion = false, guardado = {}, fecha = '', ancho = 1280, alto = 900, prueba = false, conBuzon = true } = {}) {
    if (prueba && !paquetePrueba) { await armar(paquete.replace(/app\.js$/, 'prueba.js'), true); paquetePrueba = paquete.replace(/app\.js$/, 'prueba.js'); }
    const context = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: true, viewport: { width: ancho, height: alto }, timezoneId: 'America/Mexico_City' });
    await context.addInitScript(trucos);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const e = { context, page, errores: [], preguntas: [] };
    page.on('pageerror', err => e.errores.push(err.message));
    page.on('dialog', d => { e.preguntas.push(d.message()); d.accept().catch(() => {}); });
    await page.exposeFunction('nubeLeer', t => nube.leer(t));
    await page.exposeFunction('nubeEscribir', (t, soloNuevas, tabla, usuario) => nube.escribir(t, soloNuevas, tabla, usuario));
    await page.exposeFunction('nubeCambiar', (t, id, tabla, usuario) => nube.cambiar(t, id, tabla, usuario));
    await page.exposeFunction('nubeNueva', () => true); // la falsa pregunta a la nube de la prueba si la tabla nueva existe
    await page.exposeFunction('nubeVersion', () => null);
    if (conBuzon) { // false: una app de antes de la 1.7.0, que no conoce el buzón
      await page.exposeFunction('nubeTablets', () => true);
      await page.exposeFunction('nubeRpc', (nombre, usuario) => nube.rpc(nombre, usuario));
    }
    await page.exposeFunction('nubeEntrar', correo => nube.cuentas[correo] || (Object.keys(nube.cuentas).length ? '' : null));
    e.abrir = async () => {
      await page.goto(base + (prueba ? '/prueba/index.html' : '/index.html'), { waitUntil: 'load' });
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
  /** Un grupo de pruebas: si se rompe a la mitad cuenta como falla y sigue con el siguiente. CASOS='^(1|2)\\)' corre solo esos. */
  const caso = async (titulo, hacer) => { if (process.env.CASOS && !new RegExp(process.env.CASOS).test(titulo)) return; console.log('\n' + titulo); try { await hacer(); } catch (error) { check(false, titulo + ': ' + (error?.message || error)); } };
  const terminar = async () => {
    await browser.close();
    server.close();
    if (failures.length) { console.error(`\n${failures.length} prueba(s) fallida(s)`); process.exit(1); }
    console.log(`\n${nombre} OK`);
    process.exit(0);
  };
  return { equipo, check, caso, terminar, conPantalla: !chromium.sinPantalla };
}
