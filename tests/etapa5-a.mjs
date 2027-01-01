// Pruebas en navegador de la etapa 5, captura y corrección: pegar, órdenes, ventana «Paro», Historial, repetidos, Power BI y dos equipos.
// Nube falsa dentro de este proceso; no se conecta a nada.
import { readFile } from 'node:fs/promises';
import { Nube, espera, preparar } from './apoyo/navegador.mjs';

const { equipo, check, caso, terminar, conPantalla } = await preparar('etapa5-a');
const FECHA = '2027-01-15T10:00', DIA = '2027-01-15';
const errores = (...es) => check(es.every(e => !e.errores.length), 'sin errores ' + es.flatMap(e => e.errores).slice(0, 2).join(' | '));
const cerrar = (...es) => Promise.all(es.map(e => e.context.close()));
const quieto = async e => { await e.sincronizar(); await espera(450); await e.page.waitForFunction(() => /completada|Error/.test(document.getElementById('supabaseSyncStatus').textContent)); };
const minutos = async e => (await e.db()).events.filter(x => !x.repetidoDe).reduce((a, x) => a + x.minutes, 0);
const cuantos = async e => { const d = await e.db(); return [d.events.length, d.workOrders.length, d.history.length].join(); };
const abierta = e => e.page.evaluate(() => !!document.querySelector('#modal.open'));
const pregunta = e => e.preguntas[e.preguntas.length - 1] || '';
const clave = async (e, desc) => { const x = (await e.db()).events.find(f => f.desc === desc); return x.paro || x._supabaseId; };
const abrir = async (e, desc) => { const k = await clave(e, desc); await e.page.evaluate(c => window.abrirParo(c), k); };
const filasDe = (e, tabla) => e.page.evaluate(t => [...document.querySelectorAll('#' + t + ' tr')].map(f => [...f.children].map(c => c.querySelector('input:not([type=checkbox])')?.value ?? c.textContent.replace(/\s+/g, ' ').trim())), tabla);
const vistaPrevia = (e, caja) => e.page.evaluate(c => [...document.querySelectorAll('#' + c + ' tbody tr')].map(f => [f.children[0].querySelector('input').checked, f.children[1].textContent.replace(/\s+/g, ' ').trim()]), caja);
const casilla = (e, caja, i, si) => e.page.evaluate(([c, n, v]) => { const x = document.querySelector(`#${c} [data-agregar="${n}"]`); x.checked = v; x.dispatchEvent(new Event('change', { bubbles: true })); }, [caja, i, si]);
/** Filas de un reporte diario: [máquina, texto, inicio, duración, kg, malos, tipo]. */
const diario = (...filas) => filas.map(([m, t, ini, dur, kg = '', malos = '', tipo = 'CORRECTIVO'], i) => [i + 1, tipo, m, t, ini, '', dur, kg, malos].join('\t')).join('\n');
const pegar = async (e, texto) => { await e.ir('importar'); await e.poner({ weeklyPaste: texto }); };
const agregar = e => e.boton('Agregar al historial', '#importar');
const A = ['BM-3', 'Cambio de balero', '08:00', '01:00'], B = ['BK-1', 'Resistencia quemada', '09:00', '00:30'], C = ['BM-3', 'Ajuste de banda', '11:00', '00:20', '', '', 'PREVENTIVO'];
const conRepetido = (...mas) => ({ SL_CMMS_DB_v2: JSON.stringify({ machines: [], workOrders: [], history: [], listaUnica: 1, catalogo: [], pmChecks: [], ...Object.assign({}, ...mas) }) });
const ev = (desc, mas = {}) => ({ date: DIA, machine: 'BM-3', type: 'CORRECTIVO', severity: 'Media', desc, minutes: 60, start: '08:00', ...mas });

