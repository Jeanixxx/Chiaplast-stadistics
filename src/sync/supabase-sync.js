/** Módulo: sync/supabase-sync.js */
import { services } from '../core/services.js';

import { createClient } from '../vendor.js';

import { state } from '../core/state.js';

import { juntarOtraVentana, loadFinConfig, save, saveHooks, toast } from '../core/ui.js';

import { estaBloqueado } from '../core/bloqueo.js';

import { recuperacion } from '../core/recuperacion.js';

import { CERRABLES, alCambiarCerrados, cerrados, estaCerrado, huellaCerrados, usarCerrados, yaContesto } from '../core/cerrados.js';

import { anotarRecibido, cambiarIds } from '../core/deshacer.js';

import { CLAVE_CHOQUES, juntarChoques, pasarATablaNueva } from '../data/cambio-tabla.js';

import { abrirBase } from '../data/diario.js';

import { AJUSTES, COLECCIONES, asegurarIds, compararEnEspera, conMarcas, conRol, firma, ganaRemoto, horaDe, idAjuste, idDe, idRol, leer, leerFilaNube, poner, sinMarcas, sinRol } from '../data/registros.js';

import { CLAVE_TABLA, crearRespaldo } from '../data/respaldo.js';

import { filaDe, syncMachines } from '../domain/machines.js';

import { anotarQuitadas, enEspera, esTablero, filaParaTodos, juntarTableros, zonaDe } from '../domain/catalogo.js';

import { esRegistro, juntarRegistros } from '../domain/preventivos.js';

import { TIPO, limpiar, loQueSuena } from '../domain/pendientes.js';

import { anotarDeshechos, avanceDe, juntarBuzon, juntarPendientes, regresarAvance } from '../data/buzon.js';

import { idFijo } from '../domain/uuid.js';

import { VERSION } from '../core/version.js';

import { deRed, noExiste, pedir, sinPermiso } from './consultas.js';

import { ENVIOS, MARGEN, esCuentaDeTablet, leerPendientes, leerPreventivos, leerRecorridos, leerTablets, numerosDelBuzon } from './buzon.js';

import { leerNubeDePrueba, ponerNubeDePrueba } from './nube-prueba.js';


/* global __CHIAPLAST_PRUEBA__ */
// Compilación de prueba: abre sin cuenta y nunca se conecta a la nube de trabajo, ni trae escrita su dirección. Así se puede restaurar un
// respaldo real sin tocarla. Puede conectarse a una nube de prueba que escribe la persona (sync/nube-prueba.js).
const PRUEBA = typeof __CHIAPLAST_PRUEBA__ === 'boolean' && __CHIAPLAST_PRUEBA__;

let SUPABASE_URL = typeof __CHIAPLAST_PRUEBA__ === 'boolean' && __CHIAPLAST_PRUEBA__ ? '' : 'https://kxediwwncowzksycazdt.supabase.co';

const SUPABASE_PUBLISHABLE_KEY = typeof __CHIAPLAST_PRUEBA__ === 'boolean' && __CHIAPLAST_PRUEBA__ ? '' : 'sb_publishable_J-wKdhig_K5uHFlMqSzzfQ_8BOEVoKU';

const TABLA_VIEJA = 'chiaplast_reportes';

const TABLA_NUEVA = 'chiaplast_registros'; // se crea a mano con supabase/etapa-3/1-tabla-nueva.sql

/** Fila que dice que la tabla nueva ya está completa (la pone features/limpieza.js después de comprobarla). */
const MARCA = idFijo('marca', 'lista');

const tablaEnUso = () => { try { return localStorage.getItem(CLAVE_TABLA) ? TABLA_NUEVA : TABLA_VIEJA; } catch { return TABLA_VIEJA; } };

/** Lo que esta ventana tiene en memoria ya está reconocido en la tabla nueva. Otra ventana pudo pasar el equipo mientras esta seguía abierta. */
let memoriaNueva = tablaEnUso() === TABLA_NUEVA;

/** Registros por envío: con miles de filas uno solo puede pasarse del límite de la nube y no entrar nada. */
const LOTE = 500;

/** Lo que puede tardar en subir un pendiente: una tablet que pidió la lista mientras tanto todavía no lo vio. */
const MIENTRAS_SUBE = 10 * 1000;

// Almacén PRIVADO con los instaladores y statistics.json (versión más reciente). Lo publica la persona dueña del proyecto.
const VERSIONES = 'chiaplast-versiones';

const PENDING_DELETIONS_KEY = 'SL_SUPABASE_PENDING_DELETIONS_V1';

const TIMES_KEY = 'SL_SUPABASE_SINGLETON_TIMES_V1';

/** Registros que volvieron después de borrarse (Deshacer, o una persona dada de alta otra vez): id -> hora. */
const REVIVIDOS_KEY = 'SL_SUPABASE_REVIVIDOS_V1';

/** Hora de cada tablero mensual la última vez que este equipo y la nube tuvieron lo mismo: id -> hora. Dice si cambió aquí, allá o en los dos. */
const TABLEROS_KEY = 'SL_SUPABASE_TABLEROS_V1';

/**
 * Preventivos que cambiaron aquí desde la última vez que se subieron: identificador -> hora con la que los tiene la nube. El mismo
 * archivo de Informes llega a varios equipos con el mismo identificador; con esta hora se sabe si el de la nube es el de este equipo.
 * No se guarda: un preventivo solo se borra con Deshacer, y eso termina al cerrar la app.
 */
let horasEnNube = new Map();

/**
 * Tipos que no se pudieron reconocer al pasar a la tabla nueva porque la cuenta no los veía: se reconocen cuando entre una que sí. Un equipo que
 * pasó antes de la 1.8.0 no lo anotó: se revisan una vez todos los que se pueden cerrar.
 */
const SIN_RECONOCER_KEY = 'SL_SUPABASE_SIN_RECONOCER_V1';

/** Huella de una máquina que la persona todavía no confirma: no viaja ni cuenta como cambio. */
const EN_ESPERA = 'sin confirmar';

const conectar = (url, clave) => createClient(url, clave, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });

let supabase = createClient && !PRUEBA ? conectar(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY) : null;

let channel = null;

let busy = false;

let saveTimer = null;

let syncingRemote = false;

let lastSnapshot = null;

let horasBorrado = new Map(); // id -> hora de su marca de borrado, la última que se vio o se puso
let enviando = new Set(); // borrados que van en camino a la nube

let borradosNube = new Set(); // identificadores borrados que se vieron en la última lectura completa (los usa «Juntar»)

// Cambios guardados en este equipo contra los que ya confirmó la nube.
let cambios = 1;

let cambiosSubidos = 0;

const statusId = 'supabaseSyncStatus';

const COLLECTIONS = COLECCIONES.map(key => ({ key, get: () => leer(state.db, key), set: v => poner(state.db, key, v) }));

const SINGLETONS = [
    ...Object.entries(AJUSTES).map(([key, ruta]) => ({ key, get: () => leer(state.db, ruta), set: v => { poner(state.db, ruta, v); } })),
    { key: 'config.finanzas',
      get: () => { try { return JSON.parse(localStorage.getItem('SL_FIN_CONFIG') || 'null'); } catch { return null; } },
      // loadFinConfig pasa lo recibido a los campos; si no, el siguiente guardado escribiría los valores viejos encima.
      set: v => { try { localStorage.setItem('SL_FIN_CONFIG', JSON.stringify(v)); loadFinConfig(); } catch { return false; } } }
  ];

function status(message, kind = 'info') {
    const el = document.getElementById(statusId);
    if (el) { el.textContent = message; el.dataset.kind = kind; }
    const dock = document.getElementById('chiaplastSyncDock'), orb = document.getElementById('cpSyncOrb');
    if (!dock || !orb) return;
    const lower = String(message || '').toLowerCase();
    let state = kind;
    if (!navigator.onLine || /sin conexión|offline|desconectad/.test(lower)) state = 'offline';
    else if (kind === 'error' || /error|no se pudo|falló|fallo/.test(lower)) state = 'error';
    else if (/recibiendo|descargando|leyendo datos|consultando datos/.test(lower)) state = 'download';
    else if (/enviando|subiendo|guardando en supabase|publicando cambios/.test(lower)) state = 'upload';
    else if (/sincronizando|preparando sincronización|preparando conexión|validando credenciales/.test(lower)) state = 'sync';
    else if (/completada|conectado a cambios|sesión iniciada/.test(lower) || kind === 'ok') state = 'ok';
    else state = 'idle';
    orb.dataset.state = state; orb.title = message || 'Estado de sincronización';
    orb.setAttribute('aria-label', 'Estado de sincronización: ' + message);
    const labels = {upload:['Enviando','Subiendo cambios a la nube'],download:['Recibiendo','Actualizando desde la nube'],sync:['Sincronizando','Conectando con la nube'],offline:['Sin conexión','Se guarda en este equipo'],error:['Por atender','Toca para ver el detalle'],ok:['Sincronizado','Datos actualizados'],idle:['En espera','Listo para sincronizar']};
    const label = labels[state] || labels.idle;
    const title=document.getElementById('cpSyncTitle'), summary=document.getElementById('cpSyncSummary'), detail=document.getElementById('cpSyncDetailTitle');
    if(title) title.textContent=label[0]; if(summary) summary.textContent=label[1]; if(detail) detail.textContent=label[0];
    const authMessage=document.getElementById('cpAuthMessage'), gate=document.getElementById('chiaplastAuthGate');
    if(authMessage && gate && !gate.hidden){authMessage.textContent=message || 'Introduce tus credenciales.';authMessage.dataset.kind=kind==='error'?'error':kind==='ok'?'ok':'info';}
  }

