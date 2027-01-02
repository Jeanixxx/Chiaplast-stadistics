/** Módulo: core/ui.js */

import { state } from './state.js';

import { AREAS, espejoDeLista, syncMachines } from '../domain/machines.js';
import { iso } from '../domain/dates.js';
import { EJEMPLO, escribirFinanzas, leerFinanzas } from '../domain/finanzas.js';
import { esc } from './format.js';

import { entregarArchivo } from './descargas.js';

import { anotarGuardadoPendiente, estaBloqueado } from './bloqueo.js';

import { estaCerrado } from './cerrados.js';

import { anotarCambios, anotarRecibido, deshacerUltimo, hayParaDeshacer, olvidarUltimo, tomarBase } from './deshacer.js';

import { asegurarIds } from '../data/registros.js';

import { juntarVentanas } from '../data/ventanas.js';

import { recuperacion } from './recuperacion.js';



import { services, VIEW_CONFIG } from './services.js';



export function hardRefreshApp(){
  try{ services.destroyCharts?.(); }catch{}
  try{ services.destroyFinCharts?.(); }catch{}
  try{ services.invalidateHistoryCache?.(); }catch{}
  try{ syncMachines?.(); }catch{}
  try{
    services.render();
    toast('Interfaz refrescada');
  }catch(e){
    console.error(e);
    if(confirm('No se pudo refrescar en caliente. ¿Recargar la página completa?')) location.reload();
  }
}

export function toggleNavGroup(btn){
  const g=btn.closest('.nav-group');
  if(!g) return;
  g.classList.toggle('open');
  const sp=btn.querySelector('span');
  if(sp) sp.textContent=g.classList.contains('open')?'▾':'▸';
}

state.historyPage = 0;

state._prevDbJson = null;

/** Deshace el último guardado de esta persona en este equipo. Lo que otro equipo ya cambió no se toca, y se dice. */
export function undoLastChange(){
  if(estaBloqueado()) return;
  if(!hayParaDeshacer()){ toast('No hay cambios para deshacer','err'); return; }
  const {hechos,ajenos}=deshacerUltimo(state.db);
  syncMachines();
  if(!save({deshacer:true})){ syncMachines(); services.render(); return; } // ya se avisó; se puede volver a intentar
  services.render();
  const otros=ajenos===1?'1 registro que otro equipo ya cambió se quedó como está':ajenos+' registros que otro equipo ya cambió se quedaron como están';
  if(!hechos) toast('No se deshizo: '+otros+'.','err');
  else toast(ajenos?'Se deshizo lo tuyo. '+otros.charAt(0).toUpperCase()+otros.slice(1)+'.':'Cambio deshecho');
}

export function toggleFocusMode(){
  document.body.classList.toggle('focus-mode');
  const on=document.body.classList.contains('focus-mode');
  toast(on?'Modo enfoque activado':'Modo enfoque desactivado');
}

/** Hooks de guardado: el sincronizador se registra aquí (antes se reemplazaba save() globalmente). ajuste: se guardó un ajuste sin pasar por save(). recibido: se tomó algo de otra ventana ([{ruta, id}]). */
export const saveHooks = { before: [], after: [], fail: [], ajuste: [], recibido: [] };

/**
 * Otra ventana de la app guardó después de esta: lo que hay aquí está atrasado y guardarlo borraría lo de la otra.
 * Se junta registro por registro, sin perder lo que la persona acaba de capturar en ninguna. Se llama antes de guardar y de sincronizar.
 */
export function juntarOtraVentana(){
  if(!recuperacion.otraGuardo || !state._prevDbJson) return;
  const suya=JSON.parse(localStorage.getItem('SL_CMMS_DB_v2')||'null');
  if(suya){
    asegurarIds(suya);
    const tomados=juntarVentanas(JSON.parse(state._prevDbJson),state.db,suya);
    if(tomados.some(t=>t.ruta==='catalogo')) syncMachines();
    anotarRecibido(state.db,tomados);
    saveHooks.recibido.forEach(fn=>fn(tomados));
    state._prevDbJson=JSON.stringify(suya);
    try{ services.invalidateHistoryCache(); }catch{}
    if(tomados.length) setTimeout(()=>services.render(),0); // ya con lo de esta ventana guardado
  }
  recuperacion.otraGuardo=false;
}

