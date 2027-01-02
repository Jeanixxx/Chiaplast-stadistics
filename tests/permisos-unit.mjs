// Costos y comidas solo para las cuentas elegidas: qué se compara con la nube y qué no, respaldos, tabla nueva y mezcla al azar.
// La nube falsa hace lo mismo que supabase/etapa-7/4-costos-y-comidas.sql (tests/permisos-sql.sh prueba el SQL). No se conecta a nada.
// ANTERIOR=carpeta con el código de la 1.7.0: con ella la mezcla al azar lleva un equipo sin actualizar y se prueba qué hace con un respaldo nuevo.
import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import { equipoLigero } from './apoyo/equipo-ligero.mjs';
import { Nube } from './apoyo/navegador.mjs';

let passed = 0;
const test = async (name, fn) => { await fn(); passed++; console.log('ok   ' + name); };
const ANTERIOR = process.env.ANTERIOR && existsSync(process.env.ANTERIOR) ? process.env.ANTERIOR : '';
/** Los datos vienen de otro contexto: se comparan por contenido. */
const limpio = x => (x === undefined ? x : JSON.parse(JSON.stringify(x))), igual = (a, b, que) => assert.deepEqual(limpio(a), limpio(b), que);
const CERRADOS = ['config.finanzas', 'meal.historial', 'meal.semanaActual', 'meal.rol'], BD = 'SL_CMMS_DB_v2', COLA = 'SL_SUPABASE_PENDING_DELETIONS_V1', FIN = 'SL_FIN_CONFIG';
const reloj = { t: Date.UTC(2027, 0, 10, 12) };
const baseVacia = () => ({ listaUnica: 1, catalogo: [], machines: [], workOrders: [], events: [], history: [], pmChecks: [], kanban: [], reminders: [], negligencia: [], meal: { employees: [], historial: [], config: { numSemana: 1, nextId: 20 }, semanaActual: [] } });
const nubeCon = (...conPermiso) => Object.assign(new Nube(), { permisos: new Set(conPermiso) });
const nuevo = (nube, usuario, mas) => equipoLigero(nube, () => reloj.t, baseVacia(), { usuario, conNueva: true, ...mas });
/** La misma computadora, cerrada y vuelta a abrir. */
const reabrir = (nube, e, mas) => equipoLigero(nube, () => reloj.t, null, { de: e.memoria, conNueva: true, ...mas });
const pasa = (ms = 1000) => { reloj.t += ms; };
const sinc = async (...es) => { for (const e of es) { pasa(); assert.ok(await e.sincronizar(), 'vuelta completa'); } };
const guardar = e => { pasa(); assert.ok(e.App.save()); };
const comida = (e, empleado) => { e.App.state.db.meal.historial.push({ fecha: '2027-01-09', dia: 'Sábado', turno: 'Mañana', empleado }); guardar(e); };
const quitar = (e, empleado) => { const m = e.App.state.db.meal; m.historial = m.historial.filter(r => r.empleado !== empleado); guardar(e); };
const paro = (e, desc) => { e.App.state.db.events.push({ date: '2027-01-09', machine: 'BM-2', type: 'Falla', severity: 'Media', desc, minutes: 5 }); guardar(e); };
const costo = (e, valor) => { pasa(); e.memoria.set(FIN, JSON.stringify({ costoRefaccion: String(valor), v: 2 })); e.App.saveHooks.ajuste.forEach(f => f()); };
const lista = filas => filas.map(r => r.empleado || r.desc).sort().join();
const aqui = e => lista(e.App.state.db.meal.historial), paros = e => lista(e.App.state.db.events), valor = e => JSON.parse(e.memoria.get(FIN) || '{}').costoRefaccion || '';
const enUso = nube => nube.nuevas || nube.filas, arriba = (nube, k = 'meal.historial', borrados = false, tabla = enUso(nube)) => nube.de(k, borrados, tabla);
/** Lo que deja «Limpiar duplicados»: lo que no está borrado, la marca de lista y la tabla de antes cerrada. */
const limpiar = (nube, e) => { nube.nuevas = new Map([...nube.filas].filter(([, f]) => !f.datos.deleted).map(([id, f]) => [id, { ...f, de_antes: [id] }])); const { MARCA } = e.App.services.nube; nube.nuevas.set(MARCA, { id: MARCA, datos: { _syncVersion: 1, collection: 'marca', lista: true } }); nube.soloLectura = true; };
const enNube = (nube, tabla) => lista(arriba(nube, 'meal.historial', false, tabla).map(f => f.datos.record)), costoEnNube = nube => arriba(nube, 'config.finanzas')[0]?.datos.record.costoRefaccion || '';
/** Lo cerrado, tal como está en la nube. */
const cerradoEnNube = nube => JSON.stringify([...enUso(nube).values()].filter(f => CERRADOS.includes(f.datos.collection)).sort((a, b) => (a.id < b.id ? -1 : 1)));
/** Anota lo cerrado que mande una cuenta sin permiso: la app no debe ni intentarlo. */
const vigilar = nube => { const real = nube.escribir.bind(nube), intentos = []; nube.escribir = (texto, solo, tabla, usuario) => { JSON.parse(texto).forEach(f => { if (nube.oculta(usuario, f)) intentos.push(usuario + ' ' + f.datos.collection); }); return real(texto, solo, tabla, usuario); }; return intentos; };
/** Una nube con dos comidas, un costo y un paro, puestos por la dueña. */
const armada = async () => { const nube = nubeCon('duenia'), duenia = await nuevo(nube, 'duenia'); ['Ana', 'Beto'].forEach(n => comida(duenia, n)); costo(duenia, 100); paro(duenia, 'banda'); await sinc(duenia); return { nube, duenia }; };

await test('qué está cerrado: lo dice la nube; si no contesta vale lo último de esa cuenta; sin esa función, todo abierto', async () => {
  const nube = nubeCon('duenia'), a = await nuevo(nube, 'otra'); await sinc(a); igual(a.App.cerrados(), CERRADOS);
  for (const caida of ['Failed to fetch', 'raro']) { nube.rpcCaida = caida; await sinc(a); igual(a.App.cerrados(), CERRADOS, caida); }
  const real = nube.rpc.bind(nube); nube.rpc = (n, u) => (n === 'chiaplast_cerrado_para_mi' ? JSON.stringify({ data: null, error: { code: 'PGRST202', message: 'schema cache' } }) : real(n, u)); await sinc(a); igual(a.App.cerrados(), CERRADOS, 'la nube tropieza y dice que no existe la función que ya había contestado'); nube.rpc = real;
  const sinRed = await reabrir(Object.assign(nubeCon('duenia'), { sinBuzon: 'red' }), a); igual(sinRed.App.cerrados(), CERRADOS, 'al abrir sin red ya está cerrado');
  a.entrar('nadie'); await sinc(a); igual(a.App.cerrados(), [], 'de esa cuenta nunca se supo'); a.entrar('otra'); await sinc(a); igual(a.App.cerrados(), CERRADOS, 'de esta sí');
  nube.rpcCaida = ''; a.entrar('duenia'); await sinc(a); igual(a.App.cerrados(), []);
  const vieja = await nuevo(new Nube(), 'otra'); comida(vieja, 'Ana'); await sinc(vieja); igual(vieja.App.cerrados(), []); igual(vieja.memoria.has('SL_CERRADOS_V1'), true);
});

