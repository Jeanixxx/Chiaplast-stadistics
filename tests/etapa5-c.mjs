// Pruebas en navegador de la etapa 5, parte C: alertas del Dashboard, Predictivo, Equipo, compras, recomendaciones, plano e informe PDF.
// Nube falsa dentro de este proceso; no se conecta a nada.
import { readFile } from 'node:fs/promises';
import { preparar } from './apoyo/navegador.mjs';

const { equipo, check, caso, terminar, conPantalla } = await preparar('etapa5-c');
const FECHA = '2027-01-15T10:00';
let n = 0;
const ev = (date, machine, minutes = 60, mas = {}) => ({ date, machine, type: 'CORRECTIVO', severity: 'Media', desc: 'falla ' + (++n), minutes, kgTarget: 0, kgActual: 0, ...mas });
const persona = (id, nombre) => ({ id, nombre, grupo: 'A', activo: true, rol: 'Técnico', especialidad: 'General', estado: 'Disponible', ausencias: '', ultimaFecha: '', vecesAsignado: 0 });
const base = mas => ({ machines: [], workOrders: [], history: [], events: [], pm: [], parts: [], cards: [], chassis: [], predictive: [], negligencia: [], listaUnica: 1, catalogo: [], pmChecks: [], keywords: ['Balero'], meal: { employees: [persona(1, 'Técnico 1'), persona(2, 'Técnico 2')], historial: [], config: { numSemana: 1, nextId: 3 }, semanaActual: [] }, ...mas });
const con = (mas, opciones = {}) => equipo(undefined, { fecha: FECHA, guardado: { SL_CMMS_DB_v2: JSON.stringify(base(mas)) }, ...opciones });
const fin = async e => { check(!e.errores.length, 'sin errores ' + e.errores.slice(0, 2).join(' | ')); await e.context.close(); };
const avisos = e => e.page.evaluate(() => [...document.querySelectorAll('#activeAlerts [data-aviso]')].map(b => b.dataset.aviso));
const tocar = (e, sel) => e.page.evaluate(s => { document.querySelector(s).click(); }, sel);
/** El ejemplo del contrato, en diciembre de 2026. */
const EJEMPLO = () => [ev('2026-12-02', 'BM-3', 60), ev('2026-12-02', 'BM-3', 120), ev('2026-12-12', 'BM-3', 180), ev('2026-12-20', 'BM-3', 240, { type: 'PREVENTIVO' })];
const DICIEMBRE = { sidePeriodSelect: 'month', sideRefDateInput: '2026-12-15' };

await caso('1) Alertas activas: sin datos no dice que todo está bien', async () => {
  const e = await con({ events: [ev('2027-01-02', 'BM-3'), ev('2027-01-05', 'BM-3'), ev('2027-01-07', 'BM-3', 60, { type: 'PREVENTIVO' })] });
  await e.ir('dashboard');
  check(await e.texto('activeAlerts') === 'Sin datos para avisar: hacen falta 3 fallas de una misma máquina.', 'dos fallas y un preventivo no alcanzan: ' + await e.texto('activeAlerts'));
  await fin(e);
  const b = await con({ events: ['2026-12-10', '2026-12-25', '2027-01-09'].map(d => ev(d, 'BM-3')), predictive: [['2027-01-10', 'BM-4', 'Vibración', 3, 'mm/s', 7, 'Normal']] });
  await b.ir('dashboard');
  check(await b.texto('activeAlerts') === 'Ninguna máquina pasa su intervalo normal. Se revisó 1 máquina con 3 fallas o más.', 'con datos y sin riesgo: ' + await b.texto('activeAlerts'));
  await fin(b);
});

