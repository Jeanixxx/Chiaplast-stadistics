// Pruebas de lógica pura de la etapa 2: duraciones, cambio de día, justificación de compras, kg, juntar respaldos y botones en línea.
import { build } from 'esbuild';
import { mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const dir = await mkdtemp(join(tmpdir(), 'chiaplast-etapa2-'));
const entrada = join(dir, 'entrada.js'), out = join(dir, 'modulos.mjs');
const modulos = ['domain/duracion.js', 'domain/dates.js', 'domain/finanzas.js', 'data/juntar.js', 'data/respaldo.js', 'core/state.js', 'domain/production.js'];
await writeFile(entrada, modulos.map(m => `export * from ${JSON.stringify(resolve('src', m))};`).join('\n'));
await build({ entryPoints: [entrada], bundle: true, format: 'esm', outfile: out, logLevel: 'silent' });
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} }; // core/state.js lo lee al cargar
const { parseDuration, alCambiarDeDia, leerFinanzas, calcularFinanciero, escribirFinanzas, EJEMPLO, VACIO, planDeJuntar, crearRespaldo, leerRespaldo, CLAVE_DB, idDe, state, textoKg, fueraDeLista, textoFueraDeLista } = await import(out);

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('ok   ' + name); };

test('duraciones que se entienden', () => {
  const t = { '1 día 2 h 30 min': 1590, '1 día(s) 2 h 30 min': 1590, '1 DIA 2 HORAS 30 MINUTOS': 1590, '2.5 h': 150, '2,5 h': 150, '1:05 h': 65, '01:10 hrs': 70, '02:30:00': 150, '26:30': 1590,
    90: 90, '90 min': 90, '2 h': 120, '45min': 45, '01:10': 70, '00:38': 38, '00:00': 0, '0 min': 0, '1h30': 90, '2h30m': 150, '1 h, 30 min': 90, '2 h y 15 min': 135, '1 día 02:30': 1590, 'aprox. 2 h': 120,
    '0.0444444444444444': 64, '1.10416666666667': 1590 };
  for (const [texto, minutos] of Object.entries(t)) assert.deepEqual([texto, parseDuration(texto).ok, parseDuration(texto).minutes], [texto, true, minutos]);
});

test('duraciones dudosas: se marcan, no se leen como otro número', () => {
  for (const t of ['toda la noche', '1,320', '1.5', '0.5', '2.00', '3.0', '1,00', '1,000', '0.0', '1.00000', '-30 min', '1-2 h', '1:75', '07:40 p. m.', '2 meses', '30 min 2 h', '2 h 3 h', '1:05 min', '1,320 min', '120 0', '2 h pendiente']) {
    const r = parseDuration(t);
    assert.deepEqual([t, r.ok, r.minutes, !!r.empty], [t, false, 0, false]);
  }
  assert.equal(parseDuration('  ').empty, true); assert.equal(parseDuration(null).ok, false);
});

test('cambio de día', () => {
  const q = o => alCambiarDeDia({ visto: '15', hoy: '16', fecha: '15', elegida: '', ventana: false, ...o });
  assert.equal(q({ hoy: '15' }), 'nada');
  assert.equal(q({}), 'mover');
  assert.equal(q({ ventana: true }), 'esperar');
  assert.equal(q({ fecha: '10', elegida: '15' }), 'dejar');  // la eligió ese día
  assert.equal(q({ fecha: '10', elegida: '16' }), 'dejar');  // la eligió pasando la medianoche
  assert.equal(q({ fecha: '10', elegida: '14' }), 'mover');  // quedó de otro día: la tableta se quedó sola
});

