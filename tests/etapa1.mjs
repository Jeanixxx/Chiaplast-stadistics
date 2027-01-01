// Pruebas en navegador de la etapa 1: versión, respaldo, lista vacía, nube, campos escapados y aviso.
// Usa dist/ con una nube falsa dentro de este proceso (tests/apoyo/supabase-falso.js); no se conecta a nada.
// Requiere `npm run build` y Playwright (si no está, se omite con aviso).
import { build } from 'esbuild';
import { createServer } from 'node:http';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const DIST = resolve('dist');
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const { version } = JSON.parse(await readFile('package.json', 'utf8'));

let chromium;
try {
  const spec = process.env.PLAYWRIGHT_MODULE || 'playwright';
  const mod = await import(isAbsolute(spec) ? pathToFileURL(spec).href : spec);
  chromium = mod.chromium ?? mod.default?.chromium;
} catch {
  console.log('[etapa1] Playwright no disponible: prueba omitida.');
  process.exit(0);
}

// La misma app, con la nube falsa en lugar de Supabase.
const paquete = join(await mkdtemp(join(tmpdir(), 'chiaplast-etapa1-')), 'app.js');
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

const failures = [];
const check = (ok, msg) => { if (!ok) failures.push(msg); console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); };
const espera = ms => new Promise(r => setTimeout(r, ms));

class Nube {
  filas = new Map();
  aviso = null;
  tope = 1000; // filas por respuesta, como la API real
  pisadas = 0;
  leer(texto) {
    const { desde, orden, limite } = JSON.parse(texto);
    let filas = [...this.filas.values()];
    if (orden) filas.sort((a, b) => (a.id < b.id ? -1 : 1));
    if (desde !== null) filas = filas.filter(f => f.id > desde);
    return JSON.stringify({ total: this.filas.size, filas: filas.slice(0, Math.min(this.tope, limite ?? Infinity)) });
  }
  escribir(texto, soloNuevas) {
    JSON.parse(texto).forEach(f => {
      const habia = this.filas.get(f.id);
      if (habia && soloNuevas) return;
      if (habia && habia.datos.clientUpdatedAt > f.datos.clientUpdatedAt) this.pisadas++;
      this.filas.set(f.id, f);
    });
  }
  de(coleccion, borrados = false) { return [...this.filas.values()].filter(f => f.datos.collection === coleccion && !!f.datos.deleted === borrados); }
  borrados() { return [...this.filas.values()].filter(f => f.datos.deleted).length; }
}

const browser = await chromium.launch({ args: ['--no-sandbox'] });

/** Un equipo: contexto propio (su propio localStorage). */
async function equipo(nube, { sesion = false, guardado = {} } = {}) {
  const context = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: true, viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const e = { context, page, errores: [], preguntas: [] };
  page.on('pageerror', err => e.errores.push(err.message));
  page.on('dialog', d => { e.preguntas.push(d.message()); d.accept().catch(() => {}); });
  await page.exposeFunction('nubeLeer', t => nube.leer(t));
  await page.exposeFunction('nubeEscribir', (t, soloNuevas) => nube.escribir(t, soloNuevas));
  await page.exposeFunction('nubeVersion', () => nube.aviso);
  // Primero una página en blanco del mismo sitio, para dejar listo el almacén antes de que arranque la app.
  await page.goto(base + '/icons/chiaplast.svg');
  await page.evaluate(g => { for (const [k, v] of Object.entries(g)) localStorage.setItem(k, v); }, { ...guardado, ...(sesion ? { 'prueba-sesion': '1' } : {}) });
  await page.goto(base + '/index.html', { waitUntil: 'load' });
  await page.waitForSelector('.nav button[data-view]', { state: 'attached' });
  e.db = () => page.evaluate(() => JSON.parse(localStorage.getItem('SL_CMMS_DB_v2')));
  e.todo = () => page.evaluate(() => JSON.stringify(Object.keys(localStorage).sort().map(k => [k, localStorage.getItem(k)])));
  e.sincronizar = async () => {
    await page.evaluate(() => document.getElementById('cpSyncManual').click());
    await espera(300);
    await page.waitForFunction(() => /completada|Error/.test(document.getElementById('supabaseSyncStatus').textContent));
  };
  e.respaldo = async () => {
    const [descarga] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => { window.exportData(); })]);
    return readFile(await descarga.path(), 'utf8');
  };
  // Desde la etapa 2 el botón ⇧ enseña primero «Esto va a cambiar»; aquí se prueba su opción de dejar el equipo igual que el archivo.
  e.elegir = texto => page.setInputFiles('#importFile', { name: 'respaldo.json', mimeType: 'application/json', buffer: Buffer.from(texto) });
  e.importar = async texto => {
    await e.elegir(texto);
    await page.waitForFunction(() => document.querySelector('#modal.open #importarIgual'));
    await page.evaluate(() => document.getElementById('importarIgual').click());
  };
  e.aviso = texto => page.waitForFunction(t => document.getElementById('toast')?.textContent.includes(t), texto);
  e.persona = nombre => page.evaluate(n => { window.openModal('person'); document.getElementById('per_n').value = n; window.savePerson(); }, nombre);
  e.evento = desc => page.evaluate(d => { window.openModal('event'); document.getElementById('e_min').value = 30; document.getElementById('e_d').value = d; window.saveEvent(); }, desc);
  e.vistas = () => page.evaluate(() => { const b = [...document.querySelectorAll('.nav button[data-view]')]; b.forEach(x => x.click()); return b.length; });
  return e;
}

