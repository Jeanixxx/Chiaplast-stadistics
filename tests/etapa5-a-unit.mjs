// Pruebas de lógica pura de la etapa 5, captura y corrección: folios, cierre de órdenes, lo pegado, Power BI y limpieza de la nube.
import { build } from 'esbuild';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const dir = await mkdtemp(join(tmpdir(), 'chiaplast-etapa5a-')), entrada = join(dir, 'entrada.js'), out = join(dir, 'modulos.mjs');
const modulos = ['domain/paros.js', 'domain/ordenes.js', 'domain/duracion.js', 'data/registros.js', 'data/limpieza.js', 'data/cambio-tabla.js', 'core/deshacer.js', 'features/powerbi-export.js'];
await writeFile(entrada, modulos.map(m => `export * from ${JSON.stringify(resolve('src', m))};`).join('\n') + `\nexport { agregarSola } from ${JSON.stringify(resolve('src/features/weekly-import.js'))};`);
await writeFile(join(dir, 'nada.js'), 'export default class{}\nexport class jsPDF{}\nexport const createClient=null;');
await build({ entryPoints: [entrada], bundle: true, format: 'esm', outfile: out, logLevel: 'silent', alias: Object.fromEntries(['chart.js/auto', 'jspdf', '@supabase/supabase-js'].map(k => [k, join(dir, 'nada.js')])) });
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.document = { getElementById: () => null, querySelectorAll: () => [], addEventListener() {} };
globalThis.window = globalThis;
const M = await import(out);

let passed = 0;
const test = (nombre, fn) => { fn(); passed++; console.log('ok   ' + nombre); };
const base = (events = [], workOrders = [], history = []) => { const db = { events, workOrders, history }; M.asegurarIds(db); return db; };
const ev = (mas = {}) => ({ date: '2026-08-02', machine: 'BM-3', type: 'CORRECTIVO', severity: 'Media', desc: 'Balero', minutes: 60, start: '08:00', ...mas });
const orden = (mas = {}) => ({ id: 'OT-1', date: '2026-08-02', machine: 'BM-3', fault: 'Balero', priority: 'Alta', status: 'Abierta', downtime: 0, technician: 'Técnico 1', ...mas });
const renglon = (mas = []) => Object.assign(['2026-08-02', 'Correctivo', 'BM-3', 'Balero', 'Técnico 1', 'Abierta'], mas);
const uno = db => { const { paros } = M.armarParos(db); assert.equal(paros.length, 1); return paros[0]; };
const visible = r => M.sinMarcas(r).slice(0, 6);

// ---------- Corregir ----------
test('corregir el texto de un paro sin minutos propios no borra las horas de su orden', () => {
  const db = base([ev({ minutes: 0 })], [orden({ downtime: 4 })]);
  M.corregirParo(db, uno(db), { desc: 'Balero del motor' }, 'hoy');
  const p = uno(db);
  assert.deepEqual([p.minutos, p.ordenes[0].downtime, p.evento.capturado.minutes], [240, 4, 240]);
});
test('corregir técnico, tipo y severidad llega al paro, a su orden y a su renglón, y lo primero queda guardado', () => {
  const db = base([ev()], [orden({ downtime: 1 })], [renglon()]);
  M.corregirParo(db, uno(db), { tecnico: 'Técnico 2', type: 'PREVENTIVO', severity: 'Crítica' }, 'hoy');
  const p = uno(db);
  assert.deepEqual([p.evento.tecnico, p.ordenes[0].technician, p.ordenes[0].priority, ...visible(p.renglones[0]).slice(1, 5)], ['Técnico 2', 'Técnico 2', 'Crítica', 'PREVENTIVO', 'BM-3', 'Balero', 'Técnico 2']);
  assert.deepEqual([p.evento.capturado.tecnico, p.evento.capturado.type, p.evento.capturado.severity], ['Técnico 1', 'CORRECTIVO', 'Media']);
});
test('al corregir la fecha, el renglón cerrado del mismo día la sigue; el «Cerrado» de antes conserva la del cierre', () => {
  const db = base([ev()], [orden({ status: 'Cerrada', downtime: 1 })], [renglon({ 0: '2026-08-05', 5: 'Cerrado' }), renglon({ 5: 'Cerrado' })]);
  M.corregirParo(db, uno(db), { date: '2026-08-03' }, 'hoy');
  assert.deepEqual(db.history.map(r => r[0]), ['2026-08-05', '2026-08-03']);
});
test('volver a pegar el reporte de un paro ya corregido: ya estaba', () => {
  const db = base([ev()]), fila = { date: '2026-08-02', machine: 'BM-3', start: '08:00', minutes: 60, desc: 'Balero' };
  M.corregirParo(db, uno(db), { minutes: 90, date: '2026-08-03', machine: 'BM-4', start: '09:00' }, 'hoy');
  const estados = f => M.compararPegado([f], M.armarParos(db).paros)[0].estado;
  assert.deepEqual([estados(fila), estados({ ...fila, date: '2026-08-03', machine: 'BM-4', start: '09:00', minutes: 90 }), estados({ ...fila, start: '12:00' })], ['ya', 'ya', 'nuevo']);
  assert.deepEqual(M.compararPegado([fila, { ...fila, date: '2026-08-03', machine: 'BM-4', start: '09:00', minutes: 90 }], M.armarParos(db).paros).map(x => x.estado), ['ya', 'nuevo'], 'un paro responde por una sola fila');
});
test('la duración que escribe la ventana se vuelve a leer igual', () => {
  for (const min of [0, 1, 45, 60, 90, 120, 150, 1440, 1590, 7200, 60000]) assert.equal(M.parseDuration(M.textoDuracion(min)).minutes, min, M.textoDuracion(min));
  assert.deepEqual([M.textoDuracion(150), M.textoDuracion(120), M.textoDuracion(5)], ['2 h 30 min', '2 h', '5 min']);
});

