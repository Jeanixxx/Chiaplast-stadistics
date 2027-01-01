// Pruebas de lógica pura de la etapa 5: el paro como un solo registro y las fórmulas (domain/paros.js).
import { build } from 'esbuild';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const dir = await mkdtemp(join(tmpdir(), 'chiaplast-etapa5-')), entrada = join(dir, 'entrada.js'), out = join(dir, 'modulos.mjs');
await writeFile(entrada, ['domain/paros.js', 'domain/numeros-anteriores.js'].map(m => `export * from ${JSON.stringify(resolve('src', m))};`).join('\n') + `\nexport { asegurarIds, idDe } from ${JSON.stringify(resolve('src/data/registros.js'))};`);
await build({ entryPoints: [entrada], bundle: true, format: 'esm', outfile: out, logLevel: 'silent' });
const M = await import(out);

let passed = 0;
const test = (nombre, fn) => { fn(); passed++; console.log('ok   ' + nombre); };
const cerca = (a, b, m) => assert.ok(a !== null && Math.abs(a - b) < 1e-9, (m || '') + ' ' + a + ' en vez de ' + b);
let n = 0;
const ev = (date, minutes, mas = {}) => ({ date, machine: 'BM-3', type: 'CORRECTIVO', desc: 'falla ' + (++n), minutes, ...mas });
const base = (events = [], workOrders = [], history = []) => { const db = { events, workOrders, history }; M.asegurarIds(db); return db; };
const contar = (db, desde, hasta, hoy = '2030-01-01', cuenta = {}, maquinas = [{ id: 'BM-3', area: 'dim' }]) => M.indicadores({ paros: M.armarParos(db).paros, maquinas, desde, hasta, hoy, cuenta: M.leerCuenta({ cuenta }) });
const AGOSTO = ['2026-08-01', '2026-08-31'];
const EJEMPLO = () => base([ev('2026-08-02', 60), ev('2026-08-02', 120), ev('2026-08-12', 180), ev('2026-08-20', 240, { type: 'PREVENTIVO' })]);