function showAuth(session) {
    haySesion = !!session;
    const gate=document.getElementById('chiaplastAuthGate');
    if(gate) gate.hidden=!!session;
    document.body.dataset.authenticated=session?'true':'false';
    const detail=document.getElementById('cpSyncDetailTitle'), authMessage=document.getElementById('cpAuthMessage');
    if(detail && session) detail.textContent='Sesión activa';
    if(authMessage && session){authMessage.textContent='Acceso autorizado.';authMessage.dataset.kind='ok';}
  }

async function signIn(event) {
    if(event) event.preventDefault();
    if(!supabase) return status('No se pudo preparar la conexión con la nube. Revisa tu internet.','error');
    const email=document.getElementById('supabaseEmail').value.trim(), password=document.getElementById('supabasePassword').value;
    const button=document.getElementById('supabaseSignIn');
    if(!email || !password) return status('Escribe tu correo y contraseña.','error');
    if(button){button.disabled=true;button.textContent='Revisando…';}
    status('Validando credenciales…','sync');
    entrando=true;
    let data,error,deTablet;
    try{
      ({data,error}=await supabase.auth.signInWithPassword({email,password}));
      deTablet=!error && await rechazarTablet(data.session);
      if(!error && !deTablet) await preguntarCerrados(data.session); // antes de enseñar nada
    }finally{entrando=false;if(button){button.disabled=false;button.textContent='Entrar';}}
    if(error){status('No se pudo iniciar sesión. Verifica tus credenciales e inténtalo de nuevo.','error');console.warn('[Chiaplast Auth]',error.message);return;}
    if(deTablet) return;
    showAuth(data.session); status('Sesión iniciada. Preparando sincronización…','sync');
    await startRealtime(); await syncAll();
  }

let entrando = false; // se está revisando la cuenta que acaba de entrar

let cuentaRevisada = ''; // la cuenta con sesión ya se revisó: es de una persona

/**
 * La cuenta de una tablet solo puede dejar cosas en su buzón: aquí vería todo vacío. Resuelve a true si era de una tablet y ya se cerró
 * su sesión; a null si no se pudo preguntar. Se cierra solo en este equipo: la tablet sigue conectada.
 */
async function rechazarTablet(session) {
    if(!session || cuentaRevisada===session.user?.id) return false;
    const es=await esCuentaDeTablet(supabase);
    if(es===false) cuentaRevisada=session.user?.id;
    if(!es) return es===null ? null : false; // si la nube contestó otra cosa se sigue, y se pregunta otra vez en la siguiente vuelta
    await supabase.auth.signOut({scope:'local'});
    if(channel) await supabase.removeChannel(channel);
    channel=null; showAuth(null); dejarBuzon();
    const password=document.getElementById('supabasePassword'); if(password) password.value='';
    status('Esta cuenta es de una tablet. Entra con la tuya.','error');
    return true;
  }

const cuentaDe = session => nubeEnUso() + '|' + (session?.user?.id || '');

/** Qué no puede ver esta cuenta. Resuelve a la lista que contestó la nube ([] = ve todo), o a null si no se supo: entonces vale lo último que dijo. */
async function preguntarCerrados(session) {
    const { data, error, status: codigo } = await pedir(supabase.rpc('chiaplast_cerrado_para_mi'));
    const { data: hoy } = await supabase.auth.getSession();
    if (hoy?.session?.user?.id !== session?.user?.id) return null; // entró otra cuenta mientras contestaba
    usarCerrados(cuentaDe(session), Array.isArray(data) ? data : null);
    if (!error) return Array.isArray(data) ? data : null;
    // Una nube sin esa función no cierra nada. Si ya había contestado, es un tropiezo de la nube: vale lo que dijo.
    return (noExiste(error) || codigo === 404) && !yaContesto() ? [] : null;
  }

/** Resuelve a true si la sesión se cerró. */
async function signOut() {
    const {error}=await supabase.auth.signOut();
    if(error){ status('No se pudo cerrar sesión: '+error.message,'error'); return false; }
    if(channel) await supabase.removeChannel(channel);
    channel=null; cuentaRevisada=''; showAuth(null); dejarBuzon();
    const password=document.getElementById('supabasePassword'); if(password) password.value='';
    status('Sesión cerrada. Los datos locales se conservan.');
    return true;
  }

function installSyncDock() {
    const orb=document.getElementById('cpSyncOrb'), dock=document.getElementById('chiaplastSyncDock');
    const form=document.getElementById('cpLoginForm'), manual=document.getElementById('cpSyncManual'), logout=document.getElementById('supabaseSignOut');
    if(form) form.addEventListener('submit',signIn);
    if(manual) manual.addEventListener('click',syncAll);
    if(logout) logout.addEventListener('click',()=>services.pedirCierre(signOut));
    if(orb && dock){
      orb.addEventListener('click',()=>{const open=dock.dataset.open!=='true';dock.dataset.open=open?'true':'false';orb.setAttribute('aria-expanded',String(open));});
      document.addEventListener('click',event=>{if(!dock.contains(event.target)){dock.dataset.open='false';orb.setAttribute('aria-expanded','false');}});
      document.addEventListener('keydown',event=>{if(event.key==='Escape'){dock.dataset.open='false';orb.setAttribute('aria-expanded','false');}});
    }
    window.addEventListener('offline',()=>status('Sin conexión a internet. Los cambios se conservan localmente.','offline'));
    window.addEventListener('online',()=>{status('Conexión recuperada. Preparando sincronización…','sync');if(supabase)syncAll();});
  }

function readMeta(key) {
    try { return Object.assign({}, JSON.parse(localStorage.getItem(key) || '{}')); }
    catch { return {}; }
  }

// Horas de los ajustes recibidos de la nube que aún no quedan guardados en el equipo. Se anotan solo cuando save() termina bien:
// con la hora nueva y el valor viejo, la nube ya nunca ganaría (guardado que no cupo, o app cerrada tras una subida fallida).
let horasRecibidas = {};

function singletonTimestamp(key, value) {
    const times = readMeta(TIMES_KEY);
    if (value !== undefined) {
      times[key] = value || '';
      delete horasRecibidas[key];
      try { localStorage.setItem(TIMES_KEY, JSON.stringify(times)); } catch {}
    }
    return (key in horasRecibidas ? horasRecibidas[key] : times[key]) || '';
  }

function anotarHorasRecibidas() {
    if (!Object.keys(horasRecibidas).length) return;
    try { localStorage.setItem(TIMES_KEY, JSON.stringify({ ...readMeta(TIMES_KEY), ...horasRecibidas })); horasRecibidas = {}; } catch {}
  }

function findSingleton(key) { return SINGLETONS.find(item => item.key === key); }

function cleanRecord(row) {
    const out = sinMarcas(row);
    // These are dashboard/analysis outputs, not authoritative central records.
    if (!Array.isArray(out) && out.id && out.name && 'dailyTarget' in out) {
      delete out.runtime;
      delete out.cycles;
      delete out.availability;
      delete out.powerKwh;
      delete out.lastPowerOutage;
    }
    return out;
  }

function collectionEntries() {
    const out = [], espera = new Set((Array.isArray(state.db.catalogo) ? state.db.catalogo : []).filter(enEspera).map(c => c.id));
    COLLECTIONS.forEach(col => {
      const rows = col.get();
      if (!Array.isArray(rows) || estaCerrado(col.key)) return;
      rows.forEach(row => {
        if (!row || typeof row !== 'object') return;
        const id = idDe(row);
        if (!id) return;
        const falta = espera.size > 0 && espera.has(col.key === 'catalogo' ? row.id : col.key === 'machines' ? row.lista : null);
        out.push({ collection: col.key, id, row, record: cleanRecord(falta ? filaParaTodos(row) : col.key === 'meal.employees' ? sinRol(row) : row), updatedAt: horaDe(row), falta });
      });
    });
    SINGLETONS.forEach(item => {
      const value = item.get();
      if (value == null || estaCerrado(item.key)) return;
      out.push({ collection: item.key, id: idAjuste(item.key), row: null,
        record: cleanRecord(value), updatedAt: singletonTimestamp(item.key), singleton: true });
    });
    return out;
  }

const huella = item => (item.falta ? EN_ESPERA : item.singleton ? firma(item.collection, item.record) : JSON.stringify(item.record));

function snapshotNow() {
    const map = new Map();
    collectionEntries().forEach(item => map.set(item.collection + ':' + item.id, huella(item)));
    return map;
  }

const tipoDe = clave => clave.slice(0, clave.indexOf(':'));

/** Lo que se cerró no se tomó por borrado, ni lo que se abrió por nuevo: se compara con la nube con la hora que ya tenía. */
alCambiarCerrados(antes => {
  if (!lastSnapshot) return;
  [...lastSnapshot.keys()].forEach(clave => { if (estaCerrado(tipoDe(clave))) lastSnapshot.delete(clave); });
  snapshotNow().forEach((valor, clave) => { if (antes.has(tipoDe(clave))) lastSnapshot.set(clave, valor); });
}, true);

let borradosSinAnotar = null; // la lista no cupo: se vuelve a escribir en cuanto el guardado libere espacio

function getPendingDeletions() {
    if (borradosSinAnotar) return borradosSinAnotar;
    try { return JSON.parse(localStorage.getItem(PENDING_DELETIONS_KEY) || '[]'); }
    catch { return []; }
  }

