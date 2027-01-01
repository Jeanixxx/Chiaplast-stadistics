// Pruebas de lógica de la etapa 5, parte B: los números que ven las pantallas, su explicación, el número de antes y el ajuste «cómo se cuenta».
import { build } from 'esbuild';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const dir = await mkdtemp(join(tmpdir(), 'chiaplast-etapa5b-')), entrada = join(dir, 'entrada.js'), out = join(dir, 'modulos.mjs');
const de = (nombres, archivo) => `export ${nombres} from ${JSON.stringify(resolve('src', archivo))};`;
await writeFile(entrada, [de('*', 'domain/production.js'), de('*', 'domain/paros.js'), de('*', 'domain/numeros-anteriores.js'), de('{ explicar }', 'features/formulas.js'), de('*', 'domain/ver-numeros.js'), de('{ state }', 'core/state.js'),
  de('{ AJUSTES, asegurarIds, idAjuste }', 'data/registros.js'), de('*', 'core/deshacer.js'), de('{ juntarVentanas }', 'data/ventanas.js'), de('{ crearRespaldo, leerRespaldo }', 'data/respaldo.js'), de('{ planDeJuntar }', 'data/juntar.js'), de('{ comprobar, ensayar }', 'data/limpieza.js')].join('\n'));
await writeFile(join(dir, 'nada.js'), 'export default class{}\nexport class jsPDF{}\nexport const createClient=null;');
await build({ entryPoints: [entrada], bundle: true, format: 'esm', outfile: out, logLevel: 'silent', alias: Object.fromEntries(['chart.js/auto', 'jspdf', '@supabase/supabase-js'].map(k => [k, join(dir, 'nada.js')])) });
const memoria = () => { const m = new Map(); return { get length() { return m.size; }, key: i => [...m.keys()][i], getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
globalThis.localStorage = memoria();
globalThis.document = { getElementById: () => null };
const Real = Date;
let hoy = '2027-01-15';
globalThis.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else { const [y, m, d] = hoy.split('-').map(Number); super(y, m - 1, d, 10); } } };
const M = await import(out);

let passed = 0, n = 0;
const test = (nombre, fn) => { fn(); passed++; console.log('ok   ' + nombre); };
const cerca = (a, b, m = '') => assert.ok((a === null && b === null) || (a !== null && b !== null && Math.abs(a - b) < 1e-7), m + ' ' + a + ' en vez de ' + b);
const ev = (date, minutes, mas = {}) => ({ date, machine: 'BM-3', type: 'CORRECTIVO', desc: 'falla ' + (++n), minutes, ...mas });
const poner = (events, mas = {}) => { M.state.db = { ...M.state.db, events, workOrders: [], history: [], cuenta: undefined, ...mas }; M.asegurarIds(M.state.db); M.olvidarParos(); };
const EJEMPLO = () => [ev('2026-08-02', 60), ev('2026-08-02', 120), ev('2026-08-12', 180), ev('2026-08-20', 240, { type: 'PREVENTIVO' })];
const agosto = (ids = ['BM-3']) => M.numerosDe(ids, 'month', '2026-08-10');
const CLAVES = ['total', 'mttr', 'mtbf', 'disponibilidad'];
const razones = (que, x) => M.razonesDe(que, x).pasos.map(p => p.razon).join();

