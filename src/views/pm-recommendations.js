/** Módulo: views/pm-recommendations.js */

import { services } from '../core/services.js';

import { state } from '../core/state.js';

import { argJs, esc } from '../core/ui.js';

import { esFalla, leerCuenta } from '../domain/paros.js';

import { eventsInPeriod, numerosDe } from '../domain/production.js';

import { textoFallas, verHoras } from '../domain/ver-numeros.js';

// ================= RECOMENDACIONES AUTOMÁTICAS DE PREVENTIVO =================

export function renderPmRecommendations(){
  const period=document.getElementById('pmRecoPeriod')?.value||'month';
  const cuenta=leerCuenta(state.db);
  const evs=eventsInPeriod(null,period,true,state.dashRefDate).filter(x=>esFalla(x.clase,cuenta)); // un preventivo no es motivo para pedir otro
  const ranked=[...new Set(evs.map(x=>x.machine))].map(m=>({m,n:numerosDe([m],period,state.dashRefDate)})).sort((a,b)=>b.n.minDeFalla-a.n.minDeFalla).slice(0,6);
  const list=state.db.keywords||[];
  document.getElementById('pmRecoList').innerHTML=ranked.length?ranked.map(r=>{
    const evsM=evs.filter(x=>x.machine===r.m);
    const kw=list.map(k=>({k,n:evsM.filter(x=>(x.desc||'').toLowerCase().includes(k.toLowerCase())).length})).filter(x=>x.n>0).sort((a,b)=>b.n-a.n);
    const comp=kw.length?kw.slice(0,3).map(x=>x.k).join(', '):'sin componente identificado por palabra clave';
    return `<div class="item"><div class="flex"><strong>${esc(r.m)}</strong><span class="badge b-warn">${verHoras(r.n.minDeFalla)} · ${textoFallas(r.n)}</span></div>
      <div class="muted" style="font-size:13px;margin-top:4px">Componente(s) que más se repite(n): ${esc(comp)}. Sugerencia: agregar/adelantar un preventivo enfocado en ${esc(comp)} para esta máquina.</div>
      <div class="actions mt"><button class="btn" onclick="crearPmRecomendado(${argJs(r.m)},${argJs(comp)})">+ Crear como recomendación</button></div>
    </div>`;
  }).join(''):'<div class="empty">Sin fallas en el periodo para generar recomendaciones</div>';
}

/** Abre "Nuevo plan preventivo" con la máquina y la actividad recomendadas ya escritas. */
export function crearPmRecomendado(maquina,componentes){
  services.openModal('pm');
  setTimeout(()=>{
    document.getElementById('modalTitle').textContent='Nuevo plan preventivo (RECOMENDACIÓN)';
    const s=document.getElementById('p_m'); if(s) s.value=maquina;
    const n=document.getElementById('p_a'); if(n) n.value='(Recomendación) Revisión preventiva de '+componentes;
  },50);
}
