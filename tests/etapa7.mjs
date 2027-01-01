// Pruebas en navegador de la etapa 7: Kanban y Recordatorios con las tablets. Nube falsa dentro de este proceso; no se conecta a nada.
import { Nube, espera, preparar } from './apoyo/navegador.mjs';

const { equipo, check, caso, terminar } = await preparar('etapa7');
const FECHA = '2027-01-15T10:00', P = Nube.pendiente, hora = (h, m, d = 15) => new Date(2027, 0, d, h, m).toISOString();
const TABLET = { nombre: 'Tablet DIM', activa: true, equipo: 'K7', version: '1.6.0', pendientes: 0, visto_en: hora(9, 56), ultimo_envio: null, pendientes_en: null, areas: null };
const nubeCon = (...renglones) => { const n = Object.assign(new Nube(), { buzon: [], etapa7: true, tablets: [{ ...TABLET }] }); n.dejar(...renglones); return n; };
const TAREA = { title: 'Cambiar banda', machine: 'FLEJADORA', machineLabel: 'BSL · FLEJADORA', due: '2027-01-18', owner: 'Técnico 1', details: '', status: 'todo', createdAt: hora(8, 0) };
const AVISO = { title: 'Engrasar', machine: '', machineLabel: 'General', date: '2027-01-18', time: '', owner: '', details: '', done: false, createdAt: hora(8, 0) };
const deTablet = (tipo, id, cambios, mas = {}) => P(tipo, id, cambios, { nuevo: true, ...mas }, { recibido_en: hora(9, 58) });
const acabar = async (...es) => { check(es.every(e => !e.errores.length), 'sin errores ' + es.flatMap(e => e.errores).slice(0, 2).join(' | ')); await Promise.all(es.map(e => e.context.close())); };
const abrir = async (nube, mas = {}) => { const e = await equipo(nube, { sesion: true, fecha: FECHA, ...mas }); await e.page.waitForFunction(() => /completada|Error/.test(document.getElementById('supabaseSyncStatus').textContent)); await espera(60); return e; };
const quieto = async e => { await e.sincronizar(); await espera(60); };
const tablero = e => e.texto('mtKanbanBoard'), lista = e => e.texto('mtReminderRows');
const llegadas = (e, vista) => e.page.evaluate(v => [...document.querySelectorAll(`#${v} [data-llegada]`)].map(x => (x.hidden ? '' : x.textContent + (x.classList.contains('b-warn') ? ' (ámbar)' : ''))).join(' | '), vista);
const ponerAviso = async (e, campos) => { await e.ir('mtReminders'); await e.poner({ mtReminderTitle: 'Aviso', mtReminderMachine: '', mtReminderDate: '2027-01-15', mtReminderTime: '', ...campos }); await e.boton('Guardar recordatorio', '#mtReminders'); };
const tarjeta = e => e.page.evaluate(() => document.querySelector('#mtPreventive [data-tablets]').textContent.replace(/\s+/g, ' ').trim());

