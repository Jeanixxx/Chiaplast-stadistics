// Pruebas de lógica pura de la etapa 3: lista única, identificador fijo, conversión, deshacer, limpieza y paso a la tabla nueva.
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const dir = await mkdtemp(join(tmpdir(), 'chiaplast-etapa3-'));
const entrada = join(dir, 'entrada.js'), out = join(dir, 'modulos.mjs');
const modulos = ['domain/catalogo.js', 'domain/uuid.js', 'data/registros.js', 'data/conversion.js', 'data/limpieza.js', 'data/cambio-tabla.js', 'data/ventanas.js', 'core/deshacer.js', 'features/weekly-import.js', 'domain/production.js', 'domain/preventivos.js'];
await writeFile(entrada, modulos.map(m => `export * from ${JSON.stringify(resolve('src', m))};`).join('\n') + `\nexport { state } from ${JSON.stringify(resolve('src/core/state.js'))};\nexport { syncMachines, allMachineIds } from ${JSON.stringify(resolve('src/domain/machines.js'))};`);
// Las librerías de pantalla no hacen falta para la lógica.
await writeFile(join(dir, 'nada.js'), 'export default class{}\nexport class jsPDF{}\nexport const createClient=null;');
await build({ entryPoints: [entrada], bundle: true, format: 'esm', outfile: out, logLevel: 'silent', alias: Object.fromEntries(['chart.js/auto', 'jspdf', '@supabase/supabase-js'].map(k => [k, join(dir, 'nada.js')])) });
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.document = { getElementById: () => null };
const M = await import(out);
const { CATALOGO, MACHINE_DB, PM_ITEMS, PM_LAYOUT, SIN_PRECISAR, NOMBRES_1_3, state } = M;

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('ok   ' + name); };
const T = n => new Date(Date.UTC(2026, 11, 1, 0, 0, n)).toISOString();

// ---------- Lista única ----------
// Informes lleva el mismo archivo: su prueba tiene escrita esta misma huella. Si el archivo cambia, cambia en las dos apps.
const HUELLA = 'ce0174b0143617cc94eeb27b1ce3c1d2cfddea04097834940377dfa7111635a6';
const archivo = await readFile('src/data/catalogo-maquinas.json');
const [regresar, html, css] = await Promise.all(['supabase/etapa-3/3-regresar.sql', 'index.html', 'src/styles/styles.css'].map(f => readFile(f, 'utf8')));
test('el archivo de la lista es el acordado, byte por byte', () => {
  assert.equal(createHash('sha256').update(archivo).digest('hex'), HUELLA);
});

test('101 máquinas más 2 por confirmar; nombres únicos y kg vacío que no se vuelve 0', () => {
  assert.equal(MACHINE_DB.length, 103);
  assert.deepEqual(MACHINE_DB.filter(m => m.fuera).map(m => m.code), ['HORNO M', 'SELLADORA M6']);
  assert.equal(new Set(MACHINE_DB.map(m => m.code.toUpperCase())).size, 103);
  const cuenta = a => MACHINE_DB.filter(m => m.area === a && !m.fuera).length;
  assert.deepEqual(['Cam', 'Dim', 'Bsl', 'Extrusión 1', 'Extrusión 2'].map(cuenta), [15, 20, 17, 32, 17]);
  CATALOGO.maquinas.forEach((m, i) => assert.equal(MACHINE_DB[i].dailyKg, m.kg));
  assert.ok(MACHINE_DB.some(m => m.dailyKg === null) && !MACHINE_DB.some(m => m.dailyKg === 0));
  assert.equal(NOMBRES_1_3.size, 79);
  assert.deepEqual(['FLEJADORA CAM', 'FLEJADORA BSL', 'ELEVADOR', 'IMP-1'].map(c => MACHINE_DB.find(m => m.code === c)?.id), ['CAM:FLEJADORA', 'BSL:FLEJADORA', 'BSL:ELEVADOR', 'IMP:IMP-1']);
});

test('áreas: se guardan como siempre y se enseñan con las palabras de Informes', () => {
  assert.deepEqual(['CAM', 'cam', 'Dim', ' bsl ', 'EXT1', 'extrusion 2', 'Extrusión 1', 'Corte'].map(M.areaDe), ['Cam', 'Cam', 'Dim', 'Bsl', 'Extrusión 1', 'Extrusión 2', 'Extrusión 1', 'Corte']);
  assert.deepEqual(['Cam', 'Dim', 'Bsl', 'Extrusión 1', 'Corte'].map(M.nombreArea), ['CAM', 'DIM', 'BSL', 'Extrusión 1', 'Corte']);
  assert.equal(M.verEtiqueta('Cam · BK-1'), 'CAM · BK-1'); assert.equal(M.verEtiqueta(undefined), '');
});

test('nombres anteriores: se reconocen todos los del catálogo; una FLEJADORA sin área no se adivina', () => {
  CATALOGO.maquinas.forEach((m, i) => m.antes.forEach(a => {
    const nombre = a.slice(a.indexOf(':') + 1);
    assert.equal(M.maquinaActual(nombre, a.split(':')[0]), MACHINE_DB[i].code, a);
  }));
  assert.deepEqual(['ELEVADOR H', 'RF', 'RF 2', 'FUELLADORA', 'elevador h', 'BK-99', 'HORNO M', 'SELLADORA M6'].map(x => M.maquinaActual(x)), ['ELEVADOR', 'RF-1', 'RF-2', 'FUELLADORA 1', 'ELEVADOR', 'BK-99', 'HORNO M', 'SELLADORA M6']);
  assert.deepEqual(['', 'DIM', 'Bsl', 'CAM', 'otra'].map(a => M.maquinaActual('FLEJADORA', a)), [SIN_PRECISAR, 'FLEJADORA-1', 'FLEJADORA BSL', 'FLEJADORA CAM', SIN_PRECISAR]);
  assert.equal(M.maquinaActual(SIN_PRECISAR), SIN_PRECISAR);
});

