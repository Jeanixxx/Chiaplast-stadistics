/** Módulo: domain/machines.js */

import { state } from '../core/state.js';
import { services } from '../core/services.js';

import { esc } from '../core/format.js';

import { mealVacio } from '../data/seed.js';

import { SIN_PRECISAR, armarLista, filaDeLista, kgDe, nombreArea } from './catalogo.js';

import { idFijo } from './uuid.js';

import { pasarEquipo, sanearDb } from './saneo.js';







// Lista de máquinas: la de fábrica (data/catalogo-maquinas.json) con los cambios de la persona (state.db.catalogo) encima.

export { MACHINE_DB, nombreArea } from './catalogo.js';

state.LIVE_MACHINE_DB = armarLista(state.db.catalogo);

export const AREAS = {};

/** Kg por día de cada máquina; null = sin dato, que no es lo mismo que 0. */
export const MACHINE_TARGETS = {};

state.AREA_ORDER = [];

export function rebuildAreasFromLive(){
  Object.keys(AREAS).forEach(k=>delete AREAS[k]);
  Object.keys(MACHINE_TARGETS).forEach(k=>delete MACHINE_TARGETS[k]);
  state.LIVE_MACHINE_DB.forEach(row=>{
    if(!row||!row.code) return;
    const area=row.area||'Sin área';
    if(!AREAS[area]) AREAS[area]=[];
    if(!AREAS[area].includes(row.code)) AREAS[area].push(row.code);
    MACHINE_TARGETS[row.code]=kgDe(row.dailyKg);
  });
  state.AREA_ORDER.length=0;
  Object.keys(AREAS).forEach(a=>state.AREA_ORDER.push(a));
}

rebuildAreasFromLive();

/** db.machines es la lista de trabajo con los contadores de cada máquina; nadie la edita a mano. */
function armarMaquinas(){
  const antes=new Map((state.db.machines||[]).map(m=>[m.id,m]));
  state.db.machines=state.LIVE_MACHINE_DB.map(row=>{
    const m=antes.get(row.code), propio={id:row.code,name:row.code,area:row.area,lista:row.id,dailyTarget:kgDe(row.dailyKg),_supabaseId:idFijo('maquina',row.id)};
    return m?Object.assign(m,propio):{...propio,status:'Operando',runtime:0,cycles:0,availability:100,powerKwh:0,lastPowerOutage:'—'};
  });
}

/** Centraliza catálogo → AREAS/TARGETS → db.machines → selectores UI */

export function syncMachines(opts){
  if(typeof state.db!=='undefined' && state.db){
    state.LIVE_MACHINE_DB=armarLista(state.db.catalogo);
    rebuildAreasFromLive();
    armarMaquinas();
  }
  try{ services.fillAreaSelectUI(); }catch{}
  try{ services.fillReportMachineSelect(); }catch{}
  try{ services.fillFinMachineSelect(); }catch{}
  try{ services.fillFichaMachineSelect(); }catch{}
  try{ services.fillNegligenciaMachineSelect(); }catch{}
  try{ services.fillToolMachineSelects(); }catch{}
  const af=document.getElementById('mdbAreaFilter');
  if(af){
    const cur=af.value;
    af.innerHTML='<option value="">Todas las áreas</option>'+state.AREA_ORDER.map(a=>`<option value="${esc(a)}">${esc(nombreArea(a))}</option>`).join('');
    af.dataset.filled='1';
    if(cur) af.value=cur;
  }
  if(opts&&opts.render){ try{ services.render(); }catch{} }
}

const copiaLista=()=>JSON.stringify(state.db.catalogo||[]);

/**
 * Guarda cambios de la lista ({id, area, code, dailyKg, baja}); llegan a los demás equipos al sincronizar.
 * quitar: máquinas sin confirmar cuyo cambio se descarta; vuelven a como están en la lista.
 * Devuelve false si no cupo: la lista vuelve a como estaba (save() ya avisó).
 */
