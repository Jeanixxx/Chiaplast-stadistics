/** Módulo: bootstrap.js */

import { services } from './core/services.js';
import { render, getDashPeriod, revisarDia, syncPeriodControls, updateDashPeriodLabel, vigilarDia } from './views/dashboard.js';
import { syncMaintenanceStorageFromDb } from './features/monthly-import.js';
import { destroyCharts, destroyFinCharts } from './ui/charts.js';
import { filasDelHistorial, invalidateHistoryCache } from './views/history.js';
import { fillFichaMachineSelect } from './views/backlog.js';
import { fillNegligenciaMachineSelect, renderNegligencia } from './features/purchases.js';

// Registro de servicios de capas superiores (ver src/core/services.js). Debe ir antes de cualquier llamada a save()/render().
Object.assign(services, {
  render, getDashPeriod, syncMaintenanceStorageFromDb, destroyCharts, destroyFinCharts, invalidateHistoryCache, filasDelHistorial,
  fillAreaSelectUI, fillReportMachineSelect, fillFinMachineSelect, fillFichaMachineSelect, fillNegligenciaMachineSelect,
  syncPeriodControls, updateDashPeriodLabel, revisarDia, closeModal, openModal, navigateToView, save, pedirCierre,
});
// Arranque: sincroniza el almacenamiento de mantenimiento antes de renderizar (antes era una sentencia suelta en monthly-import).
// Si una restauración quedó a medias y no se pudo deshacer, no se guarda nada encima: se reintenta al volver a abrir.
if(recuperacion.estado==='fallida') bloquearGuardado();
importMaintenanceStorageIntoDb();
iniciarActualizacion(); // compara conteos antes de que el primer guardado los anote de nuevo
save();

import { state } from './core/state.js';

import { alCambiarCerrados, nombreCerrados, pantallaCerrada } from './core/cerrados.js';

import { VERSION } from './core/version.js';

import { CLAVE_AVISO, recuperacion } from './core/recuperacion.js';

import { bloquearGuardado } from './core/bloqueo.js';

import { iniciarCopiaPrevia, mostrarUltimoRespaldo } from './features/respaldo.js';

import { iniciarActualizacion } from './features/actualizacion.js';

import { iniciarListaUnica } from './features/lista-unica.js';

import { pedirCierre } from './features/cerrar-sesion.js';

import { closeMobileMenu, loadFinConfig, loadUiState, save, toast, undoLastChange } from './core/ui.js';

import { iso } from './domain/machines.js';

import { fillFinMachineSelect, renderFinanciero } from './features/financial.js';

import { mProximoLunes, renderMealBoard, renderMealEmpleados, renderMealHistorial } from './features/meals.js';

import { fillReportMachineSelect } from './features/report-pdf.js';
import { importMaintenanceStorageIntoDb } from './features/monthly-import.js';

import { closeModal, fillAreaSelectUI, navigateToView, openModal } from './ui/modals.js';


document.getElementById('m_lunes').value=iso(mProximoLunes());

if(document.getElementById('ng_fecha'))document.getElementById('ng_fecha').value=iso(new Date());

document.getElementById('meal-empleados').style.display='none';

document.getElementById('meal-historial').style.display='none';

renderMealEmpleados();

renderMealBoard();

document.getElementById('weeklyDate').value=iso(new Date());

loadUiState();

loadFinConfig();

if(document.getElementById('teamRefDate')) document.getElementById('teamRefDate').value=state.dashRefDate;

window.dashPeriod=window.dashPeriod||'day';

updateDashPeriodLabel();

fillAreaSelectUI();

window.dashPeriod=window.dashPeriod||'day';

syncPeriodControls();

fillReportMachineSelect();

fillFinMachineSelect();

const darkBtn=document.getElementById('darkModeBtn');

if(darkBtn) darkBtn.textContent=document.documentElement.classList.contains('dark')?'Modo claro':'Modo oscuro';

const versionEl=document.getElementById('appVersion');

if(versionEl) versionEl.textContent='Versión '+VERSION;

