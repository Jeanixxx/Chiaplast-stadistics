// Pruebas en navegador de la etapa 6: preventivos que llegan solos de las tablets, tarjeta «Tablets», recorridos del día, cuenta de tablet y nube de prueba.
// Nube falsa dentro de este proceso; no se conecta a nada.
import { readFile } from 'node:fs/promises';
import { Nube, espera, preparar } from './apoyo/navegador.mjs';

const { equipo, check, caso, terminar } = await preparar('etapa6');
const FECHA = '2027-01-15T10:00', DIA = '2027-01-15', T = n => new Date(Date.UTC(2027, 0, 15, 12, 0, n)).toISOString();
const reg = (mas = {}) => ({ v: 1, id: 'captura-1', folio: 'MTTO-2027-K7-1', revision: 1, maquinaId: 'DIM:BM-1', fecha: DIA, hora: '08:40', inicio: null, fin: null, minutos: 150, estado: 'liberada', resultado: 'Bien', ccm: '', hizo: 'Técnico 1', libero: '', puntos: [], mediciones: [], pruebas: [], grasera: null, hz: null, fallas: 0, piezas: [], observaciones: '', comentarios: '', firmas: {}, fotos: 0, origen: 'informes', creado: T(0), modificado: T(0), baja: false, ...mas });
const ren = (mas = {}) => { const r = reg(mas); return { llave: ['preventivo', r.id, r.revision, r.modificado].join('|'), clase: 'preventivo', fecha: r.fecha, registro: r }; };
/** Una máquina de un recorrido, como la manda la tablet. */
const rec = (n, mas = {}, folio = 'LOTE-1') => ({ llave: `recorrido|${folio}|${n}`, clase: 'recorrido', fecha: mas.fecha || DIA, registro: { v: 1, id: folio + '|' + n, folio, lugar: n, de: 2, fecha: DIA, hora: '08:0' + (n % 10), maquinaId: 'DIM:BM-' + n, maquina: 'BM-' + n, area: 'DIM', estado: 'Operando', fallas: 0, observaciones: '', reporto: 'Técnico 2', filas: [['Seguridad', '', 1], ['Guardas', 'SÍ'], ['Motor', '', 1], ['Ruido', 'NO', 0]], creado: T(0), ...mas } });
const TABLET = { nombre: 'Tablet DIM', activa: true, equipo: 'K7', version: '1.5.0', pendientes: 0, visto_en: new Date(2027, 0, 15, 9, 56).toISOString(), ultimo_envio: null };
const nubeCon = (...renglones) => { const n = Object.assign(new Nube(), { buzon: [], tablets: [{ ...TABLET }] }); n.dejar(...renglones); return n; };
const acabar = async (...es) => { check(es.every(e => !e.errores.length), 'sin errores ' + es.flatMap(e => e.errores).slice(0, 2).join(' | ')); await Promise.all(es.map(e => e.context.close())); };
const abrir = async (nube, mas = {}) => { const e = await equipo(nube, { sesion: true, fecha: FECHA, ...mas }); await e.page.waitForFunction(() => /completada|Error/.test(document.getElementById('supabaseSyncStatus').textContent)); await espera(60); return e; };
const quieto = async e => { await e.sincronizar(); await espera(60); };
const ver = async e => (await e.db()).pmChecks.map(r => r.id + ':' + (r.revision || 1)).sort().join();
const tarjeta = (e, vista = 'mtPreventive') => e.page.evaluate(v => document.querySelector(`#${v} [data-tablets]`).textContent.replace(/\s+/g, ' ').trim(), vista);
const aviso = e => e.texto('toast');
const dia = async e => { await e.page.waitForFunction(() => document.getElementById('recActualizar').textContent === 'Actualizar'); return e.texto('recCuerpo'); };
const filas = e => e.page.evaluate(() => [...document.querySelectorAll('.rec-area')].map(a => a.querySelector('h3').textContent.trim() + ': ' + [...a.querySelectorAll('.rec-fila strong')].map(x => x.textContent).join()));