function setPendingDeletions(items) {
    try { localStorage.setItem(PENDING_DELETIONS_KEY, JSON.stringify(items)); borradosSinAnotar = null; } catch { borradosSinAnotar = items; }
  }

const claveDe = item => item.collection + ':' + item.id;

/** Un registro que vuelve después de borrado no debe borrarse otra vez con la marca que dejó en la nube. */
function anotarRevividos(ids) {
    if (!ids.length) return;
    const r = readMeta(REVIVIDOS_KEY);
    ids.forEach(([id, hora]) => { r[id] = hora; });
    try { localStorage.setItem(REVIVIDOS_KEY, JSON.stringify(r)); } catch {}
  }

/** Horas que tenían los registros en lo último guardado: 'coleccion:id' -> hora. */
function horasGuardadas() {
    const horas = new Map();
    let antes = null;
    try { antes = JSON.parse(state._prevDbJson || 'null'); } catch {}
    if (antes) COLECCIONES.forEach(k => (Array.isArray(leer(antes, k)) ? leer(antes, k) : []).forEach(fila => horas.set(k + ':' + idDe(fila), horaDe(fila))));
    return horas;
  }

/** Nunca antes que lo que había: con el reloj atrasado, un cambio de hoy parecería más viejo que lo que corrige. */
const despuesDe = (ahora, ...horas) => new Date(Math.max(Date.parse(ahora), ...horas.map(h => (Date.parse(h || '') || 0) + 1))).toISOString();

function markLocalChanges() {
    if (syncingRemote || typeof state.db === 'undefined' || !state.db) return;
    asegurarIds(state.db);
    const current = collectionEntries();
    const now = new Date().toISOString();
    const pending = getPendingDeletions(), pendingKeys = new Set(pending.map(claveDe)), vuelven = [];
    // Un cambio de este equipo va después de lo que cambió, aunque su reloj vaya atrasado; lo que regresa, después de su marca de borrado.
    const marcas = new Map(pending.map(item => [item.id, item.deletedAt])), hora = item => despuesDe(now, horaDe(item.row), ...(lastSnapshot?.has(claveDe(item)) ? [] : [marcas.get(item.id), horasBorrado.get(item.id)]));
    current.forEach(item => {
      const previous = lastSnapshot?.get(claveDe(item));
      if (!lastSnapshot || item.falta || previous === huella(item)) return;
      if (esRegistro(item.record)) {
        if (previous && !horasEnNube.has(item.id)) horasEnNube.set(item.id, horaDe(item.row));
        item.row._propio = 1;
      }
      if (previous && esTablero(item.row)) anotarQuitadas(JSON.parse(previous), item.row);
      if (item.singleton) singletonTimestamp(item.collection, now);
      else if (Array.isArray(item.row)) item.row.splice(0, item.row.length, ...conMarcas(item.row, item.id, hora(item)));
      else item.row._cloudUpdatedAt = hora(item);
      // Las personas tienen identificador fijo: una que se dio de baja en otro equipo pudo dejar marca sin que este lo sepa.
      if (previous === undefined && (item.collection === 'meal.employees' || pendingKeys.has(claveDe(item)) || borradosNube.has(item.id) || enviando.has(item.id))) vuelven.push([item.id, horaDe(item.row)]);
    });
    if (lastSnapshot) {
      const currentKeys = new Set(current.map(claveDe));
      const quedan = pending.filter(item => !currentKeys.has(claveDe(item))); // volvió con Deshacer: ya no se borra
      let horas = null;
      const deshechos = [];
      lastSnapshot.forEach((antes, key) => {
        if (currentKeys.has(key) || pendingKeys.has(key) || antes === EN_ESPERA || estaCerrado(tipoDe(key))) return;
        const split = key.indexOf(':'), id = key.slice(split + 1), esPreventivo = key.startsWith('pmChecks:') && esRegistro(JSON.parse(antes));
        const revision = esPreventivo ? JSON.parse(antes).revision || 1 : 0;
        if (esPreventivo) deshechos.push([JSON.parse(antes).id, revision, now]);
        horas ||= horasGuardadas();
        quedan.push({ collection: key.slice(0, split), id, deletedAt: despuesDe(now, horas.get(key)), ...(esPreventivo ? { borra: horasEnNube.get(id) ?? horas.get(key) ?? '', revision } : {}) });
      });
      anotarDeshechos(state.db, deshechos); // el buzón de las tablets no los regresa solo
      setPendingDeletions(quedan);
      anotarRevividos(vuelven);
    }
    lastSnapshot = snapshotNow();
  }

/** Justificación de compras se guarda sola, sin pasar por save(): también cuenta como cambio de este equipo. */
function marcarAjuste() {
    const clave = 'config.finanzas:' + idAjuste('config.finanzas'), item = collectionEntries().find(x => claveDe(x) === clave);
    if (!lastSnapshot || !item || lastSnapshot.get(clave) === huella(item)) return;
    singletonTimestamp(item.collection, new Date().toISOString());
    lastSnapshot.set(clave, huella(item));
    cambios++;
    programarSync();
  }

function findCollection(key) { return COLLECTIONS.find(col => col.key === key); }

function removeLocalRecord(collection, id) {
    const singleton = findSingleton(collection);
    if (singleton) { if (singleton.set(null) !== false) horasRecibidas[collection] = ''; return; }
    const col = findCollection(collection);
    const rows = col?.get();
    if (!Array.isArray(rows)) return;
    col.set(rows.filter(row => idDe(row) !== id));
  }

function putLocalRecord(collection, id, record, timestamp) {
    const singleton = findSingleton(collection);
    if (singleton) {
      if (singleton.set(record) === false) return; // no cupo: sin la hora nueva, se vuelve a recibir en la siguiente vuelta
      horasRecibidas[collection] = timestamp || '';
      return;
    }
    const col = findCollection(collection);
    if (!col) return;
    let rows = col.get();
    if (!Array.isArray(rows)) rows = [];
    const index = rows.findIndex(row => idDe(row) === id), limpio = TIPO[collection] ? limpiar(record) : record;
    // Corregido va un instante después: así también les gana a los equipos que lo tienen como estaba.
    const replacement = conMarcas(limpio || {}, id, limpio === record ? timestamp : despuesDe(new Date(0).toISOString(), timestamp));
    if (rows[index]?._propio) replacement._propio = 1;
    const queda = collection === 'meal.employees' ? conRol(replacement, rows[index]) : replacement; // lo suyo de comidas llega aparte
    if (index >= 0) rows[index] = queda;
    else rows.push(queda);
    col.set(rows);
  }

function areaFor(machine) {
    const value = String(machine || '').toUpperCase().trim(), fila = filaDe(value);
    if (fila && zonaDe(fila.area)) return zonaDe(fila.area);
    if (/^(BK-|BNG-|BC-|IMP-|CAM)/.test(value)) return 'CAM';
    if (/^(BM-|BD-|SELLADORA|HORNO|DIM)/.test(value)) return 'DIM';
    if (/^(BW-|BN-|B-0|BSL-|ELEVADOR)/.test(value)) return 'BSL';
    if (/^(EXT-|ECB-|CRI-)/.test(value)) return value.indexOf('EXT-A') === 0 || value.indexOf('EXT-N') === 0 ? 'EXT2' : 'EXT1';
    return '';
  }

/**
 * remota: lo que la nube tenía de ese registro, como se leyó. rol: lo de comidas que la nube tiene dentro de esa persona y todavía no aparte: se
 * deja como está. subidoEn dice desde cuándo están en la nube los datos con los que suena un
 * pendiente: se compara con la hora en que cada tablet pidió la lista. Lo que viene de una tablet las demás lo ven desde que entró al buzón.
 */
function toCloudRow(item, remota, rol) {
    const record = rol ? { ...item.record, ...rol } : item.record;
    let machine = Array.isArray(record) ? '' : (record.machine || record.maquina || record.machineId || record.id || '');
    let date = Array.isArray(record) ? '' : String(record.date || record.fecha || record.date_created || '');
    if (Array.isArray(record)) {
      if (item.collection === 'pm') { machine = String(record[0] || ''); date = String(record[3] || ''); }
      else if (item.collection === 'parts') machine = String(record[4] || '');
      else if (item.collection === 'history') { date = String(record[0] || ''); machine = String(record[2] || ''); }
    }
    const updatedAt = item.updatedAt || new Date(0).toISOString(), antes = remota?.datos;
    const subidoEn = !TIPO[item.collection] ? {} : { subidoEn: antes?.record && loQueSuena(item.collection, antes.record) === loQueSuena(item.collection, record) ? antes.subidoEn || antes.clientUpdatedAt
      : deTabletEnEstaVuelta.has(item.id) ? updatedAt : despuesDe(new Date(Date.now() + MIENTRAS_SUBE).toISOString(), ...tablets.filas.flatMap(t => [t.visto_en, t.pendientes_en])) };
    return {
      id: item.id,
      // El esquema existente puede limitar tipo a falla/diario/mensual.
      // La colección real se conserva en datos.collection; diario funciona como sobre genérico.
      tipo: 'diario',
      fecha_reporte: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : new Date().toISOString().slice(0, 10),
      area: (Array.isArray(record) ? '' : (record.area || '')) || areaFor(machine),
      maquina: machine,
      datos: { _syncVersion: 1, collection: item.collection, record: record, deleted: false, clientUpdatedAt: updatedAt, ...subidoEn },
      actualizado_en: updatedAt
    };
  }

