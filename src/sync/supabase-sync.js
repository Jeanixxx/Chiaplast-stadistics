/** Módulo: sync/supabase-sync.js */
import { services } from '../core/services.js';

import { createClient } from '../vendor.js';

import { state } from '../core/state.js';

import { loadFinConfig, save, saveHooks, vaciarDeshacer } from '../core/ui.js';

import { estaBloqueado } from '../core/bloqueo.js';

import { recuperacion } from '../core/recuperacion.js';

import '../domain/machines.js';

import { sanearFila } from '../domain/saneo.js';


/* global __CHIAPLAST_PRUEBA__ */
// Compilación de prueba: abre sin cuenta y nunca se conecta. Así se puede restaurar un respaldo real sin tocar la nube de trabajo.
const PRUEBA = typeof __CHIAPLAST_PRUEBA__ === 'boolean' && __CHIAPLAST_PRUEBA__;

const SUPABASE_URL = typeof __CHIAPLAST_PRUEBA__ === 'boolean' && __CHIAPLAST_PRUEBA__ ? '' : 'https://kxediwwncowzksycazdt.supabase.co';

const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_J-wKdhig_K5uHFlMqSzzfQ_8BOEVoKU';

const TABLE = 'chiaplast_reportes';

// Almacén PRIVADO con los instaladores y statistics.json (versión más reciente). Lo publica la persona dueña del proyecto.
const VERSIONES = 'chiaplast-versiones';

const PENDING_DELETIONS_KEY = 'SL_SUPABASE_PENDING_DELETIONS_V1';

const TIMES_KEY = 'SL_SUPABASE_SINGLETON_TIMES_V1';

const supabase = createClient && !PRUEBA
    ? createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
      })
    : null;

let channel = null;

let busy = false;

let saveTimer = null;

let syncingRemote = false;

let lastSnapshot = null;

let borradosNube = new Set(); // identificadores borrados que se vieron en la última lectura completa (los usa «Juntar»)

// Cambios guardados en este equipo contra los que ya confirmó la nube.
let cambios = 1;

let cambiosSubidos = 0;

const statusId = 'supabaseSyncStatus';

const COLLECTIONS = [
    { key: 'events', type: 'falla', get: () => state.db.events, set: v => { state.db.events = v; } },
    { key: 'workOrders', type: 'orden_trabajo', get: () => state.db.workOrders, set: v => { state.db.workOrders = v; } },
    { key: 'pm', type: 'preventivo', get: () => state.db.pm, set: v => { state.db.pm = v; } },
    { key: 'machines', type: 'maquina', get: () => state.db.machines, set: v => { state.db.machines = v; } },
    { key: 'cards', type: 'tarjeta_maquina', get: () => state.db.cards, set: v => { state.db.cards = v; } },
    { key: 'chassis', type: 'chasis', get: () => state.db.chassis, set: v => { state.db.chassis = v; } },
    { key: 'parts', type: 'refaccion', get: () => state.db.parts, set: v => { state.db.parts = v; } },
    { key: 'negligencia', type: 'gestion_negligencia', get: () => state.db.negligencia, set: v => { state.db.negligencia = v; } },
    { key: 'history', type: 'historial', get: () => state.db.history, set: v => { state.db.history = v; } },
    // Herramientas operativas esenciales. Usan tipo diario para respetar la restricción existente de la tabla.
    { key: 'kanban', type: 'diario', get: () => state.db.kanban, set: v => { state.db.kanban = v; } },
    { key: 'reminders', type: 'diario', get: () => state.db.reminders, set: v => { state.db.reminders = v; } },
    { key: 'technicalNotes', type: 'diario', get: () => state.db.technicalNotes, set: v => { state.db.technicalNotes = v; } },
    { key: 'dailyChecks', type: 'diario', get: () => state.db.dailyChecks, set: v => { state.db.dailyChecks = v; } },
    { key: 'pmChecks', type: 'diario', get: () => state.db.pmChecks, set: v => { state.db.pmChecks = v; } },
    { key: 'meal.employees', type: 'personal', get: () => state.db.meal?.employees, set: v => { state.db.meal.employees = v; } },
    { key: 'meal.historial', type: 'historial_comidas', get: () => state.db.meal?.historial, set: v => { state.db.meal.historial = v; } },
    { key: 'meal.semanaActual', type: 'rol_comidas', get: () => state.db.meal?.semanaActual, set: v => { state.db.meal.semanaActual = v; } }
  ];