await caso('1) Reporte diario: dice qué es nuevo y qué ya estaba; pegarlo otra vez no cambia el total', async () => {
  const e = await equipo(undefined, { fecha: FECHA });
  await pegar(e, diario(A, B, C)); await e.boton('Analizar tabla', '#importar');
  check(/3 nuevas · 0 ya estaban · 0 por revisar/.test(await e.texto('weeklyPreview')) && (await vistaPrevia(e, 'weeklyPreview')).every(([si, t]) => si && t === 'Nueva'), 'primera vez: 3 nuevas, con su casilla puesta');
  await agregar(e);
  let d = await e.db();
  check(await cuantos(e) === '3,2,3' && await minutos(e) === 110 && /3 intervenciones agregadas/.test(await e.texto('weeklyImportSummary')), 'entran 3, con orden solo los correctivos');
  check(d.events.every(x => x.paro && x.tecnico === 'Sin asignar') && d.workOrders.every(o => d.events.some(x => x.paro === o.paro && x.desc === o.fault)) && d.history.every(h => d.events.some(x => 'paro:' + x.paro === h[6])) && new Set(d.workOrders.map(o => o.id)).size === 2, 'paro, orden y renglón van ligados y los folios no se repiten');
  await pegar(e, diario(A, B, C)); await agregar(e); // sin vista previa
  check(await cuantos(e) === '3,2,3' && await minutos(e) === 110 && /No se agregó nada · 3 ya estaban/.test(await e.texto('weeklyImportSummary')) && await e.valor('weeklyPaste') === '', 'otra vez: no se agrega nada y lo dice');
  const parecida = ['BM-3', 'Cambio de balero', '08:00', '01:15'];
  await pegar(e, diario(C, parecida, B, B, ['BW-1', 'Sin luz', '', '00:10'], ['BW-1', 'Sin luz', '', '00:10'])); await e.boton('Analizar tabla', '#importar');
  let v = await vistaPrevia(e, 'weeklyPreview');
  check(/1 nueva · 2 ya estaban · 3 por revisar/.test(await e.texto('weeklyPreview')), 'conteo: ' + (await e.texto('weeklyPreview')).slice(0, 90));
  check(v.map(x => x[0]).join() === 'false,true,false,false,true,true' && /^¿Es el mismo\?Guardado: 15\/01\/2027 · BM-3 · 08:00 · 1 h · Cambio de balero/.test(v[1][1]), 'casillas y el guardado al lado: ' + JSON.stringify(v));
  check(v[3][1].startsWith('Dos veces en lo pegado') && !v[3][0] && v[5][1].startsWith('Dos veces en lo pegado') && v[5][0], 'doble con hora no entra; doble sin hora sí');
  await casilla(e, 'weeklyPreview', 4, false); await casilla(e, 'weeklyPreview', 5, false);
  check(/Se agregan 1 de 6/.test(await e.texto('weeklyPreview')), 'la casilla cambia cuántas se agregan');
  await agregar(e);
  check(await cuantos(e) === '4,3,4' && await minutos(e) === 185 && /1 intervención agregada · 2 ya estaban · 2 venían dos veces en lo pegado · 1 se dejó sin agregar/.test(await e.texto('weeklyImportSummary')), 'y se respeta: ' + await e.texto('weeklyImportSummary'));
  await e.ir('eventos');
  check(/1 paro puede estar repetido \(1\.\d h\)/.test(await e.texto('repetidosAviso')), 'la parecida queda como posible repetido: ' + await e.texto('repetidosAviso'));
  await e.page.evaluate(() => window.undoLastChange());
  check(await cuantos(e) === '3,2,3', 'Deshacer quita todo lo de ese pegado');
  // Otra fecha: son otros paros. La vista previa se rehace al cambiarla.
  await pegar(e, diario(A)); await e.boton('Analizar tabla', '#importar');
  check((await vistaPrevia(e, 'weeklyPreview'))[0][1] === 'Ya estaba', 'el mismo día: ya estaba');
  await e.poner({ weeklyDate: '2027-01-14' });
  check((await vistaPrevia(e, 'weeklyPreview'))[0].join() === 'true,Nueva', 'otro día: nueva');
  await e.poner({ weeklyDate: DIA });
  await casilla(e, 'weeklyPreview', 0, true); await agregar(e);
  check(await cuantos(e) === '4,3,4', 'una que ya estaba se puede agregar si la persona quiere');
  errores(e); await cerrar(e);
});

