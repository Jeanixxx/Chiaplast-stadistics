// Pruebas de lógica pura de la etapa 4: el registro único de preventivos (domain/preventivos.js) y lo que lo junta.
import { build } from 'esbuild';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { equipoLigero } from './apoyo/equipo-ligero.mjs';
import { Nube } from './apoyo/navegador.mjs';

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
  const j = M.juntarRegistros(M.sinMarcas(db.pmChecks[0]), subida); assert.equal(j.minutos, 150, 'al sincronizar con la que ya había subido queda la deshecha'); assert.deepEqual([M.revisionesAnteriores(j), j.anteriores.map(x => x.revision)], [[], [2]], 'la deshecha se guarda, pero no se enseña');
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
  const ver = () => { const e = M.eventsInPeriod(null, 'month', true, '2027-01-05'), min = M.downtimeMinutes(e), { mttr, mtbf, disponibilidad } = M.numerosDe(null, 'month', '2027-01-05'); return [e.length, min, min / e.length, mttr, mtbf, disponibilidad]; }, antes = ver();
  M.state.db.pmChecks = recibir([], reg(), reg({ id: 'n', estado: 'no_liberada', fecha: '2027-01-06' })).checks;
  assert.deepEqual(ver(), antes); assert.deepEqual(antes.slice(0, 3), [2, 90, 45]);
});

const baseVacia = () => base([]);

// ---------- Correcciones de la segunda revisión ----------
test('correctivo: se guarda y se ve, pero no cuenta en mes, día ni meses; decide la última revisión', () => {
  const uno = reg(), dos = reg({ revision: 2, tipo: 'correctivo', modificado: T(5) }), tres = reg({ revision: 3, modificado: T(8) });
  const r = recibir(recibir([], uno).checks, { ...dos, anteriores: [uno] }), l = M.preventivos(r.checks);
  assert.deepEqual([numeros(r), hechas(r.checks), mes(r.checks).size, M.delDia(l, '2027-01-05').size, M.mesesConPreventivo(l)], [[0, 1, 0, 0], '', 0, 0, []]);
  assert.deepEqual([l[0].tipo, M.completo(r.checks[0]).tipo, M.revisionesAnteriores(r.checks[0])[0].tipo, M.ultimasEjecuciones(l).filas.length], ['correctivo', 'correctivo', undefined, 1]);
  const otra = recibir(r.checks, { ...tres, anteriores: [uno, dos] }).checks; assert.equal(hechas(otra), 'DIM:BM-1'); assert.deepEqual(M.revisionesAnteriores(otra[0]).map(x => x.tipo), ['correctivo', undefined]);
  assert.ok(!('tipo' in M.completo(M.compactar(reg({ tipo: 'preventivo' })))), 'solo existe si vale «correctivo»');
});

test('máquina desconocida: se guarda y se enseña el nombre que se escribió', () => {
  const r = recibir([], reg({ id: 'a', maquinaId: '', maquina: 'Molino viejo' }), reg({ id: 'b', maquinaId: 'DIM:NUEVA-1', maquina: 'otro' }), reg({ id: 'c', maquinaId: '' }), reg({ id: 'd', maquinaId: '', maquina: 'Molino viejo' }));
  assert.deepEqual([r.sinMaquina, r.desconocidas], [4, ['Molino viejo', 'NUEVA-1', 'Sin nombre']]);
  assert.deepEqual([r.checks[0].machineLabel, M.completo(r.checks[0]).maquina, M.completo(r.checks[0]).maquinaId], ['Molino viejo', 'Molino viejo', '']); assert.equal(hechas(r.checks), '');
});

test('manda el folio de fecha y hora más nueva; en un empate, el modificado más tarde; luego el identificador', () => {
  const quien = (...rs) => mes(recibir([], ...rs).checks).get('DIM:BM-1').registro.id, a = reg({ id: 'a', creado: T(1), modificado: T(9) }), b = reg({ id: 'b', creado: T(5), modificado: T(6) });
  assert.equal(quien(a, b), 'a', 'creado no cuenta'); assert.equal(quien(b, a), 'a');
  assert.equal(quien(a, { ...b, modificado: T(9) }), 'b'); assert.equal(quien({ ...b, modificado: T(9) }, a), 'b'); assert.equal(quien(a, { ...b, hora: '11:00' }), 'b');
});