await caso('1) Llegan solos: tablero, lista y un aviso por vuelta; repetir no dice nada', async () => {
  const nube = nubeCon(ren(), ren({ id: 'b', maquinaId: 'DIM:BM-2', folio: 'MTTO-2027-K7-2', hizo: '=HYPERLINK(1)' })), e = await abrir(nube);
  check(await aviso(e) === 'Llegaron 2 preventivos de las tablets', 'avisa: ' + await aviso(e));
  await e.ir('mtPreventive');
  check(/MTTO-2027-K7-1/.test(await e.texto('mtPmRows')) && /MTTO-2027-K7-2/.test(await e.texto('mtPmRows')), 'se ven en Últimas ejecuciones sin tocar nada');
  await e.ir('mtCalendar'); check(await e.page.evaluate(() => document.querySelectorAll('#mtPmPlant .is-done').length) === 2, 'y en el tablero del mes');
  const [csv] = await Promise.all([e.page.waitForEvent('download'), e.page.evaluate(() => { window.mtPmCsv(); })]);
  check((await readFile(await csv.path(), 'utf8')).includes('"\'=HYPERLINK(1)"'), 'en el CSV, un texto de la tablet que parece fórmula queda como texto');
  await e.page.evaluate(() => { document.getElementById('toast').textContent = ''; }); await quieto(e);
  check(await aviso(e) === '' && await ver(e) === 'b:1,captura-1:1', 'volver a leer no avisa ni repite');
  await e.page.evaluate(() => window.undoLastChange());
  check(/No hay cambios para deshacer/.test(await aviso(e)) && await ver(e) === 'b:1,captura-1:1', 'Deshacer no los quita');
  nube.dejar(ren({ revision: 2, modificado: T(50), minutos: 20 }));
  await e.page.evaluate(() => window.nubeAvisar('chiaplast_tablet_envios', { clase: 'preventivo' }));
  await e.aviso('Llegó 1 preventivo de las tablets');
  await e.ir('mtPreventive'); await e.page.evaluate(() => { [...document.querySelectorAll('#mtPmRows tr')].find(t => /BM-1/.test(t.textContent)).click(); });
  check(/Revisión 2/.test(await e.texto('modalBody')) && /Ver revisión 1/.test(await e.texto('modalBody')), 'en tiempo real llega la corrección, con la revisión 1 guardada');
  await e.page.evaluate(() => window.closeModal());
  const otro = await abrir(nube, { conBuzon: false });
  check(await ver(otro) === 'b:1,captura-1:2', 'un equipo sin actualizar lo recibe por la tabla de siempre');
  await acabar(e, otro);
});

await caso('2) Cada 2 minutos con la app a la vista, aunque no haya tiempo real', async () => {
  const nube = nubeCon(), e = await abrir(nube), lecturas = nube.lecturas, mirar = () => e.page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
  await mirar(); await espera(100); const antes = nube.lecturasBuzon;
  check(nube.lecturas === lecturas, 'recién leído no vuelve a preguntar');
  await e.reloj('2027-01-15T10:03'); await mirar(); await espera(200);
  check(nube.lecturasBuzon > antes && nube.lecturas === lecturas, 'sin nada nuevo no baja toda la nube');
  nube.dejar(ren()); await e.reloj('2027-01-15T10:06'); await mirar();
  await e.aviso('Llegó 1 preventivo'); check(await ver(e) === 'captura-1:1', 'con algo nuevo, lo trae');
  await acabar(e);
});