test('justificación de compras: cuentas, huecos y valores de ejemplo', () => {
  const r = calcularFinanciero({ costoRefaccion: 25000, horasHombre: 8, costoHora: 350, perdidaProdHora: 5000, multas: 15000 });
  assert.equal(r.costoTotal, 82800); assert.equal(r.porcentajeMas.toFixed(1), '231.2'); assert.equal(r.porcentajeAhorro.toFixed(1), '69.8');
  const v = calcularFinanciero({ costoRefaccion: 1, horasHombre: null, costoHora: 1, perdidaProdHora: null, multas: null });
  assert.deepEqual([v.costoTotal, v.porcentajeMas, v.faltan.length], [null, null, 2]);
  assert.equal(calcularFinanciero({ costoRefaccion: 0, horasHombre: 1, costoHora: 1, perdidaProdHora: 1, multas: 0 }).porcentajeMas, null);
  const vacios = { costoRefaccion: '', horasHombre: '', costoHora: '', perdidaProd: '', multas: '' };
  assert.deepEqual(leerFinanzas(EJEMPLO).campos, vacios); assert.deepEqual(leerFinanzas(null).campos, vacios);
  assert.deepEqual(leerFinanzas({ ...EJEMPLO, horasHombre: '2.5' }).campos, { ...vacios, horasHombre: '2.5' });
  assert.deepEqual(leerFinanzas({ ...EJEMPLO, costoRefaccion: '777' }), { campos: { ...EJEMPLO, costoRefaccion: '777' }, ejemplos: ['costoHora', 'perdidaProd', 'multas'] });
  assert.deepEqual(leerFinanzas({ costoRefaccion: '5', horasHombre: VACIO, costoHora: '1', perdidaProd: '1', multas: '0' }).campos, { costoRefaccion: '5', horasHombre: '', costoHora: '1', perdidaProd: '1', multas: '0' });
});

test('justificación de compras: lo capturado igual al ejemplo se conserva, también si pasa por un equipo con 1.2.0', () => {
  const guardado = escribirFinanzas(EJEMPLO);
  assert.equal(guardado.v, 2); assert.deepEqual(leerFinanzas(guardado), { campos: EJEMPLO, ejemplos: [] });
  assert.deepEqual(leerFinanzas({ ...EJEMPLO, v: 2 }), { campos: EJEMPLO, ejemplos: [] });
  // 1.2.0 pone lo recibido en sus campos y al guardar escribe solo esos: sin `v`, con el ejemplo donde haya un vacío.
  const de120 = c => Object.fromEntries(Object.keys(EJEMPLO).map(k => [k, c[k] || EJEMPLO[k]]));
  assert.deepEqual(leerFinanzas(de120(guardado)), { campos: EJEMPLO, ejemplos: [] });
  const parcial = { costoRefaccion: '7', horasHombre: '', costoHora: '350', perdidaProd: '', multas: '' };
  assert.deepEqual(leerFinanzas(de120(escribirFinanzas(parcial))), { campos: parcial, ejemplos: [] });
  // Un ejemplo que venía de antes y nadie ha tocado sigue en duda.
  const duda = escribirFinanzas({ ...EJEMPLO, costoRefaccion: '777' }, ['costoHora']);
  assert.equal(duda.v, undefined); assert.deepEqual(leerFinanzas(duda).ejemplos, ['costoHora']);
});

test('kg: lo real es objetivo menos desperdicio', () => {
  assert.equal(textoKg({ kgTarget: 4000, kgActual: 300 }), 'Kg real 3,700 / obj 4,000 · Desperdicio 300 kg');
  assert.equal(textoKg({ kgTarget: 0, kgActual: 300 }), 'Desperdicio 300 kg');
  assert.equal(textoKg({ kgTarget: 0, kgActual: 0 }), ''); assert.equal(textoKg({}), '');
});

// Hasta la 1.3.0 los ejemplos eran EXT-20 y RF; con la lista única ya están dadas de alta.
test('fuera de lista: solo lo que no está dado de alta en el periodo; en un área se dice que es de toda la planta', () => {
  const ev = (machine, date = '2026-12-15', minutes = 60) => ({ machine, date, minutes });
  state.db.events = [ev('BM-2'), ev('PRENSA-9'), ev('BK-1'), ev('ZZ-1'), ev('BM-3'), ev('ZZ-1', '2026-12-14')];
  state.currentArea = '__ALL__'; state.selectedMachine = '';
  assert.deepEqual(fueraDeLista('day', '2026-12-15'), { minutes: 120, paros: 2, maquinas: ['PRENSA-9', 'ZZ-1'] });
  assert.equal(textoFueraDeLista('day', '2026-12-15'), 'Fuera de lista: 2.0 h');
  assert.equal(textoFueraDeLista('day', '2026-12-13'), '');
  state.currentArea = 'Cam'; assert.equal(textoFueraDeLista('day', '2026-12-15'), 'Hay 2.0 h fuera de lista en la planta');
  assert.equal(textoFueraDeLista('day', '2026-12-13'), '');
  state.currentArea = '__ALL__'; state.selectedMachine = 'BM-2'; assert.equal(textoFueraDeLista('day', '2026-12-15'), '');
});

