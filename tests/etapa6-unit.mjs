// Pruebas de lógica pura de la etapa 6: lo que mandan las tablets de Informes por el buzón de la nube. Nube falsa; no se conecta a nada.
import { build } from 'esbuild';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { equipoLigero } from './apoyo/equipo-ligero.mjs';
import { Nube } from './apoyo/navegador.mjs';

const dir = await mkdtemp(join(tmpdir(), 'chiaplast-etapa6-')), entrada = join(dir, 'entrada.js'), out = join(dir, 'modulos.mjs');
const modulos = ['domain/preventivos.js', 'domain/tablets.js', 'data/buzon.js', 'data/ventanas.js', 'data/juntar.js', 'data/respaldo.js', 'sync/buzon.js'];
await writeFile(entrada, modulos.map(m => `export * from ${JSON.stringify(resolve('src', m))};`).join('\n') + `\nexport { canon, sinMarcas } from ${JSON.stringify(resolve('src/data/registros.js'))};\nexport { revisarNube, sha256 } from ${JSON.stringify(resolve('src/sync/nube-prueba.js'))};\nexport { MACHINE_DB } from ${JSON.stringify(resolve('src/domain/catalogo.js'))};\nexport { idFijo } from ${JSON.stringify(resolve('src/domain/uuid.js'))};`);
await writeFile(join(dir, 'nada.js'), 'export default class{}\nexport class jsPDF{}\nexport const createClient=null;');
await build({ entryPoints: [entrada], bundle: true, format: 'esm', outfile: out, logLevel: 'silent', alias: Object.fromEntries(['chart.js/auto', 'jspdf', '@supabase/supabase-js'].map(k => [k, join(dir, 'nada.js')])) });
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.document = { getElementById: () => null };
const M = await import(out);
console.warn = () => {}; // los renglones dañados se anotan en la consola

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('ok   ' + name); };
const T = n => new Date(Date.UTC(2027, 0, 5, 12, 0, n)).toISOString();
/** Un preventivo como lo manda Informes y su renglón del buzón. */
const reg = (mas = {}) => ({
  v: 1, id: 'captura-1', folio: 'MTTO-2027-K7-00012', revision: 1, maquinaId: 'DIM:BM-1', fecha: '2027-01-05', hora: '10:40', inicio: null, fin: null, minutos: 150, estado: 'liberada', resultado: 'Bien', ccm: 'Aprobado', hizo: 'Técnico 1', libero: '',
  puntos: [], mediciones: [], pruebas: [], grasera: null, hz: null, fallas: 0, piezas: [], observaciones: '', comentarios: '', firmas: {}, fotos: 0, origen: 'informes', creado: T(0), modificado: T(0), baja: false, ...mas,
});
const ren = (mas = {}, suyo = {}) => { const r = reg(mas); return { llave: ['preventivo', r.id, r.revision, r.modificado].join('|'), clase: 'preventivo', fecha: r.fecha, registro: r, ...suyo }; };
const numerar = (...rs) => rs.map((r, i) => ({ orden: i + 1, recibido_en: T(100 + i), ...r }));
const VACIO = { nube: 'n', hasta: 0, danados: [], deshechos: [] };
const juntar = (checks, filas, mas = {}) => M.juntarBuzon({ checks, buzon: VACIO, filas, ...mas });
const baseVacia = () => ({ machines: [], events: [], workOrders: [], history: [], listaUnica: 1, catalogo: [], pmChecks: [] });
const archivo = (...registros) => JSON.stringify({ formato: 'chiaplast-preventivos', v: 1, creado: T(9), equipo: 'K7', total: registros.length, registros });