test('lo escrito en un reporte: sin espacios, sin guion y con los apodos de siempre', () => {
  const t = { SL1: 'BSL-1', 'sl 06': 'BSL-6', BM1: 'BM-1', 'bk 8': 'BK-8', B2: 'B-02', B03: 'B-03', D4: 'BD-4', 'EXT A4': 'EXT-A4', EXTN3: 'EXT-N3', 'ext-20': 'EXT-20', EXT7: 'EXT-7', RF: 'RF-1', 'RF 2': 'RF-2', RF2: 'RF-2',
    FUELLADORA: 'FUELLADORA 1', 'Selladora M2': 'SELLADORA M2', SELLADORA1: 'SELLADORA M1', 'SELLADORA 6': 'SELLADORA M6', HORNO: 'HORNO M', 'HORNO 2': 'HORNO-2', 'Horno M3': 'HORNO-3', 'HORNO 8': 'HORNO 8', SILO2: 'SILO 2', SILO: 'SILO',
    'ELEVADOR H': 'ELEVADOR', ELEVADOR: 'ELEVADOR', 'FLEJADORA 2': 'FLEJADORA-2', FLEJADORA: SIN_PRECISAR, 'FLEJADORA BSL': 'FLEJADORA BSL', IMP1: 'IMP-1', 'BK-9': 'BK-9', BK9: 'BK-9', PRENSA: 'PRENSA' };
  for (const [escrito, queda] of Object.entries(t)) assert.deepEqual([escrito, M.maquinaDelCatalogo(escrito)], [escrito, queda]);
  assert.deepEqual(['CAM', 'DIM', 'bsl'].map(a => M.maquinaDelCatalogo('FLEJADORA', a)), ['FLEJADORA CAM', 'FLEJADORA-1', 'FLEJADORA BSL']);
});

test('tablero: las 101 casillas son las de Informes y las marcas de antes se siguen viendo', () => {
  assert.equal(PM_ITEMS.length, 101);
  assert.deepEqual(PM_ITEMS.map(i => i.id).sort(), CATALOGO.maquinas.filter(m => !m.fuera).map(m => m.id).sort());
  assert.deepEqual(PM_LAYOUT.map(z => z.title), ['CAM', 'DIM', 'BSL', 'Extrusión 1', 'Extrusión 2']);
  const viejas = ['CAM:IMP-1', 'DIM:SELLADORA-1', 'DIM:HORNO-M-4', 'DIM:FLEJADORA-1', 'BSL:ELEVADOR', 'EXT1:RF', 'EXT1:RF 2', 'EXT1:FUELLADORA', 'CAM:BC-1#2'], hechas = Object.fromEntries(viejas.map((k, i) => [k, { d: '2026-12-0' + (i + 1), t: 1 }]));
  const del = h => M.estadoDelMes(M.preventivos([{ id: 'board:2026-12', _syncKind: 'pmBoard', month: '2026-12', board: { v: 1, done: h } }]), '2026-12'), ver = h => { const e = del(h); return PM_ITEMS.filter(i => e.get(i.id)?.hecho).map(i => i.name); };
  const vistas = ver(hechas);
  assert.deepEqual(vistas.sort(), ['ELEVADOR', 'FLEJADORA-1', 'FUELLADORA 1', 'HORNO-4', 'IMP-1', 'RF-1', 'RF-2', 'SELLADORA M1']);
  const hoy = M.marcasActuales(hechas);
  assert.equal(Object.keys(hoy).length, 9); assert.deepEqual(hoy['CAM:BC-1#2'], hechas['CAM:BC-1#2']);
});

test('lista personalizada en la 1.3.0: se junta, nada desconocido se pierde y las nuevas entran', () => {
  const vieja = [...NOMBRES_1_3].filter(n => n !== 'FLEJADORA' && n !== 'BM-5').map(n => { const m = MACHINE_DB.find(x => x.code === M.maquinaActual(n)); return { area: m.area, code: n, dailyKg: m.dailyKg || 0 }; });
  vieja.push({ area: 'Cam', code: 'FLEJADORA', dailyKg: 0 }, { area: 'Dim', code: 'FLEJADORA', dailyKg: 7 }, { area: 'Bsl', code: 'FLEJADORA', dailyKg: 0 });
  vieja.find(r => r.code === 'BK-1').dailyKg = 2100; vieja.find(r => r.code === 'EXT-8').area = 'Extrusión 2'; vieja.find(r => r.code === 'BK-2').dailyKg = 0;
  vieja.push({ area: 'Dim', code: 'BM-9', dailyKg: 500 }, { area: 'Extrusión 1', code: 'EXT-20', dailyKg: 900 }, { area: 'Corte', code: 'PRENSA', dailyKg: 0 });
  const c = M.cambiosDeListaVieja(vieja), lista = M.armarLista(c), fila = code => { const m = lista.find(x => x.code === code); return m && [m.area, m.dailyKg, m.id]; };
  assert.equal(c.length, 8);
  assert.deepEqual([fila('BK-1'), fila('BK-2'), fila('EXT-8'), fila('FLEJADORA-1'), fila('BM-9'), fila('EXT-20'), fila('PRENSA'), fila('BM-5')],
    [['Cam', 2100, 'CAM:BK-1'], ['Cam', null, 'CAM:BK-2'], ['Extrusión 2', 1500, 'EXT1:EXT-8'], ['Dim', 7, 'DIM:FLEJADORA-1'], ['Dim', 500, 'PROPIA:BM-9'], ['Extrusión 1', 900, 'EXT1:EXT-20'], ['Corte', null, 'PROPIA:PRENSA'], undefined]);
  assert.ok(fila('SILO 1') && fila('HORNO-5') && lista.length === 103 - 1 + 2);
  assert.deepEqual(M.cambiosDeListaVieja([...NOMBRES_1_3].flatMap(n => (n === 'FLEJADORA' ? ['Cam', 'Dim', 'Bsl'] : [MACHINE_DB.find(x => x.code === M.maquinaActual(n)).area]).map(area => ({ area, code: n, dailyKg: MACHINE_DB.find(x => x.code === M.maquinaActual(n, area)).dailyKg || 0 })))), [], 'una lista igual a la de fábrica no deja cambios');
  assert.deepEqual(M.cambiosDeListaVieja(null), []);
});

// ---------- Identificador fijo ----------
test('uuid fijo: versión 5 de verdad, igual para la misma persona aunque cambien mayúsculas, acentos o espacios', () => {
  assert.equal(M.uuid5('6ba7b810-9dad-11d1-80b4-00c04fd430c8', 'www.example.com'), '2ed6657d-e927-568b-95e1-2665a8aea6a2');
  for (let i = 0; i < 200; i++) {
    const texto = 'ñ€'.repeat(i) + i, esp = Buffer.from('6ba7b8109dad11d180b400c04fd430c8', 'hex'), h = createHash('sha1').update(esp).update(texto).digest();
    h[6] = (h[6] & 15) | 0x50; h[8] = (h[8] & 63) | 0x80;
    assert.equal(M.uuid5('6ba7b810-9dad-11d1-80b4-00c04fd430c8', texto).replace(/-/g, ''), h.toString('hex').slice(0, 32));
  }
  const p = M.idPersona('José Peña  Uno');
  assert.ok(['JOSE PEÑA UNO', ' josé peña uno ', 'José Pen\u0303a Uno'].every(n => M.idPersona(n) === p));
  assert.notEqual(M.idPersona('Jose Pena Uno'), p);
  assert.equal(new Set(MACHINE_DB.map(m => M.idFijo('maquina', m.id))).size, 103);
  // Escritos aquí para que nadie los cambie sin querer: ya estarían en la nube.
  assert.deepEqual([M.idFijo('maquina', 'CAM:BK-1'), M.idPersona('Persona Uno'), M.idAjuste('config.crew')], ['58b18776-fade-5e04-871b-e648c669c6c1', 'ebde85ab-da65-547f-b913-ecb54a793d60', '384f6465-95d8-51ad-abd1-faebf00aa869']);
});

