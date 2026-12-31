// Pruebas de lógica pura: respaldo, restauración de todo o nada, limpieza de números y aviso de versión.
import { build } from 'esbuild';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const dir = await mkdtemp(join(tmpdir(), 'chiaplast-respaldo-'));
const entrada = join(dir, 'entrada.js');
const modulos = ['data/respaldo.js', 'domain/saneo.js', 'core/version.js', 'core/format.js', 'data/seed.js'];
await writeFile(entrada, modulos.map(m => `export * from ${JSON.stringify(resolve('src', m))};`).join('\n'));
const out = join(dir, 'modulos.mjs');
await build({ entryPoints: [entrada], bundle: true, format: 'esm', outfile: out, logLevel: 'silent' });
const { crearRespaldo, leerRespaldo, planDeRestauracion, aplicarPlan, recuperarRestauracion, contarDb, faltantes, CLAVE_DIARIO, CLAVE_DB,
  adoptarIds, sinIdentificador, numero, sanearFila, soloNumero, compararVersiones, leerAviso, argJs, seed } = await import(out);

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('ok   ' + name); };

/** localStorage de mentira. falla(paso): qué hacer en cada escritura (lanzar = falla). */
class Almacen {
  constructor(inicial = {}, falla = null, tope = Infinity) { this.m = new Map(Object.entries(inicial)); this.falla = falla; this.paso = 0; this.tope = tope; }
  get length() { return this.m.size; }
  key(i) { return [...this.m.keys()][i] ?? null; }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) {
    this.falla?.(++this.paso);
    const usado = [...this.m].reduce((a, [x, y]) => a + (x === k ? 0 : x.length + y.length), 0);
    if (usado + k.length + String(v).length > this.tope) throw new Error('lleno');
    this.m.set(k, String(v));
  }
  removeItem(k) { this.falla?.(++this.paso); this.m.delete(k); }
  copia() { return Object.fromEntries([...this.m].sort(([a], [b]) => (a < b ? -1 : 1))); }
}

const base = nombre => ({
  machines: [{ id: 'BM-1', name: 'BM-1', dailyTarget: 100, _supabaseId: 'm1' }],
  pm: [['BM-1', 'revisar', 'Mensual', '2026-12-01', '2026-12-31', 'Media', '__cloudid:p1', '__cloudts:']],
  workOrders: [{ id: 'OT-1', date: '2026-12-01', machine: 'BM-1', fault: nombre, downtime: 2.5, _supabaseId: 'o1' }],
  events: [{ date: '2026-12-01', machine: 'BM-1', desc: nombre + ' "ñ" 🔧 \u2028', minutes: 60, _supabaseId: nombre + '-e1', _cloudUpdatedAt: '2026-12-01T00:00:00.000Z' }],
  cards: [], chassis: [], predictive: [], parts: [['Balero', 'General', 3, 1, 'BM-1']], keywords: ['Balero'], negligencia: [],
  history: [['2026-12-01', 'Evento', 'BM-1', nombre, 'Persona Uno', 'Registrado']],
  meal: { employees: [{ id: 20, nombre: 'Persona Uno', activo: true, vecesAsignado: 0 }], historial: [], semanaActual: [], config: { numSemana: 1, nextId: 21 } },
  kanban: [{ id: 'k1', title: nombre }], reminders: [], technicalNotes: [{ id: 'n1', title: nombre }], dailyChecks: [],
  pmChecks: [{ id: 'board:2026-12', _syncKind: 'pmBoard', month: '2026-12', board: { v: 1, done: {} } }],
  crew: { personasTotal: 3 },
});
const FOTO = 'data:image/jpeg;base64,AAAA';
const equipo = nombre => ({
  [CLAVE_DB]: JSON.stringify(base(nombre)),
  SL_MACHINE_DB_CUSTOM: JSON.stringify([{ area: 'Dim', code: nombre + '-9', dailyKg: 5 }]),
  SL_FIN_CONFIG: JSON.stringify({ costoRefaccion: nombre.length + '00' }),
  CP_MAINT_NOTE_EVIDENCE_V1: JSON.stringify({ ['nota-' + nombre]: [FOTO] }),
  ['chiaplast-preventive-checklist-v1:2026-12-0' + nombre.length]: '{"BM-1":true}',
  mtto_kanban: JSON.stringify(base(nombre).kanban), 'mtto_pm_board_2026-12': '{"v":1,"done":{}}', 'mtto_pm_board_2025-01': '{"v":1,"done":{"X":{}}}',
  SL_CMMS_STATE: '{"dark":true}', 'sb-proyecto-auth-token': 'TOKEN-SECRETO',
  SL_SUPABASE_SINGLETON_IDS_V1: '{"config.crew":"s1"}', SL_SUPABASE_SINGLETON_TIMES_V1: '{"config.crew":"2026-12-05T00:00:00.000Z"}',
  SL_SUPABASE_PENDING_DELETIONS_V1: JSON.stringify([{ collection: 'events', id: 'A-e1' }, { collection: 'events', id: 'otro' }]),
});
const respaldoDe = e => { const a = new Almacen(e); return crearRespaldo(JSON.parse(e[CLAVE_DB]), a, '1.2.0'); };
const restaurar = (almacen, texto) => { const r = leerRespaldo(texto); assert.ok(r.ok, r.error); aplicarPlan(almacen, planDeRestauracion(almacen, JSON.parse(almacen.getItem(CLAVE_DB)), r)); };