await caso('2) Reporte mensual: igual; las filas sin fecha siguen en el cuadro; el diario completa los kg', async () => {
  const e = await equipo(undefined, { fecha: FECHA }), mes = ['15 de enero de 2027\tCORRECTIVO\tBM-3\tCambio de balero\t08:00\t09:00\t01:00', '15 de enero de 2027\tPREVENTIVO\tBK-1\tEngrase <b>x</b>\t10:00\t10:30\t00:30', 'ayer\tCORRECTIVO\tBK-1\tAlgo\t08:00\t09:00\t01:00'].join('\n');
  await e.ir('mensual'); await e.poner({ monthlyPaste: mes }); await e.boton('Analizar tabla', '#mensual');
  const v = await vistaPrevia(e, 'monthlyPreview');
  check(/2 nuevas · 0 ya estaban · 0 por revisar · 1 sin fecha/.test(await e.texto('monthlyPreview')) && v[2].join() === 'false,Sin fecha' && await e.page.evaluate(() => document.querySelector('#monthlyPreview [data-agregar="2"]').disabled && !document.querySelector('#monthlyPreview b')), 'la fila sin fecha no se puede agregar; lo escrito se enseña como texto');
  await e.boton('Agregar al historial', '#mensual');
  check(await cuantos(e) === '2,1,2' && /^ayer/.test(await e.valor('monthlyPaste')) && /2 intervenciones agregadas · 1 sin agregar/.test(await e.texto('monthlyImportSummary')), 'entran 2 y la otra se queda');
  await e.poner({ monthlyPaste: mes }); await e.boton('Agregar al historial', '#mensual');
  check(await cuantos(e) === '2,1,2' && /No se agregó nada · 2 ya estaban/.test(await e.texto('monthlyImportSummary')), 'otra vez: ya estaban');
  await pegar(e, diario([...A, '4,000', '300'])); await agregar(e);
  const d = await e.db(), x = d.events.find(y => y.machine === 'BM-3');
  check(d.events.length === 2 && x.kgTarget === 4000 && x.kgActual === 300 && x.minutes === 60 && /se le completaron los kg/.test(await e.texto('weeklyImportSummary')), 'el mismo paro en el diario no se repite y trae sus kg');
  errores(e); await cerrar(e);
});

await caso('3) Registrar, Nueva OT y cerrar: un paro en los tres lugares', async () => {
  const e = await equipo(undefined, { fecha: FECHA });
  await e.evento('Alarma del VFD', 45);
  await e.page.evaluate(() => { window.openModal('person'); document.getElementById('per_n').value = 'Técnico 1'; window.savePerson(); });
  const ot = (falla, h) => e.page.evaluate(([f, x]) => { window.openModal('workOrder'); document.getElementById('f_m').value = 'BM-3'; document.getElementById('f_f').value = f; document.getElementById('f_h').value = x; window.saveWO(); }, [falla, h]);
  await ot('Con paro', 2.5); await ot('Sin paro', 0);
  let d = await e.db();
  check(await cuantos(e) === '2,2,3' && d.events[0].type === 'CORRECTIVO' && d.events[0].minutes === 150 && d.events[0].tecnico === 'Técnico 1' && d.events[0].paro === d.workOrders[1].paro && d.workOrders[0].id !== d.workOrders[1].id, 'la OT con horas crea su paro; la de 0 h, solo la orden');
  check(d.workOrders.every(o => /^OT-270115-[0-9A-F]{5}$/.test(o.id)), 'folio nuevo: ' + d.workOrders[0].id);
  await e.ir('correctivo');
  const boton = (falla, texto) => e.page.evaluate(([f, t]) => { const fila = [...document.querySelectorAll('#woTable tr')].find(x => x.children[3].textContent === f); [...fila.querySelectorAll('button')].find(b => b.textContent === t).click(); }, [falla, texto]);
  await boton('Con paro', 'Ver');
  check(await e.texto('modalTitle') === 'Paro' && await e.valor('pa_desc') === 'Con paro', 'una abierta con paro también se puede ver');
  await boton('Con paro', 'Cerrar');
  check(/Cerrar orden OT-/.test(await e.texto('modalTitle')) && await e.valor('ot_tiempo') === '2 h 30 min' && e.preguntas.length === 0, 'cerrar enseña el tiempo de paro en una ventana');
  await e.tocar('otCerrar');
  d = await e.db();
  check(d.history.length === 3 && d.history.find(h => h[3] === 'Con paro')[5] === 'Cerrado' && d.workOrders[1].status === 'Cerrada' && d.workOrders[1].cerrada === DIA && d.events[0].minutes === 150 && !d.events[0].corregido, 'el renglón queda «Cerrado», sin otro renglón y sin tocar minutos');
  await boton('Sin paro', 'Cerrar');
  await e.poner({ ot_tiempo: 'un rato' }); await e.tocar('otCerrar');
  check(await abierta(e) && /No se entiende el tiempo/.test(await e.texto('toast')), 'un tiempo que no se entiende no cierra');
  await e.poner({ ot_tiempo: '1 h 15' }); await e.tocar('otCerrar');
  d = await e.db();
  check(await cuantos(e) === '3,2,3' && d.events.find(x => x.desc === 'Sin paro').minutes === 75 && d.history.find(h => h[3] === 'Sin paro')[5] === 'Cerrado', 'al escribir el tiempo nace su paro');
  check((await filasDe(e, 'woTable')).map(f => f[6]).join() === '1.25,2.5', 'la columna de horas es la del paro: ' + (await filasDe(e, 'woTable')).map(f => f[6]).join());
  await boton('Sin paro', 'Ver');
  check(await e.texto('modalTitle') === 'Paro' && await e.valor('pa_tiempo') === '1 h 15 min', '«Ver» de una cerrada abre su paro');
  await e.page.evaluate(() => window.closeModal()); await e.page.evaluate(() => window.undoLastChange());
  check(await cuantos(e) === '2,2,3' && (await e.db()).workOrders.find(o => o.fault === 'Sin paro').status === 'Abierta', 'Deshacer el cierre quita el paro y reabre la orden');
  errores(e); await cerrar(e);
});