await caso('1) Lo de la tablet llega solo a su lugar, con un aviso por vuelta', async () => {
  const nube = nubeCon(deTablet('tarea', 'z', TAREA), deTablet('recordatorio', 'z', AVISO)), e = await abrir(nube);
  check(await e.texto('toast') === 'Las tablets cambiaron 2 pendientes', 'avisa: ' + await e.texto('toast'));
  await e.ir('mtKanban'); check(/Por hacer 1Cambiar banda De la tabletBSL · FLEJADORA BSL · 2027-01-18 · Técnico 1/.test(await tablero(e)), 'en Por hacer, con la FLEJADORA de su área: ' + await tablero(e));
  await e.ir('mtReminders'); check(/2027-01-18 Engrasar De la tabletGeneral—Pendiente/.test(await lista(e)), 'en Recordatorios: ' + await lista(e));
  await e.page.evaluate(() => { document.getElementById('toast').textContent = ''; }); await quieto(e); check(await e.texto('toast') === '', 'volver a leer no avisa');
  await e.ir('mtKanban'); nube.dejar(deTablet('tarea', 'z', { status: 'done' })); await e.page.evaluate(() => window.nubeAvisar('chiaplast_tablet_envios', { clase: 'pendiente' }));
  await e.aviso('Las tablets cambiaron 1 pendiente'); check(/Terminado 1Cambiar banda/.test(await tablero(e)), 'en tiempo real pasa a Terminado sin tocar nada');
  await e.page.evaluate(() => window.undoLastChange()); check(/No hay cambios para deshacer/.test(await e.texto('toast')), 'no es algo que deshacer');
  nube.dejar({ llave: 'preventivo|p|1|x', clase: 'preventivo', fecha: '2027-01-15', registro: { v: 1, id: 'p', folio: 'F-1', revision: 1, maquinaId: 'DIM:BM-1', fecha: '2027-01-15', hora: '08:40', estado: 'liberada', puntos: [], mediciones: [], pruebas: [], origen: 'informes', creado: hora(8, 0), modificado: hora(8, 0) } }, deTablet('recordatorio', 'z', { done: true }));
  await quieto(e); check(await e.texto('toast') === 'Llegó 1 preventivo de las tablets. Las tablets cambiaron 1 pendiente', 'los dos avisos en uno: ' + await e.texto('toast'));
  const viejo = await abrir(nube, { conBuzon: false }); await viejo.ir('mtKanban'); check(/Cambiar banda/.test(await tablero(viejo)), 'un equipo que no conoce el buzón también lo ve'); await acabar(e, viejo);
});

await caso('2) Cada 2 minutos, aunque no haya tiempo real', async () => {
  const nube = nubeCon(), e = await abrir(nube), mirar = () => e.page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); }), lecturas = nube.lecturas;
  await e.reloj('2027-01-15T10:03'); await mirar(); await espera(200); check(nube.lecturas === lecturas, 'sin nada nuevo no baja toda la nube');
  nube.dejar(deTablet('tarea', 'z', TAREA)); await e.reloj('2027-01-15T10:06'); await mirar(); await e.aviso('Las tablets cambiaron 1 pendiente'); await acabar(e);
});

await caso('3) En qué tablets está cada recordatorio', async () => {
  const nube = nubeCon(), e = await abrir(nube); await ponerAviso(e, { mtReminderTime: '11:30' });
  check(await llegadas(e, 'mtReminders') === 'Todavía no llega a ninguna tablet (ámbar)', 'faltan menos de 2 horas: ámbar: ' + await llegadas(e, 'mtReminders'));
  await e.ir('mtKanban'); await e.poner({ mtTaskTitle: 'Con fecha', mtTaskMachine: 'BK-1', mtTaskDue: '2027-01-20' }); await e.boton('Agregar tarea', '#mtKanban'); await e.poner({ mtTaskTitle: 'Sin fecha' }); await e.boton('Agregar tarea', '#mtKanban');
  check(await llegadas(e, 'mtKanban') === ' | Todavía no llega a ninguna tablet', 'la tarea sin fecha no dice nada: ' + await llegadas(e, 'mtKanban'));
  await quieto(e); nube.pedirPendientes('Tablet DIM', ['DIM'], hora(10, 20)); await e.reloj('2027-01-15T10:21'); await e.page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); }); await espera(150);
  check(await llegadas(e, 'mtKanban') === ' | Ninguna tablet es de CAM: no va a sonar.', 'una tarea de otra área: ' + await llegadas(e, 'mtKanban'));
  await e.ir('mtReminders'); check(await llegadas(e, 'mtReminders') === 'Ya está en Tablet DIM', 'al pedir la lista la tablet: ' + await llegadas(e, 'mtReminders'));
  nube.pedirPendientes('Tablet DIM', ['DIM'], hora(10, 22), false); await e.reloj('2027-01-15T10:24'); await e.page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); }); await espera(150);
  check(await llegadas(e, 'mtReminders') === 'Está en Tablet DIM, pero ahí no suena: falta un permiso en la tablet. (ámbar)', 'llegó, pero ahí no suena: ' + await llegadas(e, 'mtReminders'));
  await e.ir('mtPreventive'); check(/Tablet DIMAl corriente.*ahí no suenan los avisos: falta un permiso en la tablet · Informes/.test(await tarjeta(e)), 'y la tarjeta «Tablets» también: ' + await tarjeta(e)); await e.ir('mtReminders');
  await e.boton('Atender', '#mtReminderRows'); check(await llegadas(e, 'mtReminders') === '' && /Atendido/.test(await lista(e)) && !/Regresar/.test(await lista(e)), 'atendido ya no dice nada');
  check((await e.db()).reminders[0].estadoEn > hora(10, 20), 'y queda cuándo se atendió'); await acabar(e);
  const sin = await abrir(new Nube()); await ponerAviso(sin, {}); check(await llegadas(sin, 'mtReminders') === 'No hay tablets conectadas: no va a sonar.', 'sin tablets lo dice');
  const sin7 = await abrir(Object.assign(nubeCon(), { etapa7: false })); await ponerAviso(sin7, {}); check(await llegadas(sin7, 'mtReminders') === 'Las tablets todavía no reciben pendientes: no va a sonar.', 'con la nube sin la etapa 7 también');
  await sin7.ir('mtPreventive'); check(/Tablet DIMAl corrienteÚltima señal: hace 4 min · sin pendientes · Informes 1\.6\.0$/.test(await tarjeta(sin7)), 'y la tarjeta «Tablets» sale como siempre: ' + await tarjeta(sin7)); await acabar(sin, sin7);
});

