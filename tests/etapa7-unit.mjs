// Pruebas de lógica de la etapa 7: pendientes y recordatorios entre Statistics y las tablets. Nube falsa; no se conecta a nada.
import { build } from 'esbuild';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { equipoLigero } from './apoyo/equipo-ligero.mjs';
import { Nube } from './apoyo/navegador.mjs';

const dir = await mkdtemp(join(tmpdir(), 'chiaplast-etapa7-')), entrada = join(dir, 'entrada.js'), out = join(dir, 'modulos.mjs');
const modulos = ['domain/pendientes.js', 'domain/tablets.js', 'data/buzon.js', 'data/ventanas.js', 'data/juntar.js', 'data/respaldo.js', 'data/limpieza.js', 'data/conversion.js', 'sync/buzon.js'];
await writeFile(entrada, modulos.map(m => `export * from ${JSON.stringify(resolve('src', m))};`).join('\n') + `\nexport { canon, idDe, sinMarcas } from ${JSON.stringify(resolve('src/data/registros.js'))};\nexport { MACHINE_DB } from ${JSON.stringify(resolve('src/domain/catalogo.js'))};`);
await writeFile(join(dir, 'nada.js'), 'export default class{}\nexport class jsPDF{}\nexport const createClient=null;');
await build({ entryPoints: [entrada], bundle: true, format: 'esm', outfile: out, logLevel: 'silent', alias: Object.fromEntries(['chart.js/auto', 'jspdf', '@supabase/supabase-js'].map(k => [k, join(dir, 'nada.js')])) });
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.document = { getElementById: () => null };
const M = await import(out);
console.warn = () => {}; // los renglones dañados se anotan en la consola

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('ok   ' + name); };
const P = Nube.pendiente, T0 = Date.UTC(2027, 0, 10, 12), iso = n => new Date(T0 + n * 1000).toISOString();
const NUEVA = { title: 'Cambiar banda', machine: 'BM-2', machineLabel: 'DIM · BM-2', due: '2027-01-12', owner: '', details: '', status: 'todo', createdAt: iso(0) };
const AVISO = { title: 'Engrasar', machine: '', machineLabel: 'General', date: '2027-01-12', time: '09:30', owner: '', details: '', done: false, createdAt: iso(0) };

// ---------- La regla ----------
const COMPARTIDOS = JSON.parse(await readFile('tests/datos/envios-casos.json', 'utf8'));
for (const c of COMPARTIDOS.casos) test('regla: ' + c.que, () => {
  const envio = { nuevo: false, baja: false, ...c.envio }, antes = JSON.stringify(c.antes);
  assert.deepEqual(M.aplicar(c.antes, envio, !!c.borrado), c.queda); assert.equal(JSON.stringify(c.antes), antes, 'no cambia lo que recibe');
  if (c.queda) assert.equal(M.aplicar(c.queda, envio), c.queda, 'repetirlo no cambia nada');
});
for (const c of COMPARTIDOS.renglones) test('renglón: ' + c.que, () => {
  const e = M.leerEnvio({ orden: 7, recibido_en: '2027-01-09T12:00:00.000Z', registro: c.registro });
  assert.deepEqual(e && Object.fromEntries(Object.keys(c.sale).map(k => [k, e[k]])), c.sale);
});
test('una tarea que movió la 1.7.0, que no pone estadoEn, se compara con su hora de siempre', () => {
  const e = { orden: 6, recibido: iso(10), tipo: 'tarea', id: 'a', cambios: { status: 'done' } };
  assert.deepEqual([iso(11), iso(9)].map(updatedAt => M.aplicar({ id: 'a', status: 'doing', updatedAt }, e).status), ['doing', 'done']);
});
const leer = (tipo, cambios, mas = {}) => M.leerEnvio({ orden: 1, recibido_en: iso(0), ...P(tipo, 'z', cambios, { nube: M.idDeTablet(tipo, 'z'), ...mas }) });
test('FLEJADORA se llama igual en dos áreas: la etiqueta dice cuál es', () => {
  const ver = (machine, machineLabel) => { const { cambios: c } = leer('tarea', { machine, machineLabel }); return [c.machine, c.machineLabel]; };
  assert.deepEqual([ver('FLEJADORA', 'CAM · FLEJADORA'), ver('FLEJADORA', 'BSL · FLEJADORA'), ver('FLEJADORA BSL', 'BSL · FLEJADORA BSL')], [['FLEJADORA CAM', 'CAM · FLEJADORA CAM'], ['FLEJADORA BSL', 'BSL · FLEJADORA BSL'], ['FLEJADORA BSL', 'BSL · FLEJADORA BSL']]);
  assert.deepEqual([ver('FLEJADORA', ''), ver('General', 'General'), ver('', ''), ver('IMP-1', 'IMP · IMP-1'), ver('Compresor viejo', 'Taller · Compresor viejo')], [['FLEJADORA (sin precisar)', 'FLEJADORA (sin precisar)'], ['', 'General'], ['', 'General'], ['IMP-1', 'CAM · IMP-1'], ['Compresor viejo', 'Taller · Compresor viejo']]);
});
test('un campo que no se entiende no se toma; un renglón sin pies ni cabeza es dañado', () => {
  assert.deepEqual(leer('tarea', { title: '  ', due: '2027-02-31', status: 'rara', owner: 7, details: ' <b>x</b> ', otro: 1, done: true }).cambios, { details: '<b>x</b>' });
  assert.deepEqual(leer('recordatorio', { date: '12/01/2027', time: '25:00', done: 'true', tarea: 't1' }).cambios, { tarea: 't1' });
  const bueno = { orden: 1, ...P('tarea', 'z', {}) };
  for (const mal of [null, 'x', { ...bueno.registro, v: 0 }, { ...bueno.registro, tipo: 'constructor' }, { ...bueno.registro, id: '' }, { ...bueno.registro, cambios: null }]) assert.equal(M.leerEnvio({ ...bueno, registro: mal }), null);
  assert.ok(M.leerEnvio(bueno));
});
test('el identificador de uno nacido en la tablet es fijo, y solo esos se eliminan desde una tablet', () => {
  assert.equal(M.idDeTablet('tarea', 'mk1abc'), '1b7ff1a9-13e0-5b25-b909-66457ac707c3'); assert.equal(leer('tarea', {}, { nuevo: true, nube: 'no es un uuid' }).nube, M.idDeTablet('tarea', 'z'), 'no se copia uno raro: la nube rechazaría todo lo demás');
  assert.notEqual(M.idDeTablet('tarea', 'z'), M.idDeTablet('recordatorio', 'z'));
  const baja = nube => leer('tarea', {}, { baja: true, nube }).baja; assert.deepEqual([baja('00000000-0000-4000-9000-000000000001'), baja(M.idDeTablet('tarea', 'z'))], [false, true]);
});

