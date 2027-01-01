// Pruebas en navegador de la etapa 2 («Detener las pérdidas»). Nube falsa dentro de este proceso; no se conecta a nada.
import { Nube, espera, preparar } from './apoyo/navegador.mjs';

const { equipo, check, caso, terminar, conPantalla } = await preparar('etapa2');
const MES = ['2 de diciembre de 2026\tCORRECTIVO\tBM-2\tCambio de balero\t08:00\t10:00\t02:00', '3 de diciembre de 2026\tCORRECTIVO\tEXT-9\tResistencia quemada\t08:00\t09:30\t01:30'].join('\n');
const dia = (...filas) => filas.map(([maquina, dur, kg = '', malos = ''], i) => [i + 1, 'CORRECTIVO', maquina, 'Falla ' + (i + 1), '08:00', '09:00', dur, kg, malos].join('\t')).join('\n');

/** Clave con la que el Historial reconoce un renglón: la de su paro. cual: su descripción o su lugar. */
const clave = async (e, cual) => { const { history } = await e.db(); return (typeof cual === 'number' ? history[cual] : history.find(h => h[3] === cual))[6].slice('paro:'.length); };

await caso('1) Reporte mensual y diario: se guardan', async () => {
  const nube = new Nube(), a = await equipo(nube, { sesion: true, fecha: '2026-12-15T10:00' });
  await a.sincronizar();
  await a.ir('mensual');
  await a.poner({ monthlyPaste: MES });
  await a.boton('Agregar al historial', '#mensual');
  check((await a.db()).events.length === 2 && /2 intervenciones agregadas/.test(await a.texto('monthlyImportSummary')), 'mensual: las 2 filas quedan en disco al momento');
  await a.ir('importar');
  await a.poner({ weeklyPaste: dia(['BM-3', '00:20']) });
  await a.boton('Agregar al historial', '#importar');
  await a.sincronizar();
  check(nube.de('events').length === 3, 'mensual y diario: las 3 filas están en la nube');
  await a.abrir();
  await a.poner({ sidePeriodSelect: 'month' });
  await a.ir('historial');
  check((await a.db()).events.length === 3 && /· 3 registros/.test(await a.texto('historyFilterLabel')), 'al cerrar y abrir siguen en disco y en pantalla');
  for (const [vista, cuadro, resumen] of [['mensual', 'monthlyPaste', 'monthlyImportSummary'], ['importar', 'weeklyPaste', 'weeklyImportSummary']]) {
    const texto = vista === 'mensual' ? MES.replace(/ de diciembre/g, ' de noviembre') : dia(['BM-4', '00:10'], ['BM-5', '00:10']);
    await a.ir(vista);
    await a.poner({ [cuadro]: texto });
    await a.llena(true);
    await a.boton('Agregar al historial', '#' + vista);
    await a.boton('Agregar al historial', '#' + vista);
    const aviso = await a.texto('toast');
    check(/^No se guardó/.test(aviso) && !/agregadas/.test(await a.texto(resumen)) && await a.valor(cuadro) === texto, vista + ' con la memoria llena: dice «No se guardó» y deja lo pegado');
    await a.llena(false);
    const antes = (await a.db()).events.length;
    await a.boton('Agregar al historial', '#' + vista);
    check((await a.db()).events.length === antes + 2, vista + ': al haber espacio entran 2, sin repetidos');
  }
  check(!a.errores.length, 'sin errores ' + a.errores.slice(0, 2).join(' | '));
  await a.context.close();
});