test('un paro con evento y orden de antes: sus dos renglones son suyos, en cualquier orden', () => {
  const filas = [renglon(), renglon({ 1: 'Evento', 5: 'Registrado' })];
  for (const history of [filas, [...filas].reverse()]) { const a = M.armarParos(base([ev()], [orden({ downtime: 1 })], structuredClone(history))); assert.deepEqual([a.paros.length, a.paros[0].renglones.length, a.renglones.length], [1, 2, 0]); }
});

// ---------- Órdenes ----------
test('folios: miles en el mismo milisegundo no se repiten, ni con los que ya había', () => {
  const hoy = new Date(2027, 0, 1, 10), usados = new Set(['OT-123456']);
  const nuevos = Array.from({ length: 5000 }, () => M.folioNuevo(usados, 'OT-IMP-', hoy));
  assert.equal(new Set(nuevos).size, 5000); assert.equal(usados.size, 5001);
  assert.match(nuevos[0], /^OT-IMP-270101-[0-9A-F]{5}$/);
  assert.ok(M.folioNuevo(new Set(), 'OT-', new Date(2027, 0, 2, 10)).startsWith('OT-270102-'), 'otro día no puede dar el mismo');
});
test('cerrar una orden con horas: su renglón queda «Cerrado» y no se agrega otro', () => {
  const db = base([ev()], [orden({ downtime: 1 })], [renglon()]);
  M.cerrarOrden(db, db.workOrders[0], { fecha: '2026-08-05', cuando: 'x' });
  assert.deepEqual([db.history.length, visible(db.history[0]), db.workOrders[0].status, db.workOrders[0].cerrada, db.events.length], [1, renglon({ 5: 'Cerrado' }), 'Cerrada', '2026-08-05', 1]);
});
test('cerrar con folio repetido cierra esa fila y no la otra', () => {
  const db = base([], [orden({ downtime: 1 }), orden({ machine: 'BM-4', downtime: 2 })], [renglon(), renglon({ 2: 'BM-4' })]);
  M.cerrarOrden(db, db.workOrders[1], { fecha: '2026-08-05' });
  assert.deepEqual(db.workOrders.map(o => o.status), ['Abierta', 'Cerrada']); assert.deepEqual(db.history.map(r => r[5]), ['Abierta', 'Cerrado']);
});
test('cerrar una orden sin horas: escribirlas crea su paro; sin escribirlas no', () => {
  for (const liga of [{}, { paro: 'k' }]) {
    const nueva = () => base([], [orden(liga)], [liga.paro ? [...renglon(), 'paro:k'] : renglon()]);
    let db = nueva();
    M.cerrarOrden(db, db.workOrders[0], { fecha: '2026-08-05', minutos: 0 });
    assert.deepEqual([M.armarParos(db).paros.length, db.history.length, db.history[0][5]], [0, 1, 'Cerrado']);
    db = nueva();
    M.cerrarOrden(db, db.workOrders[0], { fecha: '2026-08-05', minutos: 150, datos: { sintoma: 's' } });
    const p = uno(db);
    assert.deepEqual([p.minutos, p.clase, p.deOrden, p.evento.sintoma, p.ordenes[0].downtime, p.renglones.length, p.renglones[0][5], M.armarParos(db).renglones.length], [150, 'falla', false, 's', 2.5, 1, 'Cerrado', 0]);
  }
});
test('dos equipos que cierran la misma orden con horas hacen el mismo paro', () => {
  const db = base([], [orden()], [renglon()]), otro = structuredClone(db);
  [db, otro].forEach(d => M.cerrarOrden(d, d.workOrders[0], { fecha: '2026-08-05', minutos: 60 }));
  assert.equal(M.idDe(db.events[0]), M.idDe(otro.events[0]));
});
test('cerrar corrige las horas si se cambian, y cerrar sin renglón lo agrega ligado', () => {
  let db = base([ev()], [orden({ downtime: 1 })], [renglon()]);
  M.cerrarOrden(db, db.workOrders[0], { fecha: '2026-08-05', minutos: 90, cuando: 'x' });
  assert.deepEqual([uno(db).minutos, db.workOrders[0].downtime, uno(db).evento.capturado.minutes], [90, 1.5, 60]);
  db = base([], [orden({ downtime: 1 })]);
  M.cerrarOrden(db, db.workOrders[0], { fecha: '2026-08-05' });
  assert.deepEqual([db.history.length, uno(db).renglones.length, M.armarParos(db).renglones.length], [1, 1, 0]);
});