test('marcas de antes con fecha u hora imposibles: día 1 de ese mes, hora 0, y las demás se ven', () => {
  const de = done => { const e = mes([tablero(done)]); return Object.fromEntries([...e].map(([id, x]) => [id, x.registro.fecha])); };
  assert.deepEqual(de({ 'DIM:BM-1': { d: '2027-01-04', t: 1e17 }, 'DIM:BM-2': { t: 5 }, 'DIM:BM-3': { d: '2026-12-30', t: 5 }, 'DIM:BM-4': { d: '2027-01-99', t: 'x' }, 'DIM:BM-5': { d: '2027-01-09', t: -5 }, 'DIM:BM-6': true }),
    { 'DIM:BM-1': '2027-01-04', 'DIM:BM-2': '2027-01-01', 'DIM:BM-3': '2027-01-01', 'DIM:BM-4': '2027-01-01', 'DIM:BM-5': '2027-01-09', 'DIM:BM-6': '2027-01-01' });
  assert.deepEqual(de({ 'DIM:SELLADORA-2': { d: '2027-01-03', t: 9 }, 'DIM:SELLADORA M2': { d: '2027-01-08', t: 1 } }), { 'DIM:SELLADORA M2': '2027-01-08' }, 'dos casillas de la misma máquina: la fecha más nueva');
  const avisos = console.warn; console.warn = () => {};
  const danado = { id: 'roto', v: 1, get date() { throw new Error('dañado'); } }, viejoRoto = { id: 'u', date: '2027-01-05', machine: 'BM-7', checks: 'no es lista' };
  assert.equal(hechas([danado, viejoRoto, { ...tablero({}), board: null }, tablero({ 'DIM:BM-3': { d: '2027-01-03', t: 5 } }, { quitadas: { 'DIM:BM-4': 1e17 } }), ...recibir([], reg()).checks]), 'DIM:BM-1,DIM:BM-3', 'un registro dañado no tumba a los demás');
  console.warn = avisos;
});

test('una revisión deshecha no regresa, pero una mayor entra normal, en cualquier orden', () => {
  const r1 = M.compactar(reg()), r2 = M.compactar(reg({ revision: 2, minutos: 20, modificado: T(5) })), r3 = M.compactar(reg({ revision: 3, minutos: 30, modificado: T(2) })), j = M.juntarRegistros;
  const queda = M.alDeshacer(r1, j(r1, r2), T(50)); assert.deepEqual(queda.regresos, [{ regresoDe: 2, a: 1, hora: T(50) }]);
  assert.equal(j(queda, r2).minutos, 150); assert.equal(j(queda, r3).minutos, 30, 'la 3 es de antes del Deshacer y aun así entra');
  const otra = { ...r2, recibido: T(55) }, casos = [queda, r2, r3, otra], todos = casos.flatMap((a, i) => casos.flatMap((b, k) => casos.map((c, l) => (new Set([i, k, l]).size === 3 ? [j(j(a, b), c), j(a, j(b, c)), j(j(c, a), b)] : []))));
  todos.filter(t => t.length).forEach(t => assert.equal(new Set(t.map(M.canon)).size, 1, 'el orden no importa'));
  // De la 1 a la 4 de un salto: deshacer esa también deshace la 2 y la 3 que otro equipo traiga después.
  const r4 = M.compactar(reg({ revision: 4, minutos: 40 })), salto = M.alDeshacer(r1, j(r1, r4), T(50)); assert.deepEqual([r2, r3].map(x => j(salto, x).minutos), [150, 150]);
  assert.equal(j(salto, M.compactar(reg({ revision: 5, minutos: 50 }))).minutos, 50);
});