await caso('2) Importar junta y enseña qué va a cambiar', async () => {
  const nube = new Nube(), a = await equipo(nube, { sesion: true }), b = await equipo(nube, { sesion: true });
  await a.evento('uno'); await a.evento('dos');
  await a.sincronizar();
  const viejo = await a.respaldo();
  await espera(20);
  await a.evento('tres'); await a.evento('cuatro'); await a.evento('cinco');
  await a.sincronizar(); await b.sincronizar();
  // B corrige «uno» después del respaldo.
  await b.page.evaluate(c => window.historyEditDesc(c, 'uno corregido'), await clave(b, 'uno'));
  await b.sincronizar(); await a.sincronizar();
  const uno = nube.de('events').find(f => f.datos.record.desc === 'uno corregido'), t = new Date(Date.now() + 1000).toISOString();
  nube.filas.set(uno.id, { ...uno, actualizado_en: t, datos: { ...uno.datos, record: { ...uno.datos.record, minutes: 99 }, clientUpdatedAt: t } });
  await a.sincronizar(); await b.sincronizar();
  const n = await a.ventana(viejo);
  check(n.events === '0/0/5' && n.history === '0/0/5', `la ventana dice nuevos/cambian/quedan: eventos ${n.events}, historial ${n.history}`);
  check(await a.texto('modalTitle') === 'Esto va a cambiar' && /No se borra nada/.test(await a.texto('modalBody')) && a.preguntas.length === 0, 'título y «No se borra nada»');
  await a.tocar('importarCancelar');
  await a.aviso('No se cambió nada');
  // Un registro que solo está en el archivo, para que haya algo que juntar.
  const c = await equipo();
  await c.evento('solo en el archivo');
  const otro = await c.respaldo();
  const m = await a.ventana(otro);
  check(m.events === '1/0/5' && /^0\/0\//.test(m.machines), `archivo de otro equipo: eventos ${m.events}, máquinas ${m.machines} (sin repetir)`);
  await a.tocar('importarJuntar');
  await a.aviso('Respaldo juntado');
  await a.sincronizar(); await b.sincronizar();
  const ver = async e => { const d = await e.db(); return [d.events.length, d.events.find(x => x.desc === 'uno corregido').minutes, d.history.some(h => h[3] === 'uno corregido')].join(); };
  check(await ver(a) === '6,99,true' && await ver(b) === '6,99,true' && nube.de('events').length === 6 && nube.de('events', true).length === 0, `tras juntar: A ${await ver(a)}, B ${await ver(b)}, nube ${nube.de('events').length}`);
  // Borrado a propósito después del respaldo: no regresa y la ventana lo dice.
  await b.page.evaluate(c => window.historyDeleteRow(c), await clave(b, 'dos'));
  await b.sincronizar(); await a.sincronizar();
  const d = await a.ventana(viejo);
  check(d.history === '0/0/5' && /2 registro\(s\) del archivo ya se borraron/.test(await a.texto('modalBody')), `borrado en otro equipo: historial ${d.history} y lo avisa`);
  await a.tocar('importarCancelar');
  check(!a.errores.length && !b.errores.length, 'sin errores ' + [...a.errores, ...b.errores].slice(0, 2).join(' | '));
  for (const e of [a, b, c]) await e.context.close();
});

await caso('2b) Equipo recién instalado: juntar no repite máquinas ni personas', async () => {
  const nube = new Nube(), a = await equipo(nube, { sesion: true });
  await a.page.evaluate(() => { window.openModal('person'); document.getElementById('per_n').value = 'Persona Uno'; window.savePerson(); });
  await a.evento('primera');
  await a.sincronizar();
  const texto = await a.respaldo(), nuevo = await equipo(nube), maquinas = nube.de('machines').length;
  const n = await nuevo.ventana(texto);
  await nuevo.tocar('importarJuntar');
  await nuevo.aviso('Respaldo juntado');
  const d = await nuevo.db(), ids = new Set(nube.de('machines').map(f => f.id));
  check(n.events === '1/0/0' && d.machines.length === new Set(d.machines.map(x => x.id)).size && d.meal.employees.length === 1, `${d.machines.length} máquinas sin repetir y 1 persona`);
  check(d.machines.every(x => ids.has(x._supabaseId)), 'las máquinas de fábrica toman el identificador de la nube');
  await nuevo.page.evaluate(() => localStorage.setItem('prueba-sesion', '1'));
  await nuevo.abrir();
  await nuevo.sincronizar();
  check(nube.de('machines').length === maquinas && nube.de('events').length === 1, `al iniciar sesión la nube sigue con ${nube.de('machines').length} máquinas`);
  await a.context.close(); await nuevo.context.close();
});

await caso('2c) Archivos de otra cosa: se rechazan y la app abre', async () => {
  const e = await equipo();
  await e.evento('mía');
  const malos = ['{}', '[]', '"hola"', 'null', '{"name":"otra app","version":"1.0"}', '{"t":"inicio","formato":"chiaplast-informes-respaldo","v":1}\n{"t":"fin"}', '{"formato":"chiaplast-informes-respaldo","v":1}'];
  for (const t of malos) {
    await e.page.evaluate(() => { document.getElementById('toast').textContent = ''; });
    await e.elegir(t);
    await e.aviso('No se cambió nada');
    check(/no es un respaldo de Chiaplast Statistics/.test(await e.texto('toast')) && !await e.page.evaluate(() => !!document.querySelector('#modal.open')), 'rechazado: ' + t.slice(0, 50).replace(/\n/g, ' '));
  }
  await e.abrir();
  check((await e.db()).events.length === 1 && !e.errores.length, 'la app abre con lo que tenía');
  await e.context.close();
});

await caso('3) Memoria llena: «No se guardó», nada se pierde ni se repite', async () => {
  const e = await equipo();
  const ventana = tipo => e.page.evaluate(t => window.openModal(t), tipo), abierta = () => e.page.evaluate(() => !!document.querySelector('#modal.open'));
  const casos = [
    ['registrar falla', 'eventos', () => ventana('event'), { e_d: 'falla escrita', e_min: '30' }, 'saveEvent', d => d.events.length],
    ['OT', 'correctivo', () => ventana('workOrder'), { f_f: 'trabajo escrito' }, 'saveWO', d => d.workOrders.length],
    ['plan preventivo', 'preventivo', () => ventana('pm'), { p_a: 'plan escrito' }, 'savePm', d => d.pm.length],
    ['refacción', 'refacciones', () => ventana('part'), { r_n: 'pieza escrita' }, 'savePart', d => d.parts.length],
    ['persona', 'equipo', () => ventana('person'), { per_n: 'Persona Dos' }, 'savePerson', d => d.meal.employees.length],
    ['chequeo diario', 'mtDaily', null, { mtDailyNotes: 'nota del chequeo' }, 'mtSaveDaily', d => d.dailyChecks.length],
    ['chequeo preventivo', 'mtPreventive', () => e.page.evaluate(() => window.mtPmAllOk()), { mtPmNotes: 'pendiente escrito' }, 'mtSavePreventive', d => d.pmChecks.filter(x => !x._syncKind).length],
    ['kanban', 'mtKanban', null, { mtTaskTitle: 'tarea escrita' }, 'mtAddTask', d => d.kanban.length],
    ['recordatorio', 'mtReminders', null, { mtReminderTitle: 'aviso escrito' }, 'mtAddReminder', d => d.reminders.length],
    ['nota', 'mtNotes', null, { mtNoteTitle: 'título', mtNoteBody: 'cuerpo escrito' }, 'mtAddNote', d => d.technicalNotes.length],
    ['gestión financiera', 'negligencia', null, { ng_pieza: 'pieza', ng_jefe: 'Área', ng_horas: '2' }, 'agregarNegligencia', d => d.negligencia.length],
  ];
  await e.page.evaluate(() => { window.openModal('person'); document.getElementById('per_n').value = 'Persona Uno'; window.savePerson(); });
  for (const [nombre, vista, antes, campos, guardar, contar] of casos) {
    await e.ir(vista);
    await antes?.();
    await e.poner(campos);
    const conVentana = await abierta(), habia = contar(await e.db());
    await e.llena(true);
    for (let i = 0; i < 2; i++) await e.page.evaluate(f => window[f](), guardar);
    const aviso = await e.texto('toast'), sigue = await e.page.evaluate(c => Object.entries(c).every(([id, v]) => document.getElementById(id)?.value === v), campos);
    await e.llena(false);
    const bien = /^No se guardó/.test(aviso) && sigue && await abierta() === conVentana && contar(await e.db()) === habia;
    await e.page.evaluate(f => window[f](), guardar);
    await espera(20);
    check(bien && contar(await e.db()) === habia + 1 && !await abierta(), `${nombre}: avisa, conserva lo escrito y al reintentar queda 1`);
  }
  await e.llena(true);
  await e.page.evaluate(() => window.mtSaveDaily());
  await espera(3500);
  check(/^No se guardó/.test(await e.texto('toast')) && await e.page.evaluate(() => getComputedStyle(document.getElementById('toast')).display !== 'none'), 'el aviso no se quita solo');
  await e.llena(false);
  // Borrar sin poder guardar: el registro vuelve y no queda como borrado para la nube.
  const habia = (await e.db()).kanban.length;
  await e.llena(true);
  await e.page.evaluate(() => window.mtDeleteTask(JSON.parse(localStorage.getItem('SL_CMMS_DB_v2')).kanban[0].id));
  await e.llena(false);
  await e.poner({ mtTaskTitle: 'otra' });
  await e.page.evaluate(() => window.mtAddTask());
  check((await e.db()).kanban.length === habia + 1 && !/kanban/.test(await e.page.evaluate(() => localStorage.getItem('SL_SUPABASE_PENDING_DELETIONS_V1') || '')), 'un borrado que no se guardó no se manda a la nube');
  check(!e.errores.length, 'sin errores ' + e.errores.slice(0, 2).join(' | '));
  await e.context.close();
});

await caso('3b) El aviso se ve y no tapa botones', async () => {
  if (!conPantalla) return console.log('     (sin pantalla: se omite)');
  for (const [ancho, alto] of [[1920, 1000], [1280, 720], [1024, 768], [800, 1280], [390, 844]]) {
    const e = await equipo(new Nube(), { sesion: true, ancho, alto });
    await e.despejar();
    const mide = fijo => e.page.evaluate(async f => {
      const t = document.getElementById('toast');
      if (f) { window.__lleno = true; window.mtSaveDaily(); window.__lleno = false; } else window.undoLastChange();
      await new Promise(r => setTimeout(r, 400));
      const c = t.getBoundingClientRect(), cruza = (x, y) => x.width && y.width && x.left < y.right && y.left < x.right && x.top < y.bottom && y.top < x.bottom;
      const botones = [...document.querySelectorAll('.topbar .actions button, #chiaplastSyncDock button, #cpSyncLabel, #menuToggle, #globalFilterBar select, #globalFilterBar button')];
      const e2 = getComputedStyle(t);
      return { visible: e2.display !== 'none' && +e2.opacity > .9 && c.left >= 0 && c.right <= innerWidth && c.top >= 0 && c.width > 100, tapa: botones.filter(b => cruza(c, b.getBoundingClientRect())).map(b => b.title || b.id || b.textContent.trim()), z: +e2.zIndex, dock: +getComputedStyle(document.getElementById('chiaplastSyncDock')).zIndex };
    }, fijo);
    const corto = await mide(false), fijo = await mide(true);
    check(corto.visible && !corto.tapa.length && corto.z > corto.dock, `${ancho}x${alto}: aviso corto a la vista ${corto.tapa.join(', ')}`);
    check(fijo.visible && !fijo.tapa.length, `${ancho}x${alto}: «No se guardó» a la vista ${fijo.tapa.join(', ')}`);
    await e.context.close();
  }
});

await caso('4) Siempre abre en hoy y pasa a hoy a medianoche', async () => {
  const fechas = () => e.page.evaluate(() => { window.openModal('event'); const r = [document.getElementById('e_date').value, document.getElementById('sideRefDateInput').value]; window.closeModal(); return r.join(); });
  const revisar = () => e.page.evaluate(() => { window.dispatchEvent(new Event('focus')); });
  let e = await equipo(new Nube(), { fecha: '2026-12-14T20:30' }); // en UTC ya es 15
  check(await fechas() === '2026-12-14,2026-12-14', 'de noche propone la fecha local');
  await e.evento('ayer');
  await e.reloj('2026-12-15T08:00');
  await e.abrir();
  check(await fechas() === '2026-12-15,2026-12-15', 'cerrada el 14 y abierta el 15: propone el 15');
  await e.evento('hoy');
  check((await e.db()).events[0].date === '2026-12-15', 'la falla queda con la fecha de hoy');
  await e.reloj('2026-12-16T00:05');
  await revisar();
  check(await e.valor('sideRefDateInput') === '2026-12-16' && await e.valor('mtDailyDate') === '2026-12-16' && await e.valor('weeklyDate') === '2026-12-16', 'cruza la medianoche abierta: pasa a hoy, también en chequeo y reporte diario');
  // Con otra fecha elegida ese día no se mueve, y se ve que no es hoy.
  await e.poner({ sideRefDateInput: '2026-12-10' });
  check(/No es hoy · hoy es 2026-12-16/.test(await e.texto('dashContextLabel')), 'otra fecha: la barra dice que no es hoy');
  await e.reloj('2026-12-17T00:05');
  await revisar();
  check(await e.valor('sideRefDateInput') === '2026-12-10', 'viendo otra fecha elegida: se queda');
  await e.boton('Hoy', '#globalFilterBar');
  // Con una ventana abierta no le cambia la fecha; al cerrarla sí pasa a hoy.
  await e.page.evaluate(() => window.openModal('event'));
  await e.poner({ e_d: 'a medias' });
  await e.reloj('2026-12-18T00:05');
  await revisar();
  check(await e.valor('e_date') === '2026-12-17' && await e.valor('e_d') === 'a medias' && /Ya es 2026-12-18/.test(await e.texto('toast')), 'ventana abierta: conserva su fecha y lo escrito, y avisa');
  await e.page.evaluate(() => window.closeModal());
  check(await e.valor('sideRefDateInput') === '2026-12-18', 'al cerrar la ventana pasa a hoy');
  check(!e.errores.length, 'sin errores ' + e.errores.slice(0, 2).join(' | '));
  await e.context.close();
});

await caso('5) Duraciones', async () => {
  const e = await equipo();
  const textos = { '1 día 2 h 30 min': 1590, '1 día(s) 2 h 30 min': 1590, '2.5 h': 150, '2,5 h': 150, '1:05 h': 65, '02:30:00': 150, '26:30': 1590, 90: 90, '90 min': 90, '2 h': 120, '45min': 45, '01:10': 70, '00:38': 38 };
  await e.ir('importar');
  await e.poner({ weeklyPaste: dia(...Object.keys(textos).map(t => ['BM-2', t]), ['BM-2', 'toda la noche'], ['BM-2', '1,320']) });
  await e.boton('Analizar tabla', '#importar');
  const previa = await e.texto('weeklyPreview');
  check(/13 correctas · 2 con observaciones/.test(previa) && /duración ilegible \("toda la noche"\)/.test(previa) && /duración ilegible \("1,320"\)/.test(previa), 'lo que no se entiende se marca: ' + previa.slice(0, 60));
  await e.boton('Agregar al historial', '#importar');
  const leidos = Object.fromEntries((await e.db()).events.map(x => [x.duration, x.minutes]));
  const mal = Object.entries(textos).filter(([t, n]) => leidos[t] !== n).map(([t, n]) => `${t}: ${leidos[t]} en vez de ${n}`);
  check(!mal.length, 'se leen bien ' + mal.join(' | '));
  check(/2 fila\(s\) con una duración que no se entendió/.test(await e.texto('weeklyImportSummary')), 'el resumen dice cuáles quedaron en 0');
  await e.context.close();
});

await caso('6) Justificación de compras empieza vacía', async () => {
  let e = await equipo();
  await e.ir('financiero');
  const total = () => e.page.evaluate(() => document.querySelectorAll('#finKpis .value')[3].textContent);
  check(await total() === '—' && await e.valor('finCostoRefaccion') === '' && await e.valor('finHorasHombre') === '' && /Falta capturar/.test(await e.texto('finNota')), 'sin capturar: raya y qué falta, sin dinero inventado');
  await e.poner({ finMachine: 'BK-1' });
  check(await e.valor('finHorasHombre') === '' && /BK-1 no tiene paros/.test(await e.texto('finNota')), 'máquina sin paros: no inventa 8 horas');
  await e.poner({ finCostoRefaccion: '25000', finHorasHombre: '8', finCostoHora: '350', finPerdidaProd: '5000', finMultas: '15000' });
  check(await total() === '$82,800' && /231\.2% más que solo la refacción/.test(await e.texto('finKpis')) && await e.texto('finComparacionDisplay') === '+231.2% vs. refacción', '82,800 contra 25,000 es 231.2% más');
  await e.poner({ finCostoRefaccion: '12000', finMultas: '' });
  check(/Multas sin capturar: se cuentan como \$0/.test(await e.texto('finNota')), 'dice que las multas se cuentan como 0');
  await e.abrir();
  await e.ir('financiero');
  check(await e.valor('finCostoRefaccion') === '12000' && await e.valor('finMultas') === '' && await e.valor('finCostoHora') === '350', 'lo capturado sigue al reabrir');
  await e.context.close();
  const fabrica = { costoRefaccion: '25000', horasHombre: '8', costoHora: '350', perdidaProd: '5000', multas: '15000', machine: '' };
  e = await equipo(new Nube(), { guardado: { SL_FIN_CONFIG: JSON.stringify(fabrica) } });
  await e.ir('financiero');
  check(await total() === '—', 'los valores de ejemplo que la versión anterior guardó sola no cuentan como capturados');
  await e.context.close();
  e = await equipo(new Nube(), { guardado: { SL_FIN_CONFIG: JSON.stringify({ ...fabrica, costoRefaccion: '7000', horasHombre: '3' }) } });
  await e.ir('financiero');
  check(await e.valor('finCostoRefaccion') === '7000' && await e.valor('finHorasHombre') === '3' && await total() !== '—' && /traía de ejemplo/.test(await e.texto('finNota')), 'lo que sí se capturó antes se conserva');
  await e.context.close();
});

await caso('7) Menú: se llega a las 25 opciones', async () => {
  if (!conPantalla) return console.log('     (sin pantalla: se omite)');
  for (const [ancho, alto] of [[1280, 720], [1280, 800], [1280, 900], [1280, 960], [390, 844], [360, 640]]) {
    const e = await equipo(new Nube(), { sesion: true, ancho, alto });
    await e.despejar();
    const r = await e.page.evaluate(async () => {
      if (innerWidth <= 760) { window.toggleMobileMenu(); await new Promise(x => setTimeout(x, 400)); }
      const botones = [...document.querySelectorAll('.nav button[data-view]')], faltan = [];
      for (const b of botones) {
        b.scrollIntoView({ block: 'nearest' });
        const c = b.getBoundingClientRect(), arriba = document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2), abajo = document.elementFromPoint(c.left + 20, c.bottom - 4);
        if (!b.contains(arriba) || !b.contains(abajo) || c.height < 25) faltan.push(b.textContent.trim());
      }
      return { n: botones.length, faltan };
    });
    check(r.n === 25 && !r.faltan.length, `${ancho}x${alto}: ${r.n - r.faltan.length} de ${r.n} ${r.faltan.join(', ')}`);
    await e.context.close();
  }
});