const SINGLETONS = [
    { key: 'config.keywords', type: 'configuracion', get: () => state.db.keywords, set: v => { state.db.keywords = v; } },
    { key: 'config.crew', type: 'configuracion', get: () => state.db.crew, set: v => { state.db.crew = v; } },
    { key: 'config.meal', type: 'configuracion', get: () => state.db.meal?.config, set: v => { if (!state.db.meal) state.db.meal = {}; state.db.meal.config = v; } },
    { key: 'config.finanzas', type: 'configuracion_financiera',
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
    const labels = {upload:['ENVIANDO DATOS','Subiendo cambios a la nube'],download:['RECIBIENDO DATOS','Actualizando desde la nube'],sync:['SINCRONIZANDO','Conectando con Supabase'],offline:['SIN CONEXIÓN','Cambios locales conservados'],error:['ATENCIÓN REQUERIDA','Revisa el detalle del estado'],ok:['SINCRONIZADO','Datos actualizados'],idle:['SISTEMA EN ESPERA','Listo para sincronizar']};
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
    if(!supabase) return status('No se pudo cargar Supabase. Comprueba tu conexión a internet.','error');
    const email=document.getElementById('supabaseEmail').value.trim(), password=document.getElementById('supabasePassword').value;
    const button=document.getElementById('supabaseSignIn');
    if(!email || !password) return status('Escribe tu correo y contraseña.','error');
    if(button){button.disabled=true;button.textContent='VALIDANDO CREDENCIALES…';}
    status('Validando credenciales…','sync');
    const {data,error}=await supabase.auth.signInWithPassword({email,password});
    if(button){button.disabled=false;button.innerHTML='ACCEDER AL SISTEMA <span aria-hidden="true">↗</span>';}
    if(error){status('No se pudo iniciar sesión. Verifica tus credenciales e inténtalo de nuevo.','error');console.warn('[Chiaplast Auth]',error.message);return;}
    showAuth(data.session); status('Sesión iniciada. Preparando sincronización…','sync');
    await startRealtime(); await syncAll();
  }

async function signOut() {
    const {error}=await supabase.auth.signOut();
    if(error) return status('No se pudo cerrar sesión: '+error.message,'error');
    if(channel) await supabase.removeChannel(channel);
    channel=null; showAuth(null);
    const password=document.getElementById('supabasePassword'); if(password) password.value='';
    status('Sesión cerrada. Los datos locales se conservan.');
  }

function installSyncDock() {
    const orb=document.getElementById('cpSyncOrb'), dock=document.getElementById('chiaplastSyncDock');
    const form=document.getElementById('cpLoginForm'), manual=document.getElementById('cpSyncManual'), logout=document.getElementById('supabaseSignOut');
    if(form) form.addEventListener('submit',signIn);
    if(manual) manual.addEventListener('click',syncAll);
    if(logout) logout.addEventListener('click',signOut);
    if(orb && dock){
      orb.addEventListener('click',()=>{const open=dock.dataset.open!=='true';dock.dataset.open=open?'true':'false';orb.setAttribute('aria-expanded',String(open));});
      document.addEventListener('click',event=>{if(!dock.contains(event.target)){dock.dataset.open='false';orb.setAttribute('aria-expanded','false');}});
      document.addEventListener('keydown',event=>{if(event.key==='Escape'){dock.dataset.open='false';orb.setAttribute('aria-expanded','false');}});
    }
    window.addEventListener('offline',()=>status('Sin conexión a internet. Los cambios se conservan localmente.','offline'));
    window.addEventListener('online',()=>{status('Conexión recuperada. Preparando sincronización…','sync');if(supabase)syncAll();});
  }

function uuid() {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const r = Math.random() * 16 | 0;
      return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
    });
  }

function isTuple(row) { return Array.isArray(row); }

function readMeta(key, fallback) {
    try { return Object.assign({}, JSON.parse(localStorage.getItem(key) || '{}')); }
    catch { return {}; }
  }