// ---------- Juntar ----------
class Almacen {
  constructor(o = {}) { this.m = new Map(Object.entries(o)); }
  get length() { return this.m.size; }
  key(i) { return [...this.m.keys()][i] ?? null; }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}
const T = n => new Date(Date.UTC(2026, 11, 1, 0, 0, n)).toISOString();
const FABRICA = [{ area: 'Cam', code: 'BK-1', dailyKg: 2000 }, { area: 'Dim', code: 'BM-2', dailyKg: 3000 }];
const maquina = (id, nube, t) => ({ id, name: id, status: 'Operando', dailyTarget: 1, _supabaseId: nube, ...(t ? { _cloudUpdatedAt: t } : {}) });
const evento = (id, t, extra = {}) => ({ date: '2026-12-0' + (1 + id % 8), machine: 'BM-2', desc: 'e' + id, minutes: 10, _supabaseId: 'e' + id, _cloudUpdatedAt: T(t), ...extra });
const base = (extra = {}) => ({
  machines: [maquina('BK-1', 'm1'), maquina('BM-2', 'm2')], events: [], workOrders: [], history: [], pm: [], cards: [], chassis: [], predictive: [], parts: [], negligencia: [],
  kanban: [], reminders: [], technicalNotes: [], dailyChecks: [], pmChecks: [], meal: { employees: [], historial: [], semanaActual: [], config: { numSemana: 1, nextId: 20 } }, ...extra,
});
/** Junta el respaldo de `alla` en un equipo con `aqui`. */
function junta(aqui, alla, { locales = {}, suyos = {}, ...op } = {}) {
  const almacen = new Almacen({ [CLAVE_DB]: JSON.stringify(aqui), ...locales });
  const r = leerRespaldo(crearRespaldo(alla, new Almacen(suyos), '1.3.0'));
  assert.ok(r.ok, r.error);
  const antes = JSON.stringify([...almacen.m]), j = planDeJuntar(almacen, aqui, r, { fabrica: FABRICA, conNube: true, ahora: T(50), ...op });
  assert.equal(JSON.stringify([...almacen.m]), antes, 'calcular no escribe nada');
  j.plan.forEach(([k, v]) => (v === null ? almacen.removeItem(k) : almacen.setItem(k, v)));
  return { ...j, almacen, db: JSON.parse(almacen.getItem(CLAVE_DB)) };
}
const cuenta = n => [n.nuevos, n.cambian, n.quedan].join('/');

test('juntar: el caso de la auditoría. 5 aquí, 2 en el archivo y uno corregido después', () => {
  const viejos = [evento(1, 1), evento(2, 1)], aqui = base({ events: [evento(1, 9, { minutes: 99 }), evento(2, 1), evento(3, 2), evento(4, 3), evento(5, 4)] });
  const r = junta(aqui, base({ events: viejos }));
  assert.equal(cuenta(r.resumen.events), '0/0/5');
  assert.deepEqual(r.db.events, aqui.events);
  assert.deepEqual([r.nuevos, r.cambian, r.borrados], [0, 0, 0]);
});

test('juntar: agrega lo que falta y queda la versión más reciente; si no se sabe, la del equipo', () => {
  const r = junta(base({ events: [evento(1, 1), evento(2, 5), evento(3, 2, { minutes: 1 })] }), base({ events: [evento(1, 3, { minutes: 77 }), evento(2, 4, { minutes: 88 }), evento(3, 2, { minutes: 2 }), evento(7, 2)] }));
  assert.equal(cuenta(r.resumen.events), '1/1/2');
  const min = Object.fromEntries(r.db.events.map(e => [e.desc, e.minutes]));
  assert.deepEqual(min, { e1: 77, e2: 10, e3: 1, e7: 10 });
  assert.equal(r.db.events[0].desc, 'e7', 'lo nuevo entra por fecha');
});