await caso('8) Botones del Historial, de la Ficha y todos los demás', async () => {
  const e = await equipo();
  await e.ir('importar');
  await e.poner({ weeklyPaste: dia(...Array.from({ length: 120 }, () => ['BM-2', '00:01'])) });
  await e.boton('Agregar al historial', '#importar');
  await e.ir('historial');
  const pagina = async () => (await e.texto('historyPager')).match(/Página (\d+) de (\d+)/).slice(1).join('/');
  await e.boton('Siguiente →', '#historyPager'); await e.boton('Siguiente →', '#historyPager');
  const tres = await pagina();
  await e.boton('← Anterior', '#historyPager');
  check(tres === '3/3' && await pagina() === '2/3', 'Siguiente y Anterior avanzan: ' + tres + ', ' + await pagina());
  await e.poner({ historyPageSize: '30' });
  check(await pagina() === '1/4', 'al cambiar el tamaño vuelve a la primera');
  await e.boton('Siguiente →', '#historyPager');
  await e.poner({ historyFilter: 'falla' });
  check(await pagina() === '1/4', 'al buscar vuelve a la primera');
  await e.poner({ machineSelect: 'BM-3' });
  await e.ir('fichaMaquina');
  await e.poner({ fichaMachineSelect: 'BK-1' });
  await e.boton('Usar máquina del filtro', '#fichaMaquina');
  check(await e.valor('fichaMachineSelect') === 'BM-3' && /MáquinaBM-3/.test(await e.texto('fichaContent')), '«Usar máquina del filtro» cambia la ficha');
  // Ningún botón o campo de ninguna pantalla usa un nombre que no existe.
  const sueltos = await e.page.evaluate(() => {
    const malos = new Set(), propios = new Set(['this', 'event', 'true', 'false', 'null', 'undefined', 'if', 'else', 'return', 'new', 'typeof', 'var', 'let', 'const', 'void', 'in', 'of']);
    const revisar = () => document.querySelectorAll('*').forEach(el => [...el.attributes].filter(a => /^on/.test(a.name)).forEach(a => {
      const codigo = a.value.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '0');
      (codigo.match(/(?<![.\w$])[A-Za-z_$][\w$]*/g) || []).forEach(n => { if (!propios.has(n) && (!(n in window) || window[n] instanceof Element)) malos.add(n + ' en ' + a.value.slice(0, 60)); });
    }));
    window.openModal('workOrder'); window.saveWO(); window.closeModal();
    document.querySelectorAll('.nav button[data-view]').forEach(b => { b.click(); revisar(); });
    ['workOrder', 'event', 'pm', 'part', 'person'].forEach(t => { window.openModal(t); revisar(); window.closeModal(); });
    return [...malos];
  });
  check(!sueltos.length, 'todos los botones llaman a algo que existe ' + sueltos.join(' | '));
  check(!e.errores.length, 'sin errores ' + e.errores.slice(0, 2).join(' | '));
  await e.context.close();
});