/** Lo recibido no es un cambio de este equipo: si la subida falla, el siguiente guardado no debe ponerle la hora de ahora. */
function noSonMios(recibidos) {
    if (!lastSnapshot || !recibidos.length) return;
    const foto = snapshotNow(), claves = recibidos.map(({ collection, id }) => collection + ':' + (findSingleton(collection) ? idAjuste(collection) : id));
    [...foto.keys(), ...lastSnapshot.keys()].forEach(key => { if (key.startsWith('machines:')) claves.push(key); });
    // Una persona que llega o se va trae o se lleva su fila de comidas.
    recibidos.forEach(({ collection, id }) => { const key = 'meal.rol:' + idRol(id); if (collection === 'meal.employees' && foto.has(key) !== lastSnapshot.has(key)) claves.push(key); });
    claves.forEach(key => { if (foto.has(key)) lastSnapshot.set(key, foto.get(key)); else lastSnapshot.delete(key); });
  }

/** Lo que se juntó de otra ventana: [{ ruta, id }]. */
const deOtraVentana = recibidos => noSonMios(recibidos.map(({ ruta, id }) => ({ collection: id ? ruta : Object.keys(AJUSTES).find(k => AJUSTES[k] === ruta) || ruta, id })));

/** ¿La nube ya tiene aparte lo de comidas de esa persona? Un borrado de antes no cuenta: a la persona la volvieron a dar de alta. */
const yaAparte = (persona, rol) => !!rol && !(rol.deleted && (Date.parse(rol.updatedAt) || 0) < (Date.parse(persona.updatedAt) || 0));

/**
 * Pone en este equipo lo más nuevo de la nube. Las máquinas no se reciben: salen de la lista (colección «catalogo»), y así
 * los repetidos que dejaron las versiones anteriores no aparecen ni se reenvían. conRoles: hay que tomar lo de comidas que sigue dentro de una persona.
 */
function mergeRemote(rows, conRoles) {
    let changed = false;
    const remoteById = new Map(), recibidos = [], revividos = readMeta(REVIVIDOS_KEY), subidos = readMeta(TABLEROS_KEY);
    const pendientes = new Map(getPendingDeletions().map(item => [item.id, item]));
    (rows || []).forEach(row => {
      const item = leerFilaNube(row);
      if (item && item.collection !== 'machines' && !estaCerrado(item.collection)) remoteById.set(item.id, item);
    });
    // Lo de comidas que una versión anterior dejó dentro de una persona cuenta como su fila aparte, si la nube no la tiene.
    if (conRoles) [...remoteById.values()].forEach(p => {
      const id = idRol(p.id);
      if (p.rol && !yaAparte(p, remoteById.get(id))) remoteById.set(id, { id, collection: 'meal.rol', record: p.rol, deleted: false, updatedAt: p.updatedAt });
    });
    const locales = new Map(COLLECTIONS.map(col => [col.key, new Map((Array.isArray(col.get()) ? col.get() : []).map(row => [idDe(row), row]))]));
    const poner1 = remote => {
      putLocalRecord(remote.collection, remote.id, remote.record, remote.updatedAt);
      recibidos.push(remote);
      changed = true;
    };
    const ms = t => Date.parse(t || '') || 0;
    const deRol = r => r.collection === 'meal.rol';
    [...remoteById.values()].sort((a, b) => deRol(a) - deRol(b)).forEach(remote => { // primero las personas
      const singleton = findSingleton(remote.collection);
      if (!locales.has(remote.collection) && !singleton) return;
      const local = singleton ? singleton.get() : deRol(remote) ? leer(state.db, 'meal.rol')?.find(f => idDe(f) === remote.id) : locales.get(remote.collection).get(remote.id);
      if (deRol(remote) && (remote.deleted || !local)) return; // se va con su persona, no sola
      const remoteTime = ms(remote.updatedAt), localTime = ms(singleton ? singletonTimestamp(remote.collection) : horaDe(local));
      if (remote.deleted) {
        if (local == null) return;
        // Un borrado no le gana a lo que se corrigió aquí después: el registro se queda y vuelve a subir. Tampoco a un preventivo que este
        // equipo trajo: el otro solo deshizo su propia importación.
        if (singleton ? remote.id !== idAjuste(remote.collection) || localTime >= remoteTime : enEspera(local) || localTime > remoteTime || (esRegistro(local) && local._propio) || (ms(revividos[remote.id]) >= remoteTime && revividos[remote.id])) return;
        removeLocalRecord(remote.collection, remote.id);
        recibidos.push(remote);
        changed = true;
        return;
      }
      if (local == null) {
        // Se borró aquí mientras se leía la nube: no regresa, salvo que otro equipo lo haya cambiado después. Un preventivo también
        // regresa si el de la nube no es el que este equipo subió: lo trajo alguien más.
        const borrado = pendientes.get(remote.id);
        if (!borrado || (borrado.borra === undefined ? ms(borrado.deletedAt) < remoteTime : ms(borrado.borra) !== remoteTime)) poner1(remote);
        return;
      }
      if (enEspera(local)) { // no gana ninguna: si dicen lo mismo queda la de la nube; si no, se enseñan las dos y la persona decide
        const antes = local._enNube;
        if (compararEnEspera(local, remote.record)) poner1(remote);
        else if (!antes || firma('catalogo', antes) !== firma('catalogo', remote.record)) { recibidos.push(remote); changed = true; }
        return;
      }
      if (esTablero(local) && esTablero(remote.record)) {
        const k = remote.collection, mio = cleanRecord(local), subido = subidos[remote.id];
        if (firma(k, mio) === firma(k, remote.record)) { if (horaDe(local) !== remote.updatedAt) poner1(remote); return; }
        // Cambió aquí y en otro equipo desde la última vez que se vieron: se suman las marcas de los dos.
        if (remote.updatedAt !== subido && (horaDe(local) !== subido || localTime > remoteTime)) {
          const junta = juntarTableros(mio, remote.record);
          if (firma(k, junta) === firma(k, remote.record)) poner1(remote);
          else if (firma(k, junta) !== firma(k, mio) || localTime <= remoteTime) poner1({ ...remote, record: junta, updatedAt: despuesDe(new Date().toISOString(), remote.updatedAt, horaDe(local)) });
          return;
        }
      }
      if (esRegistro(local) && esRegistro(remote.record)) { // manda la revisión, no cuál equipo guardó más tarde
        const k = remote.collection, mio = cleanRecord(local), junta = juntarRegistros(mio, remote.record);
        if (firma(k, mio) === firma(k, remote.record)) return;
        if (firma(k, junta) === firma(k, remote.record)) poner1(remote);
        else if (firma(k, junta) !== firma(k, mio) || localTime <= remoteTime) poner1({ ...remote, record: junta, updatedAt: despuesDe(new Date().toISOString(), remote.updatedAt, horaDe(local)) });
        return;
      }
      if (remoteTime > localTime || (remoteTime === localTime && firma(remote.collection, remote.record) !== firma(remote.collection, cleanRecord(local))
        && ganaRemoto(remote.collection, cleanRecord(local), remote.record))) poner1(remote);
    });
    if (recibidos.some(r => r.collection === 'catalogo')) syncMachines();
    noSonMios(recibidos);
    anotarRecibido(state.db, recibidos.flatMap(({ collection, id }) => (findSingleton(collection) ? [{ ruta: AJUSTES[collection] || collection, id: '' }] : [{ ruta: collection, id }, ...(collection === 'meal.employees' ? [{ ruta: 'meal.rol', id: idRol(id) }] : [])])));
    return { changed, remoteById };
  }

function tombstoneRow(item) {
    return {
      id: item.id,
      // Tombstone compatible con la restricción actual de tipo en Supabase.
      tipo: 'diario',
      fecha_reporte: new Date().toISOString().slice(0, 10),
      area: '',
      maquina: '',
      datos: { _syncVersion: 1, collection: item.collection, record: null, deleted: true, clientUpdatedAt: item.deletedAt || new Date().toISOString(), ...(item.revision ? { revision: item.revision } : {}) },
      actualizado_en: item.deletedAt || new Date().toISOString()
    };
  }

const COLUMNAS = 'id,tipo,fecha_reporte,area,maquina,datos,actualizado_en';

const PAGINA = 1000;

const porPaginas = {}; // tablas que ya no caben en una sola respuesta

const miles = n => Number(n).toLocaleString('es-MX');

/** La lectura no llegó completa. Nunca se sube nada después de esto: lo que no se leyó parecería que no existe. */
const incompleto = (leidas, total, motivo) => new Error('Incompleto, no se subió nada' + (leidas ? ' (llegaron ' + miles(leidas) + (total ? ' de ' + miles(total) : '') + ' registros)' : '') + '. ' + (motivo || 'Se vuelve a intentar con el siguiente cambio o con «Sincronizar ahora».'));

/** Un corte de red se explica solo; otro motivo (permisos, tabla) sí se dice. */
const motivoDe = error => (deRed(error) ? '' : 'La nube respondió: ' + error.message);

/**
 * Lee TODAS las filas de una tabla o lanza un error. La API entrega como máximo cierto número de filas por respuesta
 * (1000 de fábrica, se puede bajar) y no avisa: una fila sin leer parecería que no existe y se subiría encima la de este equipo.
 */