test('asegurar identificadores: máquinas y personas siempre el mismo; dos personas iguales no comparten', () => {
  const db = { machines: [{ id: 'BK-1', lista: 'CAM:BK-1' }], events: [{ desc: 'x' }], history: [['a', 'b']], meal: { employees: [{ nombre: 'Persona Uno' }, { nombre: 'persona uno' }] } };
  M.asegurarIds(db);
  assert.equal(db.machines[0]._supabaseId, M.idFijo('maquina', 'CAM:BK-1'));
  assert.equal(db.meal.employees[0]._supabaseId, M.idPersona('Persona Uno')); assert.notEqual(db.meal.employees[1]._supabaseId, db.meal.employees[0]._supabaseId);
  assert.ok(M.idDe(db.events[0]) && M.idDe(db.history[0]) && db.history[0].length === 4);
  const antes = JSON.stringify(db); M.asegurarIds(db); assert.equal(JSON.stringify(db), antes);
});

// ---------- Conversión ----------
class Almacen {
  constructor(o = {}) { this.m = new Map(Object.entries(o)); }
  get length() { return this.m.size; }
  key(i) { return [...this.m.keys()][i] ?? null; }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}
const ev = (machine, minutes, date = '2026-12-05', mas = {}) => ({ date, machine, type: 'CORRECTIVO', desc: machine + ' ' + minutes, minutes, ...mas });
const vieja = (extra = {}) => ({ machines: [], events: [], workOrders: [], history: [], pm: [], parts: [], pmChecks: [], dailyChecks: [], kanban: [], meal: { employees: [], historial: [], semanaActual: [], config: { numSemana: 1, nextId: 20 } }, ...extra });

test('conversión: cada registro sigue, cambia solo el nombre de la máquina y las horas por mes cuadran', () => {
  const db = vieja({
    events: [ev('BM-2', 60), ev('ELEVADOR H', 30), ev('FLEJADORA', 45), ev('EXT-20', 60), ev('RF', 90, '2026-11-20'), ev('PRENSA', 15), ev('HORNO M', 20), ev('BM-2', 10, '2026-11-01')],
    history: [['2026-12-05', 'X', 'ELEVADOR H', 'd', 't', 'r', '__cloudid:h1', '__cloudts:' + T(1)]], pm: [['FUELLADORA', 'a', 'Mensual', '2026-12-01', '2027-01-01', 'Media']],
    dailyChecks: [{ id: '1', machine: 'FLEJADORA', area: 'Cam', machineLabel: 'Cam · FLEJADORA' }, { id: '2', machine: 'ELEVADOR H', area: 'Bsl', machineLabel: 'Bsl · ELEVADOR H' }],
    technicalNotes: [{ id: 'n', machine: 'FLEJADORA', area: 'Dim' }],
  });
  const a = new Almacen({ SL_CMMS_DB_v2: JSON.stringify(db), SL_FIN_CONFIG: JSON.stringify({ costoRefaccion: '5', machine: 'ELEVADOR H', horasDe: 'paros:ELEVADOR H' }), 'chiaplast-preventive-checklist-v1:2026-12-05': '{"RF":true,"BK-1":true}' }), antes = JSON.stringify([...a.m]);
  assert.ok(M.hayQueConvertir(a));
  const { plan, resumen, db: original } = M.planDeConversion(a, T(9));
  assert.equal(JSON.stringify([...a.m]), antes, 'calcular no escribe'); assert.deepEqual(original, db);
  plan.forEach(([k, v]) => a.setItem(k, v));
  const d = JSON.parse(a.getItem('SL_CMMS_DB_v2'));
  assert.deepEqual(d.events.map(e => e.machine), ['BM-2', 'ELEVADOR', SIN_PRECISAR, 'EXT-20', 'RF-1', 'PRENSA', 'HORNO M', 'BM-2']);
  assert.deepEqual(d.events.map(({ machine, ...e }) => e), db.events.map(({ machine, ...e }) => e), 'lo demás del registro no cambia');
  assert.deepEqual([d.history[0][2], M.idDe(d.history[0]), M.horaDe(d.history[0]), d.pm[0][0]], ['ELEVADOR', 'h1', T(1), 'FUELLADORA 1']);
  assert.deepEqual(d.dailyChecks.map(c => [c.machine, c.machineLabel]), [[SIN_PRECISAR, SIN_PRECISAR], ['ELEVADOR', 'Bsl · ELEVADOR']], 'Cam junto a FLEJADORA lo ponía la app siempre');
  assert.equal(d.technicalNotes[0].machine, 'FLEJADORA-1', 'en la nota el área la elegía la persona');
  assert.deepEqual(JSON.parse(a.getItem('SL_FIN_CONFIG')), { costoRefaccion: '5', machine: 'ELEVADOR', horasDe: 'paros:ELEVADOR' });
  assert.deepEqual(JSON.parse(a.getItem('chiaplast-preventive-checklist-v1:2026-12-05')), { 'RF-1': true, 'BK-1': true });
  assert.deepEqual(resumen.meses, [{ mes: '2026-11', total: 100, antes: 10, ahora: 100, entran: { RF: 90 } }, { mes: '2026-12', total: 230, antes: 155, ahora: 215, entran: { 'EXT-20': 60 } }]);
  assert.equal(resumen.sinPrecisar, 1);
  assert.ok(!M.hayQueConvertir(a), 'corre una sola vez');
  assert.deepEqual(M.convertirDb(JSON.parse(JSON.stringify(d)), null), d);
});

