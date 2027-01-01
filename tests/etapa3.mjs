// Pruebas en navegador de la etapa 3: sincronización completa, deshacer solo lo propio, lista única, limpieza, tabla nueva y cerrar sesión.
// Nube falsa dentro de este proceso; no se conecta a nada.
import { Nube, espera, preparar } from './apoyo/navegador.mjs';

const { equipo, check, caso, terminar } = await preparar('etapa3');
const HOY = new Date(), dos = n => String(n).padStart(2, '0'), iso = d => d.getFullYear() + '-' + dos(d.getMonth() + 1) + '-' + dos(d.getDate()), hoy = iso(HOY), mes = hoy.slice(0, 7);
const uuid = n => '10000000-0000-4000-8000-' + String(n).padStart(12, '0');
const T = n => new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString();
const fila = (collection, record, id, t = 1, deleted = false) => ({ id, tipo: 'diario', fecha_reporte: hoy, area: '', maquina: '', datos: { _syncVersion: 1, collection, record, deleted, clientUpdatedAt: T(t) }, actualizado_en: T(t) });
const paro = (n, mas = {}) => ({ date: hoy, machine: 'BM-2', type: 'CORRECTIVO', desc: 'paro ' + n, minutes: 1, severity: 'Media', sintoma: 'x', componente: 'x', modo_falla: 'x', accion: 'x', clasificacion: 'x', confianza: 1, palabras_clave: [], ...mas });
const poner = (nube, ...filas) => filas.forEach(f => nube.filas.set(f.id, f));
const errores = (...es) => check(es.every(e => !e.errores.length), 'sin errores ' + es.flatMap(e => e.errores).slice(0, 2).join(' | '));
const cerrar = (...es) => Promise.all(es.map(e => e.context.close()));
const estado = e => e.texto('supabaseSyncStatus');
const guardar = (e, k) => e.page.evaluate(x => localStorage.getItem(x), k);
/** Espera a que termine cualquier sincronización en curso o programada. */
const quieto = async e => { await e.sincronizar(); await espera(450); await e.page.waitForFunction(() => /completada|Error/.test(document.getElementById('supabaseSyncStatus').textContent)); };

await caso('1) 1,400 registros con tope de 1,000: los 3 equipos los ven todos y nadie reescribe', async () => {
  for (const jsonb of [false, true]) {
    const nube = new Nube();
    nube.jsonb = jsonb;
    for (let i = 0; i < 1400; i++) poner(nube, fila('events', paro(i), uuid(i)));
    if (jsonb) nube.filas.forEach(f => { f.datos = { record: f.datos.record, deleted: false, collection: 'events', _syncVersion: 1, clientUpdatedAt: f.datos.clientUpdatedAt }; });
    const es = [];
    for (let i = 0; i < (jsonb ? 1 : 3); i++) es.push(await equipo(nube, { sesion: true }));
    for (const e of es) await quieto(e);
    const n = await Promise.all(es.map(async e => (await e.db()).events.length));
    check(n.every(x => x === 1400), (jsonb ? 'columna jsonb: ' : '') + 'cada equipo ve ' + n.join(', '));
    nube.envios.length = 0;
    for (const e of es) await quieto(e);
    check(nube.envios.length === 0, 'sincronizar otra vez no sube nada (' + nube.envios.map(x => x.n).join() + ')');
    if (!jsonb) {
      // Uno corrige: a los otros les llega y nadie lo pisa.
      const f = nube.filas.get(uuid(1350)), t = new Date(Date.now() + 2000).toISOString();
      nube.filas.set(f.id, { ...f, actualizado_en: t, datos: { ...f.datos, record: { ...f.datos.record, minutes: 99 }, clientUpdatedAt: t } });
      for (const e of es) { await e.evento('nuevo'); await quieto(e); }
      const ver = await Promise.all(es.map(async e => (await e.db()).events.find(x => x.desc === 'paro 1350').minutes));
      check(ver.every(m => m === 99) && nube.filas.get(uuid(1350)).datos.record.minutes === 99, 'una corrección llega a los 3 y no se pisa');
      check(nube.de('machines').length === 103 && new Set(nube.de('machines').map(x => x.datos.record.id)).size === 103, 'tres equipos nuevos dejan ' + nube.de('machines').length + ' máquinas, sin repetir');
    }
    errores(...es);
    await cerrar(...es);
  }
});

await caso('2) Corte de red a media bajada', async () => {
  const nube = new Nube();
  for (let i = 0; i < 1400; i++) poner(nube, fila('events', paro(i), uuid(i)));
  const e = await equipo(nube);
  await e.evento('sin subir');
  await e.page.evaluate(() => localStorage.setItem('prueba-sesion', '1'));
  nube.cortarEn = 4; // tabla nueva, primera lectura, primera página y aquí
  await e.abrir();
  await e.page.waitForFunction(() => /completada|Error/.test(document.getElementById('supabaseSyncStatus').textContent));
  const s = await estado(e);
  check(/Incompleto, no se subió nada \(llegaron 1,000 de 1,400 registros\)/.test(s), 'lo dice: ' + s);
  check(nube.envios.length === 0 && nube.filas.size === 1400 && (await e.db()).events.length === 1, 'no subió nada y lo de este equipo sigue');
  await quieto(e);
  check((await e.db()).events.length === 1401 && nube.de('events').length === 1401 && nube.envios.every(x => x.n <= 500), 'al volver la red: 1,401 en los dos lados, en tandas de hasta 500');
  errores(e);
  await cerrar(e);
});

await caso('3) Borrar mientras sincroniza: no regresa', async () => {
  const nube = new Nube(), a = await equipo(nube, { sesion: true });
  for (const d of ['uno', 'dos', 'tres']) await a.evento(d);
  await quieto(a);
  const quitar = d => a.page.evaluate(x => { const i = JSON.parse(localStorage.getItem('SL_CMMS_DB_v2')).history.findIndex(h => h[3] === x); window.historyDeleteRow(i); }, d);
  await quitar('uno');
  let una = true;
  nube.alEscribir = async () => { if (una) { una = false; await quitar('dos'); } }; // mientras sube el primer borrado
  await quieto(a);
  nube.alEscribir = null;
  await quieto(a);
  const vivos = () => nube.de('history').map(f => f.datos.record[3]).sort().join();
  check(!una && vivos() === 'tres' && (await a.db()).history.map(h => h[3]).join() === 'tres', 'borrado durante la subida: en la nube queda ' + vivos());
  una = true;
  nube.alLeer = async tabla => { if (una && tabla === 'chiaplast_reportes') { una = false; setTimeout(() => quitar('tres'), 0); await espera(30); } }; // mientras baja
  await quieto(a);
  nube.alLeer = null;
  check((await a.db()).history.length === 0, 'borrado durante la bajada: no reaparece en la pantalla');
  await quieto(a);
  check(vivos() === '' && nube.de('history', true).length === 3, 'y queda borrado en la nube');
  errores(a);
  await cerrar(a);
});