/**
 * Guarda la base. Devuelve true si quedó en el equipo. Si devuelve false ya avisó «No se guardó» y la memoria volvió a lo
 * último que sí se guardó: quien llama no debe cerrar la ventana, vaciar los campos ni decir que se guardó.
 * sola: la app guarda por su cuenta (sincronización); eso no quita el aviso de algo que la persona no pudo guardar.
 * deshacer: lo que se guarda es el último cambio ya deshecho.
 */
export function save({sola=false,deshacer=false}={}){
  if(estaBloqueado()){
    // Restaurando: se guarda solo al terminar. Recuperación fallida: no se guarda nada hasta volver a abrir.
    if(recuperacion.estado!=='fallida'){ anotarGuardadoPendiente(); return true; }
    regresarALoGuardado();
    if(state._prevDbJson) avisarNoGuardo(new Error('Recuperación pendiente'));
    return false;
  }
  try{
    asegurarIds(state.db);
    juntarOtraVentana();
    saveHooks.before.forEach(fn=>fn());
    persistDb(sola,deshacer);
  }catch(error){
    console.error('[Guardar]',error);
    regresarALoGuardado();
    saveHooks.fail.forEach(fn=>fn());
    avisarNoGuardo(error);
    return false;
  }
  saveHooks.after.forEach(fn=>fn());
  return true;
}

function regresarALoGuardado(){
  if(!state._prevDbJson) return; // primer guardado al abrir: la memoria es lo que se acaba de leer
  const lista=JSON.stringify(state.db.catalogo);
  try{ state.db=JSON.parse(state._prevDbJson); tomarBase(state.db); }catch{}
  if(JSON.stringify(state.db.catalogo)!==lista) syncMachines();
  try{ services.invalidateHistoryCache(); }catch{}
}

function persistDb(sola,deshacer){
  const json=JSON.stringify(state.db);
  localStorage.setItem('SL_CMMS_DB_v2',json);
  if(!sola) quitarAvisoNoGuardo();
  // El primer guardado al abrir y los de la sincronización no son de la persona.
  if(deshacer) olvidarUltimo(state.db);
  else if(sola || !state._prevDbJson) tomarBase(state.db);
  else anotarCambios(state.db);
  state._prevDbJson=json;
  recuperacion.otraGuardo=false;
  try{ services.syncMaintenanceStorageFromDb(); }catch{}
  try{ services.invalidateHistoryCache(); }catch{}
  espejoDeLista();
  services.anotarConteo();
  saveFinConfig();
}

const FIN_CAMPOS={costoRefaccion:'finCostoRefaccion',horasHombre:'finHorasHombre',costoHora:'finCostoHora',perdidaProd:'finPerdidaProd',multas:'finMultas'};

const FIN_NOMBRES={costoRefaccion:'costo de la refacción',costoHora:'costo por hora hombre',perdidaProd:'pérdida de producción por hora',multas:'multas'};

let finDudas=[]; // campos que siguen con el ejemplo de una versión anterior y nadie ha tocado

let finGuardado=null; // lo que había en los campos la última vez que se cargó o se guardó; null = aún no se carga

const finEnPantalla=()=>Object.fromEntries(Object.entries(FIN_CAMPOS).map(([k,id])=>[k,document.getElementById(id)?.value||'']));

