// Pruebas de lógica pura de la etapa 4: el registro único de preventivos (domain/preventivos.js) y lo que lo junta.
import { build } from 'esbuild';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const dir = await mkdtemp(join(tmpdir(), 'chiaplast-etapa4-')), entrada = join(dir, 'entrada.js'), out = join(dir, 'modulos.mjs');
const modulos = ['domain/preventivos.js', 'domain/listas-preventivo.js', 'data/limpieza.js', 'data/cambio-tabla.js', 'data/ventanas.js', 'data/juntar.js', 'core/deshacer.js', 'domain/production.js'];
await writeFile(entrada, modulos.map(m => `export * from ${JSON.stringify(resolve('src', m))};`).join('\n') + `\nexport { MACHINE_DB, PM_ITEMS } from ${JSON.stringify(resolve('src/domain/catalogo.js'))};\nexport { asegurarIds, canon, sinMarcas, idDe } from ${JSON.stringify(resolve('src/data/registros.js'))};\nexport { crearRespaldo, leerRespaldo } from ${JSON.stringify(resolve('src/data/respaldo.js'))};\nexport { idFijo } from ${JSON.stringify(resolve('src/domain/uuid.js'))};\nexport { state } from ${JSON.stringify(resolve('src/core/state.js'))};`);
await writeFile(join(dir, 'nada.js'), 'export default class{}\nexport class jsPDF{}\nexport const createClient=null;');
await build({ entryPoints: [entrada], bundle: true, format: 'esm', outfile: out, logLevel: 'silent', alias: Object.fromEntries(['chart.js/auto', 'jspdf', '@supabase/supabase-js'].map(k => [k, join(dir, 'nada.js')])) });
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.document = { getElementById: () => null };
const M = await import(out);

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('ok   ' + name); };
const T = n => new Date(Date.UTC(2027, 0, 5, 12, 0, n)).toISOString();
const puntosDe = (lista, letra = () => 'OK') => M.LISTAS[lista].map(([zona, punto], i) => ({ zona, punto, resultado: letra(i) }));
/** Un registro como lo manda Informes. */
const reg = (mas = {}) => ({
  v: 1, id: 'captura-1', folio: 'MTTO-2027-K7-00012', revision: 1, maquinaId: 'DIM:BM-1', fecha: '2027-01-05', hora: '10:40', inicio: '2027-01-05T08:00', fin: '2027-01-05T10:30', minutos: 150, estado: 'liberada',
  resultado: 'Funcionando correctamente en línea', ccm: 'Aprobado', hizo: 'Técnico 1', libero: 'Persona A', puntos: puntosDe('dim', i => (i === 3 ? 'Falla' : 'OK')), mediciones: [], pruebas: [], grasera: [1, 2, 3], hz: null, fallas: 1,
  piezas: [{ nombre: 'Rodamiento', cantidad: 2 }], observaciones: 'Se cambió el rodillo de arrastre', comentarios: '', firmas: { ccm: true, responsable: false, produccion: false }, fotos: 2, origen: 'informes', creado: T(0), modificado: T(0), baja: false, ...mas,
});
const archivo = (registros, mas = {}) => JSON.stringify({ formato: 'chiaplast-preventivos', v: 1, creado: T(9), equipo: 'K7', total: registros.length, registros, ...mas });
const recibir = (checks, ...registros) => M.prever(checks, M.leerArchivo(archivo(registros)).registros);
const tablero = (done, mas = {}) => ({ id: 'board:2027-01', _syncKind: 'pmBoard', month: '2027-01', board: { v: 1, month: '2027-01', savedAt: 1, done, ...mas } });
const mes = (checks, m = '2027-01') => M.estadoDelMes(M.preventivos(checks), m);
const hechas = (checks, m) => { const e = mes(checks, m); return M.PM_ITEMS.filter(i => e.get(i.id)?.hecho).map(i => i.id).sort().join(); };
const sinFila = ({ fila, maquina, area, ...r }) => r; // eslint-disable-line no-unused-vars