function singletonId(key) {
    const ids = readMeta('SL_SUPABASE_SINGLETON_IDS_V1');
    if (!ids[key]) {
      ids[key] = uuid();
      try { localStorage.setItem('SL_SUPABASE_SINGLETON_IDS_V1', JSON.stringify(ids)); } catch {}
    }
    return ids[key];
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

function tupleId(row) {
    const last = row[row.length - 1];
    const prior = row[row.length - 2];
    if (typeof last === 'string' && last.indexOf('__cloudid:') === 0) return last.slice(10);
    return typeof prior === 'string' && prior.indexOf('__cloudid:') === 0 ? prior.slice(10) : '';
  }

function tupleTime(row) {
    const item = row[row.length - 1];
    const prior = row[row.length - 2];
    return typeof item === 'string' && item.indexOf('__cloudts:') === 0 ? item.slice(10) :
      (typeof prior === 'string' && prior.indexOf('__cloudts:') === 0 ? prior.slice(10) : '');
  }

function setTupleMeta(row, id, timestamp) {
    const out = row.slice();
    while (out.length && typeof out[out.length - 1] === 'string' &&
      (out[out.length - 1].indexOf('__cloudid:') === 0 || out[out.length - 1].indexOf('__cloudts:') === 0)) out.pop();
    out.push('__cloudid:' + id, '__cloudts:' + timestamp);
    return out;
  }

function idOf(row) {
    if (isTuple(row)) return tupleId(row);
    return row && typeof row === 'object' ? (row._supabaseId || row._cloudId || '') : '';
  }

function timeOf(row) {
    if (isTuple(row)) return tupleTime(row);
    return row && typeof row === 'object' ? (row._cloudUpdatedAt || '') : '';
  }

function cleanRecord(row) {
    if (isTuple(row)) {
      const out = row.slice();
      while (out.length && typeof out[out.length - 1] === 'string' &&
        (out[out.length - 1].indexOf('__cloudid:') === 0 || out[out.length - 1].indexOf('__cloudts:') === 0)) out.pop();
      return out;
    }
    const out = Object.assign({}, row || {});
    delete out._supabaseId;
    delete out._cloudId;
    delete out._cloudUpdatedAt;
    // These are dashboard/analysis outputs, not authoritative central records.
    if (out && typeof out === 'object' && !Array.isArray(out) && out.id && out.name && 'dailyTarget' in out) {
      delete out.runtime;
      delete out.cycles;
      delete out.availability;
      delete out.powerKwh;
      delete out.lastPowerOutage;
    }
    return out;
  }

function ensureLocalIds() {
    if (typeof state.db === 'undefined' || !state.db) return;
    COLLECTIONS.forEach(col => {
      const rows = col.get();
      if (!Array.isArray(rows)) return;
      rows.forEach(row => {
        if (isTuple(row)) {
          if (!tupleId(row)) {
            const meta = setTupleMeta(row, uuid(), '');
            row.splice(0, row.length, ...meta);
          }
        } else if (row && typeof row === 'object') {
          if (!row._supabaseId) row._supabaseId = uuid();
        }
      });
    });
  }

function collectionEntries() {
    const out = [];
    COLLECTIONS.forEach(col => {
      const rows = col.get();
      if (!Array.isArray(rows)) return;
      rows.forEach(row => {
        if (!row || typeof row !== 'object') return;
        const id = idOf(row);
        if (!id) return;
        out.push({ collection: col.key, type: col.type, id, row, record: cleanRecord(row), updatedAt: timeOf(row) || '' });
      });
    });
    SINGLETONS.forEach(item => {
      const value = item.get();
      if (value == null) return;
      out.push({ collection: item.key, type: item.type, id: singletonId(item.key), row: null,
        record: cleanRecord(value), updatedAt: singletonTimestamp(item.key), singleton: true });
    });
    return out;
  }

function snapshotNow() {
    const map = new Map();
    collectionEntries().forEach(item => map.set(item.collection + ':' + item.id, JSON.stringify(item.record)));
    return map;
  }

let borradosSinAnotar = null; // la lista no cupo: se vuelve a escribir en cuanto el guardado libere espacio

function getPendingDeletions() {
    if (borradosSinAnotar) return borradosSinAnotar;
    try { return JSON.parse(localStorage.getItem(PENDING_DELETIONS_KEY) || '[]'); }
    catch { return []; }
  }

function setPendingDeletions(items) {
    try { localStorage.setItem(PENDING_DELETIONS_KEY, JSON.stringify(items)); borradosSinAnotar = null; } catch { borradosSinAnotar = items; }
  }

function markLocalChanges() {
    if (syncingRemote || typeof state.db === 'undefined' || !state.db) return;
    ensureLocalIds();
    const current = collectionEntries();
    const next = new Map();
    const now = new Date().toISOString();
    current.forEach(item => {
      const key = item.collection + ':' + item.id;
      const serialized = JSON.stringify(item.record);
      next.set(key, serialized);
      const previous = lastSnapshot?.get(key);
      if (lastSnapshot && previous !== serialized) {
        if (item.singleton) {
          singletonTimestamp(item.collection, now);
        } else if (isTuple(item.row)) {
          const tagged = setTupleMeta(item.row, item.id, now);
          item.row.splice(0, item.row.length, ...tagged);
        } else {
          item.row._cloudUpdatedAt = now;
        }
      }
    });
    if (lastSnapshot) {
      const currentKeys = new Set(current.map(item => item.collection + ':' + item.id));
      const pending = getPendingDeletions();
      const pendingKeys = new Set(pending.map(item => item.collection + ':' + item.id));
      lastSnapshot.forEach((_, key) => {
        if (currentKeys.has(key) || pendingKeys.has(key)) return;
        const split = key.indexOf(':');
        pending.push({ collection: key.slice(0, split), id: key.slice(split + 1), deletedAt: now });
        pendingKeys.add(key);
      });
      setPendingDeletions(pending);
    }
    lastSnapshot = snapshotNow();
  }

function findCollection(key) { return COLLECTIONS.find(col => col.key === key); }

function removeLocalRecord(collection, id) {
    const singleton = findSingleton(collection);
    if (singleton) { if (singleton.set(null) !== false) horasRecibidas[collection] = ''; return; }
    const col = findCollection(collection);
    if (!col) return;
    const rows = col.get();
    if (!Array.isArray(rows)) return;
    col.set(rows.filter(row => idOf(row) !== id));
  }

function putLocalRecord(collection, id, record, timestamp) {
    const singleton = findSingleton(collection);
    if (singleton) {
      if (singleton.set(record) === false) return; // no cupo: sin la hora nueva, se vuelve a recibir en la siguiente vuelta
      singletonId(collection);
      horasRecibidas[collection] = timestamp || '';
      return;
    }
    const col = findCollection(collection);
    if (!col) return;
    let rows = col.get();
    if (!Array.isArray(rows)) rows = [];
    const index = rows.findIndex(row => idOf(row) === id);
    let replacement;
    if (isTuple(record)) {
      replacement = setTupleMeta(record, id, timestamp || '');
    } else {
      replacement = Object.assign({}, record || {}, { _supabaseId: id, _cloudUpdatedAt: timestamp || '' });
      if (collection === 'machines') {
        const existing = index >= 0 ? rows[index] : null;
        replacement.runtime = existing?.runtime ?? 0;
        replacement.cycles = existing?.cycles ?? 0;
        replacement.availability = existing?.availability ?? 100;
        replacement.powerKwh = existing?.powerKwh ?? 0;
        replacement.lastPowerOutage = existing?.lastPowerOutage ?? '—';
      }
    }
    if (index >= 0) rows[index] = replacement;
    else rows.push(replacement);
    col.set(rows);
  }

function areaFor(machine) {
    const value = String(machine || '').toUpperCase().trim();
    if (/^(BK-|BNG-|BC-|IMP-|CAM)/.test(value)) return 'CAM';
    if (/^(BM-|BD-|SELLADORA|HORNO M|DIM)/.test(value)) return 'DIM';
    if (/^(BW-|BN-|B-0|BSL-|ELEVADOR H)/.test(value)) return 'BSL';
    if (/^(EXT-|ECB-|CRI-)/.test(value)) return value.indexOf('EXT-A') === 0 || value.indexOf('EXT-N') === 0 ? 'EXT2' : 'EXT1';
    return '';
  }

function toCloudRow(item) {
    const record = item.record;
    let machine = isTuple(record) ? '' : (record.machine || record.maquina || record.machineId || record.id || '');
    let date = isTuple(record) ? '' : String(record.date || record.fecha || record.date_created || '');
    if (isTuple(record)) {
      if (item.collection === 'pm') { machine = String(record[0] || ''); date = String(record[3] || ''); }
      else if (item.collection === 'parts') machine = String(record[4] || '');
      else if (item.collection === 'history') { date = String(record[0] || ''); machine = String(record[2] || ''); }
    }
    const updatedAt = item.updatedAt || new Date(0).toISOString();
    return {
      id: item.id,
      // El esquema existente puede limitar tipo a falla/diario/mensual.
      // La colección real se conserva en datos.collection; diario funciona como sobre genérico.
      tipo: 'diario',
      fecha_reporte: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : new Date().toISOString().slice(0, 10),
      area: (isTuple(record) ? '' : (record.area || '')) || areaFor(machine),
      maquina: machine,
      datos: { _syncVersion: 1, collection: item.collection, record: record, deleted: false, clientUpdatedAt: updatedAt },
      actualizado_en: updatedAt
    };
  }

function decodeRemote(row) {
    const data = row?.datos;
    if (data && data._syncVersion === 1 && data.collection && data.deleted) {
      return { id: row.id, collection: data.collection, deleted: true, updatedAt: data.clientUpdatedAt || row.actualizado_en || '' };
    }
    if (data && data._syncVersion === 1 && data.collection && Object.prototype.hasOwnProperty.call(data, 'record')) {
      return { id: row.id, collection: data.collection, record: sanearFila(data.collection, data.record), deleted: false,
        updatedAt: data.clientUpdatedAt || row.actualizado_en || '' };
    }
    // Backward compatibility with the first version, which stored events directly in datos.
    if (row?.tipo === 'falla' && data && typeof data === 'object') {
      const legacy = Object.assign({}, data, { _supabaseId: row.id });
      return { id: row.id, collection: 'events', record: sanearFila('events', cleanRecord(legacy)), deleted: false,
        updatedAt: row.actualizado_en || '' };
    }
    return null;
  }

function mergeRemote(rows) {
    let changed = false;
    const remoteById = new Map(), recibidos = [];
    (rows || []).forEach(row => {
      const item = decodeRemote(row);
      if (item) remoteById.set(item.id, item);
    });
    remoteById.forEach(remote => {
      if (remote.deleted) {
        removeLocalRecord(remote.collection, remote.id);
        recibidos.push(remote);
        changed = true;
        return;
      }
      const col = findCollection(remote.collection);
      const singleton = findSingleton(remote.collection);
      if (!col && !singleton) return;
      const localRows = col ? (col.get() || []) : [];
      const local = singleton ? singleton.get() : localRows.find(row => idOf(row) === remote.id);
      if (local == null) {
        putLocalRecord(remote.collection, remote.id, remote.record, remote.updatedAt);
        recibidos.push(remote);
        changed = true;
        return;
      }
      const localTime = Date.parse(singleton ? singletonTimestamp(remote.collection) : (timeOf(local) || '')) || 0;
      const remoteTime = Date.parse(remote.updatedAt || '') || 0;
      if (remoteTime > localTime) {
        putLocalRecord(remote.collection, remote.id, remote.record, remote.updatedAt);
        recibidos.push(remote);
        changed = true;
      }
    });
    // Lo recibido no es un cambio de este equipo: si la subida falla, el siguiente guardado no debe ponerle la hora de ahora.
    if (lastSnapshot && recibidos.length) {
      const foto = snapshotNow();
      recibidos.forEach(({ collection, id }) => {
        const key = collection + ':' + (findSingleton(collection) ? singletonId(collection) : id);
        if (foto.has(key)) lastSnapshot.set(key, foto.get(key)); else lastSnapshot.delete(key);
      });
    }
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
      datos: { _syncVersion: 1, collection: item.collection, record: null, deleted: true, clientUpdatedAt: item.deletedAt || new Date().toISOString() },
      actualizado_en: item.deletedAt || new Date().toISOString()
    };
  }