const A = equipo('A'), textoA = respaldoDe(A);

test('el respaldo lleva la base y lo que vive fuera de ella, sin sesión ni datos de sincronización', () => {
  const r = JSON.parse(textoA);
  assert.deepEqual(Object.keys(r.locales).sort(), ['CP_MAINT_NOTE_EVIDENCE_V1', 'SL_FIN_CONFIG', 'SL_MACHINE_DB_CUSTOM', 'chiaplast-preventive-checklist-v1:2026-12-01', 'mtto_pm_board_2025-01']);
  assert.deepEqual(r.db, base('A'));
  assert.equal(r.conteo.events, 1); assert.equal(r.conteo.fotos, 1); assert.equal(r.conteo['meal.employees'], 1);
  for (const no of ['TOKEN-SECRETO', 'PENDING', 'SINGLETON', 'SL_CMMS_STATE', 'mtto_kanban']) assert.ok(!textoA.includes(no), no);
});

test('ida y vuelta: otro equipo queda con el mismo contenido', () => {
  const b = new Almacen({ [CLAVE_DB]: JSON.stringify(base('vacio')) });
  restaurar(b, textoA);
  assert.deepEqual(JSON.parse(b.getItem(CLAVE_DB)), base('A'));
  for (const k of ['SL_MACHINE_DB_CUSTOM', 'SL_FIN_CONFIG', 'CP_MAINT_NOTE_EVIDENCE_V1', 'chiaplast-preventive-checklist-v1:2026-12-01', 'mtto_pm_board_2025-01']) assert.equal(b.getItem(k), A[k], k);
  assert.equal(b.getItem(CLAVE_DIARIO), null);
});

test('restaurar conserva lo que solo está en este equipo y no toca la sesión', () => {
  const b = new Almacen(equipo('BB'));
  restaurar(b, textoA);
  assert.deepEqual(Object.keys(JSON.parse(b.getItem('CP_MAINT_NOTE_EVIDENCE_V1'))).sort(), ['nota-A', 'nota-BB']);
  assert.equal(b.getItem('chiaplast-preventive-checklist-v1:2026-12-02'), '{"BM-1":true}');
  assert.equal(b.getItem('sb-proyecto-auth-token'), 'TOKEN-SECRETO');
  assert.equal(b.getItem('mtto_kanban'), null);
  // sincronización: configuración sin hora (gana la nube) y se cancela solo el borrado de lo que regresa
  assert.equal(b.getItem('SL_SUPABASE_SINGLETON_TIMES_V1'), '{}');
  assert.deepEqual(JSON.parse(b.getItem('SL_SUPABASE_PENDING_DELETIONS_V1')), [{ collection: 'events', id: 'otro' }]);
});

