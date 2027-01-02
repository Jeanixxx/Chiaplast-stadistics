// Varios equipos sin pantalla, cada uno con su memoria y su reloj, que guardan, deshacen y sincronizan con el código de la app
// contra la nube falsa. Sirve para probar miles de pasos al azar en segundos. No se conecta a nada.
import { build } from 'esbuild';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import vm from 'node:vm';

const PIEZAS = [['core/ui.js', 'save, saveHooks, undoLastChange'], ['core/state.js', 'state'], ['core/services.js', 'services'], ['domain/preventivos.js', 'aMano, leerArchivo, poner, prever, preventivos, quitar'], ['domain/pendientes.js', 'atender, mover'],
  ['data/respaldo.js', 'crearRespaldo, leerRespaldo, planDeRestauracion'], ['data/juntar.js', 'planDeJuntar'], ['core/cerrados.js', 'cerrados'], ['data/limpieza.js', 'ensayar'], ['data/ventanas.js', 'juntarVentanas'], ['domain/uuid.js', 'idFijo, idPersona']];
const armadas = new Map();
/** La app de esa carpeta (esta, o una copia de una versión anterior), armada una vez. */
const armar = raiz => { if (!armadas.has(raiz)) armadas.set(raiz, compilar(raiz)); return armadas.get(raiz); };
async function compilar(raiz) {
  const dir = await mkdtemp(join(tmpdir(), 'chiaplast-ligero-')), entrada = join(dir, 'entrada.js'), salida = join(dir, 'app.js'), src = archivo => resolve(raiz, 'src', archivo), piezas = PIEZAS.filter(([archivo]) => existsSync(src(archivo)));
  await writeFile(entrada, piezas.map(([archivo, nombres]) => `import { ${nombres} } from ${JSON.stringify(src(archivo))};`).join('\n') + `\nimport ${JSON.stringify(src('sync/supabase-sync.js'))};\nglobalThis.App = { ${piezas.map(([, nombres]) => nombres).join(', ')} };`);
  await writeFile(join(dir, 'nada.js'), 'export default class{}\nexport class jsPDF{}');
  await build({ entryPoints: [entrada], bundle: true, format: 'iife', outfile: salida, logLevel: 'silent', define: { __CHIAPLAST_VERSION__: '"0"' },
    alias: { 'chart.js/auto': join(dir, 'nada.js'), jspdf: join(dir, 'nada.js'), '@supabase/supabase-js': resolve('tests/apoyo/supabase-falso.js') } });
  return new vm.Script(await readFile(salida, 'utf8'));
}
await armar('.');
const turno = () => new Promise(r => setImmediate(r));

/** reloj(): la hora de ese equipo, en milisegundos. db: con qué empieza. usuario: la cuenta con sesión. raiz: de qué carpeta es la app. conNueva: conoce la tabla nueva. de: la memoria de otro, para abrirlo otra vez. */
export async function equipoLigero(nube, reloj, db, { conBuzon = true, usuario = '1', raiz = '.', de = null, conNueva = false } = {}) {
  const programa = await armar(raiz), estado = { lleno: false }, relojes = [], memoria = new Map(de || [['SL_CMMS_DB_v2', JSON.stringify(db)], ['prueba-sesion', usuario]]), nada = () => {};
  class Hora extends Date { constructor(...a) { if (a.length) super(...a); else super(reloj()); } static now() { return reloj(); } }
  const document = { readyState: 'complete', hidden: false, addEventListener: nada, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], body: { dataset: {}, classList: { toggle: nada, contains: () => false } }, documentElement: { style: { setProperty: nada }, classList: { contains: () => false } } };
  const contexto = vm.createContext({
    document, Date: Hora, navigator: { onLine: true }, queueMicrotask, addEventListener: nada, setTimeout: nada, clearTimeout: nada, setInterval: (hacer, ms) => relojes.push({ hacer, ms }), TextEncoder, confirm: () => true, console: { log: nada, warn: nada, error: nada },
    localStorage: { get length() { return memoria.size; }, key: i => [...memoria.keys()][i] ?? null, getItem: k => memoria.get(k) ?? null, setItem: (k, v) => { if (estado.lleno) throw Object.assign(new Error('lleno'), { name: 'QuotaExceededError' }); memoria.set(k, String(v)); }, removeItem: k => memoria.delete(k) },
    nubeLeer: t => nube.leer(t), nubeEscribir: (t, solo, tabla, quien) => nube.escribir(t, solo, tabla, quien),
  });
  if (conBuzon) Object.assign(contexto, { nubeTablets: true, nubeRpc: (nombre, usuario) => nube.rpc(nombre, usuario) }); // false: una app de antes de la 1.7.0
  if (conNueva) contexto.nubeNueva = true; // esa nube puede tener la tabla nueva
  contexto.window = contexto;
  programa.runInContext(contexto);
  const { App } = contexto, sinc = () => App.services.sincronizarAhora();
  App.services.trasSincronizar = nada; App.services.render = nada;
  while (App.services.estadoSync().ocupada || !memoria.has('SL_CMMS_DB_v2')) await turno();
  for (let i = 0; i < 5; i++) await turno();
  return { App, memoria, relojes, entrar: quien => memoria.set('prueba-sesion', quien), llenar: si => { estado.lleno = si; }, sincronizar: async () => { while (App.services.estadoSync().ocupada) await turno(); return sinc(); }, checks: () => JSON.parse(JSON.stringify(App.state.db.pmChecks)) };
}
