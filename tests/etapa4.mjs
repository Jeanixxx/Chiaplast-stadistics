// Pruebas en navegador de la etapa 4: un solo registro de preventivo en tablero, Dashboard, plan y captura; archivo de Informes; varios equipos.
// Nube falsa dentro de este proceso; no se conecta a nada.
import { readFile } from 'node:fs/promises';
import { Nube, espera, preparar } from './apoyo/navegador.mjs';

const { equipo, check, caso, terminar, conPantalla } = await preparar('etapa4');
const FECHA = '2027-01-15T10:00', MES = '2027-01', T = n => new Date(Date.UTC(2027, 0, 8, 12, 0, n)).toISOString();
const ejemplo = await readFile('tests/datos/preventivos-ejemplo.json', 'utf8'), DEL_EJEMPLO = JSON.parse(ejemplo).registros;
/** Archivo como lo manda Informes. */
const archivo = (...registros) => JSON.stringify({ formato: 'chiaplast-preventivos', v: 1, creado: T(0), equipo: 'K7', total: registros.length, registros });
const BM1 = DEL_EJEMPLO.find(r => r.maquinaId === 'DIM:BM-1'), otro = (id, maquinaId, mas = {}) => ({ ...BM1, id, folio: 'MTTO-2027-K7-' + id, maquinaId, puntos: [], fallas: 0, piezas: [], ...mas });
const fila = (record, id, t = 1, deleted = false) => ({ id, tipo: 'diario', fecha_reporte: '2027-01-01', area: '', maquina: '', datos: { _syncVersion: 1, collection: 'pmChecks', record, deleted, clientUpdatedAt: T(t) }, actualizado_en: T(t) });
const tablero = (done, mas = {}) => ({ id: 'board:' + MES, _syncKind: 'pmBoard', month: MES, board: { v: 1, month: MES, savedAt: 1, done, ...mas } });
const uuid = n => '20000000-0000-4000-8000-' + String(n).padStart(12, '0');
const errores = (...es) => check(es.every(e => !e.errores.length), 'sin errores ' + es.flatMap(e => e.errores).slice(0, 2).join(' | '));
const cerrar = (...es) => Promise.all(es.map(e => e.context.close()));
const quieto = async e => { await e.sincronizar(); await espera(450); await e.page.waitForFunction(() => /completada|Error/.test(document.getElementById('supabaseSyncStatus').textContent)); };

const casillas = async (e, clase = 'is-done') => { await e.ir('mtCalendar'); return e.page.evaluate(c => [...document.querySelectorAll('#mtPmPlant .' + c)].map(b => b.dataset.id).sort().join(), clase); };
const casilla = (e, id) => e.page.evaluate(x => { document.querySelector(`#mtPmPlant [data-id="${x}"]`).click(); }, id);
const abierta = e => e.page.evaluate(() => !!document.querySelector('#modal.open'));
const registros = async e => (await e.db()).pmChecks.filter(r => r._syncKind !== 'pmBoard');
const elegir = (e, texto, campo = '#mtPmArchivo') => e.page.setInputFiles(campo, { name: 'Preventivos-Informes-20270108-1800.json', mimeType: 'application/json', buffer: Buffer.from(texto) });
/** Elige el archivo de Informes y espera la vista previa: {nuevos, corregidos, ...}. */
const previa = async (e, texto, campo) => {
  await elegir(e, texto, campo);
  await e.page.waitForFunction(() => document.querySelector('#modal.open #recibirGuardar'));
  return e.page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#recibirTabla tr')].map(t => [t.dataset.clave, Number(t.querySelector('strong').textContent)])));
};
const traer = async (e, texto) => { const n = await previa(e, texto); await e.tocar('recibirGuardar'); await e.page.waitForFunction(() => document.getElementById('recibirListo')); await e.tocar('recibirListo'); return n; };
const ultimas = async e => { await e.ir('mtPreventive'); return e.page.evaluate(() => [...document.querySelectorAll('#mtPmRows tr[data-preventivo]')].map(t => [...t.children].map(c => c.textContent))); };