// ---------- En qué tablets está ----------
test('ya está, todavía no, no va a sonar', () => {
  const ahora = new Date(2027, 0, 10, 10, 0), h = (a, b, d = 10) => new Date(2027, 0, d, a, b).toISOString(), subio = Date.parse(h(9, 0));
  const dim = { nombre: 'Tablet DIM', activa: true, areas: ['DIM'], pendientes_en: h(9, 5) }, cam = { nombre: 'Tablet CAM', activa: true, areas: ['CAM'], pendientes_en: h(9, 5) }, toda = { nombre: 'Tablet 3', activa: true, areas: null, pendientes_en: h(9, 5) };
  const dice = (registro, filas, mas = {}) => { const r = M.enQueTablets({ coleccion: 'reminders', registro: { date: '2027-01-12', time: '', machine: 'BM-2', machineLabel: 'DIM · BM-2', ...registro }, tablets: { estado: 'ok', conPendientes: true, filas }, subio, lista: M.MACHINE_DB, ahora, ...mas }); return r && r.texto + (r.pronto ? ' (ámbar)' : ''); };
  const NO = 'Todavía no llega a ninguna tablet', NADIE = 'No hay tablets conectadas: no va a sonar.';
  assert.equal(dice({}, [cam, dim]), 'Ya está en Tablet DIM', 'solo cuentan las de su área'); assert.equal(dice({ machine: '' }, [cam, dim, toda]), 'Ya está en Tablet CAM, Tablet DIM, Tablet 3');
  assert.equal(dice({}, [dim, toda]), 'Ya está en Tablet DIM, Tablet 3', 'sin áreas elegidas recibe todo');
  assert.equal(dice({ machine: '' }, [1, 2, 3, 4, 5].map(n => ({ ...dim, nombre: 'T' + n }))), 'Ya está en T1, T2, T3 y 2 más');
  assert.equal(dice({}, [{ ...dim, pendientes_en: h(8, 59) }]), NO, 'pidió la lista antes de que subiera'); assert.equal(dice({}, [dim], { subio: 0 }), NO, 'todavía no sube'); assert.equal(dice({}, [{ ...dim, pendientes_en: null }]), NO);
  assert.equal(dice({}, [cam]), 'Ninguna tablet es de DIM: no va a sonar.'); assert.equal(dice({ machine: 'IMP-1', machineLabel: 'CAM · IMP-1' }, [cam]), 'Ninguna tablet es de IMP: no va a sonar.', 'Informes aparta las imprentas');
  const nada = [{ ...dim, pendientes_en: null }], a = (date, time) => dice({ date, time }, nada);
  assert.deepEqual([a('2027-01-10', '11:59'), a('2027-01-10', '12:00'), a('2027-01-10', ''), a('2027-01-11', '')], [NO + ' (ámbar)', NO, NO + ' (ámbar)', NO], 'sin hora es a las 8:00');
  assert.deepEqual([dice({}, []), dice({}, [{ ...dim, activa: false }]), dice({}, [], { tablets: { estado: 'sinBuzon', filas: [] } })], [NADIE, NADIE, NADIE]);
  assert.equal(dice({}, [dim], { tablets: { estado: 'ok', filas: [dim], conPendientes: false } }).replace('Ya está en Tablet DIM', ''), ''); assert.equal(dice({}, [], { tablets: { estado: 'ok', filas: [{ nombre: 'x' }], conPendientes: false } }), 'Las tablets todavía no reciben pendientes: no va a sonar.');
  for (const estado of ['cargando', 'sinSesion', 'sinRed', 'sinPermiso', 'error']) assert.equal(dice({}, [], { tablets: { estado, filas: [] } }), null, 'sin saber, no se dice nada: ' + estado);
  assert.deepEqual([dice({ done: true }, [dim]), dice({ date: '' }, [dim]), dice({}, [cam], { deTablet: true }), dice({}, [dim], { deTablet: true })], [null, null, null, 'Ya está en Tablet DIM']);
  const tarea = mas => M.enQueTablets({ coleccion: 'kanban', registro: { due: '2027-01-12', status: 'todo', ...mas }, tablets: { estado: 'ok', conPendientes: true, filas: [dim] }, subio, ahora })?.texto;
  assert.deepEqual([tarea(), tarea({ due: '' }), tarea({ status: 'done' })], ['Ya está en Tablet DIM', undefined, undefined]);
});
test('una tablet que no tiene permitidos los avisos: está ahí, pero no suena', () => {
  const ahora = new Date(2027, 0, 10, 10, 0), h = (a, b) => new Date(2027, 0, 10, a, b).toISOString(), t = (nombre, suena, mas = {}) => ({ nombre, activa: true, areas: null, pendientes_en: h(9, 5), suena, ...mas });
  const dice = (filas, registro = {}, mas = {}) => { const r = M.enQueTablets({ coleccion: 'reminders', registro: { date: '2027-01-12', time: '', machine: '', ...registro }, tablets: { estado: 'ok', conPendientes: true, filas }, subio: Date.parse(h(9, 0)), ahora, ...mas }); return r && r.texto + (r.pronto ? ' (ámbar)' : ''); };
  const NO = 'Está en Tablet DIM, pero ahí no suena: falta un permiso en la tablet.', dim = t('Tablet DIM', false);
  assert.deepEqual([dice([dim]), dice([dim], { date: '2027-01-10', time: '11:00' }), dice([dim], {}, { deTablet: true }), dice([t('Tablet DIM', null)]), dice([t('Tablet DIM', undefined)]), dice([t('Tablet DIM', true)])], [NO, NO + ' (ámbar)', NO, ...Array(3).fill('Ya está en Tablet DIM')]);
  assert.equal(dice([dim, t('Tablet 2', false)]), 'Está en Tablet DIM, Tablet 2, pero ahí no suena: falta un permiso en esas tablets.'); assert.equal(dice([dim, t('Tablet CAM', true)]), 'Ya está en Tablet CAM. En Tablet DIM no suena: falta un permiso en la tablet.');
  assert.deepEqual([dice([{ ...dim, pendientes_en: h(8, 0) }]), dice([dim], { done: true })], ['Todavía no llega a ninguna tablet', null]);
});
test('cuándo suena: a su hora; sin hora y las tareas con fecha límite, a las 8:00 a. m.; terminado o sin fecha, nunca', () => {
  const r = (date, time, done = false) => M.cuandoSuena('reminders', { date, time, done }), t = (due, status = 'todo') => M.cuandoSuena('kanban', { due, status, time: '10:00' }), a = (h, m) => new Date(2027, 0, 12, h, m);
  assert.deepEqual([r('2027-01-12', '09:30'), r('2027-01-12', ''), t('2027-01-12'), r('2027-01-12', '', true), r('', '09:30'), t(''), t('2027-01-12', 'done')], [a(9, 30), a(8, 0), a(8, 0), null, null, null, null]);
});
test('la tarjeta solo dice cuándo recibió pendientes si aporta', () => {
  const ahora = new Date(2027, 0, 15, 18, 30), t = (pendientes_en, mas = {}) => M.comoRecibe({ activa: true, visto_en: 'x', pendientes_en, ...mas }, ahora);
  assert.deepEqual([t(new Date(2027, 0, 15, 9, 0).toISOString()), t(new Date(2027, 0, 13, 18, 12).toISOString()), t(null), t(null, { activa: false }), t(null, { visto_en: null })], ['', 'recibió pendientes 13 ene 6:12 p. m.', 'todavía no recibe pendientes de Statistics', '', '']);
  const MUDA = 'ahí no suenan los avisos: falta un permiso en la tablet', bien = new Date(2027, 0, 15, 9, 0).toISOString();
  assert.deepEqual([t(bien, { suena: false }), t(new Date(2027, 0, 13, 18, 12).toISOString(), { suena: false }), t(bien, { suena: true }), t(bien, { suena: null }), t(bien, { suena: false, activa: false })], [MUDA, 'recibió pendientes 13 ene 6:12 p. m. · ' + MUDA, '', '', '']);
});