await caso('9) Kg reales y desperdicio con su nombre', async () => {
  const e = await equipo();
  await e.ir('importar');
  await e.poner({ weeklyPaste: dia(['BM-2', '02:00', '4,000', '300']) });
  await e.boton('Agregar al historial', '#importar');
  await e.ir('eventos');
  check(/Kg real 3,700 \/ obj 4,000 · Desperdicio 300 kg/.test(await e.texto('eventList')), 'Fallas y eventos');
  await e.ir('dashboard');
  await e.poner({ machineSelect: 'BM-2' });
  check(/Kg real 3,700 \/ obj 4,000 · Desperdicio 300 kg/.test(await e.texto('machinePeriodEvents')) && !/Kg real 300/.test(await e.texto('dashActivePanel')), 'Detalle de máquina');
  await e.context.close();
});

// Hasta la 1.3.0 los ejemplos eran EXT-20 y RF; con la lista única ya están dadas de alta.
await caso('10) Máquinas que no están dadas de alta', async () => {
  const e = await equipo();
  await e.ir('importar');
  await e.poner({ weeklyPaste: dia(['BM-2', '01:00'], ['PRENSA-9', '01:00'], ['BK-1', '01:00'], ['ZZ-1', '01:00'], ['BM-3', '01:00']) });
  await e.boton('Analizar tabla', '#importar');
  const previa = await e.texto('weeklyPreview');
  check(/2 fila\(s\): esta máquina no está dada de alta \(PRENSA-9, ZZ-1\)/.test(previa) && /3 correctas · 2 con observaciones/.test(previa), 'la vista previa avisa de 2');
  await e.boton('Agregar al historial', '#importar');
  await e.ir('semanaPlanta');
  check(/Paro total3\.0 h3 eventos · Fuera de lista: 2\.0 h/.test(await e.texto('spKpis')) && /PRENSA-9|ZZ-1/.test(await e.texto('spFuera')), 'Semana de la planta: 3.0 h y fuera de lista 2.0 h');
  await e.ir('dashboard');
  check(/Fuera de lista: 2\.0 h/.test(await e.texto('downtimeNote')), 'Dashboard de toda la planta');
  await e.poner({ areaSelect: 'Cam' });
  check(/Hay 2\.0 h fuera de lista en la planta/.test(await e.texto('downtimeNote')), 'en un área dice que es de toda la planta');
  const d = await e.db();
  check(d.events.length === 5 && !d.machines.some(m => ['PRENSA-9', 'ZZ-1'].includes(m.id)), 'los 5 paros están guardados y el catálogo no cambia');
  await e.context.close();
});