test('deshacer dos correcciones seguidas regresa a la primera, y cada revisión conserva su máquina', () => {
  const db = base(recibir([], reg()).checks); M.asegurarIds(db); M.tomarBase(db); while (M.hayParaDeshacer()) M.olvidarUltimo(db);
  const original = M.canon(M.sinHoras(M.sinMarcas(db.pmChecks[0]))), paso = (...rs) => { db.pmChecks = recibir(db.pmChecks, ...rs).checks; M.anotarCambios(db); };
  paso(reg({ revision: 2, maquinaId: 'DIM:BM-2', minutos: 20 })); paso(reg({ revision: 3, minutos: 30 }));
  assert.deepEqual(M.revisionesAnteriores(db.pmChecks[0]).map(x => [x.revision, x.maquina]), [[2, 'BM-2'], [1, 'BM-1']]);
  const ver = []; while (M.hayParaDeshacer()) { assert.equal(M.deshacerUltimo(db).hechos, 1); M.olvidarUltimo(db); ver.push([M.completo(db.pmChecks[0]).minutos, db.pmChecks[0].machine]); }
  assert.deepEqual(ver, [[20, 'BM-2'], [150, 'BM-1']]); assert.equal(M.canon(M.sinHoras(M.sinMarcas(db.pmChecks[0]))), original);
});

test('quitar lo que se capturó aquí, también un chequeo de antes; un folio no', () => {
  const mio = M.compactar(M.nuevoRegistro({ id: 'm', maquinaId: 'DIM:BM-1', fecha: '2027-01-05', hizo: 'Técnico 1' }, T(1))), viejo = { id: 'u1', date: '2027-01-06', machine: 'BM-2', area: 'Dim', technician: 'Técnico 1', checks: [{ zone: 'Z', item: 'a', v: 'OK' }], completed: 1, fails: 0, total: 1, notes: 'n', createdAt: T(2), _supabaseId: 'nube-1' };
  const checks = [mio, viejo, ...recibir([], reg({ maquinaId: 'DIM:BM-3' })).checks], l = M.preventivos(checks); assert.deepEqual(l.map(r => [r.maquina, M.sePuedeQuitar(r)]), [['BM-1', true], ['BM-3', false], ['BM-2', true]]);
  const sin = l.filter(M.sePuedeQuitar).reduce((c, r) => M.quitar(c, r, undefined, T(9)), checks);
  assert.equal(hechas(sin), 'DIM:BM-3'); assert.equal(sin.length, 3); assert.deepEqual([sin[1].id, sin[1]._supabaseId, sin[1].baja, sin[1].technician], ['u1', 'nube-1', true, 'Técnico 1'], 'queda en su lugar, con lo que decía');
});

test('últimas ejecuciones: 100 folios y capturas; las marcas a mano y las actividades no los sacan', () => {
  const mano = Array.from({ length: 101 }, (_, i) => M.compactar(M.aMano(M.PM_ITEMS[i].id, '2027-01-20', T(1)))), act = Array.from({ length: 120 }, (_, i) => M.compactar(M.nuevoRegistro({ id: 'p' + i, maquinaId: 'DIM:BM-1', fecha: '2027-01-19', alcance: 'actividad', actividad: 'x' }, T(1))));
  const folios = recibir([], ...Array.from({ length: 130 }, (_, i) => reg({ id: 'f' + i, fecha: '2026-12-' + String(1 + i % 28).padStart(2, '0') }))).checks, u = M.ultimasEjecuciones(M.preventivos([...mano, ...act, ...folios]));
  assert.deepEqual([u.filas.filter(r => r.folio).length, u.filas.filter(r => r.alcance).length, u.filas.filter(r => r.origen === 'mano').length, u.total], [100, 100, 0, 250]); assert.equal(u.filas[100].fecha, '2026-12-28');
});

test('cuántos van en el mes: de toda la planta, de un área o de una máquina por su identificador', () => {
  const l = M.preventivos(recibir([], reg(), reg({ id: 'b', maquinaId: 'CAM:BK-1' }), reg({ id: 'c', maquinaId: 'DIM:BM-2', estado: 'no_liberada' })).checks), lista = M.MACHINE_DB.map(m => (m.id === 'DIM:BM-1' ? { ...m, code: 'BM-1A' } : m)), de = q => Object.values(M.cuantasDelMes(l, '2027-01', { maquinas: lista, ...q }));
  const dim = M.MACHINE_DB.filter(m => m.area === 'Dim' && !m.fuera).length;
  assert.deepEqual([de(), de({ area: 'Dim' }), de({ area: 'Dim', code: 'BM-1A' }), de({ code: 'BM-2' }), de({ code: 'NO ESTÁ' })], [[101, 2, 1], [dim, 1, 1], [1, 1, 0], [1, 0, 1], [0, 0, 0]]);
});

