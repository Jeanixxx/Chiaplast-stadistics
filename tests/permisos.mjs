// Pruebas en navegador de costos y comidas solo para las cuentas elegidas. Nube falsa dentro de este proceso; no se conecta a nada.
import { readFile } from 'node:fs/promises';
import { Nube, espera, preparar } from './apoyo/navegador.mjs';

const { equipo, check, caso, terminar, conPantalla } = await preparar('permisos');
const CLAVES = ['config.finanzas', 'meal.historial', 'meal.semanaActual', 'meal.rol'], AVISO = 'Costos y comidas: solo con permiso';
const BASE = { machines: [], listaUnica: 1, catalogo: [], history: [], pmChecks: [], workOrders: [], events: [], negligencia: [{ fecha: '2027-01-04', machine: 'BM-2', pieza: 'Balero', jefe: 'Jefe 1', horas: 3, just: 'Sin compra' }],
  meal: { employees: [{ id: 1, nombre: 'Ana Prueba', grupo: 'A', turnoNoche: false, enCapacitacion: false, ausencias: '', ultimaFecha: '2027-01-08', vecesAsignado: 1, activo: true }], config: { numSemana: 1, nextId: 20 },
    historial: [{ fecha: '2027-01-08', dia: 'Viernes', turno: 'Mañana', empleado: 'Comió Ayer' }], semanaActual: [{ dia: 'Lunes', fecha: '2027-01-11', manana: 'Le Toca Hoy', tarde: 'SIN DISPONIBLE' }] } };
const CON_DATOS = { SL_CMMS_DB_v2: JSON.stringify(BASE), SL_FIN_CONFIG: JSON.stringify({ costoRefaccion: '4321', costoHora: '90', perdidaProd: '700', multas: '5', horasHombre: '2', horasDe: 'mano', v: 2 }) };
const nubeCon = (...conPermiso) => Object.assign(new Nube(), { permisos: new Set(conPermiso), cuentas: { 'duenia@ejemplo': 'duenia', 'otra@ejemplo': 'otra' } });
const quieto = async e => { await e.sincronizar(); await espera(60); };
const abrir = async (nube, usuario, guardado = {}) => { const e = await equipo(nube, { fecha: '2027-01-10T10:00', guardado: { ...guardado, 'prueba-sesion': usuario } }); await e.page.waitForFunction(() => /completada|Error/.test(document.getElementById('supabaseSyncStatus').textContent)); await espera(60); return e; };
const acabar = async (...es) => { check(es.every(e => !e.errores.length), 'sin errores ' + es.flatMap(e => e.errores).slice(0, 2).join(' | ')); await Promise.all(es.map(e => e.context.close())); };
/** Lo que se ve del menú: pantallas escondidas, aviso y pantalla abierta. */
const menu = e => e.page.evaluate(() => { const a = document.getElementById('avisoCerrados'); return { escondidas: [...document.querySelectorAll('.nav [data-view].cerrado')].map(b => b.dataset.view).join(), aviso: a.classList.contains('cerrado') ? '' : a.textContent, vista: document.querySelector('.view.active').id, informe: !document.getElementById('reportIncMeal').closest('label').classList.contains('cerrado') }; });
const ver = async e => JSON.stringify(await menu(e)), SIN = vista => JSON.stringify({ escondidas: 'comidas,financiero', aviso: AVISO, vista, informe: false }), CON = vista => JSON.stringify({ escondidas: '', aviso: '', vista, informe: true });
const guardado = e => e.page.evaluate(() => JSON.stringify([JSON.parse(localStorage.getItem('SL_CMMS_DB_v2')).meal, localStorage.getItem('SL_FIN_CONFIG')]));
const textoDe = (e, id) => e.page.evaluate(x => { const s = document.getElementById(x); return s.textContent + [...s.querySelectorAll('input')].map(i => i.value).join(' '); }, id);
const entrar = async (e, correo) => { await e.poner({ supabaseEmail: correo, supabasePassword: 'inventada' }); await e.page.evaluate(() => document.getElementById('cpLoginForm').dispatchEvent(new Event('submit', { cancelable: true }))); await e.despejar(); await espera(500); await quieto(e); };