await caso('4) Justificación de compras viaja sola; ver otra máquina no pisa nada', async () => {
  const nube = new Nube(), a = await equipo(nube, { sesion: true }), b = await equipo(nube, { sesion: true });
  await a.ir('financiero');
  await a.poner({ finCostoRefaccion: '7000' });
  await espera(1700); // sin guardar nada más: se programa sola
  await quieto(b);
  const costo = async e => JSON.parse(await guardar(e, 'SL_FIN_CONFIG') || '{}').costoRefaccion;
  check(await costo(b) === '7000', 'el otro equipo recibe el costo sin que nadie guarde otra cosa');
  await espera(20);
  await a.poner({ finCostoRefaccion: '8000' });
  await b.ir('financiero');
  await b.poner({ finMachine: 'BM-3' });
  await quieto(a); await quieto(b); await quieto(a);
  check(await costo(a) === '8000' && await costo(b) === '8000', 'mirar otra máquina en el otro equipo no regresa el costo viejo');
  nube.envios.length = 0;
  await quieto(a); await quieto(b); await quieto(a);
  check(nube.envios.length === 0, 'y no se lo pasan uno al otro');
  errores(a, b);
  await cerrar(a, b);
});

await caso('5) Deshacer: equipo sin red vuelve, captura mal y deshace', async () => {
  const nube = new Nube(), a = await equipo(nube, { sesion: true }), b = await equipo(nube);
  for (const d of ['a1', 'a2', 'a3']) await a.evento(d);
  await quieto(a);
  await b.evento('b bien');
  await b.page.evaluate(() => localStorage.setItem('prueba-sesion', '1'));
  await b.evento('b mal'); // sin red: nada se ha recibido
  await quieto(b);
  check((await b.db()).events.length === 5, 'al volver recibe lo de los demás');
  await b.page.evaluate(() => window.undoLastChange());
  check(await b.texto('toast') === 'Cambio deshecho', 'lo recibido no vació Deshacer');
  await quieto(b); await quieto(a);
  const lista = async e => (await e.db()).events.map(x => x.desc).sort().join();
  check(await lista(b) === 'a1,a2,a3,b bien' && await lista(a) === 'a1,a2,a3,b bien' && nube.de('events').length === 4, 'se quita solo lo suyo; lo ajeno queda en los dos y en la nube');
  await b.page.evaluate(() => { window.undoLastChange(); window.undoLastChange(); window.undoLastChange(); });
  await quieto(b); await quieto(a);
  check(await lista(a) === 'a1,a2,a3' && nube.de('events').length === 3, 'más toques tampoco tocan lo ajeno');
  // Borrado ya sincronizado: al deshacer vuelve, también en la nube y en el otro equipo.
  await a.page.evaluate(() => window.historyDeleteRow(0));
  await quieto(a); await quieto(b);
  const antes = nube.de('history').length;
  await a.page.evaluate(() => window.undoLastChange());
  await quieto(a); await quieto(b);
  check(antes === 2 && nube.de('history').length === 3 && (await b.db()).history.length === 3, 'deshacer un borrado que ya había subido lo regresa a todos');
  // Otro equipo cambia lo mismo: no se toca y se dice.
  await a.page.evaluate(() => window.historyEditDesc(0, 'de A'));
  await quieto(a); await quieto(b); await espera(20);
  const i = (await b.db()).history.findIndex(h => h[3] === 'de A');
  await b.page.evaluate(x => window.historyEditDesc(x, 'de B'), i);
  await quieto(b); await quieto(a);
  await a.page.evaluate(() => window.undoLastChange());
  check(/No se deshizo: 1 registro que otro equipo ya cambió/.test(await a.texto('toast')) && (await a.db()).history.some(h => h[3] === 'de B'), 'lo que otro cambió se queda y se dice');
  errores(a, b);
  await cerrar(a, b);
});

await caso('6) La lista llega a los demás equipos', async () => {
  const nube = new Nube(), a = await equipo(nube, { sesion: true }), b = await equipo(nube, { sesion: true });
  const conPreguntas = (e, respuestas, hacer, arg) => e.page.evaluate(([r, h, x]) => { window.prompt = () => r.shift() ?? null; window[h](x); }, [respuestas, hacer, arg]);
  const fila1 = (e, code) => e.page.evaluate(c => { const t = [...document.querySelectorAll('#machineDbTable tr')].find(x => x.querySelectorAll('input')[1]?.value === c); return t ? [...t.querySelectorAll('input')].map(x => x.value).join('/') : ''; }, code);
  const indice = (e, code) => e.page.evaluate(c => [...document.querySelectorAll('#machineDbTable tr')].findIndex(x => x.querySelectorAll('input')[1]?.value === c), code);
  await a.ir('tarjetas'); await b.ir('tarjetas');
  check(await fila1(a, 'BK-1') === 'CAM/BK-1/2000' && await fila1(a, 'EXT-20') === 'Extrusión 1/EXT-20/' && await fila1(a, 'IMP-1') === 'CAM/IMP-1/', 'áreas como en Informes y kg vacío donde no hay dato');
  await conPreguntas(a, ['CAM', 'BK-9', '900'], 'agregarMaquinaDB');
  await a.page.evaluate(i => window.updateMaquinaDB(i, 'dailyKg', '2100'), await indice(a, 'BK-1'));
  await a.page.evaluate(i => window.updateMaquinaDB(i, 'area', 'dim'), await indice(a, 'BK-3'));
  await a.page.evaluate(i => window.eliminarMaquinaDB(i), await indice(a, 'BK-2'));
  await quieto(a); await quieto(b);
  check([await fila1(b, 'BK-9'), await fila1(b, 'BK-1'), await fila1(b, 'BK-3'), await fila1(b, 'BK-2')].join() === 'CAM/BK-9/900,CAM/BK-1/2100,DIM/BK-3/2000,', 'alta, kg, área y baja llegan');
  check((await b.db()).machines.length === 103 && /BK-2/.test(await b.texto('mdbAvisos')), 'el otro equipo enseña la quitada');
  await conPreguntas(b, ['CAM', 'bk-9', '1'], 'agregarMaquinaDB');
  check(/Ya hay una máquina con ese nombre/.test(await b.texto('toast')), 'no deja repetir un nombre');
  await b.evento('en BK-1');
  await b.page.evaluate(() => window.regresarMaquinaDB('CAM:BK-2'));
  await quieto(b); await quieto(a);
  check(await fila1(a, 'BK-2') === 'CAM/BK-2/2000', 'regresar una quitada también llega');
  await a.abrir(); await a.ir('tarjetas');
  check(await fila1(a, 'BK-9') === 'CAM/BK-9/900', 'sigue al cerrar y abrir');
  await a.page.evaluate(i => window.eliminarMaquinaDB(i), await indice(a, 'BK-9'));
  await a.page.evaluate(() => window.undoLastChange());
  check(await fila1(a, 'BK-9') === 'CAM/BK-9/900', 'Deshacer regresa la máquina a la lista');
  await quieto(a);
  const c = await equipo(nube, { sesion: true });
  await quieto(c);
  const cuantas = await Promise.all([a, b, c].map(async e => (await e.db()).machines.length));
  check(new Set(cuantas).size === 1, 'un tercer equipo nuevo ve las mismas: ' + cuantas.join());
  errores(a, b, c);
  await cerrar(a, b, c);
});

