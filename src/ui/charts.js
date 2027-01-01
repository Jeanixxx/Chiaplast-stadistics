/** Módulo: ui/charts.js */
import { services } from '../core/services.js';

import { state } from '../core/state.js';

import { esc } from '../core/ui.js';

import { MACHINES, enAlcance } from '../domain/machines.js';

import { CLASES } from '../domain/paros.js';

import { eventsInPeriod, productionFromEvents } from '../domain/production.js';


export function destroyCharts(){
  Object.values(state.charts).forEach(c=>{try{c.destroy()}catch{}});
  state.charts={};
  // También limpia gráficos financieros si se pide un refresh global
  Object.values(state.finCharts).forEach(c=>{try{c.destroy()}catch{}});
  state.finCharts={};
}

export function destroyFinCharts(){
  Object.values(state.finCharts).forEach(c=>{try{c.destroy()}catch{}});
  state.finCharts={};
}

export function safeChartDestroy(bag, key){
  if(bag&&bag[key]){ try{ bag[key].destroy(); }catch{} bag[key]=null; }
}

const NOMBRE_CLASE={falla:['falla','fallas'],preventivo:['preventivo','preventivos'],apagon:['apagón','apagones'],otro:['otro','otros']};

/** De qué son los paros de una máquina: «2 fallas, 1 preventivo» y «fallas 3.0 h, preventivo 1.0 h». */
function desgloseClases(evs){
  const por=Object.keys(CLASES).map(c=>({c,suyos:evs.filter(e=>e.clase===c)})).filter(x=>x.suyos.length);
  return {
    veces:por.map(({c,suyos})=>suyos.length+' '+NOMBRE_CLASE[c][suyos.length===1?0:1]).join(', '),
    horas:por.map(({c,suyos})=>[CLASES[c].toLowerCase(),suyos.reduce((a,e)=>a+(Number(e.minutes)||0),0)]).filter(([,min])=>min>0).map(([n,min])=>n+' '+(min/60).toFixed(1)+' h').join(', ')
  };
}

export function renderEventRankings(){
  const period=services.getDashPeriod();
  const evs=eventsInPeriod(null,period,true,state.dashRefDate), lista=MACHINES(), mapEv={}, mapMin={}, mapWaste={}, suyos={};
  const ids=[...enAlcance()].filter(id=>lista.includes(id)||evs.some(e=>e.machine===id)); // la FLEJADORA sin precisar, solo si tiene paros
  ids.forEach(id=>{mapEv[id]=0;mapMin[id]=0;mapWaste[id]=0;suyos[id]=[];});
  evs.forEach(e=>{
    if(mapEv[e.machine]===undefined)return;
    suyos[e.machine].push(e);
    mapEv[e.machine]++;
    mapMin[e.machine]+=(Number(e.minutes)||0);
  });
  ids.forEach(id=>{mapWaste[id]=Number(productionFromEvents(eventsInPeriod(id,period,false,state.dashRefDate)).waste)||0;});
  const most=Object.entries(mapEv).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
  const least=[...most].sort((a,b)=>a[1]-b[1]||a[0].localeCompare(b[0]));
  const down=Object.entries(mapMin).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
  const waste=Object.entries(mapWaste).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
  const renglon=t=>t?`<div class="muted" style="font-size:13px;margin-top:2px">${esc(t)}</div>`:'';
  const evHtml=a=>a.slice(0,5).map(([m,n],i)=>`<div class="item"><div class="flex"><span style="font-size:13px"><strong>${i+1}.</strong> ${esc(m)}</span><span class="badge ${n?'b-warn':'b-ok'}">${n} evento${n===1?'':'s'}</span></div>${renglon(desgloseClases(suyos[m]).veces)}</div>`).join('')||'<div class="empty">Sin datos en este periodo</div>';
  const downHtml=a=>a.slice(0,5).map(([m,mins],i)=>`<div class="item"><div class="flex"><span style="font-size:13px"><strong>${i+1}.</strong> ${esc(m)}</span><span class="badge ${mins?'b-bad':'b-ok'}">${(mins/60).toFixed(1)} h</span></div>${renglon(desgloseClases(suyos[m]).horas)}</div>`).join('')||'<div class="empty">Sin paros en este periodo</div>';
  const wasteHtml=a=>a.slice(0,5).map(([m,kg],i)=>`<div class="item"><div class="flex"><span style="font-size:13px"><strong>${i+1}.</strong> ${esc(m)}</span><span class="badge ${kg?'b-bad':'b-ok'}">${Math.round(kg).toLocaleString('es-MX')} kg</span></div></div>`).join('')||'<div class="empty">Sin datos de producción</div>';
  const put=(id,html)=>{const el=document.getElementById(id);if(el)el.innerHTML=html;};
  put('rankMost',evHtml(most));put('rankLeast',evHtml(least));put('rankDowntime',downHtml(down));put('rankWaste',wasteHtml(waste));
}

