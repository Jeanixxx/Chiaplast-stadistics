// Pruebas de lógica pura de la etapa 5, parte C: riesgo de falla (domain/proxima-falla.js) y trabajos por persona (domain/trabajos.js).
import { build } from 'esbuild';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const dir = await mkdtemp(join(tmpdir(), 'chiaplast-etapa5-c-')), entrada = join(dir, 'entrada.js'), out = join(dir, 'modulos.mjs');
await writeFile(entrada, ['domain/paros.js', 'domain/proxima-falla.js', 'domain/trabajos.js', 'domain/preventivos.js'].map(m => `export * from ${JSON.stringify(resolve('src', m))};`).join('\n') + `\nexport { asegurarIds } from ${JSON.stringify(resolve('src/data/registros.js'))};`);
await build({ entryPoints: [entrada], bundle: true, format: 'esm', outfile: out, logLevel: 'silent' });
const M = await import(out);

let passed = 0;
const test = (nombre, fn) => { fn(); passed++; console.log('ok   ' + nombre); };
let n = 0;
const ev = (date, minutes = 60, mas = {}) => ({ date, machine: 'BM-3', type: 'CORRECTIVO', desc: 'falla ' + (++n), minutes, ...mas });
const base = (events = [], workOrders = [], history = [], pmChecks = []) => { const db = { events, workOrders, history, pmChecks }; M.asegurarIds(db); return db; };

// ---------- Riesgo ----------
const predecir = (db, hoy, { cuenta = {}, dias = 60, minimo = 3, maquinas = ['BM-3'] } = {}) =>
  M.predecir({ paros: M.armarParos(db).paros, maquinas: new Set(maquinas), cuenta: M.leerCuenta({ cuenta }), hoy, dias, minimo, componenteDe: p => p.evento.componente || '' });
const mtbf = (db, desde, hasta, cuenta = {}) => M.indicadores({ paros: M.armarParos(db).paros, maquinas: [{ id: 'BM-3', area: 'dim' }], desde, hasta, hoy: '2030-01-01', cuenta: M.leerCuenta({ cuenta }) }).mtbf;
const EJEMPLO = () => base([ev('2026-08-02', 60), ev('2026-08-02', 120), ev('2026-08-12', 180), ev('2026-08-20', 240, { type: 'PREVENTIVO' })]);