// ---------- Forma compacta ----------
test('guardar y leer no pierde nada, con cualquier lista de puntos', () => {
  const ext = { ...reg(), maquinaId: 'EXT1:EXT-9', grasera: null, hz: 42.5, puntos: puntosDe('ext', i => ['OK', 'Falla', 'N/A', ''][i % 4]), fallas: 9, pruebas: M.SOPL.map((punto, i) => ({ punto, resultado: ['OK', 'NO', ''][i % 3] })), mediciones: M.ZONAS.map((punto, i) => ({ punto, temp: i % 2 ? 180.5 : null, amp: i % 3 ? i : null })) };
  const casos = [reg(), ext, { ...reg(), puntos: puntosDe('bsl'), maquinaId: 'BSL:BSL-1', fallas: 0 }, { ...reg(), puntos: puntosDe('ext').filter((_, i) => i % 5), fallas: 0 }, { ...reg(), puntos: [{ zona: 'Otra', punto: 'Punto que no conoce', resultado: 'Falla' }, { zona: 'Otra', punto: 'Más', resultado: '' }] },
    { ...reg(), puntos: [], minutos: null, inicio: null, fin: null, grasera: [], fotos: 0, piezas: [], fallas: 0, hizo: '', libero: '', ccm: '', resultado: '', hora: '', folio: '' }, { ...reg(), estado: 'no_liberada', baja: true, minutos: 0, grasera: [1, 3, 4, 5, 47] }, { ...reg(), mediciones: [{ punto: 'Zona 2', temp: 1, amp: null }, { punto: 'Rara', temp: null, amp: 2 }] }];
  casos.forEach(c => {
    const g = M.compactar(c), vuelta = sinFila(M.completo(JSON.parse(JSON.stringify(g))));
    assert.deepEqual(vuelta, c);
    assert.deepEqual(M.compactar(vuelta), g, 'volver a guardar deja lo mismo');
  });
  assert.equal(M.completo(M.compactar({ ...reg(), minutos: null })).minutos, null, 'sin dato no se vuelve cero');
});

test('las zonas numeradas de Informes («1. Sistema neumático») se reconocen y los puntos van con una letra', () => {
  const zonas = [...new Set(M.LISTAS.bsl.map(([z]) => z))], g = M.compactar({ ...reg(), puntos: M.LISTAS.bsl.map(([z, punto]) => ({ zona: (zonas.indexOf(z) + 1) + '. ' + z, punto: z === punto ? '' : punto, resultado: 'OK' })) });
  assert.match(g.puntos, /^bsl:O{19}$/);
  assert.match(M.compactar(reg()).puntos, /^(cam|dim):OOOFO+$/);
});

test('la 1.4.0 encuentra sus campos: fecha, máquina, técnico, avance y solo los puntos en falla', () => {
  const g = M.compactar(reg());
  assert.deepEqual([g.date, g.machine, g.area, g.machineLabel, g.technician, g.completed, g.fails, g.total, g.notes, g.checks], ['2027-01-05', 'BM-1', 'Dim', 'DIM · BM-1', 'Técnico 1', 28, 1, 29, 'Se cambió el rodillo de arrastre', [{ zone: 'ZONA MECÁNICA', item: 'ESTADO DE ESTRUCTURA Y TORNILLERÍA', v: 'Falla' }]]);
  const v = M.compactar({ ...reg(), baja: true, puntos: [], fallas: 0 });
  assert.ok(v._syncKind && Array.isArray(v.checks) && v.total === 0 && v.technician !== undefined, 'lo quitado no sale en su lista y nunca falta un campo que lee');
});

