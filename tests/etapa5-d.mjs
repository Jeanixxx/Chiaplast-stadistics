// Pruebas en navegador de la etapa 5, datos: el paro entre equipos con relojes distintos, sin red, y entre dos ventanas.
// Nube falsa dentro de este proceso; no se conecta a nada.
import { Nube, espera, preparar } from './apoyo/navegador.mjs';

const { equipo, check, caso, terminar } = await preparar('etapa5-d');
const DIA = '2027-01-15', FECHA = DIA + 'T10:00';
const ev = (desc, mas = {}) => ({ date: DIA, machine: 'BM-3', type: 'CORRECTIVO', severity: 'Media', desc, minutes: 60, start: '08:00', ...mas });
const ot = (fault, mas = {}) => ({ id: 'OT-123456', date: DIA, machine: 'BM-3', fault, priority: 'Media', status: 'Abierta', downtime: 1, technician: 'Técnico 1', ...mas });
const ren = (texto, mas = {}) => Object.assign([DIA, 'Correctivo', 'BM-3', texto, 'Técnico 1', 'Abierta'], mas);
const con = mas => ({ SL_CMMS_DB_v2: JSON.stringify({ machines: [], events: [], workOrders: [], history: [], listaUnica: 1, catalogo: [], pmChecks: [], ...mas }) });
const LIGADO = { events: [ev('Balero', { paro: 'kkkkk', type: 'E-stop', kgTarget: 50 })], workOrders: [ot('Balero', { paro: 'kkkkk' })], history: [[...ren('Balero'), 'paro:kkkkk']] };
const quieto = async (...es) => { for (const e of es) { await e.sincronizar(); await espera(450); await e.page.waitForFunction(() => /completada|Error/.test(document.getElementById('supabaseSyncStatus').textContent)); } };
const par = async (nube, guardado, fechaB = FECHA) => { const a = await equipo(nube, { sesion: true, fecha: FECHA, guardado: guardado ? con(guardado) : {} }), b = await equipo(nube, { sesion: true, fecha: fechaB }); await quieto(a, b, a); return [a, b]; };
/** Minutos de paro del mes según Power BI de la pantalla: los que cuentan. */
const minutos = e => e.page.evaluate(() => { window.dashPeriod = 'month'; window.navigateToView?.('semanaPlanta'); document.querySelector('.nav button[data-view="semanaPlanta"]').click(); return Math.round(parseFloat(document.getElementById('spKpis').textContent.match(/Paro total([\d.]+) h/)[1]) * 60); });
const paro = async (e, desc) => (await e.db()).events.find(x => x.desc === desc);
const abrir = async (e, desc) => { const x = await paro(e, desc); await e.page.evaluate(c => window.abrirParo(c), x.paro || x._supabaseId); };
const corregir = async (e, desc, campos) => { await abrir(e, desc); await e.poner(campos); await e.tocar('paGuardar'); await espera(20); };
const cerrarOrden = async e => { const id = (await e.db()).workOrders[0]._supabaseId; await e.page.evaluate(x => window.closeWO(x), id); await e.tocar('otCerrar'); };
const acabar = async (...es) => { check(es.every(e => !e.errores.length), 'sin errores ' + es.flatMap(e => e.errores).slice(0, 2).join(' | ')); await Promise.all(es.map(e => e.context.close())); };
const FILAS = ['BM-3\tCambio de balero\t08:00\t\t01:00', 'BK-1\tResistencia\t09:00\t\t00:30', 'BM-4\tBanda\t09:30\t\t02:00'].map((f, i) => (i + 1) + '\tCORRECTIVO\t' + f).join('\n');
const pegar = async e => { await e.ir('importar'); await e.poner({ weeklyPaste: FILAS }); await e.boton('Agregar al historial', '#importar'); };
const juntar = async e => { await e.ir('eventos'); await e.page.evaluate(() => { window.revisarRepetidos(); document.getElementById('repTodos').click(); window.closeModal(); }); };