await caso('11) Fechas de los formularios: el siguiente reporte no queda en un día viejo', async () => {
  const e = await equipo(new Nube(), { fecha: '2026-12-30T23:50' });
  const dia2 = async f => { await e.reloj(f); await e.page.evaluate(() => { window.dispatchEvent(new Event('focus')); }); };
  const fechas = async () => (await Promise.all(['weeklyDate', 'ng_fecha', 'mtDailyDate'].map(e.valor))).join();
  await e.poner({ weeklyPaste: dia(['BM-2', '00:30']), ng_pieza: 'pieza', ng_jefe: 'Área', ng_horas: '2', mtDailyNotes: 'a medias' });
  await e.page.evaluate(() => document.getElementById('mtD1').click());
  await dia2('2026-12-31T00:05');
  check(await fechas() === '2026-12-30,2026-12-30,2026-12-30', 'a medianoche con algo escrito: conservan su fecha');
  await e.ir('importar');
  await e.boton('Agregar al historial', '#importar');
  await e.ir('negligencia');
  await e.page.evaluate(() => { window.agregarNegligencia(); window.mtSaveDaily(); });
  check((await e.db()).events[0].date === '2026-12-30' && await fechas() === '2026-12-31,2026-12-31,2026-12-31', 'al guardar pasan a hoy: ' + await fechas());
  await dia2('2027-01-01T08:00');
  check(await fechas() === '2027-01-01,2027-01-01,2027-01-01', 'los días siguientes también: ' + await fechas());
  await e.poner({ weeklyDate: '2026-12-20', ng_fecha: '2026-12-20', mtDailyDate: '2026-12-20' });
  await dia2('2027-01-01T18:00');
  check(await fechas() === '2026-12-20,2026-12-20,2026-12-20', 'una fecha elegida a propósito se queda ese día');
  await e.poner({ weeklyPaste: dia(['BM-3', '00:30']) });
  await e.boton('Agregar al historial', '#importar');
  check((await e.db()).events[0].date === '2026-12-20' && await e.valor('weeklyDate') === '2026-12-20', 'el reporte va al día elegido, y la fecha sigue ahí ese día para la otra hoja');
  await dia2('2027-01-02T00:05');
  check(await fechas() === '2027-01-02,2027-01-02,2027-01-02', 'al otro día ya no');
  check(!e.errores.length, 'sin errores ' + e.errores.slice(0, 2).join(' | '));
  await e.context.close();
});