test('el ejemplo del plan por numerosDe: 10.0 h, MTTR 2.0 h, MTBF 5.0 d, 3 fallas, 98.7 %', () => {
  poner(EJEMPLO());
  const x = agosto();
  assert.deepEqual(CLAVES.map(k => M.verNumero(k, x)), ['10.0 h', '2.0 h', '5.0 d', '98.7 %']);
  assert.deepEqual([x.fallas, x.programadas, x.perdidas, M.verParado(x)], [3, 744, 10, '1.3 %']);
});
test('y su cuenta con palabras, con lo que entró y lo que no', () => {
  const x = agosto(), e = Object.fromEntries(CLAVES.map(k => [k, M.explicar(k, x)]));
  assert.deepEqual(e.total.cuenta, ['360 min de fallas + 240 min de preventivo = 600 min ÷ 60 = 10.0 h']);
  assert.deepEqual(e.mttr.cuenta, ['360 min de 3 fallas ÷ 3 = 2.0 h']);
  assert.deepEqual(e.mtbf.cuenta, ['Del 2026-08-02 al 2026-08-12 hay 10 días y 3 fallas.', '10 días ÷ 2 tramos entre fallas = 5.0 d']);
  assert.deepEqual(e.disponibilidad.cuenta, ['1 máquina × 31 días × 24 h = 744 h de trabajo', '(744 h − 10 h de paro) ÷ 744 h = 98.7 %']);
  assert.deepEqual([e.total.paros.length, e.mttr.paros.length, e.mtbf.paros.length, e.disponibilidad.paros.length], [4, 3, 3, 4]);
  assert.deepEqual(e.mttr.fuera, [['Preventivo', '1 · 4.0 h']]); assert.deepEqual(e.disponibilidad.entra, [['Fallas', '3 · 6.0 h'], ['Preventivo', '1 · 4.0 h']]);
  assert.deepEqual([e.total.supuestos.length, e.mttr.supuestos.length, e.mtbf.supuestos.length, e.disponibilidad.supuestos], [0, 2, 2, ['DIM trabaja 24 h al día.', 'DIM trabaja los 7 días de la semana.']]);
});
test('lo que se contesta cambia los números y deja de ser supuesto', () => {
  poner(EJEMPLO(), { cuenta: { horas: { Dim: 16 }, descanso: { Dim: 'no' }, mismoDia: 'una', apagon: 'no' } });
  const x = agosto();
  assert.deepEqual(CLAVES.map(k => M.verNumero(k, x)), ['10.0 h', '3.0 h', '10.0 d', '98.0 %']);
  assert.deepEqual(CLAVES.flatMap(k => M.explicar(k, x).supuestos), []);
  assert.match(M.explicar('mttr', x).cuenta.join(' '), /360 min de 3 fallas ÷ 2 = 3\.0 h Son 3 paros, pero las del mismo día/);
});
test('parada del 1 al 5 y vista el 5: 0 %, y antes decía 83.9 % por contar los días que faltan', () => {
  hoy = '2026-08-05'; poner([ev('2026-08-01', 5 * 1440)]);
  const x = agosto(), antes = M.numerosDeAntes(x);
  assert.deepEqual([M.verNumero('disponibilidad', x), M.verParado(x)], ['0.0 %', '100.0 %']);
  assert.equal(antes.disponibilidad.toFixed(1), '83.9'); assert.equal(razones('disponibilidad', x), 'hoy');
  assert.deepEqual(M.explicar('disponibilidad', x).fuera, [['Días que faltan del periodo', '26']]);
  hoy = '2027-01-15';
});
test('la razón es la de ese caso, y solo si movió el número', () => {
  poner(EJEMPLO()); let x = agosto();
  assert.deepEqual(CLAVES.map(k => razones(k, x)), ['', 'clases', 'clases,mismoDia', '']);
  poner([ev('2026-08-02', 60)], { workOrders: [{ id: 'OT-1', date: '2026-08-05', machine: 'BM-3', fault: 'Balero', status: 'Abierta', downtime: 4, technician: 'Técnico 1' }] }); x = agosto();
  assert.deepEqual(CLAVES.map(k => razones(k, x)), ['ordenes', 'ordenes', 'ordenes', 'ordenes']);
  poner([ev('2026-08-02', 60, { paro: 'a' }), ev('2026-08-02', 60, { paro: 'b', repetidoDe: 'a' }), ev('2026-08-04', 0)]); x = agosto();
  assert.deepEqual(CLAVES.map(k => razones(k, x)), ['repetidos', 'repetidos,sinDuracion', '', 'repetidos']);
  poner([ev('2026-07-31', 2880)]); x = agosto();
  assert.deepEqual([razones('total', x), M.razonesDe('total', x).antes, x.total], ['dias', 0, 1440]);
  poner([ev('2026-08-01', 1440)], { cuenta: { horas: { Dim: 16 } } }); x = agosto();
  assert.equal(razones('disponibilidad', x), 'horas,tope');
  poner(EJEMPLO(), { cuenta: { descanso: { Dim: '0' } } }); x = agosto();
  assert.equal(razones('disponibilidad', x), 'descanso'); assert.equal(M.verNumero('disponibilidad', x), '98.9 %');
  const e = M.explicar('disponibilidad', x);
  assert.deepEqual(e.cuenta, ['1 máquina × 26 días × 24 h = 624 h de trabajo', 'DIM descansa los domingos: ese día no cuenta.', '(624 h − 7 h de paro) ÷ 624 h = 98.9 %']);
  assert.deepEqual([e.fuera, e.supuestos], [[['Paros en el día de descanso del área', '3.0 h']], ['DIM trabaja 24 h al día.']]);
});
test('al azar: paso a paso se llega siempre al número nuevo, y se parte del de antes', () => {
  let semilla = 7;
  const al = k => { semilla = (semilla * 1103515245 + 12345) % 2147483648; return Math.floor(semilla / 2147483648 * k); }, dia = () => '2026-' + ['07-3', '08-0', '08-1', '08-2', '09-0'][al(5)];
  for (let v = 0; v < 400; v++) {
    hoy = ['2026-08-09', '2026-08-31', '2027-01-15'][al(3)];
    const fecha = () => { const d = dia(); return d + (d.endsWith('3') ? al(2) : 1 + al(9)); };
    const events = Array.from({ length: al(9) }, (_, i) => ev(fecha(), [0, 30, 90, 1440, 4000, 9000][al(6)], { machine: ['BM-3', 'BM-4'][al(2)], paro: 'p' + i, type: ['CORRECTIVO', 'PREVENTIVO', 'Apagón', 'NOTA'][al(4)], start: ['', '08:00', '23:30'][al(3)], ...(i && !al(4) ? { repetidoDe: 'p' + al(i) } : {}) }));
    const workOrders = Array.from({ length: al(3) }, (_, i) => ({ id: 'OT-' + i, date: fecha(), machine: 'BM-3', fault: 'orden ' + i, status: 'Abierta', downtime: al(5), technician: 'Técnico 1' }));
    poner(events, { workOrders, cuenta: { horas: al(2) ? { Dim: [8, 16, 24][al(3)] } : {}, descanso: al(2) ? { Dim: ['0', '3', '6', 'no'][al(4)] } : {}, mismoDia: ['una', 'dos'][al(2)], apagon: ['si', 'no'][al(2)] } });
    const x = agosto(), antes = M.numerosDeAntes(x);
    CLAVES.forEach(k => { const r = M.razonesDe(k, x); cerca(r.antes, antes[k], k + ' antes'); cerca(r.ahora, x[k], k + ' vuelta ' + v); if (Math.abs(r.antes - r.ahora) > 1e-7) assert.ok(r.pasos.length, 'hay razón'); });
    const dos = agosto(['BM-3', 'BM-4']); cerca(M.razonesDe('total', dos).ahora, dos.total, 'total de dos');
    // Lo que dice la explicación suma lo mismo que el número.
    const min = l => l.reduce((a, p) => a + p.min, 0); cerca(min(M.explicar('total', dos).paros), dos.total); assert.equal(M.explicar('mttr', dos).paros.reduce((a, p) => a + p.paro.minutos, 0), dos.minFallas);
    cerca(min(M.eventsInPeriod('BM-3', 'month', false, '2026-08-10').map(e => ({ min: e.minutes }))), x.total, 'el mismo total que la lista de eventos');
  }
  hoy = '2027-01-15';
});
test('se pide una máquina o todas: las mismas horas', () => {
  poner([ev('2026-08-02', 60), ev('2026-08-03', 90, { machine: 'BK-1' }), ev('2026-08-04', 30, { machine: 'NO EXISTE' })]);
  const suma = ['BM-3', 'BK-1'].reduce((a, m) => a + agosto([m]).total, 0);
  assert.deepEqual([suma, agosto(['BM-3', 'BK-1', 'BM-3']).total, agosto(['BM-3', 'BM-3']).programadas], [150, 150, 744], 'una máquina repetida en la lista no cuenta doble');
});