/** Equipos sin pantalla con la misma nube; reloj.t se mueve a mano. */
const juntos = async n => { const nube = new Nube(), reloj = { t: Date.UTC(2027, 0, 10, 12) }, equipos = []; for (let i = 0; i < n; i++) equipos.push(await equipoLigero(nube, () => reloj.t, baseVacia())); return { nube, reloj, equipos }; };
const traerEn = (e, ...rs) => { e.App.state.db.pmChecks = e.App.prever(e.App.state.db.pmChecks, e.App.leerArchivo(archivo(rs)).registros).checks; assert.ok(e.App.save()); };
const cuales = (...es) => es.map(e => e.checks().map(f => f.id).sort().join());
const casoNube = async (nombre, n, hacer) => { const c = await juntos(n), fallas = []; await hacer(c, (a, b, m) => { try { assert.deepEqual(a, b, m); } catch (error) { fallas.push(error); } }); test(nombre, () => { if (fallas.length) throw fallas[0]; }); };

await casoNube('deshacer sin haber subido no borra lo que otro equipo trajo del mismo archivo', 2, async ({ nube, reloj, equipos: [a, b] }, igual) => {
  traerEn(b, reg(), reg({ id: 'otro' })); await b.sincronizar(); reloj.t += 1000;
  traerEn(a, reg(), reg({ id: 'otro' })); reloj.t += 1000; a.App.undoLastChange(); igual(cuales(a), ['']);
  await a.sincronizar(); igual([nube.de('pmChecks').length, nube.de('pmChecks', true).length], [2, 0], 'no se subió ningún borrado'); await b.sincronizar();
  igual(cuales(a, b), ['captura-1,otro', 'captura-1,otro'], 'en el que deshizo regresa');
});
await casoNube('deshacer lo que la nube nunca tuvo no deja borrado: el otro equipo, que lo trajo antes, lo sube después', 2, async ({ nube, reloj, equipos: [a, b] }, igual) => {
  traerEn(b, reg()); reloj.t += 1000; traerEn(a, reg()); reloj.t += 1000; a.App.undoLastChange(); await a.sincronizar();
  igual([nube.de('pmChecks', true).length, JSON.parse(a.memoria.get('SL_SUPABASE_PENDING_DELETIONS_V1') || '[]').length], [0, 0]);
  await b.sincronizar(); await a.sincronizar(); igual(cuales(a, b), ['captura-1', 'captura-1']);
});
await casoNube('deshacer lo que este equipo sí subió se quita en los que solo lo recibieron; el que lo trajo por su cuenta lo conserva', 3, async ({ nube, reloj, equipos: [a, b, c] }, igual) => {
  traerEn(a, reg()); await a.sincronizar(); await b.sincronizar(); reloj.t += 1000; a.App.undoLastChange(); await a.sincronizar(); await b.sincronizar(); igual([...cuales(a, b), nube.de('pmChecks').length], ['', '', 0]);
  reloj.t += 1000; traerEn(c, reg({ id: 'otro' })); reloj.t += 1000; traerEn(a, reg({ id: 'otro' })); await a.sincronizar(); await b.sincronizar(); reloj.t += 1000; a.App.undoLastChange(); await a.sincronizar();
  for (const e of [c, a, b]) await e.sincronizar(); igual(cuales(a, b, c), ['otro', 'otro', 'otro']);
});
await casoNube('corregir y deshacer dos veces sin red: el borrado vale, porque la nube tiene justo lo que este equipo subió', 2, async ({ nube, reloj, equipos: [a, b] }, igual) => {
  traerEn(a, reg()); await a.sincronizar(); await b.sincronizar(); reloj.t += 1000; traerEn(a, reg({ revision: 2, modificado: T(5) })); reloj.t += 1000; a.App.undoLastChange(); reloj.t += 1000; a.App.undoLastChange();
  await a.sincronizar(); await b.sincronizar(); igual([...cuales(a, b), nube.de('pmChecks').length], ['', '', 0]);
});
await casoNube('deshacer una revisión sin red no tapa la siguiente, que otro equipo ya subió', 2, async ({ reloj, equipos: [a, b] }, igual) => {
  const r1 = reg({ estado: 'no_liberada' }), r2 = reg({ revision: 2, estado: 'no_liberada', modificado: T(5) }), r3 = reg({ revision: 3, modificado: T(8) });
  traerEn(a, r1); await a.sincronizar(); await b.sincronizar(); reloj.t += 1000; traerEn(b, { ...r3, anteriores: [r1, r2] }); await b.sincronizar(); reloj.t += 1000; traerEn(a, { ...r2, anteriores: [r1] }); reloj.t += 1000; a.App.undoLastChange();
  for (const e of [a, b, a]) await e.sincronizar(); igual([a, b].map(e => [e.checks()[0].revision, hechas(e.checks()), M.revisionesAnteriores(e.checks()[0]).length]), [[3, 'DIM:BM-1', 2], [3, 'DIM:BM-1', 2]]);
});