// ---------- Juntar ----------
test('entra completo, y volver a leer lo mismo no cambia nada', () => {
  const filas = numerar(ren(), ren({ id: 'mano:2027-01-05:CAM:BK-1', folio: '', maquinaId: 'CAM:BK-1', origen: 'mano', minutos: null })), a = juntar([], filas), b = juntar(a.checks, filas, { buzon: a.buzon });
  assert.deepEqual([a.tocados.length, a.buzon.hasta, a.buzon.danados.length], [2, 2, 0]);
  assert.deepEqual([M.completo(a.checks[0]).minutos, a.checks[0]._supabaseId, a.checks[0]._cloudUpdatedAt], [150, M.idFijo('preventivo', 'captura-1'), T(100)], 'el identificador y la hora salen de la nube, no de este equipo');
  assert.deepEqual([b.tocados, M.canon(b.checks), M.canon(b.buzon)], [[], M.canon(a.checks), M.canon(a.buzon)]);
});
test('una corrección deja la revisión 2 y conserva la 1, en cualquier orden y en cualquier vuelta', () => {
  const r1 = ren(), r2 = ren({ revision: 2, minutos: 20, modificado: T(5) }), ver = f => [f.revision, M.completo(f).minutos, M.revisionesAnteriores(f).map(x => [x.revision, x.minutos])], bien = [2, 20, [[1, 150]]];
  const [a, b] = numerar(r1, r2);
  assert.deepEqual(ver(juntar([], [a, b]).checks[0]), bien);
  for (const [x, y] of [[a, b], [b, a]]) assert.deepEqual(ver(juntar(juntar([], [x]).checks, [y]).checks[0]), bien);
});
test('uno dañado se cuenta y no detiene a los demás; deja de avisarse cuando llega esa revisión o una mayor', () => {
  const filas = numerar(ren({ id: 'a' }), ren({ id: 'b', folio: 'F-B', fecha: '2027-02-31' }), { llave: 'preventivo|c|1|x', registro: null }, ren({ id: 'd', puntos: 'x' }), ren({ id: 'e' })), a = juntar([], filas);
  assert.deepEqual([a.ids, a.buzon.hasta, a.buzon.danados.map(d => [d[0], d[2]])], [['a', 'e'], 5, [[2, 'F-B'], [3, ''], [4, 'MTTO-2027-K7-00012']]]);
  const b = juntar(a.checks, [...filas.slice(1), { ...ren({ id: 'b', revision: 2, modificado: T(8) }), orden: 6, recibido_en: T(200) }], { buzon: a.buzon });
  assert.deepEqual([b.buzon.danados.map(d => d[0]), b.buzon.hasta], [[3, 4], 6], 'repetir no lo cuenta dos veces');
});
test('uno de formato más nuevo no se pasa: los que siguen entran y al actualizar se vuelve a leer desde ahí', () => {
  const filas = numerar(ren({ id: 'a' }), ren({ id: 'b', v: 2 }), ren({ id: 'c' })), a = juntar([], filas);
  assert.deepEqual([a.ids, a.nuevos, a.buzon.hasta, a.buzon.danados], [['a', 'c'], 1, 1, []]);
  assert.equal(juntar([], [{ ...ren({ v: 2 }), orden: 9 }], { buzon: { ...VACIO, hasta: 20 } }).buzon.hasta, 0);
});
test('lo que aquí se deshizo no regresa solo; una revisión mayor sí, y por el archivo también', () => {
  const r1 = M.compactar(reg()), r2 = ren({ revision: 2, minutos: 20, modificado: T(5) }), r3 = ren({ revision: 3, minutos: 30, modificado: T(9) });
  const deshecha = M.alDeshacer(r1, M.juntarRegistros(r1, M.compactar(r2.registro)), T(50)), a = juntar([deshecha], numerar(ren(), r2));
  assert.equal(M.completo(a.checks[0]).minutos, 150, 'la revisión deshecha sigue sin valer');
  assert.equal(M.completo(M.prever([deshecha], M.leerArchivo(archivo(r2.registro)).registros).checks[0]).minutos, 20, 'a propósito sí');
  assert.equal(M.completo(juntar([deshecha], numerar(r2, r3)).checks[0]).minutos, 30);
  const sin = { buzon: { ...VACIO, deshechos: [['captura-1', 2, T(60)]] } }, b = juntar([], numerar(ren(), r2), sin);
  assert.deepEqual([b.checks, b.buzon.omitidos.length, b.buzon.hasta], [[], 1, 2], 'quitado completo: no regresa ninguna');
  assert.equal(juntar([], numerar(ren(), r2, r3), sin).checks[0].revision, 3);
  // Se sigue diciendo aunque ya no venga en el tramo que se relee, y deja de decirse cuando entra.
  const c = juntar([], [{ ...ren({ id: 'otro' }), orden: 900, recibido_en: T(300) }], { buzon: b.buzon });
  assert.deepEqual([c.buzon.omitidos, juntar(c.checks, numerar(r3), { buzon: c.buzon }).buzon.omitidos], [['captura-1'], []]);
});
test('una revisión o una hora imposibles cuentan como dañadas, y lo dañado no crece sin fin', () => {
  const a = juntar([], numerar(ren({ id: 'a', revision: 9007199254740991 }), ren({ id: 'b', modificado: '+275760-09-13T00:00:00.000Z' }), ren({ id: 'c' })));
  assert.deepEqual([a.ids, a.buzon.danados.length], [['c'], 2]);
  assert.equal(juntar([], Array.from({ length: 900 }, (_, i) => ({ orden: i + 1, llave: 'x', registro: null }))).buzon.danados.length, 200);
});
test('lo mismo con el borrado que otro equipo dejó en la nube; una marca puesta después sí entra', () => {
  const id = M.idFijo('preventivo', 'captura-1'), borrados = (hora, revision) => ({ borrados: new Map([[id, { hora, revision }]]), horas: new Map([[id, hora]]) });
  assert.equal(juntar([], numerar(ren()), borrados(T(50), 1)).checks.length, 0);
  assert.equal(juntar([], numerar(ren()), borrados(T(50))).checks.length, 0, 'borrado con una versión anterior, sin revisión');
  const a = juntar([], numerar(ren({ revision: 2, modificado: T(5) })), borrados(T(500), 1)).checks[0];
  assert.deepEqual([a.revision, Date.parse(a._cloudUpdatedAt) > Date.parse(T(500))], [2, true], 'y va después del borrado, o los demás equipos lo quitarían');
  const marca = m => ren({ id: 'mano:2027-01-05:CAM:BK-1', folio: '', maquinaId: 'CAM:BK-1', origen: 'mano', modificado: m }), sin = { buzon: { ...VACIO, deshechos: [['mano:2027-01-05:CAM:BK-1', 1, T(50)]] } };
  assert.deepEqual([juntar([], numerar(marca(T(5))), sin).checks.length, juntar([], numerar(marca(T(70))), sin).checks.length], [0, 1]);
});