await caso('1) Tablero: se calcula; anotar sin formato, ver el detalle, quitar y reiniciar', async () => {
  const e = await equipo(undefined, { fecha: FECHA, guardado: { SL_CMMS_DB_v2: JSON.stringify({ machines: [], workOrders: [], history: [], events: [], listaUnica: 1, catalogo: [], pmChecks: [tablero({ 'DIM:BM-3': { d: MES + '-04', t: 5 }, 'CAM:BC-1#2': { d: MES + '-04', t: 5 } })] }) } });
  const viejo = JSON.stringify((await e.db()).pmChecks[0].board);
  check(await casillas(e) === 'DIM:BM-3', 'la marca de antes se sigue viendo');
  await e.poner({ mtPmDateIn: MES + '-12' });
  await casilla(e, 'CAM:BK-1');
  const p = e.preguntas[e.preguntas.length - 1];
  check(/BK-1: ya se hizo, sin formato/.test(p) && /12\/01\/2027/.test(p), 'tocar una pendiente pregunta con la fecha elegida');
  let r = await registros(e);
  check(await casillas(e) === 'CAM:BK-1,DIM:BM-3' && r.length === 1 && r[0].id === 'mano:2027-01-12:CAM:BK-1' && r[0].minutos === undefined && r[0].date === '2027-01-12', 'queda un registro a mano, sin inventar minutos');
  await traer(e, archivo(otro('1', 'DIM:BM-1'), otro('2', 'DIM:BM-2', { estado: 'no_liberada', resultado: 'No funciona / requiere ajuste' })));
  check(await casillas(e) === 'CAM:BK-1,DIM:BM-1,DIM:BM-3' && await casillas(e, 'is-nolib') === 'DIM:BM-2', 'el folio liberado cuenta; el no liberado se ve aparte');
  check(/^3 de 101 · 3% · 1 no liberada$/.test(await e.texto('mtPmSummaryText')) && /98por atender, 1 no liberada/.test(await e.texto('mtPmStats')) && /BM-2 · no liberada/.test(await e.texto('mtPmStats')), 'y sigue contando como pendiente: ' + await e.texto('mtPmSummaryText'));
  await casilla(e, 'DIM:BM-1');
  let t = await e.texto('modalBody');
  check(await abierta(e) && /MTTO-2027-K7-1/.test(t) && /Minutos150/.test(t) && /Liberada/.test(t) && /Técnico 1/.test(t) && /05\/01\/2027/.test(t) && !await e.page.evaluate(() => !!document.querySelector('[data-quitar]')), 'tocar una hecha: folio, fecha, minutos, estado y quién; no se puede quitar');
  await e.page.evaluate(() => window.closeModal());
  await casilla(e, 'DIM:BM-2');
  check(/sigue pendiente/.test(await e.texto('modalBody')), 'la no liberada lo explica');
  await e.tocar('pvAnotar');
  check(/DIM:BM-2/.test(await casillas(e)), 'y deja anotar que ya se hizo');
  for (const id of ['DIM:BM-3', 'CAM:BK-1']) { await casilla(e, id); await e.boton('Quitar esta marca', '#modal'); }
  check(await casillas(e) === 'DIM:BM-1,DIM:BM-2' && !await abierta(e), 'quitar la de antes y la de mano');
  r = (await e.db()).pmChecks;
  check(JSON.stringify(r.find(x => x._syncKind === 'pmBoard').board) === viejo && r.find(x => x.id === 'tablero:2027-01:DIM:BM-3')?.baja === true, 'el tablero viejo no se toca: la quitada es un registro');
  const [csv] = await Promise.all([e.page.waitForEvent('download'), e.page.evaluate(() => { window.mtPmCsv(); })]), lineas = (await readFile(await csv.path(), 'utf8')).replace('\uFEFF', '').split('\r\n');
  check(lineas[0] === '"Zona","Máquina","Preventivo","Fecha","Folio","Quién","Estado"' && lineas.length === 102 && lineas.includes('"DIM","BM-1","Hecho","05/01/2027","MTTO-2027-K7-1","Técnico 1, Técnico 2","Liberada"') && lineas.includes('"DIM","BM-3","Pendiente","","","",""'), 'CSV: las columnas de siempre y al final folio, quién y estado');
  await e.page.evaluate(() => window.mtPmReset());
  check(/Se quitará 1 marca sin formato/.test(e.preguntas[e.preguntas.length - 1]) && /2 máquina\(s\) con folio o captura se quedan/.test(e.preguntas[e.preguntas.length - 1]), 'reiniciar dice qué quita y qué no: ' + e.preguntas[e.preguntas.length - 1].replace(/\n+/g, ' '));
  check(await casillas(e) === 'DIM:BM-1' && await casillas(e, 'is-nolib') === 'DIM:BM-2', 'y quita solo eso');
  await e.page.evaluate(() => window.undoLastChange());
  check(await casillas(e) === 'DIM:BM-1,DIM:BM-2', 'Deshacer regresa lo reiniciado');
  await e.abrir();
  check(await casillas(e) === 'DIM:BM-1,DIM:BM-2', 'sigue igual al cerrar y abrir');
  errores(e); await cerrar(e);
});

await caso('2) Captura propia: un registro, sin marca aparte; equipos con lista por confirmar', async () => {
  const e = await equipo(undefined, { fecha: FECHA });
  await e.ir('mtPreventive');
  await e.poner({ mtPmMachine: 'EXT-9', mtPmTech: 'Técnico 1' });
  await e.page.evaluate(() => window.mtSavePreventive());
  check((await registros(e)).length === 0 && /Falta marcar/.test(await e.texto('toast')), 'en una extrusora los puntos siguen siendo obligatorios');
  await e.page.evaluate(() => { window.mtPmAllOk(); document.querySelector('#mtPmChecklist input[value=Falla]').checked = true; document.getElementById('mtPmT0').value = '180,5'; });
  await e.poner({ mtPmNotes: 'revisar' });
  await e.page.evaluate(() => window.mtSavePreventive());
  let d = (await e.db()).pmChecks;
  check(d.length === 1 && d[0].origen === 'statistics' && d[0].minutos === undefined && d[0].fails === 1 && d[0].checks.length === 1 && d[0].completed === 34 && d[0].total === 35, 'queda un solo registro con sus fallas y sin minutos');
  check(await casillas(e) === 'EXT1:EXT-9', 'y con eso el tablero ya la ve hecha');
  await casilla(e, 'EXT1:EXT-9');
  check(/Zona 1 · 180\.5 °C/.test(await e.texto('modalBody')) && /1 fallaESTADO DE LOS RODILLOS/.test(await e.texto('modalBody')) && /MinutosSin dato/.test(await e.texto('modalBody')), 'el detalle trae la lectura, la falla y «Sin dato»');
  await e.page.evaluate(() => window.closeModal());
  await e.ir('mtPreventive');
  await e.poner({ mtPmMachine: 'SILO 2' });
  check(/Lista de este equipo por confirmar/.test(await e.texto('mtPmChecklist')), 'el silo avisa que falta confirmar su lista');
  await e.page.evaluate(() => window.mtSavePreventive());
  d = (await registros(e)).find(r => r.machine === 'SILO 2');
  check(d && d.completed === 0 && d.fails === 0 && /EXT1:SILO 2/.test(await casillas(e)), 'y se guarda sin lecturas ni puntos inventados');
  // Lo que se capturó aquí se quita desde su detalle; antes se podía quitar la palomita.
  await e.ir('mtPreventive'); await e.page.evaluate(() => { [...document.querySelectorAll('#mtPmRows tr')].find(t => /EXT-9/.test(t.textContent)).click(); });
  await e.boton('Quitar este registro', '#modal');
  check(/¿Quitar el preventivo de EXT-9 del 15\/01\/2027\?[^]*en todos los equipos/.test(e.preguntas[e.preguntas.length - 1]) && await casillas(e) === 'EXT1:SILO 2' && !await abierta(e), 'quitar una captura propia pregunta y la quita del tablero');
  check(!(await ultimas(e)).some(f => f[3] === 'EXT-9') && (await registros(e)).find(x => x.machine === 'EXT-9').baja === true, 'y de la lista; queda dicho que se quitó');
  await e.page.evaluate(() => window.undoLastChange());
  check(await casillas(e) === 'EXT1:EXT-9,EXT1:SILO 2', 'Deshacer la regresa');
  errores(e); await cerrar(e);
});