await caso('4) El texto de Recordatorios dice lo cierto', async () => {
  const e = await abrir(nubeCon()), t = await e.page.evaluate(() => document.getElementById('mtReminders').textContent);
  check(!/permisos del navegador/.test(t) && /suenan en las tablets de esa área con Informes 1\.6\.0; los generales, en todas\. Sin hora, suenan a las 8:00 a\. m\. La tablet los recibe al tener la app abierta; después suenan aunque esté cerrada, si la tablet tiene permitidos los avisos\./.test(t), 'dónde, cuándo y qué hace falta'); await acabar(e);
});

await caso('5) Texto de la tablet con HTML: se ve tal cual y no se ejecuta', async () => {
  const feo = '<img src=x onerror="window.__mal=1">\'"', nube = nubeCon(deTablet('tarea', feo, { ...TAREA, title: feo, details: feo, owner: feo, machine: feo, machineLabel: feo }), deTablet('recordatorio', feo, { ...AVISO, title: feo, details: feo, machine: feo }));
  nube.tablets[0].nombre = feo; nube.tablets[0].pendientes_en = hora(9, 59); const e = await abrir(nube), limpio = () => e.page.evaluate(() => document.querySelectorAll('main img').length === 0 && !window.__mal);
  await e.ir('mtKanban'); check((await tablero(e)).includes('<img src=x') && (await llegadas(e, 'mtKanban')).startsWith('Ya está en <img') && await limpio(), 'Kanban'); await e.boton('Terminar', '#mtKanbanBoard'); check(/Terminado 1/.test(await tablero(e)), 'y sus botones sirven');
  await e.ir('mtReminders'); check((await lista(e)).includes('<img src=x') && await limpio(), 'Recordatorios'); await e.boton('Atender', '#mtReminderRows'); check(/Atendido/.test(await lista(e)), 'y sus botones también'); await acabar(e);
});