await caso('7) Tablero: cada máquina marca su casilla y se ven las marcas de antes', async () => {
  const tablero = done => ({ id: 'board:' + mes, _syncKind: 'pmBoard', month: mes, board: { v: 1, month: mes, savedAt: 1, done } });
  const nube = new Nube(), marca = { d: mes + '-01', t: 1 };
  poner(nube, fila('pmChecks', tablero({ 'DIM:SELLADORA-2': marca, 'CAM:BC-1#2': marca }), uuid(1)), fila('pmChecks', tablero({ 'EXT1:RF': marca }), uuid(2)));
  const e = await equipo(nube, { sesion: true });
  await quieto(e);
  const hechas = () => e.page.evaluate(() => [...document.querySelectorAll('#mtPmPlant .is-done')].map(b => b.dataset.id).sort().join());
  await e.ir('mtCalendar');
  check(await hechas() === 'DIM:SELLADORA M2,EXT1:RF-1' && /2 de 101/.test(await e.texto('mtPmSummaryText')), 'marcas viejas de dos tableros del mismo mes: ' + await hechas());
  const ocho = ['SELLADORA M1', 'FLEJADORA BSL', 'ELEVADOR', 'FLEJADORA CAM', 'FLEJADORA-2', 'HORNO-5', 'SILO 3', 'FUELLADORA 1', 'IMP-2'];
  await e.ir('mtPreventive');
  for (const m of ocho) {
    await e.poner({ mtPmMachine: m });
    await e.page.evaluate(() => { window.mtPmAllOk(); window.mtSavePreventive(); });
  }
  await e.ir('mtCalendar');
  const esperadas = ['BSL:ELEVADOR', 'BSL:FLEJADORA', 'CAM:FLEJADORA', 'DIM:FLEJADORA-2', 'DIM:HORNO-5', 'DIM:SELLADORA M1', 'DIM:SELLADORA M2', 'EXT1:FUELLADORA 1', 'EXT1:RF-1', 'EXT1:SILO 3', 'IMP:IMP-2'].sort().join();
  check(await hechas() === esperadas, 'cada chequeo marca la suya: ' + await hechas());
  const areas = (await e.db()).pmChecks.filter(x => !x._syncKind).map(x => x.machineLabel).join();
  check(/BSL · FLEJADORA BSL/.test(areas) && !/Cam|Dim|Bsl/.test(areas), 'el registro dice el área correcta');
  await e.page.evaluate(() => window.mtPmReset());
  await quieto(e);
  // Desde la etapa 4 «Reiniciar mes» quita solo las marcas: los chequeos guardados son el registro y se quedan.
  const conChequeo = ['BSL:ELEVADOR', 'BSL:FLEJADORA', 'CAM:FLEJADORA', 'DIM:FLEJADORA-2', 'DIM:HORNO-5', 'DIM:SELLADORA M1', 'EXT1:FUELLADORA 1', 'EXT1:SILO 3', 'IMP:IMP-2'].sort().join();
  check(await hechas() === conChequeo && nube.de('pmChecks').some(f => f.datos.record.board?.done?.['CAM:BC-1#2']), 'reiniciar el mes no borra la marca de la segunda BC-1');
  errores(e);
  await cerrar(e);
});

await caso('8) Pasar lo guardado a la lista única', async () => {
  const base = {
    machines: [], workOrders: [], pm: [], parts: [], cards: [], chassis: [], predictive: [], negligencia: [], history: [], keywords: ['x'], meal: { employees: [], historial: [], config: { numSemana: 1, nextId: 20 }, semanaActual: [] },
    events: [paro(1, { minutes: 60 }), paro(2, { machine: 'EXT-20', minutes: 120 }), paro(3, { machine: 'FLEJADORA', minutes: 30 }), paro(4, { machine: 'ELEVADOR H', minutes: 15 }), paro(5, { machine: 'BK-77', minutes: 45 })].map((x, i) => ({ ...x, _supabaseId: uuid(i + 1), _cloudUpdatedAt: T(1) })),
  };
  base.history.push([hoy, 'CORRECTIVO', 'FLEJADORA', 'paro 3', 't', 'r', '__cloudid:' + uuid(90), '__cloudts:' + T(1)]);
  const lista = [['Cam', 'BK-1', 2000], ['Dim', 'BM-2', 3900], ['Cam', 'BK-77', 10], ['Bsl', 'ELEVADOR H', 0], ['Cam', 'FLEJADORA', 0]].map(([area, code, dailyKg]) => ({ area, code, dailyKg }));
  const guardado = { SL_CMMS_DB_v2: JSON.stringify(base), SL_MACHINE_DB_CUSTOM: JSON.stringify(lista), SL_CMMS_STATE: JSON.stringify({ area: '__ALL__', period: 'day' }) };
  const nube = new Nube();
  base.events.forEach(x => { const { _supabaseId, _cloudUpdatedAt, ...r } = x; poner(nube, fila('events', r, _supabaseId)); });
  const e = await equipo(nube, { guardado });
  await e.ir('tarjetas');
  const d = await e.db();
  check(d.listaUnica === 1 && d.events.map(x => x.machine).join() === 'BM-2,EXT-20,FLEJADORA (sin precisar),ELEVADOR,BK-77', 'los 5 paros siguen: ' + d.events.map(x => x.machine).join());
  check(['BK-77', 'EXT-20', 'SILO 1'].every(c => d.machines.some(m => m.id === c)) && d.machines.find(m => m.id === 'BM-2').dailyTarget === 3900 && !d.machines.some(m => m.id === 'BM-3'), 'la lista personalizada se conserva y entran las nuevas');
  const avisos = await e.texto('mdbAvisos');
  check(avisos.includes(mes + '2.5 h4.5 hEXT-20 2.0 h') && /1 registro\(s\) de una FLEJADORA/.test(avisos), 'explica las horas: de 2.5 h a 4.5 h por EXT-20');
  await e.ir('semanaPlanta');
  check(/Paro total4\.5 h5 eventos/.test(await e.texto('spKpis')) && /0\.5 h en 1 paro de una FLEJADORA/.test(await e.texto('spFuera')) && /sin dato de kg, no entran: EXT-20/.test(await e.texto('spKpis')), 'Semana de la planta: 4.5 h, avisa de la flejadora y de los kg que faltan');
  await e.poner({ areaSelect: 'Cam' });
  check(/No suma en ningún área/.test(await e.texto('spFuera')), 'en un área dice que no suma ahí');
  await e.poner({ areaSelect: '__ALL__' });
  // Copia de antes, tal cual.
  await e.page.waitForFunction(() => /Bajar la copia de antes/.test(document.getElementById('mdbAvisos').textContent));
  const [bajada] = await Promise.all([e.page.waitForEvent('download'), e.page.evaluate(() => { window.bajarCopiaLista(); })]);
  const { readFile } = await import('node:fs/promises'), copia = JSON.parse(await readFile(await bajada.path(), 'utf8'));
  check(JSON.stringify(copia.db) === JSON.stringify(base) && copia.locales.SL_MACHINE_DB_CUSTOM === guardado.SL_MACHINE_DB_CUSTOM, 'la copia trae los datos como estaban');
  // Sincronizar no reescribe en la nube lo que solo cambió de nombre.
  await e.page.evaluate(() => localStorage.setItem('prueba-sesion', '1'));
  await e.abrir(); await quieto(e);
  check(nube.de('events').map(f => f.datos.record.machine).join() === base.events.map(x => x.machine).join() && (await e.db()).events.length === 5, 'en la nube los nombres viejos no se tocan');
  // La persona dice cuál era: cambia el paro y su historial.
  await e.ir('tarjetas');
  await e.page.evaluate(() => { const f = document.querySelector('#mdbAvisos [data-ruta]'); f.querySelector('select').value = 'FLEJADORA-2'; });
  await e.boton('Guardar', '#mdbAvisos');
  const f = await e.db();
  check(f.events.find(x => x.desc === 'paro 3').machine === 'FLEJADORA-2' && f.history[0][2] === 'FLEJADORA-2' && !/FLEJADORA que no se sabe/.test(await e.texto('mdbAvisos')), 'decir cuál era la pone en su lugar, con su historial');
  await e.boton('Entendido', '#mdbAvisos');
  await e.abrir();
  check(!/lista única/.test(await e.texto('mdbAvisos')) && (await e.db()).events.length === 5, 'solo se convierte y se explica una vez');
  errores(e);
  await cerrar(e);
  // Un respaldo de la 1.3.0 entra ya convertido, también al juntar.
  const g = await equipo(), viejo = JSON.stringify(base);
  const n = await g.ventana(viejo);
  await g.tocar('importarJuntar');
  await g.aviso('Respaldo juntado');
  const j = await g.db();
  check(n.events === '5/0/0' && j.events.some(x => x.machine === 'ELEVADOR') && j.listaUnica === 1 && j.machines.length === 103, 'juntar un respaldo viejo: ' + j.events.map(x => x.machine).sort().join());
  errores(g);
  await cerrar(g);
});