await caso('2) Lo que Predictivo marca en riesgo alto sale en el Dashboard, y tocarlo lleva a la máquina', async () => {
  const e = await con({
    events: [...['2026-12-20', '2026-12-28', '2027-01-03'].map(d => ev(d, 'BM-3', 60, { desc: 'Cambio de balero' })), ...['2027-01-02', '2027-01-08', '2027-01-14'].map(d => ev(d, 'BK-1')), ...['2026-12-20', '2026-12-27', '2027-01-03'].map(d => ev(d, 'BM-2', 60, { type: 'PREVENTIVO' }))],
    predictive: [['2027-01-10', 'BM-4', 'Vibración', 9, 'mm/s', 7, 'Advertencia']],
  });
  const antes = JSON.stringify((await e.db()).events);
  await e.ir('dashboard');
  const t = await e.texto('activeAlerts');
  check((await avisos(e)).join() === 'BM-4,BM-3', 'la medición y la máquina en riesgo; ni la que va bien ni la de puros preventivos: ' + (await avisos(e)).join());
  check(/BM-3 • riesgo alto\s*Máquina: debía fallar hace 5 días; suele fallar cada 7\.0 días y ya lleva 12\s*Balero: debía fallar hace 5 días/.test(t) && /BM-4 • fuera de normal\s*Vibración: 9 mm\/s · Advertencia/.test(t), t);
  check(!/%/.test(t) && /Se revisaron 2 máquinas/.test(t), 'sin probabilidades; dice cuántas revisó');
  await e.ir('predictivo');
  check(!/Indicadores de condición|Rondas predictivas/.test(await e.texto('predictivo')) && (await e.db()).predictive.length === 1, 'Predictivo ya no trae los dos cuadros que nadie llenaba, y una medición vieja no se borra');
  const altas = await e.page.evaluate(() => [...document.querySelectorAll('#predTableAvanzada tr')].filter(f => f.querySelector('.b-bad')).map(f => f.children[0].textContent + '|' + f.children[1].textContent).join());
  const lista = await e.texto('predNextFailList');
  check(await e.page.evaluate(() => { const i = [...document.querySelector('#predTableAvanzada').closest('table').querySelectorAll('th')].findIndex(x => /Última falla/.test(x.textContent)); return document.querySelector('#predTableAvanzada tr').children[i].textContent; }) === '2027-01-03', 'la columna «Última falla» trae su fecha');
  check(altas === 'BM-3|Balero' && /BM-3debía fallar hace 5 días/.test(lista) && /BK-1podría fallar en 5 días, hacia el 2027-01-20/.test(lista), 'Predictivo dice lo mismo: ' + altas);
  check(!/~\s?\d+\s?%|próxima ~/.test(await e.texto('predictivo')) && /Suele fallar cada 7\.0 días y ya lleva 12 · intervalo medio 7\.0 días \(3 fallas, del 2026-12-20 al 2027-01-03\)/.test(lista), 'ni porcentajes inventados ni próximas que ya pasaron: ' + lista);
  check(!/BM-2/.test(lista + await e.texto('predTableAvanzada')), 'los preventivos no predicen fallas');
  await e.ir('dashboard'); await tocar(e, '[data-aviso="BM-3"]');
  check(await e.valor('machineSelect') === 'BM-3' && await e.texto('activeMachineLabel') === 'BM-3', 'abre el detalle de BM-3');
  check(JSON.stringify((await e.db()).events) === antes, 'mirar no cambia lo guardado');
  await fin(e);
});

await caso('3) Se revisan todas las máquinas; con muchas hay resumen y «Ver todas»', async () => {
  const e = await con({});
  const codigos = await e.page.evaluate(() => [...document.querySelectorAll('#machineSelect option')].map(o => o.value).filter(Boolean));
  await e.context.close();
  const ultimas = codigos.slice(-8), d = await con({ events: ultimas.flatMap((m, i) => ['2026-12-20', '2026-12-26', '2027-01-0' + (1 + i % 4)].map(f => ev(f, m))) });
  await d.ir('dashboard');
  const t = await d.texto('activeAlerts');
  check((await avisos(d)).length === 6 && /^8 máquinas con aviso: 8 en riesgo alto\. Aquí están las 6 más urgentes\./.test(t), t.slice(0, 90));
  await d.boton('Ver todas', '#activeAlerts');
  const filas = await d.page.evaluate(() => [...document.querySelectorAll('#predNextFailList [data-maquina]')].map(x => x.dataset.maquina));
  check(await d.page.evaluate(() => document.getElementById('predictivo').classList.contains('active')) && filas.slice().sort().join() === ultimas.slice().sort().join(), 'en Predictivo están las 8, aunque sean las últimas de la lista');
  check(new RegExp((codigos.length - 8) + ' máquinas sin fallas suficientes').test(await d.texto('predNextFailList')), 'y dice cuántas no se pueden estimar');
  await d.poner({ machineSelect: ultimas[7] });
  check(await d.page.evaluate(() => document.querySelectorAll('#predNextFailList [data-maquina]').length) === 1, 'con una máquina elegida, solo esa');
  await fin(d);
});