await caso('2b) Marcas de un mes que solo están en la memoria de este equipo: pregunta una vez y no las suma sola', async () => {
  const suelto = (mes, done) => JSON.stringify({ v: 1, month: mes, savedAt: 5, done }), anterior = e => e.page.evaluate(() => { window.mtShiftMonth(-1); });
  const e = await equipo(undefined, { fecha: FECHA, guardado: { 'mtto_pm_board_2026-12': suelto('2026-12', { 'DIM:BM-3': { d: '2026-12-04', t: 5 } }), 'mtto_pm_board_2026-11': suelto('2026-11', { 'DIM:BM-4': { d: '2026-11-04', t: 5 }, 'DIM:BM-5': { d: '2026-11-05', t: 5 } }), 'mtto_pm_board_2026-10': suelto('2026-10', {}), 'mtto_pm_board_2026-09': '{roto' } });
  const avisos = () => e.page.evaluate(() => [...document.querySelectorAll('#mtPmSueltos [data-suelto]')].map(x => x.firstChild.textContent)), responder = (mes, que) => e.page.evaluate(([m, q]) => { document.querySelector(`[data-suelto="${m}"] [data-respuesta="${q}"]`).click(); }, [mes, que]);
  await e.ir('mtCalendar');
  check((await avisos()).join('|') === 'Hay marcas de diciembre de 2026 guardadas solo en este equipo (1). ¿Sumarlas?|Hay marcas de noviembre de 2026 guardadas solo en este equipo (2). ¿Sumarlas?' && !(await e.db()).pmChecks?.length, 'pregunta por cada mes con marcas; uno dañado o vacío no estorba: ' + (await avisos()).join(' | '));
  await responder('2026-11', 'no'); await responder('2026-12', 'si');
  check((await avisos()).length === 0 && (await e.db()).pmChecks.map(x => x.month).join() === '2026-12', 'suma solo el que se aceptó');
  await anterior(e); const dic = await e.texto('mtPmSummaryText'); await anterior(e);
  check(/^1 de 101/.test(dic) && /^0 de 101/.test(await e.texto('mtPmSummaryText')), 'y se ve en su mes');
  await e.abrir(); await e.ir('mtCalendar');
  check((await avisos()).length === 0 && (await e.db()).pmChecks.length === 1, 'al volver a abrir ya no pregunta');
  errores(e); await cerrar(e);
});

await caso('3) Dashboard: la lista del día sale del mismo registro', async () => {
  const e = await equipo(undefined, { fecha: FECHA, guardado: { 'chiaplast-preventive-checklist-v1:2027-01-15': '{"BK-2":true}' } });
  await e.ir('dashboard');
  const caja = code => e.page.evaluate(c => { const i = [...document.querySelectorAll('#preventiveAreaChecklist input')].find(x => x.dataset.machine === c); return [i.checked, i.closest('label').textContent]; }, code);
  const marcar = (code, si) => e.page.evaluate(([c, s]) => window.togglePreventiveMachine(c, s), [code, si]);
  check((await caja('BK-2')).join() === 'false,BK-2Marcada antes en este equipo' && /1 marcado\(s\) antes/.test(await e.texto('preventiveChecklistSummary')), 'lo marcado antes se ve como tal');
  await marcar('BK-1', true);
  check((await caja('BK-1'))[0] && (await registros(e))[0].id === 'mano:2027-01-15:CAM:BK-1' && await casillas(e) === 'CAM:BK-1', 'marcar ahí cuenta en el tablero; lo de antes no');
  await e.ir('dashboard'); await marcar('BK-1', false);
  check(!(await caja('BK-1'))[0] && await casillas(e) === '', 'desmarcar lo quita');
  await traer(e, archivo(otro('1', 'CAM:BK-1', { fecha: '2027-01-15' })));
  await e.ir('dashboard'); await marcar('BK-1', false);
  check((await caja('BK-1'))[0] && /tiene el folio MTTO-2027-K7-1 de ese día: no se quita/.test(await e.texto('toast')), 'un folio no se quita desde ahí');
  check(await e.page.evaluate(() => localStorage.getItem('chiaplast-preventive-checklist-v1:2027-01-15')) === '{"BK-2":true}', 'la clave vieja no se toca');
  errores(e); await cerrar(e);
});