await caso('4) Folios repetidos de antes: se cierra esa orden y no la otra', async () => {
  const o = (machine, id) => ({ id: 'OT-123456', date: DIA, machine, fault: 'x', priority: 'Media', status: 'Abierta', downtime: 1, technician: 'T', _supabaseId: id });
  const e = await equipo(undefined, { fecha: FECHA, guardado: conRepetido({ events: [], workOrders: [o('BM-3', 'o1'), o('BK-1', 'o2')] }) });
  await e.ir('correctivo');
  await e.page.evaluate(() => { document.querySelectorAll('#woTable tr')[1].querySelector('button').click(); document.getElementById('otCerrar').click(); });
  check((await e.db()).workOrders.map(x => x.machine + x.status).join() === 'BM-3Abierta,BK-1Cerrada', 'cada fila es la suya');
  errores(e); await cerrar(e);
});

await caso('5) Ventana «Paro»: ver, corregir y borrar en todos lados', async () => {
  const e = await equipo(undefined, { fecha: FECHA });
  await pegar(e, diario(A, B)); await agregar(e);
  await e.ir('eventos'); await e.boton('Ver o corregir', '#eventList');
  check(await abierta(e) && await e.texto('modalTitle') === 'Paro' && await e.valor('pa_desc') === await e.page.evaluate(() => document.querySelector('#eventList .item > div:nth-child(3)').textContent), 'se abre desde Fallas y eventos');
  await abrir(e, 'Cambio de balero');
  await e.tocar('paGuardar');
  check(!await abierta(e) && /No cambió nada/.test(await e.texto('toast')) && !(await e.db()).events.some(x => x.corregido), 'guardar sin cambiar no toca nada');
  await abrir(e, 'Cambio de balero'); await e.poner({ pa_tiempo: 'mucho' }); await e.tocar('paGuardar');
  check(await abierta(e) && await minutos(e) === 90, 'un tiempo ilegible no se guarda');
  await e.poner({ pa_tiempo: '2 h 30', pa_maquina: 'BM-4', pa_desc: 'Balero <i>roto</i>', pa_tecnico: 'Técnico 2', pa_severidad: 'Alta' });
  await e.llena(true); await e.tocar('paGuardar'); await e.llena(false);
  check(await abierta(e) && await e.valor('pa_tiempo') === '2 h 30' && await minutos(e) === 90, 'sin memoria: la ventana sigue con lo escrito y no cambió nada');
  await e.tocar('paGuardar');
  let d = await e.db(), x = d.events.find(y => y.machine === 'BM-4'), o = d.workOrders.find(y => y.paro === x.paro), h = d.history.find(y => y[6] === 'paro:' + x.paro);
  check(!await abierta(e) && x.minutes === 150 && x.severity === 'Alta' && x.componente && o.machine === 'BM-4' && o.downtime === 2.5 && o.fault === 'Balero <i>roto</i>' && o.technician === 'Técnico 2' && h.slice(2, 5).join() === 'BM-4,Balero <i>roto</i>,Técnico 2', 'corregir llega al paro, a su orden y a su renglón');
  check(x.capturado.minutes === 60 && x.capturado.machine === 'BM-3', 'lo capturado primero queda');
  await abrir(e, 'Balero <i>roto</i>');
  check(/Lo que se capturó primero.*MáquinaBM-3.*Tiempo de paro1 h/.test(await e.texto('modalBody')) && !await e.page.evaluate(() => !!document.querySelector('#modalBody i')), 'y se enseña');
  await e.tocar('paBorrar');
  check(/Se borra de Fallas y eventos, Órdenes e Historial: 2 h 30 min de paro en 1 día\./.test(pregunta(e)) && await cuantos(e) === '1,1,1' && !await abierta(e), 'borrar dice qué se va y lo quita de los tres: ' + pregunta(e).replace(/\n+/g, ' '));
  await e.page.evaluate(() => window.undoLastChange());
  check(await cuantos(e) === '2,2,2', 'Deshacer lo regresa completo');
  await e.page.evaluate(() => window.abrirParo('no existe'));
  check(!await abierta(e) && /ya no está/.test(await e.texto('toast')), 'uno que ya no está lo dice');
  errores(e); await cerrar(e);
});

