// Fotos de las pantallas con datos inventados, para revisar el aspecto. Uso: node tests/fotos.mjs <prefijo>
// En GitHub no se pueden descargar archivos desde todos lados: la foto sale en el registro como texto (base64).
import { readFile } from 'node:fs/promises';
import { Nube, preparar } from './apoyo/navegador.mjs';
const { equipo } = await preparar('fotos');
const prefijo = process.argv[2] || 'ahora';
const f = (n, maquina, falla, dur, kg = '', malos = '') => [n, 'CORRECTIVO', maquina, falla, '08:00', '09:00', dur, kg, malos].join('\t');
const PAROS = [f(1, 'BM-2', 'Cambio de balero', '02:00', '4000', '320'), f(2, 'EXT-9', 'Resistencia quemada', '01:30', '1500', '140'), f(3, 'BK-3', 'Sello de fondo abierto', '00:45', '2000', '90'), f(4, 'BN-1', 'Fotocelda desalineada', '00:20', '4000', '60'), f(5, 'EXT-A7', 'Motor principal caliente', '03:10', '900', '210')].join('\n');
const foto = async (p, nombre, entera = false) => {
  await p.waitForTimeout(900);
  const b = await p.screenshot({ type: 'jpeg', quality: 62, fullPage: entera });
  console.log(`FOTO ${prefijo}-${nombre} ${b.toString('base64')}`);
};
for (const [tam, ancho, alto] of [['tel', 412, 892], ['pc', 1280, 800]]) {
  const e = await equipo(undefined, { fecha: '2026-12-15T10:00', ancho, alto });
  await e.page.evaluate(() => { document.getElementById('bootLoader')?.remove(); });
  await foto(e.page, tam + '-entrada');
  await e.page.evaluate(() => { document.getElementById('chiaplastAuthGate').hidden = true; });
  await e.ir('importar'); await e.poner({ weeklyPaste: PAROS }); await e.boton('Analizar tabla', '#importar');
  await foto(e.page, tam + '-reporte');
  await e.boton('Agregar al historial', '#importar');
  await e.page.evaluate(() => document.getElementById('toast').classList.remove('show'));
  for (const v of ['dashboard', 'historial', 'mtCalendar', 'tarjetas', 'correctivo']) { await e.ir(v); await e.page.evaluate(() => { closeMobileMenu(); scrollTo(0, 0); }); await foto(e.page, tam + '-' + v); }
  if (await e.page.evaluate(() => !!globalThis.dibujarPlano && typeof abrirPlano === 'function')) { await e.page.evaluate(() => abrirPlano()); await foto(e.page, tam + '-plano'); await e.page.evaluate(() => { const b = [...document.querySelectorAll('#planoDibujo button')].find(x => /^CAM/.test(x.textContent)); b?.click(); }); await foto(e.page, tam + '-plano-area'); await e.page.evaluate(() => cerrarPlano()); }
  if (tam === 'tel') { await e.page.evaluate(() => toggleMobileMenu()); await foto(e.page, 'tel-menu'); }
  if (tam === 'pc') { await e.ir('dashboard'); await e.page.evaluate(() => toggleDarkMode()); await foto(e.page, 'pc-oscuro'); }
  if (await e.page.evaluate(() => typeof verFormula === 'function')) { // Etapa 5
    await e.ir('importar'); await e.poner({ weeklyPaste: PAROS }); await e.boton('Analizar tabla', '#importar'); await e.page.evaluate(() => document.getElementById('weeklyPreview').scrollIntoView()); await foto(e.page, tam + '-reporte-repetido');
    const q = await equipo(undefined, { fecha: '2026-12-31T10:00', ancho, alto, guardado: { SL_CUENTA_NUEVA_DESDE: '2026-12-30', SL_CMMS_DB_v2: JSON.stringify({ machines: [], listaUnica: 1, catalogo: [], history: [], pmChecks: [],
      workOrders: [{ id: 'OT-1', date: '2026-12-22', machine: 'BK-3', fault: 'Sello abierto', priority: 'Alta', status: 'Cerrada', downtime: 4, technician: 'Técnico 1' }],
      events: [['02', 60, 'Cambio de balero'], ['02', 120, 'Banda rota'], ['12', 180, 'Motor trabado'], ['20', 240, 'Preventivo mensual', 'PREVENTIVO'], ['24', 60, 'Cuchilla', 'CORRECTIVO', 'BK-3'], ['24', 60, 'Cuchilla', 'CORRECTIVO', 'BK-3'], ['10', 90, 'Resistencia', 'CORRECTIVO', 'EXT-9'], ['17', 90, 'Resistencia', 'CORRECTIVO', 'EXT-9'], ['24', 90, 'Resistencia', 'CORRECTIVO', 'EXT-9']].map(([d, minutes, desc, type = 'CORRECTIVO', machine = 'BM-3']) => ({ date: '2026-12-' + d, machine, type, severity: 'Media', desc, minutes, start: '08:00' })) }) } });
    await q.page.evaluate(() => { document.getElementById('bootLoader')?.remove(); document.getElementById('chiaplastAuthGate').hidden = true; window.dashPeriod = 'month'; });
    const ver = async (v, nombre, entera) => { await q.ir(v); await q.page.evaluate(() => { closeMobileMenu(); scrollTo(0, 0); }); await foto(q.page, tam + '-5-' + nombre, entera); };
    await ver('dashboard', 'alertas', true); await ver('semanaPlanta', 'semana'); await ver('eventos', 'eventos', true); await ver('historial', 'historial'); await ver('correctivo', 'ordenes');
    await q.ir('fichaMaquina'); await q.poner({ fichaMachineSelect: 'BM-3' }); await q.page.evaluate(() => { renderFichaMaquina(); scrollTo(0, 0); }); await foto(q.page, tam + '-5-ficha', true);
    await q.page.evaluate(() => verFormula('mtbf', 'BM-3')); await foto(q.page, tam + '-5-formula');
    await q.page.evaluate(() => { closeModal(); verComoSeCuenta(); }); await foto(q.page, tam + '-5-como-se-cuenta');
    await q.page.evaluate(() => { closeModal(); revisarRepetidos(); }); await foto(q.page, tam + '-5-repetidos');
    await q.page.evaluate(() => { closeModal(); abrirParo(JSON.parse(localStorage.getItem('SL_CMMS_DB_v2')).events[0]._supabaseId); }); await foto(q.page, tam + '-5-paro');
    await q.page.evaluate(() => closeModal()); await ver('equipo', 'equipo'); await ver('predictivo', 'predictivo', true);
    await q.context.close();
  }
  await e.context.close();
  // Etapa 4: preventivos traídos de Informes. La versión de antes no los conoce.
  const p = await equipo(undefined, { fecha: '2027-01-15T10:00', ancho, alto });
  if (await p.page.evaluate(() => typeof traerPreventivos === 'function')) {
    await p.page.evaluate(() => { document.getElementById('bootLoader')?.remove(); document.getElementById('chiaplastAuthGate').hidden = true; });
    await p.ir('mtPreventive');
    await p.page.setInputFiles('#mtPmArchivo', { name: 'Preventivos-Informes-20270108-1800.json', mimeType: 'application/json', buffer: await readFile('tests/datos/preventivos-ejemplo.json') });
    await p.page.waitForFunction(() => document.getElementById('recibirGuardar'));
    await foto(p.page, tam + '-traer-preventivos');
    await p.tocar('recibirGuardar'); await p.tocar('recibirListo');
    await p.page.evaluate(() => document.getElementById('mtPmRows').closest('.card').scrollIntoView());
    await foto(p.page, tam + '-ultimas-ejecuciones');
    await p.page.evaluate(() => { [...document.querySelectorAll('#mtPmRows tr')].find(t => /BM-1/.test(t.textContent)).click(); });
    await foto(p.page, tam + '-detalle-preventivo');
    await p.page.evaluate(() => closeModal());
    await p.ir('mtCalendar'); await p.page.evaluate(() => { closeMobileMenu(); scrollTo(0, 0); });
    await foto(p.page, tam + '-tablero-no-liberada', true);
  }
  await p.context.close();
  // Etapa 6: tablets y recorridos. La versión de antes no los conoce.
  const nube = Object.assign(new Nube(), { buzon: [] }), senal = (d, h, m) => new Date(2027, 0, d, h, m).toISOString(), T = new Date(2027, 0, 15, 9, 0).toISOString();
  const t = await equipo(nube, { sesion: true, fecha: '2027-01-15T10:00', ancho, alto });
  if (await t.page.evaluate(() => !!document.getElementById('recorridos'))) {
    nube.tablets = [['Tablet CAM', 15, 9, 56, 0], ['Tablet DIM', 15, 9, 41, 3], ['Tablet EXT', 13, 18, 12, 0]].map(([nombre, d, h, m, pendientes]) => ({ nombre, activa: true, equipo: 'K7', version: '1.5.0', pendientes, visto_en: senal(d, h, m) })).concat({ nombre: 'Tablet de repuesto', activa: false, equipo: '', version: '', pendientes: 0, visto_en: null });
    const { registros } = JSON.parse(await readFile('tests/datos/preventivos-ejemplo.json', 'utf8'));
    nube.dejar(...registros.map(r => ({ llave: ['preventivo', r.id, r.revision, r.modificado].join('|'), clase: 'preventivo', fecha: r.fecha, registro: r })));
    const maquinas = [['DIM:BM-1', 'DIM'], ['DIM:BM-2', 'DIM'], ['DIM:BM-3', 'DIM'], ['DIM:BM-4', 'DIM'], ['CAM:BK-1', 'CAM'], ['CAM:BK-2', 'CAM'], ['CAM:BK-3', 'CAM']];
    nube.dejar(...maquinas.map(([maquinaId, area], i) => ({ llave: 'recorrido|LOTE|' + i, clase: 'recorrido', fecha: '2027-01-15', registro: { v: 1, folio: 'CD-2027-K7-00' + (area === 'DIM' ? 41 : 42), lugar: i + 1, de: maquinas.length, fecha: '2027-01-15', hora: '08:' + String(10 + i * 7), maquinaId, maquina: maquinaId.slice(4), area, estado: i === 2 ? 'En paro' : 'Operando', fallas: i === 2 ? 2 : i === 5 ? 1 : 0, observaciones: i === 2 ? 'Ruido en el motor principal' : '', reporto: 'Técnico ' + (1 + i % 2), creado: T,
      filas: [['Seguridad', '', 1], ['Guardas en su lugar', 'SÍ'], ['Paro de emergencia', i === 2 ? 'NO' : 'SÍ'], ['Motor y transmisión', '', 1], ['Ruido o vibración', i === 2 ? 'FALLA' : 'OK'], ['Temperatura', '62 °C'], ['Neumática', '', 1], ['Fugas de aire', 'OK'], ['Presión', '']] } })));
    await t.sincronizar();
    await t.ir('mtPreventive'); await t.page.evaluate(() => { closeMobileMenu(); document.querySelector('#mtPreventive [data-tablets]').scrollIntoView(); }); await foto(t.page, tam + '-6-tablets');
    await t.ir('mtDaily'); await t.page.waitForFunction(() => document.querySelector('.rec-fila')); await t.page.evaluate(() => { document.getElementById('toast').classList.remove('show'); document.getElementById('recorridos').scrollIntoView(); }); await foto(t.page, tam + '-6-recorridos');
    await t.page.evaluate(() => document.querySelector('.rec-fila .b-bad').closest('.rec-fila').click()); await foto(t.page, tam + '-6-recorrido');
  }
  await t.context.close();
  // Etapa 7: pendientes y recordatorios con las tablets. La versión de antes no los conoce.
  const nube7 = Object.assign(new Nube(), { buzon: [], etapa7: true }), k = await equipo(nube7, { sesion: true, fecha: '2027-01-15T10:00', ancho, alto });
  if (await k.page.evaluate(() => !/permisos del navegador/.test(document.getElementById('mtReminders').textContent))) {
    const en = (d, h, m) => senal(d, h, m), tabletas = (cam, dim) => [['Tablet CAM', ['CAM', 'IMP'], cam], ['Tablet DIM', ['DIM', 'BSL'], dim]].map(([nombre, areas, pendientes_en]) => ({ nombre, activa: true, equipo: 'K7', version: '1.6.0', pendientes: 0, visto_en: en(15, 9, 58), pendientes_en, areas }));
    nube7.tablets = tabletas(en(15, 9, 58), en(15, 9, 58)); await k.sincronizar();
    await k.page.evaluate(() => {
      const pon = c => Object.entries(c).forEach(([id, v]) => { document.getElementById(id).value = v; });
      [['Revisar chumacera', 'BM-2', '2027-01-18', 'Técnico 1', 'Hace ruido al arrancar'], ['Pedir resistencias', 'BK-3', '2027-01-16', 'Técnico 2', ''], ['Pintar guardas', '', '', '', 'Las de la entrada']].forEach(([mtTaskTitle, mtTaskMachine, mtTaskDue, mtTaskOwner, mtTaskDetails]) => { pon({ mtTaskTitle, mtTaskMachine, mtTaskDue, mtTaskOwner, mtTaskDetails }); mtAddTask(); });
      [['Engrasar rodillos', 'BM-3', '2027-01-16', '09:30', 'Técnico 1', ''], ['Junta de seguridad', '', '2027-01-18', '', '', 'Sala de capacitación']].forEach(([mtReminderTitle, mtReminderMachine, mtReminderDate, mtReminderTime, mtReminderOwner, mtReminderDetails]) => { pon({ mtReminderTitle, mtReminderMachine, mtReminderDate, mtReminderTime, mtReminderOwner, mtReminderDetails }); mtAddReminder(); });
    });
    nube7.dejar(Nube.pendiente('tarea', 'z', { title: 'Cambiar banda', machine: 'FLEJADORA', machineLabel: 'BSL · FLEJADORA', due: '2027-01-19', owner: 'Técnico 3', details: '', status: 'doing', createdAt: en(15, 9, 0) }, { nuevo: true }, { recibido_en: en(15, 9, 59) }), Nube.pendiente('recordatorio', 'r', { title: 'Revisar fuga de aire', machine: 'BK-1', machineLabel: 'CAM · BK-1', date: '2027-01-17', time: '', owner: '', details: '', done: false, createdAt: en(15, 9, 0) }, { nuevo: true }, { recibido_en: en(15, 9, 59) }));
    await k.sincronizar(); nube7.tablets = tabletas(en(15, 9, 58), en(15, 10, 5)); await k.sincronizar();
    await k.page.evaluate(() => { const c = { mtReminderTitle: 'Llevar muestra al laboratorio', mtReminderMachine: 'BK-2', mtReminderDate: '2027-01-15', mtReminderTime: '11:15' }; Object.entries(c).forEach(([id, v]) => { document.getElementById(id).value = v; }); mtAddReminder(); });
    for (const [v, nombre] of [['mtKanban', 'kanban'], ['mtReminders', 'recordatorios']]) { await k.ir(v); await k.page.evaluate(() => { closeMobileMenu(); document.getElementById('toast').classList.remove('show'); scrollTo(0, 0); }); await foto(k.page, tam + '-7-' + nombre, true); }
  }
  await k.context.close();
}
// Una cuenta que no ve costos ni comidas: el menú completo y Equipo. La versión de antes no lo conoce.
const c = await equipo(Object.assign(new Nube(), { permisos: new Set(['duenia']) }), { fecha: '2027-01-15T10:00', alto: 1400, guardado: { 'prueba-sesion': 'otra', SL_CMMS_DB_v2: JSON.stringify({ machines: [], listaUnica: 1, catalogo: [], history: [], pmChecks: [], workOrders: [], events: [],
  meal: { employees: ['Técnico 1', 'Técnico 2', 'Técnico 3'].map((nombre, i) => ({ id: i + 1, nombre, grupo: i % 2 ? 'B' : 'A', turnoNoche: false, enCapacitacion: false, ausencias: '', ultimaFecha: '', vecesAsignado: 0, activo: true })), historial: [], config: { numSemana: 1, nextId: 20 }, semanaActual: [] } }) } });
if (await c.page.evaluate(() => !!document.getElementById('avisoCerrados'))) {
  await c.sincronizar(); await foto(c.page, 'pc-7-menu-sin-permiso');
  await c.ir('equipo'); await foto(c.page, 'pc-7-equipo-sin-permiso');
}
process.exit(0);
