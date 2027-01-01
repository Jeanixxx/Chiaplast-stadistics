// Pruebas en navegador de la etapa 5, parte B: los mismos números en cada pantalla, su cuenta con un toque, cómo se cuenta y el número de antes.
// Nube falsa dentro de este proceso; no se conecta a nada.
import { readFile } from 'node:fs/promises';
import { Nube, espera, preparar } from './apoyo/navegador.mjs';

const { equipo, check, caso, terminar, conPantalla } = await preparar('etapa5-b');
const HOY = '2026-09-03T10:00';
let k = 0;
const ev = (date, minutes, mas = {}) => ({ date, machine: 'BM-3', type: 'CORRECTIVO', severity: 'Media', desc: 'balero ' + (++k), minutes, kgTarget: 0, kgActual: 0, paro: 'p' + k, ...mas });
const EJEMPLO = () => [ev('2026-08-02', 60), ev('2026-08-02', 120), ev('2026-08-12', 180), ev('2026-08-20', 240, { type: 'PREVENTIVO' })];
const base = (events, mas = {}) => ({ SL_CMMS_DB_v2: JSON.stringify({ machines: [], workOrders: [], history: [], events, listaUnica: 1, catalogo: [], pmChecks: [], predictive: [], pm: [], parts: [], keywords: ['Balero'], ...mas }) });
const errores = (...es) => check(es.every(e => !e.errores.length), 'sin errores ' + es.flatMap(e => e.errores).slice(0, 2).join(' | '));
const cerrar = (...es) => Promise.all(es.map(e => e.context.close()));
const periodo = (e, sidePeriodSelect, sideRefDateInput) => e.poner({ sidePeriodSelect, sideRefDateInput }).then(() => e.page.evaluate(() => window.onSidePeriodChange()));
/** Las tarjetas de una caja: { 'Paro total': ['10.0 h', nota], ... }. */
const tarjetas = (e, caja) => e.page.evaluate(c => Object.fromEntries([...document.querySelectorAll(c + ' .kpi')].map(t => [t.querySelector('.label').textContent, [t.querySelector('.value').textContent, ...[...t.querySelectorAll('.sub')].map(s => s.textContent)]])), caja);
const ficha = async (e, maquina = 'BM-3') => { await e.ir('fichaMaquina'); await e.poner({ fichaMachineSelect: maquina }); return tarjetas(e, '#fichaContent .kpis'); };
const semana = async e => { await e.ir('semanaPlanta'); return tarjetas(e, '#spKpis'); };
const detalle = async (e, maquina = 'BM-3') => { await e.ir('dashboard'); await e.poner({ machineSelect: maquina }); return tarjetas(e, '#machinePeriodKpis'); };
const tocarNumero = (e, caja, que) => e.page.evaluate(([c, q]) => { document.querySelector(`${c} button[data-que="${q}"]`).click(); }, [caja, que]);
const ventana = e => e.page.evaluate(() => (document.querySelector('#modal.open') ? document.getElementById('modalTitle').textContent + ' ' + document.getElementById('modalBody').textContent : '').replace(/\s+/g, ' '));
const razones = e => e.page.evaluate(() => [...document.querySelectorAll('#modalBody [data-razon]')].map(x => x.dataset.razon).join());
const ver = (x, ...nombres) => nombres.map(t => x[t]?.[0]).join(' | ');

await caso('1) El ejemplo del plan: el mismo número, con el mismo nombre, en las cuatro pantallas', async () => {
  const e = await equipo(undefined, { fecha: HOY, guardado: base(EJEMPLO()) });
  await periodo(e, 'month', '2026-08-15');
  const f = await ficha(e), s0 = await (async () => { await e.ir('dashboard'); return e.page.evaluate(() => document.querySelector('[data-machine="BM-3"]').textContent.replace(/\s+/g, ' ')); })(), d = await detalle(e), s = await semana(e), N = ['Paro total', 'Fallas', 'MTTR', 'MTBF'];
  check(ver(f, ...N, 'Disponibilidad') === '10.0 h | 3 | 2.0 h | 5.0 d | 98.7 %', 'Ficha: ' + ver(f, ...N, 'Disponibilidad'));
  check(ver(d, ...N, '% parado', 'Preventivos') === '10.0 h | 3 | 2.0 h | 5.0 d | 1.3 % | 1', 'Detalle, con los preventivos aparte: ' + ver(d, ...N, '% parado', 'Preventivos'));
  check(ver(s, ...N, 'Disponibilidad') === ver(f, ...N, 'Disponibilidad'), 'Semana de la planta, con esa máquina elegida: ' + ver(s, ...N, 'Disponibilidad'));
  check(/3 fallas · 10\.0 h de paro/.test(s0) && /% parado1\.3 %/.test(s0), 'tarjeta de máquina: ' + s0);
  check(/^4 eventos · de eso, 4\.0 h de preventivo$/.test(s['Paro total'][1]) && /aparte: 1 preventivo/.test(f.Fallas[1]), 'dice cuánto es de preventivo');
  await e.poner({ machineSelect: '' }); const planta = await semana(e);
  check(ver(planta, ...N) === ver(f, ...N) && planta.Disponibilidad[0] === '99.9 %', 'de toda la planta: las mismas fallas y horas; con 10 h de paro no dice 100.0 %: ' + planta.Disponibilidad.join(' / '));
  check(/B \(estimado\): capacidad diaria del catálogo × \(horas de paro ÷ horas que trabaja el área al día\)/.test(await e.texto('semanaPlanta')), 'el texto de los kg estimados ya no dice 1440');
  errores(e); await cerrar(e);
});