await caso('6) Historial: un renglón por paro; editar, elegir y borrar', async () => {
  const e = await equipo(undefined, { fecha: FECHA, guardado: conRepetido({
    events: [ev('Largo', { machine: 'BK-1', date: '2027-01-13', minutes: 3000, start: '', _supabaseId: 'e1' }), ev('Viejo', { _supabaseId: 'e2' })],
    workOrders: [{ id: 'OT-1', date: DIA, machine: 'BM-3', fault: 'Viejo', priority: 'Media', status: 'Cerrada', downtime: 1, technician: 'T', _supabaseId: 'o1' }],
    history: [[DIA, 'Correctivo', 'BM-3', 'Viejo', 'T', 'Cerrado', '__cloudid:h1', '__cloudts:'], [DIA, 'Evento', 'BM-3', 'Viejo', 'T', 'Registrado', '__cloudid:h2', '__cloudts:'], [DIA, 'Preventivo', 'BM-3', 'Ejecutado: engrase', 'T', 'Cerrado', '__cloudid:h3', '__cloudts:']] }) });
  await e.ir('historial');
  let f = await filasDe(e, 'historyTable');
  check(f.length === 3 && f.map(x => x[4]).join() === 'Viejo,Ejecutado: engrase,Largo' && /· 3 registros/.test(await e.texto('historyFilterLabel')), 'un renglón por paro, el que no es paro, y el de varios días que toca hoy: ' + f.map(x => x[4]).join());
  await e.poner({ sideRefDateInput: '2027-01-16' });
  check((await filasDe(e, 'historyTable')).length === 1 && /Sin registros/.test(await e.texto('historyTable')), 'pasado su último día ya no sale');
  await e.poner({ sideRefDateInput: DIA, historyFilter: 'ot-1' });
  check((await filasDe(e, 'historyTable')).length === 1, 'buscar también encuentra el folio');
  await e.poner({ historyFilter: '' });
  await e.page.evaluate(() => { const c = document.querySelector('#historyTable input[onchange^="historyEditDesc"]'); c.value = 'Viejo corregido'; c.dispatchEvent(new Event('change', { bubbles: true })); });
  let d = await e.db();
  check(d.events.find(x => x._supabaseId === 'e2').desc === 'Viejo corregido' && d.workOrders[0].fault === 'Viejo corregido' && d.history.filter(h => h[3] === 'Viejo corregido').length === 2, 'editar la descripción cambia el paro, la orden y sus renglones');
  // Se elige uno, llega otro arriba: la selección sigue en el mismo.
  await e.page.evaluate(() => { document.querySelectorAll('#historyTable input[type=checkbox]')[1].click(); });
  await e.evento('Recién llegado');
  const elegido = await e.page.evaluate(() => [...document.querySelectorAll('#historyTable tr')].filter(t => t.querySelector('input[type=checkbox]').checked).map(t => t.querySelector('input:not([type=checkbox])').value).join());
  check(elegido === 'Ejecutado: engrase' && /1 seleccionados/.test(await e.texto('historySelCount')), 'la selección sigue en su renglón: ' + elegido);
  const [csv] = await Promise.all([e.page.waitForEvent('download'), e.page.evaluate(() => { window.historyExportSelected(); })]), lineas = (await readFile(await csv.path(), 'utf8')).replace('\uFEFF', '').split('\n');
  check(lineas.length === 2 && lineas[0] === '"Fecha";"Tipo";"Máquina";"Descripción";"Técnico";"Resultado"' && /Ejecutado: engrase/.test(lineas[1]), 'exportar saca lo elegido con las columnas de siempre');
  await e.page.evaluate(() => { [...document.querySelectorAll('#historyTable tr')].find(t => t.querySelector('input:not([type=checkbox])').value === 'Viejo corregido').querySelector('input[type=checkbox]').click(); window.historyDeleteSelected(); });
  d = await e.db();
  check(/¿Eliminar 2 registros/.test(pregunta(e)) && /1 es un paro\. Se borra de Fallas y eventos, Órdenes e Historial: 1 h/.test(pregunta(e)) && /Los otros 1 solo están en el Historial/.test(pregunta(e)) && d.events.map(x => x.desc).join() === 'Recién llegado,Largo' && d.workOrders.length === 0 && d.history.length === 1, 'borrar varios se lleva los paros completos y lo dice antes');
  await e.boton('Ver', '#historyTable');
  check(await e.texto('modalTitle') === 'Paro', 'y desde ahí se abre el paro');
  errores(e); await cerrar(e);
});