await test('una cuenta sin permiso en un equipo que ya tenía todo: no se borra, no se manda, no cuenta', async () => {
  const { nube, duenia: e } = await armada(), intentos = vigilar(nube), antes = cerradoEnNube(nube);
  e.entrar('otra'); await sinc(e); paro(e, 'cadena'); await sinc(e, e);
  igual([aqui(e), valor(e), paros(e)], ['Ana,Beto', '100', 'banda,cadena']); igual(cerradoEnNube(nube), antes); igual(intentos, []); igual(arriba(nube, 'meal.historial', true).length, 0);
  igual(JSON.parse(e.memoria.get(COLA) || '[]'), []); igual(e.App.services.estadoSync().pendientes, false);
  const otra = await reabrir(nube, e); paro(otra, 'motor'); await sinc(otra); igual([aqui(otra), cerradoEnNube(nube)], ['Ana,Beto', antes], 'ni después de cerrar y abrir');
});

await test('al regresar el permiso se junta: gana lo más nuevo, no se repite, no se borra y no sube lo viejo', async () => {
  const { nube, duenia: a } = await armada(), b = await nuevo(nube, 'duenia'); await sinc(b);
  b.entrar('otra'); await sinc(b); comida(a, 'Carla'); quitar(a, 'Ana'); costo(a, 200); await sinc(a); const antes = cerradoEnNube(nube);
  await sinc(b); igual([aqui(b), valor(b)], ['Ana,Beto', '100'], 'sin permiso no llega nada');
  b.entrar('duenia'); await sinc(b); igual([aqui(b), valor(b)], ['Beto,Carla', '200']); await sinc(a, b); igual(cerradoEnNube(nube), antes, 'no subió nada');
  const c = await nuevo(nube, 'otra'); await sinc(c); igual([aqui(c), valor(c)], ['', '']); nube.permisos.add('otra'); await sinc(c); igual([aqui(c), valor(c)], ['Beto,Carla', '200'], 'se le da el permiso sin volver a abrir'); igual(cerradoEnNube(nube), antes);
});

await test('lo que se capturó con permiso y no alcanzó a subir sube cuando regresa', async () => {
  const { nube, duenia: a } = await armada(); comida(a, 'Diego'); quitar(a, 'Beto'); costo(a, 300);
  a.entrar('otra'); await sinc(a); igual([enNube(nube), costoEnNube(nube)], ['Ana,Beto', '100']); igual(JSON.parse(a.memoria.get(COLA)).length, 1, 'el borrado espera'); igual(a.App.services.estadoSync().pendientes, false);
  const b = await reabrir(nube, a); await sinc(b); b.entrar('duenia'); await sinc(b); igual([enNube(nube), costoEnNube(nube), aqui(b)], ['Ana,Diego', '300', 'Ana,Diego']); igual(JSON.parse(b.memoria.get(COLA)), []);
});

await test('si la red se corta justo al cambiar el permiso, guardar otra cosa no marca lo cerrado como borrado ni como nuevo', async () => {
  const { nube, duenia: a } = await armada(), cortada = async e => { nube.cortarEn = 1; pasa(); assert.ok(!await e.sincronizar()); nube.cortarEn = 0; paro(e, 'otro'); };
  a.entrar('otra'); await cortada(a); igual([a.App.cerrados(), JSON.parse(a.memoria.get(COLA) || '[]')], [CERRADOS, []]); await sinc(a);
  const b = await nuevo(nube, 'duenia'); await sinc(b); costo(b, 200); quitar(b, 'Ana'); await sinc(b); const antes = cerradoEnNube(nube);
  a.entrar('duenia'); await cortada(a); await sinc(a); igual([cerradoEnNube(nube), aqui(a), valor(a)], [antes, 'Beto', '200']);
});

await test('le quitan el permiso a media vuelta: un borrado que la nube ignoró no se da por enviado', async () => {
  for (const cuando of ['alLeer', 'alEscribir']) {
    const { nube, duenia: a } = await armada(); nube.permisos.add('socia'); a.entrar('socia'); await sinc(a); quitar(a, 'Ana');
    nube[cuando] = () => { nube.permisos.delete('socia'); nube[cuando] = null; }; await sinc(a); igual(enNube(nube), 'Ana,Beto'); igual(JSON.parse(a.memoria.get(COLA)).length, 1, cuando);
    await sinc(a); igual(a.App.cerrados(), CERRADOS); nube.permisos.add('socia'); await sinc(a); igual([enNube(nube), aqui(a)], ['Beto', 'Beto']);
  }
  const { nube, duenia: a } = await armada(); nube.permisos = new Set(['otra']); nube.rpcCaida = 'raro'; quitar(a, 'Ana'); await sinc(a); igual(JSON.parse(a.memoria.get(COLA)).length, 1, 'tampoco si no se pudo preguntar');
});

await test('un tropiezo de la nube no tira un borrado en espera; si de verdad se abre a todos, sí se manda', async () => {
  const { nube, duenia: a } = await armada(), real = nube.rpc.bind(nube); quitar(a, 'Ana'); a.entrar('otra'); await sinc(a);
  nube.rpc = (n, u) => (n === 'chiaplast_cerrado_para_mi' ? JSON.stringify({ data: null, error: { code: 'PGRST202', message: 'schema cache' } }) : real(n, u)); paro(a, 'x'); await sinc(a, a); igual([JSON.parse(a.memoria.get(COLA)).length, enNube(nube)], [1, 'Ana,Beto']);
  nube.rpc = real; nube.permisos = new Set(); await sinc(a); igual([a.App.cerrados(), JSON.parse(a.memoria.get(COLA)).length, enNube(nube)], [[], 0, 'Beto'], '5-abrir deja la función y contesta que nada está cerrado');
});