const COLUMNAS = 'id,tipo,fecha_reporte,area,maquina,datos,actualizado_en';

const PAGINA = 1000;

let porPaginas = false; // la tabla ya no cabe en una sola respuesta

/**
 * Lee TODAS las filas de la nube o lanza un error. La API entrega como máximo cierto número de filas por respuesta
 * (1000 de fábrica, se puede bajar) y no avisa: una fila sin leer parecería que no existe y se subiría encima la de este equipo.
 */
async function leerNube() {
    let primeras = [];
    if (!porPaginas) {
      const { data, error, count } = await supabase.from(TABLE).select(COLUMNAS, { count: 'exact' });
      if (error) throw error;
      if (Array.isArray(data) && data.length === count) return data;
      primeras = data || [];
      porPaginas = true;
    }
    // Por identificador a partir del último leído: no se salta filas aunque el tope sea menor que PAGINA o entren otras a la mitad.
    const filas = new Map();
    let ultimo = null, esperadas = 0;
    for (;;) {
      let pagina = supabase.from(TABLE).select(COLUMNAS, ultimo === null ? { count: 'exact' } : {});
      if (ultimo !== null) pagina = pagina.gt('id', ultimo);
      const { data, error, count } = await pagina.order('id', { ascending: true }).limit(PAGINA);
      if (error) throw error;
      if (ultimo === null) esperadas = count || 0;
      if (!data?.length) break;
      data.forEach(fila => {
        if (!fila.id || filas.has(fila.id)) throw new Error('la nube repitió registros al leer. No se subió nada.');
        filas.set(fila.id, fila);
      });
      ultimo = data[data.length - 1].id;
    }
    if (filas.size < esperadas) throw new Error('la nube entregó ' + filas.size + ' de ' + esperadas + ' registros. No se subió nada.');
    // Un equipo nuevo guarda los registros en el orden en que llegan: se conserva el de antes, no el del identificador.
    const lugar = new Map(primeras.map((fila, i) => [fila.id, i]));
    const clave = fila => [lugar.get(fila.id) ?? Infinity, String(fila.actualizado_en || ''), String(fila.fecha_reporte || '')];
    return [...filas.values()].map(fila => [clave(fila), fila])
      .sort(([a], [b]) => { const i = a.findIndex((x, n) => x !== b[n]); return i < 0 ? 0 : a[i] < b[i] ? -1 : 1; })
      .map(([, fila]) => fila);
  }