/** Guarda los datos de Justificación de compras solo si la persona cambió algo: nunca valores que nadie capturó. conMaquina: también la máquina. */
export function saveFinConfig(conMaquina){
  if(!finGuardado || estaCerrado('config.finanzas')) return;
  const ahora=finEnPantalla(), hayDinero=c=>Object.keys(FIN_NOMBRES).some(k=>c[k]!=='');
  finDudas=finDudas.filter(k=>ahora[k]===finGuardado[k]);
  if(!conMaquina && JSON.stringify(ahora)===JSON.stringify(finGuardado)) return;
  if(!hayDinero(ahora) && !hayDinero(finGuardado)) return;
  try{
    const finConfig=escribirFinanzas(ahora,finDudas);
    if(state.finHoras.de) finConfig.horasDe=state.finHoras.de==='paros'?'paros:'+state.finHoras.maquina:state.finHoras.de;
    finConfig.machine=document.getElementById('finMachine')?.value||'';
    localStorage.setItem('SL_FIN_CONFIG',JSON.stringify(finConfig));
    finGuardado=ahora;
  }catch(error){ avisarNoGuardo(error); return; }
  saveHooks.ajuste.forEach(fn=>fn());
}

/** Campos que siguen con el valor que la versión anterior traía de ejemplo. */
export function finEjemplos(){
  const ahora=finEnPantalla();
  return finDudas.filter(k=>ahora[k]===EJEMPLO[k]).map(k=>FIN_NOMBRES[k]);
}

export function loadFinConfig(){
  let c=null;
  if(!estaCerrado('config.finanzas')) try{ c=JSON.parse(localStorage.getItem('SL_FIN_CONFIG')||'null'); }catch{}
  const {campos,ejemplos}=leerFinanzas(c), de=String(c?.horasDe||'');
  finDudas=ejemplos;
  const maquina=de.startsWith('paros:')?de.slice(6):'';
  state.finHoras={de:maquina?'paros':de==='mano'?'mano':'', maquina, vista:document.getElementById('finMachine')?.value||maquina||c?.machine||''};
  Object.entries(FIN_CAMPOS).forEach(([k,id])=>{ const el=document.getElementById(id); if(el) el.value=campos[k]; });
  finGuardado=finEnPantalla();
  if(c?.machine && document.getElementById('finMachine')) window._finMachinePref=c.machine; // se aplica tras fillFinMachineSelect
}

let noGuardo=''; // aviso que se queda a la vista hasta que la persona guarde algo o lo cierre

export function toast(msg, type){
  const t=document.getElementById('toast');
  if(!t) return;
  t.textContent=msg;
  t.className='toast show'+(type==='err'?' err':' ok');
  clearTimeout(window._toastTimer);
  window._toastTimer=setTimeout(noGuardo?mostrarNoGuardo:ocultarToast, 2600);
  t.style.display='block';
}

function ocultarToast(){
  const t=document.getElementById('toast');
  if(!t) return;
  t.classList.remove('show');
  clearTimeout(window._toastTimer);
  window._toastTimer=setTimeout(()=>{ t.style.display='none'; t.className='toast'; }, 280);
}

/** «No se guardó»: no se quita solo. Un aviso corto puede taparlo un momento, pero vuelve. */
export function avisarNoGuardo(error){
  const lleno=error?.name==='QuotaExceededError'||error?.code===22||error?.name==='NS_ERROR_DOM_QUOTA_REACHED';
  noGuardo='No se guardó. '+(recuperacion.estado==='fallida'?'Cierra la app y vuelve a abrirla.'
    :lleno?'La memoria de este equipo está llena: baja un respaldo (botón JSON) y borra fotos o registros viejos.'
      :'Lo que escribiste sigue en la pantalla: inténtalo otra vez.');
  mostrarNoGuardo();
}

function mostrarNoGuardo(){
  const t=document.getElementById('toast');
  if(!t||!noGuardo) return;
  clearTimeout(window._toastTimer);
  const boton=document.createElement('button');
  boton.type='button'; boton.className='btn'; boton.textContent='Entendido';
  boton.addEventListener('click',()=>{ noGuardo=''; ocultarToast(); });
  t.replaceChildren(document.createTextNode(noGuardo),boton);
  t.className='toast show err fijo';
  t.style.display='block';
  medirAviso();
}
/* Lo que baja la página depende de cuántos renglones ocupó el aviso en esta pantalla. */
function medirAviso(){
  const t=document.getElementById('toast');
  if(t?.classList.contains('fijo')) document.documentElement.style.setProperty('--aviso-alto',Math.ceil(t.offsetHeight)+'px');
}
if(typeof window!=='undefined'&&window.addEventListener) window.addEventListener('resize',medirAviso);