await test('un permiso quitado o dado se nota en una computadora quieta: se pregunta cada 2 minutos', async () => {
  const { nube, duenia: a } = await armada(), cada2 = async () => { for (const r of a.relojes) { igual(r.ms, 120000); await r.hacer(); } await new Promise(r => setTimeout(r, 20)); };
  nube.permisos = new Set(['otra']); await cada2(); igual(a.App.cerrados(), CERRADOS); nube.permisos.add('duenia'); await cada2(); igual(a.App.cerrados(), []); const n = nube.lecturas; await cada2(); igual(nube.lecturas, n, 'si no cambió no se sincroniza');
});

await test('entra otra cuenta a media lectura: lo que leyó la anterior no se usa', async () => {
  const { nube, duenia: a } = await armada(); a.entrar('otra'); await sinc(a); comida(await (async () => { const b = await nuevo(nube, 'duenia'); await sinc(b); return b; })(), 'Zoe');
  const veces = nube.lecturas; nube.alLeer = async () => { nube.alLeer = null; a.entrar('duenia'); a.App.services.nube.veTodo(); await new Promise(r => setTimeout(r, 20)); };
  pasa(); igual(await a.sincronizar(), undefined, 'esa vuelta no cuenta'); assert.ok(nube.lecturas > veces); await sinc(a); igual(a.App.cerrados(), []);
});

await test('Deshacer no toca lo cerrado', async () => {
  const { nube, duenia: a } = await armada(); comida(a, 'Carla'); await sinc(a); const antes = cerradoEnNube(nube);
  a.entrar('otra'); await sinc(a); a.App.undoLastChange(); igual(aqui(a), 'Ana,Beto,Carla', 'el paso era de la otra cuenta');
  paro(a, 'cadena'); a.App.undoLastChange(); igual([aqui(a), paros(a)], ['Ana,Beto,Carla', 'banda']); await sinc(a); a.entrar('duenia'); await sinc(a); igual([cerradoEnNube(nube), aqui(a)], [antes, 'Ana,Beto,Carla']);
});

await test('un registro que volvió después de borrado conserva su seña mientras no se ve', async () => {
  const { nube, duenia: a } = await armada(), id = a.App.state.db.meal.historial[0]._supabaseId, k = 'SL_SUPABASE_REVIVIDOS_V1';
  a.memoria.set(k, JSON.stringify({ [id]: '2027-01-10T13:00:00.000Z', otro: '2027-01-10T13:00:00.000Z' })); a.entrar('otra'); await sinc(a); igual(Object.keys(JSON.parse(a.memoria.get(k))), [id]);
  a.entrar('duenia'); await sinc(a); igual(JSON.parse(a.memoria.get(k)), {});
});

// ---------- Lo de comidas de cada persona ----------
const DE_COMIDAS = ['ultimaFecha', 'vecesAsignado', 'ausencias', 'turnoNoche', 'enCapacitacion'], persona = (nombre, mas = {}) => ({ id: 1, nombre, grupo: 'A', activo: true, rol: 'Técnico', turnoNoche: false, enCapacitacion: false, ausencias: '', ultimaFecha: '', vecesAsignado: 0, ...mas });
const quien = (e, nombre) => e.App.state.db.meal.employees.find(p => p.nombre === nombre), cambia = (e, nombre, mas) => { Object.assign(quien(e, nombre), mas); guardar(e); };
const alta = (e, ...nombres) => { const l = e.App.state.db.meal.employees; nombres.forEach(n => l.push(persona(n, { id: 1 + Math.max(0, ...l.map(p => p.id)) }))); guardar(e); }, baja = (e, nombre) => { const m = e.App.state.db.meal; m.employees = m.employees.filter(p => p.nombre !== nombre); guardar(e); };
const { ensayar, juntarVentanas, idFijo, idPersona } = (await nuevo(new Nube(), 'nadie')).App, idRol = id => idFijo('rol', id);
/** Lo que la nube tiene de esa persona: su fila y, aparte, lo de comidas. */
const suFila = (nube, nombre) => enUso(nube).get(idPersona(nombre))?.datos, suRol = (nube, nombre) => enUso(nube).get(idRol(idPersona(nombre)))?.datos;
const turno = p => [p.ultimaFecha, p.vecesAsignado], sobran = datos => DE_COMIDAS.filter(c => c in datos.record);
/** Una nube con Ana y Beto, y a Ana le tocó. vieja: como la dejaba una versión anterior, todo en la fila de la persona. */
const conGente = async ({ vieja = false } = {}) => {
  const nube = nubeCon('duenia', 'socia'), duenia = await nuevo(nube, 'duenia'); alta(duenia, 'Ana', 'Beto'); cambia(duenia, 'Ana', { ultimaFecha: '2027-01-04', vecesAsignado: 3 }); await sinc(duenia);
  if (vieja) ['Ana', 'Beto'].forEach(n => { Object.assign(suFila(nube, n).record, suRol(nube, n).record); nube.filas.delete(idRol(idPersona(n))); });
  return { nube, duenia };
};