await caso('9) Si la conversión se corta o no cabe, los datos quedan como estaban', async () => {
  const db = JSON.stringify({ machines: [], workOrders: [], history: [], events: [paro(1, { machine: 'ELEVADOR H' })] });
  const e = await equipo();
  await e.page.evaluate(x => { localStorage.setItem('SL_CMMS_DB_v2', x); window.__fin = true; }, db);
  // Corte a la mitad: la señal y el diario quedaron puestos.
  await e.page.evaluate(x => new Promise((bien, mal) => {
    const r = indexedDB.open('chiaplast-statistics-restauracion', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('registros', { keyPath: 'id' });
    r.onerror = () => mal(r.error);
    r.onsuccess = () => {
      const tx = r.result.transaction('registros', 'readwrite'), s = tx.objectStore('registros');
      s.put({ id: 'diario', valor: { numero: 'corte', estado: 'aplicando', fecha: Date.now() } });
      s.put({ id: 'diario_datos', valor: { antes: [['SL_CMMS_DB_v2', x]], despues: [['SL_CMMS_DB_v2', '{}']] } });
      tx.oncomplete = () => { r.result.close(); localStorage.setItem('SL_RESTAURACION_EN_CURSO', '1'); localStorage.setItem('SL_CMMS_DB_v2', '{"ev'); bien(); };
    };
  }), db);
  await e.abrir();
  const d = await e.db();
  check(d.events.length === 1 && d.events[0].machine === 'ELEVADOR' && d.listaUnica === 1, 'corte a la mitad: al abrir se deshace y se vuelve a hacer completa');
  errores(e);
  await cerrar(e);
});

/** Nube como la dejaron dos equipos viejos: todo dos veces. */
function nubeSucia() {
  const nube = new Nube();
  let n = 5000;
  const pon = (c, r, t) => { const f = fila(c, r, uuid(n++), t); poner(nube, f); return f; };
  for (const t of [1, 2]) {
    ['BK-1', 'BK-2', 'BM-2', 'ELEVADOR H', 'FLEJADORA'].forEach(id => pon('machines', { id, name: id, status: 'Operando', dailyTarget: { 'BK-1': 2000, 'BK-2': 2000, 'BM-2': t === 1 ? 4000 : 4100 }[id] || 0 }, t));
    pon('meal.employees', { id: 20, nombre: t === 1 ? 'Persona Uno' : 'persona uno', grupo: 'A', activo: true, rol: 'R' + t, especialidad: 'General', estado: 'Disponible', vecesAsignado: 0 }, t);
    pon('config.crew', { personasTotal: t }, t);
    const p = paro('repetido', { machine: 'BK-1', minutes: 60, start: '08:00' });
    pon('events', p, t); pon('workOrders', { id: 'OT-IMP-' + t, date: p.date, machine: p.machine, fault: p.desc, downtime: 1, status: 'Cerrada', priority: 'Media', technician: 'x' }, t); pon('history', [p.date, p.type, p.machine, p.desc, 'x', 'Importado • Día'], t);
  }
  pon('events', paro('único', { minutes: 30 }), 1);
  return nube;
}
/** Ensaya, decide y pasa. */
async function limpiar(e, nube, { pasar = true } = {}) {
  await e.ir('tarjetas');
  await e.page.evaluate(() => { window.abrirLimpieza(); window.ensayarLimpieza(); });
  await e.page.waitForFunction(() => /Ensayo listo/.test(document.getElementById('limpieza').textContent));
  if (!pasar) return;
  await e.boton('Juntar los 1 que son iguales en todo, con hora', '#limpieza');
  await e.boton('4,100 kg por día', '#limpieza');
  await e.boton('Pasar a la tabla nueva', '#limpieza');
  await e.page.waitForFunction(() => /Listo:|no existe|No coincide|Incompleto|No se cambió nada\./.test(document.querySelector('#limpieza [role=status]')?.textContent || ''), null);
}

await caso('10) Limpiar duplicados: ensayo, dudosos y paso a la tabla nueva; los equipos cambian solos', async () => {
  const nube = nubeSucia(), a = await equipo(nube, { sesion: true }), atrasado = await equipo(nube, { sesion: true });
  await quieto(a); await quieto(atrasado);
  const foto = JSON.stringify([...nube.filas]);
  await limpiar(a, nube, { pasar: false });
  const t = await a.texto('limpieza');
  check(JSON.stringify([...nube.filas]) === foto, 'ensayar no cambia la nube');
  check(/Personas21/.test(t) && /Fallas y eventos33/.test(t) && new RegExp(mes + '2\\.5 h2\\.5 h0\\.0 h').test(t) && /Faltan 2 de 2/.test(t), 'dice cuántos hay, cuántos quedan y los 2 dudosos');
  const [reporte] = await Promise.all([a.page.waitForEvent('download'), a.boton('Bajar el reporte', '#limpieza')]);
  check(/limpieza_ensayo/.test(reporte.suggestedFilename()), 'el reporte se puede bajar');
  // Sin tabla nueva: no pasa nada.
  await a.boton('Juntar los 1 que son iguales en todo, con hora', '#limpieza');
  await a.boton('4,100 kg por día', '#limpieza');
  await a.boton('Pasar a la tabla nueva', '#limpieza');
  await a.page.waitForFunction(() => /todavía no existe/.test(document.getElementById('limpieza').textContent));
  check(JSON.stringify([...nube.filas]) === foto, 'sin la tabla nueva lo dice y no cambia nada');
  // El atrasado se queda sin red con cosas por subir.
  nube.sinSubida = true;
  await atrasado.evento('capturado sin red');
  await atrasado.page.evaluate(() => window.teamSetField('persona uno', 'rol', 'Cambiado sin red'));
  await espera(1500);
  nube.sinSubida = false;
  nube.soloLectura = true; nube.nuevas = new Map();
  nube.alEscribir = (_filas, tabla) => { if (tabla !== 'chiaplast_registros') throw new Error('nadie debe escribir en la tabla vieja'); };
  // Corte a la mitad del paso: no queda marcada como lista y se puede seguir.
  const escribir = nube.escribir;
  let envios = 0;
  nube.escribir = function (...x) { if (x[2] === 'chiaplast_registros' && ++envios === 1) { const filas = JSON.parse(x[0]); escribir.call(this, JSON.stringify(filas.slice(0, 40)), ...x.slice(1)); throw new Error('Failed to fetch'); } return escribir.apply(this, x); };
  await a.boton('Pasar a la tabla nueva', '#limpieza');
  await a.page.waitForFunction(() => /Failed to fetch/.test(document.getElementById('limpieza').textContent));
  check(nube.nuevas.size === 40 && !await guardar(a, 'SL_SUPABASE_TABLA_NUEVA_V1'), 'corte a la mitad: sigue con la tabla de hoy');
  await a.boton('Pasar a la tabla nueva', '#limpieza');
  await a.page.waitForFunction(() => /Listo:|coincide/.test(document.getElementById('limpieza').textContent));
  check(/registros comprobados en la tabla nueva/.test(await a.texto('limpieza')), 'al repetir termina: ' + (await a.texto('limpieza')).match(/Listo:[^.]*\./)?.[0]);
  const n = k => nube.nueva(k).length;
  check([n('meal.employees'), n('events'), n('workOrders'), n('history'), n('config.crew'), n('machines')].join() === '1,2,1,1,1,103', 'quedó uno de cada uno: ' + [n('meal.employees'), n('events'), n('workOrders'), n('history'), n('config.crew'), n('machines')].join());
  check(nube.nueva('catalogo').some(f => f.datos.record.code === 'BM-2' && f.datos.record.kg === 4100), 'los kg elegidos quedaron en la lista');
  check(JSON.stringify([...nube.filas]) === foto, 'la tabla de hoy quedó intacta');
  await quieto(a);
  const da = await a.db();
  check(!!await guardar(a, 'SL_SUPABASE_TABLA_NUEVA_V1') && da.events.length === 2 && da.meal.employees.length === 1 && da.workOrders.length === 1, 'este equipo ya la usa y no le quedan repetidos');
  // El atrasado vuelve: sube lo nuevo y enseña lo que choca.
  await quieto(atrasado);
  const dt = await atrasado.db();
  check(!!await guardar(atrasado, 'SL_SUPABASE_TABLA_NUEVA_V1') && dt.events.length === 3 && nube.nueva('events').length === 3 && dt.meal.employees.length === 1, 'el atrasado cambia solo y sube lo que tenía: ' + dt.events.map(x => x.desc).join());
  await atrasado.ir('tarjetas');
  await quieto(atrasado);
  const persona = () => nube.nueva('meal.employees')[0].datos.record.rol;
  check(persona() === 'Cambiado sin red', 'su cambio sin subir, más reciente, queda');
  check(nube.nuevas.size === new Set([...nube.nuevas.keys()]).size && [...nube.nuevas.values()].filter(f => f.de_antes?.length > 1).length > 3, 'de_antes sigue después de sincronizar');
  // Un equipo nuevo entra directo a la tabla nueva y ve lo mismo.
  const c = await equipo(nube, { sesion: true });
  await quieto(c); await quieto(a);
  const ver = async e => { const d = await e.db(); return [d.machines.length, d.meal.employees.length, d.events.length, d.machines.find(m => m.id === 'BM-2').dailyTarget].join(); };
  check(await ver(a) === await ver(c) && await ver(c) === await ver(atrasado), 'los 3 ven lo mismo: ' + await ver(c));
  nube.envios.length = 0;
  for (const e of [a, atrasado, c]) await quieto(e);
  check(nube.envios.length === 0, 'y ya nadie tiene nada que subir');
  errores(a, atrasado, c);
  await cerrar(a, atrasado, c);
});

await caso('11) Lo que choca se enseña y la persona decide', async () => {
  const nube = nubeSucia(), a = await equipo(nube, { sesion: true }), b = await equipo(nube, { sesion: true });
  await quieto(a); await quieto(b);
  // B cambia la copia vieja de la persona (la que no gana) sin poder subir.
  nube.sinSubida = true;
  await b.page.evaluate(() => window.teamSetField('Persona Uno', 'rol', 'De B'));
  await espera(1400);
  nube.sinSubida = false; nube.nuevas = new Map(); nube.soloLectura = true;
  await limpiar(a, nube);
  await quieto(b);
  await b.ir('tarjetas');
  const t = await b.texto('mdbAvisos');
  check(/1 registro\(s\) que este equipo no había subido chocan/.test(t) && /De B/.test(t) && /R2/.test(t), 'enseña las dos versiones');
  await b.boton('Dejar lo de la nube', '#mdbAvisos');
  await quieto(b); await quieto(a);
  check(nube.nueva('meal.employees')[0].datos.record.rol === 'R2' && (await a.db()).meal.employees[0].rol === 'R2' && !/chocan/.test(await b.texto('mdbAvisos')), 'queda la que eligió, en todos');
  errores(a, b);
  await cerrar(a, b);
});

await caso('12) Tabla cerrada sin tabla nueva: no se pierde nada y se dice', async () => {
  const nube = new Nube(), e = await equipo(nube, { sesion: true });
  await e.evento('antes'); await quieto(e);
  nube.soloLectura = true;
  await e.evento('después'); await quieto(e);
  check(/Error.*ya no recibe cambios.*Tus datos siguen guardados aquí.*Actualiza la app/.test(await estado(e)) && (await e.db()).events.length === 2, 'el mensaje: ' + await estado(e));
  nube.soloLectura = false;
  await quieto(e);
  check(nube.de('events').length === 2, 'al abrirla otra vez, sube');
  // La tabla nueva existe pero sin la marca: se sigue con la de hoy.
  nube.nuevas = new Map([[uuid(9), fila('events', paro('ajeno'), uuid(9))]]);
  await e.evento('tres'); await quieto(e);
  check(nube.de('events').length === 3 && nube.nuevas.size === 1 && !(await e.db()).events.some(x => x.desc === 'paro ajeno'), 'sin la marca de lista no se usa');
  errores(e);
  await cerrar(e);
});

await caso('13) Cerrar sesión', async () => {
  const nube = new Nube(), e = await equipo(nube, { sesion: true });
  await e.evento('uno');
  nube.sinSubida = true;
  await quieto(e);
  const tocar = () => e.page.evaluate(() => { document.getElementById('supabaseSignOut').click(); });
  await tocar();
  await e.page.waitForFunction(() => !localStorage.getItem('prueba-sesion'));
  const p = e.preguntas[e.preguntas.length - 1];
  check(/Falta por enviar/.test(p) && !/borrar/i.test(p) && !await e.page.evaluate(() => !!document.querySelector('#modal.open')) && (await e.db()).events.length === 1, 'con algo por enviar lo dice, no ofrece borrar y los datos siguen');
  nube.sinSubida = false;
  await e.page.evaluate(() => localStorage.setItem('prueba-sesion', '1'));
  await e.abrir(); await quieto(e);
  await tocar();
  await e.page.waitForFunction(() => document.querySelector('#modal.open #cierreBorrar'));
  await e.boton('Cancelar', '#modal');
  check(await guardar(e, 'prueba-sesion') === '1', 'cancelar no cierra nada');
  await tocar();
  await e.page.waitForFunction(() => document.querySelector('#modal.open #cierreBorrar'));
  const [respaldo] = await Promise.all([e.page.waitForEvent('download'), e.tocar('cierreBorrar')]);
  await e.page.waitForFunction(() => !localStorage.getItem('prueba-sesion') && typeof window.saveEvent === 'function' && !document.querySelector('#bootLoader[data-bloqueo]') && !/uno/.test(localStorage.getItem('SL_CMMS_DB_v2') || 'uno'));
  const { readFile } = await import('node:fs/promises');
  check(/respaldo/.test(respaldo.suggestedFilename()) && JSON.parse(await readFile(await respaldo.path(), 'utf8')).db.events.length === 1 && /¿Borrar los datos de este equipo\?/.test(e.preguntas.join()), 'sin nada por enviar: respaldo, pregunta clara y borra');
  check((await e.db()).events.length === 0 && nube.de('events').length === 1 && nube.de('events', true).length === 0, 'en el equipo no queda nada y la nube sigue igual');
  await e.page.evaluate(() => localStorage.setItem('prueba-sesion', '1'));
  await e.abrir(); await quieto(e);
  check((await e.db()).events.length === 1, 'al volver a entrar baja todo');
  errores(e);
  await cerrar(e);
});

// ---------- Defectos de la revisión ----------
/** Lo que hace otra ventana del mismo equipo: escribe en la memoria y el navegador avisa a esta. avisa: false = el aviso aún no llega. */
const otraVentana = (e, cambios, avisa = true) => e.page.evaluate(([c, a]) => {
  for (const [k, v] of Object.entries(c)) { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); }
  if (a) window.dispatchEvent(new StorageEvent('storage', { key: 'SL_CMMS_DB_v2', newValue: c.SL_CMMS_DB_v2 }));
}, [cambios, avisa]);
const memoria = e => e.page.evaluate(() => Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)])));
const cuenta = nube => ['meal.employees', 'events', 'workOrders', 'history', 'config.crew', 'machines'].map(k => nube.nueva(k).length).join();
const cerrada = nube => { nube.nuevas = new Map(); nube.soloLectura = true; };