// ---------- El avance ----------
test('el avance es de una nube y de un equipo: no se junta con el de un respaldo, y de dos ventanas queda el menor', () => {
  const db = { ...baseVacia(), buzon: { nube: 'n', hasta: 40, danados: [], deshechos: [['x', 1, T(1)]] } };
  assert.deepEqual([M.avanceDe(db, 'n').hasta, M.avanceDe(db, 'otra').hasta, M.avanceDe(db, 'otra').deshechos.length, M.avanceDe({ buzon: { nube: 'n', hasta: 'x', deshechos: 3 } }, 'n').hasta], [40, 0, 1, 0]);
  const memoria = { length: 0, key: () => null, getItem: () => null }, texto = M.crearRespaldo(db, memoria, '1.7.0'), leido = M.leerRespaldo(texto);
  assert.ok(leido.ok && leido.completo); assert.deepEqual(leido.db.buzon, db.buzon, 'restaurar regresa también el avance'); assert.ok(!('buzon' in leido.conteo));
  const junta = aqui => JSON.parse(new Map(M.planDeJuntar(memoria, aqui, M.leerRespaldo(texto), { fabrica: M.MACHINE_DB }).plan).get(M.CLAVE_DB)).buzon;
  assert.equal(junta(baseVacia()), undefined); assert.equal(junta({ ...baseVacia(), buzon: { ...VACIO, hasta: 7 } }).hasta, 7);
  const fila = id => ({ ...M.compactar(reg({ id })), _supabaseId: M.idFijo('preventivo', id), _cloudUpdatedAt: T(1) }), B = { ...baseVacia(), buzon: { ...VACIO, hasta: 5 } };
  const mia = { ...baseVacia(), pmChecks: [fila('a')], buzon: { ...VACIO, hasta: 6, deshechos: [['y', 1, T(1)]] } }, suya = { ...baseVacia(), pmChecks: [fila('b')], buzon: { ...VACIO, hasta: 9, deshechos: [['x', 1, T(1)]] } };
  M.juntarVentanas(B, mia, suya); assert.deepEqual([mia.pmChecks.map(f => f.id).sort(), mia.buzon.hasta, mia.buzon.deshechos.map(d => d[0]).sort()], [['a', 'b'], 6, ['x', 'y']]);
});