/** Resuelve a true solo si la vuelta terminó completa. */
async function syncAll() {
    await recuperacion.revisada; // si hay que rehacer una restauración, la página recarga antes de sincronizar
    if (!supabase || busy || estaBloqueado() || typeof state.db === 'undefined') return;
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) return status('No se pudo validar la sesión: ' + sessionError.message, 'error');
    if (!sessionData.session) return status('Inicia sesión para sincronizar.', 'error');
    if (busy || estaBloqueado()) return;
    busy = true;
    const cambiosAlEmpezar = cambios;
    try {
      status('Recibiendo datos de Supabase…', 'download');
      ensureLocalIds();
      const rows = await leerNube();
      if (estaBloqueado()) return; // se está restaurando un respaldo: la página va a recargar

      // Un registro que sigue en este equipo (o volvió con Deshacer) ya no se borra de la nube.
      const vivos = new Set(collectionEntries().map(item => item.id));
      const antesDeRecibir = JSON.stringify(state.db);
      const merged = mergeRemote(rows);
      const llegoAlgo = JSON.stringify(state.db) !== antesDeRecibir;
      status('Enviando cambios pendientes a Supabase…', 'upload');
      const pending = getPendingDeletions();
      const localEntries = collectionEntries();
      const pendingByKey = new Map(pending.filter(item => !vivos.has(item.id)).map(item => [item.collection + ':' + item.id, item]));
      const porId = new Map(rows.map(row => [row.id, row]));
      const writes = [];
      const nuevos = [];

      localEntries.forEach(item => {
        const remoteRow = porId.get(item.id);
        const remote = remoteRow ? decodeRemote(remoteRow) : null;
        if (!remoteRow) {
          nuevos.push(toCloudRow(item));
          return;
        }
        if (!remote || remote.deleted) {
          writes.push(toCloudRow(item));
          return;
        }
        const localTime = Date.parse(item.updatedAt || '') || 0;
        const remoteTime = Date.parse(remote.updatedAt || '') || 0;
        const sameRecord = remote.collection === item.collection &&
          JSON.stringify(remote.record) === JSON.stringify(item.record);
        if (!sameRecord && localTime >= remoteTime) writes.push(toCloudRow(item));
      });

      pendingByKey.forEach(item => writes.push(tombstoneRow(item)));
      if (writes.length) {
        const { error: upsertError } = await supabase.from(TABLE).upsert(writes, { onConflict: 'id' });
        if (upsertError) throw upsertError;
      }
      // Lo que no se vio en la nube solo se agrega: si mientras tanto apareció, se queda el de la nube y se compara en la siguiente vuelta.
      if (nuevos.length) {
        const { error: insertError } = await supabase.from(TABLE).upsert(nuevos, { onConflict: 'id', ignoreDuplicates: true });
        if (insertError) throw insertError;
      }
      borradosNube = new Set(rows.filter(row => row?.datos?.deleted).map(row => row.id));
      pendingByKey.forEach(item => borradosNube.add(item.id));
      if (pending.length) setPendingDeletions([]);

      syncingRemote = true;
      try {
        // Si no cabe, la memoria vuelve a lo guardado y lo recibido se baja otra vez en la siguiente vuelta.
        const guardado = save({ sola: true });
        if (merged.changed) services.render();
        if (!guardado) throw new Error('no se guardó en este equipo lo que llegó de la nube.');
      } finally {
        syncingRemote = false;
      }
      if (llegoAlgo) vaciarDeshacer();
      cambiosSubidos = cambiosAlEmpezar;
      lastSnapshot = snapshotNow();
      status('Sincronización completada: ' + collectionEntries().length + ' registros operativos compartidos.', 'ok');
      services.trasSincronizar();
      return true;
    } catch (err) {
      status('Error de sincronización: ' + (err?.message || String(err)), 'error');
      console.error('[Chiaplast Supabase]', err);
    } finally {
      busy = false;
    }
  }