await caso('14) Importar un respaldo de antes de la limpieza no regresa repetidos ni lo borrado', async () => {
  const nube = nubeSucia(), a = await equipo(nube, { sesion: true });
  await a.evento('se va a borrar'); await quieto(a);
  const viejo = await a.respaldo();
  const borrarHistorial = (e, d) => e.page.evaluate(x => window.historyDeleteRow(JSON.parse(localStorage.getItem('SL_CMMS_DB_v2')).history.findIndex(h => h[3] === x)), d);
  await a.evento('borrado antes de limpiar'); await quieto(a);
  const medio = await a.respaldo();
  await borrarHistorial(a, 'borrado antes de limpiar'); await quieto(a);
  cerrada(nube);
  await limpiar(a, nube); await quieto(a);
  await borrarHistorial(a, 'se va a borrar'); await quieto(a);
  const bien = cuenta(nube), historial = () => nube.nueva('history').map(f => f.datos.record[3]).sort().join();
  check(bien === '1,4,1,1,1,103', 'después de limpiar: ' + bien);
  for (const [modo, texto] of [['importarJuntar', viejo], ['importarIgual', viejo], ['importarJuntar', medio], ['importarIgual', medio]]) {
    await a.ventana(texto);
    if (modo === 'importarJuntar') check(/sale aquí como nuevo, pero al sincronizar se reconoce/.test(await a.texto('modalBody')), 'la ventana no promete como nuevo lo que no lo será');
    await a.tocar(modo);
    await a.aviso(modo === 'importarJuntar' ? 'Respaldo juntado' : 'Respaldo restaurado');
    await quieto(a); await quieto(a);
    const d = await a.db();
    check(cuenta(nube) === bien && historial() === 'paro repetido' && [d.meal.employees.length, d.events.length, d.workOrders.length, d.history.length].join() === '1,4,1,1', modo + ': nada se repite y lo borrado sigue borrado: ' + cuenta(nube) + ' · ' + historial());
  }
  check(a.preguntas.some(p => /lo que ya se borró ahí sigue borrado, salvo lo que se corrigió después de borrarse\./.test(p)), 'y la pregunta dice exactamente eso');
  check(!!await guardar(a, 'SL_SUPABASE_TABLA_NUEVA_V1'), 'el equipo vuelve a quedar en la tabla nueva');
  errores(a);
  await cerrar(a);
});