// ---------- Equipos completos con la misma nube ----------
const caso = async (nombre, hacer) => { const fallas = []; await hacer((a, b, m) => { try { assert.deepEqual(a === undefined ? a : JSON.parse(JSON.stringify(a)), b === undefined ? b : JSON.parse(JSON.stringify(b)), m); } catch (error) { fallas.push(error); } }); test(nombre, () => { if (fallas.length) throw fallas[0]; }); };
const reloj = { t: T0 }, pasa = (s = 1) => { reloj.t += s * 1000; return new Date(reloj.t).toISOString(); };
const baseVacia = () => ({ machines: [], events: [], workOrders: [], history: [], listaUnica: 1, catalogo: [], pmChecks: [], kanban: [], reminders: [] });
const conBuzon = () => Object.assign(new Nube(), { buzon: [], etapa7: true, tablets: [] }), nuevo = (nube, mas, db = baseVacia()) => equipoLigero(nube, () => reloj.t, db, mas);
/** Una tablet deja un cambio; llega con la hora de ahora. */
const tablet = (nube, tipo, id, cambios, mas = {}, suyo = {}) => nube.dejar(P(tipo, id, cambios, { nube: M.idDeTablet(tipo, id), ...mas }, { recibido_en: pasa(), ...suyo }));
const tareas = e => e.App.state.db.kanban.map(t => t.id + ':' + t.status).sort().join(), avisos = e => e.App.state.db.reminders.map(t => t.id + ':' + t.done).sort().join(), guardada = e => JSON.parse(e.memoria.get('SL_CMMS_DB_v2'));
const poner = (e, mas = {}) => { e.App.state.db.kanban.unshift({ id: 'pc', title: 'De la computadora', machine: '', machineLabel: 'General', due: '', owner: '', details: '', status: 'todo', createdAt: new Date(reloj.t).toISOString(), ...mas }); assert.ok(e.App.save()); };
const mover = (e, id, status) => { assert.ok(e.App.mover(e.App.state.db, id, status, pasa())); assert.ok(e.App.save()); };
/** Como mueve la 1.7.0, que no conoce estadoEn. */
const moverVieja = (e, id, status) => { Object.assign(e.App.state.db.kanban.find(t => t.id === id), { status, updatedAt: pasa() }); assert.ok(e.App.save()); };
const quitar = (e, id) => { e.App.state.db.kanban = e.App.state.db.kanban.filter(t => t.id !== id); pasa(); assert.ok(e.App.save()); };
const datos = e => M.canon([e.App.state.db.kanban, e.App.state.db.reminders].map(l => l.map(M.sinMarcas).sort((a, b) => (a.id < b.id ? -1 : 1))));
const quietos = async (igual, nube, ...es) => { for (let i = 0; i < 3; i++) for (const e of es) { pasa(); igual(await e.sincronizar(), true); } igual(new Set(es.map(datos)).size, 1, 'todos iguales'); nube.envios.length = 0; for (const e of es) await e.sincronizar(); igual(nube.envios.length, 0, 'y nadie vuelve a subir nada'); };
const nubeDe = (nube, id) => [...nube.filas.values()].find(f => f.datos.record?.id === id);