test('juntar: lo borrado a propósito no regresa y se cuenta; un borrado sin subir sigue pendiente', () => {
  const pendientes = JSON.stringify([{ collection: 'events', id: 'e2', deletedAt: T(9) }]);
  const r = junta(base({ events: [evento(3, 1)] }), base({ events: [evento(1, 1), evento(2, 1), evento(3, 1), evento(4, 1)] }), { enNube: new Set(['e1']), locales: { SL_SUPABASE_PENDING_DELETIONS_V1: pendientes } });
  assert.deepEqual(r.db.events.map(e => e.desc).sort(), ['e3', 'e4']);
  assert.equal(r.borrados, 2);
  assert.equal(r.almacen.getItem('SL_SUPABASE_PENDING_DELETIONS_V1'), pendientes);
});

test('juntar en un equipo recién instalado: sin máquinas ni personas repetidas y con el identificador de la nube', () => {
  const alla = base({ machines: [maquina('BK-1', 'n1', T(1)), maquina('BM-2', 'n2', T(1))] });
  alla.meal.employees = [{ id: 20, nombre: 'Persona Uno', activo: true, _supabaseId: 'p1' }]; alla.meal.config.nextId = 21;
  const r = junta(base({ machines: [maquina('BK-1', 'azar1'), maquina('BM-2', 'azar2')] }), alla, { conNube: false });
  assert.deepEqual(r.db.machines.map(m => [m.id, m._supabaseId]), [['BK-1', 'n1'], ['BM-2', 'n2']]);
  assert.equal(r.db.meal.employees.length, 1); assert.equal(r.db.meal.config.nextId, 21);
  // Con la nube al día los identificadores de aquí ya están arriba: se quedan.
  assert.deepEqual(junta(base(), alla).db.machines.map(m => m._supabaseId), ['m1', 'm2']);
});

test('juntar: misma persona con otro identificador no se repite; dos personas con el mismo número quedan con números distintos', () => {
  const aqui = base(), alla = base();
  aqui.meal.employees = [{ id: 20, nombre: 'Persona Uno', _supabaseId: 'a' }]; aqui.meal.config.nextId = 21;
  alla.meal.employees = [{ id: 21, nombre: 'persona uno ', _supabaseId: 'b' }, { id: 20, nombre: 'Persona Dos', _supabaseId: 'c' }];
  const r = junta(aqui, alla), ids = r.db.meal.employees.map(p => p.id);
  assert.deepEqual(r.db.meal.employees.map(p => p.nombre), ['Persona Uno', 'Persona Dos']);
  assert.equal(new Set(ids).size, 2); assert.ok(r.db.meal.config.nextId > Math.max(...ids));
});

test('juntar: archivo sin identificadores reconoce lo igual, las órdenes por folio y los planes por actividad', () => {
  const quita = f => (Array.isArray(f) ? f.filter(x => !/^__cloud/.test(x)) : (({ _supabaseId, _cloudUpdatedAt, ...x }) => x)(f));
  const ot = { id: 'OT-1', date: '2026-12-01', machine: 'BM-2', fault: 'x', status: 'Cerrada', _supabaseId: 'o1', _cloudUpdatedAt: T(5) };
  const pm = ['BM-2', 'engrase', 'Mensual', '2026-12-05', '2027-01-04', 'Media', '__cloudid:p1', '__cloudts:' + T(5)];
  const viejo = base({ events: [quita(evento(1, 1)), quita(evento(1, 1))], workOrders: [{ ...quita(ot), status: 'Abierta' }], pm: [['BM-2', 'engrase', 'Mensual', '2026-11-05', '2026-12-05', 'Media']] });
  const r = junta(base({ events: [evento(1, 1)], workOrders: [ot], pm: [pm] }), viejo);
  assert.equal(cuenta(r.resumen.events), '1/0/1', 'dos paros iguales en el archivo son dos');
  assert.equal(cuenta(r.resumen.workOrders), '0/0/1'); assert.equal(r.db.workOrders[0].status, 'Cerrada');
  assert.equal(cuenta(r.resumen.pm), '0/0/1'); assert.deepEqual(r.db.pm, [pm]);
});