await caso('15) Otra ventana ya pasó a la tabla nueva: esta no sube otra vez lo de antes', async () => {
  const nube = nubeSucia(), a = await equipo(nube, { sesion: true }), b = await equipo(nube, { sesion: true });
  await quieto(a); await quieto(b);
  // c es la segunda ventana de b: la misma memoria.
  const c = await equipo(nube, { guardado: await memoria(b) });
  cerrada(nube);
  await limpiar(a, nube); await quieto(a); await quieto(c);
  const bien = cuenta(nube);
  await otraVentana(b, await memoria(c), false);
  await quieto(b); await quieto(b);
  const d = await b.db();
  check(cuenta(nube) === bien && [d.meal.employees.length, d.events.length, d.workOrders.length].join() === '1,2,1', 'sigue uno de cada uno: ' + cuenta(nube) + ' · ' + [d.meal.employees.length, d.events.length, d.workOrders.length].join());
  await b.evento('después'); await quieto(b);
  check(nube.nueva('events').length === 3, 'y lo que captura después sí sube');
  errores(a, b, c);
  await cerrar(a, b, c);
});

await caso('16) Pasar a la tabla nueva solo con la de hoy cerrada', async () => {
  const nube = nubeSucia(), a = await equipo(nube, { sesion: true });
  await quieto(a);
  nube.nuevas = new Map();
  const foto = JSON.stringify([...nube.filas]), estadoLimpieza = async () => (await a.texto('limpieza')).slice(0, 700);
  await limpiar(a, nube);
  check(/todavía acepta cambios\. Corre primero el archivo 2-cerrar-tabla-vieja\.sql/.test(await estadoLimpieza()) && !nube.nuevas.size && !a.preguntas.some(p => /¿Pasar\?/.test(p)), 'abierta: se detiene antes de preguntar y dice qué correr');
  check(JSON.stringify([...nube.filas]) === foto, 'y comprobarlo no cambió ni un dato ni una hora de la tabla de hoy');
  const probar = async () => { await a.boton('Pasar a la tabla nueva', '#limpieza'); await a.page.waitForFunction(() => !/Revisando|Pasando|Comprobando/.test(document.getElementById('limpieza').textContent)); };
  nube.cambiar = async () => { throw new Error('Failed to fetch'); };
  await probar();
  check(/No se pudo comprobar si la tabla de hoy ya está cerrada\. Se cortó la conexión\./.test(await estadoLimpieza()) && !nube.nuevas.size, 'sin red: se detiene y lo dice');
  nube.cambiar = async () => ({ error: { code: '57014', message: 'canceling statement' } });
  await probar();
  check(/No se pudo comprobar.*La nube respondió: canceling statement/.test(await estadoLimpieza()) && !nube.nuevas.size, 'otro error: también');
  delete nube.cambiar;
  nube.soloLectura = true;
  await probar();
  check(/registros comprobados en la tabla nueva/.test(await estadoLimpieza()) && JSON.stringify([...nube.filas]) === foto, 'cerrada: pasa');
  errores(a);
  await cerrar(a);
  // Tabla de hoy vacía y cerrada: se sabe igual, sin meterle nada.
  const sola = new Nube();
  cerrada(sola);
  const v = await equipo(sola, { sesion: true });
  await v.ir('tarjetas');
  await v.page.evaluate(() => { window.abrirLimpieza(); window.ensayarLimpieza(); });
  await v.page.waitForFunction(() => /Ensayo listo/.test(document.getElementById('limpieza').textContent));
  await v.boton('Pasar a la tabla nueva', '#limpieza');
  await v.page.waitForFunction(() => /Listo:|No se cambió nada/.test(document.querySelector('#limpieza [role=status]')?.textContent || '') && !/Ensayo/.test(document.querySelector('#limpieza [role=status]').textContent));
  check(/Listo:/.test(await v.texto('limpieza')) && sola.filas.size === 0, 'con la tabla de hoy vacía y cerrada también pasa');
  errores(v);
  await cerrar(v);
});