// ---------- Tres equipos al azar, con Deshacer ----------
/** Una ronda: pasos al azar en tres equipos, a veces sin red. Devuelve qué se perdió y si terminaron distintos. */
async function ronda(semilla) {
  let s = semilla * 7919 + 1, ahora = Date.UTC(2027, 0, 10, 12); const azar = n => (s = (s * 48271) % 2147483647) % n;
  const nube = new Nube(), ids = ['x', 'y', 'z'], equipos = [];
  for (let i = 0; i < 3; i++) { const salto = (azar(3) - 1) * 300000; equipos.push({ ...await equipoLigero(nube, () => ahora + salto, baseVacia()), pila: [], hechos: [] }); }
  const rev = (id, r) => reg({ id, folio: 'F-' + id, maquinaId: 'DIM:BM-' + (1 + ids.indexOf(id)), revision: r, minutos: r * 10, estado: r % 2 ? 'liberada' : 'no_liberada', modificado: T(r * 5), ...(r === 3 ? { tipo: 'correctivo' } : {}) });
  const ver = e => new Map(e.checks().map(f => [f.id, f])), dice = f => M.canon(M.sinHoras(M.sinMarcas(f || {})));
  /** Cambia la base de un equipo y anota qué registros quedaron distintos: [{ id, revision }]. */
  const guardar = (e, checks) => {
    const antes = ver(e); e.App.state.db.pmChecks = checks; assert.ok(e.App.save());
    const cambio = [...ver(e)].filter(([id, f]) => dice(f) !== dice(antes.get(id))).map(([id, f]) => ({ id, revision: f.revision || 1, nuevo: !antes.has(id) }));
    if (cambio.length) { e.pila.push(cambio); e.hechos.push(...cambio); }
  };
  const pasos = {
    traer: e => { const r = 1 + azar(3), id = ids[azar(3)], top = rev(id, r), suyas = azar(4) ? Array.from({ length: r - 1 }, (_, i) => rev(id, i + 1)) : []; guardar(e, e.App.prever(e.App.state.db.pmChecks, e.App.leerArchivo(archivo([{ ...top, anteriores: suyas }])).registros).checks); },
    marcar: e => guardar(e, e.App.poner(e.App.state.db.pmChecks, e.App.aMano('CAM:BK-' + (1 + azar(2)), '2027-01-10'))),
    quitar: e => { const m = e.App.preventivos(e.App.state.db.pmChecks).find(r => r.origen === 'mano'); if (m) guardar(e, e.App.quitar(e.App.state.db.pmChecks, m)); },
    deshacer: e => {
      if (!e.pila.length) return;
      e.App.undoLastChange(); const queda = ver(e);
      // Lo que se deshizo ya no es de este equipo; lo que otro cambió después se quedó como estaba.
      e.pila.pop().forEach(c => { const f = queda.get(c.id); if (!f || (f.revision || 1) < c.revision || (!c.nuevo && c.id.startsWith('mano:'))) e.hechos.splice(e.hechos.indexOf(c), 1); });
    },
    sincronizar: async e => { nube.sinSubida = azar(5) === 0; await e.sincronizar(); nube.sinSubida = false; },
  };
  const orden = ['traer', 'traer', 'traer', 'deshacer', 'deshacer', 'sincronizar', 'sincronizar', 'marcar', 'quitar'];
  for (let i = 0; i < 24; i++) { ahora += 1 + azar(4000); await pasos[orden[azar(orden.length)]](equipos[azar(3)]); }
  for (let v = 0; v < 4; v++) for (const e of equipos) { ahora += 1000; assert.ok(await e.sincronizar()); }
  const enNube = M.canon(nube.de('pmChecks').map(f => f.datos.record).sort((a, b) => (a.id < b.id ? -1 : 1))), igual = e => M.canon(e.checks().map(M.sinMarcas).sort((a, b) => (a.id < b.id ? -1 : 1))) === enNube;
  const perdidas = equipos.flatMap(e => e.hechos.filter(c => { const f = ver(e).get(c.id); return !f || ![f, ...(f.anteriores || [])].some(x => (x.revision || 1) === c.revision); }));
  nube.envios.length = 0; for (const e of equipos) await e.sincronizar();
  return { perdidas: perdidas.length, distintos: equipos.filter(e => !igual(e)).length, deMas: nube.envios.length, semilla };
}
{
  const inicio = Date.now(), total = { perdidas: 0, distintos: 0, deMas: 0 }; let rondas = 0, mala = '';
  while (rondas < 90 && Date.now() - inicio < 12000) { const r = await ronda(++rondas); Object.keys(total).forEach(k => { total[k] += r[k]; }); if (!mala && r.perdidas + r.distintos + r.deMas) mala = JSON.stringify(r); }
  test(`tres equipos al azar con Deshacer, sin red a ratos: ${rondas} rondas, ${total.perdidas} revisiones perdidas, ${total.distintos} equipos distintos, ${total.deMas} envíos de más`, () => { assert.deepEqual(total, { perdidas: 0, distintos: 0, deMas: 0 }, mala); assert.ok(rondas >= 10); });
}