// 1) Versión visible y equipo nuevo sin personas; todas las vistas con la lista vacía.
{
  const e = await equipo(new Nube());
  check(await e.page.evaluate(() => document.getElementById('appVersion').textContent) === 'Versión ' + version, 'muestra la versión ' + version);
  check((await e.db()).meal.employees.length === 0, 'equipo nuevo: lista de personas vacía');
  const n = await e.vistas();
  await e.page.evaluate(() => ['workOrder', 'event', 'pm', 'part', 'person'].forEach(t => window.openModal(t)));
  check(n >= 20 && !e.errores.length, `${n} vistas y 5 formularios sin errores con la lista vacía ${e.errores.slice(0, 2).join(' | ')}`);
  await e.context.close();
}

// 2) Respaldo de A, restaurado en B; un archivo cortado no cambia nada.
{
  const a = await equipo(new Nube());
  await a.persona("Persona D'Uno");
  await a.evento('falla de prueba ñ 🔧');
  await a.page.evaluate(() => { document.getElementById('mtTaskTitle').value = 'tarea'; window.mtAddTask(); window.togglePreventiveMachine('BM-1', true); localStorage.setItem('chiaplast-preventive-checklist-v1:2026-12-01', '{"BM-2":true}'); }); // la lista que dejaban las versiones anteriores
  const texto = await a.respaldo(), dbA = await a.db();
  const b = await equipo(new Nube());
  const antes = await b.todo();
  await b.elegir(texto.slice(0, Math.floor(texto.length / 2)));
  await b.aviso('Archivo incompleto o dañado');
  check(await b.todo() === antes && b.preguntas.length === 0, 'archivo cortado: avisa y no cambia nada');
  const copia = b.page.waitForEvent('download');
  await b.importar(texto);
  await b.aviso('Respaldo restaurado');
  check(/antes_de_restaurar/.test((await copia).suggestedFilename()) && b.preguntas.length === 1, 'antes de restaurar pregunta y descarga una copia');
  check(JSON.stringify(await b.db()) === JSON.stringify(dbA), 'B queda con el mismo contenido que A');
  const lista = await b.page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('chiaplast-preventive-checklist')).length);
  check(lista === 1, 'también viaja la lista de antes del Dashboard');
  check((await b.db()).pmChecks.some(r => r.origen === 'mano' && r.machine === 'BM-1'), 'y lo marcado hoy en el Dashboard va en la base');
  await a.context.close(); await b.context.close();
}

// 3) Un equipo nuevo y vacío no borra las personas de la nube; restaurar algo viejo tampoco borra lo nuevo.
{
  const nube = new Nube();
  const a = await equipo(nube, { sesion: true });
  for (const n of ['Persona Uno', 'Persona Dos', 'Persona Tres']) await a.persona(n);
  await a.evento('primera');
  await a.sincronizar();
  const viejo = await a.respaldo();
  const b = await equipo(nube, { sesion: true });
  await b.sincronizar();
  check((await b.db()).meal.employees.length === 3, 'el equipo nuevo recibe las 3 personas');
  await b.page.evaluate(() => { window.undoLastChange(); window.undoLastChange(); });
  await b.evento('segunda');
  await b.sincronizar();
  check(nube.de('meal.employees').length === 3 && nube.borrados() === 0, 'deshacer en el equipo nuevo no borra a nadie de la nube');
  await a.sincronizar();
  await a.importar(viejo);
  await a.aviso('Respaldo restaurado');
  await a.sincronizar();
  check(nube.de('events').length === 2 && nube.borrados() === 0 && (await a.db()).events.length === 2, 'restaurar un respaldo viejo no borra lo nuevo de la nube y lo vuelve a bajar');
  await a.context.close(); await b.context.close();
}

