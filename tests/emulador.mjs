// Prueba en un Android simulado (emulador): lo que un navegador de escritorio no puede comprobar.
// Uso: node tests/emulador.mjs statistics-prueba.apk   La corre .github/workflows/pruebas.yml.
import { readFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';

const apk = process.argv[2], P = 'com.chiaplast.gestion.prueba';
const espera = ms => new Promise(r => setTimeout(r, ms));
const adb = (...a) => execFileSync('adb', a, { maxBuffer: 1 << 28 }).toString().trim();
const intenta = (...a) => { const r = spawnSync('adb', a); return (r.stdout + '' + r.stderr).trim(); };
let n = 0; const ok = (c, m) => { if (!c) throw new Error('FALLA: ' + m); n++; console.log('ok   ' + m); };
const info = m => console.log('info ' + m);
const lee = () => { intenta('shell', 'uiautomator', 'dump', '/sdcard/v.xml'); return intenta('shell', 'cat', '/sdcard/v.xml'); };
/* El emulador a veces tapa todo con «Pixel Launcher isn't responding»: se cierra ese aviso, que es de la pantalla de inicio y no de la app. */
const pantalla = () => {
  let x = lee();
  for (let i = 0; i < 4 && /Launcher isn(&apos;|'|’)t responding/.test(x); i++) {
    const m = /text="(?:Close app|Wait)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(x);
    if (m) intenta('shell', 'input', 'tap', String((+m[1] + +m[3]) >> 1), String((+m[2] + +m[4]) >> 1));
    spawnSync('sleep', ['1.5']); x = lee();
  }
  return x;
};
const textos = x => [...x.matchAll(/text="([^"]+)"/g)].map(q => q[1]).slice(0, 25).join(' | ');
async function tocarTexto(re, veces = 6) {
  for (let i = 0; i < veces; i++) {
    const m = [...pantalla().matchAll(/<node [^>]*text="([^"]*)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/g)].find(q => re.test(q[1]));
    if (m) { adb('shell', 'input', 'tap', String((+m[2] + +m[4]) >> 1), String((+m[3] + +m[5]) >> 1)); return m[1]; }
    await espera(1200);
  }
  return null;
}
async function abrir() {
  adb('shell', 'am', 'start', '-W', '-n', P + '/com.chiaplast.gestion.MainActivity');
  for (let i = 0; i < 60; i++) {
    await espera(500);
    if (i === 16 || i === 36) { // la pantalla de inicio del emulador se traba («isn't responding») y no deja abrir nada
      intenta('shell', 'am', 'force-stop', 'com.google.android.apps.nexuslauncher'); await espera(1500);
      if (i === 36) intenta('shell', 'am', 'force-stop', P);
      adb('shell', 'am', 'start', '-n', P + '/com.chiaplast.gestion.MainActivity');
    }
    const pid = intenta('shell', 'pidof', P); if (!/^\d+$/.test(pid)) continue;
    intenta('forward', 'tcp:9334', 'localabstract:webview_devtools_remote_' + pid);
    try {
      const pag = (await (await fetch('http://127.0.0.1:9334/json')).json()).find(x => x.type === 'page' && /index\.html/.test(x.url));
      if (!pag) continue;
      const ws = new WebSocket(pag.webSocketDebuggerUrl); await new Promise((s, m) => { ws.onopen = s; ws.onerror = m; });
      let id = 0; const pend = new Map(); ws.onmessage = e => { const d = JSON.parse(e.data); if (pend.has(d.id)) { const [s, m] = pend.get(d.id); pend.delete(d.id); d.error ? m(new Error(d.error.message)) : s(d.result); } };
      ws.onclose = () => { pend.forEach(([, m]) => m(new Error('la conexión con la app se cerró'))); pend.clear(); };
      const mandar = (method, params) => new Promise((s, m) => { if (ws.readyState !== 1) return m(new Error('cerrada')); pend.set(++id, [s, m]); ws.send(JSON.stringify({ id, method, params })); });
      const ev = async expression => { const r = await mandar('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
      // Toque por el protocolo: cuenta como toque de la persona, que es lo que pide el selector de archivos.
      const tocar = async sel => { const c = await ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`); await espera(400); mandar('Input.synthesizeTapGesture', { x: Math.round(c[0]), y: Math.round(c[1]) }).catch(() => {}); };
      for (let k = 0; k < 60; k++) { if (await ev("typeof window.mtAddTask==='function'")) break; await espera(250); }
      await espera(1500); await ev('1');
      return { ev, tocar, cerrar: () => ws.close() };
    } catch (e) { info('reintento: ' + e.message); }
  }
  throw new Error('la app no abrió');
}
const DB = "JSON.parse(localStorage.getItem('SL_CMMS_DB_v2')||'{}')";
const descargas = () => intenta('shell', 'ls', '/sdcard/Download/Chiaplast/').split(/\s+/).filter(x => /respaldo.*json$/i.test(x));

try {
  intenta('shell', 'settings', 'put', 'global', 'hide_error_dialogs', '1');
  adb('install', apk); let a = await abrir();
  ok(await a.ev("document.getElementById('chiaplastAuthGate').hidden"), 'la versión de prueba abre sin cuenta');
  ok(/1\.\d+\.\d+-prueba/.test(await a.ev("document.getElementById('appVersion').textContent")), 'versión a la vista');
  await a.ev("document.querySelector('.nav button[data-view=\"mtKanban\"]').click();['Uno','Dos'].forEach(t=>{document.getElementById('mtTaskTitle').value=t;mtAddTask()});1");
  ok(await a.ev(DB + ".kanban.length") === 2, 'se guardan tareas');

  /* Preguntar antes de borrar */
  await a.ev(`setTimeout(()=>mtDeleteTask(${DB}.kanban.find(t=>t.title==='Uno').id),50);1`); await espera(2500);
  const x = pantalla(); ok(/¿Eliminar esta tarea\?/.test(x), 'Android enseña la pregunta de borrar: ' + textos(x));
  ok(!!await tocarTexto(/^(ok|aceptar)$/i), 'se puede contestar'); await espera(800);
  ok(await a.ev(DB + ".kanban.length") === 1, 'y al aceptar, borra');

  /* Respaldo a Descargas */
  await a.tocar('button[onclick="exportData()"]');
  for (let i = 0; i < 20 && !descargas().length; i++) await espera(500);
  const f = descargas()[0]; ok(!!f, 'el respaldo queda en Descargas/Chiaplast: ' + f);
  ok(JSON.parse(execFileSync('adb', ['exec-out', 'cat', '/sdcard/Download/Chiaplast/' + f], { maxBuffer: 1 << 28 }).toString()).db.kanban.length === 1, 'y está completo');

  /* Restaurar con el selector de Android */
  await a.ev("document.getElementById('mtTaskTitle').value='Tres';mtAddTask();1"); ok(await a.ev(DB + ".kanban.length") === 2, 'hay un cambio posterior');
  await a.tocar('button[title="Importar respaldo JSON"]'); await espera(5000);
  info('al frente: ' + textos(pantalla()));
  ok(!!await tocarTexto(/^Chiaplast_Statistics_respaldo/), 'abre el selector de Android y encuentra el respaldo'); await espera(4000);
  ok(await a.ev("document.getElementById('modal').classList.contains('open')&&document.getElementById('modalTitle').textContent") === 'Esto va a cambiar', 'enseña qué va a cambiar');
  await a.ev("setTimeout(()=>document.getElementById('importarIgual').click(),50);1"); await espera(2500);
  info('pregunta: ' + textos(pantalla()).slice(0, 700));
  ok(!!await tocarTexto(/^(ok|aceptar)$/i), 'pregunta antes de restaurar'); await espera(9000); a.cerrar();
  a = await abrir(); ok(await a.ev(DB + ".kanban.length") === 1, 'restaurado: queda lo del archivo');
  intenta('shell', `run-as ${P} kill -9 $(pidof ${P})`); a.cerrar(); await espera(800); a = await abrir(); ok(await a.ev(DB + ".kanban.length") === 1, 'cerrada a la fuerza justo después: sigue restaurado');

  /* Traer los preventivos de Informes con el selector de Android */
  adb('push', 'tests/datos/preventivos-ejemplo.json', '/sdcard/Download/Chiaplast/Preventivos-Informes-20270108-1800.json');
  const TRAE = JSON.parse(readFileSync('tests/datos/preventivos-ejemplo.json', 'utf8')).total, registros = DB + ".pmChecks.filter(r=>r.v===1).length", elegirPreventivos = async () => {
    await a.ev("document.querySelector('.nav button[data-view=\"mtPreventive\"]').click();1"); await espera(500);
    await a.tocar('#mtPreventive .pv-cabeza .btn'); await espera(5000);
    return !!await tocarTexto(/^Preventivos-Informes/);
  };
  ok(await elegirPreventivos(), 'el selector de Android encuentra el archivo de Informes'); await espera(4000);
  ok(await a.ev("document.getElementById('modalTitle').textContent") === 'Preventivos de Informes' && await a.ev(registros) === 0, 'enseña qué trae y todavía no guarda');
  await a.ev("document.getElementById('recibirGuardar').click();document.getElementById('recibirListo').click();1");
  const traidos = await a.ev(registros); ok(traidos === TRAE, 'quedan los ' + TRAE + ' registros: ' + traidos);
  ok(await elegirPreventivos(), 'se elige otra vez'); await espera(4000);
  ok(await a.ev("document.getElementById('recibirGuardar').disabled"), 'el mismo archivo no agrega nada');
  intenta('shell', `run-as ${P} kill -9 $(pidof ${P})`); a.cerrar(); await espera(800); a = await abrir(); ok(await a.ev(registros) === TRAE, 'cerrada a la fuerza: los preventivos siguen');

  /* Paros: pegar dos veces el mismo reporte, corregir uno y que siga tras cerrarla a la fuerza */
  const PAROS = ['1\tCORRECTIVO\tBM-3\tCambio de balero\t08:00\t09:00\t01:00', '2\tCORRECTIVO\tBM-3\tBanda rota\t10:00\t12:00\t02:00'].join('\n');
  const pegar = () => a.ev(`document.querySelector('.nav button[data-view="importar"]').click();document.getElementById('weeklyDate').value='2026-12-02';document.getElementById('weeklyPaste').value=${JSON.stringify(PAROS)};importWeeklyReport();1`);
  const minutos = () => a.ev(DB + ".events.reduce((s,e)=>s+Number(e.minutes||0),0)");
  await pegar(); ok(await minutos() === 180, 'el reporte pegado suma 3 h');
  await pegar(); ok(await minutos() === 180, 'pegado otra vez no cambia nada');
  await a.ev("document.querySelector('.nav button[data-view=\"historial\"]').click();window.dashPeriod='month';abrirParo(" + DB + ".events.find(e=>/Banda/.test(e.desc)).paro);1"); await espera(800);
  ok(await a.ev("document.getElementById('modal').classList.contains('open')&&/Banda rota/.test(document.getElementById('modalBody').innerHTML)"), 'el paro se abre para corregirlo');
  await a.ev("document.getElementById('pa_tiempo').value='30';document.getElementById('paGuardar').click();1"); await espera(600);
  ok(await minutos() === 90 && await a.ev(DB + ".workOrders.find(o=>/Banda/.test(o.fault)).downtime") === 0.5, 'corregido en el paro y en su orden');
  await espera(8000); // Android tarda unos segundos en pasar lo guardado al disco
  intenta('shell', `run-as ${P} kill -9 $(pidof ${P})`); a.cerrar(); await espera(800); a = await abrir(); ok(await minutos() === 90, 'cerrada a la fuerza: la corrección sigue');
  console.log('\n' + n + ' comprobaciones en Android OK'); process.exit(0);
} catch (e) {
  console.error(e); info('pantalla: ' + textos(pantalla()));
  console.log(intenta('shell', 'logcat', '-d', '-t', '6000').split('\n').filter(l => /chromium|ActivityTaskManager: START|AndroidRuntime|DEBUG|FATAL|Chiaplast/i.test(l)).slice(-60).map(l => 'info ' + l.slice(0, 260)).join('\n'));
  process.exit(1);
}