await caso('3) Tarjeta «Tablets»: cada estado con su palabra, en las dos pantallas', async () => {
  const nube = nubeCon(); nube.tablets = [{ ...TABLET }, { ...TABLET, nombre: 'Tablet <b>CAM</b>', pendientes: 3 }, { ...TABLET, nombre: 'Tablet EXT', visto_en: new Date(2027, 0, 13, 18, 12).toISOString() }, { ...TABLET, nombre: 'Tablet vieja', activa: false }, { ...TABLET, nombre: 'Tablet nueva', visto_en: null, version: '' }];
  const e = await abrir(nube); await e.ir('mtPreventive');
  const t = await tarjeta(e);
  check(/Tablet DIMAl corrienteÚltima señal: hace 4 min · sin pendientes · Informes 1\.5\.0/.test(t), 'al corriente: ' + t);
  check(/Tablet <b>CAM<\/b>Faltan 3 por enviar/.test(t) && /Tablet EXTMás de un día sin señalÚltima señal: 13 ene 6:12 p\. m\./.test(t) && /Tablet viejaDesactivada/.test(t) && /Tablet nuevaSin conectarTodavía no manda señal/.test(t), 'pendientes, sin señal, desactivada y sin conectar');
  const colores = await e.page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#mtPreventive .tablet')].map(x => [x.querySelector('strong').textContent, x.querySelector('.badge').className])));
  check(['Tablet DIM', 'Tablet <b>CAM</b>', 'Tablet EXT', 'Tablet vieja'].map(n => colores[n]).join() === 'badge b-ok,badge b-warn,badge b-warn,badge b-gris', 'verde, ámbar y gris donde toca: ' + JSON.stringify(colores));
  await e.ir('mtDaily'); check(await tarjeta(e, 'mtDaily') === t, 'dice lo mismo en Chequeo diario');
  nube.dejar(ren({ id: 'malo', folio: 'MTTO-MALO', fecha: '2027-02-31' }), ren({ id: 'nuevo', v: 2 })); await quieto(e);
  check(/1 preventivo llegó dañado y no se guardó: MTTO-MALO/.test(await tarjeta(e)) && /versión más nueva de Informes.*Actualiza Statistics/.test(await tarjeta(e)), 'dice lo que no se pudo leer: ' + await tarjeta(e));
  nube.sinBuzon = 'red'; await quieto(e);
  check(/Sin internet\. Así estaban hace/.test(await tarjeta(e)) && /Tablet DIM/.test(await tarjeta(e)), 'sin red enseña lo último que supo');
  await acabar(e);
  const vacia = await abrir(new Nube()); await vacia.ir('mtPreventive');
  check(/Todavía no hay tablets conectadas\. Los preventivos se siguen trayendo con el archivo de Informes\./.test(await tarjeta(vacia)) && /completada/.test(await vacia.texto('supabaseSyncStatus')), 'sin buzón en la nube lo dice y la sincronización sigue');
  const sin = await equipo(undefined, { fecha: FECHA }); await sin.ir('mtPreventive'); check(/Entra con tu cuenta/.test(await tarjeta(sin)), 'sin sesión también lo dice');
  await acabar(vacia, sin);
});