test('juntar: cada persona conserva su número aunque el archivo traiga una versión más nueva con otro', () => {
  const p = (id, nombre, nube, t, mas = {}) => ({ id, nombre, _supabaseId: nube, _cloudUpdatedAt: T(t), ...mas }), aqui = base(), alla = base();
  aqui.meal.employees = [p(20, 'Persona Uno', 'a1', 1), p(21, 'Persona Dos', 'a2', 1)];
  alla.meal.employees = [p(20, 'Persona Dos', 'b1', 5, { rol: 'Eléctrico' }), p(21, 'Persona Uno', 'b2', 1)];
  let r = junta(aqui, alla);
  assert.deepEqual(r.db.meal.employees.map(x => [x.id, x.nombre, x.rol]), [[20, 'Persona Uno', undefined], [21, 'Persona Dos', 'Eléctrico']]);
  assert.equal(cuenta(r.resumen['meal.employees']), '0/1/1');
  // Mismo registro de la nube con otro número: se queda el de aquí con hora nueva, para que los equipos no se lo pasen uno al otro.
  alla.meal.employees = [p(33, 'Persona Dos', 'a2', 5, { rol: 'Eléctrico' })];
  r = junta(aqui, alla);
  assert.deepEqual([r.db.meal.employees[1].id, r.db.meal.employees[1]._cloudUpdatedAt], [21, T(50)]);
  assert.equal(junta(r.db, alla).cambian, 0);
});

test('juntar: el personal de un respaldo viejo (lista team) se cuenta y se compara antes de entrar', () => {
  const aqui = base(), viejo = base();
  aqui.meal.employees = [{ id: 20, nombre: 'Persona Uno', _supabaseId: 'a1' }]; aqui.meal.config.nextId = 21;
  delete viejo.meal; viejo.team = [['persona uno', 'Técnico', 'Mecánico', 1, 'Disponible'], ['Persona Tres', 'Técnico', 'General', 1, 'Disponible'], ['Reporte diario']];
  const lee = db => { const r = leerRespaldo(JSON.stringify(db)); assert.ok(r.ok, r.error); return r; };
  let r = lee(viejo);
  assert.equal(r.db.team, undefined); assert.equal(r.conteo['meal.employees'], 2); assert.deepEqual(r.equipo, ['persona uno', 'Persona Tres', 'Reporte diario']);
  let j = planDeJuntar(new Almacen(), aqui, r, { fabrica: FABRICA });
  assert.equal(cuenta(j.resumen['meal.employees']), '1/0/1'); assert.deepEqual(j.ajustes, []);
  const db = JSON.parse(new Map(j.plan).get(CLAVE_DB));
  assert.equal(db.team, undefined); assert.deepEqual(db.meal.employees.map(x => x.nombre), ['Persona Uno', 'Persona Tres']);
  // Si el archivo sí trae a la persona con identificador y ya se borró, la lista vieja no la revive.
  viejo.meal = { ...base().meal, employees: [{ id: 22, nombre: 'PERSONA TRES', _supabaseId: 'borrada' }] };
  r = lee(viejo); j = planDeJuntar(new Almacen(), aqui, r, { fabrica: FABRICA, enNube: new Set(['borrada']) });
  assert.equal(j.borrados, 1); assert.equal(cuenta(j.resumen['meal.employees']), '0/0/1');
});

test('juntar: dos paros idénticos con identificadores distintos son dos; folio y contenido solo valen si a uno le falta', () => {
  const igual = id => ({ ...evento(1, 1), desc: 'Atorón', _supabaseId: id }), ot = (id, mas = {}) => ({ id: 'OT-1', date: '2026-12-01', machine: 'BM-2', fault: 'x', status: 'Abierta', ...(id ? { _supabaseId: id } : {}), ...mas });
  let r = junta(base({ events: [igual('x1')] }), base({ events: [igual('y1'), igual('y2')] }));
  assert.equal(r.db.events.length, 3); assert.equal(cuenta(r.resumen.events), '2/0/1');
  assert.equal(junta(r.db, base({ events: [igual('y1'), igual('y2')] })).nuevos, 0);
  // Que otro registro venga sin identificador no cambia la regla de los que sí lo traen.
  r = junta(base({ workOrders: [ot('x')] }), base({ workOrders: [ot('y', { downtime: 5 }), ot('', { id: 'OT-9' })] }));
  assert.deepEqual(r.db.workOrders.map(o => o._supabaseId || o.id).sort(), ['OT-9', 'x', 'y']);
  r = junta(base({ workOrders: [ot('x')] }), base({ workOrders: [ot('', { status: 'Cerrada' })] }));
  assert.equal(r.db.workOrders.length, 1);
});