await caso('4) Plan: «Ejecutar» reprograma, deja registro y no cuenta en el mes', async () => {
  const e = await equipo(undefined, { fecha: FECHA });
  await e.page.evaluate(() => { window.openModal('pm'); document.getElementById('p_m').value = 'BM-2'; document.getElementById('p_a').value = 'Lubricar cadena'; document.getElementById('p_fr').value = 'Semanal'; window.savePm(); });
  await e.reloj('2027-01-16T10:00'); await e.abrir();
  await e.ir('preventivo'); await e.page.evaluate(() => window.completePm(0));
  const d = await e.db(), r = d.pmChecks[0];
  check(d.pm[0][3] === '2027-01-16' && d.pm[0][4] === '2027-01-23' && /BM-2Lubricar cadenaSemanal2027-01-162027-01-23/.test(await e.texto('pmTable')), 'reprograma como siempre');
  check(r.alcance === 'actividad' && r.actividad === 'Lubricar cadena' && await casillas(e) === '', 'deja la actividad y el mes no cambia');
  const f = (await ultimas(e))[0];
  check(f[0] === '16/01/2027' && f[1] === 'Actividad del plan' && f[3] === 'BM-2' && f[8] === 'Lubricar cadena', 'sale en Últimas ejecuciones: ' + f.join(' | '));
  errores(e); await cerrar(e);
});

await caso('5) Traer el archivo de Informes: vista previa, confirmar, repetir, corregir y deshacer', async () => {
  const e = await equipo(undefined, { fecha: FECHA });
  await e.ir('mtPreventive');
  let n = await previa(e, ejemplo);
  const nuevos = DEL_EJEMPLO.filter(r => !r.baja).length;
  check(n.nuevos === nuevos && n.corregidos === 0 && n.iguales === 0 && n.quitadas === 1 && (await registros(e)).length === 0, 'enseña ' + n.nuevos + ' nuevos y todavía no guarda nada');
  check(/Enero de 2027: de 0 a 4 de 101/.test(await e.texto('modalBody')), 'dice cómo queda el mes: ' + (await e.texto('modalBody')).slice(0, 260));
  await e.tocar('recibirCancelar');
  check((await registros(e)).length === 0 && !await abierta(e), 'cancelar no guarda');
  await traer(e, ejemplo);
  check((await registros(e)).length === DEL_EJEMPLO.length && await casillas(e) === 'CAM:BK-2,DIM:BM-1,EXT1:SILO 2,IMP:IMP-1' && await casillas(e, 'is-nolib') === 'BSL:BSL-3', 'guardado: el tablero sube solo');
  n = await previa(e, ejemplo);
  check(n.iguales === DEL_EJEMPLO.length && n.nuevos + n.corregidos === 0 && await e.page.evaluate(() => document.getElementById('recibirGuardar').disabled), 'el mismo archivo otra vez: nada que guardar');
  await e.tocar('recibirCancelar');
  check((await ultimas(e)).some(f => f[3] === 'BOMBA DE AGUA') && (await ultimas(e)).some(f => f[6] === 'Correctivo'), 'la máquina que Informes no reconoce sale con su nombre, y el que pasó a correctivo lo dice');
  const filas = await ultimas(e), de = m => filas.find(f => f[3].endsWith(m));
  check(de('BM-1').join('|') === '05/01/2027|MTTO-2027-K7-00001|DIM|BM-1|Técnico 1, Técnico 2|150|Liberada|28/29 · ⚠1|Fallas: ' + BM1.puntos.find(p => p.resultado === 'Falla').punto + '. ' + BM1.observaciones, 'BM-1: 150 minutos y 1 falla: ' + de('BM-1').join('|'));
  check(de('SILO 2')[5] === 'Sin dato' && de('BSL-3')[6] === 'No liberada' && /Revisión 2$/.test(de('BK-2')[1]) && de('BD-1')[5] === 'Sin dato', 'sin tiempo dice «Sin dato»; revisión y estado a la vista');
  await e.page.evaluate(() => { [...document.querySelectorAll('#mtPmRows tr')].find(t => /BM-1/.test(t.textContent)).click(); });
  check(/Rodamiento · 2/.test(await e.texto('modalBody')) && /Quién liberóPersona A/.test(await e.texto('modalBody')) && /Fotos/.test(await e.texto('modalBody')) === BM1.fotos > 0, 'el detalle trae piezas y quién liberó');
  await e.page.evaluate(() => { window.closeModal(); [...document.querySelectorAll('#mtPmRows tr')].find(t => /BK-2/.test(t.textContent)).click(); });
  check(await e.page.evaluate(() => document.querySelectorAll('#modalBody details').length) === 1 && /Ver revisión 1/.test(await e.texto('modalBody')), 'y la revisión anterior se puede ver');
  await e.page.evaluate(() => window.closeModal());
  // No liberada en el tablero: palabra corta a la vista, completa al leerla o dejar el cursor.
  await e.ir('mtCalendar');
  check(await e.page.evaluate(() => { const b = document.querySelector('#mtPmPlant .is-nolib'); return [b.querySelector('small').textContent, b.title, b.getAttribute('aria-label')].join('|'); }) === 'No lib.|BSL-3, no liberada|BSL-3, no liberada, pendiente', 'casilla no liberada: «No lib.» y el texto completo');
  // Corregir BM-1 y deshacer.
  const rev2 = { ...BM1, revision: 2, minutos: 180, modificado: T(50), anteriores: [BM1] };
  n = await traer(e, archivo(rev2));
  const bm1 = async () => (await registros(e)).find(r => r.id === BM1.id);
  check(n.corregidos === 1 && n.nuevos === 0 && (await bm1()).minutos === 180 && (await bm1()).anteriores.length === 1 && (await registros(e)).length === DEL_EJEMPLO.length, 'corregir: mismo folio, revisión 2');
  await e.page.evaluate(() => window.undoLastChange());
  check((await bm1()).minutos === 150 && !(await bm1()).revision, 'Deshacer regresa la revisión 1');
  await e.page.evaluate(() => window.undoLastChange());
  check((await registros(e)).length === 0 && await casillas(e) === '', 'y otro Deshacer quita toda la importación');
  // Por el botón de respaldo: lo reconoce y lo manda a su lugar.
  await e.ir('dashboard');
  n = await previa(e, ejemplo, '#importFile');
  check(n.nuevos === nuevos && await e.page.evaluate(() => document.querySelector('.view.active').id) === 'mtPreventive', 'elegido en «Importar respaldo» abre la misma ventana');
  // Sin lugar en la memoria: todo o nada.
  await e.llena(true); await e.tocar('recibirGuardar');
  check(/No se guardó/.test(await e.texto('toast')) && await abierta(e), 'memoria llena: lo dice y la ventana sigue');
  await e.llena(false);
  check((await registros(e)).length === 0 && await casillas(e) === '', 'y no quedó nada a medias');
  await e.page.evaluate(() => window.closeModal());
  for (const [texto, dice] of [[ejemplo.slice(0, 900), 'incompleto o dañado'], [ejemplo.replace('"v":1', '"v":2').replace(/"v": 1/, '"v": 2'), 'versión más nueva de Informes'], ['{"formato":"chiaplast-informes-respaldo"}', 'respaldo de Informes'], [await e.respaldo(), 'respaldo de Statistics']]) {
    await elegir(e, texto); await e.aviso(dice);
    check(!await abierta(e) && (await registros(e)).length === 0, 'rechaza sin tocar nada: ' + dice);
  }
  errores(e); await cerrar(e);
});