// ---------- Qué se dice de cada tablet y de un día ----------
test('hace cuánto y cómo va una tablet', () => {
  const ahora = new Date(2027, 0, 15, 18, 30), hace = (...a) => M.cuandoFue(new Date(...a), ahora);
  assert.deepEqual([hace(2027, 0, 15, 18, 26), hace(2027, 0, 15, 9, 5), hace(2027, 0, 14, 18, 12), hace(2027, 0, 3, 0, 1), hace(2026, 11, 28, 12, 0), hace(2027, 0, 15, 19, 0), M.cuandoFue('x', ahora)], ['hace 4 min', 'hoy 9:05 a. m.', 'ayer 6:12 p. m.', '3 ene 12:01 a. m.', '28 dic 2026 12:00 p. m.', 'hace un momento', '']);
  const va = mas => { const v = M.comoVa({ activa: true, pendientes: 0, visto_en: new Date(2027, 0, 15, 18, 20).toISOString(), ...mas }, ahora); return [v.clase, v.estado]; };
  assert.deepEqual([va(), va({ pendientes: 3 }), va({ visto_en: new Date(2027, 0, 14, 18, 0).toISOString(), pendientes: 2 }), va({ visto_en: null }), va({ activa: false, pendientes: 3 })], [['b-ok', 'Al corriente'], ['b-warn', 'Faltan 3 por enviar'], ['b-warn', 'Más de un día sin señal'], ['b-warn', 'Sin conectar'], ['b-gris', 'Desactivada']]);
});
test('un día de recorridos: por área, con falla primero; lo dañado y lo más nuevo se cuentan', () => {
  const r = (n, mas = {}) => ({ orden: n, registro: { v: 1, folio: 'L-1', maquinaId: 'DIM:BM-' + n, maquina: 'X', area: 'DIM', hora: '08:0' + n, fallas: 0, filas: [], ...mas } });
  const d = M.acomodarDia([r(2), r(1), r(3, { fallas: 2 }), r(4, { maquinaId: 'CAM:BK-1', folio: 'L-2' }), r(5, { maquinaId: '', maquina: '', filas: 'x' }), { orden: 6, registro: 'x' }, r(7, { v: 2 }), r(8, { maquinaId: 'RARA:1', maquina: 'Otra', area: 'Taller' })], M.MACHINE_DB, ['Cam', 'Dim']);
  assert.deepEqual([d.areas.map(a => [a.area, a.recorridos.map(x => x.maquina)]), d.maquinas, d.conFalla, d.folios, d.danados, d.nuevos], [[['CAM', ['BK-1']], ['DIM', ['BM-3', 'BM-1', 'BM-2']], ['Taller', ['Otra']]], 5, 1, 2, 2, 1]);
});

// ---------- Nube de prueba ----------
const TRABAJO = (await readFile('src/sync/supabase-sync.js', 'utf8')).match(/'(https:\/\/[a-z0-9]{20}\.supabase\.co)'/)[1];
test('la versión de prueba no acepta la nube de trabajo, ni direcciones raras, ni claves secretas', () => {
  ['', 'abc', 'ñandú', 'x'.repeat(200)].forEach(t => assert.equal(M.sha256(t), createHash('sha256').update(t).digest('hex')));
  const no = (url, clave = 'sb_publishable_x') => { const r = M.revisarNube(url, clave); assert.equal(r.ok, false, url); return r.error; };
  [TRABAJO, TRABAJO + '/', ' ' + TRABAJO.toUpperCase() + ' '].forEach(u => assert.match(no(u), /nube de trabajo/));
  const otra = 'https://' + 'a1'.repeat(10) + '.supabase.co';
  ['', 'http://' + 'a1'.repeat(10) + '.supabase.co', otra + '.evil.com', otra + '/x', 'https://localhost:54321', 'http://localhost', TRABAJO + '@localhost:1'].forEach(u => no(u));
  assert.match(no(otra, ''), /Falta la clave/); assert.match(no(otra, 'sb_secret_x'), /secreta/); assert.match(no(otra, 'a.' + Buffer.from('{"role":"service_role"}').toString('base64url') + '.c'), /secreta/);
  assert.deepEqual(M.revisarNube(' ' + otra + '/ ', ' k '), { ok: true, url: otra, clave: 'k' }); assert.ok(M.revisarNube('http://localhost:54321', 'k').ok);
});

