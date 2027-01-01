/** Módulo: domain/production.js */

import { state } from '../core/state.js';

import { MACHINE_TARGETS, allMachineIds, enAlcance, filaDe, isAllAreas, iso, parseKg, parseLocalDate } from './machines.js';

import { armarParos, descansaEse, enFechas, horasDeArea, indicadores, leerCuenta } from './paros.js';

import { numerosAnteriores, porQueCambio } from './numeros-anteriores.js';

import { SIN_PRECISAR, kgDe } from './catalogo.js';

import { verHoras } from './ver-numeros.js';

state.finData = {
  machine:'',
  costoRefaccion:null,
  horasHombre:null,
  costoHora:null,
  perdidaProdHora:null,
  multas:0,
  costoTotal:null,
  ahorro:null,
  porcentajeAhorro:null,
  faltan:[]
};

state.dashRefDate = iso(new Date());

// fecha de referencia del dashboard

export function periodRange(period, refDate){
  const ref=parseLocalDate(refDate||state.dashRefDate);
  let start=new Date(ref.getFullYear(), ref.getMonth(), ref.getDate(), 0, 0, 0, 0);
  let end=new Date(ref.getFullYear(), ref.getMonth(), ref.getDate(), 23, 59, 59, 999);
  if(period==='week'){
    // semana completa (lun-dom) que contiene refDate
    const day=(ref.getDay()+6)%7; // 0=lunes
    start=new Date(ref.getFullYear(), ref.getMonth(), ref.getDate()-day, 0, 0, 0, 0);
    end=new Date(start.getFullYear(), start.getMonth(), start.getDate()+6, 23, 59, 59, 999);
  } else if(period==='month'){
    start=new Date(ref.getFullYear(), ref.getMonth(), 1, 0, 0, 0, 0);
    end=new Date(ref.getFullYear(), ref.getMonth()+1, 0, 23, 59, 59, 999);
  }
  return {start, end};
}

export function periodMinutes(period, refDate){
  const {start,end}=periodRange(period, refDate);
  return Math.max(1, Math.round((end-start)/60000)+1);
}

export function eventDate(ev){
  return parseLocalDate(ev.date);
}

// ---------- Paros: todas las pantallas leen de aquí ----------

let armado=null;
/**
 * { paros, renglones } de la base, armados una sola vez por cada cambio guardado. Cada paro lleva .vista: el evento tal como se
 * enseña, con sus minutos y .paro para abrirlo. Las vistas son copias: para cambiar un paro, features/paros.js.
 */
export function parosActuales(){
  const db=state.db, n=k=>db[k]?.length||0;
  if(armado && armado.db===db && armado.json===state._prevDbJson && armado.n===n('events')+'/'+n('workOrders')+'/'+n('history')) return armado;
  armado={db, json:state._prevDbJson, n:n('events')+'/'+n('workOrders')+'/'+n('history'), ...armarParos(db)};
  armado.conRegistros=new Map();
  armado.porMaquina=new Map();
  armado.paros.forEach(p=>{
    p.vista={...p.evento, minutes:p.minutos, clase:p.clase};
    Object.defineProperty(p.vista,'paro_',{value:p});
    const m=p.evento.machine;
    if(armado.porMaquina.has(m)) armado.porMaquina.get(m).push(p); else armado.porMaquina.set(m,[p]);
  });
  return armado;
}
/** Después de cambiar la base sin guardar todavía. */
export function olvidarParos(){ armado=null; }

/** Lo de esas fechas, como eventos. Un paro de varios días trae solo los minutos de los días pedidos (trozos) y su kg va en su primer día. */
function vistasEnFechas(paros, desde, hasta){
  return enFechas(paros, desde, hasta).map(({paro,min,trozos,empieza})=>{
    if(trozos.length===paro.trozos.length && trozos.length===1) return paro.vista;
    const v={...paro.vista, minutes:min, trozos, parte:trozos.length<paro.trozos.length, ...(empieza?{}:{date:trozos[0].dia, kgTarget:0, kgActual:0})};
    Object.defineProperty(v,'paro_',{value:paro.vista.paro_});
    return v;
  });
}

const fechasDe=(period, refDate)=>{ const {start,end}=periodRange(period, refDate||state.dashRefDate); return [iso(start),iso(end)]; };

/** Paros del periodo. Los repetidos que se juntaron no salen; las órdenes con horas y sin paro sí. */
export function eventsInPeriod(machineId, period, areaOnly, refDate){
  const {paros,porMaquina}=parosActuales(), suya=machineId||state.selectedMachine;
  let lista=suya?porMaquina.get(suya)||[]:paros;
  if(areaOnly){ const scopeIds=enAlcance(); lista=lista.filter(p=>scopeIds.has(p.evento.machine)); }
  return vistasEnFechas(lista, ...fechasDe(period, refDate));
}