async function startRealtime() {
    if (!supabase || channel) return;
    channel = supabase.channel('chiaplast-operational-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: TABLE }, () => {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => { if (!syncingRemote) syncAll(); }, 700);
      })
      .subscribe(state => {
        if (state === 'SUBSCRIBED') status('Conectado a cambios en tiempo real.', 'ok');
        else if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT') status('No se pudo mantener la conexión en tiempo real. Se reintentará al sincronizar.', 'error');
      });
  }

let haySesion = false;

/** Lo usan el respaldo y el aviso de versión sin depender de este módulo. */
Object.assign(services, {
  estadoSync: () => ({ sinNube: PRUEBA, sesion: haySesion, ocupada: busy, pendientes: haySesion && (cambios !== cambiosSubidos || getPendingDeletions().length > 0) }),
  sincronizarAhora: () => syncAll(),
  borradosEnNube: () => borradosNube,
  leerVersionPublicada,
  enlaceInstalador,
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
      previo = syncingRemote ? null : { foto: lastSnapshot, claves: [PENDING_DELETIONS_KEY, TIMES_KEY].map(k => [k, localStorage.getItem(k)]) };
      if (!syncingRemote) markLocalChanges();
    });
    saveHooks.fail.push(() => {
      horasRecibidas = {};
      // La memoria ya volvió a lo último guardado. Finanzas no vive en la base: si tenía un cambio sin marcar, lo sigue teniendo.
      const antes = previo?.foto || lastSnapshot, finanzas = 'config.finanzas:' + singletonId('config.finanzas');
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
        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => { if (supabase) syncAll(); }, 1200);
      }
    });
  }

  async function init() {
    installSyncDock();
    if (PRUEBA) {
      ensureLocalIds();
      showAuth({});
      haySesion = false;
      ['cpSyncManual', 'supabaseSignOut'].forEach(id => { const b = document.getElementById(id); if (b) b.hidden = true; });
      const v = document.getElementById('appVersion');
      if (v) v.textContent += '-prueba';
      status('Versión de prueba: los datos se quedan en este dispositivo y no van a la nube.');
      return;
    }
    if (!supabase) {
      showAuth(null);
      status('No se pudo cargar Supabase JS. Verifica internet o el CDN.', 'error');
      return;
    }
    ensureLocalIds();
    state._prevDbJson = JSON.stringify(state.db); // volver a lo último guardado no debe quitar los identificadores recién puestos
    lastSnapshot = snapshotNow();
    installSaveHook();
    const { data, error } = await supabase.auth.getSession();
    if (error) status('No se pudo leer la sesión: ' + error.message, 'error');
    showAuth(data?.session || null);
    supabase.auth.onAuthStateChange((_event, session) => {
      showAuth(session);
      if (session) {
        startRealtime();
        syncAll();
      } else {
        if (channel) supabase.removeChannel(channel);
        channel = null;
      }
    });
    if (data?.session) {
      await startRealtime();
      await syncAll();
    } else {
      status(navigator.onLine ? 'Supabase listo. Inicia sesión para sincronizar los datos operativos.' : 'Sin conexión a internet. Conéctate para iniciar sesión.', navigator.onLine ? 'info' : 'offline');
    }
  }

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else queueMicrotask(init); // tras evaluar todos los módulos (saveHooks de core/ui.js ya existe)