// ---------- Respaldo ----------
const almacen = e => ({ get length() { return e.memoria.size; }, key: i => [...e.memoria.keys()][i] ?? null, getItem: k => e.memoria.get(k) ?? null });
const respaldo = e => e.App.crearRespaldo(e.App.state.db, almacen(e), '1.8.0', e.App.cerrados());
/** Importa como la app: aplica el plan y vuelve a abrir. */
async function importar(nube, e, texto, como = 'restaurar') {
  const r = e.App.leerRespaldo(texto); assert.ok(r.ok, r.error); const db = JSON.parse(e.memoria.get(BD));
  const plan = como === 'restaurar' ? e.App.planDeRestauracion(almacen(e), db, r, e.App.cerrados()) : e.App.planDeJuntar(almacen(e), db, r, { cerrados: e.App.cerrados(), conNube: true, enNube: e.App.services.borradosEnNube(), ahora: new Date(reloj.t).toISOString() }).plan;
  plan.forEach(([k, v]) => { if (v === null) e.memoria.delete(k); else e.memoria.set(k, v); });
  return reabrir(nube, e);
}
await test('el respaldo de una cuenta sin permiso no trae lo cerrado, y lo dice', async () => {
  const { duenia: a } = await armada(); const completo = JSON.parse(respaldo(a)); igual([completo.v, completo.conteo['meal.historial'], !!completo.locales[FIN]], [1, 2, true]);
  a.entrar('otra'); await sinc(a); const texto = respaldo(a), r = JSON.parse(texto); assert.ok(!/Ana|Beto|costoRefaccion/.test(texto)); igual([r.v, r.conteo.sin, 'historial' in r.db.meal, 'meal.historial' in r.conteo], [2, CERRADOS, false, false]); igual(aqui(a), 'Ana,Beto', 'armarlo no cambia el equipo');
  const leido = a.App.leerRespaldo(texto); igual([leido.ok, [...leido.sin], a.App.leerRespaldo(texto.replace('"meal.historial",', '')).ok], [true, CERRADOS, false]);
});
await test('importar un archivo sin esos datos no los vacía, ni con permiso ni en la nube', async () => {
  for (const como of ['restaurar', 'juntar']) {
    const { nube, duenia: a } = await armada(), b = await nuevo(nube, 'otra'); await sinc(b); const texto = respaldo(b), antes = cerradoEnNube(nube); comida(a, 'Carla'); costo(a, 150); quitar(a, 'Ana');
    nube.sinSubida = true; const c = await importar(nube, a, texto, como); nube.sinSubida = false; igual([aqui(c), valor(c)], ['Beto,Carla', '150'], como); igual(JSON.parse(c.memoria.get(COLA)).length, 1, 'el borrado sin enviar sigue'); igual(cerradoEnNube(nube), antes); await sinc(c); igual([enNube(nube), costoEnNube(nube)], ['Beto,Carla', '150']);
  }
});
await test('restaurar sin permiso deja en la cola el borrado de un ajuste cerrado', async () => {
  const { nube, duenia: a } = await armada(), texto = respaldo(a), cola = [{ collection: 'config.finanzas', id: 'f', deletedAt: '2027-01-10T12:00:00.000Z' }]; a.entrar('otra'); await sinc(a); a.memoria.set(COLA, JSON.stringify(cola));
  igual(JSON.parse((await importar(nube, a, texto)).memoria.get(COLA)), cola);
});
await test('un respaldo completo en una cuenta sin permiso no enseña ni sube nada cerrado', async () => {
  for (const como of ['restaurar', 'juntar']) {
    const { nube, duenia: a } = await armada(), texto = respaldo(a), b = await nuevo(nube, 'otra'), intentos = vigilar(nube); await sinc(b); quitar(a, 'Ana'); await sinc(a); const antes = cerradoEnNube(nube);
    const c = await importar(nube, b, texto, como); igual([aqui(c), valor(c), paros(c)], ['', '', 'banda'], como); await sinc(c, c); igual([cerradoEnNube(nube), intentos], [antes, []]); c.entrar('duenia'); await sinc(c); igual([aqui(c), valor(c), cerradoEnNube(nube)], ['Beto', '100', antes]);
  }
});
await test('lo de comidas de cada persona en un respaldo: se junta por su propia hora, y sin permiso ni entra ni se vacía', async () => {
  for (const como of ['restaurar', 'juntar']) {
    const { nube, duenia: a } = await conGente(), viejo = respaldo(a), b = await nuevo(nube, 'otra'); await sinc(b); const sin = respaldo(b);
    cambia(a, 'Ana', { vecesAsignado: 4 }); cambia(b, 'Ana', { rol: 'Líder' }); await sinc(a, b, a); const nuevoR = respaldo(a), antes = cerradoEnNube(nube);
    for (const texto of [viejo, sin]) { const c = await importar(nube, await reabrir(nube, a), texto, como); await sinc(c); igual([quien(c, 'Ana').rol, quien(c, 'Ana').vecesAsignado, cerradoEnNube(nube)], ['Líder', 4, antes], como); }
    const d = await importar(nube, b, nuevoR, como); igual(turno(quien(d, 'Ana')), ['', 0], 'sin permiso no entra'); await sinc(d); igual(cerradoEnNube(nube), antes);
    nube.sinSubida = true; cambia(a, 'Ana', { vecesAsignado: 5 }); nube.sinSubida = false; a.entrar('otra'); await sinc(a); const e = await importar(nube, a, nuevoR, como); igual(quien(e, 'Ana').vecesAsignado, 5, 'lo escondido sigue como estaba'); e.entrar('duenia'); await sinc(e); igual(suRol(nube, 'Ana').record.vecesAsignado, 5);
  }
  const solo = nubeCon('duenia'), x = await nuevo(solo, 'duenia'); alta(x, 'Ana'); const t = respaldo(x); cambia(x, 'Ana', { vecesAsignado: 6 }); const r = x.App.planDeJuntar(almacen(x), JSON.parse(t).db, x.App.leerRespaldo(respaldo(x)));
  igual([r.cambian, JSON.parse(r.plan.find(([k]) => k === BD)[1]).meal.employees[0].vecesAsignado], [1, 6], 'al juntar entra lo que es más nuevo en el archivo');
});
if (ANTERIOR) await test('la 1.7.0 no abre un archivo al que le falta algo, y pide actualizar', async () => {
  const { nube, duenia: a } = await armada(); a.entrar('otra'); await sinc(a); const v = await nuevo(nube, 'otra', { raiz: ANTERIOR }), r = v.App.leerRespaldo(respaldo(a));
  igual(r.ok, false); assert.match(r.error, /más nueva de la app. Actualiza/);
});

// ---------- Personas ----------
await test('la lista de personas no dice a quién le tocó: ni en la nube, ni en un equipo sin permiso, ni en su respaldo', async () => {
  const { nube } = await conGente(), b = await nuevo(nube, 'otra'), c = await nuevo(nube, 'socia'); await sinc(b, c);
  igual(['Ana', 'Beto'].map(n => sobran(suFila(nube, n))), [[], []]); igual(turno(suRol(nube, 'Ana').record), ['2027-01-04', 3]); igual(suFila(nube, 'Ana').record.grupo, 'A', 'el grupo sí: se pide en Equipo');
  igual(turno(quien(b, 'Ana')), ['', 0]); igual(turno(quien(c, 'Ana')), ['2027-01-04', 3]); const r = JSON.parse(respaldo(b)); igual(r.db.meal.employees.flatMap(p => [...DE_COMIDAS, '_rolEn'].filter(x => x in p)), []);
  nube.permisos.delete('socia'); await sinc(c); const t = respaldo(c); assert.ok(!/2027-01-04|vecesAsignado/.test(t), 'tampoco el del equipo que sí lo tenía'); igual(turno(quien(c, 'Ana')), ['2027-01-04', 3], 'sigue guardado');
});

