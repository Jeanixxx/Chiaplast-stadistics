/** Módulo: domain/machines.js */

import { state } from '../core/state.js';
import { services } from '../core/services.js';

import { esc } from '../core/format.js';

import { mealVacio, seed } from '../data/seed.js';

import { numero, sanearDb } from './saneo.js';







// =============================================================================
// BASE DE DATOS EDITABLE DE ÁREAS Y MÁQUINAS
// ---------------------------------------------------------------------------
// Modifica aquí las áreas, códigos de máquina y kg objetivo diario (Cantidad).
// Formato: { area: 'NombreÁrea', code: 'CÓDIGO-MÁQUINA', dailyKg: número }
// Al guardar y recargar la página se usan estos datos para el selector de área
// y la lista de máquinas. Si ya tienes datos en localStorage, los equipos
// nuevos se agregan automáticamente.
// =============================================================================

export const MACHINE_DB = [
  // --- Cam ---
  {area:'Cam', code:'BK-1', dailyKg:2000},
  {area:'Cam', code:'BK-2', dailyKg:2000},
  {area:'Cam', code:'BK-3', dailyKg:2000},
  {area:'Cam', code:'BK-4', dailyKg:1500},
  {area:'Cam', code:'BK-5', dailyKg:2500},
  {area:'Cam', code:'BK-6', dailyKg:2000},
  {area:'Cam', code:'BK-7', dailyKg:2500},
  {area:'Cam', code:'BK-8', dailyKg:2000},
  {area:'Cam', code:'BNG-1', dailyKg:800},
  {area:'Cam', code:'BNG-2', dailyKg:800},
  {area:'Cam', code:'BC-1', dailyKg:500},
  {area:'Cam', code:'IMP-1', dailyKg:0},
  {area:'Cam', code:'IMP-2', dailyKg:0},
  {area:'Cam', code:'IMP-3', dailyKg:0},
  {area:'Cam', code:'FLEJADORA', dailyKg:0},
  // --- Dim ---
  {area:'Dim', code:'BM-1', dailyKg:4000},
  {area:'Dim', code:'BM-2', dailyKg:4000},
  {area:'Dim', code:'BM-3', dailyKg:4000},
  {area:'Dim', code:'BM-4', dailyKg:2000},
  {area:'Dim', code:'BM-5', dailyKg:4000},
  {area:'Dim', code:'BD-1', dailyKg:4000},
  {area:'Dim', code:'BD-2', dailyKg:4000},
  {area:'Dim', code:'BD-3', dailyKg:4000},
  {area:'Dim', code:'SELLADORA M1', dailyKg:0},
  {area:'Dim', code:'SELLADORA M2', dailyKg:0},
  {area:'Dim', code:'SELLADORA M3', dailyKg:0},
  {area:'Dim', code:'SELLADORA M4', dailyKg:0},
  {area:'Dim', code:'SELLADORA M5', dailyKg:0},
  {area:'Dim', code:'SELLADORA M6', dailyKg:0},
  {area:'Dim', code:'HORNO M', dailyKg:0},
  {area:'Dim', code:'FLEJADORA', dailyKg:0},
  // --- Bsl ---
  {area:'Bsl', code:'BW-1', dailyKg:0},
  {area:'Bsl', code:'BN-1', dailyKg:4000},
  {area:'Bsl', code:'BN-2', dailyKg:4000},
  {area:'Bsl', code:'BN-3', dailyKg:4000},
  {area:'Bsl', code:'BN-4', dailyKg:4000},
  {area:'Bsl', code:'B-02', dailyKg:500},
  {area:'Bsl', code:'B-03', dailyKg:800},
  {area:'Bsl', code:'B-06', dailyKg:800},
  {area:'Bsl', code:'BSL-1', dailyKg:1584},
  {area:'Bsl', code:'BSL-2', dailyKg:1320},
  {area:'Bsl', code:'BSL-3', dailyKg:1320},
  {area:'Bsl', code:'BSL-4', dailyKg:1320},
  {area:'Bsl', code:'BSL-5', dailyKg:1584},
  {area:'Bsl', code:'BSL-6', dailyKg:924},
  {area:'Bsl', code:'BD-4', dailyKg:4000},
  {area:'Bsl', code:'FLEJADORA', dailyKg:0},
  {area:'Bsl', code:'ELEVADOR H', dailyKg:0},
  // --- Extrusión 1 ---
  {area:'Extrusión 1', code:'EXT-19', dailyKg:1100},
  {area:'Extrusión 1', code:'ECB-1', dailyKg:1700},
  {area:'Extrusión 1', code:'CRI-3', dailyKg:1200},
  {area:'Extrusión 1', code:'CRI-4', dailyKg:1200},
  {area:'Extrusión 1', code:'CRI-5', dailyKg:1200},
  {area:'Extrusión 1', code:'EXT-6', dailyKg:600},
  {area:'Extrusión 1', code:'EXT-8', dailyKg:1500},
  {area:'Extrusión 1', code:'EXT-9', dailyKg:1500},
  {area:'Extrusión 1', code:'EXT-10', dailyKg:1000},
  {area:'Extrusión 1', code:'EXT-11', dailyKg:1000},
  {area:'Extrusión 1', code:'EXT-12', dailyKg:1100},
  {area:'Extrusión 1', code:'EXT-13', dailyKg:700},
  {area:'Extrusión 1', code:'EXT-14', dailyKg:1000},
  {area:'Extrusión 1', code:'EXT-15', dailyKg:900},
  {area:'Extrusión 1', code:'EXT-16', dailyKg:1300},
  {area:'Extrusión 1', code:'EXT-17', dailyKg:1000},
  // --- Extrusión 2 ---
  {area:'Extrusión 2', code:'EXT-A4', dailyKg:800},
  {area:'Extrusión 2', code:'EXT-A5', dailyKg:700},
  {area:'Extrusión 2', code:'EXT-A6', dailyKg:700},
  {area:'Extrusión 2', code:'EXT-A7', dailyKg:900},
  {area:'Extrusión 2', code:'EXT-A8', dailyKg:600},
  {area:'Extrusión 2', code:'EXT-A9', dailyKg:700},
  {area:'Extrusión 2', code:'EXT-A10', dailyKg:500},
  {area:'Extrusión 2', code:'EXT-A11', dailyKg:800},
  {area:'Extrusión 2', code:'EXT-A12', dailyKg:1000},
  {area:'Extrusión 2', code:'EXT-A13', dailyKg:1200},
  {area:'Extrusión 2', code:'EXT-N3', dailyKg:4300},
  {area:'Extrusión 2', code:'EXT-N4', dailyKg:4000},
  {area:'Extrusión 2', code:'EXT-N5', dailyKg:4000},
  {area:'Extrusión 2', code:'EXT-N6', dailyKg:3500},
  {area:'Extrusión 2', code:'EXT-N7', dailyKg:3500},
  {area:'Extrusión 2', code:'CRI-1', dailyKg:4000},
  {area:'Extrusión 2', code:'CRI-2', dailyKg:4000}
];