await caso('4) Equipo: cada trabajo una vez, con las horas del paro, y los preventivos con folio', async () => {
  const folio = (id, mas) => ({ id, v: 1, folio: 'MTTO-2027-K7-' + id, maquinaId: 'DIM:BM-1', machine: 'BM-1', area: 'Dim', date: '2027-01-13', technician: 'Técnico 1, Técnico 2', checks: [], completed: 0, fails: 0, total: 0, notes: '', createdAt: '2027-01-13T10:00:00.000Z', minutos: 150, origen: 'informes', ...mas });
  const e = await con({
    events: [ev('2027-01-12', 'BM-3', 90, { desc: 'Balero' })],
    workOrders: [{ id: 'OT-1', date: '2027-01-12', machine: 'BM-3', fault: 'Balero', priority: 'Alta', status: 'Cerrada', downtime: 1.5, technician: 'Técnico 1' }],
    history: [['2027-01-13', 'Correctivo', 'BM-3', 'Balero', 'Técnico 1', 'Cerrado'], ['2027-01-12', 'CORRECTIVO', 'BM-3', 'Balero', 'Técnico 1', 'Importado']],
    pmChecks: [folio('1', {}), folio('2', { maquinaId: 'DIM:BM-2', machine: 'BM-2', technician: 'Técnico 2', minutos: undefined })],
  });
  await e.ir('equipo');
  check(await e.texto('teamKpiJobs') === '3' && await e.texto('teamKpiHours') === '4.0 h' && /Cada trabajo una vez · 1 sin duración/.test(await e.texto('teamKpiHoursSub')), 'en total 3 trabajos y 4.0 h: ' + [await e.texto('teamKpiJobs'), await e.texto('teamKpiHours')].join(' y '));
  const r = await e.texto('teamRanking');
  check(/Técnico 12 trabajos4\.0 h · dificultad/.test(r) && /Técnico 22 trabajos2\.5 h · 1 sin duración/.test(r), 'por persona: ' + r);
  await e.page.evaluate(() => window.selectTeamPerson('Técnico 2'));
  const t = await e.texto('personJobsList');
  check(/Preventivo · BM-1.*2\.5 h · Liberada · MTTO-2027-K7-1/.test(t) && /Preventivo · BM-2.*sin duración · Liberada/.test(t) && !/0\.00 h/.test(t), 'sin minutos se dice «sin duración»: ' + t);
  await fin(e);
});

await caso('5) Justificación de compras: horas de las fallas, y lo dice', async () => {
  const e = await con({ events: [...EJEMPLO(), ev('2026-12-22', 'BM-3', 60, { type: 'Apagón' }), ev('2026-12-20', 'BM-4', 60, { type: 'PREVENTIVO' })], cuenta: { apagon: 'no' } });
  await e.poner(DICIEMBRE); await e.ir('financiero'); await e.poner({ finMachine: 'BM-3' });
  let nota = await e.texto('finNota');
  check(await e.valor('finHorasHombre') === '6' && /Horas de paro: 6\.0 h de 3 fallas de BM-3, del 2026-12-01 al 2026-12-31\. 2 paros que no son falla no se contaron \(preventivo, apagones\)\./.test(nota), nota);
  await e.poner({ finMachine: 'BM-4' });
  check(await e.valor('finHorasHombre') === '' && /BM-4 no tiene fallas registradas .*: escribe las horas a mano\. 1 paro que no es falla no se contó \(preventivo\)/.test(await e.texto('finNota')), 'sin fallas no toma las horas del preventivo');
  await e.poner({ finMachine: 'BM-3', finCostoRefaccion: '1000', finCostoHora: '100', finPerdidaProd: '100' });
  await e.abrir(); await e.ir('financiero');
  check(/Horas guardadas antes, tomadas de los paros de BM-3/.test(await e.texto('finNota')), 'al reabrir no afirma de qué periodo son');
  await fin(e);
  const b = await con({ events: [...EJEMPLO(), ev('2026-12-22', 'BM-3', 60, { type: 'Apagón' })], cuenta: { apagon: 'si' } });
  await b.poner(DICIEMBRE); await b.ir('financiero'); await b.poner({ finMachine: 'BM-3' });
  check(await b.valor('finHorasHombre') === '7' && /4 fallas/.test(await b.texto('finNota')), 'si la planta dijo que un apagón es falla, cuenta');
  await fin(b);
});