await test('cada quien cambia lo suyo de la misma persona y nada se pisa', async () => {
  const { nube, duenia: a } = await conGente(), b = await nuevo(nube, 'socia'), c = await nuevo(nube, 'otra'); await sinc(b, c);
  cambia(a, 'Ana', { vecesAsignado: 4 }); cambia(c, 'Ana', { rol: 'Líder' }); cambia(b, 'Beto', { ausencias: 'SAB' }); await sinc(c, b, a, c, b); igual(nube.envios.length > 0, true);
  for (const e of [a, b]) igual([quien(e, 'Ana').vecesAsignado, quien(e, 'Ana').rol, quien(e, 'Beto').ausencias], [4, 'Líder', 'SAB']); igual([quien(c, 'Ana').rol, turno(quien(c, 'Ana'))], ['Líder', ['', 0]]);
  nube.envios.length = 0; await sinc(a, b, c); igual(nube.envios.length, 0, 'y ya no se manda nada');
});

await test('nube de una versión anterior: primero se guarda aparte y luego se quita de la persona; quien no ve no lo tira', async () => {
  const { nube } = await conGente({ vieja: true }), c = await nuevo(nube, 'otra'); await sinc(c); cambia(c, 'Ana', { rol: 'Líder' }); await sinc(c);
  igual([suFila(nube, 'Ana').record.rol, ...turno(suFila(nube, 'Ana').record)], ['Líder', '2027-01-04', 3], 'sigue donde estaba'); igual(turno(quien(c, 'Ana')), ['', 0]); assert.ok(!/2027-01-04/.test(c.memoria.get(BD)), 'ni se guarda en su equipo');
  const d = await nuevo(nube, 'duenia'); igual(turno(quien(d, 'Ana')), ['2027-01-04', 3], 'un equipo recién instalado con permiso lo recibe'); igual([turno(suRol(nube, 'Ana').record), sobran(suFila(nube, 'Ana')).length], [['2027-01-04', 3], 5], 'si se corta aquí está en los dos lados');
  await sinc(d); igual([sobran(suFila(nube, 'Ana')), sobran(suFila(nube, 'Beto')), suFila(nube, 'Ana').record.rol], [[], [], 'Líder']); nube.envios.length = 0; await sinc(d, c, d); igual([nube.envios.length, turno(quien(d, 'Ana'))], [0, ['2027-01-04', 3]]);
});

await test('si la persona llega sin lo de comidas y la nube no lo tiene aparte, vale el del equipo', async () => {
  const { nube, duenia: a } = await conGente(); nube.filas.delete(idRol(idPersona('Ana'))); Object.assign(suFila(nube, 'Ana'), { record: { ...suFila(nube, 'Ana').record, rol: 'Líder' }, clientUpdatedAt: new Date(reloj.t + 500).toISOString() });
  await sinc(a); igual([quien(a, 'Ana').rol, ...turno(quien(a, 'Ana'))], ['Líder', '2027-01-04', 3]); igual(turno(suRol(nube, 'Ana').record), ['2027-01-04', 3]);
});

if (ANTERIOR) await test('la 1.7.0 recibe a las personas sin esos campos, sigue trabajando, y lo que mande no le gana a lo guardado aparte', async () => {
  const { nube, duenia: a } = await conGente({ vieja: true }), v = await nuevo(nube, 'vieja', { raiz: ANTERIOR }); await sinc(v); igual(turno(quien(v, 'Ana')), ['2027-01-04', 3]); await sinc(a, a, v); igual('ultimaFecha' in quien(v, 'Ana'), false);
  cambia(v, 'Ana', { rol: 'Líder', vecesAsignado: 0, ultimaFecha: '' }); await sinc(v, a, v, a); igual([quien(a, 'Ana').rol, ...turno(quien(a, 'Ana'))], ['Líder', '2027-01-04', 3]); igual([turno(suRol(nube, 'Ana').record), sobran(suFila(nube, 'Ana'))], [['2027-01-04', 3], []]);
  nube.envios.length = 0; await sinc(v, a, v, a); igual(nube.envios.length, 0, 'no se lo pasan uno a otro');
});

await test('si le cerraron las comidas y la app aún no lo sabe, no toma por bueno lo que una versión anterior dejó en la persona', async () => {
  const { nube, duenia: a } = await conGente(), b = await nuevo(nube, 'socia'); nube.permisos.delete('socia'); nube.rpcCaida = 'raro'; Object.assign(suFila(nube, 'Ana').record, { vecesAsignado: 9000, ultimaFecha: '1999-01-01' }); suFila(nube, 'Ana').clientUpdatedAt = new Date(reloj.t + 500).toISOString();
  await sinc(b); nube.rpcCaida = ''; nube.permisos.add('socia'); await sinc(b, a, b); igual([turno(suRol(nube, 'Ana').record), turno(quien(a, 'Ana')), sobran(suFila(nube, 'Ana'))], [['2027-01-04', 3], ['2027-01-04', 3], []]);
});

await test('quitar a una persona quita lo suyo, aunque la quite quien no lo ve, y no revive si regresa', async () => {
  for (const cuenta of ['socia', 'otra']) {
    const { nube, duenia: a } = await conGente(), b = await nuevo(nube, cuenta); await sinc(b); baja(b, 'Ana'); await sinc(b, a); igual([!!quien(a, 'Ana'), suFila(nube, 'Ana').deleted, suRol(nube, 'Ana').deleted], [false, true, true], cuenta);
    igual(JSON.parse(a.memoria.get(COLA) || '[]'), []); alta(b, 'Ana'); await sinc(b, a, b); igual([turno(quien(a, 'Ana')), turno(suRol(nube, 'Ana').record)], [['', 0], ['', 0]]);
  }
});

await test('si alguien la quita y otro la corrige después, se queda con lo suyo de comidas', async () => {
  const { nube, duenia: a } = await conGente(), b = await nuevo(nube, 'socia'); await sinc(b); baja(b, 'Ana'); cambia(a, 'Ana', { rol: 'Líder' }); await sinc(b, a, b, a);
  for (const e of [a, b]) igual([quien(e, 'Ana')?.rol, ...turno(quien(e, 'Ana') || {})], ['Líder', '2027-01-04', 3]); igual([!!suRol(nube, 'Ana').deleted, turno(suRol(nube, 'Ana').record)], [false, ['2027-01-04', 3]]);
});