await caso('5b) Correctivo y máquina desconocida', async () => {
  const e = await equipo(undefined, { fecha: FECHA }), r1 = otro('1', 'DIM:BM-1');
  await traer(e, archivo(r1)); check(await casillas(e) === 'DIM:BM-1', 'preventivo: cuenta');
  const n = await previa(e, archivo({ ...r1, revision: 2, tipo: 'correctivo', modificado: T(50), anteriores: [r1] }, otro('2', '', { maquina: 'Molino <b>viejo</b>' }), otro('3', 'DIM:NUEVA-1')));
  check(n.corregidos === 1 && n.sinMaquina === 2 && /no cuentan en el tablero\. Molino <b>viejo<\/b>, NUEVA-1\./.test(await e.texto('recibirTabla')) && /Enero de 2027: de 1 a 0 de 101/.test(await e.texto('modalBody')), 'la vista previa dice qué máquinas no conoce y que el mes baja: ' + (await e.texto('recibirTabla')));
  await e.tocar('recibirGuardar'); await e.tocar('recibirListo');
  const filas = await ultimas(e);
  check(await casillas(e) === '' && filas.find(f => /MTTO-2027-K7-1R/.test(f[1]))[6] === 'Correctivo' && filas.find(f => /K7-2$/.test(f[1]))[3] === 'Molino <b>viejo</b>', 'deja de contar y se lee «Correctivo»; la desconocida enseña su nombre');
  await e.ir('mtPreventive'); await e.page.evaluate(() => { [...document.querySelectorAll('#mtPmRows tr')].find(t => /Correctivo/.test(t.textContent)).click(); });
  check(/TipoCorrectivo No cuenta como preventivo/.test(await e.texto('modalBody')), 'el detalle lo explica');
  errores(e); await cerrar(e);
});

await caso('6) Un preventivo no es un paro: los números no cambian', async () => {
  const e = await equipo(undefined, { fecha: FECHA });
  await e.page.evaluate(() => { for (const [m, min] of [['BM-1', 60], ['BM-1', 30], ['BK-2', 45]]) { window.openModal('event'); document.getElementById('e_m').value = m; document.getElementById('e_min').value = min; document.getElementById('e_d').value = 'balero ' + min; window.saveEvent(); } });
  const ver = async () => {
    await e.ir('semanaPlanta'); const semana = await e.texto('spKpis');
    await e.ir('fichaMaquina'); await e.poner({ fichaMachineSelect: 'BM-1' }); await e.page.evaluate(() => window.renderFichaMaquina()); const ficha = await e.page.evaluate(() => document.querySelector('#fichaMaquina .kpis')?.textContent.replace(/\s+/g, ' '));
    const d = await e.db(); return JSON.stringify([semana, ficha, d.events.length, d.workOrders.length, d.history.length]);
  };
  const antes = await ver();
  await traer(e, archivo(...DEL_EJEMPLO.map(r => ({ ...r, fecha: '2027-01-15' }))));
  const luego = await ver();
  check(/MTTR/.test(antes) && /MTBF/.test(antes) && antes === luego, 'paros, MTTR, MTBF, disponibilidad e historial iguales antes y después: ' + antes.slice(0, 200));
  errores(e); await cerrar(e);
});