test('espacio: un registro recibido ocupa 1,000 caracteres o menos', () => {
  const filas = Array.from({ length: 1000 }, (_, i) => {
    const m = M.PM_ITEMS[i % 101].id, ext = m.startsWith('EXT');
    return reg({ id: '10000000-0000-4000-8000-' + String(i).padStart(12, '0'), folio: 'MTTO-2027-K7-' + String(i).padStart(5, '0'), maquinaId: m, grasera: ext ? null : Array.from({ length: 47 }, (_, n) => n + 1), puntos: puntosDe(ext ? 'ext' : m.startsWith('BSL') ? 'bsl' : 'dim', n => (n === i % 15 ? 'Falla' : 'OK')),
      mediciones: ext ? M.ZONAS.map(punto => ({ punto, temp: 185, amp: 12.5 })) : [], pruebas: ext ? M.SOPL.map(punto => ({ punto, resultado: 'OK' })) : [], hz: ext ? 45 : null });
  });
  const db = { pmChecks: recibir([], ...filas).checks }; M.asegurarIds(db); db.pmChecks.forEach(f => { f._cloudUpdatedAt = T(1); });
  const total = JSON.stringify(db.pmChecks).length, mayor = Math.max(...db.pmChecks.map(f => JSON.stringify(f).length));
  console.log('     1,000 registros: ' + total.toLocaleString('es-MX') + ' caracteres; el mayor, ' + mayor);
  assert.equal(db.pmChecks.length, 1000); assert.ok(mayor <= 1000, 'el mayor: ' + mayor);
});

// ---------- Qué está hecho ----------
test('hecho del mes: una máquina cuenta una vez; no liberada no cuenta y sigue pendiente', () => {
  const checks = recibir([], reg(), reg({ id: 'b', fecha: '2027-01-20' }), reg({ id: 'c', maquinaId: 'CAM:BK-1', estado: 'no_liberada' }), reg({ id: 'd', maquinaId: 'CAM:BK-2', fecha: '2026-12-31' }), reg({ id: 'e', maquinaId: 'CAM:BK-3', baja: true })).checks;
  assert.equal(hechas(checks), 'DIM:BM-1'); assert.equal(hechas(checks, '2026-12'), 'CAM:BK-2');
  const e = mes(checks);
  assert.equal(e.get('DIM:BM-1').registro.fecha, '2027-01-20', 'con dos folios manda el más reciente, igual que en Informes');
  assert.deepEqual([e.get('CAM:BK-1').hecho, e.get('CAM:BK-1').registro.estado, e.has('CAM:BK-3'), e.get('DIM:BM-1').todos.length], [false, 'no_liberada', false, 2]);
  assert.equal(hechas(recibir(checks, reg({ id: 'f', maquinaId: 'CAM:BK-1', fecha: '2027-01-09' })).checks), 'CAM:BK-1,DIM:BM-1', 'liberada otro día del mismo mes: ya cuenta');
});

test('marcas de antes: se leen al vuelo con sus identificadores viejos y no se reescriben; manda el folio', () => {
  const checks = [tablero({ 'DIM:SELLADORA-2': { d: '2027-01-03', t: 5 }, 'DIM:BM-1': { d: '2027-01-02', t: 5 }, 'CAM:BC-1#2': { d: '2027-01-02', t: 5 } }), tablero({ 'EXT1:RF': { d: '2027-01-04', t: 1 } })], antes = JSON.stringify(checks);
  assert.equal(hechas(checks), 'DIM:BM-1,DIM:SELLADORA M2,EXT1:RF-1');
  const con = recibir(checks, reg()).checks, r = mes(con).get('DIM:BM-1');
  assert.equal(JSON.stringify(checks), antes);
  assert.deepEqual([r.registro.folio, r.registro.fecha, r.registro.hizo, r.todos.length], ['MTTO-2027-K7-00012', '2027-01-05', 'Técnico 1', 1]);
  const marca = mes(checks).get('EXT1:RF-1').registro;
  assert.deepEqual([marca.id, marca.origen, marca.estado, marca.minutos], ['tablero:2027-01:EXT1:RF-1', 'tablero', 'liberada', null]);
});