const contesta = r => M.esCuentaDeTablet({ rpc: async () => r }), respuestas = [await contesta({ data: true }), await contesta({ data: false }), await contesta({ error: { code: 'PGRST202', message: 'no' } }), await contesta({ error: { message: 'Failed to fetch' } }), await contesta({ error: { code: 'XX000', message: 'algo' } })];
test('de quién es la cuenta: sin esa función no es de tablet; sin red no se sabe', () => assert.deepEqual(respuestas, [true, false, false, null, undefined]));

// ---------- Equipos completos con la misma nube ----------
const caso = async (nombre, hacer) => { const fallas = []; await hacer((a, b, m) => { try { assert.deepEqual(a === undefined ? a : JSON.parse(JSON.stringify(a)), b === undefined ? b : JSON.parse(JSON.stringify(b)), m); } catch (error) { fallas.push(error); } }); test(nombre, () => { if (fallas.length) throw fallas[0]; }); };
const reloj = { t: Date.UTC(2027, 0, 10, 12) }, conBuzon = () => Object.assign(new Nube(), { buzon: [] }), nuevo = (nube, mas) => equipoLigero(nube, () => reloj.t, baseVacia(), mas);
const ver = e => e.checks().map(f => f.id + ':' + (f.revision || 1)).sort().join(), guardada = e => JSON.parse(e.memoria.get('SL_CMMS_DB_v2')), enTabla = nube => nube.de('pmChecks').map(f => M.canon(f.datos.record)).sort().join();
const traer = (e, ...rs) => { e.App.state.db.pmChecks = e.App.prever(e.App.state.db.pmChecks, e.App.leerArchivo(archivo(...rs)).registros).checks; assert.ok(e.App.save()); };