await caso('6b) Un chequeo viejo de FLEJADORA sin precisar: al decir cuál era, cuenta esa y no la de CAM', async () => {
  const viejo = { id: 'f1', date: MES + '-05', machine: 'FLEJADORA (sin precisar)', area: 'Cam', machineLabel: 'FLEJADORA (sin precisar)', technician: '', checks: [], completed: 0, fails: 0, total: 0, notes: '', createdAt: T(0), _supabaseId: uuid(7) };
  const e = await equipo(undefined, { fecha: FECHA, guardado: { SL_CMMS_DB_v2: JSON.stringify({ machines: [], workOrders: [], history: [], events: [], listaUnica: 1, catalogo: [], pmChecks: [viejo, tablero({ 'CAM:FLEJADORA': { d: MES + '-05', t: 5 } })] }) } });
  check(await casillas(e) === 'CAM:FLEJADORA', 'antes de precisar se ve la marca que ponía la versión anterior');
  await e.ir('tarjetas'); await e.page.evaluate(() => { document.querySelector('#mdbAvisos [data-ruta="pmChecks"] select').value = 'FLEJADORA-2'; }); await e.boton('Guardar', '#mdbAvisos');
  check(await casillas(e) === 'DIM:FLEJADORA-2', 'después, la que era: ' + await casillas(e));
  errores(e); await cerrar(e);
});

const todas = e => registros(e).then(l => l.map(r => [r.id, r.revision || 1, !!r.baja].join('/')).sort().join());
await caso('7) Nube: el mismo archivo en dos equipos es un registro; queda la última revisión', async () => {
  for (const jsonb of [false, true]) {
    const nube = new Nube(); nube.jsonb = jsonb;
    const a = await equipo(nube, { sesion: true, fecha: FECHA }), b = await equipo(nube, { sesion: true, fecha: FECHA });
    const salto = await a.page.evaluate(() => localStorage.getItem('prueba-salto')); await b.page.evaluate(s => localStorage.setItem('prueba-salto', s), salto); // los dos con la misma hora
    await quieto(a); await quieto(b);
    nube.sinSubida = true;
    await traer(a, ejemplo); await traer(b, ejemplo); await espera(1400);
    nube.sinSubida = false;
    for (const e of [a, b, a, b]) await quieto(e);
    const enNube = nube.de('pmChecks').map(f => f.datos.record);
    check(enNube.length === DEL_EJEMPLO.length && (await registros(a)).length === DEL_EJEMPLO.length && await todas(a) === await todas(b), (jsonb ? 'columna jsonb: ' : '') + 'dos equipos, mismo archivo: ' + enNube.length + ' filas');
    // A trae la revisión 2; B, sin red y después, la 1 de otro folio nuevo y una 2 más nueva de BK-2.
    const r1 = otro('9', 'DIM:BM-2'), r2 = { ...r1, revision: 2, minutos: 20, estado: 'no_liberada', modificado: T(30), anteriores: [r1] };
    nube.sinSubida = true;
    await traer(a, archivo(r2)); await espera(30); await traer(b, archivo(r1)); await espera(1400);
    nube.sinSubida = false;
    for (const e of [a, b, a, b]) await quieto(e);
    const ver = async e => (await registros(e)).find(r => r.id === '9');
    check([await ver(a), await ver(b), nube.de('pmChecks').map(f => f.datos.record).find(r => r.id === '9')].every(r => r.revision === 2 && r.minutos === 20 && r.anteriores.length === 1), 'uno recibió la 1 más tarde que el otro la 2: queda la 2 en los dos');
    // A mano en los dos, uno la quita sin red.
    nube.sinSubida = true;
    await casillas(a); await casilla(a, 'CAM:BK-7'); await casillas(b); await casilla(b, 'CAM:BK-7'); await espera(20); await casilla(b, 'CAM:BK-7'); await b.boton('Quitar esta marca', '#modal'); await espera(1400);
    nube.sinSubida = false;
    for (const e of [b, a, b, a]) await quieto(e);
    check(!/BK-7/.test(await casillas(a)) && await casillas(a) === await casillas(b), 'uno la quitó y el otro no: se resuelve igual en los dos: ' + await casillas(a) + ' · ' + await casillas(b));
    nube.envios.length = 0;
    for (const e of [a, b]) await quieto(e);
    check(nube.envios.length === 0, 'y ya nadie tiene nada que subir');
    // Deshacer una corrección que ya había subido.
    await traer(a, archivo({ ...BM1, revision: 2, minutos: 999, modificado: T(40) })); await quieto(a); await quieto(b);
    await a.page.evaluate(() => window.undoLastChange()); await quieto(a); await quieto(b); await quieto(a);
    const min = async e => (await registros(e)).find(r => r.id === BM1.id).minutos;
    check(await min(a) === 150 && await min(b) === 150, 'deshacer una corrección ya sincronizada vale en los dos: ' + await min(a) + ', ' + await min(b));
    await traer(b, archivo({ ...BM1, revision: 2, minutos: 999, modificado: T(40) })); for (const e of [b, a, b]) await quieto(e);
    check(await min(a) === 999 && await min(b) === 999, 'y se puede volver a traer');
    errores(a, b); await cerrar(a, b);
  }
});