await caso('6) Mover, deshacer y eliminar desde los botones de siempre', async () => {
  const nube = nubeCon(deTablet('tarea', 'z', TAREA)), e = await abrir(nube), fila = () => nube.de('kanban')[0]?.datos.record; await e.ir('mtKanban');
  await e.boton('En proceso', '#mtKanbanBoard'); const uno = (await e.db()).kanban[0].estadoEn; check(uno > hora(9, 59), 'mover anota cuándo'); nube.dejar(deTablet('tarea', 'z', { status: 'done', details: 'Ya quedó' })); await quieto(e);
  check(/En proceso 1Cambiar banda.*Ya quedó/.test(await tablero(e)) && fila().status === 'doing', 'lo que se movió aquí después se queda, y el detalle de la tablet entra: ' + await tablero(e));
  await e.boton('Terminar', '#mtKanbanBoard'); await e.page.evaluate(() => window.undoLastChange()); check(/En proceso 1/.test(await tablero(e)) && (await e.db()).kanban[0].estadoEn > uno, 'Deshacer lo regresa, con hora nueva');
  await e.boton('Eliminar', '#mtKanbanBoard'); await quieto(e); nube.dejar(deTablet('tarea', 'z', { status: 'todo' })); await quieto(e); check(!/Cambiar banda/.test(await tablero(e)) && nube.de('kanban', true).length === 1, 'eliminado no revive'); await acabar(e);
});

await caso('7) La tarjeta «Tablets» con la etapa 7', async () => {
  const nube = nubeCon({ ...P('tarea', 'x', null), recibido_en: hora(9, 0) }, deTablet('tarea', 'y', TAREA, { v: 2 })); nube.tablets = [{ ...TABLET, pendientes_en: hora(9, 56) }, { ...TABLET, nombre: 'Tablet vieja', version: '1.5.0' }, { ...TABLET, nombre: 'Tablet lenta', pendientes_en: hora(18, 12, 13) }];
  const e = await abrir(nube); await e.ir('mtPreventive'); const t = await tarjeta(e);
  check(/Tablet DIMAl corrienteÚltima señal: hace 4 min · nada por enviar · Informes 1\.6\.0Tablet lenta/.test(t) && /Tablet vieja.*todavía no recibe pendientes de Statistics · Informes 1\.5\.0/.test(t) && /Tablet lenta.*recibió pendientes 13 ene 6:12 p\. m\./.test(t), 'solo dice lo que aporta: ' + t);
  check(/1 pendiente llegó de una versión más nueva de Informes/.test(t) && /1 cambio de Kanban o Recordatorios llegó dañado y no se guardó/.test(t), 'y lo que no se pudo leer'); await acabar(e);
});

// ---------- Lo que encontró el inventario ----------
const hoja = (...filas) => filas.map(([m, t], i) => [i + 1, 'CORRECTIVO', m, t, '08:00', '', '00:30'].join('\t')).join('\n');
const otroDia = async (e, f) => { await e.reloj(f); await e.page.evaluate(() => { window.dispatchEvent(new Event('focus')); }); };

await caso('8) Reporte diario: la segunda hoja del mismo día anterior entra con esa fecha', async () => {
  const e = await equipo(undefined, { fecha: FECHA }), pegar = async (...filas) => { await e.ir('importar'); await e.poner({ weeklyPaste: hoja(...filas) }); await e.boton('Agregar al historial', '#importar'); }, resumen = () => e.texto('weeklyImportSummary');
  await e.poner({ weeklyDate: '2027-01-14' }); await pegar(['BM-2', 'hoja uno']); const r = await resumen(); await pegar(['BM-3', 'hoja dos']);
  check((await e.db()).events.map(x => x.date).join() === '2027-01-14,2027-01-14' && await e.valor('weeklyDate') === '2027-01-14', 'las dos hojas quedan en el día elegido');
  check(/La fecha de arriba sigue en 2027-01-14/.test(r), 'y lo dice: ' + r);
  await otroDia(e, '2027-01-16T00:05'); check(await e.valor('weeklyDate') === '2027-01-16', 'al día siguiente vuelve a hoy');
  await pegar(['BK-1', 'la de hoy']); check((await e.db()).events.find(x => x.desc === 'la de hoy').date === '2027-01-16' && !/sigue en/.test(await resumen()), 'sin elegir fecha entra en hoy y no avisa');
  await e.poner({ weeklyDate: '2027-01-25' }); await otroDia(e, '2027-01-17T08:00'); check(await e.valor('weeklyDate') === '2027-01-17', 'una fecha adelantada por error tampoco se queda de un día para otro');
  await e.poner({ weeklyDate: '2027-01-10', weeklyPaste: hoja(['BK-1', 'a medias']) }); await otroDia(e, '2027-01-18T00:05'); check(await e.valor('weeklyDate') === '2027-01-10', 'con una hoja sin agregar no se mueve');
  await e.ir('importar'); await e.boton('Agregar al historial', '#importar'); check((await e.db()).events.find(x => x.desc === 'a medias').date === '2027-01-10' && await e.valor('weeklyDate') === '2027-01-18', 'al agregarla va a su día y la siguiente empieza en hoy'); await acabar(e);
});