// ---------- Lo que encontró la revisión ----------
test('un solo redondeo: la mitad sube, y con paro la disponibilidad nunca se escribe 100.0', () => {
  assert.deepEqual([69, 63, 261, 60, 0, 90000].map(M.verHoras), ['1.2 h', '1.1 h', '4.4 h', '1.0 h', '0.0 h', '1,500.0 h']);
  assert.deepEqual([100, 99.97, 99.94, 0].map(p => [M.verNumero('disponibilidad', { disponibilidad: p }), M.verParado({ disponibilidad: p })].join()), ['100.0 %,0.0 %', '99.9 %,0.1 %', '99.9 %,0.1 %', '0.0 %,100.0 %']);
  assert.deepEqual([['total', 69], ['mttr', 2.75], ['mtbf', 9], ['mtbf', null], ['disponibilidad', 83.87]].map(x => M.verComoAntes(...x)), ['1.1 h', '2.75 h', '9.0 d', '—', '83.9%'], 'como los escribía la 1.5.0');
});
test('sin ningún registro en la planta no hay disponibilidad; con los de otra máquina sí, y lo dice', () => {
  poner([ev('2026-07-31', 60)]); let x = agosto();
  assert.deepEqual([x.disponibilidad, M.notaSinParos(x), razones('disponibilidad', x)], [null, 'no hay paros capturados en estas fechas', 'sinRegistros']);
  poner([ev('2026-08-05', 60, { machine: 'NO EXISTE' })]); x = agosto();
  assert.deepEqual([x.disponibilidad, M.notaSinParos(x), razones('disponibilidad', x)], [100, 'sin paros capturados', '']);
  poner([ev('2026-07-31', 2880)]); x = agosto(); assert.deepEqual([M.notaSinParos(x), x.vienen, x.fallas, M.textoFallas(x)], ['', 1, 0, '1 que viene de antes'], 'un paro que sigue desde antes sí es un registro');
});
test('fallas: las que vienen de antes van aparte, también con «una»', () => {
  const varias = () => [ev('2026-07-31', 2880), ev('2026-07-31', 1500), ev('2026-08-04', 60), ev('2026-08-04', 30)];
  poner(varias()); let x = agosto(); assert.deepEqual([x.fallas, x.vienen, M.textoFallas(x), x.minDeFalla], [2, 2, '2 fallas y 2 que vienen de antes', 1440 + 60 + 90]);
  poner(varias(), { cuenta: { mismoDia: 'una' } }); x = agosto(); assert.equal(M.textoFallas(x), '1 falla y 1 que viene de antes');
  poner([]); assert.equal(M.textoFallas(agosto()), '0 fallas');
});
test('fallas del mismo día: el MTBF es «sin dato», no 0.0', () => {
  poner([ev('2026-08-04', 60), ev('2026-08-04', 30)]); const x = agosto();
  assert.deepEqual([x.mtbf, M.soloMismoDia(x), M.razonesDe('mtbf', x).ahora], [null, true, null]);
  poner([ev('2026-08-04', 60)]); assert.equal(M.soloMismoDia(agosto()), false);
});
test('máquina que no cuenta: suma horas y tiene MTBF; en grupo no entra en la disponibilidad, sola sí', () => {
  poner([ev('2026-08-02', 1440, { machine: 'HORNO M' }), ev('2026-08-06', 60, { machine: 'HORNO M' })]);
  const dos = agosto(['BM-3', 'HORNO M']), sola = agosto(['HORNO M']);
  assert.deepEqual([dos.total, dos.mtbf, dos.programadas, dos.perdidas, dos.disponibilidad], [1500, 4, 744, 0, 100]);
  assert.deepEqual([sola.mtbf, sola.programadas, sola.perdidas], [4, 744, 25]);
  assert.deepEqual(M.explicar('disponibilidad', dos).fuera, [['HORNO M: por confirmar, no cuenta en el total de máquinas', '25.0 h']]);
});
test('más de 24 h en un día: avisa en el total y en la disponibilidad, y no cambia la cuenta', () => {
  poner([ev('2026-08-11', 900), ev('2026-08-11', 600), ev('2026-08-12', 1440)]); const x = agosto(), dice = ['BM-3, 11/08: los paros suman 25.0 h en un día; hay paros encimados'];
  assert.deepEqual([M.explicar('total', x).avisos, M.explicar('disponibilidad', x).avisos, x.total, x.perdidas], [dice, dice, 2940, 48]);
});