async function leerNube(tabla = tablaEnUso()) {
    const columnas = tabla === TABLA_NUEVA ? COLUMNAS + ',de_antes' : COLUMNAS;
    let primeras = [];
    if (!porPaginas[tabla]) {
      const { data, error, count } = await pedir(supabase.from(tabla).select(columnas, { count: 'exact' }));
      if (error) { console.warn('[Chiaplast Supabase]', error); throw incompleto(0, 0, motivoDe(error)); }
      if (Array.isArray(data) && data.length === count) return data;
      primeras = data || [];
      porPaginas[tabla] = true;
    }
    // Por identificador a partir del último leído: no se salta filas aunque el tope sea menor que PAGINA o entren otras a la mitad.
    const filas = new Map();
    let ultimo = null, esperadas = 0;
    for (;;) {
      let pagina = supabase.from(tabla).select(columnas, ultimo === null ? { count: 'exact' } : {});
      if (ultimo !== null) pagina = pagina.gt('id', ultimo);
      const { data, error, count } = await pedir(pagina.order('id', { ascending: true }).limit(PAGINA));
      if (error) { console.warn('[Chiaplast Supabase]', error); throw incompleto(filas.size, esperadas, motivoDe(error)); }
      if (ultimo === null) esperadas = count || 0;
      if (!data?.length) break;
      data.forEach(fila => {
        if (!fila.id || filas.has(fila.id)) throw incompleto(filas.size, esperadas, 'La nube repitió registros al leer.');
        filas.set(fila.id, fila);
      });
      ultimo = data[data.length - 1].id;
      if (esperadas > PAGINA) status('Recibiendo datos de la nube… ' + miles(filas.size) + ' de ' + miles(esperadas), 'download');
    }
    if (filas.size < esperadas) throw incompleto(filas.size, esperadas);
    // Un equipo nuevo guarda los registros en el orden en que llegan: se conserva el de antes, no el del identificador.
    const lugar = new Map(primeras.map((fila, i) => [fila.id, i]));
    const clave = fila => [lugar.get(fila.id) ?? Infinity, String(fila.actualizado_en || ''), String(fila.fecha_reporte || '')];
    return [...filas.values()].map(fila => [clave(fila), fila])
      .sort(([a], [b]) => { const i = a.findIndex((x, n) => x !== b[n]); return i < 0 ? 0 : a[i] < b[i] ? -1 : 1; })
      .map(([, fila]) => fila);
  }

/** Sube filas por tandas. Si una tanda falla, las anteriores ya están y las demás se vuelven a comparar en la siguiente vuelta. */
async function subir(tabla, filas, soloNuevas = false) {
    for (let i = 0; i < filas.length; i += LOTE) {
      if (filas.length > LOTE) status('Enviando cambios pendientes a la nube… ' + miles(i) + ' de ' + miles(filas.length), 'upload');
      const { error } = await supabase.from(tabla).upsert(filas.slice(i, i + LOTE), soloNuevas ? { onConflict: 'id', ignoreDuplicates: true } : { onConflict: 'id' });
      if (!error) continue;
      if (sinPermiso(error)) throw new Error('la nube ya no recibe cambios en la tabla que usa este equipo. Tus datos siguen guardados aquí y se envían después. Actualiza la app si hay una versión más nueva.');
      throw error;
    }
  }

/**
 * Tabla que toca usar. La nueva, solo si existe y tiene la marca de lista; la primera vez acomoda lo de este equipo.
 * Mientras no exista no se nota nada: la nube responde que no la conoce y se sigue con la de hoy. sabe: se sabe qué no ve esta cuenta.
 */
async function elegirTabla(sabe) {
    if (tablaEnUso() === TABLA_NUEVA) { // la pasó otra ventana: lo que esta tiene en memoria trae los identificadores de antes
      if (!memoriaNueva) await cambiarDeTabla(null, sabe);
      const faltan = sinReconocer().filter(k => !estaCerrado(k));
      if (faltan.length) await cambiarDeTabla(faltan);
      return TABLA_NUEVA;
    }
    const { data, error } = await pedir(supabase.from(TABLA_NUEVA).select('id,datos').eq('id', MARCA).limit(1));
    // Sin red no se sabe si ya está lista: no se usa la de hoy por si acaso.
    if (error && deRed(error)) throw incompleto(0, 0);
    if (error || !data?.some(fila => fila.id === MARCA && fila.datos?.lista)) return TABLA_VIEJA;
    await cambiarDeTabla(null, sabe);
    return TABLA_NUEVA;
  }

const sinReconocer = () => { try { return JSON.parse(localStorage.getItem(SIN_RECONOCER_KEY)) || CERRABLES; } catch { return CERRABLES; } };

/**
 * Una sola vez por equipo: reconoce sus registros en la tabla nueva y aparta lo que tenía sin subir y choca.
 * solo: los tipos que faltaron porque la cuenta de entonces no los veía.
 */
async function cambiarDeTabla(solo = null, sabe = true) {
    if (!sabe) throw incompleto(0, 0, 'No se pudo comprobar qué ve esta cuenta. Se vuelve a intentar.'); // lo que no se ve parecería que no está
    status('Pasando este equipo a la tabla nueva…', 'download');
    const vista = huellaCerrados(), toca = k => !estaCerrado(k) && (!solo || solo.includes(k));
    const nuevas = await leerNube(TABLA_NUEVA), viejas = await leerNube(TABLA_VIEJA);
    if (!solo) try { // copia de cómo estaba; si no se puede no pasa nada: la tabla vieja sigue completa en la nube
      await abrirBase(window.indexedDB, 20000).cambiar([], () => [['copia_tabla_nueva', crearRespaldo(state.db, localStorage, VERSION, cerrados())], ['copia_tabla_nueva_fecha', new Date().toISOString()]]);
    } catch (error) { console.warn('[Tabla nueva] Sin copia en el equipo:', error); }
    if (estaBloqueado()) throw new Error('se está restaurando un respaldo.');
    if (vista !== huellaCerrados()) { otraVuelta = true; throw incompleto(0, 0, 'Cambió la cuenta.'); }
    asegurarIds(state.db);
    juntarOtraVentana();
    const r = pasarATablaNueva({ db: state.db, nuevas: nuevas.filter(fila => fila.id !== MARCA), viejas, pendientes: getPendingDeletions(), toca, ahora: new Date().toISOString() });
    // Los choques primero: si no caben, no se cambia nada. Guardados después, un equipo lleno los perdería sin decirlo.
    const noCupo = 'no cupo en este equipo. Nada cambió.', choquesAntes = localStorage.getItem(CLAVE_CHOQUES);
    try { if (r.choques.length) localStorage.setItem(CLAVE_CHOQUES, JSON.stringify(juntarChoques(choquesAntes, r.choques))); } catch { throw new Error(noCupo); }
    syncingRemote = true;
    try {
      state.db = r.db;
      syncMachines();
      if (!save({ sola: true })) {
        try { if (choquesAntes === null) localStorage.removeItem(CLAVE_CHOQUES); else localStorage.setItem(CLAVE_CHOQUES, choquesAntes); } catch {}
        throw new Error(noCupo);
      }
      localStorage.setItem(SIN_RECONOCER_KEY, JSON.stringify(solo ? sinReconocer().filter(estaCerrado) : cerrados()));
      localStorage.setItem(CLAVE_TABLA, new Date().toISOString());
      setPendingDeletions(r.pendientes);
      memoriaNueva = true;
    } finally { syncingRemote = false; }
    cambiarIds(state.db, r.mapa);
    lastSnapshot = snapshotNow();
    escucharCambios();
    services.render();
    // Si hay un aviso a la vista (por ejemplo «Respaldo juntado»), el de la tabla nueva no lo tapa; los choques sí, porque piden algo.
    if (r.choques.length || !solo && !document.getElementById('toast')?.classList.contains('show')) toast(r.choques.length ? r.choques.length + ' registro(s) sin subir de este equipo chocan con la nube. Revísalos en Base de máquinas.' : 'Este equipo ya usa la tabla nueva de la nube', r.choques.length ? 'err' : undefined);
  }

let otraVuelta = false; // alguien pidió sincronizar mientras corría una vuelta