await caso('2) La cuenta se abre con un toque y cada paro se puede abrir', async () => {
  const malo = '<img src=x onerror="window.__mal=1">"\'', e = await equipo(undefined, { fecha: HOY, guardado: base([...EJEMPLO(), ev('2026-08-25', 0, { desc: malo, type: malo + 'falla', paro: 'raro"\'<b>' })]) });
  await periodo(e, 'month', '2026-08-15'); await ficha(e);
  check(await e.page.evaluate(() => [...document.querySelectorAll('#fichaContent [data-que]')].every(b => b.tagName === 'BUTTON' && /Ver la cuenta/.test(b.getAttribute('aria-label')) && b.getAttribute('aria-haspopup') === 'dialog')), 'los números son botones con nombre para el lector de pantalla');
  await tocarNumero(e, '#fichaContent', 'mttr');
  let t = await ventana(e);
  check(/^Tiempo promedio de reparación \(MTTR\) BM-3 · 2026-08-01 a 2026-08-31/.test(t) && /360 min de 3 fallas ÷ 3 = 2\.0 h/.test(t), 'dice qué es, de qué máquina y la cuenta: ' + t.slice(0, 120));
  check(/Qué no entróFallas sin minutos capturados1Preventivo1 · 4\.0 h/.test(t) && /Supuesto, falta confirmar.*Dos fallas el mismo día.*Un apagón no cuenta como falla/.test(t), 'lo que no entró y los supuestos');
  check(/Paros que entraron \(3\)/.test(t) && !/2026-08-20 ·/.test(t), 'la lista trae solo las fallas que entraron');
  await e.page.evaluate(() => { document.querySelector('#modalBody .cuenta-paro').click(); });
  check(/^Paro/.test(await ventana(e)) && await e.page.evaluate(() => !!document.getElementById('paGuardar')), 'tocar un paro abre su ventana');
  await e.page.evaluate(() => window.closeModal()); await tocarNumero(e, '#fichaContent', 'mttr');
  await e.page.evaluate(() => { window.abrirParo = c => { window.__abierto = c; }; document.querySelector('#modalBody .cuenta-paro').click(); });
  check(await e.page.evaluate(() => window.__abierto) === 'p' + (k - 2), 'tocar un paro lo abre, del más nuevo al más viejo: ' + await e.page.evaluate(() => window.__abierto));
  for (const [que, r] of [['total', /360 min de fallas \+ 240 min de preventivo = 600 min ÷ 60 = 10\.0 h/], ['disponibilidad', /\(744 h − 10 h de paro\) ÷ 744 h = 98\.7 %.*DIM trabaja 24 h al día/], ['mtbf', /23 días ÷ 3 tramos entre fallas = 7\.7 d/]]) { await tocarNumero(e, '#fichaContent', que); t = await ventana(e); check(r.test(t), que + ': ' + t.slice(0, 260)); }
  await e.page.evaluate(() => window.closeModal());
  await e.page.evaluate(() => { document.querySelector('#fichaContent .paro-fila .enlace').click(); });
  check(await e.page.evaluate(() => window.__abierto) === 'raro"\'<b>', 'la tabla de la Ficha también abre el paro, con una clave rara');
  await tocarNumero(e, '#fichaContent', 'total'); await espera(50);
  check(await e.page.evaluate(() => !window.__mal && !document.querySelector('#modalBody img, #fichaContent img')), 'lo escrito en un paro no se vuelve página');
  errores(e); await cerrar(e);
});

await caso('3) Cómo se cuentan los paros: contestar, regresar a sin contestar, rechazar y deshacer', async () => {
  const e = await equipo(undefined, { fecha: HOY, guardado: base(EJEMPLO()) }), cuenta = async () => JSON.stringify((await e.db()).cuenta), guardar = () => e.boton('Guardar', '#modal');
  const estado = p => e.page.evaluate(x => document.querySelector(`[data-pregunta="${x}"] .badge`).textContent, p);
  const area = nombre => e.page.evaluate(x => [...document.querySelectorAll('.cuenta-pregunta label')].find(l => l.textContent === x).htmlFor, nombre);
  const paros = JSON.stringify((await e.db()).events);
  await periodo(e, 'month', '2026-08-15'); await e.ir('tarjetas');
  await e.boton('Cómo se cuentan los paros', '#tarjetas');
  const dim = await area('DIM, horas al día'), i = dim.replace('cuentaHoras', 'horas-'), des = dim.replace('Horas', 'Descanso'), j = dim.replace('cuentaHoras', 'descanso-');
  check(await estado(i) === 'Supuesto, falta confirmar' && await estado('apagon') === 'Supuesto, falta confirmar' && await estado('mismoDia') === 'Supuesto, falta confirmar', 'de entrada todo es supuesto');
  await guardar(); check(await cuenta() === undefined && /No cambió nada/.test(await e.texto('toast')), 'guardar sin cambiar no escribe nada');
  await e.poner({ [dim]: '30' }); await guardar();
  check(await cuenta() === undefined && /Las horas van/.test(await e.texto('toast')) && await e.valor(dim) === '30', '30 horas no se acepta y lo escrito sigue ahí');
  await e.poner({ [dim]: '16', cuenta_mismoDia: 'una' }); await guardar();
  check(await cuenta() === '{"horas":{"Dim":16},"mismoDia":"una"}' && await estado(i) === 'Contestado' && await estado('mismoDia') === 'Contestado' && await estado('apagon') === 'Supuesto, falta confirmar', 'se guarda lo contestado y lo demás sigue supuesto');
  const con = await ficha(e);
  check(ver(con, 'Paro total', 'Fallas', 'MTTR', 'MTBF', 'Disponibilidad') === '10.0 h | 2 | 3.0 h | 10.0 d | 98.0 %', 'todo se vuelve a calcular: ' + ver(con, 'Paro total', 'Fallas', 'MTTR', 'MTBF', 'Disponibilidad'));
  const sin = x => JSON.stringify(JSON.parse(x).map(({ _cloudUpdatedAt, ...f }) => f)); // eslint-disable-line no-unused-vars
  check(sin(JSON.stringify((await e.db()).events)) === sin(paros), 'ningún paro cambió');
  await e.page.evaluate(() => { window.closeModal(); window.undoLastChange(); });
  check(await cuenta() === '{}' && ver(await ficha(e), 'MTTR', 'Disponibilidad') === '2.0 h | 98.7 %', 'Deshacer regresa a sin contestar');
  await tocarNumero(e, '#fichaContent', 'disponibilidad'); await e.boton('Cómo se cuentan los paros', '#modal');
  await e.poner({ [dim]: '24', [des]: '0', cuenta_apagon: 'no' }); await guardar(); await e.boton('Volver a la cuenta', '#modal');
  check(/^Disponibilidad BM-3/.test(await ventana(e)) && !/falta confirmar/.test(await ventana(e)), 'desde la cuenta se va y se regresa; 24 h y el descanso confirmados ya no son supuesto');
  check(/26 días × 24 h = 624 h de trabajo.*DIM descansa los domingos.*\(624 h − 7 h de paro\) ÷ 624 h = 98\.9 %/.test(await ventana(e)) && /Paros en el día de descanso del área3\.0 h/.test(await ventana(e)), 'el domingo no cuenta como de trabajo y se dice: ' + (await ventana(e)).slice(0, 500));
  await e.boton('Cómo se cuentan los paros', '#modal'); check(await estado(j) === 'Contestado', 'el descanso queda contestado'); await e.poner({ [dim]: '', [des]: '', cuenta_apagon: '' }); await guardar();
  check(await cuenta() === '{}' && await estado(i) === 'Supuesto, falta confirmar' && await estado('apagon') === 'Supuesto, falta confirmar', 'se puede regresar a sin contestar');
  await e.poner({ [dim]: '12' }); await e.llena(true); await guardar(); await e.llena(false);
  check(/No se guardó/.test(await e.texto('toast')) && await e.valor(dim) === '12' && await cuenta() === '{}', 'si no cabe se dice y lo escrito sigue ahí');
  errores(e); await cerrar(e);
});