test('formato anterior (solo la base) sigue entrando y adopta los identificadores del equipo', () => {
  const vieja = base('A');
  [vieja.machines[0], vieja.workOrders[0], vieja.events[0]].forEach(f => { delete f._supabaseId; delete f._cloudUpdatedAt; });
  const b = new Almacen(equipo('A'));
  restaurar(b, JSON.stringify(vieja));
  const db = JSON.parse(b.getItem(CLAVE_DB));
  assert.equal(db.machines[0]._supabaseId, 'm1'); assert.equal(db.events[0]._supabaseId, 'A-e1');
  assert.equal(b.getItem('SL_MACHINE_DB_CUSTOM'), A.SL_MACHINE_DB_CUSTOM);
});

test('cortado en cualquier punto: rechazado', () => {
  for (let i = 0; i < textoA.length; i += 7) assert.equal(leerRespaldo(textoA.slice(0, i)).ok, false, 'corte en ' + i);
  assert.equal(leerRespaldo(textoA.slice(0, -1)).ok, false);
});

test('un carácter cambiado en cualquier punto: rechazado', () => {
  for (let i = 0; i < textoA.length; i++) {
    const c = textoA.charCodeAt(i);
    assert.equal(leerRespaldo(textoA.slice(0, i) + String.fromCharCode(c === 57 ? 56 : c + 1) + textoA.slice(i + 1)).ok, false, 'posición ' + i);
  }
});

test('JSON ajenos: rechazados con mensaje', () => {
  for (const t of ['', '{}', '[]', 'null', '"x"', '7', '{"events":[]}', '{"machines":{},"events":[],"history":[],"workOrders":[]}', '{"name":"otro"}']) {
    const r = leerRespaldo(t);
    assert.equal(r.ok, false, t); assert.match(r.error, /No se cambió nada/);
  }
});

test('falla en cada escritura: el equipo queda exactamente igual', () => {
  const antes = new Almacen(equipo('BB')).copia();
  let k = 0;
  for (;;) {
    k++;
    let cayo = false;
    const b = new Almacen(equipo('BB'), n => { if (n === k) { cayo = true; throw new Error('falla'); } });
    try { restaurar(b, textoA); } catch (e) { assert.equal(e.message, 'falla'); }
    if (!cayo) break;
    assert.deepEqual(b.copia(), antes, 'paso ' + k);
  }
  assert.ok(k > 8, 'se probaron ' + (k - 1) + ' pasos');
});

test('cierre de golpe en cada escritura, y otro cierre durante la recuperación: al abrir queda igual', () => {
  const antes = new Almacen(equipo('BB')).copia();
  for (let k = 1; ; k++) {
    let cayo = false;
    const b = new Almacen(equipo('BB'), n => { if (n >= k) { cayo = true; throw new Error('cerrada'); } });
    try { restaurar(b, textoA); } catch { /* la app murió aquí */ }
    if (!cayo) break;
    for (let j = 1; j < 40; j++) {
      const c = new Almacen(b.copia(), n => { if (n >= j) throw new Error('cerrada otra vez'); });
      recuperarRestauracion(c);
      const d = new Almacen(c.copia());
      recuperarRestauracion(d);
      assert.deepEqual(d.copia(), antes, `cierre en ${k} y ${j}`);
    }
  }
});

test('sin espacio para trabajar con seguridad: no cambia nada', () => {
  const inicial = equipo('BB'), usado = Object.entries(inicial).reduce((a, [k, v]) => a + k.length + v.length, 0);
  for (const factor of [1.01, 1.3, 1.6, 1.9]) {
    const b = new Almacen(inicial, null, Math.floor(usado * factor));
    try { restaurar(b, textoA); } catch { assert.deepEqual(b.copia(), new Almacen(inicial).copia(), 'factor ' + factor); }
  }
});