await caso('6) Rankings y recomendaciones usan las mismas clases', async () => {
  const e = await con({ events: [...EJEMPLO(), ev('2026-12-05', 'BM-4', 900, { type: 'PREVENTIVO' })] });
  await e.poner(DICIEMBRE); await e.ir('dashboard');
  check(/BM-34 eventos3 fallas, 1 preventivo/.test(await e.texto('rankMost')) && /BM-310\.0 hfallas 6\.0 h, preventivo 4\.0 h/.test(await e.texto('rankDowntime')), 'los rankings dicen de qué es cada paro: ' + await e.texto('rankDowntime'));
  await e.ir('preventivo');
  const t = await e.texto('pmRecoList');
  check(/BM-36\.0 h · 3 fallas/.test(t) && !/BM-4/.test(t), 'un preventivo no es motivo para recomendar otro: ' + t.slice(0, 60));
  await fin(e);
});

await caso('7) El plano separa fallas y otros igual', async () => {
  const e = await con({ events: [ev('2027-01-15', 'BM-3', 10, { type: 'Sensor' }), ev('2027-01-15', 'BM-4', 10, { type: 'Apagón' }), ev('2027-01-14', 'BM-5', 2000, { start: '20:00' })] });
  await e.ir('tarjetas');
  await e.page.evaluate(() => { const D = HTMLDialogElement.prototype; if (!D.showModal) { D.showModal = function () { this.setAttribute('open', ''); }; D.close = function () { this.removeAttribute('open'); }; } window.abrirPlano(); });
  const t = await e.texto('planoLista');
  check(/Falla \(2\):[^.]*BM-3, 1 falla/.test(t) && /Falla \(2\):[^.]*BM-5, 1 que viene de antes/.test(t) && /Por atender \(1\): BM-4, 1 evento/.test(t), 'un sensor es falla, un apagón no, y un paro que sigue desde ayer se ve hoy: ' + t.slice(0, 200));
  await fin(e);
});