await caso('4) El número de antes: 31 días, solo si es distinto y con su razón', async () => {
  const e = await equipo(undefined, { fecha: '2026-08-05T10:00', guardado: base([ev('2026-08-01', 7200)]) });
  await periodo(e, 'month', '2026-08-05');
  let f = await ficha(e);
  check(f.Disponibilidad[0] === '0.0 %' && f.Disponibilidad[2] === 'Antes: 83.9%' && f.MTTR.length === 2, 'parada del 1 al 5: 0 %, antes 83.9 %; el MTTR no cambió y no dice nada: ' + f.Disponibilidad.join(' / '));
  await tocarNumero(e, '#fichaContent', 'disponibilidad');
  check(await razones(e) === 'hoy' && /Antes decía 83\.9%\. Ahora dice 0\.0 %/.test(await ventana(e)), 'y explica que antes entraban los días que faltan');
  await e.page.evaluate(() => window.closeModal());
  check(!/SL_CUENTA_NUEVA_DESDE/.test(await e.respaldo()) && await e.page.evaluate(() => localStorage.getItem('SL_CUENTA_NUEVA_DESDE')) === '2026-08-05', 'la fecha es de este equipo: no va en el respaldo');
  for (const [dia, sale] of [['2026-09-04T10:00', true], ['2026-09-05T10:00', false]]) { await e.reloj(dia); await e.abrir(); await periodo(e, 'day', '2026-08-03'); f = await ficha(e); check((f.Disponibilidad.length === 3) === sale, dia.slice(0, 10) + (sale ? ': todavía sale' : ': ya no sale')); }
  const nuevo = await equipo(undefined, { fecha: '2026-08-20T10:00' });
  await nuevo.page.evaluate(() => { for (const min of [60, 120]) { window.openModal('event'); document.getElementById('e_m').value = 'BM-3'; document.getElementById('e_min').value = min; document.getElementById('e_d').value = 'balero ' + min; window.saveEvent(); } });
  await periodo(nuevo, 'month', '2026-08-20');
  check((await ficha(nuevo)).Disponibilidad.length === 2 && (await semana(nuevo))['Paro total'].length === 2, 'un equipo recién instalado no lo enseña');
  const orden = { id: 'OT-1', date: '2026-08-03', machine: 'BM-3', fault: 'Balero', priority: 'Alta', status: 'Abierta', downtime: 4, technician: 'Técnico 1' }, o = await equipo(undefined, { fecha: HOY, guardado: base([ev('2026-08-02', 60)], { workOrders: [orden] }) });
  await periodo(o, 'month', '2026-08-05');
  const s = await semana(o);
  check(s['Paro total'][0] === '5.0 h' && s['Paro total'][2] === 'Antes: 1.0 h' && s.MTTR.length === 2, 'Semana de la planta: la orden con horas ya cuenta; de un área solo se compara el total');
  await tocarNumero(o, '#spKpis', 'total'); check(await razones(o) === 'ordenes', 'y dice por qué');
  errores(e, nuevo, o); await cerrar(e, nuevo, o);
});