function quitarAvisoNoGuardo(){
  if(!noGuardo) return;
  noGuardo='';
  if(document.getElementById('toast')?.classList.contains('fijo')) ocultarToast();
}

/** Única salida de archivos de la app: entrega el archivo y avisa. Resuelve a true si se entregó. */
export async function descargarArchivo(nombre, blob, mensaje){
  const r=await entregarArchivo(nombre, blob);
  if(r.ok) toast((mensaje||'Archivo descargado')+(r.donde?' · '+r.donde:''));
  else toast('No se guardó '+nombre+(r.error?': '+r.error:''),'err');
  return !!r.ok;
}

export function emptyState(title, subtitle, actionHtml){
  return `<div class="empty"><strong>${esc(title)}</strong><div class="muted" style="margin:6px 0 10px">${esc(subtitle||'')}</div>${actionHtml||''}</div>`;
}

export function flashLastTableRow(tableId){
  const tb=document.getElementById(tableId);
  if(!tb) return;
  const row=tb.querySelector('tr');
  if(!row || row.querySelector('.empty')) return;
  row.classList.remove('row-flash');
  void row.offsetWidth;
  row.classList.add('row-flash');
}

export function saveUiState(){
  try{
    localStorage.setItem('SL_CMMS_STATE', JSON.stringify({
      area: state.currentArea,
      machine: state.selectedMachine||'',
      period: services.getDashPeriod(),
      dark: document.documentElement.classList.contains('dark'),
      view: state.currentView
    }));
  }catch{}
}

export function loadUiState(){
  try{
    const raw=localStorage.getItem('SL_CMMS_STATE');
    if(!raw) return;
    const s=JSON.parse(raw);
    if(s.area==='__ALL__' || AREAS[s.area]) state.currentArea=s.area;
    if(s.machine!=null) state.selectedMachine=s.machine;
    if(['day','week','month'].includes(s.period)) window.dashPeriod=s.period;
    // La fecha no se recuerda: la app siempre abre en hoy. Si no, las fallas de hoy quedan en el último día usado.
    if(s.dark) document.documentElement.classList.add('dark');
    if(s.view && Object.prototype.hasOwnProperty.call(VIEW_CONFIG,s.view)) state.currentView=s.view;
  }catch{}
}

export function toggleDarkMode(){
  document.documentElement.classList.toggle('dark');
  const on=document.documentElement.classList.contains('dark');
  const btn=document.getElementById('darkModeBtn');
  if(btn) btn.textContent=on?'Modo claro':'Modo oscuro';
  saveUiState();
  services.render();
}

export function toggleMobileMenu(){
  const sb=document.getElementById('sidebar');
  const bd=document.getElementById('sidebarBackdrop');
  if(!sb) return;
  const open=sb.classList.toggle('open');
  if(bd) bd.style.display=open?'block':'none';
}

export function closeMobileMenu(){
  const sb=document.getElementById('sidebar');
  const bd=document.getElementById('sidebarBackdrop');
  if(sb) sb.classList.remove('open');
  if(bd) bd.style.display='none';
}

export function exportCSV(){
  const rows=[['Fecha','Tipo','Máquina','Descripción','Técnico','Resultado']];
  services.filasDelHistorial().forEach(h=>rows.push([h[0],h[1],h[2],String(h[3]||'').replace(/;/g,','),h[4],h[5]]));
  const csv='\uFEFF'+rows.map(r=>r.map(c=>`"${String(c??'').replace(/"/g,'""')}"`).join(';')).join('\n');
  const blob=new Blob([csv],{type:'text/csv;charset=utf-8;'});
  descargarArchivo('historial_chiaplast_'+iso(new Date())+'.csv',blob,'CSV exportado');
}

export { esc, escAttr, argJs, badge } from './format.js';