/** Resuelve a true solo si la vuelta terminó completa. */
async function syncAll() {
    await recuperacion.revisada; // si hay que rehacer una restauración, la página recarga antes de sincronizar
    if (busy) otraVuelta = true;
    if (!supabase || busy || estaBloqueado() || typeof state.db === 'undefined') return;
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) return status('No se pudo validar la sesión: ' + sessionError.message, 'error');
    if (!sessionData.session) return status('Inicia sesión para sincronizar.', 'error');
    const deTablet = await rechazarTablet(sessionData.session);
    if (deTablet) return;
    if (deTablet === null) return status('Error de sincronización: ' + incompleto(0, 0).message, 'error'); // sin saber de quién es la cuenta no se sube nada
    const sabe = await preguntarCerrados(sessionData.session) !== null || yaContesto();
    if (busy || estaBloqueado()) return;
    busy = true;
    otraVuelta = false;
    try {
      status('Recibiendo datos de la nube…', 'download');
      asegurarIds(state.db);
      const vista = huellaCerrados(), tabla = await elegirTabla(sabe), cambiosAlEmpezar = cambios, revividos = readMeta(REVIVIDOS_KEY);
      const rows = await leerNube(tabla), avance = avanceDe(state.db, nubeEnUso());
      const enBuzon = await leerPreventivos(supabase, avance.hasta), dePendientes = await leerPendientes(supabase, avance.pendientes);
      // Lo de comidas que sigue dentro de una persona se toma solo si de verdad no está aparte: a quien se lo cerraron tampoco le sale.
      const porId = new Map(rows.map(row => [row.id, row])), aparte = p => yaAparte(p, leerFilaNube(porId.get(idRol(p.id))));
      const dentro = rows.filter(row => row.datos?.collection === 'meal.employees').map(leerFilaNube).some(p => p?.rol && !aparte(p)), seVe = lista => !!lista && !lista.includes('meal.rol');
      const conRoles = dentro && !estaCerrado('meal.rol') && seVe(await preguntarCerrados(sessionData.session));
      if (estaBloqueado()) return; // se está restaurando un respaldo: la página va a recargar
      if (tabla !== tablaEnUso()) { otraVuelta = true; return; } // otra ventana pasó el equipo a la tabla nueva mientras esta leía
      if (vista !== huellaCerrados()) { otraVuelta = true; return; } // entró otra cuenta: lo leído no es lo que esta ve
      juntarOtraVentana();

      const habia = comoEstan(), traian = enviosDe(), merged = mergeRemote(rows, conRoles), llegaron = recibirBuzon(enBuzon, merged.remoteById, habia), cambiaron = recibirPendientes(dePendientes, avance.pendientes, merged.remoteById, traian);
      status('Enviando cambios pendientes a la nube…', 'upload');
      const todos = collectionEntries(), localEntries = todos.filter(item => !item.falta);
      // Un registro que sigue en este equipo (volvió con Deshacer, u otro equipo lo cambió después) ya no se borra de la nube.
      const vivos = new Set(todos.map(item => item.id));
      // Un borrado de algo que esta cuenta no ve espera en la lista: la nube lo ignoraría sin avisar.
      const pending = getPendingDeletions().filter(item => !estaCerrado(item.collection));
      const ocultos = new Set(cerrados().flatMap(k => [idAjuste(k), ...(findCollection(k)?.get() || []).map(idDe)]));
      // El borrado de un preventivo que la nube no tiene no se sube: le quitaría el suyo a un equipo que aún no lo ha subido.
      const sobra = item => vivos.has(item.id) || (tabla === TABLA_VIEJA && item.collection === 'machines') || (item.borra !== undefined && leerFilaNube(porId.get(item.id))?.deleted !== false);
      const pendingByKey = new Map(pending.filter(item => !sobra(item)).map(item => [claveDe(item), item]));
      enviando = new Set([...pendingByKey.values()].map(item => item.id));
      // En la tabla vieja no se agrega lo que ya está con el identificador de otro equipo: en las versiones anteriores saldría repetido.
      const leidas = tabla === TABLA_VIEJA ? rows.map(leerFilaNube).filter(r => r && !r.deleted) : [], hayMaquinas = leidas.some(r => r.collection === 'machines');
      const yaEsta = item => (item.collection === 'machines' ? hayMaquinas : !!item.singleton && leidas.some(r => r.collection === item.collection && firma(item.collection, r.record) === firma(item.collection, item.record)));
      const writes = [];
      const nuevos = [];

      localEntries.forEach(item => {
        const remoteRow = porId.get(item.id);
        const remote = remoteRow ? leerFilaNube(remoteRow) : null;
        const localTime = Date.parse(item.updatedAt || '') || 0, remoteTime = Date.parse(remote?.updatedAt || '') || 0;
        if (!remoteRow) {
          if (!yaEsta(item)) nuevos.push(toCloudRow(item));
          return;
        }
        if (item.collection === 'machines' && remote && localTime <= remoteTime) return;
        if (!remote || remote.deleted) {
          writes.push(toCloudRow(item, remoteRow));
          return;
        }
        const sameRecord = remote.collection === item.collection && firma(item.collection, remote.record) === firma(item.collection, item.record);
        if (remote.rol && aparte(remote)) { // ya está a salvo en su fila: se quita de la persona
          if (sameRecord) item.updatedAt = item.row._cloudUpdatedAt = despuesDe(item.updatedAt || new Date(0).toISOString(), remote.updatedAt); // un instante después, para que le gane a la que la trae
          if (sameRecord || localTime >= remoteTime) writes.push(toCloudRow(item, remoteRow));
          return;
        }
        if (!sameRecord && localTime >= remoteTime) writes.push(toCloudRow(item, remoteRow, remote.rol));
      });

      // La persona que quitó una cuenta que no ve comidas dejó lo suyo en la nube: se quita, para que no regrese si la dan de alta otra vez.
      merged.remoteById.forEach(p => {
        const rol = p.deleted && p.collection === 'meal.employees' && !vivos.has(p.id) ? merged.remoteById.get(idRol(p.id)) : null;
        if (rol && !rol.deleted) pendingByKey.set('meal.rol:' + rol.id, { collection: 'meal.rol', id: rol.id, deletedAt: despuesDe(p.updatedAt || new Date(0).toISOString(), rol.updatedAt) });
      });
      pendingByKey.forEach(item => writes.push(tombstoneRow(item)));
      await subir(tabla, writes);
      // Lo que no se vio en la nube solo se agrega: si mientras tanto apareció, se queda el de la nube y se compara en la siguiente vuelta.
      await subir(tabla, nuevos, true);
      // Si mientras tanto le quitaron el permiso, lo cerrado no entró y nadie avisó: se sabe desde ahora, y el borrado se queda en la lista. Igual si no se supo.
      const alFinal = writes.length + nuevos.length ? await preguntarCerrados(sessionData.session) : [];
      anotarSubidos([...rows, ...writes, ...nuevos]);
      if (conRoles && seVe(alFinal)) otraVuelta = true; // en la siguiente se quita de la persona
      try { localStorage.setItem(TABLEROS_KEY, JSON.stringify(Object.fromEntries(localEntries.filter(item => esTablero(item.record)).map(item => [item.id, item.updatedAt])))); } catch {}
      // Lo que se cambió mientras subía: la nube lo tiene con la hora con la que se acaba de comparar.
      const horaAhora = new Map((Array.isArray(state.db.pmChecks) ? state.db.pmChecks : []).map(fila => [idDe(fila), horaDe(fila)]));
      horasEnNube = new Map(localEntries.filter(item => esRegistro(item.record) && horaAhora.has(item.id) && horaAhora.get(item.id) !== item.updatedAt).map(item => [item.id, item.updatedAt]));
      borradosNube = new Set(rows.filter(row => row?.datos?.deleted).map(row => row.id));
      pendingByKey.forEach(item => borradosNube.add(item.id));
      horasBorrado = new Map([...rows.filter(row => row?.datos?.deleted).map(row => [row.id, leerFilaNube(row)?.updatedAt || '']), ...[...pendingByKey.values()].map(item => [item.id, item.deletedAt])]);
      // Solo se quitan los borrados que se atendieron: lo que se borró mientras subía sigue en la lista para la siguiente vuelta.
      const atendidos = new Set(pending.filter(item => !pendingByKey.has(claveDe(item)) || (alFinal && !alFinal.includes(item.collection))).map(item => claveDe(item) + item.deletedAt));
      if (pending.length) setPendingDeletions(getPendingDeletions().filter(item => !atendidos.has(claveDe(item) + item.deletedAt)));
      const siguen = readMeta(REVIVIDOS_KEY);
      Object.keys(revividos).forEach(id => { if (siguen[id] === revividos[id] && !ocultos.has(id)) delete siguen[id]; });
      try { if (Object.keys(revividos).length) localStorage.setItem(REVIVIDOS_KEY, JSON.stringify(siguen)); } catch {}

      syncingRemote = true;
      try {
        // Si no cabe, la memoria vuelve a lo guardado y lo recibido se baja otra vez en la siguiente vuelta.
        const guardado = save({ sola: true });
        if (merged.changed || llegaron.cambio || cambiaron.cambio) services.render();
        if (!guardado) throw new Error('no se guardó en este equipo lo que llegó de la nube.');
      } finally {
        syncingRemote = false;
      }
      cambiosSubidos = cambiosAlEmpezar;
      lastSnapshot = snapshotNow();
      status('Sincronización completada: ' + miles(localEntries.filter(item => item.collection !== 'meal.rol').length) + ' registros operativos compartidos.', 'ok');
      services.trasSincronizar();
      const avisos = [llegaron.cuantos && (llegaron.cuantos === 1 ? 'Llegó 1 preventivo de las tablets' : 'Llegaron ' + miles(llegaron.cuantos) + ' preventivos de las tablets'),
        cambiaron.cuantos && 'Las tablets cambiaron ' + miles(cambiaron.cuantos) + (cambiaron.cuantos === 1 ? ' pendiente' : ' pendientes')].filter(Boolean);
      if (avisos.length) toast(avisos.join('. '));
      revisarTablets(enBuzon.estado).catch(error => console.warn('[Tablets]', error));
      return true;
    } catch (err) {
      status('Error de sincronización: ' + (err?.message || String(err)), 'error');
      console.error('[Chiaplast Supabase]', err);
    } finally {
      busy = false;
      enviando = new Set();
      if (otraVuelta) { otraVuelta = false; programarSync(300); }
    }
  }

function programarSync(ms = 1200) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { if (supabase) syncAll(); }, ms);
  }

// ---------- Tablets de Informes: su buzón, si están vivas y sus recorridos ----------

/** Identificador de la nube en uso: el avance de lectura y lo guardado de una no sirven para otra. */
const nubeEnUso = () => (SUPABASE_URL ? idFijo('nube', SUPABASE_URL) : '');