// Catálogo editable (overrides en localStorage)

function leerCatalogo(){
  try{
    const raw=localStorage.getItem('SL_MACHINE_DB_CUSTOM');
    if(raw){ const arr=JSON.parse(raw); if(Array.isArray(arr)&&arr.length) return arr; }
  }catch{}
  return MACHINE_DB.map(r=>({area:r.area,code:r.code,dailyKg:Number(r.dailyKg)||0}));
}

state.LIVE_MACHINE_DB = leerCatalogo();

export const AREAS = {};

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
    MACHINE_TARGETS[row.code]=Number(row.dailyKg)||0;
  });
  state.AREA_ORDER.length=0;
  Object.keys(AREAS).forEach(a=>state.AREA_ORDER.push(a));
}

rebuildAreasFromLive();

/** Centraliza catálogo → AREAS/TARGETS → db.machines → selectores UI */

export function syncMachines(opts){
  rebuildAreasFromLive();
  if(typeof state.db!=='undefined' && state.db && state.db.machines){
    state.LIVE_MACHINE_DB.forEach(row=>{
      let m=state.db.machines.find(x=>x.id===row.code);
      if(!m){
        state.db.machines.push({id:row.code,name:row.code,status:'Operando',runtime:0,cycles:0,availability:100,powerKwh:0,lastPowerOutage:'—',dailyTarget:Number(row.dailyKg)||0});
      } else {
        m.dailyTarget=Number(row.dailyKg)||0;
        m.name=row.code;
      }
    });
    const ids=new Set(state.LIVE_MACHINE_DB.map(r=>r.code));
    state.db.machines=state.db.machines.filter(m=>ids.has(m.id));
  }
  try{ services.fillAreaSelectUI(); }catch{}
  try{ services.fillReportMachineSelect(); }catch{}
  try{ services.fillFinMachineSelect(); }catch{}
  try{ services.fillFichaMachineSelect(); }catch{}
  try{ services.fillNegligenciaMachineSelect(); }catch{}
  const af=document.getElementById('mdbAreaFilter');
  if(af){
    const cur=af.value;
    af.innerHTML='<option value="">Todas las áreas</option>'+state.AREA_ORDER.map(a=>`<option value="${esc(a)}">${esc(a)}</option>`).join('');
    af.dataset.filled='1';
    if(cur) af.value=cur;
  }
  if(opts&&opts.render){ try{ services.render(); }catch{} }
}