await caso('7) Repetidos: avisar, juntar, separar y decir que son distintos', async () => {
  const tres = ['a', 'b', 'c'].map(k => ev('Tres veces', { machine: 'BK-1', minutes: 30, paro: k }));
  const e = await equipo(undefined, { fecha: FECHA, guardado: conRepetido({ events: [ev('Igual'), ev('Igual'), ev('Sin hora', { start: '', minutes: 10 }), ev('Sin hora', { start: '', minutes: 10 }), ...tres, ev('Otro mes', { date: '2026-11-02' }), ev('Otro mes', { date: '2026-11-02' })] }) });
  await e.ir('eventos');
  check(/4 paros pueden estar repetidos \(2\.2 h\)\. En todo lo guardado: 5 \(3\.2 h\)/.test(await e.texto('repetidosAviso')), 'aviso: ' + await e.texto('repetidosAviso'));
  const total = async () => (await e.page.evaluate(() => [...document.querySelectorAll('#eventList .item')].length));
  check(await total() === 7, 'mientras no se decida cuentan todos');
  await e.boton('Revisar', '#repetidosAviso');
  check(/Juntar los 3 que son iguales en todo, con hora/.test(await e.texto('modalBody')), 'los iguales sin hora no van en el botón de todos');
  await e.boton('Juntar los 3 que son iguales en todo, con hora', '#modal');
  check(/van a juntar 3 paros[^]*baja 2\.0 h[^]*No se borra nada/.test(pregunta(e)) && await total() === 4 && (await e.db()).events.length === 9, 'pregunta con las horas, junta y no borra');
  check(/1 paro puede estar repetido \(0\.2 h\), en lo que estás viendo/.test(await e.texto('modalBody')), 'queda el de sin hora');
  await e.boton('Son distintos', '#modal');
  check(/No queda nada por revisar/.test(await e.texto('modalBody')) && await total() === 4, '«Son distintos» ya no lo propone y sigue contando');
  await e.boton('Ver los de todo lo guardado (1)', '#modal'); await e.boton('Es el mismo: juntar', '#modal');
  check(await e.texto('repetidosAviso') === '' && (await e.db()).events.filter(x => x.repetidoDe).length === 4, 'y los de otros meses también se revisan');
  await abrir(e, 'Tres veces');
  check(/2 repetidos que se juntaron con este/.test(await e.texto('modalBody')), 'la ventana del paro los enseña');
  await e.boton('Separar', '#modal');
  check(await total() === 5 && /1 repetido que se juntó con este/.test(await e.texto('modalBody')) && await e.texto('repetidosAviso') === '', 'separar lo regresa y no se vuelve a proponer');
  await e.tocar('paBorrar');
  check(/También se borra 1 repetido que se juntó con este/.test(pregunta(e)) && (await e.db()).events.length === 7, 'borrar avisa que se lleva al juntado');
  for (let i = 0; i < 2; i++) await e.page.evaluate(() => window.undoLastChange());
  check(await total() === 4 && (await e.db()).events.length === 9, 'Deshacer regresa el borrado y la separación');
  errores(e); await cerrar(e);
});