// 4) Registros con código en campos numéricos, identificadores y nombres: nada se ejecuta; un apóstrofo no rompe botones.
{
  const nube = new Nube(), malo = '"\'><img src=x onerror="window.__malo=1">', hoy = new Date().toISOString().slice(0, 10);
  const filas = {
    events: { date: hoy, machine: 'BK-1', type: 'Falla', desc: 'x', minutes: malo }, workOrders: { id: malo, date: hoy, machine: 'BK-1', fault: 'x', priority: 'Alta', status: 'Abierta', downtime: malo, technician: 'x' },
    parts: ['x', 'x', malo, malo, 'x'], negligencia: { fecha: malo, machine: 'BK-1', pieza: 'x', jefe: 'x', horas: malo, just: 'x' },
    kanban: { id: malo, title: 'x', status: 'todo' }, reminders: { id: malo, title: 'x', date: hoy }, technicalNotes: { id: malo, title: 'x', body: 'x' },
    'meal.employees': { id: malo, nombre: "Persona D'Uno" + malo, activo: true, ultimaFecha: malo, vecesAsignado: malo }, 'meal.historial': { fecha: malo, dia: 'x', turno: 'x', empleado: 'x' }, 'meal.semanaActual': { fecha: malo, dia: 'x', manana: 'x', tarde: 'x' },
  };
  let i = 0;
  for (const [collection, record] of Object.entries(filas)) {
    const id = '00000000-0000-4000-8000-' + String(++i).padStart(12, '0'), t = '2030-01-01T00:00:00Z';
    nube.filas.set(id, { id, datos: { _syncVersion: 1, collection, record, deleted: false, clientUpdatedAt: t }, actualizado_en: t });
  }
  const e = await equipo(nube, { sesion: true, guardado: { SL_CMMS_STATE: JSON.stringify({ area: '__ALL__', period: 'month', view: 'dashboard' }) } });
  await e.sincronizar();
  const activos = await e.page.evaluate(async () => {
    let n = 0;
    const cuenta = () => { n += document.querySelectorAll('img[onerror]').length; };
    for (const b of document.querySelectorAll('.nav button[data-view]')) { b.click(); cuenta(); }
    for (const t of ['workOrder', 'event', 'pm', 'part', 'person']) { window.openModal(t); cuenta(); }
    await new Promise(r => setTimeout(r, 300));
    return n + (window.__malo ? 1000 : 0);
  });
  check((await e.db()).events.length === 1 && activos === 0, `registros con código: ${activos} etiquetas activas`);
  await e.persona("Otra D'Persona");
  await e.page.evaluate(() => {
    window.renderTeam();
    const fila = [...document.querySelectorAll('#teamTable tr')].find(t => t.textContent.includes("Otra D'Persona"));
    const campo = fila.querySelector('input');
    campo.value = 'Jefe de prueba';
    campo.dispatchEvent(new Event('change'));
  });
  check((await e.db()).meal.employees.find(p => p.nombre === "Otra D'Persona").rol === 'Jefe de prueba', 'nombre con apóstrofo: cambiar el rol sí se guarda');
  await e.context.close();
}

// 5) Aviso de versión nueva; si no hay nada publicado, silencio.
{
  const nube = new Nube();
  const visible = e => e.page.evaluate(() => !document.getElementById('updateNotice').hidden);
  let e = await equipo(nube, { sesion: true });
  await e.sincronizar();
  check(!await visible(e) && !e.errores.length, 'sin versión publicada: silencio');
  await e.context.close();
  nube.aviso = JSON.stringify({ version: '99.0.0', notas: 'Prueba' });
  e = await equipo(nube, { sesion: true });
  await e.sincronizar();
  await espera(200);
  check(await visible(e), 'con una versión más nueva publicada: avisa');
  await e.context.close();
}