await caso('llega uno nuevo de la tablet, se mueve y se termina; los demás equipos lo reciben', async igual => {
  const nube = conBuzon(), a = await nuevo(nube), vieja = await nuevo(nube, { conBuzon: false });
  tablet(nube, 'tarea', 'z', NUEVA, { nuevo: true }); tablet(nube, 'recordatorio', 'z', AVISO, { nuevo: true }); igual(await a.sincronizar(), true); await vieja.sincronizar();
  igual([tareas(a), avisos(a), tareas(vieja), avisos(vieja)], ['z:todo', 'z:false', 'z:todo', 'z:false'], 'el mismo identificador en los dos tipos no se mezcla');
  const t = a.App.state.db.kanban[0]; igual([M.idDe(t), t.envio, t._cloudUpdatedAt], [M.idDeTablet('tarea', 'z'), 1, nube.buzon[0].recibido_en]); igual(M.sinMarcas(t), { id: 'z', ...NUEVA, envio: 1 });
  tablet(nube, 'tarea', 'z', { status: 'doing' }, { nuevo: true }); await a.sincronizar(); igual(tareas(a), 'z:doing'); tablet(nube, 'tarea', 'z', { status: 'done' }, { nuevo: true }); tablet(nube, 'recordatorio', 'z', { done: true }, { nuevo: true }); await a.sincronizar();
  igual([tareas(a), avisos(a), guardada(a).buzon.pendientes, guardada(a).kanban[0].envio], ['z:done', 'z:true', 5, 4], 'el avance y los pendientes quedan en el mismo guardado'); await quietos(igual, nube, a, vieja);
});
await caso('uno de la computadora que la tablet termina: se queda en la misma fila', async igual => {
  const nube = conBuzon(), a = await nuevo(nube); await a.sincronizar(); poner(a); await a.sincronizar(); const fila = nubeDe(nube, 'pc').id;
  tablet(nube, 'tarea', 'pc', { status: 'done' }, { nube: fila }); await a.sincronizar(); igual([tareas(a), nubeDe(nube, 'pc').id, nubeDe(nube, 'pc').datos.record.envio, nube.de('kanban').length], ['pc:done', fila, 1, 1]);
});
await caso('cambió en los dos lados: gana el cambio de estado más nuevo, y lo demás de la tablet sí entra', async igual => {
  for (const despues of [true, false]) {
    const nube = conBuzon(), a = await nuevo(nube); tablet(nube, 'tarea', 'z', NUEVA, { nuevo: true }); await a.sincronizar();
    if (!despues) mover(a, 'z', 'doing'); tablet(nube, 'tarea', 'z', { status: 'done', details: 'Lista' }, { nuevo: true }); if (despues) mover(a, 'z', 'doing');
    await a.sincronizar(); const t = a.App.state.db.kanban[0]; igual([t.status, t.details, t.envio], [despues ? 'doing' : 'done', 'Lista', 2]); igual(nubeDe(nube, 'z').datos.record.status, t.status);
  }
});
await caso('el reloj adelantado de una computadora no borra lo que la tablet terminó después de verlo', async igual => {
  for (const vio of [true, false]) {
    const nube = conBuzon(), a = await equipoLigero(nube, () => reloj.t + 3600000, baseVacia()), b = await nuevo(nube); tablet(nube, 'tarea', 'z', NUEVA, { nuevo: true }); await a.sincronizar(); pasa(); assert.ok(a.App.mover(a.App.state.db, 'z', 'doing', new Date(reloj.t + 3600000).toISOString())); assert.ok(a.App.save()); await a.sincronizar();
    const r = nubeDe(nube, 'z').datos.record; tablet(nube, 'tarea', 'z', { status: 'done' }, { nuevo: true, ...(vio ? { visto: { estado: r.estadoEn, resto: '' } } : {}) }); await b.sincronizar(); igual(tareas(b), vio ? 'z:done' : 'z:doing'); await quietos(igual, nube, a, b); igual(tareas(a), vio ? 'z:done' : 'z:doing');
  }
});
await caso('de lo que nació en una computadora, una tablet solo cambia el estado, aunque diga que es suyo', async igual => {
  const nube = conBuzon(), a = await nuevo(nube); await a.sincronizar(); poner(a); await a.sincronizar(); const fila = nubeDe(nube, 'pc').id, ver = () => { const t = a.App.state.db.kanban; return [t.length, t[0]?.title, t[0]?.status]; };
  tablet(nube, 'tarea', 'pc', { title: 'Otro', details: 'd', status: 'doing' }, { nube: fila }); await a.sincronizar(); igual(ver(), [1, 'De la computadora', 'doing']);
  tablet(nube, 'tarea', 'pc', { ...NUEVA, title: 'Otro', status: 'done' }, { nuevo: true }); await a.sincronizar(); igual(ver(), [1, 'De la computadora', 'done']); tablet(nube, 'tarea', 'pc', {}, { nuevo: true, baja: true }); await a.sincronizar(); igual(ver(), [1, 'De la computadora', 'done'], 'tampoco lo elimina');
});
await caso('deshacer un borrado trae lo que la tablet le hizo, aunque hayan pasado más de 300 renglones o se deshaga a media lectura', async igual => {
  for (const coleccion of ['kanban', 'reminders']) for (const aMedias of [false, true]) {
    const nube = conBuzon(), a = await nuevo(nube), tipo = M.TIPO[coleccion], fin = coleccion === 'kanban' ? { status: 'done' } : { done: true }, ruido = n => { for (let i = 0; i < 400; i++) nube.dejar({ ...P('tarea', 'ruido', { details: n + i }), recibido_en: iso(0) }); };
    tablet(nube, tipo, 'z', { ...(coleccion === 'kanban' ? NUEVA : AVISO) }, { nuevo: true }); await a.sincronizar(); a.App.state.db[coleccion] = []; pasa(); assert.ok(a.App.save()); await a.sincronizar(); tablet(nube, tipo, 'z', { ...fin, details: 'Ya quedó' }, { nuevo: true }); ruido('a'); await a.sincronizar(); igual(a.App.state.db[coleccion].length, 0);
    if (aMedias) { const leer = nube.leer.bind(nube); nube.leer = async t => { const r = await leer(t); if (/"clase":"pendiente"/.test(t)) { nube.leer = leer; pasa(); a.App.undoLastChange(); } return r; }; await a.sincronizar(); } else { pasa(); a.App.undoLastChange(); }
    pasa(); await a.sincronizar(); const t = a.App.state.db[coleccion][0]; igual([t?.status ?? t?.done, t?.details, t?.envio, guardada(a).buzon.pendientes], [coleccion === 'kanban' ? 'done' : true, 'Ya quedó', 2, 402], coleccion + (aMedias ? ' a medias' : ''));
  }
});
await caso('un medio emoji no sube, y uno que ya estaba en la nube se corrige sin que una computadora sin actualizar lo regrese', async igual => {
  const MEDIO = 'Banda \ud83d', LLAVE = ' \ud83d\udd27', nube = conBuzon(), a = await nuevo(nube), vieja = await nuevo(nube, { conBuzon: false }); poner(a, { title: MEDIO, details: 'x\0y' + LLAVE, due: '2027-01-12' }); a.App.state.db.reminders.unshift({ id: 'r', ...AVISO, owner: MEDIO }); assert.ok(a.App.save()); await a.sincronizar();
  igual([nubeDe(nube, 'pc').datos.record.title, nubeDe(nube, 'pc').datos.record.details, nubeDe(nube, 'r').datos.record.owner], ['Banda ', 'xy' + LLAVE, 'Banda ']); igual(a.App.services.tablets.subio('kanban', a.App.state.db.kanban[0]) > 0, true, 'se sabe que ya subió');
  const f = nubeDe(nube, 'pc'); nube.filas.set(f.id, { ...f, datos: { ...f.datos, clientUpdatedAt: pasa(), record: { ...f.datos.record, title: MEDIO } } }); const sucia = nubeDe(nube, 'pc').datos.clientUpdatedAt; await vieja.sincronizar(); await a.sincronizar(); igual([nubeDe(nube, 'pc').datos.record.title, nubeDe(nube, 'pc').datos.clientUpdatedAt > sucia], ['Banda ', true], 'con hora nueva, para que también la tome una que no sabe corregirla'); for (let i = 0; i < 2; i++) { await vieja.sincronizar(); await a.sincronizar(); } igual(nubeDe(nube, 'pc').datos.record.title, 'Banda '); await quietos(igual, nube, a, vieja);
});
await caso('eliminado en la computadora no revive: ni antes ni después de subirse, ni en un equipo nuevo, ni después de la limpieza', async igual => {
  for (const subido of [true, false]) {
    const nube = conBuzon(), a = await nuevo(nube); tablet(nube, 'tarea', 'z', NUEVA, { nuevo: true }); await a.sincronizar(); quitar(a, 'z'); if (subido) await a.sincronizar();
    tablet(nube, 'tarea', 'z', { status: 'done' }, { nuevo: true }); tablet(nube, 'tarea', 'z', { ...NUEVA, title: 'Otra vez', status: 'done' }, { nuevo: true }); for (let i = 0; i < 2; i++) await a.sincronizar(); igual(tareas(a), '');
    const otro = await nuevo(nube); await otro.sincronizar(); igual([tareas(otro), nube.de('kanban').length, nube.de('kanban', true).length], ['', 0, 1], 'uno nuevo lee el buzón desde el principio');
    const r = M.ensayar([...nube.filas.values()]); igual([r.marcas.length, r.borrados], [1, 0], 'la limpieza se lleva la marca a la tabla nueva');
    a.App.undoLastChange(); igual(tareas(a), 'z:todo'); pasa(); await a.sincronizar(); igual(tareas(a), 'z:done', 'si se deshace el borrado, también entra lo que la tablet le hizo'); await quietos(igual, nube, a, otro);
  }
});
await caso('eliminado en la tablet: se quita en todos, con su marca, aunque otro lo esté leyendo desde el principio', async igual => {
  const nube = conBuzon(), a = await nuevo(nube), vieja = await nuevo(nube, { conBuzon: false }); tablet(nube, 'tarea', 'z', NUEVA, { nuevo: true }); await a.sincronizar(); await vieja.sincronizar();
  moverVieja(vieja, 'z', 'doing'); tablet(nube, 'tarea', 'z', {}, { nuevo: true, baja: true }); await vieja.sincronizar(); await a.sincronizar(); await vieja.sincronizar(); const b = await nuevo(nube); await b.sincronizar();
  igual([tareas(a), tareas(vieja), tareas(b), nube.de('kanban', true).length], ['', '', '', 1]); await quietos(igual, nube, a, b, vieja); a.App.undoLastChange(); igual(tareas(a), '', 'Deshacer no lo regresa');
  const otra = conBuzon(), c = await nuevo(otra); tablet(otra, 'tarea', 'y', NUEVA, { nuevo: true }); tablet(otra, 'tarea', 'y', {}, { nuevo: true, baja: true }); await c.sincronizar(); igual([tareas(c), otra.filas.size - otra.de('machines').length - otra.de('config.keywords').length - otra.de('config.crew').length - otra.de('config.meal').length], ['', 0], 'puesto y eliminado antes de leerse no deja nada');
});
await caso('dos computadoras que leen lo mismo a la vez quedan iguales y dejan de subir', async igual => {
  const nube = conBuzon(), a = await nuevo(nube), b = await nuevo(nube); tablet(nube, 'tarea', 'z', NUEVA, { nuevo: true }); await Promise.all([a.sincronizar(), b.sincronizar()]); igual(nube.de('kanban').length, 1);
  mover(b, 'z', 'doing'); tablet(nube, 'tarea', 'z', { details: 'Falta la banda' }, { nuevo: true }); tablet(nube, 'recordatorio', 'r', AVISO, { nuevo: true }); await Promise.all([a.sincronizar(), b.sincronizar()]); await quietos(igual, nube, a, b);
  igual([tareas(a), a.App.state.db.kanban[0].details, avisos(b)], ['z:doing', 'Falta la banda', 'r:false']);
});
await caso('una computadora sin actualizar de por medio: conserva lo nuevo, y lo que pisa por estar atrasada se recupera', async igual => {
  const nube = conBuzon(), a = await nuevo(nube), vieja = await nuevo(nube, { conBuzon: false }); tablet(nube, 'tarea', 'z', NUEVA, { nuevo: true }); await a.sincronizar(); await vieja.sincronizar();
  moverVieja(vieja, 'z', 'doing'); await vieja.sincronizar(); await a.sincronizar(); igual([tareas(a), a.App.state.db.kanban[0].envio], ['z:doing', 1]);
  // Atrasada: no ha visto lo que la tablet cambió, y entre tanto pasaron más de 300 renglones.
  tablet(nube, 'tarea', 'z', { details: 'De la tablet', status: 'done' }, { nuevo: true }); for (let i = 0; i < 400; i++) nube.dejar({ ...P('tarea', 'ruido', { details: 'r' + i }), recibido_en: iso(0) }); await a.sincronizar(); igual(a.App.state.db.kanban[0].details, 'De la tablet');
  moverVieja(vieja, 'z', 'todo'); await vieja.sincronizar(); nube.filas.set(M.idDeTablet('tarea', 'z'), { ...nubeDe(nube, 'z'), datos: { ...nubeDe(nube, 'z').datos, clientUpdatedAt: pasa(), record: { ...NUEVA, id: 'z', status: 'doing', updatedAt: pasa(), envio: 1 } } });
  await a.sincronizar(); await a.sincronizar(); const t = a.App.state.db.kanban[0]; igual([t.status, t.details, t.envio], ['doing', 'De la tablet', 2], 'se vuelve a leer desde donde iba la atrasada'); await quietos(igual, nube, a, vieja);
});
await caso('Deshacer: solo lo de la persona, dos pasos seguidos, con hora nueva; lo que llegó no se quita', async igual => {
  const nube = conBuzon(), a = await nuevo(nube); await a.sincronizar(); tablet(nube, 'tarea', 'z', NUEVA, { nuevo: true }); await a.sincronizar(); a.App.undoLastChange(); igual(tareas(a), 'z:todo', 'lo recibido no es de la persona');
  mover(a, 'z', 'doing'); mover(a, 'z', 'done'); tablet(nube, 'tarea', 'z', { status: 'todo' }, { nuevo: true, modificado: iso(0) }, { recibido_en: iso(-90) }); await a.sincronizar(); igual([tareas(a), a.App.state.db.kanban[0].envio], ['z:done', 2], 'la tablet llegó tarde');
  const hora = () => a.App.state.db.kanban[0].estadoEn; let antes = hora(); pasa(); a.App.undoLastChange(); igual([tareas(a), hora() > antes, a.App.state.db.kanban[0].envio], ['z:doing', true, 2]); antes = hora(); pasa(); a.App.undoLastChange(); igual([tareas(a), hora() > antes], ['z:todo', true], 'el segundo también');
  await a.sincronizar(); igual([tareas(a), nubeDe(nube, 'z').datos.record.status], ['z:todo', 'todo']); mover(a, 'z', 'doing'); tablet(nube, 'tarea', 'z', { status: 'done' }, { nuevo: true }); await a.sincronizar(); a.App.undoLastChange(); igual(tareas(a), 'z:done', 'lo que la tablet cambió después se queda');
});
await caso('si la subida falla y la persona guarda antes de la siguiente vuelta, lo recibido no pasa por suyo', async igual => {
  const nube = conBuzon(), a = await nuevo(nube); tablet(nube, 'tarea', 'y', NUEVA, { nuevo: true }); await a.sincronizar(); tablet(nube, 'tarea', 'z', NUEVA, { nuevo: true }); tablet(nube, 'tarea', 'y', {}, { nuevo: true, baja: true }); nube.sinSubida = true; igual([await a.sincronizar(), tareas(a)], [undefined, 'z:todo']);
  pasa(1000); poner(a); igual(a.App.state.db.kanban.find(t => t.id === 'z')._cloudUpdatedAt, nube.buzon[1].recibido_en); a.App.undoLastChange(); igual(tareas(a), 'z:todo', 'Deshacer solo quita lo de la persona'); nube.sinSubida = false; await quietos(igual, nube, a); igual(tareas(a), 'z:todo');
});
await caso('un movimiento deshecho le gana a lo que la tablet mandó antes de deshacer', async igual => {
  const nube = conBuzon(), a = await nuevo(nube); tablet(nube, 'tarea', 'z', { ...NUEVA, status: 'doing' }, { nuevo: true }); await a.sincronizar(); mover(a, 'z', 'done'); tablet(nube, 'tarea', 'z', { status: 'todo' }, { nuevo: true }); pasa(); a.App.undoLastChange(); await a.sincronizar(); igual(tareas(a), 'z:doing');
});
await caso('terminar una tarea atiende los avisos que se programaron para ella, y Deshacer los regresa', async igual => {
  const nube = conBuzon(), a = await nuevo(nube); tablet(nube, 'tarea', 'z', NUEVA, { nuevo: true }); tablet(nube, 'recordatorio', 'r', { ...AVISO, tarea: 'z' }, { nuevo: true }); tablet(nube, 'recordatorio', 's', AVISO, { nuevo: true }); await a.sincronizar();
  mover(a, 'z', 'doing'); igual(avisos(a), 'r:false,s:false'); mover(a, 'z', 'done'); igual(avisos(a), 'r:true,s:false'); pasa(); a.App.undoLastChange(); igual([tareas(a), avisos(a)], ['z:doing', 'r:false,s:false']);
  // Al reabrirla regresan solo los que se atendieron al terminarla; atender uno no la termina.
  tablet(nube, 'recordatorio', 'q', { ...AVISO, tarea: 'z' }, { nuevo: true }); await a.sincronizar(); a.App.atender(a.App.state.db, 'q', pasa()); a.App.save(); igual([tareas(a), avisos(a)], ['z:doing', 'q:true,r:false,s:false']);
  mover(a, 'z', 'done'); igual(avisos(a), 'q:true,r:true,s:false'); mover(a, 'z', 'todo'); igual(avisos(a), 'q:true,r:false,s:false'); pasa(); a.App.undoLastChange(); igual([tareas(a), avisos(a)], ['z:done', 'q:true,r:true,s:false'], 'Deshacer la vuelve a terminar con los suyos'); mover(a, 'z', 'doing'); igual(avisos(a), 'q:true,r:false,s:false');
  pasa(); a.App.atender(a.App.state.db, 's', pasa()); a.App.save(); igual([avisos(a), a.App.state.db.reminders.find(x => x.id === 's').estadoEn], ['q:true,r:false,s:true', new Date(reloj.t).toISOString()]);
});
await caso('un respaldo viejo: al restaurarlo se vuelve a leer desde ahí; al juntarlo no se pierde lo de la tablet', async igual => {
  const nube = conBuzon(), a = await nuevo(nube); tablet(nube, 'tarea', 'z', NUEVA, { nuevo: true }); await a.sincronizar(); const vieja = guardada(a); tablet(nube, 'tarea', 'z', { status: 'done', details: 'Lista' }, { nuevo: true }); tablet(nube, 'tarea', 'y', NUEVA, { nuevo: true }); await a.sincronizar(); igual(tareas(a), 'y:todo,z:done');
  nube.filas.clear(); const b = await nuevo(nube, {}, vieja); await b.sincronizar(); igual(tareas(b), 'y:todo,z:done', 'entra por el buzón, no por la tabla');
  const sin7 = structuredClone(vieja); delete sin7.buzon.pendientes; igual(M.avanceDe(sin7, sin7.buzon.nube).pendientes, 0, 'uno de la 1.7.0 empieza de cero');
  // Juntar: el del archivo se cambió después, en otro equipo que no había visto el envío 2.
  const memoria = { length: 0, key: () => null, getItem: () => null }, archivo = structuredClone(vieja); Object.assign(archivo.kanban[0], { status: 'doing', estadoEn: pasa(), _cloudUpdatedAt: pasa() });
  const db = JSON.parse(new Map(M.planDeJuntar(memoria, guardada(a), M.leerRespaldo(M.crearRespaldo(archivo, memoria, '1.8.0')), { fabrica: M.MACHINE_DB }).plan).get(M.CLAVE_DB)); igual([db.kanban.find(t => t.id === 'z').status, db.buzon.pendientes], ['doing', 1]);
  const c = await nuevo(nube, {}, db); await c.sincronizar(); const t = c.App.state.db.kanban.find(x => x.id === 'z'); igual([t.status, t.details, t.envio], ['doing', 'Lista', 2]);
});
test('la conversión y la limpieza conservan lo nuevo, y de dos ventanas queda el avance menor', () => {
  const t = { id: 'a', title: 'X', machine: 'BM-2', machineLabel: 'Dim · BM-2', status: 'todo', envio: 7, estadoEn: iso(1), editadoEn: iso(2) }, db = M.convertirDb({ kanban: [structuredClone(t)], reminders: [] }, null); assert.deepEqual(db.kanban, [t]);
  const fila = { id: '00000000-0000-4000-9000-000000000001', tipo: 'diario', datos: { _syncVersion: 1, collection: 'kanban', record: t, deleted: false, clientUpdatedAt: iso(3) } }; assert.deepEqual(M.ensayar([fila]).filas.find(f => f.collection === 'kanban').record, t);
  const suyo = { nube: 'n', hasta: 9, pendientes: 3, danados: [], deshechos: [] }, mio = { ...suyo, hasta: 5, pendientes: 8 }; assert.deepEqual([M.juntarAvances(mio, suyo), M.juntarAvances({ ...mio, nube: 'm' }, suyo)].map(b => b.pendientes), [3, 0]);
});
await caso('renglón confirmado tarde, dañado, de formato más nuevo, memoria llena y buzón nuevo', async igual => {
  const nube = conBuzon(), a = await nuevo(nube); tablet(nube, 'tarea', 'a', NUEVA, { nuevo: true }, { orden: 500 }); await a.sincronizar(); tablet(nube, 'tarea', 'b', NUEVA, { nuevo: true }, { orden: 480 }); await a.sincronizar(); igual(tareas(a), 'a:todo,b:todo');
  tablet(nube, 'tarea', 'c', NUEVA, { nuevo: true, v: 2 }); nube.dejar({ ...P('tarea', 'd', null), recibido_en: pasa() }); tablet(nube, 'tarea', 'e', NUEVA, { nuevo: true }); igual(await a.sincronizar(), true); const t = a.App.services.tablets.estado(); igual([tareas(a), t.pendientesNuevos, t.pendientesDanados, guardada(a).buzon.pendientes], ['a:todo,b:todo,e:todo', 1, 1, 500]);
  nube.buzon.find(f => f.registro?.v === 2).registro.v = 1; await a.sincronizar(); igual([tareas(a), guardada(a).buzon.pendientes], ['a:todo,b:todo,c:todo,e:todo', 503]);
  tablet(nube, 'tarea', 'f', NUEVA, { nuevo: true }); nube.sinSubida = true; await a.sincronizar(); nube.sinSubida = false; a.llenar(true); await a.sincronizar(); igual([guardada(a).buzon.pendientes, guardada(a).kanban.length], [503, 4], 'sin lugar no avanza'); a.llenar(false); await a.sincronizar(); igual([tareas(a), guardada(a).buzon.pendientes], ['a:todo,b:todo,c:todo,e:todo,f:todo', 504]);
  nube.buzon = []; tablet(nube, 'tarea', 'g', NUEVA, { nuevo: true }); await a.sincronizar(); igual([/g:todo/.test(tareas(a)), guardada(a).buzon.pendientes], [true, 1]);
});
await caso('una nube sin la etapa 7, sin buzón o con la red cortada ahí: lo de siempre sigue igual', async igual => {
  for (const falla of ['sin etapa 7', 'sin buzón', 'red', 'permiso']) {
    const nube = falla === 'sin buzón' ? new Nube() : Object.assign(new Nube(), { buzon: [], tablets: [{ nombre: 'Tablet DIM', activa: true }] }), a = await nuevo(nube), b = await nuevo(nube); await a.sincronizar(); if (['red', 'permiso'].includes(falla)) nube.sinBuzon = falla; poner(a);
    igual([await a.sincronizar(), await b.sincronizar(), tareas(b), guardada(b).buzon?.pendientes || 0], [true, true, 'pc:todo', 0], falla); await new Promise(r => setTimeout(r, 5)); const t = a.App.services.tablets.estado(); igual([t.estado, t.conPendientes, t.filas.length], { 'sin etapa 7': ['ok', false, 1], 'sin buzón': ['sinBuzon', false, 0], red: ['sinRed', false, 1], permiso: ['sinPermiso', false, 0] }[falla], falla);
  }
});
await caso('desde cuándo está en la nube lo que va a sonar: cuenta cuando subió, no cuando se escribió', async igual => {
  const nube = conBuzon(); nube.tablets = [{ nombre: 'Tablet DIM', activa: true, areas: null, pendientes_en: null, visto_en: null }]; const a = await nuevo(nube), b = await nuevo(nube); await a.sincronizar(); const subio = e => e.App.services.tablets.subio('kanban', e.App.state.db.kanban[0]);
  poner(a, { due: '2027-01-12' }); igual(subio(a), 0, 'todavía no sube'); pasa(3600); nube.sinSubida = true; await a.sincronizar(); igual(subio(a), 0, 'no se pudo'); nube.sinSubida = false; await a.sincronizar(); await b.sincronizar(); const t = reloj.t + 10000; igual([subio(a), subio(b)], [t, t], 'una hora después de escrito, en los dos equipos');
  const dice = e => { const s = e.App.services.tablets; return M.enQueTablets({ coleccion: 'kanban', registro: e.App.state.db.kanban[0], tablets: s.estado(), subio: subio(e), ahora: new Date(reloj.t) })?.texto; }, pide = () => { nube.pedirPendientes('Tablet DIM', ['DIM'], new Date(reloj.t).toISOString()); }; await new Promise(r => setTimeout(r, 5));
  igual(dice(a), 'Todavía no llega a ninguna tablet'); pasa(60); pide(); await a.sincronizar(); await new Promise(r => setTimeout(r, 5)); igual(dice(a), 'Ya está en Tablet DIM');
  mover(a, 'pc', 'doing'); pasa(60); await a.sincronizar(); await new Promise(r => setTimeout(r, 5)); igual([subio(a), dice(a)], [t, 'Ya está en Tablet DIM'], 'moverla no cambia su aviso'); a.App.state.db.kanban[0].due = '2027-01-13'; a.App.save(); igual(dice(a), 'Todavía no llega a ninguna tablet', 'otra fecha sí'); await a.sincronizar(); igual(subio(a) > t, true);
  // Con el reloj de la computadora atrasado no se cree que ya llegó: la nube ya había visto a esa tablet a esa hora.
  const lento = await equipoLigero(nube, () => reloj.t - 3600000, baseVacia()); await lento.sincronizar(); await new Promise(r => setTimeout(r, 5)); lento.App.state.db.reminders.unshift({ id: 'q', title: 'Q', date: '2027-01-12', time: '', machine: '', done: false }); lento.App.save(); await lento.sincronizar(); await new Promise(r => setTimeout(r, 5));
  igual(M.enQueTablets({ coleccion: 'reminders', registro: lento.App.state.db.reminders[0], tablets: lento.App.services.tablets.estado(), subio: lento.App.services.tablets.subio('reminders', lento.App.state.db.reminders[0]), ahora: new Date(reloj.t) })?.texto, 'Todavía no llega a ninguna tablet');
  // Lo que nació en una tablet está en ella desde que entró al buzón.
  tablet(nube, 'tarea', 'z', NUEVA, { nuevo: true }); pasa(); pide(); pasa(30); await a.sincronizar(); await new Promise(r => setTimeout(r, 5)); igual(dice(a), 'Ya está en Tablet DIM');
});