export function guardarEnLista(cambios,quitar=[]){
  const antes=copiaLista(), filas=new Map((state.db.catalogo||[]).map(c=>[c.id,c]));
  cambios.forEach(({baja,...m})=>{ const hoy=filas.get(m.id); filas.set(m.id,{...filaDeLista(m,!!baja),...(hoy?{_supabaseId:hoy._supabaseId,_cloudUpdatedAt:hoy._cloudUpdatedAt}:{})}); });
  quitar.forEach(id=>filas.delete(id));
  state.db.catalogo=[...filas.values()];
  syncMachines();
  if(services.save()!==false) return true;
  if(copiaLista()!==antes) state.db.catalogo=JSON.parse(antes);
  syncMachines();
  return false;
}

/** La lista completa como la guardaba la 1.3.0: va en el respaldo y sirve si hubiera que regresar a esa versión. */
export function espejoDeLista(){
  if(!state.db.listaUnica) return; // aún sin convertir: ahí está la lista de la persona
  try{
    if((state.db.catalogo||[]).length) localStorage.setItem('SL_MACHINE_DB_CUSTOM', JSON.stringify(state.LIVE_MACHINE_DB.map(r=>({area:r.area,code:r.code,dailyKg:r.dailyKg||0}))));
    else localStorage.removeItem('SL_MACHINE_DB_CUSTOM');
  }catch{}
}

state.currentArea = state.AREA_ORDER[0] || 'Cam';

// '' = toda la planta

export const isAllAreas = ()=> !state.currentArea || state.currentArea==='__ALL__';

export const allMachineIds = ()=> [...new Set(Object.values(AREAS).flat())];

export const MACHINES = ()=> isAllAreas() ? allMachineIds() : (AREAS[state.currentArea] || []);

/** Máquinas que suman en lo que se está viendo. En toda la planta entra también la FLEJADORA sin precisar; en un área no, porque no se sabe de cuál es. */
export const enAlcance = ()=> new Set(isAllAreas() ? [...allMachineIds(), SIN_PRECISAR] : MACHINES());

/** Fila de la lista con ese nombre. */
export const filaDe = code=> state.LIVE_MACHINE_DB.find(r=>r.code===code);

export { now, iso, parseLocalDate } from './dates.js';

export function parseKg(v){
  if(v==null||v==='') return 0;
  const n=parseFloat(String(v).replace(/[^0-9.,-]/g,'').replace(/,/g,''));
  return isNaN(n)?0:n;
}

// La lista de personas ya no viene en el código: empieza vacía y llega de la nube o de lo guardado en el equipo.
// Aquí solo se completan los huecos; una lista que ya existe no se toca.
if(!state.db.meal || typeof state.db.meal!=='object') state.db.meal=mealVacio();

Object.entries(mealVacio()).forEach(([campo,valor])=>{
  if(campo==='config'?!state.db.meal.config:!Array.isArray(state.db.meal[campo])) state.db.meal[campo]=valor;
});

// Números guardados como texto (respaldos viejos, registros de otra versión) se corrigen al abrir.
sanearDb(state.db);

if(!state.db.keywords) state.db.keywords=['Estática','Resistencia de la selladora','Sello de fondo','Rodillo','Balero','Pirómetro','Cuchilla','Cabezal'];

if(!state.db.negligencia) state.db.negligencia=[];

if(!Array.isArray(state.db.catalogo)) state.db.catalogo=[];

if(!Array.isArray(state.db.kanban)) state.db.kanban=[];

if(!Array.isArray(state.db.reminders)) state.db.reminders=[];

if(!Array.isArray(state.db.technicalNotes)) state.db.technicalNotes=[];

if(!Array.isArray(state.db.dailyChecks)) state.db.dailyChecks=[];

if(!Array.isArray(state.db.pmChecks)) state.db.pmChecks=[];

if(!state.db.crew) state.db.crew={personasTotal:0,horasTurno:8,indirectoPct:15,reservaEmergenciaPct:10};

pasarEquipo(state.db, mealVacio);

armarMaquinas();

state.selectedMachine = '';
state.machinePeriod = 'day';
state.charts = {};

state.currentView = 'dashboard';

state.finCharts = {};