// El archivo que produce Informes de verdad, si ya está en las pruebas.
const ejemplo = await readFile('tests/datos/preventivos-ejemplo.json', 'utf8').catch(() => '');
if (ejemplo) test('archivo producido por Informes: se entiende completo y repetirlo no agrega nada', () => {
  const a = M.leerArchivo(ejemplo), origen = JSON.parse(ejemplo); assert.ok(a.ok, a.error); assert.equal(a.danados, 0); assert.equal(a.registros.length, origen.registros.length);
  const r = M.prever([], a.registros), dos = M.prever(r.checks, a.registros); assert.equal(r.sinMaquina, origen.registros.filter(x => !x.maquinaId).length); assert.deepEqual(r.desconocidas, [...new Set(origen.registros.filter(x => !x.maquinaId).map(x => x.maquina))]); assert.equal(dos.iguales, a.registros.length); assert.deepEqual(dos.checks, r.checks);
  origen.registros.forEach(x => { const g = r.checks.find(f => f.id === x.id), c = M.completo(g); assert.deepEqual([c.tipo, M.revisionesAnteriores(g).map(y => y.tipo)], [x.tipo, x.anteriores.map(y => y.tipo)]); assert.deepEqual([c.folio, c.revision, c.minutos, c.estado, c.hizo, c.libero, c.fallas, c.piezas.length, c.puntos.length, M.revisionesAnteriores(g).length], [x.folio, x.revision, x.minutos, x.estado, x.hizo, x.libero, x.fallas, x.piezas.length, x.puntos.length, (x.anteriores || []).length]); assert.ok(JSON.stringify(g).length < 1000 || (x.anteriores || []).length, x.folio + ': ' + JSON.stringify(g).length); });
});

console.log(`\n${passed} pruebas de la etapa 4 OK`);