await caso('5) Un paro de varios días se reparte; en un día o una semana el MTBF dice el de 90 días', async () => {
  const e = await equipo(undefined, { fecha: HOY, guardado: base([ev('2026-07-20', 30), ev('2026-08-09', 2880, { start: '12:00' })]) });
  await periodo(e, 'day', '2026-08-10');
  const d = await detalle(e), c = await e.texto('machinePeriodEvents');
  check(d['% parado'][0] === '100.0 %' && d['Paro total'][0] === '24.0 h' && d.Fallas[0] === '0', 'el día de en medio: 24 h y ninguna falla nueva: ' + ver(d, '% parado', 'Paro total', 'Fallas'));
  check(/1440 min de 2880 en total/.test(c) && /Semana \[2026-08-10 → 2026-08-16\]: 1 que viene de antes, 0 preventivos, 21\.4 % parado, 36\.0 h/.test(c) && /Mes \[2026-08-01 → 2026-08-31\]: 1 falla, 0 preventivos, 6\.5 % parado, 48\.0 h/.test(c), 'la comparación reparte las horas: ' + c.slice(-330));
  check(d.MTBF[0] === 'sin dato' && /últimos 90 días: 20\.0 d/.test(d.MTBF[1]), 'MTBF: ' + d.MTBF.join(' / '));
  await tocarNumero(e, '#machinePeriodKpis', 'mtbf');
  check(/En los últimos 90 días \(2026-05-13 a 2026-08-10\): 20\.0 d, con 1 tramo\./.test(await ventana(e)), 'y la ventana dice de qué fechas');
  await e.page.evaluate(() => window.closeModal()); await periodo(e, 'month', '2026-08-10');
  const m = await detalle(e); check(m.MTBF[0] === 'sin dato' && !/90 días/.test(m.MTBF[1]), 'en el mes: ' + m.MTBF.join(' / '));
  await periodo(e, 'month', '2026-10-10'); const fut = await ficha(e);
  check(fut.Disponibilidad[0] === 'sin dato' && /aún no empieza/.test(fut.Disponibilidad[1]), 'un mes que no empieza no dice 100 %');
  errores(e); await cerrar(e);
});

await caso('6) Ficha: los preventivos con folio van aparte y no se suman', async () => {
  const folio = (id, minutos, mas = {}) => ({ id, v: 1, date: '2026-08-10', machine: 'BM-3', area: 'Dim', maquinaId: 'DIM:BM-3', folio: 'MTTO-2026-K7-' + id, technician: 'Técnico 1', checks: [], completed: 0, fails: 0, total: 0, notes: '', createdAt: '2026-08-10T12:00:00.000Z', minutos, origen: 'informes', ...mas });
  const e = await equipo(undefined, { fecha: HOY, guardado: base(EJEMPLO(), { pmChecks: [folio('1', 150), folio('2', 120), folio('3', undefined), folio('4', 90, { date: '2026-07-10' }), folio('5', 90, { maquinaId: 'DIM:BM-4', machine: 'BM-4' }), folio('6', 90, { tipo: 'correctivo' })] }) });
  await periodo(e, 'month', '2026-08-15');
  check((await ficha(e))['Paro total'][0] === '10.0 h' && await e.texto('fichaFolios') === 'Preventivos con folio en el periodo: 3, 4.5 h, 1 sin duración; no se suman al paro', await e.texto('fichaFolios'));
  await ficha(e, 'BK-1'); check(await e.texto('fichaFolios') === '', 'sin folios no dice nada');
  errores(e); await cerrar(e);
});

await caso('7) Dos equipos: lo contestado en uno llega al otro, y deshacer también', async () => {
  const nube = new Nube(), a = await equipo(nube, { sesion: true, fecha: HOY, guardado: base(EJEMPLO()) }), b = await equipo(nube, { sesion: true, fecha: HOY });
  await Promise.all([a.despejar(), b.despejar()]); await a.sincronizar(); await b.sincronizar();
  const pasar = async (x, y) => { await espera(20); await x.sincronizar(); await y.sincronizar(); }, cuenta = async e => JSON.stringify((await e.db()).cuenta);
  await a.page.evaluate(() => window.verComoSeCuenta()); await a.poner({ cuenta_mismoDia: 'una' }); await a.boton('Guardar', '#modal'); await pasar(a, b);
  check(await cuenta(b) === '{"mismoDia":"una"}' && nube.de('config.cuenta').length === 1, 'llega como un solo registro');
  await periodo(b, 'month', '2026-08-15'); check((await ficha(b)).MTTR[0] === '3.0 h', 'y allá cambian los números');
  // B tiene la ventana abierta cuando llega otra respuesta: al guardar la suya no borra la de A.
  await b.page.evaluate(() => window.verComoSeCuenta());
  await a.page.evaluate(() => window.verComoSeCuenta()); await a.poner({ cuenta_mismoDia: 'dos' }); await a.boton('Guardar', '#modal'); await pasar(a, b);
  await b.reloj('2026-09-03T10:05'); // de un ajuste manda la última hora: el reloj de B no va atrás del de A
  await b.poner({ cuenta_apagon: 'si' }); await b.boton('Guardar', '#modal'); await pasar(b, a);
  check(await cuenta(a) === await cuenta(b) && /"apagon":"si"/.test(await cuenta(a)) && /"mismoDia":"dos"/.test(await cuenta(a)), 'quedan las dos respuestas: ' + await cuenta(a));
  await b.page.evaluate(() => { window.closeModal(); window.undoLastChange(); }); await pasar(b, a);
  check(await cuenta(a) === '{"mismoDia":"dos"}', 'deshacer en uno llega al otro: ' + await cuenta(a));
  const c = await equipo(nube, { sesion: true, fecha: HOY }); await c.despejar(); await c.page.evaluate(() => window.verComoSeCuenta()); await c.sincronizar();
  check(await cuenta(c) === '{"mismoDia":"dos"}', 'un equipo nuevo recibe lo contestado');
  await a.reloj('2026-09-03T10:10');
  await a.page.evaluate(() => window.verComoSeCuenta()); await a.poner({ cuenta_mismoDia: '' }); await a.boton('Guardar', '#modal'); await pasar(a, c);
  check(await cuenta(c) === '{}', 'regresar a sin contestar también viaja');
  errores(a, b, c); await cerrar(a, b, c);
});