test('quitar: una marca de antes, una a mano y volver a marcar; lo que llegue después de la 1.4.0 sí se ve', () => {
  let c = [tablero({ 'DIM:BM-1': { d: '2027-01-02', t: Date.parse(T(1)) } })];
  const tab = JSON.stringify(c[0]);
  c = M.quitar(c, mes(c).get('DIM:BM-1').registro, undefined, T(5));
  assert.equal(hechas(c), ''); assert.equal(c.length, 2); assert.equal(JSON.stringify(c[1]), tab, 'el tablero no se toca');
  assert.deepEqual([c[0].id, c[0].baja], ['tablero:2027-01:DIM:BM-1', true]);
  const otraVez = [c[0], tablero({ 'DIM:BM-1': { d: '2027-01-08', t: Date.parse(T(9)) } })];
  assert.equal(hechas(otraVez), 'DIM:BM-1'); assert.equal(mes(otraVez).get('DIM:BM-1').registro.fecha, '2027-01-08');
  assert.equal(hechas(M.quitar(otraVez, mes(otraVez).get('DIM:BM-1').registro, undefined, T(6))), '', 'aunque el reloj de este equipo esté atrasado');
  c = M.poner(c, M.aMano('CAM:BK-1', '2027-01-06', T(1))); assert.equal(c[0].id, 'mano:2027-01-06:CAM:BK-1');
  const n = c.length; c[0]._supabaseId = 'x';
  c = M.quitar(c, mes(c).get('CAM:BK-1').registro, undefined, T(2)); assert.equal(hechas(c), '');
  c = M.poner(c, M.aMano('CAM:BK-1', '2027-01-06', T(2))); assert.equal(hechas(c), 'CAM:BK-1');
  assert.equal(c.length, n, 'es el mismo registro, no otro'); assert.equal(c[0]._supabaseId, 'x'); assert.ok(c[0].modificado > T(2));
});

test('chequeos de antes (sin v): cuentan como liberados y sin tiempo; si con la 1.4.0 quitaron su palomita, no regresan', () => {
  const viejo = { id: 'u1', date: '2027-01-05', machine: 'FLEJADORA BSL', area: 'Bsl', machineLabel: 'BSL · FLEJADORA BSL', technician: 'Técnico 1', checks: [{ zone: 'Z', item: 'a', v: 'OK' }, { zone: 'Z', item: 'b', v: 'Falla' }], measures: [{ point: 'Zona 1', temp: '180', amp: '' }], tests: [{ item: 'Soplador 1', v: 'NO' }], grease: [], completed: 1, fails: 1, total: 2, notes: 'n', createdAt: T(2) };
  assert.equal(hechas([viejo]), 'BSL:FLEJADORA');
  const r = M.completo(viejo);
  assert.deepEqual([r.minutos, r.estado, r.puntos[1], r.mediciones, r.pruebas, r.grasera], [null, 'liberada', { zona: 'Z', punto: 'b', resultado: 'Falla' }, [{ punto: 'Zona 1', temp: 180, amp: null }], [{ punto: 'Soplador 1', resultado: 'NO' }], null]);
  assert.equal(hechas([viejo, tablero({}, { quitadas: { 'BSL:FLEJADORA': Date.parse(T(3)) } })]), '');
  assert.equal(hechas([viejo, tablero({}, { quitadas: { 'BSL:FLEJADORA': Date.parse(T(1)) } })]), 'BSL:FLEJADORA');
});

test('una actividad del plan queda como registro, da la «Última» y no cuenta en el mes ni en el día', () => {
  const a = M.compactar(M.nuevoRegistro({ id: 'p', maquinaId: 'DIM:BM-1', fecha: '2027-01-07', alcance: 'actividad', actividad: 'Lubricar' }, T(1))), l = M.preventivos([a]);
  assert.equal(hechas([a]), ''); assert.equal(M.delDia(l, '2027-01-07').size, 0); assert.equal(l.length, 1);
  assert.equal(M.ultimaDelPlan(l, ['BM-1', 'Lubricar', 'Mensual', '2026-12-07']), '2027-01-07'); assert.equal(M.ultimaDelPlan(l, ['BM-1', 'Otra', 'Mensual', '2026-12-07']), '2026-12-07');
});

// ---------- Archivo de Informes ----------
const numeros = r => [r.nuevos, r.corregidos, r.iguales, r.quitadas];
test('recibir dos veces el mismo archivo: 1 preventivo, no 2; 150 minutos, 1 falla y 2 rodamientos', () => {
  const uno = recibir([], reg()), dos = recibir(uno.checks, reg());
  assert.deepEqual([numeros(uno), numeros(dos)], [[1, 0, 0, 0], [0, 0, 1, 0]]); assert.equal(dos.checks.length, 1); assert.deepEqual(dos.checks, uno.checks);
  const r = M.completo(dos.checks[0]); assert.deepEqual([r.minutos, r.fallas, r.piezas], [150, 1, [{ nombre: 'Rodamiento', cantidad: 2 }]]); assert.equal(hechas(dos.checks), 'DIM:BM-1');
});