await caso('12) «No se guardó» no lo quita la sincronización', async () => {
  const e = await equipo(new Nube(), { sesion: true });
  await e.evento('original');
  await e.ir('historial');
  const escribir = v => e.page.evaluate(x => { const c = document.querySelector('#historyTable input[onchange^="historyEditDesc"]'); c.value = x; c.dispatchEvent(new Event('change', { bubbles: true })); }, v);
  const campo = () => e.page.evaluate(() => document.querySelector('#historyTable input[onchange^="historyEditDesc"]').value);
  const visible = () => e.page.evaluate(() => { const t = document.getElementById('toast'); return t.classList.contains('show') && t.classList.contains('fijo') && /^No se guardó/.test(t.textContent); });
  await e.llena(true);
  await escribir('corregida');
  await e.llena(false);
  await e.sincronizar();
  check(await visible(), 'tras sincronizar el aviso sigue');
  check(await campo() === 'corregida' && /Sin guardar/.test(await e.texto('historyTable')) && (await e.db()).history[0][3] === 'original', 'Historial: lo escrito se queda a la vista y marcado «Sin guardar»');
  await e.boton('Guardar', '#historyTable');
  check((await e.db()).history[0][3] === 'corregida' && !/Sin guardar/.test(await e.texto('historyTable')) && !await visible(), 'al guardar se quitan la marca y el aviso');
  await e.llena(true);
  await escribir('otra');
  await e.llena(false);
  await e.boton('Entendido', '#toast');
  check(!await visible() && /Sin guardar/.test(await e.texto('historyTable')), '«Entendido» quita el aviso, no la marca');
  await e.context.close();
});