// ---------- Deshacer ----------
test('Deshacer regresa completo cada paso: agregar, corregir, borrar, juntar y cerrar', () => {
  const datos = { ...ev(), tecnico: 'Técnico 1' }, db = base([ev({ desc: 'Otro' })], [], []);
  M.tomarBase(db);
  const paso = (que, hacer) => {
    const limpio = () => JSON.stringify(['events', 'workOrders', 'history'].map(k => db[k].map(f => M.canon(M.sinMarcas(f)))));
    const antes = limpio(); hacer(); M.asegurarIds(db); M.anotarCambios(db); assert.notEqual(limpio(), antes, que);
    const r = M.deshacerUltimo(db); M.olvidarUltimo(db); assert.deepEqual([limpio(), r.ajenos], [antes, 0], que);
    hacer(); M.asegurarIds(db); M.anotarCambios(db); // y se vuelve a hacer para el paso que sigue
  };
  const el = desc => M.armarParos(db).paros.find(p => p.evento.desc === desc);
  paso('agregar', () => M.agregarParo(db, { clave: 'k1', datos, renglon: renglon(), orden: orden({ downtime: 1 }) }));
  paso('corregir', () => M.corregirParo(db, el('Balero'), { desc: 'Balero nuevo', minutes: 30 }, 'x'));
  paso('cerrar', () => M.cerrarOrden(db, db.workOrders[0], { fecha: '2026-08-09', minutos: 45, cuando: 'y' }));
  paso('juntar', () => M.juntarParos(db, [el('Balero nuevo'), el('Otro')]));
  paso('borrar', () => M.borrarParo(db, el('Balero nuevo')));
  assert.deepEqual(['events', 'workOrders', 'history'].map(k => db[k].length), [0, 0, 0]);
});

// ---------- Pegar ----------
test('sin tocar nada: nuevas y parecidas entran; las que ya estaban no; dobles solo sin hora', () => {
  assert.deepEqual([['nuevo', '08:00'], ['parecido', '08:00'], ['ya', '08:00'], ['ya', ''], ['doble', '08:00'], ['doble', '']].map(([e, start]) => M.agregarSola(e, { start })), [true, true, false, false, false, true]);
});