await test('Deshacer con lo de comidas: la semana, el puesto y una baja', async () => {
  const { nube, duenia: a } = await conGente(), b = await nuevo(nube, 'socia'); cambia(a, 'Ana', { ultimaFecha: '2027-01-11', vecesAsignado: 4 }); await sinc(a, b); a.App.undoLastChange(); igual(turno(quien(a, 'Ana')), ['2027-01-04', 3]); await sinc(a, b); igual(turno(quien(b, 'Ana')), ['2027-01-04', 3]);
  cambia(a, 'Ana', { rol: 'Líder' }); cambia(b, 'Ana', { vecesAsignado: 9 }); await sinc(b, a); a.App.undoLastChange(); igual([quien(a, 'Ana').rol, quien(a, 'Ana').vecesAsignado], ['Técnico', 9], 'lo que cambió otro equipo se queda');
  baja(a, 'Ana'); a.App.undoLastChange(); await sinc(a, b); igual([quien(b, 'Ana')?.vecesAsignado, suRol(nube, 'Ana').record?.vecesAsignado], [9, 9]);
  nube.sinSubida = true; cambia(b, 'Ana', { vecesAsignado: 10 }); b.entrar('otra'); pasa(); await b.sincronizar(); baja(b, 'Ana'); b.App.undoLastChange(); nube.sinSubida = false; await sinc(b); igual(suRol(nube, 'Ana').record.vecesAsignado, 9);
  b.entrar('socia'); await sinc(b, a); igual(quien(a, 'Ana').vecesAsignado, 10, 'quitarla y regresarla sin permiso no pierde lo que no había subido');
});

await test('dos ventanas: una genera la semana y otra cambia el puesto', () => {
  const fila = mas => ({ ...persona('Ana'), _supabaseId: idPersona('Ana'), _cloudUpdatedAt: '2027-01-01T00:00:00.000Z', _rolEn: '2027-01-01T00:00:00.000Z', ...mas }), base = f => ({ ...baseVacia(), meal: { ...baseVacia().meal, employees: [f] } });
  const mia = base(fila({ rol: 'Líder' })), suya = base(fila({ vecesAsignado: 5, _rolEn: '2027-01-02T00:00:00.000Z' })); juntarVentanas(base(fila()), mia, suya); const p = mia.meal.employees[0]; igual([p.rol, p.vecesAsignado, p._rolEn], ['Líder', 5, '2027-01-02T00:00:00.000Z']);
  const otra = base(fila({ vecesAsignado: 6 })); juntarVentanas(base(fila()), otra, base(fila({ rol: 'Líder', _cloudUpdatedAt: '2027-01-02T00:00:00.000Z' }))); igual([otra.meal.employees[0].rol, otra.meal.employees[0].vecesAsignado], ['Líder', 6], 'y al revés');
});

await test('limpiar duplicados lleva lo de comidas con su persona', () => {
  const f = (id, collection, record, hora) => ({ id, tipo: 'diario', datos: { _syncVersion: 1, collection, record, deleted: false, clientUpdatedAt: hora } }), T = ['2027-01-01T00:00:00.000Z', '2027-01-02T00:00:00.000Z'], limpio1 = { id: 1, nombre: 'Ana', activo: true };
  const rol = r => r.filas.filter(x => x.collection === 'meal.rol').map(x => [x.id, x.record.vecesAsignado]), bien = n => [[idRol(idPersona('Ana')), n]];
  const aparte = ensayar([f('a', 'meal.employees', limpio1, T[0]), f('b', 'meal.employees', { ...limpio1, id: 2 }, T[1]), f(idRol('a'), 'meal.rol', { vecesAsignado: 7 }, T[1]), f(idRol('b'), 'meal.rol', { vecesAsignado: 2 }, T[0]), f(idRol('z'), 'meal.rol', { vecesAsignado: 1 }, T[0])]); igual(rol(aparte), bien(7), 'el más reciente; el de quien ya no está no pasa');
  const dentro = ensayar([f('a', 'meal.employees', { ...limpio1, vecesAsignado: 7 }, T[0]), f('b', 'meal.employees', { ...limpio1, vecesAsignado: 8 }, T[1])]); igual(rol(dentro), bien(8)); igual(dentro.filas.filter(x => x.collection === 'meal.employees').map(x => 'vecesAsignado' in x.record), [false]); igual(dentro.conteo.find(c => c.coleccion === 'meal.rol'), { coleccion: 'meal.rol', antes: 2, despues: 1 });
});

// ---------- Tabla nueva ----------
await test('pasar a la tabla nueva sin permiso: lo cerrado se queda y, al entrar quien sí lo ve, cuadra', async () => {
  const { nube, duenia: a } = await armada(), b = await nuevo(nube, 'duenia'); await sinc(b); comida(b, 'sin subir'); b.entrar('otra'); await sinc(b);
  quitar(a, 'Ana'); await sinc(a); // su marca de borrado no pasa a la tabla nueva: solo se ve en la de antes
  limpiar(nube, a); await sinc(b, b); igual(aqui(b), 'Ana,Beto,sin subir', 'no se perdió nada'); igual(enNube(nube), 'Beto');
  const c = await reabrir(nube, b); await sinc(c); c.entrar('duenia'); await sinc(c); igual([aqui(c), enNube(nube)], ['Beto,sin subir', 'Beto,sin subir'], 'lo ya borrado no revive y lo que faltaba sube');
  await sinc(a, c); igual([aqui(a), valor(a), aqui(c)], ['Beto,sin subir', '100', 'Beto,sin subir']);
});