test('el intervalo medio es el MTBF: 5.0 días en el ejemplo, sin contar el preventivo', () => {
  const r = predecir(EJEMPLO(), '2026-08-21').maquinas[0];
  assert.deepEqual([r.promedio, r.n, r.primera, r.ultima], [5, 3, '2026-08-02', '2026-08-12']);
  assert.equal(r.promedio, mtbf(EJEMPLO(), '2026-08-01', '2026-08-31'));
  assert.equal(M.deDonde(r), 'intervalo medio 5.0 días (3 fallas, del 2026-08-02 al 2026-08-12)');
});
test('la regla de «mismo día» es la misma: con «una» ya no hay 3 fallas', () => {
  assert.equal(predecir(EJEMPLO(), '2026-08-21', { cuenta: { mismoDia: 'una' } }).revisadas, 0);
  const db = EJEMPLO(); db.events.push(ev('2026-08-22'));
  assert.equal(predecir(db, '2026-08-23', { cuenta: { mismoDia: 'una' } }).maquinas[0].promedio, mtbf(db, '2026-08-01', '2026-08-31', { mismoDia: 'una' }));
});
test('una fecha que ya pasó se dice como atraso; la que falta, como próxima', () => {
  const en = hoy => predecir(EJEMPLO(), hoy).maquinas[0];
  assert.deepEqual([en('2026-08-21'), en('2026-08-18'), en('2026-08-17'), en('2026-08-16'), en('2026-08-13')].map(r => [M.cuandoFalla(r), r.nivel]), [
    ['debía fallar hace 4 días', 'alta'], ['debía fallar hace 1 día', 'alta'], ['podría fallar hoy', 'alta'], ['podría fallar en 1 día, hacia el 2026-08-17', 'media'], ['podría fallar en 4 días, hacia el 2026-08-17', 'baja']]);
  assert.equal(M.vaEn(en('2026-08-18')), 'suele fallar cada 5.0 días y ya lleva 6');
});
test('nunca dice «debía fallar» con riesgo menor que alto, aunque el intervalo no sea entero', () => {
  const db = base([ev('2026-08-01'), ev('2026-08-03'), ev('2026-08-06'), ev('2026-08-08')]); // 7/3 = 2.33 días
  for (let d = 8; d < 16; d++) { const r = predecir(db, '2026-08-' + String(d).padStart(2, '0')).maquinas[0]; assert.ok(r.faltan >= 0 || r.nivel === 'alta', d + ''); assert.ok(r.nivel !== 'alta' || r.faltan <= 0, d + ''); }
});
test('pasadas 3 veces su intervalo ya no avisa: el patrón de antes no sirve', () => {
  const en = hoy => predecir(EJEMPLO(), hoy).maquinas[0]; // 5 días de intervalo, última falla el 12
  assert.deepEqual([en('2026-08-27'), en('2026-08-28')].map(r => [r.nivel, r.vieja]), [['alta', false], ['baja', true]]);
  assert.deepEqual([M.cuandoFalla(en('2026-08-28')), M.vaEn(en('2026-08-28'))], ['lleva 16 días sin fallar', 'más de 3 veces su intervalo: el patrón de antes ya no sirve para avisar']);
});
test('solo fallas: fuera preventivos, otros y repetidos juntados; el apagón, según la planta', () => {
  const db = base([ev('2026-08-02'), ev('2026-08-12'), ev('2026-08-15', 30, { type: 'PREVENTIVO' }), ev('2026-08-16', 30, { type: 'NOTA' }), ev('2026-08-22', 30, { type: 'Apagón' })]);
  assert.equal(predecir(db, '2026-08-30').revisadas, 0);
  assert.equal(predecir(db, '2026-08-30', { cuenta: { apagon: 'si' } }).maquinas[0].n, 3);
  const igual = base([ev('2026-08-02'), ev('2026-08-12', 60, { desc: 'Balero' }), ev('2026-08-12', 60, { desc: 'Balero' })]);
  assert.equal(predecir(igual, '2026-08-30').revisadas, 1);
  M.juntarParos(igual, M.posiblesRepetidos(M.armarParos(igual).paros)[0].paros);
  assert.equal(predecir(igual, '2026-08-30').revisadas, 0, 'juntados son 2 fallas');
});
test('por componente: solo las fallas de los últimos días pedidos y con el mínimo pedido', () => {
  const db = base(['2026-01-10', '2026-08-02', '2026-08-12', '2026-08-22'].map(d => ev(d, 60, { componente: 'Balero' })));
  const r = predecir(db, '2026-08-30'); assert.deepEqual([r.componentes.length, r.componentes[0].n, r.componentes[0].promedio, r.maquinas[0].n], [1, 3, 10, 4]);
  assert.equal(predecir(db, '2026-08-30', { minimo: 5 }).componentes.length, 0);
  assert.equal(predecir(db, '2026-08-30', { dias: 365 }).componentes[0].n, 4);
});
test('todas las fallas del mismo día: no hay intervalo y se sabe por qué; lo fechado después de hoy no cuenta', () => {
  const r = predecir(base([ev('2026-08-02'), ev('2026-08-02'), ev('2026-08-02')]), '2026-08-30'); assert.deepEqual([r.revisadas, r.mismoDia], [0, 1]);
  assert.equal(predecir(base([ev('2026-08-02'), ev('2026-08-12'), ev('2026-09-12')]), '2026-08-30').revisadas, 0);
});
test('de la más urgente a la menos, y leer no escribe nada', () => {
  const db = base([['BM-1', 3], ['BM-2', 1], ['BM-3', 9]].flatMap(([machine, paso]) => [1, 1 + paso, 1 + 2 * paso].map(d => ev('2026-08-' + String(d).padStart(2, '0'), 60, { machine })))), antes = JSON.stringify(db);
  assert.deepEqual(predecir(db, '2026-08-20', { maquinas: ['BM-1', 'BM-2', 'BM-3'] }).maquinas.map(r => r.machine), ['BM-3', 'BM-2', 'BM-1'], 'las que pasaron 3 veces su intervalo van al final');
  const cerca = base([['BM-1', 4], ['BM-2', 3]].flatMap(([machine, paso]) => [1, 1 + paso, 1 + 2 * paso].map(d => ev('2026-08-' + String(d).padStart(2, '0'), 60, { machine }))));
  assert.deepEqual(predecir(cerca, '2026-08-10', { maquinas: ['BM-1', 'BM-2'] }).maquinas.map(r => r.machine), ['BM-2', 'BM-1']);
  assert.deepEqual(predecir(db, '2026-08-20', { maquinas: ['BM-3'] }).maquinas.map(r => r.machine), ['BM-3']);
  assert.equal(JSON.stringify(db), antes);
});
test('avisos: uno por máquina, con todo lo suyo; lo que está en riesgo bajo no avisa', () => {
  const r = (machine, nivel, ratio, componente) => ({ machine, nivel, ratio, componente, n: 3 });
  const a = M.avisosDe({ maquinas: [r('BM-1', 'media', 0.8), r('BM-2', 'baja', 0.1), r('BM-4', 'alta', 3)], componentes: [r('BM-1', 'alta', 2, 'Balero'), r('BM-2', 'baja', 0.2, 'Banda')] }, [['2026-08-01', 'BM-5', 'Vibración', 9, 'mm/s', 7, 'Advertencia']]);
  assert.deepEqual(a.map(x => [x.machine, x.nivel, x.riesgos.length, x.mediciones.length]), [['BM-5', '', 0, 1], ['BM-4', 'alta', 1, 0], ['BM-1', 'alta', 2, 0]]);
});