await caso('4) Recorridos del día: por área, con falla primero, detalle y otros días', async () => {
  const feo = '<img src=x onerror="window.__mal=1">', nube = nubeCon(rec(1), rec(2, { fallas: 2, estado: 'En paro', observaciones: feo, reporto: feo, filas: [[feo, '', 1], [feo, 'NO'], ['Presión', feo]] }), rec(3, { maquinaId: 'CAM:BK-1', area: 'CAM' }, 'LOTE-2'), rec(4, { fecha: '2027-01-14' }, 'LOTE-3'), rec(5, { v: 2 }), { ...rec(6), registro: { v: 1 } });
  const e = await abrir(nube); await e.ir('mtDaily');
  const t = await dia(e);
  check(/^1 máquina llegó de una versión más nueva/.test(t) && /1 máquina llegó dañada/.test(t) && /3 máquinas revisadas, 1 con falla, en 2 recorridos\./.test(t), 'resumen: ' + t.slice(0, 260));
  check((await filas(e)).join(' | ') === 'CAM 1: BK-1 | DIM 2: BM-2,BM-1' && /Hoy, viernes, 15 de enero/.test(await e.texto('recDia')), 'por área y con falla primero: ' + (await filas(e)).join(' | '));
  check(/2 fallas08:02 · En paro · <img/.test(t), 'hora, estado y quién, tal cual lo escribieron');
  await e.page.evaluate(() => { [...document.querySelectorAll('.rec-fila')].find(b => /BM-2/.test(b.textContent)).click(); });
  const m = await e.texto('modalBody');
  check(await e.texto('modalTitle') === 'BM-2' && /FolioLOTE-1, máquina 2 de 2/.test(m) && /Presión<img/.test(m) && await e.page.evaluate(() => document.querySelectorAll('#modal img, #recorridos img').length === 0 && !window.__mal && document.querySelectorAll('.rec-seccion .b-bad').length === 1), 'el detalle trae sus renglones por sección y nada se ejecuta: ' + m.slice(0, 200));
  await e.page.evaluate(() => window.closeModal());
  check(await e.page.evaluate(() => document.getElementById('recSiguiente').disabled), 'hoy no hay día siguiente');
  await e.tocar('recAnterior'); await dia(e);
  check((await filas(e)).join() === 'DIM 1: BM-4' && /Ayer, jueves, 14 de enero/.test(await e.texto('recDia')), 'ayer: ' + (await filas(e)).join());
  await e.tocar('recAnterior'); check(await dia(e) === 'Ese día no llegó ningún recorrido.', 'un día vacío lo dice');
  await e.tocar('recSiguiente'); await e.tocar('recSiguiente'); await dia(e);
  check((await filas(e)).length === 2, 'y regresa a hoy');
  const ir = d => e.page.evaluate(v => { const c = document.getElementById('recFecha'); c.value = v; c.dispatchEvent(new Event('change', { bubbles: true })); }, d);
  nube.dejar(rec(77, { fecha: '2027-02-20', maquinaId: 'DIM:BM-9', maquina: 'BM-9' }, { fecha: '2027-02-20' })); await ir('2027-02-20'); await dia(e);
  check(/BM-9/.test((await filas(e)).join()) && await e.page.evaluate(() => document.getElementById('recSiguiente').disabled), 'con la fecha se llega a cualquier día, también al de una tablet adelantada'); await ir(DIA); await dia(e);
  nube.dejar(rec(7)); await e.page.evaluate(f => window.nubeAvisar('chiaplast_tablet_envios', { clase: 'recorrido', fecha: f }), DIA); await e.page.waitForFunction(() => /4 máquinas revisadas/.test(document.getElementById('recCuerpo').textContent));
  check(!(await e.db()).pmChecks?.length && !/LOTE-1/.test(await e.page.evaluate(() => JSON.stringify(localStorage))), 'lo que va llegando se ve solo, y nada queda en la base');
  await e.poner({ mtDailyNotes: 'nota' }); await e.boton('Guardar chequeo', '#mtDaily');
  check(/nota/.test(await e.texto('mtDailyRows')) && (await e.db()).dailyChecks.length === 1, 'el chequeo propio sigue igual');
  await acabar(e);
});

await caso('5) Recorridos sin internet: los días vistos, diciendo de cuándo son; solo los últimos siete', async () => {
  const nube = nubeCon(...Array.from({ length: 9 }, (_, i) => { const fecha = '2027-01-' + String(15 - i).padStart(2, '0'); return rec(1, { fecha }, 'L' + i); })), e = await abrir(nube); await e.ir('mtDaily'); await dia(e);
  for (let i = 0; i < 8; i++) { await e.tocar('recAnterior'); await dia(e); await espera(40); }
  await e.abrir(); await espera(200); nube.sinBuzon = 'red'; await e.reloj('2027-01-15T10:20'); await e.ir('mtDaily'); await e.tocar('recActualizar');
  check(/Sin internet, y este día no se había visto/.test(await dia(e)), 'el primero que se vio ya no está: quedan los últimos siete: ' + await dia(e));
  for (let i = 0; i < 7; i++) { await e.tocar('recAnterior'); await dia(e); }
  check(/^Sin internet\. Esto se vio hace (19|20|21) min en este equipo\./.test(await dia(e)) && (await filas(e)).join() === 'DIM 1: BM-1', 'uno de los últimos sí: ' + await dia(e));
  nube.sinBuzon = 'permiso'; await e.tocar('recActualizar'); check(/no tiene permiso/.test(await dia(e)) && (await filas(e)).length === 0, 'sin permiso no enseña la copia');
  nube.sinBuzon = ''; await e.tocar('recActualizar'); check(/1 máquina revisada/.test(await dia(e)), 'al volver la red se lee otra vez');
  await acabar(e);
});