await caso('llega solo, sube a la tabla de siempre y un equipo que no conoce el buzón también lo recibe', async igual => {
  const nube = conBuzon(), a = await nuevo(nube), viejo = await nuevo(nube, { conBuzon: false }); nube.dejar(ren(), ren({ id: 'b', maquinaId: 'DIM:BM-2' }));
  igual([await a.sincronizar(), await viejo.sincronizar()], [true, true]); igual([ver(a), ver(viejo)], ['b:1,captura-1:1', 'b:1,captura-1:1']);
  igual([guardada(a).pmChecks.length, guardada(a).buzon.hasta, guardada(viejo).buzon], [2, 2, undefined], 'los preventivos y el avance quedan en el mismo guardado');
  igual(JSON.stringify([...nube.filas.values()]).includes('hasta'), false, 'el avance no viaja');
  nube.envios.length = 0; for (const e of [a, viejo, a]) await e.sincronizar(); igual(nube.envios.length, 0, 'y nadie vuelve a subir nada');
});
await caso('dos equipos que leen el mismo buzón a la vez quedan iguales y dejan de subir', async igual => {
  const nube = conBuzon(), a = await nuevo(nube), b = await nuevo(nube);
  nube.dejar(ren(), ren({ id: 'b' })); await Promise.all([a.sincronizar(), b.sincronizar()]);
  nube.dejar(ren({ revision: 2, modificado: T(5), minutos: 20 })); reloj.t += 60000; await Promise.all([a.sincronizar(), b.sincronizar()]); await a.sincronizar(); await b.sincronizar();
  igual([ver(a), M.canon(a.checks().map(M.sinMarcas)) === M.canon(b.checks().map(M.sinMarcas))], ['b:1,captura-1:2', true]);
  nube.envios.length = 0; const antes = enTabla(nube); for (let i = 0; i < 3; i++) await Promise.all([a.sincronizar(), b.sincronizar()]); igual([nube.envios.length, enTabla(nube) === antes], [0, true]);
});
await caso('un renglón que se confirmó tarde, con número menor, también llega', async igual => {
  const nube = conBuzon(), a = await nuevo(nube); nube.dejar(ren({ id: 'a' }, { orden: 500 }), ren({ id: 'b' }, { orden: 502 })); await a.sincronizar(); igual(ver(a), 'a:1,b:1');
  nube.dejar(ren({ id: 'tarde' }, { orden: 501 }), ren({ id: 'muy-tarde' }, { orden: 210 })); await a.sincronizar(); igual([ver(a), guardada(a).buzon.hasta], ['a:1,b:1,muy-tarde:1,tarde:1', 502]);
});
await caso('cada vuelta lee solo el tramo que pudo cambiar, no todo el buzón', async igual => {
  const pedidos = [], nube = { from: () => { const q = { select: () => q, eq: () => q, order: () => q, gt: (_c, n) => { pedidos.push(n); q.n = n; return q; }, limit: async () => ({ data: [{ orden: 900 }, { orden: 1000 }].filter(f => f.orden > q.n) }) }; return q; } };
  const r = await M.leerPreventivos(nube, 1000); igual([pedidos, r.estado, r.filas.length, r.todo], [[700, 1000], 'ok', 2, false]);
  pedidos.length = 0; igual([(await M.leerPreventivos(nube, 100)).todo, pedidos[0]], [true, 0]);
});
await caso('más renglones que el tope de la nube: se leen todos', async igual => {
  const nube = conBuzon(), a = await nuevo(nube); nube.tope = 7; nube.dejar(...Array.from({ length: 30 }, (_, i) => ren({ id: 'p' + i }))); await a.sincronizar(); igual([a.checks().length, guardada(a).buzon.hasta], [30, 30]);
});
await caso('si el buzón es otro (se volvió a crear), se lee desde el principio', async igual => {
  const nube = conBuzon(), a = await nuevo(nube); nube.dejar(ren({ id: 'a' }, { orden: 900 })); await a.sincronizar();
  nube.buzon = []; nube.dejar(ren({ id: 'b' })); await a.sincronizar(); igual([ver(a), guardada(a).buzon.hasta], ['a:1,b:1', 1]);
});
await caso('Deshacer no quita lo recibido, ni se ofrece por eso', async igual => {
  const nube = conBuzon(), a = await nuevo(nube); await a.sincronizar(); traer(a, reg({ id: 'mio', maquinaId: 'DIM:BM-3' })); nube.dejar(ren()); await a.sincronizar(); igual(ver(a), 'captura-1:1,mio:1');
  a.App.undoLastChange(); igual(ver(a), 'captura-1:1', 'solo quita lo de la persona'); a.App.undoLastChange(); igual(ver(a), 'captura-1:1');
  await a.sincronizar(); igual([ver(a), a.checks()[0]._propio], ['captura-1:1', undefined]);
});
await caso('si la subida falla y la persona guarda antes de la siguiente vuelta, lo recibido no pasa por suyo', async igual => {
  const nube = conBuzon(), a = await nuevo(nube); await a.sincronizar(); nube.dejar(ren()); nube.sinSubida = true; igual(await a.sincronizar(), undefined); igual(ver(a), 'captura-1:1');
  reloj.t += 1000; traer(a, reg({ id: 'mio', maquinaId: 'DIM:BM-3' })); const f = a.checks().find(x => x.id === 'captura-1'); igual([f._propio, f._cloudUpdatedAt], [undefined, nube.buzon[0].recibido_en]);
  a.App.undoLastChange(); igual(ver(a), 'captura-1:1', 'Deshacer solo quita lo de la persona');
});
await caso('lo que se deshizo no revive con el buzón, ni antes ni después de subirse; una corrección sí entra', async igual => {
  for (const subido of [false, true]) {
    const nube = conBuzon(), a = await nuevo(nube), b = await nuevo(nube); traer(a, reg()); if (subido) { await a.sincronizar(); await b.sincronizar(); } reloj.t += 1000; a.App.undoLastChange(); igual(ver(a), '');
    nube.dejar(ren()); for (let i = 0; i < 3; i++) await a.sincronizar(); igual([ver(a), a.App.services.tablets.estado().omitidos], ['', 1], 'sigue deshecho, y se dice');
    if (subido) { await b.sincronizar(); igual(ver(b), '', 'tampoco en el otro'); }
    reloj.t += 1000; nube.dejar(ren({ revision: 2, modificado: new Date(reloj.t).toISOString() })); await a.sincronizar(); await b.sincronizar(); await a.sincronizar(); igual([ver(a), ver(b)], ['captura-1:2', 'captura-1:2']);
  }
  const nube = conBuzon(), a = await nuevo(nube), r2 = reg({ revision: 2, minutos: 20, modificado: T(5) }); nube.dejar(ren()); await a.sincronizar(); traer(a, r2); igual(ver(a), 'captura-1:2'); reloj.t += 1000; a.App.undoLastChange();
  nube.dejar(ren(r2)); for (let i = 0; i < 2; i++) await a.sincronizar(); igual(ver(a), 'captura-1:1', 'una revisión deshecha sigue sin valer'); reloj.t += 1000; traer(a, r2); igual(ver(a), 'captura-1:2', 'traerla a propósito sí');
});
await caso('memoria llena: no avanza, y entra completo cuando hay lugar', async igual => {
  const nube = conBuzon(), a = await nuevo(nube); await a.sincronizar(); nube.dejar(ren()); a.llenar(true); igual(await a.sincronizar(), undefined); igual([ver(a), guardada(a).pmChecks.length, guardada(a).buzon.hasta, a.App.state.db.buzon.hasta], ['', 0, 0, 0]);
  a.llenar(false); igual([await a.sincronizar(), ver(a), guardada(a).buzon.hasta], [true, 'captura-1:1', 1]);
});
await caso('dañados y de formato más nuevo no detienen nada, y se dicen', async igual => {
  const nube = conBuzon(), a = await nuevo(nube); nube.dejar(ren({ id: 'a' }), ren({ id: 'b', folio: 'F-B', estado: 'rara' }), ren({ id: 'c', v: 2 }), ren({ id: 'd' })); igual(await a.sincronizar(), true); await a.sincronizar();
  const t = a.App.services.tablets.estado(); igual([ver(a), t.danados.map(d => d[2]), t.nuevos, guardada(a).buzon.hasta], ['a:1,d:1', ['F-B'], 1, 2]);
  nube.buzon[2].registro.v = 1; await a.sincronizar(); igual([ver(a), guardada(a).buzon.hasta], ['a:1,c:1,d:1', 4], 'con la versión que ya lo entiende, entra');
});
await caso('sin buzón, sin permiso o con la red cortada solo ahí, lo de siempre sigue igual', async igual => {
  for (const falla of ['no existe', 'permiso', 'red']) {
    const nube = new Nube(), a = await nuevo(nube), b = await nuevo(nube); await a.sincronizar(); if (falla !== 'no existe') { nube.buzon = []; nube.sinBuzon = falla; nube.dejar(ren({ id: 'x' })); }
    traer(a, reg()); igual([await a.sincronizar(), await b.sincronizar(), ver(b)], [true, true, 'captura-1:1'], falla); igual(guardada(a).buzon?.hasta || 0, 0);
    if (falla !== 'no existe') { nube.sinBuzon = ''; await b.sincronizar(); igual(ver(b), 'captura-1:1,x:1'); }
  }
});
await caso('restaurar un respaldo viejo regresa el avance y se vuelve a leer', async igual => {
  const nube = conBuzon(), a = await nuevo(nube); await a.sincronizar(); const vieja = guardada(a); nube.dejar(ren()); await a.sincronizar(); igual(guardada(a).buzon.hasta, 1);
  nube.filas.clear(); const b = await equipoLigero(nube, () => reloj.t, vieja); await b.sincronizar(); igual(ver(b), 'captura-1:1', 'entra por el buzón, no por la tabla');
});