/** Como limpiar(), pero los registros cambian de identificador. */
const limpiarConOtros = (nube, e) => { limpiar(nube, e); let i = 0; [...nube.nuevas].forEach(([id, f]) => { if (!['meal.historial', 'meal.semanaActual'].includes(f.datos.collection)) return; const otro = '11111111-0000-4000-8000-' + String(++i).padStart(12, '0'); nube.nuevas.delete(id); nube.nuevas.set(otro, { ...f, id: otro }); }); };
await test('sin saber qué no ve la cuenta no se pasa a la tabla nueva', async () => {
  const { nube, duenia: a } = await armada(), b = await nuevo(nube, 'duenia'); await sinc(b); limpiarConOtros(nube, a); nube.rpcCaida = 'raro'; b.entrar('otra'); pasa(); assert.ok(!await b.sincronizar()); igual(b.App.services.nube.enUso(), b.App.services.nube.TABLA_VIEJA);
  nube.rpcCaida = ''; await sinc(b); igual(b.App.services.nube.enUso(), b.App.services.nube.TABLA_NUEVA); b.entrar('duenia'); await sinc(b, b); igual([aqui(b), enNube(nube)], ['Ana,Beto', 'Ana,Beto'], 'ni repetido ni perdido');
  const c = await nuevo(nube, 'duenia'); nube.rpcCaida = 'raro'; c.memoria.delete('SL_SUPABASE_TABLA_NUEVA_V1'); await sinc(c); igual(aqui(c), 'Ana,Beto', 'si ya había contestado vale eso');
});
if (ANTERIOR) await test('un equipo que pasó a la tabla nueva en 1.7.0 sin permiso: al actualizarse lo borrado no revive ni se repite', async () => {
  for (const borra of [false, true]) {
    const { nube, duenia: a } = await armada(); nube.permisos.add('vieja'); const v = await nuevo(nube, 'vieja', { raiz: ANTERIOR }); await sinc(v); nube.permisos.delete('vieja'); if (borra) { quitar(a, 'Ana'); await sinc(a); }
    limpiarConOtros(nube, a); await sinc(a, v); const c = await reabrir(nube, v); await sinc(c); c.entrar('duenia'); await sinc(c, a); const queda = borra ? 'Beto' : 'Ana,Beto'; igual([enNube(nube), aqui(c), aqui(a)], [queda, queda, queda]);
  }
});
await test('al pasar a la tabla nueva, lo de comidas sigue a su persona aunque cambie de identificador y no se vea', async () => {
  const { nube, duenia: a } = await conGente(), ana = idPersona('Ana'), mover = (tabla, de, a, mas) => { tabla.set(a, { ...tabla.get(de), id: a, ...mas }); tabla.delete(de); };
  [[ana, 'otra-ana'], [idRol(ana), idRol('otra-ana')]].forEach(([de, a]) => mover(nube.filas, de, a)); const b = await nuevo(nube, 'duenia'); igual([quien(b, 'Ana')._supabaseId, quien(b, 'Ana').vecesAsignado], ['otra-ana', 3]);
  nube.sinSubida = true; cambia(b, 'Ana', { vecesAsignado: 8 }); nube.sinSubida = false; b.entrar('otra'); await sinc(b); limpiar(nube, a); [[ana, 'otra-ana'], [idRol(ana), idRol('otra-ana')]].forEach(([a, de]) => mover(nube.nuevas, de, a, { de_antes: [de] }));
  await sinc(b); igual([quien(b, 'Ana')._supabaseId, quien(b, 'Ana').vecesAsignado], [ana, 8]); b.entrar('duenia'); await sinc(b, a); igual([quien(a, 'Ana').vecesAsignado, arriba(nube, 'meal.rol').length], [8, 2]);
});