await caso('6) 1,200 máquinas en un día: se leen todas y no se guardan en la base', async () => {
  const nube = nubeCon(); nube.buzon = Array.from({ length: 1200 }, (_, i) => ({ orden: i + 1, recibido_en: T(0), equipo: 'K7', ...rec(i + 1, { maquinaId: '', maquina: 'M-' + (i + 1), fallas: i === 1150 ? 1 : 0 }) }));
  const e = await abrir(nube), antes = (await e.page.evaluate(() => JSON.stringify(localStorage))).length; await e.ir('mtDaily');
  check(/1,200 máquinas revisadas, 1 con falla/.test(await dia(e)) && /^DIM 1,200: M-1151,/.test((await filas(e))[0]), 'están las 1,200 y la que falla va primero');
  check(Math.abs((await e.page.evaluate(() => JSON.stringify(localStorage))).length - antes) < 2000, 'la memoria del equipo no crece');
  await acabar(e);
});

await caso('7) La cuenta de una tablet no entra', async () => {
  const nube = nubeCon(); nube.cuentas = { 'dim@ejemplo': 'tablet-dim', 'persona@ejemplo': 'persona' };
  const e = await equipo(nube, { fecha: FECHA }), entrar = correo => e.page.evaluate(c => { document.getElementById('supabaseEmail').value = c; document.getElementById('supabasePassword').value = 'x'; document.getElementById('cpLoginForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true })); }, correo);
  await e.page.evaluate(() => { const g = document.getElementById('chiaplastAuthGate'); new MutationObserver(() => { if (g.hidden) window.__abrio = true; }).observe(g, { attributes: true }); });
  await entrar('dim@ejemplo'); await e.page.waitForFunction(() => /cuenta es de una tablet/.test(document.getElementById('cpAuthMessage').textContent)); await espera(100);
  check(await e.texto('cpAuthMessage') === 'Esta cuenta es de una tablet. Entra con la tuya.' && !await e.page.evaluate(() => document.getElementById('chiaplastAuthGate').hidden || window.__abrio), 'lo dice y la pantalla sigue cerrada');
  check(nube.lecturas === 0 && nube.envios.length === 0 && await e.page.evaluate(() => window.nubeSalida === 'local' && !localStorage.getItem('prueba-sesion')), 'no leyó ni subió nada, y solo cerró la sesión de este equipo');
  await entrar('persona@ejemplo'); await e.page.waitForFunction(() => /completada/.test(document.getElementById('supabaseSyncStatus').textContent)); check(await e.page.evaluate(() => document.getElementById('chiaplastAuthGate').hidden), 'una persona entra como siempre');
  await acabar(e);
  const abierta = await equipo(nube, { fecha: FECHA, guardado: { 'prueba-sesion': 'tablet-dim' } }); await abierta.page.waitForFunction(() => /cuenta es de una tablet/.test(document.getElementById('supabaseSyncStatus').textContent));
  check(!await abierta.page.evaluate(() => document.getElementById('chiaplastAuthGate').hidden) && nube.de('pmChecks').length === 0, 'una sesión que ya estaba abierta con esa cuenta también se cierra');
  const vieja = await abrir(new Nube()); check(/completada/.test(await vieja.texto('supabaseSyncStatus')), 'una nube sin esa función sigue como hoy');
  await acabar(abierta, vieja);
});

await caso('8) Restaurar un respaldo viejo regresa el avance, y el buzón se vuelve a leer', async () => {
  const nube = nubeCon(), e = await abrir(nube), viejo = await e.respaldo();
  nube.dejar(ren()); await quieto(e); check((await e.db()).buzon.hasta === 1, 'avanzó');
  nube.filas.clear(); nube.sinBuzon = 'red';
  await e.ventana(viejo); await e.tocar('importarIgual'); await e.page.waitForFunction(() => JSON.parse(localStorage.getItem('SL_CMMS_DB_v2')).buzon?.hasta === 0 || !JSON.parse(localStorage.getItem('SL_CMMS_DB_v2')).pmChecks.length); await espera(500);
  check(await ver(e) === '', 'quedó como el archivo');
  nube.sinBuzon = ''; await quieto(e); check(await ver(e) === 'captura-1:1', 'y volvió a entrar por el buzón');
  await acabar(e);
});

await caso('9) Versión de prueba: sin conectar igual que hoy; con una nube de prueba funciona contra esa', async () => {
  const TRABAJO = (await readFile('src/sync/supabase-sync.js', 'utf8')).match(/'(https:\/\/[a-z0-9]{20}\.supabase\.co)'/)[1], OTRA = 'https://' + 'a1'.repeat(10) + '.supabase.co';
  const nube = nubeCon(ren()); nube.cuentas = { 'persona@ejemplo': 'persona' };
  const e = await equipo(nube, { prueba: true, fecha: FECHA });
  check(/se quedan en este dispositivo y no van a la nube/.test(await e.texto('supabaseSyncStatus')) && await e.page.evaluate(() => document.getElementById('chiaplastAuthGate').hidden && document.getElementById('cpSyncManual').hidden && !window.nubeCliente) && /-prueba$/.test(await e.texto('appVersion')), 'sin conectar: abre sin cuenta y no habla con nadie');
  await e.ir('mtPreventive'); check(/no está conectada a ninguna nube/.test(await tarjeta(e)), 'la tarjeta lo dice');
  const pedir = async (url, clave = 'sb_publishable_prueba') => { await e.tocar('nubePruebaConectar'); await e.poner({ npUrl: url, npClave: clave }); await e.tocar('npConectar'); await espera(50); };
  await pedir(TRABAJO.toUpperCase()); check(/Esa es la nube de trabajo/.test(await e.texto('npError')) && !await e.page.evaluate(() => localStorage.getItem('SL_NUBE_PRUEBA_V1')), 'la nube de trabajo no se acepta');
  await e.page.evaluate(() => localStorage.setItem('SL_SUPABASE_TABLA_NUEVA_V1', 'x')); await pedir(OTRA); await e.page.waitForFunction(() => window.nubeCliente && typeof window.saveEvent === 'function');
  check(await e.page.evaluate(u => window.nubeCliente.url === u && window.nubeCliente.clave === 'sb_publishable_prueba' && !document.getElementById('chiaplastAuthGate').hidden && !localStorage.getItem('SL_SUPABASE_TABLA_NUEVA_V1'), OTRA), 'otra sí: pide entrar a esa nube y olvida lo que sabía de la anterior');
  await e.page.evaluate(() => { document.getElementById('supabaseEmail').value = 'persona@ejemplo'; document.getElementById('supabasePassword').value = 'x'; document.getElementById('cpLoginForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true })); });
  await e.page.waitForFunction(() => /completada/.test(document.getElementById('supabaseSyncStatus').textContent)); check(await ver(e) === 'captura-1:1' && nube.de('pmChecks').length === 1, 'y sincroniza como la normal');
  check(!/a1a1a1|SL_NUBE_PRUEBA|sb_publishable/.test(await e.respaldo()), 'la dirección y la clave no van en el respaldo');
  await e.page.evaluate(() => document.querySelector('#nubePrueba [data-quitar-nube]').click()); await e.page.waitForFunction(() => !window.nubeCliente && document.getElementById('nubePruebaConectar')); check(await ver(e) === 'captura-1:1', 'quitarla no borra datos');
  await e.page.evaluate(u => localStorage.setItem('SL_NUBE_PRUEBA_V1', JSON.stringify({ url: u, clave: 'x' })), TRABAJO); await e.abrir(); check(!await e.page.evaluate(() => window.nubeCliente), 'aunque alguien la escriba a mano en la memoria, la de trabajo no se usa');
  await acabar(e);
});

terminar();
