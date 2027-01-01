/** Módulo: views/preventive.js — lista del día en el Dashboard. Sale del mismo registro que el tablero del mes (domain/preventivos.js). */
import { state } from '../core/state.js';

import { esc, escAttr, save, toast } from '../core/ui.js';

import { iso, nombreArea } from '../domain/machines.js';

import { aMano, delDia, esMarca, poner, preventivos, quitar } from '../domain/preventivos.js';

/** Marcas que las versiones anteriores dejaban solo en este equipo. Ya nadie las escribe: se enseñan en su día y no cuentan en el mes. */
function marcasDeAntes(date){try{return JSON.parse(localStorage.getItem('chiaplast-preventive-checklist-v1:'+date)||'{}')||{};}catch{return {};}}

export function togglePreventiveMachine(code,checked){
  const date=document.getElementById('preventiveChecklistDate')?.value||state.dashRefDate, fila=state.LIVE_MACHINE_DB.find(m=>m.code===code);
  if(!fila) return;
  const suyos=delDia(preventivos(state.db.pmChecks),date).get(fila.id)||[], formato=suyos.find(r=>!esMarca(r)&&r.estado==='liberada');
  if(checked) state.db.pmChecks=poner(state.db.pmChecks,aMano(fila.id,date),state.LIVE_MACHINE_DB);
  else if(formato) toast(code+' tiene '+(formato.folio?'el folio '+formato.folio:'un preventivo guardado')+' de ese día: no se quita desde aquí.'+(formato.folio?'':' Ábrelo en Preventivo, «Últimas ejecuciones», para quitarlo.'),'err');
  else state.db.pmChecks=suyos.filter(esMarca).reduce((checks,r)=>quitar(checks,r,state.LIVE_MACHINE_DB),state.db.pmChecks);
  if(checked||!formato) save(); // si no cupo, la casilla vuelve a como estaba
  renderPreventiveChecklist();
  [...document.querySelectorAll('#preventiveAreaChecklist input')].find(x=>x.dataset.machine===code)?.focus();
}

export function renderPreventiveChecklist(){
  const dateInput=document.getElementById('preventiveChecklistDate');if(!dateInput)return;
  if(!dateInput.value)dateInput.value=state.dashRefDate||iso(new Date());
  dateInput.onchange=()=>renderPreventiveChecklist();
  const date=dateInput.value,delMismo=delDia(preventivos(state.db.pmChecks),date),antes=marcasDeAntes(date),root=document.getElementById('preventiveAreaChecklist');
  if(!root)return;
  const hecha=m=>(delMismo.get(m.id)||[]).some(r=>r.estado==='liberada'), nota=m=>hecha(m)?'':delMismo.has(m.id)?'No liberada':antes[m.code]?'Marcada antes en este equipo':'';
  const grouped={};
  state.LIVE_MACHINE_DB.forEach(row=>{if(!row||!row.code)return;const area=row.area||'Otras';(grouped[area]||(grouped[area]=[])).push(row);});
  root.innerHTML=Object.entries(grouped).map(([area,machines])=>{
    const cuentan=machines.filter(m=>!m.fuera), done=cuentan.filter(hecha).length; // las que están por confirmar se enseñan, pero no cuentan
    return `<section class="preventive-area-card"><div class="preventive-area-head"><span>${esc(nombreArea(area))}</span><span class="badge ${done===cuentan.length?'b-ok':'b-warn'}">${done}/${cuentan.length}</span></div><div class="preventive-machine-list">${machines.map(m=>`<label class="preventive-machine-item ${hecha(m)?'is-done':''}"><input type="checkbox" data-machine="${escAttr(m.code)}" ${hecha(m)?'checked':''} onchange="togglePreventiveMachine(this.dataset.machine,this.checked)"><span>${esc(m.code)}${nota(m)?`<small>${nota(m)}</small>`:''}</span></label>`).join('')}</div></section>`;
  }).join('')||'<div class="empty">No hay máquinas en el área seleccionada.</div>';
  const summary=document.getElementById('preventiveChecklistSummary'), total=state.LIVE_MACHINE_DB.filter(hecha).length, viejas=state.LIVE_MACHINE_DB.filter(m=>antes[m.code]&&!hecha(m)).length;
  if(summary)summary.textContent=total+' equipo(s) con preventivo ese día · '+date+(viejas?' · '+viejas+' marcado(s) antes solo en este equipo: no cuentan en el mes. Márcalos otra vez si sí se hicieron.':'');
}