// 6) Una nube con más filas que el tope por respuesta: se lee completa y restaurar algo viejo no pisa ni revive nada.
{
  const nube = new Nube();
  nube.tope = 35;
  const a = await equipo(nube, { sesion: true });
  await a.evento('primera');
  await a.evento('segunda');
  await a.sincronizar();
  const viejo = await a.respaldo();
  const b = await equipo(nube, { sesion: true });
  await b.sincronizar();
  check((await b.db()).events.length === 2 && nube.filas.size > 70, `nube de ${nube.filas.size} filas con tope ${nube.tope}: el equipo nuevo la recibe completa`);
  // Otro equipo corrige una falla y borra la otra.
  const [uno, dos] = nube.de('events'), despues = '2031-01-01T00:00:00.000Z';
  nube.filas.set(uno.id, { ...uno, actualizado_en: despues, datos: { ...uno.datos, record: { ...uno.datos.record, minutes: 99 }, clientUpdatedAt: despues } });
  nube.filas.set(dos.id, { ...dos, actualizado_en: despues, datos: { ...dos.datos, record: null, deleted: true, clientUpdatedAt: despues } });
  await a.importar(viejo);
  await a.aviso('Respaldo restaurado');
  await a.sincronizar();
  const eventos = (await a.db()).events;
  check(nube.pisadas === 0 && nube.borrados() === 1 && eventos.length === 1 && eventos[0].minutes === 99, `restaurar un respaldo viejo: ${nube.pisadas} filas más nuevas pisadas, lo borrado sigue borrado`);
  await a.context.close(); await b.context.close();
}

// 7) Copia previa dentro de la app, corte a la mitad con IndexedDB de verdad y otra ventana abierta.
{
  const a = await equipo(new Nube());
  await a.evento('del archivo');
  const texto = await a.respaldo();
  const b = await equipo(new Nube());
  await b.evento('de este equipo');
  const eventos = async () => (await b.db()).events.map(x => x.desc).join();
  check(await b.page.evaluate(() => document.getElementById('copiaPrevia').hidden), 'sin restauraciones no se ofrece volver');
  await b.importar(texto);
  await b.aviso('Respaldo restaurado');
  await b.page.waitForFunction(() => !document.getElementById('copiaPrevia').hidden);
  check(await eventos() === 'del archivo', 'restaurado');
  await b.page.evaluate(() => { document.getElementById('toast').textContent = ''; document.getElementById('copiaPreviaBtn').click(); });
  await b.aviso('Respaldo restaurado');
  check(await eventos() === 'de este equipo', 'volver a lo que había antes de restaurar');

  // Corte a la mitad: la señal y el diario quedaron, y solo parte de los datos es nueva.
  await b.page.evaluate(() => new Promise((bien, mal) => {
    const clave = 'SL_CMMS_DB_v2', antes = localStorage.getItem(clave), r = indexedDB.open('chiaplast-statistics-restauracion', 1);
    r.onerror = () => mal(r.error);
    r.onsuccess = () => {
      const tx = r.result.transaction('registros', 'readwrite'), s = tx.objectStore('registros');
      s.put({ id: 'diario', valor: { numero: 'corte', estado: 'aplicando', fecha: Date.now() } });
      s.put({ id: 'diario_datos', valor: { antes: [[clave, antes]], despues: [[clave, '{}']] } });
      tx.oncomplete = () => { r.result.close(); localStorage.setItem('SL_RESTAURACION_EN_CURSO', '1'); localStorage.setItem(clave, '{"events":[],"machines":[],"history":[],"workOrders":[]}'); bien(); };
    };
  }));
  await b.page.goto(base + '/index.html', { waitUntil: 'load' });
  await b.aviso('se deshizo');
  check(await eventos() === 'de este equipo' && !b.errores.length, 'corte a la mitad: al abrir, los datos están como antes');

  if (await b.page.evaluate(() => !!navigator.locks)) {
    const otra = await b.context.newPage();
    await otra.goto(base + '/index.html', { waitUntil: 'load' });
    await otra.waitForFunction(() => typeof window.saveEvent === 'function');
    await otra.evaluate(() => { window.__vieja = true; });
    await b.importar(texto);
    await b.aviso('Respaldo restaurado');
    await otra.waitForFunction(() => !window.__vieja && typeof window.saveEvent === 'function');
    await otra.evaluate(() => { window.openModal('event'); document.getElementById('e_d').value = 'en la otra ventana'; window.saveEvent(); });
    check(await eventos() === 'en la otra ventana,del archivo', 'la otra ventana recarga sola y no guarda encima lo que tenía en memoria');
  }
  await a.context.close(); await b.context.close();
}

await browser.close();
server.close();
if (failures.length) { console.error(`\n${failures.length} prueba(s) fallida(s)`); process.exit(1); }
console.log('\nEtapa 1 OK');
process.exit(0);