test('juntar: una máquina que cambió de área en el archivo se reconoce; las tres FLEJADORA no se mezclan', () => {
  const m = (area, code, dailyKg) => ({ area, code, dailyKg }), fabrica = [m('Extrusión 1', 'EXT-8', 1500), ...['Cam', 'Dim', 'Bsl'].map(a => m(a, 'FLEJADORA', 0))];
  const catalogo = r => JSON.parse(r.almacen.getItem('SL_MACHINE_DB_CUSTOM') || 'null')?.map(x => [x.area, x.code, x.dailyKg].join());
  const con = filas => ({ fabrica, suyos: { SL_MACHINE_DB_CUSTOM: JSON.stringify(filas) } });
  let r = junta(base(), base(), con([m('Extrusión 2', 'EXT-8', 2000), m('Cam', 'FLEJADORA', 0), m('Dim', 'FLEJADORA', 7), m('Bsl', 'FLEJADORA', 0)]));
  assert.deepEqual(catalogo(r), ['Extrusión 2,EXT-8,2000', 'Cam,FLEJADORA,0', 'Dim,FLEJADORA,7', 'Bsl,FLEJADORA,0']); assert.equal(r.resumen.catalogo.cambian, 2);
  r = junta(base(), base(), con([m('Extrusión 1', 'EXT-8', 1500), m('Extrusión 2', 'FLEJADORA', 9)]));
  assert.equal(catalogo(r), undefined, 'una FLEJADORA de otra área no se le pone a ninguna de las tres');
  // Catálogo editado aquí: manda el de aquí.
  r = junta(base(), base(), { ...con([m('Extrusión 2', 'EXT-8', 2000)]), locales: { SL_MACHINE_DB_CUSTOM: JSON.stringify([m('Cam', 'EXT-8', 3)]) } });
  assert.deepEqual(catalogo(r), ['Cam,EXT-8,3']);
});

test('juntar: tablero del mes empezado en dos equipos suma las palomitas; el mismo tablero deja el más reciente', () => {
  const tablero = (id, t, done) => ({ id: 'board:2026-12', _syncKind: 'pmBoard', month: '2026-12', board: { v: 1, month: '2026-12', done }, _supabaseId: id, _cloudUpdatedAt: T(t) });
  const A = { 'CAM:BK-1': { d: '2026-12-01', t: 1 } }, B = { 'DIM:BM-2': { d: '2026-12-02', t: 2 } };
  let r = junta(base({ pmChecks: [tablero('x', 1, A)] }), base({ pmChecks: [tablero('y', 2, B)] }));
  assert.equal(r.db.pmChecks.length, 1); assert.deepEqual(Object.keys(r.db.pmChecks[0].board.done).sort(), ['CAM:BK-1', 'DIM:BM-2']);
  r = junta(base({ pmChecks: [tablero('x', 3, A)] }), base({ pmChecks: [tablero('x', 2, { ...A, ...B })] }));
  assert.deepEqual(r.db.pmChecks[0].board.done, A, 'una palomita quitada después del respaldo no regresa');
});