const LISTAS = ['mtTaskMachine', 'mtReminderMachine', 'mtNoteMachine', 'mtDailyMachine', 'mtPmMachine'];
const indice = (e, code) => e.page.evaluate(c => [...document.querySelectorAll('#machineDbTable tr')].findIndex(x => x.querySelectorAll('input')[1]?.value === c), code);
const agregarMaquina = async (e, code, area = 'DIM') => { await e.ir('tarjetas'); await e.page.evaluate(r => { window.prompt = () => r.shift() ?? null; window.agregarMaquinaDB(); }, [area, code, '']); };
const cambiar = async (e, code, campo, v) => { await e.ir('tarjetas'); await e.page.evaluate(([i, c, x]) => window.updateMaquinaDB(i, c, x), [await indice(e, code), campo, v]); };
const quitarla = async (e, code) => { await e.ir('tarjetas'); await e.page.evaluate(i => window.eliminarMaquinaDB(i), await indice(e, code)); };
const enListas = (e, code) => e.page.evaluate(([l, c]) => l.filter(id => [...document.getElementById(id).options].some(o => o.value === c)).length, [LISTAS, code]);
const elegidas = (e, lista = LISTAS) => e.page.evaluate(l => l.map(id => { const s = document.getElementById(id); return s.value.startsWith('__') || !s.value ? s.selectedOptions[0].textContent : s.value; }).join(), lista);
const llenar = e => e.page.evaluate(() => { window.mtPmAllOk(); const f = document.querySelectorAll('#mtPmChecklist input[value=Falla]')[3]; f.checked = true; document.querySelectorAll('#mtPmChecklist .mtPmG')[6].checked = true; });
const marcado = e => e.page.evaluate(() => ['input[type=radio]:checked', 'input[value=Falla]:checked', '.mtPmG:checked'].map(q => document.querySelectorAll('#mtPmChecklist ' + q).length).join());