// ---------- Trabajos ----------
const pv = (mas = {}) => M.compactar(M.nuevoRegistro({ id: 'p' + (++n), folio: 'MTTO-' + n, maquinaId: 'DIM:BM-3', fecha: '2026-08-05', hizo: 'Técnico 1, Técnico 2', minutos: 150, ...mas }));
const trabajos = (db, persona, desde = '2026-08-01', hasta = '2026-08-31') => {
  const { paros, renglones } = M.armarParos(db), todos = M.armarTrabajos({ paros, renglones, ordenes: db.workOrders, preventivos: M.preventivos(db.pmChecks), nombreDe: r => r.maquina, desde, hasta });
  return persona ? todos.filter(t => M.loHizo(t, persona)) : todos;
};
const orden = (mas = {}) => ({ id: 'OT-1', date: '2026-08-02', machine: 'BM-3', fault: 'Balero', priority: 'Alta', status: 'Cerrada', downtime: 4, technician: 'Técnico 1', ...mas });
const r = (fecha, tipo, texto, quien = 'Técnico 1', estado = 'Abierta') => [fecha, tipo, 'BM-3', texto, quien, estado];

test('un paro con orden, renglón y cierre es un trabajo, con las horas del paro', () => {
  const t = trabajos(base([ev('2026-08-02', 90, { desc: 'Balero' })], [orden()], [r('2026-08-04', 'Correctivo', 'Balero', 'Técnico 1', 'Cerrado'), r('2026-08-02', 'CORRECTIVO', 'Balero')]), 'Técnico 1');
  assert.deepEqual(t.map(x => [x.fecha, x.minutos, x.clase, x.prioridad]), [['2026-08-02', 90, 'falla', 'Alta']]);
  assert.equal(trabajos(base([], [orden()], [r('2026-08-02', 'Correctivo', 'Balero')]), 'Técnico 1')[0].minutos, 240, 'orden de antes, con horas y sin paro');
});
test('una orden sin horas es un trabajo sin duración, también ya cerrada', () => {
  const t = trabajos(base([], [orden({ downtime: 0 })], [r('2026-08-04', 'Correctivo', 'Balero', 'Técnico 1', 'Cerrado'), r('2026-08-02', 'Correctivo', 'Balero')]), 'Técnico 1');
  assert.deepEqual(t.map(x => [x.minutos, x.origen]), [[null, 'Orden de trabajo']]);
});
test('dos paros con el mismo texto el mismo día son dos trabajos; los repetidos juntados, uno', () => {
  const igual = () => ev('2026-08-02', 60, { desc: 'Balero', tecnico: 'Técnico 1' }), db = base([igual(), igual()]);
  assert.equal(trabajos(db, 'Técnico 1').length, 2);
  M.juntarParos(db, M.armarParos(db).paros);
  assert.deepEqual(trabajos(db, 'Técnico 1').map(x => x.minutos), [60]);
});
test('al juntar repetidos no se pierde quién más lo hizo, ni su orden sale como otro trabajo', () => {
  const db = base([ev('2026-08-02', 60, { desc: 'Balero' }), ev('2026-08-02', 60, { desc: 'Balero' })], [orden({ downtime: 1 }), orden({ id: 'OT-2', downtime: 1, technician: 'Técnico 2' })]);
  M.juntarParos(db, M.armarParos(db).paros);
  assert.deepEqual(['', 'Técnico 1', 'Técnico 2'].map(p => trabajos(db, p).length), [1, 1, 1]);
});
test('un preventivo con folio cuenta para cada quien que lo hizo; sin minutos, sin duración; una marca no es de nadie', () => {
  const db = base([], [], [], [pv(), pv({ fecha: '2026-08-06', minutos: null, hizo: 'técnico 2' }), M.compactar(M.aMano('DIM:BM-3', '2026-08-07'))]);
  assert.deepEqual(['Técnico 1', 'Técnico 2'].map(p => trabajos(db, p).map(x => x.minutos)), [[150], [null, 150]]);
  assert.equal(trabajos(db).length, 2, 'en total cada uno va una vez');
});
test('el mismo preventivo como paro, en el historial y con folio: un solo trabajo con los minutos del folio', () => {
  const db = base([ev('2026-08-05', 200, { type: 'PREVENTIVO', desc: 'Engrase' })], [], [r('2026-08-05', 'PREVENTIVO', 'Engrase')], [pv()]);
  assert.deepEqual(trabajos(db).map(x => [x.minutos, x.clase]), [[150, 'preventivo']]);
  assert.deepEqual(trabajos(base([], [], [r('2026-08-05', 'Preventivo', 'Ejecutado: engrase')], [pv({ minutos: null })])).map(x => x.minutos), [null]);
  assert.equal(trabajos(base([ev('2026-08-05', 200)], [], [], [pv()])).length, 2, 'una falla de ese día es otro trabajo');
  assert.equal(trabajos(base([], [], [], [pv(), pv()])).length, 2, 'dos folios son dos');
});
test('un paro de varios días da a cada periodo sus horas', () => {
  const db = base([ev('2026-08-31', 2880, { tecnico: 'Técnico 1' })]);
  assert.deepEqual([trabajos(db, 'Técnico 1')[0].minutos, trabajos(db, 'Técnico 1', '2026-09-01', '2026-09-30')[0].minutos], [1440, 1440]);
});
test('corregir quién lo hizo también cambia el técnico guardado en el paro', () => {
  const db = base([ev('2026-08-02', 60, { tecnico: 'Técnico 1' })]);
  M.corregirParo(db, M.armarParos(db).paros[0], { tecnico: 'Técnico 2' }, 'hoy');
  assert.deepEqual([trabajos(db, 'Técnico 1').length, trabajos(db, 'Técnico 2').length], [0, 1]);
});
console.log(`\n${passed} pruebas de la etapa 5 (parte C) correctas`);