const CADA_REVISION = 2 * 60 * 1000, SEMANA = 7 * 24 * 60 * 60 * 1000;

const SIN_TABLETS = { estado: 'cargando', filas: [], conPendientes: false, leido: 0 };

let tablets = SIN_TABLETS;

let deBuzon = { nuevos: 0, pendientesNuevos: 0, pendientesDanados: 0 };

const nadaVisto = () => ({ preventivo: new Set(), pendiente: new Set() });

let vistos = nadaVisto(); // números del buzón que ya se leyeron, del tramo que siempre se vuelve a leer

let deTabletEnEstaVuelta = new Set(); // pendientes que cambió un envío de tablet en la vuelta que corre

let subidos = new Map(); // pendientes que la nube tiene: identificador -> { en: desde cuándo, suena: con qué datos }

let canalBuzon = null;

let ultimaRevision = 0;

/** Cada preventivo de este equipo y qué revisión tiene: para saber cuáles llegaron en esta vuelta. */
const comoEstan = () => new Map((Array.isArray(state.db.pmChecks) ? state.db.pmChecks : []).filter(esRegistro).map(f => [f.id, (f.revision || 1) + '|' + (f.modificado || '')]));

/**
 * Pone en la base lo que las tablets dejaron en el buzón, junto con hasta dónde se leyó: el guardado de la vuelta lleva los dos o ninguno.
 * Es recibido, no un cambio de la persona: no se deshace. Sí sube a la tabla de siempre, para los equipos que no conocen el buzón.
 */
function recibirBuzon({ estado, filas, todo }, remotos, habia) {
    if (estado !== 'ok') return { cambio: false, cuantos: 0 };
    try {
      const nube = nubeEnUso(), borrados = new Map(getPendingDeletions().map(item => [item.id, { hora: item.deletedAt, revision: item.revision }])), horas = new Map();
      remotos.forEach(r => { horas.set(r.id, r.updatedAt); if (r.deleted) borrados.set(r.id, { hora: r.updatedAt, revision: r.revision }); });
      const checks = Array.isArray(state.db.pmChecks) ? state.db.pmChecks : [], r = juntarBuzon({ checks, buzon: avanceDe(state.db, nube), filas, todo, lista: state.LIVE_MACHINE_DB, borrados, horas });
      if (r.tocados.length) state.db.pmChecks = r.checks;
      state.db.buzon = r.buzon;
      const recibidos = r.tocados.map(id => ({ collection: 'pmChecks', id: idDe(r.checks.find(f => f?.id === id)) }));
      noSonMios(recibidos);
      anotarRecibido(state.db, recibidos.map(({ collection, id }) => ({ ruta: collection, id })));
      deBuzon = { ...deBuzon, nuevos: r.nuevos };
      vistos.preventivo = new Set(filas.map(f => Number(f.orden)).filter(n => n > r.buzon.hasta - MARGEN));
      // También cuenta lo que otro equipo leyó primero y llegó por la tabla de siempre en esta misma vuelta.
      const ahora = comoEstan(), vigentes = new Set((state.db.pmChecks || []).filter(f => esRegistro(f) && !f.baja).map(f => f.id));
      return { cambio: recibidos.length > 0, cuantos: r.ids.filter(id => vigentes.has(id) && ahora.get(id) !== habia.get(id)).length };
    } catch (error) { // un tropiezo aquí no detiene la sincronización de siempre
      console.error('[Tablets]', error);
      return { cambio: false, cuantos: 0 };
    }
  }

/** Último envío que trae cada pendiente de este equipo. */
const enviosDe = () => new Map(Object.keys(TIPO).flatMap(ruta => (Array.isArray(state.db[ruta]) ? state.db[ruta] : []).map(f => [idDe(f), Number(f.envio) || 0])));

/** Lo mismo con los pendientes: lo que las tablets pusieron, movieron, terminaron o eliminaron. hasta: el avance con el que se leyó. */
function recibirPendientes({ estado, filas }, hasta, remotos, traian) {
    deTabletEnEstaVuelta = new Set();
    if (estado !== 'ok') return { cambio: false, cuantos: 0 };
    try {
      const borrados = new Set(getPendingDeletions().map(item => item.id)), horas = new Map(), ahora = enviosDe();
      remotos.forEach(r => { horas.set(r.id, r.updatedAt); if (r.deleted) borrados.add(r.id); });
      // Uno que llegó de un equipo atrasado trae menos envíos de los que aquí ya estaban: si no caben en el tramo leído, en la siguiente vuelta se lee desde ahí.
      const atras = Math.min(Infinity, ...[...traian].filter(([id, n]) => ahora.has(id) && ahora.get(id) < n).map(([id]) => ahora.get(id)));
      const r = juntarPendientes({ kanban: state.db.kanban, reminders: state.db.reminders, filas, borrados, horas });
      if (r.tocados.length + r.quitados.length) Object.keys(TIPO).forEach(ruta => { state.db[ruta] = r[ruta]; });
      // Si mientras se leía alguien deshizo un borrado, su avance quedó más atrás: se respeta y se lee otra vez desde ahí.
      const avance = avanceDe(state.db, nubeEnUso()), regreso = avance.pendientes < hasta;
      state.db.buzon = { ...avance, pendientes: regreso ? avance.pendientes : r.hasta };
      if (regreso) otraVuelta = true;
      if (atras < hasta - MARGEN) { regresarAvance(state.db, atras); otraVuelta = true; }
      if (r.quitados.length) setPendingDeletions([...getPendingDeletions(), ...r.quitados.map(({ ruta, id, hora }) => ({ collection: ruta, id, deletedAt: hora }))]);
      const recibidos = [...r.tocados, ...r.quitados];
      noSonMios(recibidos.map(({ ruta, id }) => ({ collection: ruta, id })));
      anotarRecibido(state.db, recibidos);
      deTabletEnEstaVuelta = new Set(r.tocados.map(t => t.id));
      deBuzon = { ...deBuzon, pendientesNuevos: r.nuevos, pendientesDanados: r.danados.filter(f => Date.now() - Date.parse(f.recibido_en) < SEMANA).length };
      vistos.pendiente = new Set(filas.map(f => Number(f.orden)).filter(n => n > r.hasta - MARGEN));
      const quedan = enviosDe();
      return { cambio: recibidos.length > 0, cuantos: r.ids.filter(({ id }) => traian.get(id) !== quedan.get(id)).length };
    } catch (error) {
      console.error('[Tablets]', error);
      return { cambio: false, cuantos: 0 };
    }
  }

/** Desde cuándo tiene la nube cada pendiente tal como está. filas: las que se leyeron y, al final, las que se acaban de subir. */
function anotarSubidos(filas) {
    subidos = new Map(filas.filter(f => TIPO[f.datos?.collection] && f.datos.record && !f.datos.deleted)
      .map(f => [f.id, { en: Date.parse(f.datos.subidoEn || f.datos.clientUpdatedAt || '') || 0, suena: loQueSuena(f.datos.collection, f.datos.record) }]));
  }

/** Cómo van las tablets. estado: el de la lectura del buzón, si se acaba de hacer. */
async function revisarTablets(estado = 'ok') {
    ultimaRevision = Date.now();
    const r = estado === 'sinBuzon' ? { estado, filas: [], conPendientes: false } : await leerTablets(supabase);
    if (!haySesion) return;
    // Sin red se sigue viendo lo último que se supo, diciendo de cuándo es.
    tablets = r.estado === 'sinRed' && tablets.leido ? { ...tablets, estado: 'sinRed' } : { ...r, leido: r.estado === 'ok' ? Date.now() : 0 };
    if (r.estado === 'ok') escucharBuzon();
    services.pintarTablets();
  }

/** Aparte del canal de siempre: si esa nube no tiene el buzón en tiempo real, lo demás sigue avisando igual. */
function escucharBuzon() {
    if (canalBuzon) return;
    canalBuzon = supabase.channel('chiaplast-tablets')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: ENVIOS }, aviso => {
        if (aviso?.new?.clase === 'recorrido') services.pintarTablets(String(aviso.new.fecha || '')); else programarSync(700);
      })
      .subscribe();
  }

function dejarBuzon() {
    if (canalBuzon) supabase.removeChannel(canalBuzon);
    canalBuzon = null; vistos = nadaVisto(); tablets = SIN_TABLETS; subidos = new Map();
    services.pintarTablets();
  }

/** Cada 2 minutos con la app a la vista, y al volver a ella: si a esta cuenta le dieron o quitaron un permiso, una vuelta completa. */
async function revisarPermiso() {
    if (!supabase || !haySesion || busy || estaBloqueado() || document.hidden || !navigator.onLine) return;
    const antes = huellaCerrados(), { data } = await supabase.auth.getSession();
    if (data?.session) await preguntarCerrados(data.session);
    if (antes !== huellaCerrados()) syncAll();
  }

/** Cada 2 minutos con la app a la vista: cómo van las tablets y, si dejaron algo que no se ha leído, una vuelta completa. */
async function revisarBuzon() {
    if (!document.hidden) services.pintarLlegadas(); // pasa el tiempo aunque no haya red
    if (!supabase || !haySesion || busy || estaBloqueado() || document.hidden || !navigator.onLine || Date.now() - ultimaRevision < CADA_REVISION - 1000) return;
    if (!tablets.filas.length) return;
    await revisarTablets();
    const avance = avanceDe(state.db, nubeEnUso()), faltan = async (clase, hasta) => (await numerosDelBuzon(supabase, clase, hasta)).some(n => !vistos[clase].has(n));
    if (await faltan('preventivo', avance.hasta) || await faltan('pendiente', avance.pendientes)) syncAll();
  }