test('conversión al azar: mismo número de registros, mismos minutos totales y ningún mes cuenta menos', () => {
  let s = 11; const azar = n => (s = (s * 48271) % 2147483647) % n;
  const nombres = [...NOMBRES_1_3, 'EXT-20', 'RF', 'RF 2', 'FUELLADORA', 'SILO 1', 'HORNO-M-2', 'PRENSA', 'SIN ASIGNAR', ''];
  for (let v = 0; v < 300; v++) {
    const db = vieja({ events: Array.from({ length: azar(30) }, () => ev(nombres[azar(nombres.length)], azar(200), '2026-' + String(1 + azar(12)).padStart(2, '0') + '-10')) });
    const { plan, resumen } = M.planDeConversion(new Almacen({ SL_CMMS_DB_v2: JSON.stringify(db) })), d = JSON.parse(plan[0][1]), suma = x => x.events.reduce((a, e) => a + e.minutes, 0);
    assert.equal(d.events.length, db.events.length); assert.equal(suma(d), suma(db));
    resumen.meses.forEach(m => { assert.ok(m.ahora >= m.antes); assert.equal(m.ahora - m.antes, Object.values(m.entran).reduce((a, b) => a + b, 0), 'la diferencia está explicada'); });
  }
});

test('alcance: la FLEJADORA sin precisar suma en la planta y en ningún área; las que faltaban suman en la suya', () => {
  state.db.events = [ev('EXT-20', 60), ev(SIN_PRECISAR, 30), ev('FLEJADORA CAM', 15), ev('PRENSA', 5)];
  const min = area => { state.currentArea = area; state.selectedMachine = ''; return M.downtimeMinutes(M.eventsInPeriod(null, 'day', true, '2026-12-05')); };
  assert.deepEqual(['__ALL__', 'Cam', 'Dim', 'Extrusión 1'].map(min), [105, 15, 0, 60]);
  assert.deepEqual(M.fueraDeLista('day', '2026-12-05').maquinas, ['PRENSA']); assert.deepEqual(M.sinPrecisar('day', '2026-12-05'), { minutes: 30, paros: 1 });
  state.currentArea = '__ALL__';
});

test('kg sin dato: esa máquina no entra en la cuenta estimada y se dice cuál es', () => {
  const r = M.productionHybrid([ev('BM-2', 720), ev('EXT-20', 720)]);
  assert.deepEqual([r.estimated.target, r.estimated.waste, r.estimated.sinKg], [4000, 2000, ['EXT-20']]);
});

// ---------- Deshacer ----------
test('deshacer: repone solo lo de la persona y respeta lo que otro equipo cambió', () => {
  const e = (id, minutes) => ({ desc: id, minutes, _supabaseId: id, _cloudUpdatedAt: T(1) }), db = { ...vieja(), events: [e('a', 1), e('b', 2), e('c', 3)], crew: { personasTotal: 1 }, catalogo: [] };
  const ver = () => db.events.map(x => x.desc + x.minutes).join();
  M.tomarBase(db);
  db.events.unshift(e('mia', 9)); db.events[1].minutes = 11; db.events.splice(3, 1); db.crew = { personasTotal: 4 }; // agrega, cambia a, quita c
  M.anotarCambios(db);
  // Llega de otro equipo: b cambia y entra d.
  db.events[2] = { ...e('b', 22), _cloudUpdatedAt: T(5) }; db.events.push(e('d', 4));
  M.anotarRecibido(db, [{ ruta: 'events', id: 'b' }, { ruta: 'events', id: 'd' }]);
  db.events.unshift(e('otra', 7)); M.anotarCambios(db); // un segundo guardado de la persona
  assert.deepEqual(M.deshacerUltimo(db), { hechos: 1, ajenos: 0 }); M.olvidarUltimo(db);
  assert.equal(ver(), 'mia9,a11,b22,d4', 'lo recibido no se anotó como suyo');
  assert.deepEqual(M.deshacerUltimo(db), { hechos: 4, ajenos: 0 }); M.olvidarUltimo(db);
  assert.equal(ver(), 'a1,b22,c3,d4'); assert.equal(db.crew.personasTotal, 1); assert.ok(!M.hayParaDeshacer());
  // Otro equipo cambió justo lo que se quiere deshacer: no se toca.
  db.events[0].minutes = 50; M.anotarCambios(db); db.events[0] = { ...e('a', 70), _cloudUpdatedAt: T(9) }; M.anotarRecibido(db, [{ ruta: 'events', id: 'a' }]);
  assert.deepEqual(M.deshacerUltimo(db), { hechos: 0, ajenos: 1 }); M.olvidarUltimo(db); assert.equal(ver(), 'a70,b22,c3,d4');
  // Un campo que la nube devuelve en otro orden no cuenta como cambio ajeno.
  db.events[1].minutes = 23; M.anotarCambios(db); db.events[1] = { minutes: 23, desc: 'b', _supabaseId: 'b' }; M.anotarRecibido(db, [{ ruta: 'events', id: 'b' }]);
  assert.deepEqual(M.deshacerUltimo(db), { hechos: 1, ajenos: 0 }); M.olvidarUltimo(db);
});

test('deshacer al azar: N guardados y N deshacer dejan la base como empezó, con lo ajeno puesto', () => {
  let s = 5; const azar = n => (s = (s * 48271) % 2147483647) % n;
  for (let v = 0; v < 300; v++) {
    let n = 0;
    const nuevo = quien => ({ desc: quien + n, v: azar(99), _supabaseId: quien + n++ }), db = { ...vieja(), events: Array.from({ length: 5 }, () => nuevo('i')), catalogo: [] };
    M.tomarBase(db);
    const inicio = JSON.stringify(db.events), ajenos = [], pasos = 1 + azar(8);
    let guardados = 0;
    for (let i = 0; i < pasos; i++) {
      const q = azar(4), j = azar(Math.max(1, db.events.length)), mia = db.events[j] && !db.events[j]._supabaseId.startsWith('x');
      if (q === 0) db.events.splice(j, 0, nuevo('p')); else if (q === 1 && mia) db.events[j] = { ...db.events[j], v: 100 + n++ }; else if (q === 2 && mia) db.events.splice(j, 1);
      else { const x = nuevo('x'); ajenos.push(x); db.events.push(x); M.anotarRecibido(db, [{ ruta: 'events', id: x._supabaseId }]); continue; }
      M.anotarCambios(db); guardados++;
    }
    for (let i = 0; i < guardados; i++) { assert.equal(M.deshacerUltimo(db).ajenos, 0); M.olvidarUltimo(db); }
    assert.deepEqual(db.events.filter(e => !e._supabaseId.startsWith('x')).map(({ desc, v: w }) => desc + w), JSON.parse(inicio).map(({ desc, v: w }) => desc + w));
    assert.equal(db.events.filter(e => e._supabaseId.startsWith('x')).length, ajenos.length);
  }
});