test('el ejemplo del plan: 10.0 h, MTTR 2.0 h, MTBF 5.0 días, 98.7 %', () => {
  const r = contar(EJEMPLO(), ...AGOSTO);
  cerca(r.total / 60, 10); cerca(r.mttr, 2); cerca(r.mtbf, 5); assert.equal(r.fallas, 3);
  cerca(r.disponibilidad, 100 * 734 / 744); assert.deepEqual([r.clases.preventivo.n, r.clases.preventivo.min], [1, 240]);
});
test('si dos fallas del mismo día son una: 2 fallas, MTTR 3.0 h, MTBF 10.0 días, mismo total', () => {
  const r = contar(EJEMPLO(), ...AGOSTO, undefined, { mismoDia: 'una' });
  cerca(r.total / 60, 10); cerca(r.mttr, 3); cerca(r.mtbf, 10); assert.equal(r.fallas, 2);
});
test('las cuentas de antes se conservan para compararlas', () => {
  const r = M.numerosAnteriores(EJEMPLO().events, new Set(['BM-3']), ...AGOSTO);
  cerca(r.mtbf, 9); cerca(r.mttr, 2.5);
  cerca(M.numerosAnteriores([ev('2026-08-01', 7200)], new Set(['BM-3']), ...AGOSTO).disponibilidad, 100 - 7200 / 44640 * 100);
  assert.deepEqual(['2027-01-01', '2027-01-31', '2027-02-01'].map(h => M.seComparan('2027-01-01', h)), [true, true, false]);
});
test('parada los primeros 5 días y vista el día 5: 0 %', () => {
  const r = contar(base([ev('2026-08-01', 5 * 1440)]), ...AGOSTO, '2026-08-05');
  assert.equal(r.disponibilidad, 0); assert.equal(r.programadas, 120); assert.ok(r.enCurso);
});
test('un periodo que no empieza no tiene disponibilidad, en vez de 100 %', () => assert.equal(contar(base(), '2026-09-01', '2026-09-30', '2026-08-05').disponibilidad, null));
test('un paro de varios días se reparte, también entre meses, y el total no cambia', () => {
  const db = base([ev('2026-08-31', 3000, { start: '10:00 p. m.' })]), p = M.armarParos(db).paros[0];
  assert.deepEqual(M.trozosDe(p), [{ dia: '2026-08-31', min: 120 }, { dia: '2026-09-01', min: 1440 }, { dia: '2026-09-02', min: 1440 }]);
  assert.equal(contar(db, ...AGOSTO).total + contar(db, '2026-09-01', '2026-09-30').total, 3000);
  assert.deepEqual([contar(db, ...AGOSTO).fallas, contar(db, '2026-09-01', '2026-09-30').fallas], [1, 0], 'la falla es del día en que empezó');
  assert.deepEqual(M.trozosDe({ minutos: 1440, evento: { date: '2026-08-31' } }).length, 1, 'un día completo sin hora de inicio no pasa al siguiente');
});
test('con horas de área menores, un día no pierde más de lo que trabaja', () => {
  const r = contar(base([ev('2026-08-01', 1440)]), '2026-08-01', '2026-08-02', undefined, { horas: { dim: 16 } });
  assert.deepEqual([r.programadas, r.perdidas, r.sobrante, r.disponibilidad], [32, 16, 8, 50]);
});
test('el día de descanso no es de trabajo: su paro suma horas, es falla y no baja la disponibilidad', () => {
  const r = contar(EJEMPLO(), ...AGOSTO, undefined, { descanso: { dim: '0' } }); // agosto de 2026 tiene 5 domingos, y el día 2 es uno
  assert.deepEqual([r.programadas, r.perdidas, r.enDescanso, r.sobrante, r.total, r.fallas], [624, 7, 3, 0, 600, 3]); cerca(r.disponibilidad, 100 * 617 / 624); cerca(r.mtbf, 5);
  const d = contar(EJEMPLO(), '2026-08-02', '2026-08-02', undefined, { descanso: { dim: '0' } });
  assert.deepEqual([d.disponibilidad, d.descansan, d.total], [null, true, 180]);
  assert.equal(contar(EJEMPLO(), ...AGOSTO, undefined, { descanso: { dim: 'no' } }).programadas, 744); assert.equal(contar(EJEMPLO(), ...AGOSTO, undefined, { descanso: { dim: '9' } }).programadas, 744, 'un dato que no es un día se ignora');
});
test('los días de trabajo salen igual contados uno por uno, con cualquier descanso y periodo', () => {
  const dia = i => { const d = new Date(2026, 7, 1 + i); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  for (const d of ['0', '1', '2', '3', '4', '5', '6', 'no']) for (let a = 0; a < 9; a++) for (let largo = 0; largo < 40; largo++) {
    const cuenta = M.leerCuenta({ cuenta: { descanso: { x: d } } }), dias = Array.from({ length: largo }, (_, i) => dia(a + i));
    assert.equal(M.diasDeTrabajo(cuenta, 'x', dia(a), dia(a + largo - 1)), dias.filter(f => !M.descansaEse(cuenta, 'x', f)).length, [d, a, largo].join());
  }
});
test('un apagón suma horas de paro y no es falla, salvo que la planta diga otra cosa', () => {
  const db = base([ev('2026-08-01', 60), ev('2026-08-03', 60, { type: 'Apagón' })]);
  assert.deepEqual([contar(db, ...AGOSTO).fallas, contar(db, ...AGOSTO).total], [1, 120]);
  assert.equal(contar(db, ...AGOSTO, undefined, { apagon: 'si' }).fallas, 2);
});
test('tipos: cada uno en su clase, y lo desconocido no se vuelve falla', () => {
  const de = t => M.claseDe(t);
  ['CORRECTIVO', 'Correctivo', 'Falla', 'FALLO', 'E-stop', 'Alarma VFD', 'Sensor', 'Neumática', 'Sobretemperatura'].forEach(t => assert.equal(de(t), 'falla', t));
  assert.deepEqual(['PREVENTIVO', 'Mantenimiento preventivo', 'Apagón', 'APAGON', 'NOTA', 'EVENTO', '', undefined].map(de), ['preventivo', 'preventivo', 'apagon', 'apagon', 'otro', 'otro', 'otro', 'otro']);
});
test('una falla sin duración no baja el MTTR y se dice cuántas son', () => {
  const r = contar(base([ev('2026-08-01', 120), ev('2026-08-03', 0)]), ...AGOSTO);
  cerca(r.mttr, 2); assert.deepEqual([r.fallas, r.sinDuracion], [2, 1]); cerca(r.mtbf, 2);
});
test('hora de inicio escrita de varias formas', () => assert.deepEqual(['08:00', '8:00 a. m.', '12:15 a.m.', '12:15 p. m.', '03:05 PM', '23:59:10', '0.4583333', '25:00', 'x', ''].map(M.inicioDe), [480, 480, 15, 735, 905, 1439, 660, null, null, null]));

// ---------- Un paro, tres lugares ----------
const orden = (mas = {}) => ({ id: 'OT-1', date: '2026-08-02', machine: 'BM-3', fault: 'Balero', priority: 'Alta', status: 'Abierta', downtime: 4, technician: 'Técnico 1', ...mas });
test('una orden de 4 h de antes, sin paro, son 4 h de paro, una sola vez', () => {
  const db = base([], [orden()], [['2026-08-02', 'Correctivo', 'BM-3', 'Balero', 'Técnico 1', 'Abierta']]), a = M.armarParos(db);
  assert.equal(contar(db, ...AGOSTO).total, 240); assert.deepEqual([a.paros.length, a.paros[0].renglones.length, a.renglones.length], [1, 1, 0]);
  db.workOrders[0].status = 'Cerrada'; db.history.unshift(['2026-08-04', 'Correctivo', 'BM-3', 'Balero', 'Técnico 1', 'Cerrado']);
  const b = M.armarParos(db); assert.deepEqual([b.paros.length, b.paros[0].renglones.length, b.renglones.length, b.paros[0].cerrado], [1, 2, 0, '2026-08-04']);
});
test('orden sin horas: no hay paro; paro con su orden importada: cuenta una vez', () => {
  assert.equal(M.armarParos(base([], [orden({ downtime: 0 })])).paros.length, 0);
  const db = base([ev('2026-08-02', 60, { desc: 'Balero' }), ev('2026-08-02', 60, { desc: 'Balero' })], [orden({ downtime: 1 }), orden({ id: 'OT-2', downtime: 1 })]);
  assert.deepEqual([contar(db, ...AGOSTO).total, M.armarParos(db).paros.map(p => p.ordenes.length)], [120, [1, 1]]);
});
test('leer no escribe nada', () => { const db = base([ev('2026-08-02', 60, { desc: 'Balero' })], [orden()], [['2026-08-02', 'CORRECTIVO', 'BM-3', 'Balero', 'T', 'x']]), antes = JSON.stringify(db); M.posiblesRepetidos(M.armarParos(db).paros); assert.equal(JSON.stringify(db), antes); });
test('corregir cambia el paro, su orden y su renglón, y guarda lo capturado primero', () => {
  const db = base([], [orden()], [['2026-08-02', 'Correctivo', 'BM-3', 'Balero', 'Técnico 1', 'Abierta']]);
  M.corregirParo(db, M.armarParos(db).paros[0], { minutes: 90, desc: 'Balero del motor', machine: 'BM-4', date: '2026-08-03' }, 'hoy');
  let a = M.armarParos(db); const p = a.paros[0];
  assert.deepEqual([a.paros.length, a.renglones.length, p.minutos, p.ordenes[0].downtime, p.ordenes[0].fault, p.renglones[0].slice(0, 4)], [1, 0, 90, 1.5, 'Balero del motor', ['2026-08-03', 'Correctivo', 'BM-4', 'Balero del motor']]);
  assert.deepEqual([p.evento.capturado.minutes, p.evento.capturado.machine], [240, 'BM-3']);
  M.corregirParo(db, p, { minutes: 30 }, 'mañana'); a = M.armarParos(db);
  assert.deepEqual([a.paros[0].minutos, a.paros[0].evento.capturado.minutes], [30, 240], 'lo primero no se pierde al corregir otra vez');
});
test('dos equipos que corrigen la misma orden vieja hacen el mismo registro', () => {
  const db = base([], [orden()]), otro = JSON.parse(JSON.stringify(db));
  [db, otro].forEach(d => M.corregirParo(d, M.armarParos(d).paros[0], { minutes: 90 }, 'x'));
  assert.equal(M.idDe(db.events[0]), M.idDe(otro.events[0])); assert.ok(M.idDe(db.events[0]));
});
test('borrar quita el paro de los tres lugares y nada más', () => {
  const db = base([ev('2026-08-02', 240, { desc: 'Balero' }), ev('2026-08-02', 30, { desc: 'Otro' })], [orden()], [['2026-08-02', 'Evento', 'BM-3', 'Balero', 'T', 'x'], ['2026-08-02', 'Preventivo', 'BM-3', 'Ejecutado: aceite', 'T', 'Cerrado']]);
  assert.equal(M.borrarParo(db, M.armarParos(db).paros.find(p => p.evento.desc === 'Balero')), 3);
  assert.deepEqual([contar(db, ...AGOSTO).total, db.workOrders.length, db.history.length], [30, 0, 1]);
});

// ---------- Repetidos ----------
const fila = (mas = {}) => ({ date: '2026-08-02', machine: 'BM-3', start: '08:00', minutes: 60, desc: 'Cambio de balero', ...mas });
const guardado = (...filas) => M.armarParos(base(filas.map(f => ({ type: 'CORRECTIVO', ...f })))).paros;
test('pegar lo mismo otra vez: ya estaban, aunque la hora venga escrita distinto', () => {
  assert.deepEqual(M.compararPegado([fila({ start: '8:00 a. m.', desc: 'cambio  de BALERO' })], guardado(fila())).map(x => x.estado), ['ya']);
  assert.deepEqual(M.compararPegado([fila(), fila()], []).map(x => x.estado), ['nuevo', 'doble']);
  assert.deepEqual(M.compararPegado([fila({ start: '' }), fila({ start: '' })], guardado(fila({ start: '' }), fila({ start: '' }))).map(x => x.estado), ['ya', 'ya']);
  assert.deepEqual(M.compararPegado([fila({ start: '' }), fila({ start: '' })], guardado(fila({ start: '' }))).map(x => x.estado), ['ya', 'doble']);
});
test('lo parecido se pregunta; otra hora, otro día u otra máquina es nuevo', () => {
  const g = guardado(fila());
  assert.equal(M.compararPegado([fila({ minutes: 120, desc: 'Banda rota' })], g)[0].estado, 'nuevo', 'misma hora, pero ni la duración ni el texto se parecen');
  assert.deepEqual([fila({ minutes: 75 }), fila({ desc: 'Ajuste de banda' }), fila({ start: '', desc: 'Balero, cambio' }), fila({ start: '09:00' }), fila({ date: '2026-08-03' }), fila({ machine: 'BM-4' })].map(f => M.compararPegado([f], g)[0].estado), ['parecido', 'parecido', 'parecido', 'nuevo', 'nuevo', 'nuevo']);
});
test('juntar repetidos no borra: cuentan una vez y separarlos los regresa', () => {
  const db = base([fila(), fila()].map(f => ({ type: 'CORRECTIVO', ...f })), [orden({ fault: 'Cambio de balero', downtime: 1 })]), g = M.posiblesRepetidos(M.armarParos(db).paros);
  assert.deepEqual([g.length, g[0].tipo, g[0].paros.length, contar(db, ...AGOSTO).total], [1, 'igual', 2, 120]);
  M.juntarParos(db, g[0].paros);
  let a = M.armarParos(db);
  assert.deepEqual([db.events.length, a.paros.length, a.paros[0].ordenes.length, a.paros[0].repetidos.length, contar(db, ...AGOSTO).total], [2, 1, 1, 1, 60]);
  assert.deepEqual(M.compararPegado([fila(), fila()], a.paros).map(x => x.estado), ['ya', 'ya'], 'volver a pegar tampoco los agrega');
  M.separarParo(db, a.paros[0].repetidos[0], a.paros[0]); a = M.armarParos(db);
  assert.deepEqual([a.paros.length, contar(db, ...AGOSTO).total, M.posiblesRepetidos(a.paros).length], [2, 120, 0]);
});
test('si el que quedó ya no está, el repetido vuelve a contar; una vuelta en círculo no desaparece horas', () => {
  const db = base([ev('2026-08-02', 60, { paro: 'a', repetidoDe: 'no está' })]); assert.equal(contar(db, ...AGOSTO).total, 60);
  const c = base([ev('2026-08-02', 60, { paro: 'a', repetidoDe: 'b' }), ev('2026-08-02', 60, { paro: 'b', repetidoDe: 'a' })]); assert.equal(contar(c, ...AGOSTO).total, 120);
});
console.log(`\n${passed} pruebas de la etapa 5 correctas`);