await caso('17) Lista editada con la 1.3.0: no se impone a los demás hasta confirmarla', async () => {
  const fabrica = async () => { const e = await equipo(); const l = (await e.db()).machines.map(m => ({ area: m.area, code: m.id, dailyKg: m.dailyTarget || 0 })); await cerrar(e); return l; };
  const base = JSON.stringify({ machines: [], workOrders: [], history: [], events: [] }), lista = await fabrica();
  const con = hacer => ({ guardado: { SL_CMMS_DB_v2: base, SL_MACHINE_DB_CUSTOM: JSON.stringify(hacer(lista.map(m => ({ ...m })))) }, sesion: true });
  const kg = (l, code, n) => { l.find(m => m.code === code).dailyKg = n; return l; };
  const nube = new Nube(), limpio = await equipo(nube, { sesion: true });
  await quieto(limpio);
  const a = await equipo(nube, con(l => kg(l, 'BK-1', 2100).filter(m => m.code !== 'BK-2').concat({ area: 'Cam', code: 'BK-9', dailyKg: 900 }))), b = await equipo(nube, con(l => kg(l, 'BK-1', 22000)));
  for (const e of [a, b, limpio, a, b]) await quieto(e);
  const ver = async (e, code) => { const m = (await e.db()).machines.find(x => x.id === code); return m ? m.dailyTarget : 'no'; };
  const todas = async e => [await ver(e, 'BK-1'), await ver(e, 'BK-2'), await ver(e, 'BK-9')].join();
  check(nube.de('catalogo').length === 0 && !nube.de('machines').some(f => f.datos.record.id === 'BK-9' || [2100, 22000].includes(f.datos.record.dailyTarget)), 'al convertir no sube nada de esas listas');
  check([await todas(a), await todas(b), await todas(limpio)].join(' ') === '2100,no,900 22000,2000,no 2000,2000,no', 'cada equipo sigue con la suya: ' + [await todas(a), await todas(b), await todas(limpio)].join(' '));
  await a.ir('tarjetas');
  const t = await a.texto('mdbSinConfirmar');
  check(/3 máquina\(s\) de este equipo no están igual/.test(t) && /BK-1Kg por día: 2,100 \(en la lista: 2,000\)/.test(t) && /BK-2Quitada/.test(t) && /BK-9Agregada en CAM, kg por día: 900/.test(t), 'el aviso dice qué difiere en cada una: ' + t.slice(0, 420));
  await a.abrir(); await quieto(a); await a.ir('tarjetas');
  check(/3 máquina/.test(await a.texto('mdbSinConfirmar')) && nube.de('catalogo').length === 0, 'sigue sin confirmar al cerrar y abrir');
  // La baja se descarta; el resto se comparte.
  await a.page.evaluate(() => { [...document.querySelector('#mdbSinConfirmar [data-maquina="CAM:BK-2"]').querySelectorAll('button')].find(x => x.textContent === 'La de la lista').click(); });
  await quieto(a);
  check(await todas(a) === '2100,2000,900' && nube.de('catalogo').length + nube.de('catalogo', true).length === 0, 'dejar la de la lista no manda nada a la nube');
  await a.boton('Confirmar y compartir las 2', '#mdbSinConfirmar');
  check(a.preguntas.some(p => /todos los equipos/.test(p) && /Se agregan o cambian: BK-1, BK-9\./.test(p)), 'antes de compartir pregunta con la lista');
  for (const e of [a, limpio, b]) await quieto(e);
  check(await todas(limpio) === '2100,2000,900' && !await a.texto('mdbSinConfirmar'), 'ya confirmadas llegan a los demás');
  // b tenía otros kg: se le pregunta, no gana el texto más largo ni el último.
  await b.ir('tarjetas');
  check(await todas(b) === '22000,2000,900' && /BK-1Kg por día: 22,000 \(en la nube: 2,100\)/.test(await b.texto('mdbSinConfirmar')) && /1 no coinciden con lo que ya hay en la nube/.test(await b.texto('mdbSinConfirmar')), 'kg distintos: se enseñan los dos y cada quien sigue con el suyo: ' + await todas(b));
  await b.boton('La de la nube', '#mdbSinConfirmar');
  for (const e of [b, a]) await quieto(e);
  check(await todas(b) === '2100,2000,900' && await todas(a) === '2100,2000,900' && !await b.texto('mdbSinConfirmar'), 'queda la que eligió');
  nube.envios.length = 0;
  for (const e of [a, b, limpio]) await quieto(e);
  check(nube.envios.length === 0, 'y nadie tiene nada más que subir');
  const c = await equipo(nube, con(l => kg(l, 'BK-3', 1)));
  await quieto(c);
  await c.page.evaluate(() => { document.getElementById('supabaseSignOut').click(); });
  await c.page.waitForFunction(() => !localStorage.getItem('prueba-sesion'));
  check(c.preguntas.some(p => /Falta por enviar: hay máquinas de este equipo que faltan de confirmar/.test(p)), 'con máquinas sin confirmar, cerrar sesión no ofrece borrar el equipo');
  errores(a, b, c, limpio);
  await cerrar(a, b, c, limpio);
});

await caso('18) Memoria llena al pasar de tabla: el choque no se pierde', async () => {
  const nube = nubeSucia(), a = await equipo(nube, { sesion: true }), b = await equipo(nube, { sesion: true });
  await quieto(a); await quieto(b);
  nube.sinSubida = true;
  await b.page.evaluate(() => window.teamSetField('Persona Uno', 'rol', 'De B'));
  await espera(1400);
  nube.sinSubida = false;
  // En la nube alguien la cambió todavía después: en b gana la de la nube y lo suyo solo queda en el choque.
  const tarde = new Date(Date.now() + 60000).toISOString(), p = nube.de('meal.employees').find(f => f.datos.record.nombre === 'persona uno');
  nube.filas.set(p.id, { ...p, actualizado_en: tarde, datos: { ...p.datos, record: { ...p.datos.record, rol: 'De la nube' }, clientUpdatedAt: tarde } });
  cerrada(nube);
  await limpiar(a, nube);
  const llenar = clave => b.page.evaluate(k => {
    if (!window.__guardar) { window.__guardar = Storage.prototype.setItem; Storage.prototype.setItem = function (x, v) { if (x === window.__sinLugar) throw new DOMException('lleno', 'QuotaExceededError'); return window.__guardar.call(this, x, v); }; }
    window.__sinLugar = k;
  }, clave);
  for (const clave of ['SL_CHOQUES_TABLA_NUEVA_V1', 'SL_CMMS_DB_v2']) {
    await llenar(clave); await quieto(b);
    check(/no cupo en este equipo\. Nada cambió/.test(await estado(b)) && !await guardar(b, 'SL_SUPABASE_TABLA_NUEVA_V1') && !await guardar(b, 'SL_CHOQUES_TABLA_NUEVA_V1') && (await b.db()).meal.employees.some(x => x.rol === 'De B'), 'sin lugar para ' + (clave === 'SL_CMMS_DB_v2' ? 'los datos' : 'el choque') + ': no cambia nada y lo dice');
  }
  await llenar(''); await quieto(b);
  await b.ir('tarjetas');
  const t = await b.texto('mdbAvisos');
  check(/1 registro\(s\) que este equipo no había subido chocan/.test(t) && /De B/.test(t) && /De la nube/.test(t), 'con lugar otra vez, el choque se enseña');
  errores(a, b);
  await cerrar(a, b);
});