async function startRealtime() {
    if (!supabase || channel) return;
    channel = supabase.channel('chiaplast-operational-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: tablaEnUso() }, () => programarSync(700))
      .subscribe(state => {
        if (state === 'SUBSCRIBED') status('Conectado a cambios en tiempo real.', 'ok');
        else if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT') status('No se pudo mantener la conexión en tiempo real. Se reintentará al sincronizar.', 'error');
      });
  }

/** Cambió la tabla en uso: se escuchan los cambios de la nueva. */
async function escucharCambios() {
    if (!channel) return;
    const antes = channel;
    channel = null;
    try { await supabase.removeChannel(antes); } catch {}
    await startRealtime();
  }

let haySesion = false;

/** Lo usan el respaldo y el aviso de versión sin depender de este módulo. */
Object.assign(services, {
  estadoSync: () => ({ sinNube: !supabase && PRUEBA, sesion: haySesion, ocupada: busy, pendientes: haySesion && (cambios !== cambiosSubidos || getPendingDeletions().some(item => !estaCerrado(item.collection))) }),
  sincronizarAhora: () => syncAll(),
  borradosEnNube: () => borradosNube,
  nube: {
    TABLA_VIEJA, TABLA_NUEVA, MARCA,
    enUso: tablaEnUso,
    leer: leerNube,
    subir,
    fila: toCloudRow,
    marcarLista: datos => subir(TABLA_NUEVA, [{ id: MARCA, tipo: 'diario', fecha_reporte: new Date().toISOString().slice(0, 10), area: '', maquina: '',
      datos: { _syncVersion: 1, collection: 'marca', lista: true, ...datos, clientUpdatedAt: new Date().toISOString() }, actualizado_en: new Date().toISOString() }]),
    /** ¿Esta cuenta ve todos los tipos? null: no se pudo preguntar. */
    veTodo: async () => { const { data } = await supabase.auth.getSession(), lista = await preguntarCerrados(data?.session); return lista && !lista.length; },
    /**
     * ¿La tabla de hoy ya está cerrada (supabase/etapa-3/2-cerrar-tabla-vieja.sql)? Se pide cambiar un registro que no existe en ella:
     * la nube revisa el permiso igual y, si todavía lo da, no hay nada que cambie. Sirve también con la tabla vacía.
     * 'si', 'no', o el motivo por el que no se supo.
     */
    viejaCerrada: async () => {
      const { data } = await supabase.auth.getSession();
      if (!data?.session) return 'No hay sesión iniciada.'; // sin sesión también se niega el permiso, aunque siga abierta
      const { error } = await pedir(supabase.from(TABLA_VIEJA).update({ maquina: '' }).eq('id', MARCA));
      if (!error) return 'no';
      return sinPermiso(error) ? 'si' : motivoDe(error) || 'Se cortó la conexión.';
    },
    /** La tabla nueva: 'no' existe o no se pudo ver, 'vacia', 'aMedias' (tiene filas, sin marca) o 'lista'. */
    estadoNueva: async () => {
      const { data, error, count } = await pedir(supabase.from(TABLA_NUEVA).select('id,datos', { count: 'exact' }).order('id', { ascending: true }).limit(1));
      if (error || !data) return 'no';
      if (!count) return 'vacia';
      const marca = await pedir(supabase.from(TABLA_NUEVA).select('id,datos').eq('id', MARCA).limit(1));
      return marca.data?.some(fila => fila.datos?.lista) ? 'lista' : 'aMedias';
    },
  },
  leerVersionPublicada,
  enlaceInstalador,
  tablets: {
    estado: () => ({ ...tablets, ...deBuzon, ...(({ danados, omitidos }) => ({ danados, omitidos: omitidos.length }))(avanceDe(state.db, nubeEnUso())), estado: !supabase ? 'sinNube' : !haySesion ? 'sinSesion' : tablets.estado }),
    recorridos: async dia => (!supabase ? { estado: 'sinNube', filas: [] } : !haySesion ? { estado: 'sinSesion', filas: [] } : leerRecorridos(supabase, dia)),
    nube: nubeEnUso,
    subio: (ruta, fila) => { const s = subidos.get(idDe(fila)); return s && s.suena === loQueSuena(ruta, fila) ? s.en : 0; },
  },
});

/** Texto de statistics.json, o null si no hay sesión, archivo o red. */
async function leerVersionPublicada() {
    if (!supabase || !haySesion) return null;
    const { data, error } = await supabase.storage.from(VERSIONES).download('statistics.json');
    if (error || !data || data.size > 20000) return null;
    return await data.text();
  }

/** Enlace de 5 minutos para descargar un instalador del almacén privado. */
async function enlaceInstalador(archivo) {
    const { data, error } = await supabase.storage.from(VERSIONES).createSignedUrl(archivo, 300, { download: true });
    const url = data?.signedUrl || '';
    return !error && url.startsWith(SUPABASE_URL + '/') ? url : null;
  }

function installSaveHook() {
    if (installSaveHook.installed) return;
    installSaveHook.installed = true;
    // Antes y después de cada save(): marcar cambios locales y programar la sincronización.
    // Si no se pudo guardar, tampoco cuenta lo que se marcó: un borrado que no quedó en el equipo no debe llegar a la nube.
    let previo = null;
    saveHooks.before.push(() => {
      previo = syncingRemote ? null : { foto: lastSnapshot, claves: [PENDING_DELETIONS_KEY, TIMES_KEY, REVIVIDOS_KEY].map(k => [k, localStorage.getItem(k)]) };
      if (!syncingRemote) markLocalChanges();
    });
    saveHooks.ajuste.push(marcarAjuste);
    saveHooks.recibido.push(deOtraVentana);
    saveHooks.fail.push(() => {
      horasRecibidas = {};
      // La memoria ya volvió a lo último guardado. Finanzas no vive en la base: si tenía un cambio sin marcar, lo sigue teniendo.
      const antes = previo?.foto || lastSnapshot, finanzas = 'config.finanzas:' + idAjuste('config.finanzas');
      if (antes) {
        lastSnapshot = snapshotNow();
        if (antes.has(finanzas)) lastSnapshot.set(finanzas, antes.get(finanzas)); else lastSnapshot.delete(finanzas);
      }
      if (!previo) return;
      borradosSinAnotar = null;
      previo.claves.forEach(([k, valor]) => { try { if (valor === null) localStorage.removeItem(k); else localStorage.setItem(k, valor); } catch {} });
    });
    saveHooks.after.push(() => {
      anotarHorasRecibidas();
      if (borradosSinAnotar) setPendingDeletions(borradosSinAnotar);
      // save() también escribe ajustes sueltos (p. ej. SL_FIN_CONFIG): volver a marcar tras guardar.
      if (!syncingRemote) markLocalChanges();
      if (!syncingRemote) {
        cambios++;
        programarSync();
      }
    });
  }

  async function init() {
    installSyncDock();
    if (PRUEBA) {
      const suya = createClient ? leerNubeDePrueba() : null;
      if (suya) { SUPABASE_URL = suya.url; supabase = conectar(suya.url, suya.clave); }
      const v = document.getElementById('appVersion');
      if (v) v.textContent += '-prueba';
      ponerNubeDePrueba(suya, () => supabase.auth.signOut({ scope: 'local' }));
    }
    if (PRUEBA && !supabase) {
      usarCerrados(''); // sin nube nadie cierra nada
      asegurarIds(state.db);
      showAuth({});
      haySesion = false;
      ['cpSyncManual', 'supabaseSignOut'].forEach(id => { const b = document.getElementById(id); if (b) b.hidden = true; });
      status('Versión de prueba: los datos se quedan en este dispositivo y no van a la nube.');
      return;
    }
    if (!supabase) {
      showAuth(null);
      status('No se pudo preparar la conexión con la nube. Cierra la app y vuelve a abrirla.', 'error');
      return;
    }
    asegurarIds(state.db);
    state._prevDbJson = JSON.stringify(state.db); // volver a lo último guardado no debe quitar los identificadores recién puestos
    lastSnapshot = snapshotNow();
    installSaveHook();
    const { data, error } = await supabase.auth.getSession();
    if (error) status('No se pudo leer la sesión: ' + error.message, 'error');
    if (data?.session) usarCerrados(cuentaDe(data.session));
    showAuth(data?.session || null);
    supabase.auth.onAuthStateChange((_event, session) => {
      if (session && entrando) return; // signIn revisa primero de quién es la cuenta
      if (session) usarCerrados(cuentaDe(session));
      showAuth(session);
      if (session) {
        startRealtime();
        syncAll();
      } else {
        if (channel) supabase.removeChannel(channel);
        channel = null;
        dejarBuzon();
      }
    });
    setInterval(revisarBuzon, CADA_REVISION);
    document.addEventListener('visibilitychange', revisarBuzon);
    setInterval(revisarPermiso, CADA_REVISION);
    document.addEventListener('visibilitychange', revisarPermiso);
    window.addEventListener('focus', revisarPermiso);
    if (data?.session) {
      await startRealtime();
      await syncAll();
    } else {
      status(navigator.onLine ? 'Listo para entrar.' : 'Sin conexión a internet. Conéctate para iniciar sesión.', navigator.onLine ? 'info' : 'offline');
    }
  }

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else queueMicrotask(init); // tras evaluar todos los módulos (saveHooks de core/ui.js ya existe)