if (conPantalla) await caso('8) PDF: los números del ejemplo y cómo se contó', async () => {
  const texto = async (e, bloques = ['Dash']) => {
    await e.ir('informes');
    await e.page.evaluate(si => { ['Dash', 'Mach', 'Team', 'Meal', 'Pm', 'Events', 'Parts'].forEach(x => { document.getElementById('reportInc' + x).checked = si.includes(x); }); }, bloques);
    const [pdf] = await Promise.all([e.page.waitForEvent('download'), e.page.evaluate(() => { window.descargarInforme(); })]);
    return [...(await readFile(await pdf.path())).toString('latin1').matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map(m => m[1].replace(/\\(.)/g, '$1')).join(' ');
  };
  const e = await con({ events: EJEMPLO() });
  await e.poner({ ...DICIEMBRE, machineSelect: 'BM-3' });
  let t = await texto(e);
  check(/Informe de mantenimiento [^ ]+ BM-3/.test(t) && /Periodo: Mes, del 2026-12-01 al 2026-12-31/.test(t), 'con una máquina en el filtro el título dice cuál');
  check(/Disponibilidad: 98\.7 % · Máquinas en alcance: 1 /.test(t) && /Paro total: 10\.0 h en 4 paros \(fallas 6\.0 h, preventivo 4\.0 h\)/.test(t) && /Fallas: 3 · MTTR: 2\.0 h · MTBF: 5\.0 días/.test(t), t.slice(0, 420));
  check(/Cómo se contó: 24 h por día en DIM \(supuesto, falta confirmar\); los 7 días en DIM \(supuesto, falta confirmar\); dos fallas el mismo día son dos \(supuesto, falta confirmar\); un apagón suma horas de paro y no es falla \(supuesto, falta confirmar\)/.test(t), 'dice los supuestos');
  await e.poner({ sidePeriodSelect: 'day', sideRefDateInput: '2026-12-12' });
  check(/MTBF: sin dato en el periodo; en los últimos 90 días, 5\.0 días/.test(await texto(e)), 'en un día con una falla: el MTBF de 90 días, con su rótulo');
  await fin(e);
  const b = await con({ events: [ev('2027-01-01', 'BM-3', 5 * 1440)], cuenta: { horas: { Dim: 16 }, apagon: 'no', mismoDia: 'una' } }, { fecha: '2027-01-05T10:00' });
  await b.poner({ sidePeriodSelect: 'month', machineSelect: 'BM-3' });
  t = await texto(b);
  check(/Disponibilidad: 0\.0 % \(hasta el 2027-01-05\)/.test(t) && /DIM trabaja 16 h por día \(confirmado\); los 7 días en DIM \(supuesto, falta confirmar\); varias fallas del mismo día en una máquina son una; un apagón suma horas de paro y no es falla\./.test(t), 'parada del 1 al 5, vista el 5: 0 %; lo confirmado no sale como supuesto: ' + t.slice(0, 500));
  await fin(b);
  const c = await con({ events: EJEMPLO() });
  await c.poner(DICIEMBRE);
  t = await texto(c, ['Dash', 'Mach', 'Team', 'Events']);
  check(/Paro total: 10\.0 h en 4 paros/.test(t) && /Eventos: 4 · Horas paradas: 10\.0 h/.test(t) && /Total eventos en alcance: 4/.test(t), 'los demás bloques suman lo mismo');
  await fin(c);
  const d = await con({ events: [ev('2026-12-02', 'BM-3', 60, { desc: 'Cambio de balero', tecnico: 'Técnico 1' }), ev('2026-12-03', 'BK-1', 120, { desc: 'Ajuste de cuchilla', tecnico: 'Técnico 2' })] });
  await d.poner(DICIEMBRE); await d.ir('informes'); await d.poner({ reportMachine: 'BM-3' });
  t = await texto(d, ['Mach', 'Team', 'Parts']);
  check(/Ranking componentes \/ refacciones de BM-3 Balero: 1x/.test(t) && !/Cuchilla|cuchilla/.test(t), 'PDF de una máquina: solo sus refacciones y sus incidencias');
  check(/Desempeño de personal en BM-3/.test(t) && /Técnico 1: 1 trabajo · 1\.0 h/.test(t) && /Técnico 2: 0 trabajos/.test(t), 'y solo los trabajos en esa máquina: ' + t.slice(-300));
  await fin(d);
});

if (conPantalla) await caso('9) En teléfono de 412 px nada se sale', async () => {
  const e = await con({ events: ['BM-3', 'BK-1', 'BM-4', 'BM-5', 'BK-2', 'BK-3', 'BM-1', 'BM-2'].flatMap(m => ['2026-12-20', '2026-12-26', '2027-01-02'].map(f => ev(f, m, 60, { desc: 'Cambio de balero del rodillo jalador' }))), predictive: [['2027-01-10', 'BM-4', 'Temperatura del gabinete principal', 99, 'grados', 7, 'Advertencia']] }, { ancho: 412, alto: 860 });
  await e.page.evaluate(() => { document.getElementById('chiaplastAuthGate').hidden = true; });
  for (const v of ['dashboard', 'predictivo', 'equipo', 'financiero']) {
    await e.ir(v);
    check(await e.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), v);
  }
  await e.ir('dashboard');
  check(await e.page.evaluate(() => [...document.querySelectorAll('#activeAlerts button')].every(b => b.offsetHeight >= 42 && parseFloat(getComputedStyle(b).fontSize) >= 13)), 'los avisos se pueden tocar y leer');
  await fin(e);
});

await terminar();