/** Lo que esta cuenta no ve no está en el menú ni en el informe; un renglón lo dice, para que nadie crea que se perdió. */
function pintarCerrados(){
  const esconder=(el,si)=>el?.classList.toggle('cerrado',si);
  document.querySelectorAll('.nav [data-view]').forEach(b=>esconder(b,pantallaCerrada(b.dataset.view)));
  document.querySelectorAll('.nav-group').forEach(g=>esconder(g,!g.querySelector('[data-view]:not(.cerrado)')));
  esconder(document.getElementById('reportIncMeal')?.closest('label'),pantallaCerrada('comidas'));
  const aviso=document.getElementById('avisoCerrados'), nombre=nombreCerrados();
  esconder(aviso,!nombre);
  if(aviso) aviso.textContent=nombre.charAt(0).toUpperCase()+nombre.slice(1)+': solo con permiso';
}

alCambiarCerrados(()=>{
  pintarCerrados();
  loadFinConfig();
  if(pantallaCerrada('financiero')) renderFinanciero(); // sus cifras en blanco; al abrirse se pinta al entrar
  renderMealBoard(); renderMealEmpleados(); renderMealHistorial(); renderNegligencia();
  if(pantallaCerrada(state.currentView)) navigateToView('dashboard'); else services.render();
});

pintarCerrados();

navigateToView(state.currentView);

vigilarDia();

setTimeout(()=>{ const bl=document.getElementById('bootLoader'); if(bl) bl.classList.add('hide'); setTimeout(()=>bl&&bl.remove(),400); }, 350);

window.addEventListener('resize',()=>{
  clearTimeout(state._finResizeTimer);
  state._finResizeTimer=setTimeout(()=>{
    if(document.getElementById('financiero')?.classList.contains('active')) renderFinanciero();
  },280);
});

// Atajos de teclado

document.addEventListener('keydown',e=>{
  const tag=(e.target&&e.target.tagName||'').toLowerCase();
  const typing=tag==='input'||tag==='textarea'||tag==='select';
  if(e.ctrlKey && e.key.toLowerCase()==='z' && !typing){ e.preventDefault(); undoLastChange(); return; }
  if(e.ctrlKey && e.shiftKey && e.key.toLowerCase()==='s'){ e.preventDefault(); if(save()) toast('Datos guardados'); return; }
  if(typing) return;
  if(e.ctrlKey && e.key.toLowerCase()==='n'){ e.preventDefault(); openModal('workOrder'); }
  if(e.ctrlKey && e.key.toLowerCase()==='e'){ e.preventDefault(); openModal('event'); }
  if(e.ctrlKey && e.key.toLowerCase()==='f'){
    e.preventDefault();
    const btn=[...document.querySelectorAll('.nav button')].find(b=>b.dataset.view==='historial');
    if(btn) btn.click();
    setTimeout(()=>document.getElementById('historyFilter')?.focus(),50);
  }
  if(e.ctrlKey && e.key>='1' && e.key<='9'){
    e.preventDefault();
    const btns=[...document.querySelectorAll('.nav button')];
    const idx=parseInt(e.key,10)-1;
    if(btns[idx]) btns[idx].click();
  }
  if(e.key==='Escape'){ closeModal(); closeMobileMenu(); document.body.classList.remove('focus-mode'); }
});

// Avisos que quedaron de antes de recargar

mostrarUltimoRespaldo();

iniciarCopiaPrevia();

iniciarListaUnica();

if(recuperacion.estado==='revertida') toast('La restauración no terminó y se deshizo. Tus datos están como antes.','err');
if(recuperacion.estado==='aplicada') toast('Respaldo restaurado');
if(recuperacion.estado==='fallida') toast('No se pudo terminar de recuperar los datos. Cierra la app y vuelve a abrirla.','err');

try{
  const aviso=sessionStorage.getItem(CLAVE_AVISO);
  if(aviso){ sessionStorage.removeItem(CLAVE_AVISO); toast(aviso); }
}catch{}

// Snapshot inicial para undo

try{ state._prevDbJson=JSON.stringify(state.db); }catch{}