await caso('8) Power BI: la suma del archivo es la de la pantalla', async () => {
  const e = await equipo(undefined, { fecha: FECHA, guardado: conRepetido({ events: [100, 200, 120, 50, 70, 40, 60].map((m, i) => ev('paro ' + i, { minutes: m, start: '' })).concat(ev('rep', { minutes: 60, paro: 'x', repetidoDe: 'no está' }), ev('otra vez', { minutes: 500, repetidoDe: 'x', paro: 'y' }), ev('de noche', { minutes: 0, start: '' })).slice(0, 9), workOrders: [] }) });
  const [csv] = await Promise.all([e.page.waitForEvent('download'), e.page.evaluate(() => { window.exportPowerBI(); })]), filas = (await readFile(await csv.path(), 'utf8')).replace('\uFEFF', '').split('\n').map(l => l.slice(1, -1).split('";"'));
  const suma = filas.slice(1).reduce((a, f) => a + Number(f[7]), 0);
  check(filas.length === 9 && suma === 700 && filas[0].slice(-3).join() === 'clase,dia_de_paro,id_paro' && filas[1].slice(10, 12).join() === 'falla,1 de 1', 'renglones y suma: ' + (filas.length - 1) + ', ' + suma);
  await e.poner({ sidePeriodSelect: 'month' }); await e.ir('eventos');
  const pantalla = await e.page.evaluate(() => [...document.querySelectorAll('#eventList .item')].reduce((a, x) => a + Number(x.textContent.match(/Paro: (\d+) min/)[1]), 0));
  check(pantalla === suma, 'en pantalla: ' + pantalla);
  errores(e); await cerrar(e);
});

await caso('9) FLEJADORA sin precisar: al decir cuál era cambian el paro, su orden y su renglón', async () => {
  const S = 'FLEJADORA (sin precisar)';
  const e = await equipo(undefined, { fecha: FECHA, guardado: conRepetido({ events: [ev('texto uno', { machine: S, paro: 'k' })], workOrders: [{ id: 'OT-1', date: DIA, machine: S, fault: 'otro texto', priority: 'Media', status: 'Cerrada', downtime: 1, technician: 'T', paro: 'k' }, { id: 'OT-2', date: DIA, machine: S, fault: 'solo orden', priority: 'Media', status: 'Cerrada', downtime: 2, technician: 'T' }], history: [[DIA, 'CORRECTIVO', S, 'otro texto más', 'T', 'Importado • x', 'paro:k']] }) });
  await e.ir('tarjetas');
  check(/2 registro\(s\) de una FLEJADORA/.test(await e.texto('mdbAvisos')), 'dos paros, no cuatro registros');
  for (let i = 0; i < 2; i++) await e.page.evaluate(() => { document.querySelector('#mdbAvisos [data-ruta="events"] select').value = 'FLEJADORA-2'; document.querySelector('#mdbAvisos [data-ruta="events"] button').click(); });
  const d = await e.db();
  check([...d.events.map(x => x.machine), ...d.workOrders.map(x => x.machine), ...d.history.map(h => h[2])].every(m => m === 'FLEJADORA-2') && d.events.length === 2 && !/que no se sabe cuál/.test(await e.texto('mdbAvisos')), 'los tres lugares quedan iguales');
  errores(e); await cerrar(e);
});