await caso('8) Con un equipo que sigue en la 1.4.0: sus marcas y chequeos se ven, y nada se pierde', async () => {
  const nube = new Nube(), marca = (d, t) => ({ d: MES + '-' + d, t });
  const poner = (...fs) => fs.forEach(f => nube.filas.set(f.id, f));
  poner(fila(tablero({ 'DIM:BM-4': marca('03', Date.parse(T(1))) }), uuid(1), 1), fila({ id: 'chequeo-viejo', date: MES + '-06', machine: 'BSL-2', area: 'Bsl', machineLabel: 'BSL · BSL-2', technician: 'Técnico 9', checks: [{ zone: 'Z', item: 'x', v: 'OK' }], measures: [], tests: [], grease: [], completed: 1, fails: 0, total: 1, notes: '', createdAt: T(1) }, uuid(2), 1));
  const e = await equipo(nube, { sesion: true, fecha: FECHA }); await quieto(e);
  check(await casillas(e) === 'BSL:BSL-2,DIM:BM-4', 'se ven la marca y el chequeo de la 1.4.0');
  await casilla(e, 'DIM:BM-4'); await e.boton('Quitar esta marca', '#modal'); await quieto(e);
  // La 1.4.0 marca otra en su tablero y luego vuelve a poner la misma que aquí se quitó.
  poner(fila(tablero({ 'DIM:BM-4': marca('03', Date.parse(T(1))), 'DIM:BM-5': marca('07', Date.parse(T(5))) }), uuid(1), 10)); await quieto(e);
  check(await casillas(e) === 'BSL:BSL-2,DIM:BM-5', 'llega la nueva y la quitada sigue quitada');
  poner(fila(tablero({ 'DIM:BM-4': marca('03', Date.parse(T(1))) }), uuid(1), 11)); await quieto(e);
  check(await casillas(e) === 'BSL:BSL-2', 'la que quita la 1.4.0 en su tablero también se quita aquí');
  const mas = await e.page.evaluate(() => Date.now() + 60000);
  poner({ ...fila(tablero({ 'DIM:BM-4': marca('09', mas), 'DIM:BM-5': marca('07', Date.parse(T(5))) }), uuid(1)), actualizado_en: new Date(mas).toISOString() }); nube.filas.get(uuid(1)).datos.clientUpdatedAt = new Date(mas).toISOString(); await quieto(e);
  check(await casillas(e) === 'BSL:BSL-2,DIM:BM-4,DIM:BM-5', 'si la 1.4.0 la vuelve a marcar, se ve');
  const t = nube.filas.get(uuid(1)).datos.record.board.done;
  check(Object.keys(t).join() === 'DIM:BM-4,DIM:BM-5' && nube.de('pmChecks', true).length === 0, 'y desde aquí nadie le cambió el tablero ni le borró nada');
  const quitada = nube.de('pmChecks').map(f => f.datos.record).find(r => r.baja);
  check(quitada._syncKind && ['technician', 'notes', 'checks', 'completed', 'total'].every(k => k in quitada), 'lo quitado trae los campos que la 1.4.0 lee y no sale en su lista');
  errores(e); await cerrar(e);
});

await caso('9) Respaldo: entra y sale completo; uno de la 1.4.0 abre igual; juntar no duplica', async () => {
  const a = await equipo(undefined, { fecha: FECHA });
  await traer(a, ejemplo); await casillas(a); await casilla(a, 'CAM:BK-8');
  const texto = await a.respaldo(), da = await a.db(), vistas = await casillas(a);
  const b = await equipo(undefined, { fecha: FECHA });
  await b.ventana(texto); await b.tocar('importarIgual'); await b.aviso('Respaldo restaurado');
  check(JSON.stringify((await b.db()).pmChecks) === JSON.stringify(da.pmChecks) && await casillas(b) === vistas, 'restaurado queda igual: ' + vistas);
  const n = await b.ventana(texto);
  check(n.pmChecks === '0/0/' + da.pmChecks.length, 'juntar el mismo respaldo no agrega nada: ' + n.pmChecks);
  await b.tocar('importarCancelar');
  // Uno de la 1.4.0: tablero con marcas, una quitada, un chequeo y la lista suelta del Dashboard.
  const c = await equipo(undefined, { fecha: FECHA }), viejo = await readFile('tests/datos/respaldo-1.4.0.json', 'utf8'); // hecho con la 1.4.0
  await c.ventana(viejo); await c.tocar('importarIgual'); await c.aviso('Respaldo restaurado');
  check(JSON.stringify((await c.db()).pmChecks) === JSON.stringify(JSON.parse(viejo).db.pmChecks) && await casillas(c) === 'DIM:BM-2,DIM:BM-3,EXT1:RF-1', 'un respaldo hecho con la 1.4.0 abre igual y se ve lo mismo');
  await c.ventana(texto); await c.tocar('importarJuntar'); await c.aviso('Respaldo juntado');
  check(await casillas(c) === [...new Set([...vistas.split(','), 'DIM:BM-2', 'DIM:BM-3', 'EXT1:RF-1'])].sort().join() && new Set((await c.db()).pmChecks.map(r => r.id)).size === (await c.db()).pmChecks.length, 'y se juntan los dos sin repetir');
  check(!/"v":1/.test(await c.page.evaluate(() => localStorage.getItem('mtto_preventive_calendar') || '')), 'los registros no se copian aparte: no ocupan el doble');
  errores(a, b, c); await cerrar(a, b, c);
});

await caso('10) El plano lee lo mismo', async () => {
  const e = await equipo(undefined, { fecha: FECHA });
  await traer(e, ejemplo);
  await e.ir('tarjetas');
  await e.page.evaluate(() => { const D = HTMLDialogElement.prototype; if (!D.showModal) { D.showModal = function () { this.setAttribute('open', ''); }; D.close = function () { this.removeAttribute('open'); }; } window.abrirPlano(); }); // jsdom no trae ventanas <dialog>
  const t = await e.texto('planoLista');
  check(/Por atender \(1\): BSL-3, preventivo no liberado 06\/01/.test(t) && /Preventivo hecho \(4\)/.test(t) && /BM-1, Preventivo 05\/01/.test(t), 'plano: ' + t.slice(0, 260));
  errores(e); await cerrar(e);
});