export function downtimeMinutes(evs){ return evs.reduce((a,x)=>a+(Number(x.minutes)||0),0); }

/** Minutos de un evento en cada día: [{ dia, min }]. */
export const diasDe=ev=>ev.trozos||[{dia:iso(eventDate(ev)),min:Number(ev.minutes)||0}];

/** true si alguna máquina de la planta, esté o no en la lista, tiene un paro en esas fechas. */
function hayRegistros(desde, hasta){
  const {paros,conRegistros}=parosActuales(), k=desde+hasta;
  if(!conRegistros.has(k)) conRegistros.set(k, enFechas(paros, desde, hasta).length>0);
  return conRegistros.get(k);
}

/** Paro total, MTTR, MTBF y disponibilidad (ver indicadores). ids: máquinas; sin ids, la elegida o las del área. fechas: [desde, hasta] en vez del periodo. */
export function numerosDe(ids, period, refDate, fechas){
  const pedidas=[...new Set(ids||(state.selectedMachine?[state.selectedMachine]:enAlcance()))];
  // Una máquina «fuera» vista sola sí tiene su disponibilidad; en un área o en la planta no entra.
  const maquinas=pedidas.map(id=>{ const fila=filaDe(id); return {id, area:fila?.area||'', soloSuma:id===SIN_PRECISAR, fuera:pedidas.length>1 && !!fila?.fuera}; });
  const [desde,hasta]=fechas||fechasDe(period, refDate), cuenta=leerCuenta(state.db), {porMaquina}=parosActuales();
  return {...indicadores({paros:maquinas.flatMap(m=>porMaquina.get(m.id)||[]), maquinas, desde, hasta, hoy:iso(new Date()), cuenta, hayRegistros:hayRegistros(desde,hasta)}), cuenta, maquinas, desde, hastaPeriodo:hasta};
}

/** Los mismos de los 90 días que terminan con el periodo: en un día o una semana casi nunca hay dos fallas que comparar. */
export function en90Dias(n){
  const desde=parseLocalDate(n.hasta);
  desde.setDate(desde.getDate()-89);
  return numerosDe(n.maquinas.map(m=>m.id), '', '', [iso(desde), n.hasta]);
}
/** El periodo es de una semana o menos. */
export const esCorto=n=>parseLocalDate(n.hastaPeriodo)-parseLocalDate(n.desde)<7*86400000;

/** Los mismos números como los daba la 1.5.0. n: lo que devolvió numerosDe. Solo para enseñarlos junto a los nuevos. */
export const numerosDeAntes=n=>numerosAnteriores(state.db.events, new Set(n.maquinas.map(m=>m.id)), n.desde, n.hastaPeriodo);

/** Qué regla movió ese número (ver porQueCambio). */
export const razonesDe=(que, n)=>porQueCambio({que, eventos:state.db.events, paros:parosActuales().paros, maquinas:n.maquinas, desde:n.desde, hasta:n.hastaPeriodo, hoy:iso(new Date()), cuenta:n.cuenta, hayRegistros:!n.sinRegistros});

/** Paros del periodo que no entran en ningún total: su máquina no está en la Base de máquinas, o no traen máquina. */
export function fueraDeLista(period, refDate){
  const lista=new Set([...allMachineIds(),SIN_PRECISAR]);
  const evs=vistasEnFechas(parosActuales().paros.filter(p=>!lista.has(p.evento.machine)), ...fechasDe(period, refDate));
  return {minutes:downtimeMinutes(evs), paros:evs.length, maquinas:[...new Set(evs.map(x=>x.machine||'SIN ASIGNAR'))]};
}

/** «Fuera de lista: X h» para poner junto al total; en un área dice que es de toda la planta. '' si no hay o si se ve una máquina. */
export function textoFueraDeLista(period, refDate){
  if(state.selectedMachine) return '';
  const {minutes}=fueraDeLista(period, refDate), horas=verHoras(minutes);
  if(!(minutes>0)) return '';
  return isAllAreas()?'Fuera de lista: '+horas:'Hay '+horas+' fuera de lista en la planta';
}

/** Paros de una FLEJADORA que no se sabe cuál era. Suman en el total de la planta, no en el de un área. */
export function sinPrecisar(period, refDate){
  const evs=vistasEnFechas(parosActuales().porMaquina.get(SIN_PRECISAR)||[], ...fechasDe(period, refDate));
  return {minutes:downtimeMinutes(evs), paros:evs.length};
}