test('juntar: catálogo, ajustes, fotos y listas', () => {
  const nota = id => ({ id, title: id, _supabaseId: 'n' + id }), FOTO = 'data:image/png;base64,AA';
  const suyos = { SL_MACHINE_DB_CUSTOM: JSON.stringify([{ area: 'Cam', code: 'BK-1', dailyKg: 1 }, { area: 'Cam', code: 'BK-9', dailyKg: 5 }, FABRICA[1]]), SL_FIN_CONFIG: JSON.stringify({ ...EJEMPLO, costoRefaccion: '9' }),
    CP_MAINT_NOTE_EVIDENCE_V1: JSON.stringify({ 1: [FOTO], 2: [FOTO, FOTO] }), 'chiaplast-preventive-checklist-v1:2026-12-01': '{"BK-1":true,"BM-2":true}', 'chiaplast-preventive-checklist-v1:2026-12-02': '{"BK-1":true}' };
  const alla = base({ technicalNotes: [nota('1'), nota('2')], machines: [maquina('BK-1', 'm1'), maquina('BM-2', 'm2'), maquina('BK-9', 'm9')], crew: { personasTotal: 4 } });
  // Catálogo nunca editado aquí: se toman los kg del archivo y la máquina que falta.
  let r = junta(base({ technicalNotes: [nota('1')], crew: { personasTotal: 0, horasTurno: 8 } }), alla, { suyos, locales: { CP_MAINT_NOTE_EVIDENCE_V1: JSON.stringify({ 1: ['data:image/png;base64,MIA'] }), 'chiaplast-preventive-checklist-v1:2026-12-01': '{"BK-1":false}' } });
  assert.deepEqual(JSON.parse(r.almacen.getItem('SL_MACHINE_DB_CUSTOM')).map(m => m.code + ':' + m.dailyKg), ['BK-1:1', 'BM-2:3000', 'BK-9:5']);
  assert.ok(r.db.machines.some(m => m.id === 'BK-9'));
  assert.deepEqual(r.ajustes, ['cuadrilla', 'justificación de compras']); assert.equal(r.db.crew.personasTotal, 4);
  const fotos = JSON.parse(r.almacen.getItem('CP_MAINT_NOTE_EVIDENCE_V1')); assert.match(fotos[1][0], /MIA/); assert.equal(fotos[2].length, 2);
  assert.deepEqual(JSON.parse(r.almacen.getItem('chiaplast-preventive-checklist-v1:2026-12-01')), { 'BK-1': false, 'BM-2': true });
  assert.ok(r.almacen.getItem('chiaplast-preventive-checklist-v1:2026-12-02'));
  // Catálogo editado aquí: mandan mis kg, y la máquina de fábrica que quité no regresa.
  r = junta(base({ machines: [maquina('BK-1', 'm1')], crew: { personasTotal: 2 } }), alla, { suyos, locales: { SL_MACHINE_DB_CUSTOM: JSON.stringify([{ area: 'Cam', code: 'BK-1', dailyKg: 7 }]), SL_FIN_CONFIG: JSON.stringify({ ...EJEMPLO, costoRefaccion: '8' }) } });
  assert.deepEqual(JSON.parse(r.almacen.getItem('SL_MACHINE_DB_CUSTOM')).map(m => m.code + ':' + m.dailyKg), ['BK-1:7', 'BK-9:5']);
  assert.deepEqual(r.db.machines.map(m => m.id), ['BK-1', 'BK-9']);
  assert.equal(r.db.crew.personasTotal, 2); assert.deepEqual(r.ajustes, []); assert.equal(JSON.parse(r.almacen.getItem('SL_FIN_CONFIG')).costoRefaccion, '8');
});

test('juntar al azar: no se pierde ningún registro, nada se repite y juntar dos veces no cambia nada', () => {
  let s = 7; const azar = n => (s = (s * 48271) % 2147483647) % n;
  const colecciones = ['events', 'workOrders', 'kanban', 'history', 'pm'];
  const fila = (k, id, t) => (['history', 'pm'].includes(k) ? ['2026-12-0' + (1 + azar(8)), k, 'BM-2', id + 'x' + azar(4), '__cloudid:' + k + id, '__cloudts:' + (t ? T(t) : '')]
    : { id: k + id, date: '2026-12-0' + (1 + azar(8)), machine: 'BM-2', valor: id + 'x' + azar(4), _supabaseId: k + id, ...(t ? { _cloudUpdatedAt: T(t) } : {}) });
  const hora = f => Date.parse(Array.isArray(f) ? f.at(-1).slice(10) : f._cloudUpdatedAt) || 0;
  for (let v = 0; v < 400; v++) {
    const arma = () => base(Object.fromEntries(colecciones.map(k => [k, [...new Set(Array.from({ length: azar(9) }, () => azar(12)))].map(id => fila(k, id, azar(6)))])));
    const aqui = arma(), alla = arma(), borrados = new Set(Array.from({ length: azar(4) }, () => colecciones[azar(5)] + azar(12)));
    const r = junta(aqui, alla, { enNube: borrados });
    for (const k of colecciones) {
      const ids = r.db[k].map(idDe);
      assert.equal(new Set(ids).size, ids.length, 'repetidos en ' + k);
      for (const f of aqui[k]) {
        const queda = r.db[k].find(x => idDe(x) === idDe(f)), otra = alla[k].find(x => idDe(x) === idDe(f));
        const contenido = x => JSON.stringify(Array.isArray(x) ? x.slice(0, 4) : [x.valor, x.date]);
        assert.ok(queda, 'se perdió ' + idDe(f));
        assert.deepEqual(queda, otra && hora(otra) > hora(f) && contenido(otra) !== contenido(f) ? otra : f);
      }
      const n = r.resumen[k];
      assert.equal(n.nuevos + n.cambian + n.quedan, r.db[k].length); assert.equal(n.cambian + n.quedan, aqui[k].length);
      for (const f of alla[k]) assert.ok(ids.includes(idDe(f)) || borrados.has(idDe(f)), 'falta ' + idDe(f));
    }
    const otra = junta(r.db, alla, { enNube: borrados });
    assert.deepEqual([otra.nuevos, otra.cambian], [0, 0]); assert.deepEqual(otra.db, r.db);
  }
});