if (conPantalla) await caso('11) El informe PDF dice los preventivos del mes, de toda la planta, de un área o de una máquina', async () => {
  const e = await equipo(undefined, { fecha: FECHA });
  await traer(e, ejemplo);
  await e.ir('mtCalendar');
  const dim = await e.page.evaluate(() => document.querySelectorAll('#mtPmPlant [data-z="DIM"] .pm-cell').length);
  await e.ir('informes');
  await e.page.evaluate(() => { ['Dash', 'Mach', 'Team', 'Meal', 'Events', 'Parts'].forEach(x => { document.getElementById('reportInc' + x).checked = false; }); document.getElementById('reportIncPm').checked = true; });
  const linea = async (area, maquina = '') => {
    const [pdf] = await Promise.all([e.page.waitForEvent('download'), e.page.evaluate(([a, m]) => { const s = document.getElementById('areaSelect'); s.value = a; s.dispatchEvent(new Event('change', { bubbles: true })); document.getElementById('reportMachine').value = m; window.descargarInforme(); }, [area, maquina])]);
    return /Preventivos de [^)]*/.exec((await readFile(await pdf.path())).toString('latin1'))?.[0];
  };
  const dichos = [await linea('__ALL__'), await linea('Dim'), await linea('Dim', 'BM-1')];
  check(/^Preventivos de 2027-01: 4 de 101 hechos/.test(dichos[0]) && dichos[1] === 'Preventivos de 2027-01: 1 de ' + dim + ' hechos' && dichos[2] === 'Preventivos de 2027-01: 1 de 1 hechos', 'PDF: ' + dichos.join(' | '));
  errores(e); await cerrar(e);
});

if (conPantalla) await caso('12) En teléfono de 360 px nada se sale de la página', async () => {
  const e = await equipo(undefined, { fecha: FECHA, ancho: 360, alto: 740 });
  await e.page.evaluate(() => { document.getElementById('chiaplastAuthGate').hidden = true; });
  await traer(e, ejemplo);
  const cabe = () => e.page.evaluate(() => [document.documentElement.scrollWidth <= innerWidth, [...document.querySelectorAll('.modal.open .modal-box')].every(m => m.scrollWidth <= m.clientWidth + 1)].every(Boolean));
  await e.ir('mtPreventive'); check(await cabe(), 'Últimas ejecuciones');
  const chicos = await e.page.evaluate(() => [...document.querySelectorAll('#mtPreventive .btn')].filter(b => b.offsetHeight && b.offsetHeight < 42).length); check(chicos === 0, 'botones de 42 px o más');
  await e.page.evaluate(() => { [...document.querySelectorAll('#mtPmRows tr')].find(t => /BK-2/.test(t.textContent)).click(); document.querySelector('#modalBody details').open = true; }); check(await cabe(), 'detalle con revisión');
  await e.page.evaluate(() => window.closeModal());
  await previa(e, ejemplo); check(await cabe(), 'vista previa'); await e.tocar('recibirCancelar');
  await e.ir('mtCalendar'); check(await cabe(), 'tablero con no liberada');
  await e.ir('dashboard'); await e.page.evaluate(() => { document.getElementById('preventiveChecklistDisclosure').open = true; }); check(await cabe(), 'lista del Dashboard');
  errores(e); await cerrar(e);
});

if (conPantalla) await caso('13) Aspecto: la lista cabe a 1280 y las casillas de HORNO no se salen en teléfono', async () => {
  const registrosDe = m => archivo(...m.map((id, i) => otro(String(i), id, { revision: 2, estado: 'no_liberada', hizo: 'Responsabledeturno, Técnico 2' })));
  const e = await equipo(undefined, { fecha: FECHA });
  await e.page.evaluate(() => { document.getElementById('chiaplastAuthGate').hidden = true; });
  await traer(e, registrosDe(['CAM:FLEJADORA', 'EXT1:EXT-9', 'DIM:BM-1'])); await e.ir('mtPreventive');
  check(await e.page.evaluate(() => { const t = document.getElementById('mtPmRows').closest('table'); return t.scrollWidth <= t.clientWidth + 1; }), 'las nueve columnas caben');
  check(await e.page.evaluate(() => [...document.querySelectorAll('#mtPmRows .pv-codigo')].every(td => { const r = document.createRange(); r.selectNodeContents(td); return r.getClientRects().length === 1; })), 'el código de la máquina no se parte');
  const tel = await equipo(undefined, { fecha: FECHA, ancho: 360, alto: 740 });
  await tel.page.evaluate(() => { document.getElementById('chiaplastAuthGate').hidden = true; });
  await traer(tel, registrosDe(['DIM:HORNO-1', 'DIM:HORNO-2', 'DIM:BM-1'])); await tel.ir('mtCalendar');
  const malas = await tel.page.evaluate(() => [...document.querySelectorAll('#mtPmPlant .is-nolib')].filter(b => b.scrollWidth > b.clientWidth || parseFloat(getComputedStyle(b.querySelector('small')).fontSize) < 13).map(b => b.dataset.id));
  check(malas.length === 0, 'casillas «No»: ' + malas.join());
  errores(e, tel); await cerrar(e, tel);
});

await terminar();
