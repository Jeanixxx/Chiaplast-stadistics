// Varios equipos sin pantalla, cada uno con su memoria y su reloj, que guardan, deshacen y sincronizan con el código de la app
// contra la nube falsa. Sirve para probar miles de pasos al azar en segundos. No se conecta a nada.
import { build } from 'esbuild';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import vm from 'node:vm';

const dir = await mkdtemp(join(tmpdir(), 'chiaplast-ligero-')), entrada = join(dir, 'entrada.js'), salida = join(dir, 'app.js');
const PIEZAS = [['core/ui.js', 'save, undoLastChange'], ['core/state.js', 'state'], ['core/services.js', 'services'], ['domain/preventivos.js', 'aMano, leerArchivo, poner, prever, preventivos, quitar'], ['domain/pendientes.js', 'atender, mover']];
await writeFile(entrada, PIEZAS.map(([archivo, nombres]) => `import { ${nombres} } from ${JSON.stringify(resolve('src', archivo))};`).join('\n') + `\nimport ${JSON.stringify(resolve('src/sync/supabase-sync.js'))};\nglobalThis.App = { ${PIEZAS.map(([, nombres]) => nombres).join(', ')} };`);
await writeFile(join(dir, 'nada.js'), 'export default class{}\nexport class jsPDF{}');
await build({ entryPoints: [entrada], bundle: true, format: 'iife', outfile: salida, logLevel: 'silent', define: { __CHIAPLAST_VERSION__: '"0"' },
  alias: { 'chart.js/auto': join(dir, 'nada.js'), jspdf: join(dir, 'nada.js'), '@supabase/supabase-js': resolve('tests/apoyo/supabase-falso.js') } });
const programa = new vm.Script(await readFile(salida, 'utf8'));
const turno = () => new Promise(r => setImmediate(r));

/** reloj(): la hora de ese equipo, en milisegundos. db: con qué empieza. */
export async function equipoLigero(nube, reloj, db, { conBuzon = true } = {}) {
  const estado = { lleno: false }, memoria = new Map([['SL_CMMS_DB_v2', JSON.stringify(db)], ['prueba-sesion', '1']]), nada = () => {};
  class Hora extends Date { constructor(...a) { if (a.length) super(...a); else super(reloj()); } static now() { return reloj(); } }
  const document = { readyState: 'complete', hidden: false, addEventListener: nada, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], body: { dataset: {}, classList: { toggle: nada, contains: () => false } }, documentElement: { style: { setProperty: nada }, classList: { contains: () => false } } };
  const contexto = vm.createContext({
    document, Date: Hora, navigator: { onLine: true }, queueMicrotask, addEventListener: nada, setTimeout: nada, clearTimeout: nada, setInterval: nada, TextEncoder, confirm: () => true, console: { log: nada, warn: nada, error: nada },
    localStorage: { get length() { return memoria.size; }, key: i => [...memoria.keys()][i] ?? null, getItem: k => memoria.get(k) ?? null, setItem: (k, v) => { if (estado.lleno) throw Object.assign(new Error('lleno'), { name: 'QuotaExceededError' }); memoria.set(k, String(v)); }, removeItem: k => memoria.delete(k) },
    nubeLeer: t => nube.leer(t), nubeEscribir: (t, solo, tabla) => nube.escribir(t, solo, tabla),
  });
  if (conBuzon) Object.assign(contexto, { nubeTablets: true, nubeRpc: (nombre, usuario) => nube.rpc(nombre, usuario) }); // false: una app de antes de la 1.7.0
  contexto.window = contexto;
  programa.runInContext(contexto);
  const { App } = contexto, sinc = () => App.services.sincronizarAhora();
  App.services.trasSincronizar = nada; App.services.render = nada;
  while (App.services.estadoSync().ocupada || !memoria.has('SL_CMMS_DB_v2')) await turno();
  for (let i = 0; i < 5; i++) await turno();
  return { App, memoria, llenar: si => { estado.lleno = si; }, sincronizar: async () => { while (App.services.estadoSync().ocupada) await turno(); return sinc(); }, checks: () => JSON.parse(JSON.stringify(App.state.db.pmChecks)) };
}