/** Guarda el catálogo y la base. Devuelve false si no cupo: el catálogo vuelve a como estaba (save() ya avisó). */
export function persistMachineDB(){
  const clave='SL_MACHINE_DB_CUSTOM', antes=localStorage.getItem(clave);
  try{
    localStorage.setItem(clave, JSON.stringify(state.LIVE_MACHINE_DB));
    syncMachines();
    if(services.save()!==false) return true;
  }catch(error){ console.error('[Guardar]',error); services.avisarNoGuardo(error); }
  try{ if(antes===null) localStorage.removeItem(clave); else localStorage.setItem(clave, antes); }catch{}
  state.LIVE_MACHINE_DB=leerCatalogo();
  syncMachines();
  return false;
}

state.currentArea = state.AREA_ORDER[0] || 'Cam';

// '' = toda la planta

export const isAllAreas = ()=> !state.currentArea || state.currentArea==='__ALL__';

export const allMachineIds = ()=> [...new Set(Object.values(AREAS).flat())];

export const MACHINES = ()=> isAllAreas() ? allMachineIds() : (AREAS[state.currentArea] || []);

export { now, iso, parseLocalDate } from './dates.js';

export function parseKg(v){
  if(v==null||v==='') return 0;
  const n=parseFloat(String(v).replace(/[^0-9.,-]/g,'').replace(/,/g,''));
  return isNaN(n)?0:n;
}

Object.values(AREAS).flat().forEach(id=>{
  if(!seed.machines.find(m=>m.id===id))
    seed.machines.push({id,name:id,status:'Operando',runtime:0,cycles:0,availability:100,powerKwh:0,lastPowerOutage:'—',dailyTarget:MACHINE_TARGETS[id]||0});
});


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

if(!Array.isArray(state.db.kanban)) state.db.kanban=[];

if(!Array.isArray(state.db.reminders)) state.db.reminders=[];

if(!Array.isArray(state.db.technicalNotes)) state.db.technicalNotes=[];

if(!Array.isArray(state.db.dailyChecks)) state.db.dailyChecks=[];

if(!Array.isArray(state.db.pmChecks)) state.db.pmChecks=[];

if(!state.db.crew) state.db.crew={personasTotal:0,horasTurno:8,indirectoPct:15,reservaEmergenciaPct:10};

if(state.db.team){
 const drop=new Set(['Reporte diario','Carlos Méndez','Ana Torres','Luis Pérez','Sofía Ramírez']);
 state.db.team.forEach(t=>{
  const nombre=t[0];
  if(drop.has(nombre)||state.db.meal.employees.some(e=>e.nombre===nombre))return;
  const id=numero(state.db.meal.config.nextId)||(Math.max(0,...state.db.meal.employees.map(e=>numero(e.id)))+1);
  state.db.meal.employees.push({id,nombre,grupo:'A',turnoNoche:false,enCapacitacion:false,ausencias:'',ultimaFecha:'',vecesAsignado:0,activo:true,rol:t[1]||'Técnico',especialidad:t[2]||'General',estado:t[4]||'Disponible'});
  state.db.meal.config.nextId=id+1;
 });
 delete state.db.team;
}

// Asegura que existan todas las máquinas de MACHINE_DB y actualiza dailyTarget

Object.values(AREAS).flat().forEach(id=>{
  let m=state.db.machines.find(x=>x.id===id);
  if(!m){
    state.db.machines.push({id,name:id,status:'Operando',runtime:0,cycles:0,availability:100,powerKwh:0,lastPowerOutage:'—',dailyTarget:MACHINE_TARGETS[id]||0});
  } else {
    m.dailyTarget = MACHINE_TARGETS[id]||0;
  }
});

state.selectedMachine = '';
state.machinePeriod = 'day';
state.charts = {};

state.currentView = 'dashboard';

state.finCharts = {};