await caso('13) Ajustes de la nube: gana lo nuevo aunque falle la subida o la memoria', async () => {
  const cuadrilla = (e, n) => e.page.evaluate(x => { document.getElementById('cr_personas').value = x; window.guardarCrew(); }, n);
  for (const como of ['cerrar la app', 'un guardado que no cabe']) {
    const nube = new Nube(), a = await equipo(nube, { sesion: true }), b = await equipo(nube, { sesion: true });
    const personas = async e => (await e.db()).crew.personasTotal;
    await a.sincronizar(); await b.sincronizar();
    await cuadrilla(b, 5); await b.sincronizar(); await a.sincronizar();
    await espera(20);
    await cuadrilla(b, 9); await b.sincronizar();
    await a.evento('por subir');
    nube.sinSubida = true;
    await a.sincronizar();
    check(/Error/.test(await a.texto('supabaseSyncStatus')) && await personas(a) === 5, como + ': bajó 9, la subida falló y en disco sigue 5');
    if (como === 'cerrar la app') { await a.abrir(); await espera(200); } else { await a.llena(true); await a.evento('no cabe'); await a.llena(false); }
    nube.sinSubida = false;
    await a.sincronizar(); await b.sincronizar(); await a.sincronizar();
    check(await personas(a) === 9 && await personas(b) === 9, `${como}: los dos equipos quedan en 9 (${await personas(a)}, ${await personas(b)})`);
    await a.context.close(); await b.context.close();
  }
});