test('corregir: mismo folio, revisión 2; la 1 se puede ver completa. Una menor no regresa nada', () => {
  const uno = reg(), dos = reg({ revision: 2, minutos: 180, estado: 'no_liberada', modificado: T(5) }), tres = reg({ revision: 3, minutos: 200, modificado: T(8), anteriores: [uno, dos] });
  let r = recibir(recibir([], uno).checks, dos);
  assert.deepEqual(numeros(r), [0, 1, 0, 0]); assert.equal(r.checks.length, 1);
  const f = r.checks[0]; assert.deepEqual([f.folio, f.revision, M.completo(f).minutos, hechas(r.checks)], [uno.folio, 2, 180, '']);
  assert.deepEqual(M.revisionesAnteriores(f).map(sinFila), [uno], 'la revisión 1 quedó completa');
  assert.deepEqual(recibir(r.checks, uno).checks, r.checks); assert.deepEqual(numeros(recibir(r.checks, uno)), [0, 0, 1, 0]);
  r = recibir(r.checks, tres); assert.deepEqual(M.revisionesAnteriores(r.checks[0]).map(x => x.minutos), [180, 150]);
  assert.deepEqual(M.completo(recibir([], tres).checks[0]).minutos, 200); assert.deepEqual(M.revisionesAnteriores(recibir([], tres).checks[0]).map(x => x.revision), [2, 1]);
});

test('misma revisión con otro contenido: gana la modificada más tarde; la hora sola no es un cambio', () => {
  const c = recibir([], reg({ id: 'mano:2027-01-05:DIM:BM-1', origen: 'mano', folio: '' })).checks, quitada = reg({ id: 'mano:2027-01-05:DIM:BM-1', origen: 'mano', folio: '', baja: true, modificado: T(4) });
  const r = recibir(c, quitada); assert.deepEqual(numeros(r), [0, 0, 0, 1]); assert.equal(hechas(r.checks), '');
  assert.deepEqual(numeros(recibir(r.checks, { ...quitada, baja: false, modificado: T(2) })), [0, 0, 1, 0]);
  assert.deepEqual(numeros(recibir(c, reg({ id: 'mano:2027-01-05:DIM:BM-1', origen: 'mano', folio: '', modificado: T(9) }))), [0, 0, 1, 0]);
});

test('archivo ajeno, cortado, de versión mayor o con renglones dañados: se dice y no se toca nada', () => {
  const error = t => { const r = M.leerArchivo(t); assert.equal(r.ok, false); assert.match(r.error, /No se cambió nada\.$/); return r.error; };
  assert.match(error('{"a":1}'), /no es de preventivos/); assert.match(error('hola'), /no es de preventivos/);
  assert.match(error(archivo([reg()]).slice(0, 300)), /incompleto o dañado/); assert.match(error(archivo([reg()], { total: 2 })), /incompleto o dañado/); assert.match(error(archivo([reg()], { registros: {} })), /incompleto o dañado/);
  assert.match(error(archivo([reg()], { v: 2 })), /versión más nueva de Informes/);
  assert.match(error('{"formato":"chiaplast-informes-respaldo"}\n{}'), /respaldo de Informes/); assert.match(error('{"formato":"chiaplast-statistics-respaldo"}'), /respaldo de Statistics/);
  const malos = [null, 5, {}, reg({ id: '' }), reg({ fecha: '2027-02-30' }), reg({ maquinaId: 'BM-1' }), reg({ estado: 'otra' }), reg({ v: 2 }), reg({ revision: 0 }), reg({ puntos: 'x' }), reg({ grasera: ['1'] })];
  const r = M.leerArchivo(archivo([...malos, reg(), reg({ id: 'x', revision: 2, anteriores: [{ v: 1 }] })])); assert.equal(r.danados, malos.length + 1); assert.equal(r.registros.length, 2);
  assert.ok(M.leerArchivo('\uFEFF' + archivo([reg()])).ok && M.esArchivoPreventivos(archivo([])) && !M.esArchivoPreventivos('{"formato":"otro"}'));
});