// ---------- Comparar ----------
test('comparar: el orden de los campos no cuenta y un empate lo resuelven igual los dos equipos', () => {
  assert.equal(M.canon({ b: 1, a: [{ d: 1, c: 2 }] }), M.canon({ a: [{ c: 2, d: 1 }], b: 1 }));
  for (const [a, b] of [[{ v: 1 }, { v: 2 }], [{ v: 1 }, { v: 1, x: 1 }]]) assert.notEqual(M.ganaRemoto('events', a, b), M.ganaRemoto('events', b, a));
  assert.equal(M.ganaRemoto('catalogo', { baja: true, x: 1 }, { baja: false }), true); assert.equal(M.ganaRemoto('catalogo', { baja: false }, { baja: true, x: 1 }), false);
  const f = x => M.firma('config.finanzas', x);
  assert.equal(f({ costoRefaccion: '5', machine: 'A', horasHombre: '2', horasDe: 'paros:A' }), f({ horasDe: 'paros:B', machine: 'B', costoRefaccion: '5', horasHombre: '9' }), 'ver otra máquina no es un cambio');
  assert.notEqual(f({ costoRefaccion: '5' }), f({ costoRefaccion: '6' })); assert.notEqual(f({ horasHombre: '2', horasDe: 'mano' }), f({ horasHombre: '3', horasDe: 'mano' }));
});

// ---------- Limpieza ----------
let num = 0;
const uuid = () => '00000000-0000-4000-8000-' + String(++num).padStart(12, '0');
const fila = (collection, record, t = 1, id = uuid(), mas = {}) => ({ id, tipo: 'diario', fecha_reporte: '2026-12-01', area: '', maquina: '', datos: { _syncVersion: 1, collection, record, deleted: false, clientUpdatedAt: T(t), ...mas }, actualizado_en: T(t) });
const persona = (id, nombre, mas = {}) => ({ id, nombre, grupo: 'A', activo: true, rol: 'Técnico', ...mas });
const responder = (filas, que) => { let r = M.ensayar(filas), d = {}; r.dudas.forEach(x => { d[x.clave] = que(x); }); r = M.ensayar(filas, d); return r; };
const cuantos = (r, k) => r.conteo.find(c => c.coleccion === k) || { antes: 0, despues: 0 };

test('limpiar: 158 máquinas repetidas quedan en una por casilla; personas y ajustes, uno de cada uno', () => {
  const filas = [1, 2].flatMap(t => [...NOMBRES_1_3].map(n => fila('machines', { id: n, name: n, status: 'Operando', dailyTarget: MACHINE_DB.find(m => m.code === M.maquinaActual(n))?.dailyKg || 0 }, t)));
  filas.push(fila('meal.employees', persona(20, 'Persona Uno', { rol: 'Viejo' }), 1), fila('meal.employees', persona(20, 'PERSONA  UNO', { rol: 'Nuevo' }), 5), fila('meal.employees', persona(20, 'Persona Dos'), 2), fila('meal.employees', persona(22, 'Persona Dos López'), 2));
  filas.push(fila('config.crew', { personasTotal: 3 }, 1), fila('config.crew', { personasTotal: 9 }, 4), fila('config.meal', { numSemana: 1, nextId: 20 }, 1));
  filas.push({ id: uuid(), datos: { _syncVersion: 1, collection: 'events', record: null, deleted: true, clientUpdatedAt: T(3) } });
  // La marca de un preventivo borrado sí pasa: sin ella, lo que mandó una tablet lo regresaría.
  const quitado = { id: uuid(), datos: { _syncVersion: 1, collection: 'pmChecks', record: null, deleted: true, revision: 2, clientUpdatedAt: T(3) } }; filas.push(quitado);
  const r = M.ensayar(filas), de = k => r.filas.filter(f => f.collection === k);
  assert.deepEqual([cuantos(r, 'machines').antes, de('machines').length, r.dudas.length, r.borrados, r.marcas], [158, 103, 0, 1, [quitado]]);
  assert.equal(new Set(de('machines').map(f => f.record.lista)).size, 103); assert.equal(de('machines').find(f => f.record.id === 'BK-1').de_antes.length, 2);
  assert.deepEqual(de('meal.employees').map(f => [f.record.nombre, f.record.rol, f.record.id, f.id]).sort(), [['PERSONA  UNO', 'Nuevo', 20, M.idPersona('Persona Uno')], ['Persona Dos', 'Técnico', 23, M.idPersona('Persona Dos')], ['Persona Dos López', 'Técnico', 22, M.idPersona('Persona Dos López')]].sort());
  assert.ok(r.avisos.some(a => /estaba 2 veces/.test(a)) && r.avisos.some(a => /Nombres parecidos/.test(a)));
  assert.deepEqual([de('config.crew').length, de('config.crew')[0].record.personasTotal, de('config.crew')[0].de_antes.length, de('config.meal')[0].record.nextId], [1, 9, 2, 24]);
});

test('limpiar: kg distintos y nombres fuera de la lista se preguntan, no se deciden solos', () => {
  const filas = [fila('machines', { id: 'BK-1', name: 'BK-1', dailyTarget: 2000 }), fila('machines', { id: 'BK-1', name: 'BK-1', dailyTarget: 2100 }), fila('machines', { id: 'BK-9', name: 'BK-9', dailyTarget: 800 }), fila('machines', { id: 'ELEVADOR H', name: 'ELEVADOR H', dailyTarget: 0 })];
  const r = M.ensayar(filas);
  assert.deepEqual(r.dudas.map(d => [d.tipo, d.respuesta]), [['kg', null], ['maquina', null]]); assert.equal(r.faltan, 2);
  const b = responder(filas, d => (d.tipo === 'kg' ? '2100' : 'Cam')), lista = M.armarLista(b.filas.filter(f => f.collection === 'catalogo').map(f => f.record));
  assert.equal(b.faltan, 0); assert.deepEqual([lista.find(m => m.code === 'BK-1').dailyKg, lista.find(m => m.code === 'BK-9').area, lista.length], [2100, 'Cam', 104]);
  assert.equal(responder(filas, d => (d.tipo === 'kg' ? '2000' : 'no')).filas.filter(f => f.collection === 'catalogo').length, 0);
});