await caso('1) Sin permiso: no están en el menú, se dice, y no se llega por otro lado', async () => {
  const nube = nubeCon('duenia'), d = await abrir(nube, 'duenia', CON_DATOS); await quieto(d); check(await ver(d) === CON('dashboard'), 'con permiso todo sigue como hoy');
  await d.ir('comidas'); await d.poner({ m_lunes: '2027-01-11' }); await d.page.evaluate(() => generarSemanaComidas()); await quieto(d); check(!/ultimaFecha|2027-01-1/.test(JSON.stringify(nube.de('meal.employees').map(f => f.datos.record))) && /"ultimaFecha":"2027-01-1/.test(JSON.stringify(nube.de('meal.rol'))), 'al generar la semana, la lista de personas no dice a quién le tocó');
  const e = await abrir(nube, 'otra', { SL_CMMS_STATE: JSON.stringify({ area: '__ALL__', period: 'day', view: 'comidas' }) }); check(await ver(e) === SIN('dashboard'), 'sin permiso: ' + await ver(e));
  await e.ir('comidas'); check((await menu(e)).vista === 'dashboard', 'su botón lleva al Dashboard'); await e.ir('financiero'); check((await menu(e)).vista === 'dashboard', 'el otro también');
  await e.ir('negligencia'); check((await menu(e)).vista === 'negligencia' && /Balero/.test(await e.texto('negligenciaTable')), 'Gestión financiera sigue igual');
  await e.ir('equipo'); const t = await textoDe(e, 'equipo'); check(/Ana Prueba/.test(t) && !/Comió|Toca/.test(t), 'Equipo enseña a las personas y nada de las comidas');
  const antes = await guardado(e); await e.page.evaluate(() => { generarSemanaComidas(); archivarSemanaComidas(); recalcularComidas(); renderFinanciero(); usarHorasRealesFin(); copiarFinanciero(); exportarFinancieroPDF(); }); await espera(60);
  check(await guardado(e) === antes && !await e.texto('mealBoard') && !/Falta capturar/.test(await e.texto('toast')), 'llamarlas directo no hace nada');
  const abierto = nubeCon('duenia'); abierto.cerrados = ['negligencia', 'tipo.nuevo']; const g = await abrir(abierto, 'otra'), m = await menu(g); check(m.escondidas === 'negligencia' && m.aviso === 'Costos y otros datos: solo con permiso', 'la lista la pone la nube: ' + m.aviso);
  await acabar(d, e, g);
});

await caso('2) Se quita y se da el permiso con la app abierta', async () => {
  const nube = nubeCon('duenia', 'otra'), e = await abrir(nube, 'otra', CON_DATOS); await quieto(e); const antes = await guardado(e), arriba = () => JSON.stringify(CLAVES.map(k => nube.de(k).map(f => f.datos))), subido = arriba();
  check(nube.de('meal.historial').length === 1 && nube.de('config.finanzas').length === 1, 'subió lo suyo');
  await e.ir('comidas'); nube.permisos.delete('otra'); await quieto(e); check(await ver(e) === SIN('dashboard'), 'desaparece y pasa al Dashboard');
  check(!/Comió|Toca/.test(await textoDe(e, 'comidas')) && !/4321|4,321/.test(await textoDe(e, 'financiero')), 'tampoco queda escrito en la página');
  check(!/2027-01-08/.test(await e.page.evaluate(() => [...document.querySelectorAll('input')].filter(i => i.type === 'date' && i.closest('#comidas')).map(i => i.value).join())), 'ni la última fecha de cada persona');
  await e.evento('banda floja'); await quieto(e); check(await guardado(e) === antes && arriba() === subido, 'guardar otra cosa no toca lo escondido, ni aquí ni en la nube');
  const q = await abrir(Object.assign(new Nube(), { sinBuzon: 'red' }), 'otra', await e.page.evaluate(() => ({ ...localStorage }))); check(await ver(q) === SIN('dashboard') && !/4321/.test(await textoDe(q, 'financiero')) && !/Comió/.test(await textoDe(q, 'comidas')), 'al abrir sin red ya está escondido');
  await espera(1600); nube.permisos.add('otra'); await e.page.evaluate(() => { window.dispatchEvent(new Event('focus')); }); await e.page.waitForFunction(() => !document.querySelector('.nav [data-view].cerrado')); await espera(300); check(await ver(e) === CON('dashboard'), 'regresa al volver a la ventana, sin recargar'); await e.ir('comidas'); check(/Le Toca Hoy/.test(await e.texto('mealBoard')) && /Comió Ayer/.test(await e.texto('mealHistTable')), 'con sus datos'); await e.ir('financiero'); check(await e.valor('finCostoRefaccion') === '4321', 'y el costo');
  await quieto(e); check(await guardado(e) === antes && arriba() === subido, 'nada cambió'); await acabar(e, q);
});

await caso('3) Otra cuenta en la misma computadora', async () => {
  const nube = nubeCon('duenia'), e = await abrir(nube, 'duenia', CON_DATOS); await quieto(e); const antes = await guardado(e);
  const salir = async () => { await e.tocar('supabaseSignOut'); await e.page.waitForFunction(() => document.querySelector('#modal.open #cierreSolo')); const t = await e.texto('modalBody'); await e.tocar('cierreSolo'); await e.page.waitForFunction(() => !document.getElementById('chiaplastAuthGate').hidden); return t; };
  check(/La nube ya tiene todo lo de este equipo/.test(await salir()), 'con permiso cierra como hoy'); nube.alLeer = () => { nube.vioAntes = true; };
  await entrar(e, 'otra@ejemplo'); check(await ver(e) === SIN('dashboard') && await guardado(e) === antes, 'la otra cuenta no las ve; siguen guardadas');
  const t = await salir(); check(/lo que esta cuenta ve en este equipo/.test(t) && /también hay costos y comidas, que esta cuenta no ve. No van en el respaldo/.test(t), 'antes de borrar el equipo se dice que hay algo más');
  await entrar(e, 'duenia@ejemplo'); check(await ver(e) === CON('dashboard') && await guardado(e) === antes, 'y a la dueña le regresan'); await acabar(e);
});

if (conPantalla) await caso('6) Informe PDF', async () => {
  const nube = nubeCon('duenia', 'otra'), e = await abrir(nube, 'otra', CON_DATOS); await quieto(e);
  const informe = async () => { await e.ir('informes'); await e.page.evaluate(() => { ['Dash', 'Mach', 'Team', 'Pm', 'Events', 'Parts'].forEach(x => { document.getElementById('reportInc' + x).checked = false; }); document.getElementById('reportIncMeal').checked = true; }); const [d] = await Promise.all([e.page.waitForEvent('download'), e.page.evaluate(() => { descargarInforme(); })]); return readFile(await d.path(), 'latin1'); };
  check(/Rol de comidas/.test(await informe()), 'con permiso el rol sale en el PDF');
  nube.permisos.delete('otra'); await quieto(e); const pdf = await informe(); check(/Informe de mantenimiento/.test(pdf) && !/Rol de comidas|Le Toca/.test(pdf), 'sin permiso no sale, aunque la casilla estuviera marcada'); await acabar(e);
});

await caso('4) Respaldo', async () => {
  const nube = nubeCon('duenia', 'otra'), e = await abrir(nube, 'otra', CON_DATOS); await quieto(e); const completo = await e.respaldo(); await e.poner({ mh_fecha: '2027-01-09', mh_nombre: 'Después del respaldo' }); await e.page.evaluate(() => agregarHistorialComida()); await quieto(e); nube.permisos.delete('otra'); await quieto(e);
  const texto = await e.respaldo(); check(!/Comió|Toca|Después|4321/.test(texto) && JSON.parse(texto).conteo.sin.join() === CLAVES.join(), 'el respaldo no los trae y lo dice'); check(/Respaldo descargado, sin costos ni comidas/.test(await e.texto('toast')), 'y se avisa');
  const antes = await guardado(e), v = await e.ventana(completo); check(!('meal.historial' in v) && !('meal.semanaActual' in v) && /Se quedan como están en este equipo: costos y comidas. Esta cuenta no los ve./.test(await e.texto('modalBody')), 'importar uno completo no los cuenta');
  await e.tocar('importarIgual'); await espera(4500); await quieto(e); check(!/comidas: |Rol de la semana/.test(e.preguntas.join()) && await guardado(e) === antes && await ver(e) === SIN('dashboard'), 'ni los cambia'); await acabar(e);
});

await caso('5) Limpiar duplicados y choques', async () => {
  const nube = nubeCon('duenia'), choque = { coleccion: 'meal.historial', id: 'x', aqui: { empleado: 'Comió Ayer' }, nube: { empleado: 'Otro' }, gana: 'nube' };
  nube.nuevas = new Map(); const e = await abrir(nube, 'otra', { ...CON_DATOS, SL_CHOQUES_TABLA_NUEVA_V1: JSON.stringify([choque]) });
  const ensayar = async () => { await e.page.evaluate(() => { const c = document.getElementById('limpieza'); if (c.hidden) abrirLimpieza(); ensayarLimpieza(); }); await e.page.waitForFunction(() => document.querySelector('#limpieza [role=status]') && !/Leyendo/.test(document.getElementById('limpieza').textContent)); return e.texto('limpieza'); };
  await e.ir('tarjetas'); check(!/Comió/.test(await e.texto('mdbAvisos')), 'un choque de comidas no se enseña');
  check(/Esta cuenta no ve costos ni comidas. Hazlo con una cuenta que sí los vea, para no dejar nada fuera./.test(await ensayar()), 'la limpieza no la hace quien no ve todo');
  nube.permisos.add('otra'); check(/Ensayo listo/.test(await ensayar()) && /Historial de comidas/.test(await e.texto('limpieza')), 'con permiso sí'); await e.ir('dashboard'); await e.ir('tarjetas'); check(/Comió/.test(await e.texto('mdbAvisos')), 'y ve su choque');
  nube.permisos.delete('otra'); await quieto(e); check(!/Historial de comidas/.test(await e.texto('limpieza')), 'al quitárselo el ensayo desaparece'); nube.permisos.add('otra'); await quieto(e);
  nube.rpcCaida = 'raro'; check(/No se pudo comprobar si esta cuenta ve todo/.test(await ensayar()), 'sin respuesta no se hace'); check(!nube.nuevas.size, 'la tabla nueva sigue vacía');
  nube.rpcCaida = ''; await quieto(e); await ensayar(); nube.soloLectura = true; await e.page.evaluate(() => { pasarLimpieza(); }); await e.page.waitForFunction(() => /Listo: |No coincide|No se cambió nada\./.test(document.querySelector('#limpieza [role=status]')?.textContent || '')); await espera(300);
  const marca = [...nube.nuevas.values()].find(f => f.datos.lista)?.datos; check(!!marca && marca.conteo.some(c => c.coleccion === 'meal.employees') && !marca.conteo.some(c => [...CLAVES, 'negligencia'].includes(c.coleccion)) && marca.registros === marca.conteo.reduce((a, c) => a + c.despues, 0), 'la marca de la tabla nueva no dice cuántos costos ni comidas hay: ' + JSON.stringify(marca?.conteo.map(c => c.coleccion))); check(nube.nueva('meal.rol').length === 1, 'y lo de comidas de la persona pasó'); await acabar(e);
});

await terminar();