test('faltantes: solo avisa cuando hay menos', () => {
  const n = contarDb(base('A'));
  assert.deepEqual(faltantes(n, n), []);
  assert.deepEqual(faltantes({ ...n, events: 4 }, n).map(f => [f.clave, f.antes, f.ahora]), [['events', 4, 1]]);
  assert.deepEqual(faltantes(null, n), []);
});

test('números: solo se convierte lo que es un número; lo demás se queda como se escribió', () => {
  assert.deepEqual(['12', ' 7.5 ', '1,5', '0,25', '1,200.50', '1,200,300', '-3', 4].map(soloNumero), [12, 7.5, 1.5, 0.25, 1200.5, 1200300, -3, 4]);
  for (const t of ['1:30', '3 piezas', '45 min', '1,200', '1/2', '~5', '', '1e5', '0x10', '<img src=x>']) { assert.equal(soloNumero(t), t); }
  assert.deepEqual(['1,5', '1:30', '3 piezas', '', null, undefined, {}, NaN].map(numero), [1.5, 0, 0, 0, 0, 0, 0, 0]);
  const sana = { minutes: 5, desc: 'x' };
  assert.equal(sanearFila('events', sana), sana);
  const db = base('A');
  db.parts[0][2] = '3 piezas'; db.parts[0][3] = '1,5'; db.events[0].minutes = '30'; db.workOrders[0].downtime = '1:30'; db.meal.employees[0].id = '20';
  const r = leerRespaldo(JSON.stringify(db));
  assert.deepEqual([r.db.parts[0][2], r.db.parts[0][3], r.db.events[0].minutes, r.db.workOrders[0].downtime, r.db.meal.employees[0].id], ['3 piezas', 1.5, 30, '1:30', 20]);
});

test('archivo sin identificadores: cuenta los que entran como nuevos y no cuenta lo que no va a la nube', () => {
  const sin = base('A'), aqui = base('A');
  [sin.machines[0], sin.workOrders[0], sin.events[0]].forEach(f => { delete f._supabaseId; delete f._cloudUpdatedAt; });
  Object.assign(sin, { pm: [], parts: [], history: [], kanban: [], technicalNotes: [], pmChecks: [], predictive: [['P1']] });
  sin.meal.employees = [];
  assert.deepEqual(sinIdentificador(sin), { machines: 1, workOrders: 1, events: 1 });
  sin.events.push({ date: '2026-01-01', desc: 'solo en el archivo' });
  assert.deepEqual(adoptarIds(sin, aqui), { events: 1 });
});

test('argumento de un botón: ida y vuelta con comillas y barras', () => {
  const des = s => s.replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  for (const s of ["Persona D'Uno", 'medida 2"', 'a\\b', "');alert(1);('", '</button><img>', '&quot;']) {
    assert.ok(!/["<>]/.test(argJs(s)), s);
    assert.equal(new Function('return ' + des(argJs(s)))(), s);
  }
});

test('versiones y aviso publicado', () => {
  assert.ok(compararVersiones('1.10.0', '1.9.9') > 0); assert.equal(compararVersiones('1.2.0', '1.2.0'), 0); assert.equal(compararVersiones('1.2', '1.2.0'), null);
  const sha256 = 'a'.repeat(64), pub = o => JSON.stringify({ version: '1.3.0', windows: { archivo: 'a-1.3.0.exe', sha256 }, ...o });
  assert.equal(leerAviso(pub(), 'windows', '1.2.0').archivo, 'a-1.3.0.exe');
  for (const [t, tipo, actual] of [[pub(), 'windows', '1.3.0'], [pub(), 'android', '1.2.0'], [pub({ version: 'x' }), 'windows', '1.2.0'], [null, 'web', '1.2.0'], ['{', 'web', '1.2.0'], [pub({ windows: { archivo: '../a.exe', sha256 } }), 'windows', '1.2.0']]) assert.equal(leerAviso(t, tipo, actual), null);
});

test('la semilla no trae personas', () => {
  assert.deepEqual(seed.meal.employees, []);
  assert.equal(seed.meal.config.nextId, 20);
});

console.log(`\n${passed} pruebas de respaldo OK`);