test('limpiar: tablero del mismo mes se suma con la primera fecha; BC-1#2 se conserva; preventivo igual, uno', () => {
  const tablero = (done, t) => fila('pmChecks', { id: 'board:2026-12', _syncKind: 'pmBoard', month: '2026-12', board: { v: 1, month: '2026-12', done } }, t), d = (x, t = 1) => ({ d: '2026-12-' + x, t });
  const pm = { date: '2026-12-03', machine: 'BK-1', technician: 'Persona Uno', checks: [{ item: 'a', v: 'OK' }] };
  const r = M.ensayar([tablero({ 'CAM:BK-1': d('05'), 'DIM:SELLADORA-1': d('02') }, 1), tablero({ 'CAM:BK-1': d('03'), 'CAM:BC-1#2': d('04'), 'EXT1:RF': d('07') }, 2), fila('pmChecks', { id: '1', ...pm, createdAt: 'x' }), fila('pmChecks', { id: '2', ...pm, technician: 'PERSONA UNO', createdAt: 'y' }), fila('pmChecks', { id: '3', ...pm, notes: 'otra cosa' })]);
  const t = r.filas.find(f => f.record._syncKind === 'pmBoard');
  assert.deepEqual(t.record.board.done, { 'CAM:BK-1': d('03'), 'DIM:SELLADORA M1': d('02'), 'CAM:BC-1#2': d('04'), 'EXT1:RF-1': d('07') }); assert.equal(t.de_antes.length, 2);
  assert.equal(r.filas.filter(f => f.collection === 'pmChecks').length, 3); assert.ok(r.avisos.some(a => /BK-1: marcada el 2026-12-03 y el 2026-12-05/.test(a)));
});

const importado = (e, n, folio) => [fila('events', e, n), fila('workOrders', { id: folio, date: e.date, machine: e.machine, fault: e.desc, downtime: e.minutes / 60, status: 'Cerrada' }, n), fila('history', [e.date, e.type, e.machine, e.desc, 'x', 'Importado • Día • ' + e.machine], n)];
test('limpiar paros: nada se junta sin permiso; la orden y el historial siguen a su paro y las horas cuadran', () => {
  const a = ev('BM-2', 60, '2026-12-05', { start: '08:00', desc: 'Balero', kgTarget: 4000 }), filas = [...importado(a, 1, 'OT-IMP-1'), ...importado({ ...a, kgTarget: 0 }, 2, 'OT-MEN-2'), ...importado(ev('BM-3', 30), 1, 'OT-IMP-3'), ...importado(ev('BM-3', 30), 1, 'OT-IMP-4'), ...importado({ ...a, machine: 'BM-4', desc: 'Cambio' }, 1, 'OT-IMP-5'), ...importado({ ...a, machine: 'BM-4', desc: 'Cambio de cuchilla' }, 1, 'OT-IMP-6'), ...importado(ev('BM-5', 15, '2026-11-02', { start: '09:00' }), 1, 'OT-IMP-7')];
  const r = M.ensayar(filas);
  assert.deepEqual(r.dudas.map(d => [d.tipo, d.sugerida, d.respuesta]), [['paro-igual', 'junta', null], ['paro-sin-hora', null, null], ['paro-texto', null, null]]);
  assert.deepEqual(r.conteo.filter(c => ['events', 'workOrders', 'history'].includes(c.coleccion)).map(c => c.antes - c.despues), [0, 0, 0], 'sin decidir no se junta nada');
  const j = responder(filas, d => (d.tipo === 'paro-igual' ? 'junta' : 'separa'));
  assert.deepEqual(['events', 'workOrders', 'history'].map(k => cuantos(j, k).despues), [6, 6, 6]);
  assert.deepEqual(j.horas, [{ mes: '2026-11', antes: 15, despues: 15, juntadas: 0 }, { mes: '2026-12', antes: 300, despues: 240, juntadas: 60 }]);
  const queda = j.filas.find(f => f.collection === 'events' && f.record.machine === 'BM-2');
  assert.deepEqual([queda.record.kgTarget, queda.de_antes.length, j.filas.find(f => f.record.id === 'OT-IMP-1').de_antes.length], [4000, 2, 2]);
  const t = responder(filas, () => 'junta'); assert.deepEqual(['events', 'workOrders', 'history'].map(k => cuantos(t, k).despues), [4, 4, 4]);
  // Todo registro viejo aparece en la tabla nueva, directo o en de_antes.
  const estan = new Set(t.filas.flatMap(f => f.de_antes)); assert.ok(filas.every(f => estan.has(f.id)));
  // Comprobación: completa bien, y detecta si falta o cambia algo.
  const nube = t.filas.map(f => ({ ...fila(f.collection, f.record, 1, f.id), de_antes: f.de_antes }));
  assert.deepEqual(M.comprobar(t, nube), []); assert.ok(M.comprobar(t, nube.slice(1)).length); assert.ok(M.comprobar(t, nube.map(f => (f.datos.collection === 'events' ? { ...f, datos: { ...f.datos, record: { ...f.datos.record, minutes: 1 } } } : f))).length >= 2);
  assert.ok(M.reporteDeEnsayo(r, 'hoy').flat().length > 20);
});

test('limpiar: una fila que la app no reconoce pasa igual', () => {
  const rara = { id: uuid(), tipo: 'mensual', datos: { algo: 1 } }, r = M.ensayar([rara, fila('events', ev('BM-2', 1))]);
  assert.deepEqual([r.crudas, r.filas.length], [[rara], 104]);
});

// ---------- Paso a la tabla nueva ----------
test('equipo atrasado: reconoce lo juntado, sube lo nuevo y enseña lo que choca', () => {
  const con = (r, id, t) => ({ ...r, _supabaseId: id, _cloudUpdatedAt: T(t) });
  const viejas = [fila('meal.employees', persona(20, 'Persona Uno', { rol: 'A' }), 1, 'p1'), fila('meal.employees', persona(21, 'persona uno', { rol: 'B' }), 5, 'p2'), fila('events', ev('BM-2', 60), 1, 'e1'), fila('events', ev('BM-2', 60), 1, 'e2'), fila('events', ev('BM-3', 5), 1, 'e3'), { id: 'e4', datos: { _syncVersion: 1, collection: 'events', deleted: true, record: null, clientUpdatedAt: T(3) } }, fila('kanban', { id: 'k', title: 't' }, 1, 'k1')];
  const uno = M.idPersona('Persona Uno');
  const nuevas = [{ ...fila('meal.employees', persona(21, 'persona uno', { rol: 'B' }), 5, uno), de_antes: ['p1', 'p2'] }, { ...fila('events', ev('BM-2', 60), 1, 'e1'), de_antes: ['e1', 'e2'] }, { ...fila('events', ev('BM-3', 5), 1, 'e3'), de_antes: ['e3'] }, { ...fila('kanban', { id: 'k', title: 't' }, 1, 'k1'), de_antes: ['k1'] }];
  const db = vieja({
    events: [con(ev('BM-2', 60), 'e1', 1), con(ev('BM-2', 60), 'e2', 1), con(ev('BM-3', 50), 'e3', 8), con(ev('BM-5', 5), 'e4', 1), con(ev('BK-1', 7), 'solo-aqui', 8)],
    kanban: [], catalogo: [], listaUnica: 1,
  });
  db.meal.employees = [con(persona(20, 'Persona Uno', { rol: 'Cambiado aquí' }), 'p1', 9), con(persona(30, 'Persona Nueva'), 'azar', 9)];
  const copia = JSON.stringify(db), r = M.pasarATablaNueva({ db, nuevas, viejas, pendientes: [{ collection: 'kanban', id: 'k1', deletedAt: T(9) }, { collection: 'events', id: 'e2', deletedAt: T(9) }], ahora: T(20) });
  assert.equal(JSON.stringify(db), copia, 'no toca lo de este equipo');
  assert.deepEqual(r.db.events.map(e => [e._supabaseId, e.minutes]), [['e1', 60], ['e3', 50], ['solo-aqui', 7]], 'el repetido se junta, el cambio y el nuevo siguen, lo borrado en la nube no regresa');
  assert.deepEqual(r.db.meal.employees.map(p => [p._supabaseId, p.rol, p.id]), [[uno, 'Cambiado aquí', 21], [M.idPersona('Persona Nueva'), 'Técnico', 30]]);
  assert.deepEqual(r.choques.map(c => [c.coleccion, c.gana, c.aqui?.rol ?? null, c.nube.rol ?? c.nube.minutes]), [['meal.employees', 'aqui', 'Cambiado aquí', 'B'], ['events', 'nube', null, 60]]);
  assert.deepEqual(r.pendientes.map(p => p.id), ['k1'], 'borrar uno de los que se juntaron no borra al de los demás: se pregunta');
  const otra = M.pasarATablaNueva({ db: r.db, nuevas, viejas, pendientes: r.pendientes, ahora: T(21) });
  assert.deepEqual(otra.db.events, r.db.events, 'repetir el paso no cambia nada');
  assert.equal(M.juntarChoques(JSON.stringify(r.choques), otra.choques).length, 2);
});