test('un archivo no mete números inventados ni pierde lo de una máquina desconocida', () => {
  const r = recibir([], reg({ id: 'a', minutos: 'abc' }), reg({ id: 'b', minutos: -5 }), reg({ id: 'c', maquinaId: 'DIM:NUEVA-1' }), reg({ id: 'd', maquinaId: 'EXT1:RF' }), reg({ id: 'e', maquinaId: '', origen: 'historial' }));
  assert.deepEqual(r.checks.map(f => M.completo(f).minutos), [null, null, 150, 150, 150]); assert.equal(r.sinMaquina, 2); assert.deepEqual([r.checks[4].machineLabel, M.completo(r.checks[4]).maquinaId], ['Máquina sin identificar', '']); assert.equal(r.checks[2].machine, 'NUEVA-1'); assert.equal(r.checks[3].maquinaId, 'EXT1:RF-1', 'un identificador anterior se pasa al de hoy');
});

// ---------- Juntar versiones ----------
test('juntar al azar: el orden no importa, nunca baja de revisión y no se pierde ninguna anterior', () => {
  let s = 7; const azar = n => (s = (s * 48271) % 2147483647) % n;
  for (let v = 0; v < 500; v++) {
    const versiones = Array.from({ length: 4 }, () => M.compactar(reg({ revision: 1 + azar(3), modificado: T(azar(4)), minutos: azar(3) * 10, baja: azar(5) === 0 })));
    const [a, b, c, d] = versiones, j = (x, y) => M.juntarRegistros(x, y), uno = j(j(a, b), j(c, d));
    assert.equal(M.canon(j(a, b)), M.canon(j(b, a)));
    assert.equal(M.canon(j(d, j(b, j(c, a)))), M.canon(uno), 'cada equipo llega a lo mismo');
    assert.equal(uno.revision || 1, Math.max(...versiones.map(x => x.revision || 1)));
    assert.deepEqual((uno.anteriores || []).map(x => x.revision || 1), [...new Set(versiones.map(x => x.revision || 1))].filter(x => x < (uno.revision || 1)).sort());
    assert.equal(M.canon(j(uno, a)), M.canon(uno));
  }
});

const base = (pmChecks, mas = {}) => ({ machines: [], events: [], workOrders: [], history: [], pm: [], parts: [], dailyChecks: [], kanban: [], catalogo: [], listaUnica: 1, meal: { employees: [], historial: [], semanaActual: [], config: { numSemana: 1, nextId: 20 } }, pmChecks, ...mas });
const con = (f, t) => ({ ...f, _supabaseId: M.idFijo('preventivo', f.id), _cloudUpdatedAt: T(t) });

test('deshacer una importación: lo nuevo se va, lo corregido vuelve a la revisión de antes y nadie se lo regresa', () => {
  const db = base(recibir([], reg()).checks); M.asegurarIds(db); M.tomarBase(db);
  const rev2 = reg({ revision: 2, minutos: 99, modificado: T(3) });
  db.pmChecks = recibir(db.pmChecks, rev2, reg({ id: 'otro', maquinaId: 'CAM:BK-1' })).checks; M.asegurarIds(db); M.anotarCambios(db);
  assert.equal(db.pmChecks.length, 2); const subida = M.sinMarcas(db.pmChecks.find(f => f.id === 'captura-1'));
  assert.deepEqual(M.deshacerUltimo(db), { hechos: 2, ajenos: 0 }); M.olvidarUltimo(db);
  assert.equal(db.pmChecks.length, 1); assert.equal(M.completo(db.pmChecks[0]).minutos, 150);
  const j = M.juntarRegistros(M.sinMarcas(db.pmChecks[0]), subida); assert.equal(j.minutos, 150, 'al sincronizar con la que ya había subido queda la deshecha'); assert.equal(j.anteriores, undefined);
  const otra = M.prever(db.pmChecks, M.leerArchivo(archivo([rev2])).registros, undefined, '2999-01-01T00:00:00.000Z').checks[0]; assert.equal(otra.minutos, 99, 'y se puede volver a traer');
  assert.equal(M.juntarRegistros(M.sinMarcas(otra), j).minutos, 99);
});