await caso('10) Dos equipos: corregir, juntar, separar y borrar llegan completos', async () => {
  const nube = new Nube(), a = await equipo(nube, { sesion: true, fecha: FECHA }), b = await equipo(nube, { sesion: true, fecha: FECHA });
  await pegar(a, diario(A, B)); await agregar(a);
  await pegar(b, diario(A)); await agregar(b); // el mismo reporte en dos equipos que no se habían visto
  for (const e of [a, b, a]) await quieto(e);
  check(await cuantos(a) === '3,3,3' && await cuantos(b) === '3,3,3', 'llegan los dos');
  await a.ir('eventos');
  check(/1 paro puede estar repetido/.test(await a.texto('repetidosAviso')), 'y se avisa del repetido');
  await a.boton('Revisar', '#repetidosAviso'); await a.boton('Es el mismo: juntar', '#modal'); await a.page.evaluate(() => window.closeModal());
  await quieto(a); await quieto(b);
  await b.ir('eventos');
  check(await minutos(b) === 90 && await b.page.evaluate(() => document.querySelectorAll('#eventList .item').length) === 2 && /1 repetido juntado/.test(await b.texto('eventList')), 'juntado en uno, juntado en el otro');
  await abrir(b, 'Resistencia quemada'); await b.poner({ pa_tiempo: '45', pa_desc: 'Resistencia nueva' }); await b.tocar('paGuardar');
  await quieto(b); await quieto(a);
  const d = await a.db(), x = d.events.find(y => y.desc === 'Resistencia nueva');
  check(x?.minutes === 45 && x.capturado.minutes === 30 && d.workOrders.some(o => o.fault === 'Resistencia nueva' && o.downtime === 0.75) && d.history.some(h => h[3] === 'Resistencia nueva'), 'corregido en uno, corregido en los tres lugares del otro');
  await abrir(a, 'Cambio de balero'); await a.tocar('paBorrar');
  await quieto(a); await quieto(b);
  check(await cuantos(b) === '1,1,1' && ['events', 'workOrders', 'history'].every(k => nube.de(k).length === 1), 'borrado en uno, con su juntado, borrado en el otro y en la nube: ' + await cuantos(b));
  // Lo que haría una 1.5.0: cerrar agrega otro renglón sin liga y borrar quita solo el renglón.
  await a.page.evaluate(() => { window.openModal('person'); document.getElementById('per_n').value = 'Técnico 1'; window.savePerson(); window.openModal('workOrder'); document.getElementById('f_m').value = 'BM-2'; document.getElementById('f_f').value = 'De la otra versión'; document.getElementById('f_h').value = 1; window.saveWO(); });
  await quieto(a);
  const t = new Date(Date.now() + 86400000 * 400).toISOString(), poner = (id, collection, record) => nube.filas.set(id, { id, tipo: 'diario', fecha_reporte: DIA, area: '', maquina: '', datos: { _syncVersion: 1, collection, record, deleted: false, clientUpdatedAt: t }, actualizado_en: t });
  const o = nube.de('workOrders').find(f => f.datos.record.fault === 'De la otra versión');
  poner(o.id, 'workOrders', { ...o.datos.record, status: 'Cerrada' });
  poner('20000000-0000-4000-8000-000000000001', 'history', ['2027-01-16', 'Correctivo', 'BM-2', 'De la otra versión', 'Técnico 1', 'Cerrado']);
  await quieto(a); await a.ir('historial');
  const filas = (await filasDe(a, 'historyTable')).filter(f => f[4] === 'De la otra versión');
  check(filas.length === 1 && /^Cerrado/.test(filas[0][6]), 'cerrada en una 1.5.0: sigue siendo un renglón: ' + JSON.stringify(filas));
  errores(a, b); await cerrar(a, b);
});

await caso('11) En el teléfono nada se sale', async () => {
  const e = await equipo(undefined, { fecha: FECHA, ancho: 412, alto: 900, guardado: conRepetido({ events: [ev('Texto largo sin espacios ' + 'x'.repeat(60), { start: '22:00', minutes: 3000, corregido: '2027-01-15T10:00:00.000Z', capturado: { minutes: 60, desc: 'y'.repeat(80) } }), ...[1, 2, 3].map(() => ev('Tres veces igual'))] }) });
  const cabe = () => e.page.evaluate(() => { const c = document.querySelector('#modal .modal-box'); return c.scrollWidth <= c.clientWidth && document.documentElement.scrollWidth <= window.innerWidth; });
  const chicos = () => e.page.evaluate(() => [...document.querySelectorAll('#modal .modal-box button, #eventList button, #repetidosAviso button')].filter(b => b.getBoundingClientRect().height < 42 && b.offsetParent).map(b => b.textContent).join());
  await e.ir('eventos');
  check(/Duró|en total 3000 min en 3 días/.test(await e.texto('eventList')), 'un paro de varios días dice cuánto es de este día');
  await e.page.evaluate(() => [...document.querySelectorAll('#eventList button')][0].click());
  if (conPantalla) check(await cabe() && await chicos() === '', 'ventana del paro: ' + await chicos());
  await e.page.evaluate(() => window.revisarRepetidos());
  if (conPantalla) check(await cabe() && await chicos() === '', 'ventana de repetidos: ' + await chicos());
  await e.page.evaluate(() => window.closeModal());
  await pegar(e, diario(A, B)); await e.boton('Analizar tabla', '#importar');
  if (conPantalla) check(await e.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'vista previa: la tabla se desplaza dentro de su caja');
  errores(e); await cerrar(e);
});

await terminar();