test('equipo atrasado: las marcas del tablero que no había subido se suman', () => {
  const tablero = done => ({ id: 'board:2026-12', _syncKind: 'pmBoard', month: '2026-12', board: { v: 1, month: '2026-12', done } }), A = { 'CAM:BK-1': { d: '2026-12-01' } }, B = { 'DIM:BM-2': { d: '2026-12-02' } };
  const db = vieja({ pmChecks: [{ ...tablero({ ...B }), _supabaseId: 't2', _cloudUpdatedAt: T(9) }] });
  const r = M.pasarATablaNueva({ db, nuevas: [{ ...fila('pmChecks', tablero(A), 1, 't1'), de_antes: ['t1', 't2'] }], viejas: [fila('pmChecks', tablero({}), 1, 't2')], ahora: T(20) });
  assert.deepEqual(r.db.pmChecks.map(t => [t._supabaseId, Object.keys(t.board.done).sort(), t._cloudUpdatedAt]), [['t1', ['CAM:BK-1', 'DIM:BM-2'], T(20)]]); assert.equal(r.choques.length, 0);
});

// ---------- Tablero: dos equipos sin verse ----------
const tab = (done, mas = {}) => ({ id: 'board:2026-12', _syncKind: 'pmBoard', month: '2026-12', board: { v: 1, month: '2026-12', done, ...mas } }), hechasDe = t => Object.keys(t.board.done).sort();
test('tablero: se suman las marcas, una quitada con hora no regresa y una vuelta a poner sí cuenta', () => {
  const a = tab({ 'CAM:BK-1': { d: '2026-12-01', t: 10 }, 'CAM:BK-2': { d: '2026-12-02' } }), b = tab({ 'DIM:BM-2': { d: '2026-12-03', t: 20 } });
  assert.deepEqual(hechasDe(M.juntarTableros(a, b)), ['CAM:BK-1', 'CAM:BK-2', 'DIM:BM-2']); assert.ok(!('quitadas' in M.juntarTableros(a, b).board), 'sin quitadas no se agrega nada');
  const q = tab({ 'DIM:BM-2': { d: '2026-12-03', t: 20 } }, { quitadas: { 'CAM:BK-1': 15, 'CAM:BK-2': 15 } });
  for (const r of [M.juntarTableros(a, q), M.juntarTableros(q, a)]) assert.deepEqual(hechasDe(r), ['DIM:BM-2'], 'la quitada sigue quitada, también la que no trae hora');
  const otra = tab({ 'CAM:BK-1': { d: '2026-12-09', t: 30 } });
  for (const r of [M.juntarTableros(otra, q), M.juntarTableros(q, otra)]) assert.deepEqual(r.board.done['CAM:BK-1'], { d: '2026-12-09', t: 30 }, 'marcada después de quitarla');
  // Con el identificador anterior de la casilla.
  assert.deepEqual(hechasDe(M.juntarTableros(tab({ 'DIM:SELLADORA-2': { d: '2026-12-01', t: 1 } }), tab({}, { quitadas: { 'DIM:SELLADORA M2': 5 } }))), []);
  const x = tab({ 'CAM:BK-1': { d: '2026-12-05', t: 1 } }), y = tab({ 'CAM:BK-1': { d: '2026-12-02', t: 9 } });
  assert.equal(M.canon(M.juntarTableros(x, y).board.done), M.canon(M.juntarTableros(y, x).board.done), 'los dos equipos eligen igual');
});
test('tablero: quitar una marca deja su hora; deshacerlo le pone una nueva', () => {
  const antes = tab({ 'CAM:BK-1': { d: '2026-12-01', t: 10 }, 'CAM:BK-2': { d: '2026-12-01', t: 99 } }), hoy = tab({}), igual = tab({ 'CAM:BK-1': { d: '2026-12-01', t: 10 } });
  M.anotarQuitadas(antes, hoy, 50); assert.deepEqual(hoy.board.quitadas, { 'CAM:BK-1': 50, 'CAM:BK-2': 99 }, 'nunca antes que la marca');
  const vuelve = tab({ 'CAM:BK-1': { d: '2026-12-01', t: 10 } }); M.anotarQuitadas(hoy, vuelve, 60);
  assert.deepEqual(hechasDe(M.juntarTableros(hoy, vuelve)), ['CAM:BK-1']);
  M.anotarQuitadas(igual, igual, 70); assert.ok(!igual.board.quitadas);
});
test('limpiar: una marca quitada en un tablero no regresa con la del otro', () => {
  const r = M.ensayar([fila('pmChecks', tab({ 'CAM:BK-1': { d: '2026-12-01', t: 10 } }), 1), fila('pmChecks', tab({ 'CAM:BK-2': { d: '2026-12-02', t: 11 } }, { quitadas: { 'CAM:BK-1': 20 } }), 2)]), t = r.filas.find(f => f.record._syncKind === 'pmBoard');
  assert.deepEqual([hechasDe(t.record), t.record.board.quitadas], [['CAM:BK-2'], { 'CAM:BK-1': 20 }]);
});