await caso('la nube simulada contesta como el SQL: sin lo recogido, sin las tablets desactivadas, 400 por tablet, 20,000 bytes y la columna suena por pasos', async igual => {
  const nube = conBuzon(), a = await nuevo(nube), ahora = () => new Date(reloj.t).toISOString(); nube.tablets = [{ nombre: 'A', activa: true }, { nombre: 'B', activa: false }]; const pide = (...x) => nube.pedirPendientes('A', null, ahora(), ...x).envios.length;
  tablet(nube, 'tarea', 'z', NUEVA, { nuevo: true }, { usuario: 'A' }); igual(pide(), 1); await a.sincronizar(); igual(pide(), 0, 'ya lo recogió una computadora'); tablet(nube, 'tarea', 'y', NUEVA, { nuevo: true }, { usuario: 'B' }); igual(pide(), 0); assert.throws(() => nube.pedirPendientes('B', null), { code: '42501' });
  for (let i = 0; i < 410; i++) tablet(nube, 'tarea', 'n' + i, NUEVA, { nuevo: true }, { usuario: 'A' }); igual(pide(false), 400); assert.throws(() => tablet(nube, 'tarea', 'x', { ...NUEVA, details: 'a'.repeat(20000) }, { nuevo: true }), /pendiente_corto/);
  const ver = async () => { await a.sincronizar(); await new Promise(r => setTimeout(r, 5)); const t = a.App.services.tablets.estado(); return [t.estado, t.conPendientes, t.filas[0].suena]; }; igual(await ver(), ['ok', true, false]); nube.sinSuena = true; delete nube.tablets[0].suena; igual(await ver(), ['ok', true, undefined], 'sin esa columna sigue como antes');
});