await caso('19) Tablero del mes: dos equipos sin red suman sus marcas y lo quitado sigue quitado', async () => {
  const nube = new Nube(), a = await equipo(nube, { sesion: true }), b = await equipo(nube, { sesion: true });
  // Desde la etapa 4 cada marca es un registro. Tocar una hecha abre su detalle y ahí se quita.
  const marcar = async (e, ...ids) => { await e.ir('mtCalendar'); for (const id of ids) await e.page.evaluate(x => { document.querySelector(`#mtPmPlant [data-id="${x}"]`).click(); if (document.querySelector('#modal.open')) document.querySelector('#modal [data-quitar]').click(); }, id); await espera(5); };
  const hechas = async e => { await e.ir('mtCalendar'); return e.page.evaluate(() => [...document.querySelectorAll('#mtPmPlant .is-done')].map(x => x.dataset.id).sort().join()); };
  const enNube = () => nube.de('pmChecks').map(f => f.datos.record).filter(r => !r.baja).map(r => r.maquinaId).sort().join();
  const todos = async () => { for (const e of [a, b, a, b]) await quieto(e); return [await hechas(a), await hechas(b), enNube()].join(' | '); };
  await marcar(a, 'CAM:BK-1', 'CAM:BK-2');
  let r = await todos();
  check(r === Array(3).fill('CAM:BK-1,CAM:BK-2').join(' | '), 'punto de partida: ' + r);
  nube.sinSubida = true;
  await marcar(a, 'CAM:BK-3'); await marcar(b, 'DIM:BM-2'); await espera(1400);
  nube.sinSubida = false;
  r = await todos();
  check(r === Array(3).fill('CAM:BK-1,CAM:BK-2,CAM:BK-3,DIM:BM-2').join(' | '), 'las marcas de los dos: ' + r);
  // Ahora el orden contrario, y uno quita una que el otro todavía tiene.
  nube.sinSubida = true;
  await marcar(b, 'DIM:BM-3', 'CAM:BK-1'); await marcar(a, 'CAM:BK-5'); await espera(1400);
  nube.sinSubida = false;
  for (const e of [b, a]) await quieto(e);
  r = await todos();
  check(r === Array(3).fill('CAM:BK-2,CAM:BK-3,CAM:BK-5,DIM:BM-2,DIM:BM-3').join(' | '), 'la quitada no regresa: ' + r);
  await marcar(a, 'CAM:BK-1');
  r = await todos();
  check(/^CAM:BK-1,/.test(r) && new Set(r.split(' | ')).size === 1, 'se puede volver a marcar');
  nube.envios.length = 0;
  await todos();
  check(nube.envios.length === 0, 'y no se lo pasan uno al otro');
  // Deshacer el quitar la regresa en los dos.
  await marcar(a, 'CAM:BK-3'); await quieto(a); await quieto(b);
  await a.page.evaluate(() => window.undoLastChange());
  nube.sinSubida = true; await marcar(b, 'CAM:BK-8'); await espera(1400); nube.sinSubida = false;
  r = await todos();
  check(/CAM:BK-3/.test(r) && /CAM:BK-8/.test(r) && new Set(r.split(' | ')).size === 1, 'deshacer la quitada cuenta en los dos: ' + r);
  errores(a, b);
  await cerrar(a, b);
});

await caso('20) Borrar no le gana a lo que otro corrigió después', async () => {
  const nube = new Nube(), a = await equipo(nube, { sesion: true }), b = await equipo(nube, { sesion: true });
  for (const d of ['uno', 'dos', 'tres']) await a.evento(d);
  await quieto(a); await quieto(b);
  const lugar = async (e, d) => (await e.db()).history.findIndex(h => h[3] === d);
  const quitar = async (e, d) => e.page.evaluate(i => window.historyDeleteRow(i), await lugar(e, d)), corregir = async (e, d, x) => e.page.evaluate(([i, t]) => window.historyEditDesc(i, t), [await lugar(e, d), x]);
  const lista = async e => (await e.db()).history.map(h => h[3]).sort().join();
  nube.sinSubida = true;
  await corregir(b, 'dos', 'dos de b'); await espera(20);
  await quitar(a, 'uno'); await quitar(a, 'dos'); await espera(20);
  await corregir(b, 'uno', 'uno corregido'); await espera(1400);
  nube.sinSubida = false;
  for (const e of [a, b, a, b]) await quieto(e);
  check([await lista(a), await lista(b), nube.de('history').map(f => f.datos.record[3]).sort().join()].join(' ') === Array(3).fill('tres,uno corregido').join(' '), 'la corrección posterior se queda en todos; la anterior al borrado, no: ' + await lista(a) + ' · ' + await lista(b));
  // Un equipo con el reloj atrasado también puede borrar.
  await b.page.evaluate(() => localStorage.setItem('prueba-salto', String(-3600000)));
  await quitar(b, 'tres');
  for (const e of [b, a, b]) await quieto(e);
  check(await lista(a) === 'uno corregido' && await lista(b) === 'uno corregido', 'con el reloj atrasado, lo borrado sigue borrado: ' + await lista(a) + ' · ' + await lista(b));
  errores(a, b);
  await cerrar(a, b);
});

await caso('21) Dos ventanas abiertas: ninguna borra lo que guardó la otra', async () => {
  const nube = new Nube(), e = await equipo(nube);
  for (const d of ['uno', 'dos']) await e.evento(d);
  const c = await equipo(nube, { guardado: await memoria(e) }); // la otra ventana: la misma memoria
  await c.evento('de la otra');
  await c.page.evaluate(() => window.historyDeleteRow(JSON.parse(localStorage.getItem('SL_CMMS_DB_v2')).history.findIndex(h => h[3] === 'uno')));
  await otraVentana(e, await memoria(c));
  await e.evento('de esta');
  const d = await e.db(), eventos = d.events.map(x => x.desc).sort().join();
  check(eventos === 'de esta,de la otra,dos,uno' && d.history.map(h => h[3]).sort().join() === 'de esta,de la otra,dos', 'quedó lo de las dos: ' + eventos + ' · historial: ' + d.history.map(h => h[3]).sort().join());
  await espera(50);
  await e.page.evaluate(() => window.undoLastChange());
  check((await e.db()).events.map(x => x.desc).sort().join() === 'de la otra,dos,uno', 'Deshacer quita solo lo de esta ventana');
  await e.page.evaluate(() => localStorage.setItem('prueba-sesion', '1'));
  // Otra vez atrasada: al sincronizar tampoco regresa lo que la otra borró.
  const f = await equipo(nube, { guardado: await memoria(e) });
  await quieto(f); await quieto(e);
  await f.page.evaluate(() => localStorage.removeItem('prueba-sesion'));
  await f.page.evaluate(() => window.historyDeleteRow(JSON.parse(localStorage.getItem('SL_CMMS_DB_v2')).history.findIndex(h => h[3] === 'dos')));
  await otraVentana(e, { ...await memoria(f), 'prueba-sesion': '1' });
  await quieto(e); await quieto(e);
  check((await e.db()).history.map(h => h[3]).join() === 'de la otra' && nube.de('history').map(x => x.datos.record[3]).join() === 'de la otra', 'lo que borró la otra ventana queda borrado también en la nube: ' + nube.de('history').map(x => x.datos.record[3]).join());
  errores(e, c, f);
  await cerrar(e, c, f);
});

await terminar();