await caso('9) Una máquina agregada sale al momento en las cinco pantallas, sin perder lo que se llevaba', async () => {
  const e = await equipo(undefined, { fecha: FECHA }), TODAS = 'BM-2,BM-3,BK-1,BM-2,BM-3'; check(await enListas(e, 'BM-99') === 0, 'antes no está');
  await e.poner({ mtTaskMachine: 'BM-2', mtTaskTitle: 'A medias', mtReminderMachine: 'BM-3', mtNoteMachine: 'BK-1', mtNoteArea: 'Bsl', mtNoteBody: 'Nota', mtDailyMachine: 'BM-2', mtDailyNotes: 'Ruido', mtPmMachine: 'BM-3' }); await llenar(e); const puntos = await marcado(e);
  await agregarMaquina(e, 'BM-99'); check(await enListas(e, 'BM-99') === 5, 'sale en las cinco: ' + await enListas(e, 'BM-99'));
  const igual = async () => await elegidas(e) === TODAS && await marcado(e) === puntos && [await e.valor('mtTaskTitle'), await e.valor('mtNoteArea'), await e.valor('mtNoteBody'), await e.valor('mtDailyNotes')].join() === 'A medias,Bsl,Nota,Ruido';
  check(/^\d+,1,1$/.test(puntos) && await igual(), 'lo elegido, escrito y marcado sigue: ' + await elegidas(e) + ' ' + await marcado(e));
  await e.poner({ mtDailyMachine: 'BM-99' }); await e.page.evaluate(() => window.mtSaveDaily()); check((await e.db()).dailyChecks[0].machineLabel === 'DIM · BM-99', 'y se puede usar, con su área');
  await cambiar(e, 'BM-3', 'code', 'BM-3X'); check(await elegidas(e, ['mtReminderMachine', 'mtPmMachine']) === 'BM-3X,BM-3X' && await marcado(e) === puntos && await enListas(e, 'BM-3') === 0, 'si cambia de nombre, lo elegido la sigue y lo marcado se queda');
  await e.ir('mtPreventive'); await e.boton('Guardar preventivo', '#mtPreventive'); check((await e.db()).pmChecks[0].maquinaId === 'DIM:BM-3', 'el preventivo queda en esa misma máquina'); await acabar(e);
});

await caso('10) Si la máquina elegida se quita, se dice y no se guarda en otra', async () => {
  const e = await equipo(undefined, { fecha: FECHA }); await e.poner({ mtTaskMachine: 'BM-3', mtTaskTitle: 'Cambiar banda', mtDailyMachine: 'BM-3', mtPmMachine: 'BM-3' }); await llenar(e); const puntos = await marcado(e);
  await quitarla(e, 'BM-3'); check(await elegidas(e) === 'BM-3 ya no está en la lista: elige otra,General,General,BM-3 ya no está en la lista: elige otra,BM-3 ya no está en la lista: elige otra', 'lo dice: ' + await elegidas(e));
  await e.page.evaluate(() => { window.mtAddTask(); window.mtSaveDaily(); window.mtSavePreventive(); }); const d = await e.db(); check(!d.kanban.length && !d.dailyChecks.length && !d.pmChecks.length && /BM-3 ya no está en la lista/.test(await e.texto('toast')), 'no guarda nada');
  await e.page.evaluate(() => window.regresarMaquinaDB('DIM:BM-3')); check(await elegidas(e) === 'BM-3,General,General,BM-3,BM-3' && await marcado(e) === puntos, 'si regresa a la lista, todo sigue como estaba');
  await quitarla(e, 'BM-3'); await e.poner({ mtTaskMachine: 'BK-1' }); await e.page.evaluate(() => window.mtAddTask()); check((await e.db()).kanban[0].machine === 'BK-1', 'eligiendo otra sí guarda');
  await cambiar(e, 'BK-1', 'area', 'dim'); check(/DIM · BK-1/.test(await e.page.evaluate(() => document.getElementById('mtTaskMachine').selectedOptions[0].textContent)), 'el cambio de área también se ve'); await acabar(e);
});

await caso('11) También si la máquina llega de otro equipo por la nube', async () => {
  const nube = new Nube(), a = await abrir(nube), b = await abrir(nube); await b.ir('negligencia'); await b.poner({ mtPmMachine: 'BM-3', mtReminderMachine: 'BM-2', ng_m: 'BM-2' }); await llenar(b); const puntos = await marcado(b);
  await agregarMaquina(a, 'BM-99'); await quieto(a); await quieto(b); check(await enListas(b, 'BM-99') === 5 && await elegidas(b, ['mtPmMachine', 'mtReminderMachine']) === 'BM-3,BM-2' && await marcado(b) === puntos, 'llega a las cinco sin mover nada');
  check(await b.valor('ng_m') === 'BM-2', 'ni la de Gestión financiera'); await quitarla(a, 'BM-99'); await quieto(a); await quieto(b); check(await enListas(b, 'BM-99') === 0, 'y se va cuando allá se quita'); await acabar(a, b);
});

terminar();
