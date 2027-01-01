// Pruebas en navegador de la etapa 5, parte B: los mismos números en cada pantalla, su cuenta con un toque, cómo se cuenta y el número de antes.
// Nube falsa dentro de este proceso; no se conecta a nada.
import { Nube, espera, preparar } from './apoyo/navegador.mjs';

const { equipo, check, caso, terminar, conPantalla } = await preparar('etapa5-b');
const HOY = '2026-09-03T10:00';
let k = 0;
const ev = (date, minutes, mas = {}) => ({ date, machine: 'BM-3', type: 'CORRECTIVO', severity: 'Media', desc: 'balero ' + (++k), minutes, kgTarget: 0, kgActual: 0, paro: 'p' + k, ...mas });
const EJEMPLO = () => [ev('2026-08-02', 60), ev('2026-08-02', 120), ev('2026-08-12', 180), ev('2026-08-20', 240, { type: 'PREVENTIVO' })];
const base = (events, mas = {}) => ({ SL_CMMS_DB_v2: JSON.stringify({ machines: [], workOrders: [], history: [], events, listaUnica: 1, catalogo: [], pmChecks: [], ...mas }) });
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
  check(ver(planta, ...N) === ver(f, ...N) && planta.Disponibilidad[0] === '100.0 %', 'de toda la planta: las mismas fallas y horas');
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
  const dim = await area('DIM'), i = dim.replace('cuentaHoras', 'horas-');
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
  await e.poner({ [dim]: '24', cuenta_apagon: 'no' }); await guardar(); await e.boton('Volver a la cuenta', '#modal');
  check(/^Disponibilidad BM-3/.test(await ventana(e)) && !/falta confirmar/.test(await ventana(e)), 'desde la cuenta se va y se regresa; 24 confirmadas ya no son supuesto');
  await e.boton('Cómo se cuentan los paros', '#modal'); await e.poner({ [dim]: '', cuenta_apagon: '' }); await guardar();
  check(await cuenta() === '{}' && await estado(i) === 'Supuesto, falta confirmar' && await estado('apagon') === 'Supuesto, falta confirmar', 'se puede regresar a sin contestar');
  await e.poner({ [dim]: '12' }); await e.llena(true); await guardar(); await e.llena(false);
  check(/No se guardó/.test(await e.texto('toast')) && await e.valor(dim) === '12' && await cuenta() === '{}', 'si no cabe se dice y lo escrito sigue ahí');
  errores(e); await cerrar(e);
});

await caso('4) El número de antes: 31 días, solo si es distinto y con su razón', async () => {
  const e = await equipo(undefined, { fecha: '2026-08-05T10:00', guardado: base([ev('2026-08-01', 7200)]) });
  await periodo(e, 'month', '2026-08-05');
  let f = await ficha(e);
  check(f.Disponibilidad[0] === '0.0 %' && f.Disponibilidad[2] === 'Antes: 83.9 %' && f.MTTR.length === 2, 'parada del 1 al 5: 0 %, antes 83.9 %; el MTTR no cambió y no dice nada: ' + f.Disponibilidad.join(' / '));
  await tocarNumero(e, '#fichaContent', 'disponibilidad');
  check(await razones(e) === 'hoy' && /Antes decía 83\.9 %\. Ahora dice 0\.0 %/.test(await ventana(e)), 'y explica que antes entraban los días que faltan');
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
  check(/1440 min de 2880 en total/.test(c) && /Semana \[2026-08-10 → 2026-08-16\]: 0 fallas, 0 preventivos, 21\.4 % parado, 36\.0 h/.test(c) && /Mes \[2026-08-01 → 2026-08-31\]: 1 falla, 0 preventivos, 6\.5 % parado, 48\.0 h/.test(c), 'la comparación reparte las horas: ' + c.slice(-330));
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