// ---------- Power BI ----------
test('Power BI: 8 filas y 640 minutos; un renglón por día y las columnas de siempre primero', () => {
  const db = base([ev({ minutes: 100, sintoma: 'S', desc: 'a;b' }), ev({ minutes: 200, desc: 'c', type: 'PREVENTIVO' }), ev({ minutes: 40, desc: 'd', start: '23:40' }), ev({ desc: 'e', paro: 'q' }), ev({ desc: 'e', repetidoDe: 'q' }), ev({ minutes: 0, desc: 'f' }), ev({ minutes: 50, desc: 'g', type: 'Apagón' }), ev({ minutes: 70, desc: 'h' })], [orden({ fault: 'solo la orden', downtime: 2 })]);
  const { paros } = M.armarParos(db), [titulos, ...filas] = M.filasPowerBI(paros), suma = filas.reduce((a, f) => a + f[7], 0);
  assert.equal(titulos.join(), 'fecha,maquina,tipo,sintoma,componente,modo_falla,accion,minutos_paro,descripcion,confianza,clase,dia_de_paro,id_paro');
  assert.deepEqual([paros.length, filas.length, suma, (M.indicadores({ paros, maquinas: [{ id: 'BM-3', area: 'dim' }], desde: '2026-08-01', hasta: '2026-08-31', hoy: '2030-01-01', cuenta: M.leerCuenta({}) }).total / 60).toFixed(1)], [8, 9, 640, '10.7']);
  const largo = filas.filter(f => f[8] === 'd');
  assert.deepEqual(largo.map(f => [f[0], f[7], f[11]]), [['2026-08-02', 20, '1 de 2'], ['2026-08-03', 20, '2 de 2']]); assert.equal(largo[0][12], largo[1][12]);
  assert.deepEqual([filas[0][3], filas[0][8], filas.find(f => f[8] === 'g')[10], filas.find(f => f[8] === 'solo la orden').slice(7, 12).filter((x, i) => i !== 2)], ['S', 'a,b', 'apagon', [120, 'solo la orden', 'falla', '1 de 1']]);
});