/** Kg de un evento: Dato 1 es el objetivo y Dato 2 el desperdicio; lo real es la resta. '' si no trae kg. */
export function textoKg(ev){
  const objetivo=parseKg(ev.kgTarget), desperdicio=Math.max(0,parseKg(ev.kgActual)), kg=n=>n.toLocaleString('es-MX',{maximumFractionDigits:0});
  if(!objetivo && !desperdicio) return '';
  return (objetivo?`Kg real ${kg(Math.max(0,objetivo-desperdicio))} / obj ${kg(objetivo)} · `:'')+`Desperdicio ${kg(desperdicio)} kg`;
}

export function productionFromEvents(evs){
  // Método A (reporte diario): Dato1=objetivo, Dato2=muerto reportado.
  // Por máquina+día se toma el máximo reportado para evitar duplicar el dato diario.
  const map={};
  evs.forEach(x=>{
    const day=iso(eventDate(x));
    const key=x.machine+'|'+day;
    if(!map[key]) map[key]={machine:x.machine,day,target:0,dead:0};
    const t=parseKg(x.kgTarget), d=parseKg(x.kgActual);
    if(t>map[key].target) map[key].target=t;
    if(d>map[key].dead) map[key].dead=d;
  });
  const rows=Object.values(map).map(v=>({
    ...v,
    dead:Math.max(0,v.dead),
    actual:Math.max(0,v.target-v.dead)
  }));
  let target=0, actual=0, waste=0;
  rows.forEach(v=>{ target+=v.target; actual+=v.actual; waste+=v.dead; });
  const byDay={};
  rows.forEach(v=>{
    if(!byDay[v.day]) byDay[v.day]={day:v.day,target:0,actual:0,waste:0,dead:0};
    byDay[v.day].target+=v.target;
    byDay[v.day].actual+=v.actual;
    byDay[v.day].waste+=v.dead;
    byDay[v.day].dead+=v.dead;
  });
  const days=Object.values(byDay).sort((a,b)=>a.day.localeCompare(b.day));
  return {target, actual, waste, dead:waste, days, rows, source:'reported'};
}

/** Método B: kg estimados a partir de capacidad diaria (base de máquinas) × fracción de paro.
 *  sinKg: máquinas con paro que no tienen kg capturados; no entran en la cuenta.
 *  Fórmula por evento: dailyKg * (minutos / minutos que trabaja el área al día). Suma por máquina/día.
 *  Puede diferir del Método A (reporte diario) — es esperado. */

function productionFromCapacityAndDowntime(evs){
  // La capacidad es de un día de trabajo del área: perder todas sus horas es perder todos sus kg.
  const cuenta=leerCuenta(state.db), map={};
  (evs||[]).forEach(x=>{
    const machine=x.machine;
    if(!machine || machine==='SIN ASIGNAR') return;
    diasDe(x).forEach(({dia:day,min})=>{
      if(descansaEse(cuenta,filaDe(machine)?.area,day)) return; // ese día no se iba a producir
      const key=machine+'|'+day;
      if(!map[key]) map[key]={machine,day,dailyKg:kgDe(MACHINE_TARGETS[machine]),minutes:0};
      map[key].minutes+=min;
    });
  });
  let estWaste=0, estTarget=0, estActual=0;
  // Una máquina sin dato de kg no se cuenta como si produjera 0: se aparta y se dice cuáles son.
  const sinKg=[...new Set(Object.values(map).filter(v=>v.dailyKg===null && v.minutes>0).map(v=>v.machine))];
  const rows=Object.values(map).filter(v=>v.dailyKg!==null).map(v=>{
    const frac=Math.min(1, Math.max(0, v.minutes/(horasDeArea(cuenta,filaDe(v.machine)?.area)*60)));
    const waste=v.dailyKg*frac;
    const target=v.dailyKg; // capacidad del día
    const actual=Math.max(0, target-waste);
    estWaste+=waste; estTarget+=target; estActual+=actual;
    return {...v, waste, target, actual, dead:waste};
  });
  const byDay={};
  rows.forEach(v=>{
    if(!byDay[v.day]) byDay[v.day]={day:v.day,target:0,actual:0,waste:0};
    byDay[v.day].target+=v.target;
    byDay[v.day].actual+=v.actual;
    byDay[v.day].waste+=v.waste;
  });
  return {
    target:estTarget, actual:estActual, waste:estWaste, dead:estWaste,
    days:Object.values(byDay).sort((a,b)=>a.day.localeCompare(b.day)),
    rows, sinKg, source:'estimated'
  };
}

export function productionHybrid(evs){
  const reported=productionFromEvents(evs);
  const estimated=productionFromCapacityAndDowntime(evs);
  // Si hay kg reportados en el periodo, prioriza reporte; si no, usa estimación por capacidad×paro
  const useReported=reported.target>0 || reported.waste>0;
  return {
    ... (useReported?reported:estimated),
    reported, estimated, useReported
  };
}