// ---------- El ajuste «cómo se cuenta» ----------
const CUENTA = { horas: { Dim: 16 }, apagon: 'si' };
test('viaja como ajuste, con identificador fijo, y deshacer lo regresa', () => {
  assert.equal(M.AJUSTES['config.cuenta'], 'cuenta');
  const db = { events: [], cuenta: {} }; M.tomarBase(db); db.cuenta = CUENTA; M.anotarCambios(db);
  assert.deepEqual(M.deshacerUltimo(db), { hechos: 1, ajenos: 0 }); assert.deepEqual(db.cuenta, {});
});
test('dos ventanas: la que no lo tocó toma lo de la otra', () => {
  const base = { events: [], cuenta: {} }, mia = { events: [], cuenta: {} };
  assert.deepEqual(M.juntarVentanas(base, mia, { events: [], cuenta: CUENTA }), [{ ruta: 'cuenta', id: '' }]); assert.deepEqual(mia.cuenta, CUENTA);
});
const vacia = (mas = {}) => ({ machines: [], workOrders: [], events: [], history: [], listaUnica: 1, catalogo: [], ...mas });
test('entra al respaldo y sale igual; al juntar se toma si aquí nadie ha contestado', () => {
  const r = M.leerRespaldo(M.crearRespaldo(vacia({ cuenta: CUENTA }), memoria(), '1.6.0'));
  assert.ok(r.ok); assert.deepEqual(r.db.cuenta, CUENTA);
  const junta = aqui => JSON.parse(new Map(M.planDeJuntar(memoria(), aqui, r).plan).get('SL_CMMS_DB_v2')).cuenta;
  assert.deepEqual([junta(vacia()), junta(vacia({ cuenta: { mismoDia: 'una' } }))], [CUENTA, { mismoDia: 'una' }], 'lo contestado aquí manda');
});
test('pasa entero por la limpieza de la nube', () => {
  const fila = { id: M.idAjuste('config.cuenta'), tipo: 'diario', fecha_reporte: '2027-01-01', area: '', maquina: '', datos: { _syncVersion: 1, collection: 'config.cuenta', record: CUENTA, deleted: false, clientUpdatedAt: '2027-01-02T00:00:00.000Z' }, actualizado_en: '2027-01-02T00:00:00.000Z' };
  const r = M.ensayar([fila]), pasan = [...r.filas.filter(f => f.collection === 'config.cuenta').map(f => f.record), ...r.crudas.map(f => f.datos.record)];
  assert.deepEqual(pasan, [CUENTA]);
});
console.log(`\n${passed} pruebas de la etapa 5, parte B, correctas`);