test('deshacer quitar y luego deshacer marcar: los dos pasos funcionan y la quitada no gana al sincronizar', () => {
  const db = base([]); M.tomarBase(db);
  const paso = checks => { db.pmChecks = checks; M.asegurarIds(db); M.anotarCambios(db); };
  paso(M.poner(db.pmChecks, M.aMano('DIM:BM-1', '2027-01-05', T(1)))); paso(M.quitar(db.pmChecks, mes(db.pmChecks).get('DIM:BM-1').registro, undefined, T(2)));
  const quitada = M.sinMarcas(db.pmChecks[0]);
  assert.equal(M.deshacerUltimo(db).hechos, 1); M.olvidarUltimo(db); assert.equal(hechas(db.pmChecks), 'DIM:BM-1');
  assert.ok(!M.juntarRegistros(quitada, M.sinMarcas(db.pmChecks[0])).baja);
  assert.deepEqual(M.deshacerUltimo(db), { hechos: 1, ajenos: 0 }); assert.equal(db.pmChecks.length, 0);
});

test('identificador en la nube fijo por id, sin cambiar los anteriores; un chequeo de antes sigue con el suyo', () => {
  const db = { pmChecks: [M.compactar(reg()), { id: 'viejo', date: '2027-01-01', machine: 'BM-1' }] }, otro = { pmChecks: [M.compactar(reg({ revision: 2 }))] }; M.asegurarIds(db); M.asegurarIds(otro);
  assert.equal(db.pmChecks[0]._supabaseId, otro.pmChecks[0]._supabaseId); assert.notEqual(db.pmChecks[1]._supabaseId, M.idFijo('preventivo', 'viejo'));
  assert.equal(M.idFijo('preventivo', 'captura-1'), 'e995c726-ddbd-5a58-90d6-46633bb24e43'); // escrito aquí para que nadie lo cambie: ya estaría en la nube
  assert.equal(M.idFijo('maquina', 'CAM:BK-1'), '58b18776-fade-5e04-871b-e648c669c6c1');
});

test('juntar un respaldo no duplica y deja la última revisión aunque el archivo sea más nuevo por hora', () => {
  const uno = M.compactar(reg()), dos = M.compactar(reg({ revision: 2, minutos: 180 })), viejo = M.compactar(reg({ id: 'solo', maquinaId: 'CAM:BK-1' })), almacen = { length: 0, key: () => null, getItem: () => null };
  const juntar = (aqui, alla) => { const r = M.planDeJuntar(almacen, base(aqui), { db: base(alla), locales: {} }); return [JSON.parse(r.plan.find(([k]) => k === 'SL_CMMS_DB_v2')[1]).pmChecks, r.resumen.pmChecks]; };
  let [c, n] = juntar([con(dos, 1)], [con(uno, 9), con(viejo, 1)]); assert.deepEqual(c.map(f => [f.id, f.revision || 1]).sort(), [['captura-1', 2], ['solo', 1]]); assert.equal(n.nuevos, 1); assert.equal(M.revisionesAnteriores(c.find(f => f.id === 'captura-1')).length, 1);
  [c] = juntar([con(uno, 9)], [con(dos, 1)]); assert.equal(c.length, 1); assert.equal(c[0].revision, 2);
  [c, n] = juntar([con(dos, 1)], [con(dos, 1)]); assert.equal(c.length, 1); assert.deepEqual([n.nuevos, n.cambian], [0, 0]);
});

test('respaldo: los registros entran y salen iguales', () => {
  const db = base(recibir([tablero({ 'DIM:BM-3': { d: '2027-01-03', t: 1 } })], reg({ revision: 2, anteriores: [reg()] }), reg({ id: 'z', maquinaId: 'CAM:BK-1' })).checks); db.machines = [{ id: 'BM-1' }]; M.asegurarIds(db);
  const r = M.leerRespaldo(M.crearRespaldo(db, { length: 0, key: () => null, getItem: () => null }, '1.5.0')); assert.ok(r.ok); assert.deepEqual(r.db.pmChecks, db.pmChecks);
});