// ---------- Lista editada en la 1.3.0 ----------
test('lista vieja: lo que sale de ella queda sin confirmar, vale en este equipo y no choca al pasar de tabla', () => {
  const db = M.convertirDb(vieja(), [...NOMBRES_1_3].filter(n => n !== 'BM-5').map(n => { const m = MACHINE_DB.find(x => x.code === M.maquinaActual(n)) || MACHINE_DB.find(x => x.code === 'FLEJADORA CAM'); return { area: m.area, code: n, dailyKg: n === 'BK-1' ? 2100 : m.dailyKg || 0 }; })), de = id => db.catalogo.find(c => c.id === id);
  assert.ok(db.catalogo.length >= 2 && db.catalogo.every(M.enEspera)); assert.ok(de('DIM:BM-5').baja && de('CAM:BK-1').kg === 2100);
  assert.equal(M.armarLista(db.catalogo).find(m => m.code === 'BK-1').dailyKg, 2100);
  const nube = kg => ({ ...fila('catalogo', { id: 'CAM:BK-1', area: 'Cam', code: 'BK-1', kg, baja: false }, 5, M.idFijo('lista', 'CAM:BK-1')), de_antes: [] });
  const r = M.pasarATablaNueva({ db, nuevas: [nube(2200)], viejas: [], ahora: T(9) }), suya = r.db.catalogo.find(c => c.id === 'CAM:BK-1');
  assert.deepEqual([suya.kg, suya._enNube.kg, M.enEspera(suya), r.choques.length, r.db.catalogo.length], [2100, 2200, true, 0, db.catalogo.length]);
  const s = M.pasarATablaNueva({ db, nuevas: [nube(2100)], viejas: [], ahora: T(9) }).db.catalogo.find(c => c.id === 'CAM:BK-1');
  assert.ok(!M.enEspera(s) && M.horaDe(s) === T(5), 'si dicen lo mismo queda la de la nube');
});
test('limpiar: kg que nadie confirmó (fila de la lista sin hora) se preguntan; los confirmados mandan', () => {
  const lista = (kg, hora) => { const f = fila('catalogo', { id: 'CAM:BK-1', area: 'Cam', code: 'BK-1', kg, baja: false }, 1, M.idFijo('lista', 'CAM:BK-1'), hora ? {} : { clientUpdatedAt: new Date(0).toISOString() }); return f; };
  const maquina = fila('machines', { id: 'BK-1', name: 'BK-1', dailyTarget: 2200 });
  assert.deepEqual(M.ensayar([lista(2100, false), maquina]).dudas.map(d => [d.tipo, d.opciones.map(([v]) => v)]), [['kg', ['2100', '2200']]]);
  assert.equal(M.ensayar([lista(2100, true), maquina]).dudas.length, 0);
  const b = responder([lista(2100, false), maquina], () => '2200'); assert.deepEqual(b.filas.filter(f => f.collection === 'catalogo').map(f => f.record.kg), [2200], 'queda una sola fila');
});

// ---------- Dos ventanas ----------
test('dos ventanas: se queda lo que capturó cada una, lo borrado sigue borrado y lo cambiado en las dos es lo último', () => {
  const con = (id, minutes, t = 1) => ({ desc: id, minutes, _supabaseId: id, _cloudUpdatedAt: t ? T(t) : '' }), copia = x => JSON.parse(JSON.stringify(x));
  const base = { ...vieja(), crew: { n: 1 }, keywords: ['a'], events: ['a', 'b', 'c', 'd', 'e', 'f'].map(id => con(id, 1)), pmChecks: [{ ...tab({}), _supabaseId: 't', _cloudUpdatedAt: T(1) }] };
  const mia = copia(base), suya = copia(base), ev = (db, id) => db.events.find(e => e._supabaseId === id), sin = (db, id) => { db.events = db.events.filter(e => e._supabaseId !== id); };
  mia.events.unshift(con('mia', 9, 0)); suya.events.unshift(con('suya', 8, 5));
  ev(mia, 'a').minutes = 2; Object.assign(ev(suya, 'b'), con('b', 3, 5));
  sin(mia, 'c'); sin(suya, 'd');
  ev(mia, 'e').minutes = 4; Object.assign(ev(suya, 'e'), con('e', 5, 5));
  sin(mia, 'f'); Object.assign(ev(suya, 'f'), con('f', 6, 5));
  mia.pmChecks[0].board.done['CAM:BK-1'] = { d: '2026-12-01', t: 1 }; suya.pmChecks[0].board.done['CAM:BK-2'] = { d: '2026-12-01', t: 1 };
  suya.crew = { n: 2 }; mia.keywords = ['b'];
  const tomados = M.juntarVentanas(base, mia, suya);
  assert.deepEqual(mia.events.map(e => e.desc + e.minutes), ['mia9', 'suya8', 'a2', 'b3', 'e4', 'f6']);
  assert.deepEqual(tomados.map(t => t.ruta + t.id).sort(), ['crew', 'eventsb', 'eventsd', 'eventsf', 'eventssuya']);
  assert.deepEqual([hechasDe(mia.pmChecks[0]), mia.crew, mia.keywords], [['CAM:BK-1', 'CAM:BK-2'], { n: 2 }, ['b']]);
  const igual = copia(base); assert.deepEqual(M.juntarVentanas(base, igual, copia(base)), []); assert.deepEqual(igual, base);
});

// ---------- Archivos ----------
test('3-regresar.sql quita la marca de lista solo si está puesta, antes de devolver los permisos', () => {
  assert.match(regresar, /update public\.chiaplast_registros set datos = jsonb_set\(datos::jsonb, '\{lista\}', 'false'\)\s+where datos->>'collection' = 'marca' and datos->>'lista' = 'true'/);
  assert.ok(regresar.indexOf('jsonb_set') < regresar.indexOf('chiaplast_permisos_antes'));
});
test('pantalla: «stock preventivo» con el azul que se lee en oscuro y casillas del tablero de 13 puntos', () => {
  assert.match(html, /<strong style="color:var\(--u-azul-letra\)">stock preventivo/);
  const ultima = sel => [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter(([, s, r]) => s.split(',').some(x => x.trim() === sel) && /font-size/.test(r)).pop()[2].match(/font-size:(\d+)px/)[1];
  assert.deepEqual(['.pm-cell', '.pm-cell.is-long', '.pm-cell small'].map(ultima), ['13', '13', '13']);
});

console.log(`\n${passed} pruebas de la etapa 3 OK`);