// ---------- Botones en línea: todo nombre que usan debe estar expuesto en window por app.js ----------
const archivos = [];
const recorrer = async d => { for (const e of await readdir(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) await recorrer(p); else if (/\.js$/.test(p)) archivos.push(p); } };
await recorrer(resolve('src'));
const fuentes = [[resolve('index.html'), await readFile('index.html', 'utf8')], ...await Promise.all(archivos.map(async p => [p, await readFile(p, 'utf8')]))];
const app = await readFile('src/app.js', 'utf8');
const expuestos = new Set(app.slice(app.indexOf('Object.assign(window, {')).split('});')[0].match(/[A-Za-z_$][\w$]*/g));
const NAVEGADOR = new Set(['this', 'event', 'document', 'window', 'Number', 'String', 'Math', 'JSON', 'decodeURIComponent', 'encodeURIComponent', 'true', 'false', 'null', 'undefined', 'if', 'else', 'return']);

/** Nombres sueltos que usa el código de un atributo on…="". Lo que se inserta con ${…} o con '+…+' ya es un valor. */
function nombresDe(codigo) {
  return (codigo.replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, '0').replace(/'\+.*?\+'/g, '0').replace(/\\'/g, "'").replace(/'[^']*'/g, '0').match(/(?<![.\w$])[A-Za-z_$][\w$]*/g) || []).filter(n => !NAVEGADOR.has(n));
}
function sueltos(lista) {
  const malos = [];
  let total = 0;
  lista.forEach(([p, texto]) => [...texto.matchAll(/\son[a-z]+="([^"]*)"/g)].forEach(([, codigo]) => {
    total++;
    nombresDe(codigo).forEach(n => { if (!expuestos.has(n)) malos.push(n + ' · ' + codigo.slice(0, 70) + ' · ' + p.split(/[\\/]/).pop()); });
  }));
  return { malos, total };
}

test('ningún botón en línea usa un nombre que no existe', () => {
  // La prueba misma: habría visto los dos que se rompieron al separar el código en módulos.
  assert.deepEqual(nombresDe('historyPage=Math.max(0,historyPage-1);renderHistory()'), ['historyPage', 'historyPage', 'renderHistory']);
  assert.deepEqual(nombresDe("if(selectedMachine){document.getElementById('x').value=selectedMachine}"), ['selectedMachine', 'selectedMachine']);
  const { malos, total } = sueltos(fuentes.filter(([p]) => !p.endsWith('format.js')));
  assert.ok(total > 120, 'se revisaron ' + total);
  assert.deepEqual(malos, []);
});

test('nadie más guarda y dice que guardó sin revisar', () => {
  // save() devuelve false si no cupo. Una llamada suelta seguida de un aviso sería la falla que se corrigió.
  const malos = fuentes.filter(([p]) => !p.endsWith('index.html')).flatMap(([p, texto]) => texto.split('\n').filter(l => /(^|[;{}\s])(save|persist)\(\);.*toast/.test(l)).map(l => p.split(/[\\/]/).pop() + ': ' + l.trim().slice(0, 80)));
  assert.deepEqual(malos, []);
});

console.log(`\n${passed} pruebas de la etapa 2 OK`);