await caso('1) Con el reloj atrasado, lo que se corrige no se revierte al sincronizar', async () => {
  const nube = new Nube(), [a, b] = await par(nube, null, DIA + 'T10:03');
  await pegar(b); await quieto(b, a);
  await corregir(a, 'Banda', { pa_tiempo: '5 h' }); await quieto(a, b, a);
  check((await paro(a, 'Banda')).minutes === 300 && (await paro(b, 'Banda')).minutes === 300, 'los dos equipos se quedan con la corrección');
  await acabar(a, b);
});
await caso('2) Con el reloj atrasado, borrar y Deshacer también se respeta', async () => {
  const nube = new Nube(), [a, b] = await par(nube, LIGADO);
  await b.reloj(DIA + 'T10:03'); await corregir(b, 'Balero', { pa_severidad: 'Alta' }); await quieto(b, a);
  await abrir(a, 'Balero'); await a.tocar('paBorrar'); await quieto(a); await a.page.evaluate(() => window.undoLastChange()); await quieto(a, b, a);
  for (const e of [a, b]) { const d = await e.db(); check(d.events.length === 1 && d.workOrders.length === 1 && d.history.length === 1, 'paro, orden y renglón siguen: ' + [d.events.length, d.workOrders.length, d.history.length]); }
  await acabar(a, b);
});
await caso('3) Dos equipos juntan los mismos repetidos sin red: cuentan una vez', async () => {
  const nube = new Nube(), [a, b] = await par(nube);
  await pegar(a); await pegar(b); await quieto(a, b, a);
  check(await minutos(a) === 420, 'el mismo reporte capturado en los dos equipos');
  nube.sinSubida = true; await juntar(a); await juntar(b); nube.sinSubida = false; await quieto(a, b, a);
  check(await minutos(a) === 210 && await minutos(b) === 210, 'al volver la red: ' + await minutos(a) + ' y ' + await minutos(b));
  await acabar(a, b);
});
await caso('4) Uno cambia la máquina de un paro de antes y otro cierra su orden: las horas no se duplican', async () => {
  const nube = new Nube(), [a, b] = await par(nube, { events: [ev('Balero')], workOrders: [ot('Balero')], history: [ren('Balero')] });
  nube.sinSubida = true; await corregir(a, 'Balero', { pa_maquina: 'BM-4' }); await b.reloj(DIA + 'T12:00'); await cerrarOrden(b); nube.sinSubida = false; await quieto(a, b, a);
  check(await minutos(a) === 60 && await minutos(b) === 60, 'siguen siendo 60 min: ' + await minutos(a));
  await acabar(a, b);
});
await caso('5) Uno borra y otro corrige o cierra después: el paro vuelve completo', async () => {
  for (const cerrar of [false, true]) {
    const nube = new Nube(), [a, b] = await par(nube, LIGADO);
    nube.sinSubida = true; await abrir(a, 'Balero'); await a.tocar('paBorrar'); await espera(20); await b.reloj(DIA + 'T12:00');
    if (cerrar) await cerrarOrden(b); else await corregir(b, 'Balero', { pa_inicio: '09:00' });
    nube.sinSubida = false; await quieto(a, b, a);
    const d = await a.db();
    check(d.events.length === 1 && d.events[0].type === 'E-stop' && d.events[0].kgTarget === 50 && d.workOrders.length === 1 && await minutos(a) === 60, (cerrar ? 'cerrada' : 'corregido') + ' después: con su orden, su tipo y sus kg');
    await acabar(a, b);
  }
});
await caso('6) Dos ventanas: la segunda ve lo que corrigió la primera y no lo pisa', async () => {
  const a = await equipo(undefined, { fecha: FECHA, guardado: con(LIGADO) }); await a.evento('ancla', 1);
  const ls = await a.page.evaluate(() => Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)]))), b = await equipo(undefined, { fecha: FECHA, guardado: ls });
  await corregir(a, 'Balero', { pa_tiempo: '5 h' });
  const v = await a.page.evaluate(() => localStorage.getItem('SL_CMMS_DB_v2'));
  await b.page.evaluate(x => { const o = localStorage.getItem('SL_CMMS_DB_v2'); localStorage.setItem('SL_CMMS_DB_v2', x); window.dispatchEvent(new StorageEvent('storage', { key: 'SL_CMMS_DB_v2', oldValue: o, newValue: x, storageArea: localStorage })); }, v);
  await abrir(b, 'Balero'); check(await b.valor('pa_tiempo') === '5 h', 'enseña las 5 h: ' + await b.valor('pa_tiempo'));
  await b.poner({ pa_severidad: 'Alta' }); await b.tocar('paGuardar');
  const x = await paro(b, 'Balero'); check(x.minutes === 300 && x.severity === 'Alta', 'quedan los dos cambios');
  await acabar(a, b);
});
await terminar();