await caso('8) Los números siguen a lo que se está viendo y a lo que se captura', async () => {
  const e = await equipo(undefined, { fecha: HOY, guardado: base([ev('2026-09-03', 60), ev('2026-09-03', 30, { machine: 'BK-1' })]) });
  const total = async area => { await e.poner({ areaSelect: area }); return (await semana(e))['Paro total'][0]; };
  check([await total('Dim'), await total('Cam'), await total('__ALL__')].join() === '1.0 h,0.5 h,1.5 h', 'por área y de toda la planta');
  await e.poner({ areaSelect: 'Dim' }); await semana(e); await tocarNumero(e, '#spKpis', 'total');
  check(/^Paro total DIM · 2026-09-03 1\.0 h/.test(await ventana(e)), 'la ventana dice de qué área: ' + (await ventana(e)).slice(0, 60));
  await e.page.evaluate(() => window.closeModal());
  await e.page.evaluate(() => { window.openModal('event'); document.getElementById('e_m').value = 'BM-3'; document.getElementById('e_min').value = 30; document.getElementById('e_d').value = 'otro'; window.saveEvent(); });
  check((await semana(e))['Paro total'][0] === '1.5 h', 'un paro nuevo se suma en seguida');
  errores(e); await cerrar(e);
});

// ---------- Lo que encontró la revisión ----------
/** El texto del informe PDF, solo con los números. maquina: la elegida en Informes. Sin navegador real no hay PDF que leer: esas revisiones corren en GitHub. */
const dicePdf = async (e, maquina, r) => !conPantalla || r.test(await pdf(e, maquina));
const pdf = async (e, maquina = '') => {
  await e.ir('informes'); await e.poner({ reportMachine: maquina });
  await e.page.evaluate(() => { ['Dash', 'Mach', 'Team', 'Meal', 'Pm', 'Events', 'Parts'].forEach(x => { document.getElementById('reportInc' + x).checked = x === 'Dash'; }); });
  return bajar(e, () => { window.descargarInforme(); });
};
const bajar = async (e, hacer) => {
  const [d] = await Promise.all([e.page.waitForEvent('download'), e.page.evaluate(hacer)]);
  return [...(await readFile(await d.path())).toString('latin1').matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map(m => m[1].replace(/\\(.)/g, '$1')).join(' ');
};
const mosaico = (e, maquina) => e.page.evaluate(m => { document.querySelector('.nav button[data-view="dashboard"]').click(); return document.querySelector(`[data-machine="${m}"]`).textContent.replace(/\s+/g, ' ').trim(); }, maquina);
const filas = (e, id) => e.page.evaluate(x => [...document.getElementById(x).children].map(f => f.textContent.replace(/\s+/g, ' ').trim()), id);

await caso('10) Sin registros no dice 100 %; sin paros lo dice; con paro nunca sube a 100.0', async () => {
  const e = await equipo(undefined, { fecha: HOY, guardado: base([ev('2026-08-02', 1)]) }), NADA = 'no hay paros capturados en estas fechas';
  await periodo(e, 'month', '2026-03-10');
  const f = await ficha(e), t = await mosaico(e, 'BM-3'), r = [await e.texto('rankMost'), await e.texto('rankDowntime')], s = await semana(e);
  check(await dicePdf(e, '', new RegExp('Disponibilidad: sin dato \\(' + NADA + '\\)')), 'PDF sin registros');
  const d = await detalle(e);
  check(f.Disponibilidad.slice(0, 2).join() === 'sin dato,' + NADA && s.Disponibilidad.slice(0, 2).join() === 'sin dato,' + NADA, 'Ficha y Semana: ' + f.Disponibilidad.join(' / '));
  check(d['% parado'][0] === 'sin dato' && d['% parado'][1].endsWith(NADA) && new RegExp('% parado · ' + NADA + 'sin dato').test(t), 'Detalle y tarjeta: ' + t);
  check(r.join() === 'Sin datos en este periodo,Sin paros en este periodo', 'los rankings no ordenan máquinas sin datos: ' + r.join());
  check(f.Disponibilidad[2] === 'Antes: 100.0%', 'y enseña que antes decía 100.0%');
  await ficha(e); await tocarNumero(e, '#fichaContent', 'disponibilidad');
  check(await razones(e) === 'sinRegistros' && /No se sabe si no pararon o si falta capturarlos/.test(await ventana(e)), 'con su razón');
  await e.page.evaluate(() => window.closeModal()); await e.poner({ machineSelect: '' }); await periodo(e, 'month', '2026-08-15');
  const otra = await ficha(e, 'BM-4'), una = await ficha(e), planta = await semana(e);
  check(otra.Disponibilidad.slice(0, 2).join() === '100.0 %,sin paros capturados' && /% parado · sin paros capturados0\.0 %/.test(await mosaico(e, 'BM-4')), 'otra máquina sin paros: 100 % y lo dice');
  check(una.Disponibilidad[0] === '99.9 %' && planta.Disponibilidad[0] === '99.9 %' && /0\.1 %/.test(await mosaico(e, 'BM-3')) && await dicePdf(e, '', /Disponibilidad: 99\.9 %/), 'un minuto de paro en el mes: 99.9 en todos lados');
  check(await dicePdf(e, 'BM-4', /Disponibilidad: 100\.0 % \(sin paros capturados\)/), 'PDF de la que no tiene paros');
  await e.ir('dashboard'); check((await filas(e, 'rankDowntime')).length === 1, '«Más tiempo parado» no lista máquinas con 0 h');
  errores(e); await cerrar(e);
});

/** El número de fallas, las que vienen de antes y las horas de falla de BM-3, leídos de cada pantalla. */
async function fallasEnTodas(e) {
  await e.poner({ machineSelect: '' });
  const leer = texto => [Number((texto.match(/(\d+) fallas?\b/) || [0, 0])[1]), Number((texto.match(/(\d+) que vienen? de antes/) || [0, 0])[1])].join('+'), o = {};
  o.tarjeta = leer(await mosaico(e, 'BM-3')); o.ranking = leer((await filas(e, 'rankMost')).find(x => /BM-3/.test(x)) || '');
  // Las recomendaciones son de un mes o una semana, no de un día.
  await e.ir('preventivo'); const reco = await e.page.evaluate(() => { const p = document.getElementById('pmRecoPeriod'); if (window.dashPeriod === 'day') return null; p.value = window.dashPeriod; window.renderPmRecommendations(); return [...document.querySelectorAll('#pmRecoList .item')].find(x => x.querySelector('strong').textContent === 'BM-3')?.querySelector('.badge').textContent || ''; });
  if (reco !== null) o.recomendacion = leer(reco);
  await e.ir('tarjetas'); await e.page.evaluate(() => { const D = HTMLDialogElement.prototype; if (!D.showModal) { D.showModal = function () { this.setAttribute('open', ''); }; D.close = function () { this.removeAttribute('open'); }; } window.abrirPlano(); });
  o.plano = leer((await e.texto('planoLista')).match(/BM-3, ([^;.]*)/)?.[1] || ''); await e.page.evaluate(() => window.cerrarPlano());
  const deTarjeta = x => Number(x.Fallas[0]) + '+' + leer(x.Fallas[1]).split('+')[1];
  o.ficha = deTarjeta(await ficha(e));
  if (conPantalla) { const papel = await pdf(e, 'BM-3'); o.pdf = Number(papel.match(/Fallas: (\d+)/)[1]) + '+' + leer(papel).split('+')[1]; }
  o.detalle = deTarjeta(await detalle(e)); const p = await e.page.evaluate(() => window.dashPeriod); o.comparativa = leer((await e.texto('machinePeriodEvents')).match(new RegExp({ day: 'Día', week: 'Semana', month: 'Mes' }[p] + ' \\[.*?\\]: (.*?) h,'))[1]);
  o.semana = deTarjeta(await semana(e));
  await e.ir('financiero'); await e.poner({ finMachine: 'BM-3' }); await e.page.evaluate(() => window.usarHorasRealesFin(false)); const nota = await e.texto('finNota'); o.compras = leer(nota);
  await e.poner({ machineSelect: '' });
  return { o, horas: [(reco ?? nota).match(/([\d.]+) h/)?.[1], nota.match(/Horas de paro: ([\d.]+) h/)?.[1]].join() };
}
await caso('11) Las fallas son las mismas en todas las pantallas, con «dos», con «una» y con un paro de varios días', async () => {
  const EVS = () => [ev('2026-08-09', 2880, { start: '12:00' }), ev('2026-08-11', 69, { desc: 'Sello' }), ev('2026-08-11', 60, { desc: 'Banda' }), ev('2026-08-11', 30, { type: 'PREVENTIVO' }), ev('2026-08-13', 30, { type: 'Apagón' })];
  for (const [cuenta, semanaEs, diaEs] of [[{}, '2+1', '2+1'], [{ mismoDia: 'una' }, '1+1', '1+1'], [{ apagon: 'si', mismoDia: 'dos' }, '3+1', '2+1']]) {
    const e = await equipo(undefined, { fecha: HOY, guardado: base(EVS(), { cuenta }) });
    for (const [p, fecha, espero, horas] of [['week', '2026-08-12', semanaEs, cuenta.apagon ? '38.7,38.7' : '38.2,38.2'], ['day', '2026-08-11', diaEs, '14.2,14.2'], ['day', '2026-08-10', '0+1', '24.0,24.0'], ['month', '2026-08-12', { '2+1': '3+0', '1+1': '2+0', '3+1': '4+0' }[semanaEs], cuenta.apagon ? '50.7,50.7' : '50.2,50.2']]) {
      await periodo(e, p, fecha);
      const r = await fallasEnTodas(e), malas = Object.entries(r.o).filter(([, v]) => v !== espero);
      check(!malas.length && r.horas === horas, JSON.stringify(cuenta) + ' ' + p + ' ' + fecha + ': ' + espero + ', ' + horas + (malas.length || r.horas !== horas ? ' MAL ' + JSON.stringify(malas) + ' ' + r.horas : ' en ' + Object.keys(r.o).length + ' lugares'));
    }
    await periodo(e, 'day', '2026-08-10');
    check(/Operando ?1 que viene de antes · 24\.0 h de paro/.test(await mosaico(e, 'BM-3')) && /^1 que viene de antes$/.test((await ficha(e)).Fallas[1]) && !/\b0 fallas/.test((await mosaico(e, 'BM-3')) + await e.texto('rankMost')), 'parada todo el día: no dice «0 fallas» a secas: ' + await mosaico(e, 'BM-3'));
    errores(e); await cerrar(e);
  }
});

await caso('12) 69 minutos son 1.2 h en todas las pantallas y en el PDF', async () => {
  const e = await equipo(undefined, { fecha: HOY, guardado: base([ev('2026-08-02', 69, { desc: 'Cambio de balero', tecnico: 'Técnico 1' })], { meal: { employees: [{ id: 1, nombre: 'Técnico 1', grupo: 'A', activo: true }], historial: [], config: { numSemana: 1, nextId: 2 }, semanaActual: [] } }) });
  await periodo(e, 'month', '2026-08-15');
  const o = { tarjeta: await mosaico(e, 'BM-3'), ranking: await e.texto('rankDowntime') }, f = await ficha(e); o.ficha = ver(f, 'Paro total', 'MTTR');
  const s = await semana(e); o.semana = ver(s, 'Paro total', 'MTTR'); o.masParo = await e.texto('spTopMachines');
  await e.ir('preventivo'); o.recomendacion = await e.texto('pmRecoList'); await e.ir('tableroCompra'); o.compra = await e.texto('tcKpis'); o.tabla = await e.texto('tcTable');
  await e.ir('equipo'); await e.poner({ teamPeriod: 'month', teamRefDate: '2026-08-15' }); o.equipo = await e.texto('teamKpiHours'); o.persona = await e.texto('personJobsList');
  if (conPantalla) o.pdf = await pdf(e, 'BM-3');
  await e.ir('financiero'); await e.poner({ finMachine: 'BM-3' }); o.nota = await e.texto('finNota');
  const malas = Object.entries(o).filter(([, t]) => !/1\.2/.test(t) || /1\.1(?!\d)|1\.15/.test(t));
  check(!malas.length, 'en ' + Object.keys(o).length + ' lugares ' + JSON.stringify(malas).slice(0, 400));
  check(await e.valor('finHorasHombre') === '1.15', 'la cuenta en pesos usa las centésimas');
  errores(e); await cerrar(e);
});

await caso('13) Todas las fallas el mismo día: MTBF sin dato, y por qué', async () => {
  const e = await equipo(undefined, { fecha: HOY, guardado: base([ev('2026-08-14', 60), ev('2026-08-14', 30)]) });
  await periodo(e, 'month', '2026-08-14');
  const f = await ficha(e);
  check(f.MTBF.slice(0, 2).join() === 'sin dato,las fallas fueron el mismo día', 'en el mes: ' + f.MTBF.join(' / '));
  await tocarNumero(e, '#fichaContent', 'mtbf'); check(/Son 2 fallas en el mismo día: no hay días entre una y otra/.test(await ventana(e)), 'la ventana también'); await e.page.evaluate(() => window.closeModal());
  check(await dicePdf(e, 'BM-3', /MTBF: sin dato \(las fallas fueron el mismo día\)/), 'y el PDF');
  errores(e); await cerrar(e);
  const b = await equipo(undefined, { fecha: HOY, guardado: base([ev('2026-08-14', 60), ev('2026-08-14', 30), ev('2026-08-04', 30)]) });
  await periodo(b, 'day', '2026-08-14');
  check((await ficha(b)).MTBF.slice(0, 2).join() === 'sin dato,las fallas fueron el mismo día · últimos 90 días: 5.0 d', 'en un día: ' + (await ficha(b)).MTBF.join(' / '));
  check(await dicePdf(b, 'BM-3', /MTBF: sin dato en el periodo \(las fallas fueron el mismo día\); en los últimos 90 días, 5\.0 días/), 'PDF de un día');
  errores(b); await cerrar(b);
});

await caso('14) Componentes: los del paro, solo de fallas y sin importar qué pantalla se abrió antes', async () => {
  const guardado = base([...['2026-08-03', '2026-08-04', '2026-08-05'].map(d => ev(d, 60, { desc: 'Cambio de balero' })), ev('2026-08-06', 60, { type: 'PREVENTIVO', desc: 'Lubricar balero' }), ev('2026-08-07', 60, { machine: 'BK-1', desc: 'Ajuste de cuchilla' })]);
  const leer = { refacciones: e => e.ir('refacciones').then(() => filas(e, 'partsRecoList')).then(l => l.map(x => x.match(/^(\d\. .*?)(\d+)×/).slice(1).join('|'))), semana: e => e.ir('semanaPlanta').then(() => filas(e, 'spTopComps')).then(l => l.map(x => x.match(/^(\d\. .*?)(\d+)×/).slice(1).join('|'))),
    compra: e => e.ir('tableroCompra').then(() => e.page.evaluate(() => [...document.querySelectorAll('#tcTable tr')].map(t => t.children[0].textContent + '. ' + t.children[1].querySelector('strong').textContent + '|' + t.children[2].textContent))) };
  const salidas = [];
  for (const orden of [['refacciones', 'semana', 'compra'], ['eventos', 'compra', 'semana', 'refacciones']]) {
    const e = await equipo(undefined, { fecha: HOY, guardado }); await periodo(e, 'month', '2026-08-15');
    for (const v of orden) { if (leer[v]) salidas.push((await leer[v](e)).join(' ')); else await e.ir(v); }
    await ficha(e); check(/Balero3×/.test(await e.texto('fichaContent')) && !/Cuchilla/.test(await e.texto('fichaContent')), 'Ficha: solo los de esa máquina y solo fallas');
    errores(e); await cerrar(e);
  }
  check(new Set(salidas).size === 1 && /^1\. Balero\|3 2\. .*\|1$/.test(salidas[0]), 'las tres pantallas, en los dos órdenes: ' + [...new Set(salidas)].join(' // '));
});

await caso('15) Máquinas que no cuentan en el total: suman horas, pero no disponibilidad; paros encimados se avisan', async () => {
  const e = await equipo(undefined, { fecha: HOY, guardado: base([ev('2026-08-02', 1440, { machine: 'HORNO M' }), ev('2026-08-06', 60, { machine: 'HORNO M' }), ev('2026-08-11', 900), ev('2026-08-11', 600)]) });
  await periodo(e, 'month', '2026-08-15');
  const s = await semana(e);
  check(s['Paro total'][0] === '50.0 h' && /sin contar HORNO M/.test(s.Disponibilidad[1]), 'en la planta: ' + ver(s, 'Paro total', 'Disponibilidad') + ' ' + s.Disponibilidad[1]);
  await tocarNumero(e, '#spKpis', 'disponibilidad'); let t = await ventana(e);
  check(/101 máquinas × 31 días × 24 h = 75,144 h de trabajo\(75,144 h − 24 h de paro\)/.test(t) && /HORNO M: por confirmar, no cuenta en el total de máquinas25\.0 h/.test(t), 'la ventana lo dice: ' + t.slice(200, 420));
  check(/BM-3, 11\/08: los paros suman 25\.0 h en un día; hay paros encimados\./.test(t), 'avisa los encimados en la disponibilidad');
  await tocarNumero(e, '#spKpis', 'total'); check(/BM-3, 11\/08: los paros suman 25\.0 h en un día/.test(await ventana(e)), 'y en el total'); await e.page.evaluate(() => window.closeModal());
  check(await dicePdf(e, '', /Máquinas en alcance: 101/), 'PDF: 101 máquinas');
  const f = await ficha(e, 'HORNO M'); check(ver(f, 'Disponibilidad', 'MTBF', 'Paro total') === '96.6 % | 4.0 d | 25.0 h', 'vista sola sí tiene su disponibilidad: ' + ver(f, 'Disponibilidad', 'MTBF', 'Paro total'));
  await tocarNumero(e, '#fichaContent', 'total'); t = await ventana(e); check(!/encimados/.test(t), 'con 24 h justas en un día no avisa');
  errores(e); await cerrar(e);
});

await caso('16) «Antes» se escribe como antes, y «Por qué cambió» solo dice lo que movió el número a la vista', async () => {
  const e = await equipo(undefined, { fecha: HOY, guardado: base([ev('2026-08-02', 60), ev('2026-08-12', 120), ev('2026-08-20', 345, { type: 'PREVENTIVO' })]) });
  await periodo(e, 'month', '2026-08-15');
  const f = await ficha(e); check(f.MTTR[0] === '1.5 h' && f.MTTR[2] === 'Antes: 2.92 h' && f.MTBF[2] === 'Antes: 9.0 d', 'como lo escribía la 1.5.0: ' + f.MTTR.join(' / ') + ' ' + f.MTBF.join(' / '));
  await tocarNumero(e, '#fichaContent', 'mttr'); check(/Antes decía 2\.92 h\. Ahora dice 1\.5 h\..*De 2\.92 h a 1\.5 h\./.test(await ventana(e)), 'y en la ventana');
  errores(e); await cerrar(e);
  // Una orden de 1 minuto cambia la disponibilidad, pero no en el número que se ve: no se dice.
  const o = await equipo(undefined, { fecha: '2026-08-10T10:00', guardado: base([ev('2026-08-02', 1440)], { workOrders: [{ id: 'OT-1', date: '2026-08-03', machine: 'BM-3', fault: 'Ajuste', priority: 'Baja', status: 'Abierta', downtime: 1 / 60, technician: 'Técnico 1' }] }) });
  await periodo(o, 'month', '2026-08-10'); await ficha(o); await tocarNumero(o, '#fichaContent', 'disponibilidad');
  check(await razones(o) === 'hoy', 'solo la razón que se ve: ' + await razones(o));
  errores(o); await cerrar(o);
});

await caso('17) Justificación de compras dice lo mismo en pantalla y en su PDF', async () => {
  const e = await equipo(undefined, { fecha: HOY, guardado: base(EJEMPLO()) });
  await periodo(e, 'month', '2026-08-15'); await e.ir('financiero'); await e.poner({ finMachine: 'BM-3', finCostoRefaccion: '1000', finCostoHora: '100', finPerdidaProd: '100' });
  const dice = async () => [(await e.texto('finRecomendacionTexto')).match(/\$[\d,.]+ (.*)\.$/)?.[1], conPantalla && (await bajar(e, () => { window.exportarFinancieroPDF(); })).match(/Ahorro estimado al tener stock: \$[\d,.]+ (.*?)\.(?: |$)/)?.[1]].filter(x => x !== false);
  let t = await dice(); check(t.every(x => x === 'con las horas de falla del periodo'), t.join(' | '));
  await e.poner({ finHorasHombre: '3' }); t = await dice(); check(t.every(x => x === 'por evento'), 'con horas escritas a mano: ' + t.join(' | '));
  errores(e); await cerrar(e);
});

if (conPantalla) await caso('9) En teléfono de 412 px nada se sale y todo mide lo que debe', async () => {
  const largo = 'Cambio de ' + 'baleroyselladora'.repeat(8), e = await equipo(undefined, { fecha: HOY, ancho: 412, alto: 860, guardado: base([...EJEMPLO(), ev('2026-08-03', 50, { desc: largo })]) });
  await periodo(e, 'month', '2026-08-15');
  const medir = (donde, caja) => e.page.evaluate(([c]) => {
    const raiz = document.querySelector(c), fuera = document.documentElement.scrollWidth - document.documentElement.clientWidth, dentro = raiz.scrollWidth - raiz.clientWidth;
    const chicos = [...raiz.querySelectorAll('*')].filter(x => x.offsetParent && [...x.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(x).fontSize) < 13).length;
    const bajos = [...raiz.querySelectorAll('button,select,input')].filter(x => x.offsetParent && x.offsetHeight < 42).map(x => x.textContent.trim().slice(0, 20));
    return { fuera, dentro, chicos, bajos };
  }, [caja]).then(m => check(m.fuera <= 0 && m.dentro <= 1 && !m.chicos && !m.bajos.length, donde + ': ' + JSON.stringify(m)));
  await ficha(e); await medir('Ficha', '#fichaContent');
  for (const que of ['total', 'mttr', 'mtbf', 'disponibilidad']) { await tocarNumero(e, '#fichaContent', que); await medir('cuenta de ' + que, '#modal .modal-box'); }
  await e.page.evaluate(() => window.verComoSeCuenta()); await medir('Cómo se cuentan los paros', '#modal .modal-box'); await e.page.evaluate(() => window.closeModal());
  await semana(e); await medir('Semana de la planta', '#spKpis');
  await detalle(e); await medir('Detalle de máquina', '#machinePeriodKpis');
  errores(e); await cerrar(e);
});

await terminar();
