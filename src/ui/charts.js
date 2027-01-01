/** Módulo: ui/charts.js */
import { services } from '../core/services.js';

import { state } from '../core/state.js';

import { esc } from '../core/ui.js';

import { MACHINES, enAlcance } from '../domain/machines.js';

import { CLASES } from '../domain/paros.js';

import { eventsInPeriod, numerosDe, productionFromEvents } from '../domain/production.js';

import { textoAparte, textoFallas, verHoras } from '../domain/ver-numeros.js';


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

/** De qué son los paros de una máquina: «2 fallas, 1 preventivo» y «fallas 3.0 h, preventivo 1.0 h». n: lo que devolvió numerosDe. */
function desgloseClases(n){
  return {
    veces:[(n.fallas||n.vienen) && textoFallas(n), textoAparte(n)].filter(Boolean).join(', '),
    horas:Object.keys(CLASES).filter(c=>n.clases[c].min>0).map(c=>CLASES[c].toLowerCase()+' '+verHoras(n.clases[c].min)).join(', ')
  };
}

export function renderEventRankings(){
  const period=services.getDashPeriod();
  const evs=eventsInPeriod(null,period,true,state.dashRefDate), lista=MACHINES(), mapEv={}, mapMin={}, mapWaste={}, numeros={};
  const ids=[...enAlcance()].filter(id=>lista.includes(id)||evs.some(e=>e.machine===id)); // la FLEJADORA sin precisar, solo si tiene paros
  ids.forEach(id=>{const n=numeros[id]=numerosDe([id],period,state.dashRefDate);mapEv[id]=n.paros;mapMin[id]=n.total;mapWaste[id]=Number(productionFromEvents(eventsInPeriod(id,period,false,state.dashRefDate)).waste)||0;});
  const most=ids.length&&numeros[ids[0]].sinRegistros?[]:Object.entries(mapEv).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
  const least=[...most].sort((a,b)=>a[1]-b[1]||a[0].localeCompare(b[0]));
  const down=Object.entries(mapMin).filter(([,min])=>min>0).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
  const waste=Object.entries(mapWaste).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
  const renglon=t=>t?`<div class="muted" style="font-size:13px;margin-top:2px">${esc(t)}</div>`:'';
  const evHtml=a=>a.slice(0,5).map(([m,n],i)=>`<div class="item"><div class="flex"><span style="font-size:13px"><strong>${i+1}.</strong> ${esc(m)}</span><span class="badge ${n?'b-warn':'b-ok'}">${n} evento${n===1?'':'s'}</span></div>${renglon(desgloseClases(numeros[m]).veces)}</div>`).join('')||'<div class="empty">Sin datos en este periodo</div>';
  const downHtml=a=>a.slice(0,5).map(([m,mins],i)=>`<div class="item"><div class="flex"><span style="font-size:13px"><strong>${i+1}.</strong> ${esc(m)}</span><span class="badge b-bad">${verHoras(mins)}</span></div>${renglon(desgloseClases(numeros[m]).horas)}</div>`).join('')||'<div class="empty">Sin paros en este periodo</div>';
  const wasteHtml=a=>a.slice(0,5).map(([m,kg],i)=>`<div class="item"><div class="flex"><span style="font-size:13px"><strong>${i+1}.</strong> ${esc(m)}</span><span class="badge ${kg?'b-bad':'b-ok'}">${Math.round(kg).toLocaleString('es-MX')} kg</span></div></div>`).join('')||'<div class="empty">Sin datos de producción</div>';
  const put=(id,html)=>{const el=document.getElementById(id);if(el)el.innerHTML=html;};
  put('rankMost',evHtml(most));put('rankLeast',evHtml(least));put('rankDowntime',downHtml(down));put('rankWaste',wasteHtml(waste));
}