// ---------- Al azar ----------
/** Dos cuentas con permiso, una sin permiso y una 1.7.0 sin permiso, con cortes, cambios de cuenta y de permiso, respaldos y Deshacer. La última acción de quien sí ve es la que vale. Una de cada tres empieza con una nube de una versión anterior. */
async function ronda(semilla) {
  let s = semilla * 7919 + 1; const azar = n => (s = (s * 48271) % 2147483647) % n;
  const nube = nubeCon('duenia', 'socia'), es = [], vivas = new Set(), archivos = [], intentos = []; let ultimo = '', n = 0, ajenos = 0, fugas = 0; const deVieja = semilla % 3 === 0, tocaron = new Map(), sueltas = new Set();
  nube.alGuardar = (f, usuario) => { if (CERRADOS.includes(f.datos.collection) && !nube.permisos.has(usuario)) ajenos++; };
  // La nube como la ve cada equipo: se anota si manda algo que él mismo ya sabe que está cerrado.
  const leer = async t => { const r = await nube.leer(t), { usuario } = JSON.parse(t); if (!deVieja && !nube.permisos.has(usuario) && /"ultimaFecha":"2027/.test(r)) fugas++; return r; };
  const suya = i => ({ leer, rpc: (...a) => nube.rpc(...a), escribir: (texto, ...a) => { if (es[i] && !es[i].vieja && JSON.parse(texto).some(f => es[i].App.cerrados().includes(f.datos.collection))) intentos.push(i); return nube.escribir(texto, ...a); } });
  const primera = await nuevo(nube, 'duenia'); alta(primera, 'Ana', 'Beto', 'Carla'); ['Ana', 'Beto', 'Carla'].forEach(x => { cambia(primera, x, { ultimaFecha: '2027-01-01', vecesAsignado: 1 }); tocaron.set(x, 1); }); await sinc(primera);
  if (deVieja) ['Ana', 'Beto', 'Carla'].forEach(x => { Object.assign(suFila(nube, x).record, suRol(nube, x).record); nube.filas.delete(idRol(idPersona(x))); });
  for (const [usuario, mas] of [['duenia'], ['socia'], ['otra'], ['vieja', ANTERIOR ? { raiz: ANTERIOR } : {}]]) es.push(Object.assign(await nuevo(suya(es.length), usuario, mas), { vieja: usuario === 'vieja' }));
  const ve = e => !e.vieja && !e.App.cerrados().length, ids = e => new Set(e.App.state.db.meal.historial.map(r => r.empleado)), gente = e => e.App.state.db.meal.employees, foto = e => JSON.stringify([e.App.state.db.meal.historial, e.memoria.get(FIN), gente(e).filter(p => !sueltas.has(p.nombre)).map(p => [p.nombre, ...DE_COMIDAS.map(c => p[c])]).sort()]);
  /** Lo que cambió en pantalla es lo que esa persona hizo. */
  const hace = async (e, accion) => { const antes = ids(e), turnos = new Map(gente(e).map(p => [p.nombre, p.vecesAsignado])); await accion(); gente(e).forEach(p => { if (p.vecesAsignado !== turnos.get(p.nombre)) tocaron.set(p.nombre, p.vecesAsignado); }); const hoy = ids(e); antes.forEach(x => { if (!hoy.has(x)) vivas.delete(x); }); hoy.forEach(x => { if (!antes.has(x)) vivas.add(x); }); };
  const pasos = {
    crea: async e => { if (ve(e)) await hace(e, () => comida(e, 'c' + ++n)); else if (e.vieja) comida(e, 'ajena' + ++n); },
    borra: async e => { const r = e.App.state.db.meal.historial; if (!r.length) return; const cual = r[azar(r.length)].empleado; if (ve(e)) await hace(e, () => quitar(e, cual)); else if (e.vieja) quitar(e, cual); },
    costo: async e => { if (ve(e)) { costo(e, ++n); ultimo = String(n); } else if (e.vieja) costo(e, 9000 + ++n); },
    turno: async e => { const p = gente(e)[azar(gente(e).length)]; if (ve(e)) await hace(e, () => cambia(e, p.nombre, { ultimaFecha: '2027-02-01', vecesAsignado: ++n })); else if (e.vieja) cambia(e, p.nombre, { ultimaFecha: '1999-01-01', vecesAsignado: 9000 + ++n }); },
    puesto: async e => cambia(e, gente(e)[azar(gente(e).length)].nombre, { especialidad: 'e' + ++n }),
    gente: async e => { const nombre = ['Nadia', 'Omar'][azar(2)]; sueltas.add(nombre); if (quien(e, nombre)) baja(e, nombre); else alta(e, nombre); },
    paro: async e => paro(e, 'p' + ++n),
    deshacer: async e => { pasa(); const antes = foto(e); if (ve(e)) await hace(e, () => e.App.undoLastChange()); else { e.App.undoLastChange(); if (!e.vieja) igual(foto(e), antes, 'Deshacer tocó lo cerrado'); } },
    sincronizar: async e => { nube.sinSubida = azar(5) === 0; nube.cortarEn = azar(6) ? 0 : 1 + azar(3); nube.rpcCaida = azar(6) ? '' : 'Failed to fetch'; pasa(); await e.sincronizar(); nube.sinSubida = false; nube.cortarEn = 0; nube.rpcCaida = ''; },
    juntos: async () => { pasa(); await Promise.all(es.map(e => e.sincronizar())); },
    cuenta: async (e, i) => { if (!e.vieja) e.entrar(['duenia', 'socia', 'otra'][(i + azar(3)) % 3]); },
    permiso: async () => { const mover = () => { if (!nube.permisos.delete('socia')) nube.permisos.add('socia'); }; if (azar(2)) mover(); else nube[azar(2) ? 'alLeer' : 'alEscribir'] = () => { nube.alLeer = nube.alEscribir = null; mover(); }; },
    tabla: async e => { if (!nube.nuevas && !azar(3)) limpiar(nube, e); },
    abrir: async (e, i) => { es[i] = null; es[i] = Object.assign(await reabrir(suya(i), e, e.vieja && ANTERIOR ? { raiz: ANTERIOR } : {}), { vieja: e.vieja }); },
    respaldo: async e => { if (e.vieja) return; const t = respaldo(e); if (e.App.cerrados().length && /"ultimaFecha"|"vecesAsignado"|_rolEn/.test(t)) fugas++; archivos.push(t); },
    importar: async (e, i) => {
      if (e.vieja || !archivos.length) return; const como = azar(2) ? 'restaurar' : 'juntar';
      // Con permiso, dejar el equipo igual que un archivo quita a propósito lo que no había subido: aquí solo se hace con todo arriba.
      if (ve(e)) { pasa(); if (!await e.sincronizar() || !ve(e) || JSON.parse(e.memoria.get(COLA) || '[]').length) return; }
      const antes = foto(e), veia = ve(e) || nube.permisos.has(e.memoria.get('prueba-sesion')) || nube.alLeer || nube.alEscribir; es[i] = null; es[i] = Object.assign(await importar(suya(i), e, archivos[azar(archivos.length)], como), { vieja: false }); if (!veia) igual(foto(es[i]), antes, 'importar tocó lo cerrado');
    },
  };
  // Deshacer y la tabla nueva, en rondas aparte: al pasar, lo que ya es igual en la nube toma la hora de la nube, y un borrado de otro equipo que se deshizo aquí podría valer. Así es desde la 1.4.0.
  const orden = ['crea', 'crea', 'crea', 'borra', 'costo', 'turno', 'turno', 'puesto', 'gente', 'paro', semilla % 2 ? 'deshacer' : 'tabla', 'sincronizar', 'sincronizar', 'sincronizar', 'sincronizar', 'juntos', 'cuenta', 'cuenta', 'permiso', 'abrir', 'respaldo', 'importar'];
  const hechos = []; for (let i = 0; i < 50; i++) { const k = orden[azar(orden.length)], q = azar(4); hechos.push(k + q); await pasos[k](es[q], q); }
  nube.alLeer = nube.alEscribir = null; nube.permisos.add('socia'); es.forEach(e => { if (!e.vieja) e.entrar('duenia'); });
  for (let v = 0; v < 4; v++) await sinc(...es);
  const debe = [...vivas].sort().join(), ven = es.filter(e => !e.vieja);
  const filas = [...enUso(nube).values()].map(f => f.datos).filter(d => !d.deleted), personas = e => JSON.stringify(gente(e).map(({ _supabaseId, _cloudUpdatedAt, _rolEn, id, ...p }) => [p.nombre, p.especialidad, p.vecesAsignado, p.ultimaFecha]).sort()); // eslint-disable-line no-unused-vars
  const sobra = filas.filter(d => d.collection === 'meal.employees' && sobran(d).length).length + Math.abs(filas.filter(d => d.collection === 'meal.rol').length - gente(es[0]).length), turnoMal = [...tocaron].filter(([x, v]) => !sueltas.has(x) && (suRol(nube, x)?.record?.vecesAsignado !== v || ven.some(e => quien(e, x)?.vecesAsignado !== v))).length + ven.filter(e => personas(e) !== personas(es[0])).length;
  const r = { fugas, sobra, turnoMal, perdidas: enNube(nube) === debe ? 0 : 1, distintos: ven.filter(e => aqui(e) !== debe || valor(e) !== ultimo || paros(e) !== paros(es[0])).length, costo: costoEnNube(nube) === ultimo ? 0 : 1, ajenos, intentos: intentos.length };
  nube.envios.length = 0; await sinc(...ven); return { ...r, deMas: nube.envios.length, detalle: semilla + ': ' + enNube(nube) + ' / ' + debe + ' / ' + hechos.join(' ') };
}
{
  const inicio = Date.now(), total = { fugas: 0, sobra: 0, turnoMal: 0, perdidas: 0, distintos: 0, costo: 0, ajenos: 0, intentos: 0, deMas: 0 }, hasta = Number(process.env.RONDAS) || 90; let rondas = Number(process.env.DESDE) || 0, mala = ''; const primera = rondas;
  while (rondas < primera + hasta && Date.now() - inicio < (Number(process.env.SEGUNDOS) || 15) * 1000) { const r = await ronda(++rondas); Object.keys(total).forEach(k => { total[k] += r[k]; }); if (!mala && Object.keys(total).some(k => r[k])) mala = JSON.stringify(r); }
  await test(`dos con permiso, una sin permiso y una ${ANTERIOR ? '1.7.0' : 'más'} al azar: ${rondas - primera} rondas, ${total.perdidas} con algo perdido o revivido, ${total.ajenos} cambios de quien no ve, ${total.fugas} datos de la semana a su vista, ${total.intentos} envíos indebidos`, () => { igual(total, { fugas: 0, sobra: 0, turnoMal: 0, perdidas: 0, distintos: 0, costo: 0, ajenos: 0, intentos: 0, deMas: 0 }, mala); assert.ok(rondas - primera >= 10); });
}

console.log(`\n${passed} pruebas de permisos OK`);