// ---------- Computadoras, una sin actualizar, y una tablet al azar ----------
/** Lo que ve una tablet: la foto con los envíos encima, con la misma regla. */
const enLaTablet = nube => {
  nube.tablets = [{ nombre: 'T' }]; const foto = nube.pedirPendientes('T', null, new Date(reloj.t).toISOString()), por = new Map(foto.pendientes.map(p => [p.nube, { ...p.registro, envio: p.envio }]));
  foto.envios.forEach(e => { const x = M.leerEnvio({ orden: e.orden, recibido_en: e.recibido_en, registro: e.registro }), q = M.aplicar(por.get(x.nube) || null, x, foto.borrados.includes(x.nube)); if (q) por.set(x.nube, q); else por.delete(x.nube); });
  return [...por].map(([id, r]) => id + ':' + (r.status ?? r.done)).sort().join();
};
async function ronda(semilla) {
  let s = semilla * 7919 + 1; const azar = n => (s = (s * 48271) % 2147483647) % n, nube = conBuzon(), equipos = [], saltos = [0, 1, 2].map(() => (azar(3) - 1) * 300000), ids = ['x', 'y', 'pc'], estados = ['todo', 'doing', 'done'], vivos = new Set(), eliminados = new Set();
  for (let i = 0; i < 3; i++) equipos.push(await equipoLigero(nube, () => reloj.t + saltos[i], baseVacia(), { conBuzon: i < 2 }));
  poner(equipos[0], { id: 'pc' }); await equipos[0].sincronizar(); const filaPc = nubeDe(nube, 'pc').id;
  const pasos = {
    nueva: () => { const id = ids[azar(2)]; if (vivos.has(id)) return; vivos.add(id); tablet(nube, 'tarea', id, NUEVA, { nuevo: true }); },
    mueve: () => { const id = ids[azar(3)]; if (id !== 'pc' && !vivos.has(id)) return; const r = nube.filas.get(id === 'pc' ? filaPc : M.idDeTablet('tarea', id))?.datos.record, visto = { estado: [r?.estadoEn, r?.updatedAt].sort().pop() || '', resto: r?.editadoEn || '' }; tablet(nube, 'tarea', id, { status: estados[azar(3)], ...(azar(2) ? { details: 'd' + azar(99) } : {}) }, { ...(id === 'pc' ? { nube: filaPc } : { nuevo: true }), ...(azar(3) ? { visto } : {}) }); },
    baja: () => { const id = ids[azar(2)]; if (!vivos.has(id) || azar(3)) return; eliminados.add(id); tablet(nube, 'tarea', id, {}, { nuevo: true, baja: true }); },
    persona: (e, i) => { const t = e.App.state.db.kanban[azar(3)]; if (!t) return; if (i < 2) e.App.mover(e.App.state.db, t.id, estados[azar(3)], new Date(reloj.t + saltos[i]).toISOString()); else Object.assign(t, { status: estados[azar(3)], updatedAt: new Date(reloj.t + saltos[i]).toISOString() }); assert.ok(e.App.save()); },
    quita: e => { const t = e.App.state.db.kanban[azar(3)]; if (!t || azar(4)) return; e.App.state.db.kanban = e.App.state.db.kanban.filter(x => x !== t); assert.ok(e.App.save()); },
    deshacer: e => e.App.undoLastChange(),
    sincronizar: async e => { nube.sinSubida = azar(5) === 0; nube.sinBuzon = azar(6) === 0 ? 'red' : ''; await e.sincronizar(); nube.sinSubida = false; nube.sinBuzon = ''; },
    juntos: async () => { await Promise.all(equipos.map(e => e.sincronizar())); },
  };
  const orden = ['nueva', 'mueve', 'mueve', 'mueve', 'baja', 'persona', 'persona', 'quita', 'deshacer', 'sincronizar', 'sincronizar', 'sincronizar', 'juntos'];
  for (let i = 0; i < 30; i++) { reloj.t += 1 + azar(4000); const n = azar(3); await pasos[orden[azar(orden.length)]](equipos[n], n); }
  for (let v = 0; v < 5; v++) for (const e of equipos) { reloj.t += 400000; assert.ok(await e.sincronizar()); }
  const enPantalla = equipos[0].App.state.db.kanban.map(t => M.idDe(t) + ':' + t.status).sort().join(), distintos = new Set(equipos.map(datos)).size - 1, reviven = [...eliminados].filter(id => equipos.some(e => e.App.state.db.kanban.some(t => t.id === id))).length;
  nube.envios.length = 0; for (const e of equipos) await e.sincronizar();
  return { distintos, deMas: nube.envios.length, otraTablet: enLaTablet(nube) === enPantalla ? 0 : 1, reviven, semilla };
}
{
  const inicio = Date.now(), total = { distintos: 0, deMas: 0, otraTablet: 0, reviven: 0 }; let rondas = 0, mala = '';
  while (rondas < 90 && Date.now() - inicio < 15000) { const r = await ronda(++rondas); Object.keys(total).forEach(k => { total[k] += r[k]; }); if (!mala && r.distintos + r.deMas + r.otraTablet + r.reviven) mala = JSON.stringify(r); }
  test(`tablet, tres equipos (uno sin actualizar) y Deshacer al azar: ${rondas} rondas, ${total.distintos} equipos distintos, ${total.otraTablet} tablets que ven otra cosa, ${total.reviven} eliminados que reviven, ${total.deMas} envíos de más`, () => { assert.deepEqual(total, { distintos: 0, deMas: 0, otraTablet: 0, reviven: 0 }, mala); assert.ok(rondas >= 10); });
}

console.log(`\n${passed} pruebas de la etapa 7 OK`);