test('limpiar duplicados: dos folios de la misma máquina y el mismo día siguen siendo dos', () => {
  const fila = (record, id) => ({ id, tipo: 'diario', datos: { _syncVersion: 1, collection: 'pmChecks', record, deleted: false, clientUpdatedAt: T(1) }, actualizado_en: T(1) }), limpio = { puntos: [], fallas: 0, observaciones: '' };
  const r = M.ensayar([fila(M.compactar(reg(limpio)), 'n1'), fila(M.compactar(reg({ ...limpio, id: 'captura-2', folio: 'MTTO-2027-K7-00013' })), 'n2')]);
  assert.equal(r.filas.filter(f => f.collection === 'pmChecks').length, 2);
});

test('pasar a la tabla nueva y dos ventanas: queda la última revisión, sin preguntar', () => {
  const uno = M.compactar(reg()), dos = M.compactar(reg({ revision: 2, minutos: 180 })), id = M.idFijo('preventivo', uno.id), fila = (record, t) => ({ id, datos: { _syncVersion: 1, collection: 'pmChecks', record, deleted: false, clientUpdatedAt: T(t) } });
  const r = M.pasarATablaNueva({ db: base([con(uno, 9)]), nuevas: [{ ...fila(dos, 2), de_antes: [id] }], viejas: [fila(M.compactar(reg({ minutos: 1 })), 1)], ahora: T(20) }); assert.deepEqual([r.db.pmChecks[0].revision, r.choques.length], [2, 0]);
  const mia = base([con({ ...uno, notes: 'mía' }, 9)]); M.juntarVentanas(base([con(uno, 1)]), mia, base([con(dos, 2)])); assert.equal(mia.pmChecks[0].revision, 2); assert.equal(mia.pmChecks.length, 1);
});

// ---------- No son paros ----------
test('recibir preventivos no cambia paros, minutos, MTTR ni disponibilidad', () => {
  const paro = (date, minutes) => ({ date, machine: 'BM-1', type: 'CORRECTIVO', desc: 'balero', minutes });
  Object.assign(M.state, { currentArea: '__ALL__', selectedMachine: '' }); M.state.db.events = [paro('2027-01-05', 60), paro('2027-01-06', 30)];
  const ver = () => { const e = M.eventsInPeriod(null, 'month', true, '2027-01-05'), min = M.downtimeMinutes(e); return [e.length, min, min / e.length, 100 - min / M.periodMinutes('month', '2027-01-05') * 100]; }, antes = ver();
  M.state.db.pmChecks = recibir([], reg(), reg({ id: 'n', estado: 'no_liberada', fecha: '2027-01-06' })).checks;
  assert.deepEqual(ver(), antes); assert.deepEqual(antes.slice(0, 3), [2, 90, 45]);
});

// El archivo que produce Informes de verdad, si ya está en las pruebas.
const ejemplo = await readFile('tests/datos/preventivos-ejemplo.json', 'utf8').catch(() => '');
if (ejemplo) test('archivo producido por Informes: se entiende completo y repetirlo no agrega nada', () => {
  const a = M.leerArchivo(ejemplo), origen = JSON.parse(ejemplo); assert.ok(a.ok, a.error); assert.equal(a.danados, 0); assert.equal(a.registros.length, origen.registros.length);
  const r = M.prever([], a.registros), dos = M.prever(r.checks, a.registros); assert.equal(r.sinMaquina, 0); assert.equal(dos.iguales, a.registros.length); assert.deepEqual(dos.checks, r.checks);
  origen.registros.forEach(x => { const g = r.checks.find(f => f.id === x.id), c = M.completo(g); assert.deepEqual([c.folio, c.revision, c.minutos, c.estado, c.hizo, c.libero, c.fallas, c.piezas.length, c.puntos.length, M.revisionesAnteriores(g).length], [x.folio, x.revision, x.minutos, x.estado, x.hizo, x.libero, x.fallas, x.piezas.length, x.puntos.length, (x.anteriores || []).length]); assert.ok(JSON.stringify(g).length < 1000 || (x.anteriores || []).length, x.folio + ': ' + JSON.stringify(g).length); });
});

console.log(`\n${passed} pruebas de la etapa 4 OK`);