// ---------- Limpieza de la nube ----------
let num = 0;
const T = n => new Date(Date.UTC(2026, 11, 1, 0, 0, n)).toISOString(), uuid = () => '00000000-0000-4000-8000-' + String(++num).padStart(12, '0');
const fila = (collection, record, t = 1, id = uuid()) => ({ id, tipo: 'diario', fecha_reporte: '2026-12-01', area: '', maquina: '', datos: { _syncVersion: 1, collection, record, deleted: false, clientUpdatedAt: T(t) }, actualizado_en: T(t) });
const limpia = (filas, que = 'junta') => { const d = {}; M.ensayar(filas).dudas.forEach(x => { d[x.clave] = que; }); return M.ensayar(filas, d); };
const de = (r, k) => r.filas.filter(f => f.collection === k);
test('limpiar: lo ya juntado o separado en la app no se pregunta, y sus horas no se cuentan dos veces', () => {
  const r = M.ensayar([fila('events', ev({ paro: 'a' })), fila('events', ev({ paro: 'b', repetidoDe: 'a' })), fila('events', ev({ machine: 'BM-4', paro: 'c', unico: 1 })), fila('events', ev({ machine: 'BM-4', paro: 'd', unico: 1 }))]);
  assert.deepEqual([r.dudas.length, de(r, 'events').length, r.horas], [0, 4, [{ mes: '2026-08', antes: 180, despues: 180, juntadas: 0 }]]);
  assert.deepEqual(M.comprobar(r, r.filas.map(f => ({ ...fila(f.collection, f.record, 1, f.id), de_antes: f.de_antes }))), []);
});
test('limpiar: una tercera copia de dos que son distintos se junta con una sola', () => {
  const r = limpia([fila('events', ev({ paro: 'c', unico: 1 }), 1), fila('events', ev({ paro: 'd', unico: 1 }), 1), fila('events', ev({ paro: 'e' }), 2)]);
  assert.deepEqual(de(r, 'events').map(f => f.record.paro).sort(), ['c', 'd']);
});
test('limpiar: al juntar, lo que apuntaba al que se va apunta al que queda; nada suma de más', () => {
  const filas = [
    fila('events', ev({ paro: 'a', kgTarget: 4000 }), 2), fila('history', [...renglon({ 1: 'Evento', 5: 'Registrado' }), 'paro:a'], 2),
    fila('events', ev(), 1, 'id-b'), fila('workOrders', orden({ downtime: 1, paro: 'id-b', fault: 'otro texto' }), 1), fila('history', [...renglon({ 3: 'otro texto' }), 'paro:id-b'], 1),
    fila('events', ev({ paro: 'c', repetidoDe: 'id-b' }), 1),
  ], r = limpia(filas), db = { events: [], workOrders: [], history: [] };
  r.filas.filter(f => db[f.collection]).forEach(f => db[f.collection].push(M.conMarcas(f.record, f.id, '')));
  const { paros, renglones } = M.armarParos(db);
  assert.deepEqual([de(r, 'events').map(f => f.record.paro), de(r, 'events')[1].record.repetidoDe, de(r, 'workOrders')[0].record.paro], [['a', 'c'], 'a', 'a']);
  assert.deepEqual([paros.length, paros[0].minutos, paros[0].ordenes.length, paros[0].renglones.length, paros[0].repetidos.length, renglones.length], [1, 60, 1, 1, 1, 0]);
  assert.deepEqual(r.horas, [{ mes: '2026-08', antes: 120, despues: 60, juntadas: 60 }]);
  const estan = new Set(r.filas.flatMap(f => f.de_antes)); assert.ok(filas.every(f => estan.has(f.id)), 'cada fila vieja está en la nueva, directa o en de_antes');
});
test('limpiar: la orden del paro que se va, también con folio a mano, no queda suelta con sus horas', () => {
  const cargar = filas => { const db = { events: [], workOrders: [], history: [] }; filas.forEach(f => db[f.collection || f.datos.collection]?.push(M.conMarcas(f.record || f.datos.record, f.id, ''))); return M.armarParos(db); }, min = a => a.paros.reduce((s, p) => s + p.minutos, 0);
  const casos = [
    [fila('events', ev({ type: 'PREVENTIVO', desc: 'Lubricar', kgTarget: 100 })), fila('events', ev({ desc: 'Balero roto' })), fila('workOrders', orden({ id: 'OT-IMP-1', fault: 'Balero roto', downtime: 1 }))],
    [fila('events', ev({ desc: 'Balero roto' }), 1), fila('workOrders', orden({ id: 'OT-IMP-1', fault: 'Balero roto', downtime: 1 })), fila('events', ev(), 2), fila('workOrders', orden({ id: 'OT-123', downtime: 1 }))],
  ];
  casos.forEach((filas, i) => { const r = limpia(filas); assert.deepEqual([min(cargar(filas)), min(cargar(r.filas)), de(r, 'workOrders').length], [120, 60, i + 1]); assert.deepEqual(r.horas.map(h => [h.antes, h.despues]), [[120, 60]]); });
});
test('pasar a la tabla nueva con un cambio sin subir en la orden del paro que se juntó: apunta al que queda', () => {
  const viejas = [fila('events', ev({ paro: 'a', kgTarget: 4 }), 1), fila('events', ev({ paro: 'b' }), 2), fila('workOrders', orden({ paro: 'b', downtime: 1 }), 2)], r = limpia(viejas);
  const nuevas = r.filas.map(f => ({ ...fila(f.collection, f.record, 3, f.id), de_antes: f.de_antes })), db = { events: [], workOrders: [], history: [] };
  viejas.forEach((f, i) => db[f.datos.collection].push(M.conMarcas(i === 2 ? { ...f.datos.record, status: 'Cerrada' } : f.datos.record, f.id, i === 2 ? T(50) : f.actualizado_en)));
  const x = M.pasarATablaNueva({ db, nuevas, viejas, ahora: T(60) }).db;
  assert.deepEqual([x.workOrders[0].paro, x.workOrders[0].status, M.armarParos(x).paros.map(p => p.minutos)], ['a', 'Cerrada', [60]]);
});
test('texto corregido en el Historial con la 1.5.0: el renglón sigue siendo del paro, si no hay otro con quien confundirlo', () => {
  const a = M.armarParos(base([ev()], [], [renglon({ 1: 'CORRECTIVO', 3: 'Balero del motor cambiado' })])); assert.deepEqual([a.paros[0].renglones.length, a.renglones.length], [1, 0]);
  const b = M.armarParos(base([ev(), ev({ desc: 'Banda', start: '12:00' })], [], [renglon({ 3: 'Otra cosa' })])); assert.equal(b.renglones.length, 1, 'con dos paros no se adivina');
  const c = M.armarParos(base([ev()], [], [renglon({ 1: 'Preventivo', 3: 'Ejecutado: balero' })])); assert.equal(c.renglones.length, 1, 'un preventivo no es el renglón de una falla');
});
test('orden y paro de antes con horas distintas: al corregir se conserva lo que decía la orden; y se prefiere la orden con sus mismas horas', () => {
  const db = base([ev({ minutes: 30 })], [orden({ downtime: 4 })]); M.corregirParo(db, uno(db), { severity: 'Alta' }, 'x'); assert.deepEqual([db.events[0].capturado.minutes, db.events[0].capturado.minutosOrden, db.workOrders[0].downtime], [30, 240, 0.5]);
  const d = base([ev({ minutes: 60 }), ev({ minutes: 120, start: '12:00' })], [orden({ downtime: 2 })]); assert.deepEqual(M.armarParos(d).paros.map(p => p.ordenes.length), [0, 1]);
});
console.log(`\n${passed} pruebas de captura y corrección correctas`);