// ---------- Tres equipos al azar, con Deshacer, archivo y buzón ----------
/** Uno de los tres no conoce el buzón. Al final todos quedan iguales, no se pierde ninguna revisión que mandó una tablet y nadie sube de más. */
async function ronda(semilla) {
  let s = semilla * 7919 + 1; const azar = n => (s = (s * 48271) % 2147483647) % n, nube = conBuzon(), ids = ['x', 'y', 'z'], equipos = [], saltos = [0, 1, 2].map(() => (azar(3) - 1) * 300000);
  for (let i = 0; i < 3; i++) equipos.push(await equipoLigero(nube, () => reloj.t + saltos[i], baseVacia(), { conBuzon: i < 2 }));
  const rev = (id, r) => reg({ id, folio: 'F-' + id, maquinaId: 'DIM:BM-' + (1 + ids.indexOf(id)), revision: r, minutos: r * 10, modificado: T(r * 5) });
  const pasos = {
    tablet: () => { const id = ids[azar(3)], r = 1 + azar(3); nube.dejar(...Array.from({ length: r }, (_, i) => i + 1).filter(n => n === r || azar(3)).map(n => ren(rev(id, n), { recibido_en: new Date(reloj.t).toISOString() }))); },
    traer: e => { const r = 1 + azar(3); traer(e, { ...rev(ids[azar(3)], r), anteriores: [] }); },
    deshacer: e => e.App.undoLastChange(),
    sincronizar: async e => { nube.sinSubida = azar(5) === 0; nube.sinBuzon = azar(6) === 0 ? 'red' : ''; await e.sincronizar(); nube.sinSubida = false; nube.sinBuzon = ''; },
    juntos: async () => { await Promise.all(equipos.map(e => e.sincronizar())); },
  };
  const orden = ['tablet', 'tablet', 'tablet', 'traer', 'deshacer', 'sincronizar', 'sincronizar', 'sincronizar', 'juntos'];
  for (let i = 0; i < 24; i++) { reloj.t += 1 + azar(4000); await pasos[orden[azar(orden.length)]](equipos[azar(3)]); }
  for (let v = 0; v < 4; v++) for (const e of equipos) { reloj.t += 1000; assert.ok(await e.sincronizar()); }
  const dice = e => M.canon(e.checks().map(M.sinMarcas).sort((a, b) => (a.id < b.id ? -1 : 1))), distintos = new Set(equipos.map(dice)).size - 1;
  // Lo que mandó una tablet está, aunque sea entre las revisiones guardadas, salvo un preventivo que alguien quitó completo con Deshacer.
  const quitados = new Set([...equipos.flatMap(e => M.avanceDe(e.App.state.db, '').deshechos.map(d => d[0])), ...nube.de('pmChecks', true).flatMap(f => ids.filter(id => M.idFijo('preventivo', id) === f.id))]);
  const perdidas = nube.buzon.filter(f => !quitados.has(f.registro.id) && !equipos.every(e => { const r = e.checks().find(x => x.id === f.registro.id); return r && [r, ...(r.anteriores || [])].some(x => (x.revision || 1) === f.registro.revision); })).length;
  nube.envios.length = 0; for (const e of equipos) await e.sincronizar();
  return { perdidas, distintos, deMas: nube.envios.length, semilla };
}
{
  const inicio = Date.now(), total = { perdidas: 0, distintos: 0, deMas: 0 }; let rondas = 0, mala = '';
  while (rondas < 90 && Date.now() - inicio < 15000) { const r = await ronda(++rondas); Object.keys(total).forEach(k => { total[k] += r[k]; }); if (!mala && r.perdidas + r.distintos + r.deMas) mala = JSON.stringify(r); }
  test(`tablets, archivos y Deshacer al azar en tres equipos, uno sin actualizar: ${rondas} rondas, ${total.perdidas} revisiones perdidas, ${total.distintos} equipos distintos, ${total.deMas} envíos de más`, () => { assert.deepEqual(total, { perdidas: 0, distintos: 0, deMas: 0 }, mala); assert.ok(rondas >= 10); });
}

console.log(`\n${passed} pruebas de la etapa 6 OK`);