await caso('14) Códigos escritos distinto que en la Base de máquinas', async () => {
  const e = await equipo(new Nube(), { guardado: { SL_MACHINE_DB_CUSTOM: JSON.stringify([['Bsl', 'bk-9'], ['Bsl', 'B-7'], ['Dim', 'HORNO M'], ['Dim', 'HORNO M2'], ['Dim', 'BM-2']].map(([area, code]) => ({ area, code, dailyKg: 100 }))) } });
  await e.ir('importar');
  await e.poner({ weeklyPaste: dia(['BK-9', '01:00'], ['bk9', '01:00'], ['B07', '01:00'], ['horno m2', '01:00'], ['HORNO', '01:00'], ['bm 2', '01:00'], ['BM-3', '01:00']) });
  await e.boton('Analizar tabla', '#importar');
  check(/1 fila\(s\): esta máquina no está dada de alta \(BM-3\)/.test(await e.texto('weeklyPreview')), 'solo avisa de la que de verdad falta');
  await e.boton('Agregar al historial', '#importar');
  const guardadas = (await e.db()).events.map(x => x.machine).reverse().join();
  check(guardadas === 'bk-9,bk-9,B-7,HORNO M2,HORNO M,BM-2,BM-3', 'se guardan como están en la Base de máquinas: ' + guardadas);
  await e.context.close();
});

await caso('15) Justificación de compras: horas de la máquina elegida y valores iguales al ejemplo', async () => {
  const e = await equipo();
  await e.ir('importar');
  await e.poner({ weeklyPaste: dia(['BM-2', '03:00'], ['BM-3', '00:30']) });
  await e.boton('Agregar al historial', '#importar');
  await e.ir('financiero');
  await e.poner({ finMachine: 'BM-2' });
  await e.poner({ finCostoRefaccion: '25000', finCostoHora: '350', finPerdidaProd: '5000', finMultas: '15000' });
  const antes = await e.valor('finHorasHombre');
  await e.poner({ machineSelect: 'BM-3' });
  check(antes === '3' && await e.valor('finMachine') === 'BM-3' && await e.valor('finHorasHombre') === '0.5' && /0\.5 h de 1 falla de BM-3/.test(await e.texto('finNota')), 'al cambiar el filtro de arriba las horas son las de BM-3');
  await e.abrir();
  await e.ir('financiero');
  check(['25000', '0.5', '350', '5000', '15000'].join() === (await Promise.all(['finCostoRefaccion', 'finHorasHombre', 'finCostoHora', 'finPerdidaProd', 'finMultas'].map(e.valor))).join(), 'capturados a mano iguales al ejemplo: siguen al reabrir');
  check(!/de ejemplo/.test(await e.texto('finNota')), 'y no se ponen en duda');
  await e.poner({ finHorasHombre: '4' });
  await e.poner({ machineSelect: 'BM-2' });
  check(await e.valor('finHorasHombre') === '4' && /escritas a mano/.test(await e.texto('finNota')), 'las horas escritas a mano se quedan y se dice');
  await e.boton('Usar horas reales del periodo', '#financiero');
  check(await e.valor('finHorasHombre') === '3', '«Usar horas reales» las cambia por las de la máquina');
  await e.context.close();
});

await caso('16) Reporte mensual: lo que no entró se queda en el cuadro', async () => {
  const e = await equipo(), mala = '31-dic-26\tCORRECTIVO\tBM-3\tCuchilla\t08:00\t10:00\t02:00';
  await e.ir('mensual');
  await e.poner({ monthlyPaste: MES + '\n' + mala });
  await e.boton('Agregar al historial', '#mensual');
  check((await e.db()).events.length === 2 && await e.valor('monthlyPaste') === mala && /1 fila\(s\) no se agregaron/.test(await e.texto('monthlyImportSummary')), 'entran 2, la otra sigue en el cuadro y lo dice');
  await e.boton('Agregar al historial', '#mensual');
  check((await e.db()).events.length === 2 && await e.valor('monthlyPaste') === mala && /Ninguna fila/.test(await e.texto('toast')), 'otra vez igual: no agrega nada');
  await e.poner({ monthlyPaste: mala.replace('31-dic-26', '31/12/2026') });
  await e.boton('Agregar al historial', '#mensual');
  check((await e.db()).events.length === 3 && await e.valor('monthlyPaste') === '', 'corregida la fecha entra y el cuadro queda vacío');
  await e.context.close();
});

await terminar();
