/** Módulo: views/backlog.js */
import { services } from '../core/services.js';
import { Chart } from '../vendor.js';

import { predecirProximaFalla } from '../domain/predictions.js';
import { cuandoFalla, deDonde } from '../domain/proxima-falla.js';
import { state } from '../core/state.js';

import { argJs, badge, esc, escAttr, save, toast } from '../core/ui.js';

import { camposClasificacion } from '../domain/failure-classifier.js';

import { MACHINE_TARGETS, allMachineIds, filaDe, isAllAreas, nombreArea } from '../domain/machines.js';

import { kgDe } from '../domain/catalogo.js';
import { numero } from '../domain/saneo.js';
import { idDe } from '../data/registros.js';

import { preventivos } from '../domain/preventivos.js';

import { eventsInPeriod, fueraDeLista, numerosDe, productionHybrid, sinPrecisar, textoFueraDeLista } from '../domain/production.js';

import { tarjeta, tarjetaDeFallas, tarjetaSimple, verHoras } from '../features/formulas.js';

import { safeChartDestroy } from '../ui/charts.js';


// ================= BACKLOG SMRP 5.4.9 (READY BACKLOG) =================

export function guardarCrew(){
  state.db.crew={
    personasTotal:Number(document.getElementById('cr_personas').value)||0,
    horasSemanaPersona:Number(document.getElementById('cr_horas').value)||0,
    indirectoPct:Number(document.getElementById('cr_indirecto').value)||0,
    reservaEmergenciaPct:Number(document.getElementById('cr_reserva').value)||0
  };
  if(!save()) return;
  renderBacklog();toast('Capacidad de cuadrilla guardada');
}

export function backlogToggleReady(id,checked){
  const wo=state.db.workOrders.find(x=>(idDe(x)||x.id)===id);
  if(!wo)return;
  wo.ready=checked;save();renderBacklog(); // si no se guardó, la casilla vuelve a como estaba
}

function getBacklogStats(){
  const abiertas=(state.db.workOrders||[]).filter(x=>x.status!=='Cerrada');
  const readyWork=abiertas.filter(x=>x.ready).reduce((a,x)=>a+(Number(x.downtime)||0),0);
  const c=state.db.crew||{};
  const netCapacity=Math.max(0,numero(c.personasTotal)*(numero(c.horasSemanaPersona)||numero(c.horasTurno)||8)*(1-numero(c.indirectoPct)/100)*(1-numero(c.reservaEmergenciaPct)/100));
  const ratio=netCapacity>0?readyWork/netCapacity:0;
  const criticas=abiertas.filter(x=>{
    const p=String(x.priority||'').toLowerCase();
    return p.includes('crít')||p.includes('crit')||p.includes('alta');
  });
  return {abiertas,readyWork,netCapacity,ratio,criticas};
}

/** Kg estimados; si ninguna de las máquinas con paro tiene kg capturados, no hay nada que calcular. */
const kgEstimados=est=>est.sinKg.length && !est.rows.length?'sin dato':est.waste.toLocaleString('es-MX',{maximumFractionDigits:0});
const textoSinKg=est=>est.sinKg.length?' · sin dato de kg, no entran: '+est.sinKg.slice(0,6).join(', ')+(est.sinKg.length>6?'…':''):'';

/** Preventivos con folio de esa máquina en las fechas del periodo. Van aparte: lo que se paró por ellos se captura como paro. */
function textoDeFolios(fila, n){
  const suyos=fila?preventivos(state.db.pmChecks).filter(r=>r.folio && r.maquinaId===fila.id && r.tipo!=='correctivo' && !r.alcance && r.fecha>=n.desde && r.fecha<=n.hastaPeriodo):[];
  if(!suyos.length) return '';
  const con=suyos.filter(r=>r.minutos!==null), sin=suyos.length-con.length;
  return 'Preventivos con folio en el periodo: '+suyos.length+(con.length?', '+verHoras(con.reduce((a,r)=>a+r.minutos,0)):'')+(sin?', '+sin+' sin duración':'')+'; no se suman al paro';
}

/** Renglón de un paro: al tocarlo se abre. El botón de la fecha es para el teclado; el toque llega al renglón. */
const filaDeParo=e=>`<tr class="paro-fila" onclick="window.abrirParo?.(${argJs(e.paro_.clave)})"><td><button type="button" class="enlace" aria-label="${escAttr('Abrir el paro del '+e.date)}">${esc(e.date)}</button></td><td>${esc(e.type)}</td><td>${Number(e.minutes)||0}${e.parte?` <span class="muted">de ${e.paro_.minutos}</span>`:''}</td><td>${esc(e.componente||'—')}</td><td>${esc(e.desc)}</td></tr>`;

export function renderSemanaPlanta(){
  const period=services.getDashPeriod();
  const evs=eventsInPeriod(null, period, true, state.dashRefDate);
  const n=numerosDe(null, period, state.dashRefDate);
  const hybrid=productionHybrid(evs);
  const bk=getBacklogStats();
  const byM={};
  evs.forEach(e=>{
    if(!e.machine) return;
    if(!byM[e.machine]) byM[e.machine]={m:e.machine,minutes:0,n:0};
    byM[e.machine].minutes+=Number(e.minutes)||0;
    byM[e.machine].n++;
  });
  const topM=Object.values(byM).sort((a,b)=>b.minutes-a.minutes).slice(0,5);
  const byC={};
  evs.forEach(e=>{
    let c=e.componente;
    if((!c||c==='No especificado')&&e.desc){ Object.assign(e,camposClasificacion(e.desc)); c=e.componente; }
    if(!c||c==='No especificado') c='(sin clasificar)';
    byC[c]=(byC[c]||0)+1;
  });
  const topC=Object.entries(byC).sort((a,b)=>b[1]-a[1]).slice(0,5);

  const areaTxt=isAllAreas()?'Toda la planta':nombreArea(state.currentArea);
  const fuera=textoFueraDeLista(period, state.dashRefDate);
  const avisoFuera=document.getElementById('spFuera');
  if(avisoFuera){
    const f=fuera?fueraDeLista(period, state.dashRefDate):null;
    const s=state.selectedMachine?null:sinPrecisar(period, state.dashRefDate);
    avisoFuera.innerHTML=(s?.paros?`<div class="notice"><strong>${(s.minutes/60).toFixed(1)} h</strong> en ${s.paros} paro${s.paros===1?'':'s'} de una FLEJADORA que no se sabe cuál era. ${isAllAreas()?'Sí suma en el total de la planta.':'No suma en ningún área, solo en el total de la planta.'} Di cuál era en Base de máquinas.</div>`:'')+(f?`<div class="notice"><strong>${esc(fuera)}</strong> en ${f.paros} paro${f.paros===1?'':'s'} de ${esc(f.maquinas.slice(0,12).join(', '))}${f.maquinas.length>12?'…':''}. No se suma al paro total: esas máquinas no están dadas de alta en Base de máquinas.</div>`:'');
  }
  const kpis=document.getElementById('spKpis');
  if(kpis){
    kpis.innerHTML=tarjetaSimple('Alcance',areaTxt,state.selectedMachine||'Todas las máquinas')+tarjeta('total',n,'',{antes:true,mas:fuera?' · '+fuera:''})+tarjetaDeFallas(n)
      +['mttr','mtbf','disponibilidad'].map(que=>tarjeta(que,n,'',{antes:true})).join('')+[
      ['Kg desperdiciados A (reportado)',hybrid.reported.waste.toLocaleString('es-MX',{maximumFractionDigits:0}),'Dato 2 del reporte diario'],
      ['Kg desperdiciados B (estimado)',kgEstimados(hybrid.estimated),'Capacidad × paro'+textoSinKg(hybrid.estimated)],
      ['Backlog ratio',bk.ratio.toFixed(2)+' sem.',bk.ratio>=2&&bk.ratio<=4?'En meta 2–4':'Fuera de meta'],
      ['OT críticas',bk.criticas.length,bk.abiertas.length+' OT abiertas']
    ].map(x=>tarjetaSimple(...x)).join('');
  }

  document.getElementById('spTopMachines').innerHTML=topM.length?topM.map((r,i)=>`
    <div class="item"><div class="flex"><span><strong>${i+1}. ${esc(r.m)}</strong></span>
      <span class="badge b-warn">${(r.minutes/60).toFixed(1)} h · ${r.n} ev.</span></div>
      <div class="progress mt"><span style="width:${Math.min(100,topM[0].minutes?r.minutes/topM[0].minutes*100:0)}%"></span></div>
    </div>`).join(''):'<div class="empty">Sin paro en el periodo</div>';

  document.getElementById('spTopComps').innerHTML=topC.length?topC.map(([c,n],i)=>`
    <div class="item"><div class="flex"><span><strong>${i+1}. ${esc(c)}</strong></span><span class="badge b-info">${n}×</span></div></div>`).join(''):'<div class="empty">Sin componentes clasificados</div>';

  document.getElementById('spCritOt').innerHTML=bk.criticas.length?bk.criticas.slice(0,10).map(x=>`
    <div class="item"><div class="flex"><strong>${esc(x.id)} · ${esc(x.machine)}</strong>${badge(x.priority)}</div>
      <div style="font-size:13px;margin-top:4px">${esc(x.fault)}</div>
      <div class="muted" style="font-size:13px">${esc(x.date)} · ${Number(x.downtime)||0} h · ${x.ready?'Listo':'No listo'}</div>
    </div>`).join(''):'<div class="success">No hay OT de prioridad alta/crítica abiertas</div>';

  const ratioBadge=bk.ratio>=2&&bk.ratio<=4?'b-ok':bk.ratio<2?'b-warn':'b-bad';
  document.getElementById('spBacklog').innerHTML=`
    <div class="item"><div class="flex"><span>Ready Work</span><strong>${bk.readyWork.toFixed(1)} h</strong></div></div>
    <div class="item"><div class="flex"><span>Net Crew Capacity</span><strong>${bk.netCapacity.toFixed(1)} h/sem</strong></div></div>
    <div class="item"><div class="flex"><span>Ready Backlog Ratio</span><span class="badge ${ratioBadge}">${bk.ratio.toFixed(2)} semanas</span></div>
      <div class="muted" style="font-size:13px;margin-top:4px">Referencia SMRP sana: 2 a 4 semanas. ${bk.netCapacity<=0?'Configura la cuadrilla en Backlog.':''}</div>
    </div>`;

  // Comparativo A vs B
  const rep=hybrid.reported, est=hybrid.estimated;
  const delta=est.waste-rep.waste;
  document.getElementById('spKgCompare').innerHTML=[
    ['Método A (reportado)',rep.waste.toLocaleString('es-MX',{maximumFractionDigits:0})+' kg','Objetivo: '+rep.target.toLocaleString('es-MX',{maximumFractionDigits:0})],
    ['Método B (estimado)',kgEstimados(est)+(kgEstimados(est)==='sin dato'?'':' kg'),'Capacidad×paro del periodo'+textoSinKg(est)],
    ['Diferencia B − A',delta.toLocaleString('es-MX',{maximumFractionDigits:0})+' kg',delta===0?'Coinciden':(delta>0?'Estimado mayor':'Reportado mayor')],
    ['Método activo en KPI',hybrid.useReported?'A':'B','Dashboard usa el que tenga datos de kg reportados si existen']
  ].map(x=>`<div class="card kpi"><div class="label">${esc(x[0])}</div><div class="value" style="font-size:20px">${esc(x[1])}</div><div class="sub">${esc(x[2])}</div></div>`).join('');

  safeChartDestroy(state.charts,'spKg');
  const ctx=document.getElementById('spKgChart');
  if(ctx){
    state.charts.spKg=new Chart(ctx,{
      type:'bar',
      data:{labels:['Desperdicio kg','Objetivo / capacidad kg','Producción útil kg'],
        datasets:[
          {label:'A · Reporte diario',data:[rep.waste,rep.target,rep.actual],backgroundColor:'#2b7cb8'},
          {label:'B · Capacidad × paro',data:[est.waste,est.target,est.actual],backgroundColor:'#c98a12'}
        ]},
      options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{position:'bottom'}},scales:{y:{beginAtZero:true}}}
    });
  }
  // Tabla por máquina (top 12 por estimado o reportado)
  const map={};
  rep.rows.forEach(r=>{
    if(!map[r.machine]) map[r.machine]={machine:r.machine,repW:0,repT:0,estW:0,estT:0};
    map[r.machine].repW+=r.dead||r.waste||0; map[r.machine].repT+=r.target||0;
  });
  est.rows.forEach(r=>{
    if(!map[r.machine]) map[r.machine]={machine:r.machine,repW:0,repT:0,estW:0,estT:0};
    map[r.machine].estW+=r.waste||0; map[r.machine].estT+=r.target||0;
  });
  est.sinKg.forEach(m=>{ (map[m] ||= {machine:m,repW:0,repT:0,estW:0,estT:0}).sinKg=true; });
  const rows=Object.values(map).sort((a,b)=>(b.estW+b.repW)-(a.estW+a.repW)).slice(0,15);
  document.getElementById('spKgTable').innerHTML=rows.length?`<table><thead><tr><th>Máquina</th><th>Kg A desperdicio</th><th>Kg B desperdicio</th><th>Capacidad/obj A</th><th>Capacidad B</th></tr></thead>
    <tbody>${rows.map(r=>`<tr><td><strong>${esc(r.machine)}</strong></td><td>${r.repW.toLocaleString('es-MX',{maximumFractionDigits:0})}</td><td>${r.sinKg?'sin dato':r.estW.toLocaleString('es-MX',{maximumFractionDigits:0})}</td><td>${r.repT.toLocaleString('es-MX',{maximumFractionDigits:0})}</td><td>${r.sinKg?'sin dato':r.estT.toLocaleString('es-MX',{maximumFractionDigits:0})}</td></tr>`).join('')}</tbody></table>`
    :'<div class="empty">Sin datos de kg ni de paro para comparar</div>';
}

export function fillFichaMachineSelect(){
  const sel=document.getElementById('fichaMachineSelect');
  if(!sel) return;
  const ids=allMachineIds();
  const cur=sel.value||state.selectedMachine||ids[0]||'';
  sel.innerHTML=ids.map(id=>`<option value="${escAttr(id)}">${esc(id)}</option>`).join('')||'<option value="">—</option>';
  if(cur&&ids.includes(cur)) sel.value=cur;
}

/** Botón «Usar máquina del filtro» de la Ficha. */
export function fichaUsarFiltro(){
  if(!state.selectedMachine){ toast('Elige una máquina en el filtro de arriba','err'); return; }
  const sel=document.getElementById('fichaMachineSelect');
  if(sel) sel.value=state.selectedMachine;
  renderFichaMaquina();
}

export function renderFichaMaquina(){
  fillFichaMachineSelect();
  const mid=document.getElementById('fichaMachineSelect')?.value||state.selectedMachine||'';
  const box=document.getElementById('fichaContent');
  if(!box) return;
  if(!mid){ box.innerHTML='<div class="empty">Selecciona una máquina</div>'; return; }
  const period=services.getDashPeriod();
  const evs=eventsInPeriod(mid, period, false, state.dashRefDate);
  const n=numerosDe([mid], period, state.dashRefDate);
  const daily=kgDe(MACHINE_TARGETS[mid]), fila=filaDe(mid);
  const hybrid=productionHybrid(evs);
  const pred=typeof predecirProximaFalla==='function'?predecirProximaFalla(mid):null;
  const comps={};
  evs.forEach(e=>{
    let c=e.componente; if((!c||c==='No especificado')&&e.desc){Object.assign(e,camposClasificacion(e.desc));c=e.componente;}
    if(c&&c!=='No especificado') comps[c]=(comps[c]||0)+1;
  });
  const topComp=Object.entries(comps).sort((a,b)=>b[1]-a[1]).slice(0,5);
  const ots=(state.db.workOrders||[]).filter(x=>x.machine===mid&&x.status!=='Cerrada');
  const pms=(state.db.pm||[]).filter(p=>p[0]===mid).slice(0,8);
  const area=nombreArea(fila?.area)||'—', folios=textoDeFolios(fila, n);

  box.innerHTML=`
  <div class="grid kpis" style="grid-template-columns:repeat(auto-fit,minmax(130px,1fr))">
    ${tarjetaSimple('Máquina',mid,'Área '+area+(fila?.porConfirmar?' · Por confirmar':''))}
    ${tarjetaSimple('Capacidad',daily===null?'sin dato':daily.toLocaleString('es-MX'),'kg / día')}
    ${tarjeta('disponibilidad',n,mid,{antes:true})}
    ${tarjeta('total',n,mid,{antes:true})}
    ${tarjetaDeFallas(n)}
    ${tarjeta('mtbf',n,mid,{antes:true})}
    ${tarjeta('mttr',n,mid,{antes:true})}
  </div>
  ${folios?`<p class="muted mt" id="fichaFolios">${esc(folios)}</p>`:''}
  <div class="grid layout2 mt">
    <div class="card">
      <div class="section-title">Kg en el periodo</div>
      <div class="item"><div class="flex"><span>Método A (reportado)</span><strong>${hybrid.reported.waste.toLocaleString('es-MX',{maximumFractionDigits:0})} kg desp.</strong></div></div>
      <div class="item"><div class="flex"><span>Método B (estimado)</span><strong>${kgEstimados(hybrid.estimated)==='sin dato'?'sin dato de kg por día':kgEstimados(hybrid.estimated)+' kg desp.'}</strong></div></div>
      <div class="muted" style="font-size:13px;margin-top:6px">Útil / obj A: ${hybrid.reported.actual.toLocaleString('es-MX',{maximumFractionDigits:0})} / ${hybrid.reported.target.toLocaleString('es-MX',{maximumFractionDigits:0})}</div>
      ${pred?`<div class="notice mt">Por sus fallas anteriores ${cuandoFalla(pred)} · ${deDonde(pred)}</div>`:''}
    </div>
    <div class="card">
      <div class="section-title">Componentes más frecuentes</div>
      ${topComp.length?topComp.map(([c,n])=>`<div class="item"><div class="flex"><span>${esc(c)}</span><span class="badge b-info">${n}×</span></div></div>`).join(''):'<div class="empty">Sin componentes clasificados</div>'}
    </div>
  </div>
  <div class="grid layout2 mt">
    <div class="card">
      <div class="section-title">OT abiertas</div>
      ${ots.length?ots.map(x=>`<div class="item"><div class="flex"><strong>${esc(x.id)}</strong>${badge(x.priority)}</div><div style="font-size:13px">${esc(x.fault)}</div></div>`).join(''):'<div class="success">Sin OT abiertas</div>'}
    </div>
    <div class="card">
      <div class="section-title">Planes preventivos</div>
      ${pms.length?`<table><thead><tr><th>Actividad</th><th>Frecuencia</th><th>Próxima</th><th>Estado</th></tr></thead><tbody>
        ${pms.map(p=>`<tr><td>${esc(p[1])}</td><td>${esc(p[2])}</td><td>${esc(p[4])}</td><td>${badge(p[5])}</td></tr>`).join('')}
      </tbody></table>`:'<div class="empty">Sin PM registrados para esta máquina</div>'}
    </div>
  </div>
  <div class="card mt">
    <div class="section-title">Últimos eventos</div>
    ${evs.length?`<table><thead><tr><th>Fecha</th><th>Tipo</th><th>Min</th><th>Componente</th><th>Descripción</th></tr></thead><tbody>
      ${[...evs].sort((a,b)=>String(b.date).localeCompare(String(a.date))).slice(0,15).map(filaDeParo).join('')}
    </tbody></table>`:'<div class="empty">Sin eventos en el periodo</div>'}
  </div>`;
}

export function renderTableroCompra(){
  const period=services.getDashPeriod();
  const evs=eventsInPeriod(null, period, true, state.dashRefDate);
  const map={};
  evs.forEach(e=>{
    let c=e.componente;
    if((!c||c==='No especificado')&&e.desc){ Object.assign(e,camposClasificacion(e.desc)); c=e.componente; }
    if(!c||c==='No especificado') return;
    if(!map[c]) map[c]={comp:c,n:0,minutes:0};
    map[c].n++;
    map[c].minutes+=Number(e.minutes)||0;
  });
  const parts=state.db.parts||[];
  const rows=Object.values(map).map(r=>{
    const match=parts.find(p=>String(p[0]||'').toLowerCase().includes(r.comp.toLowerCase())||r.comp.toLowerCase().includes(String(p[0]||'').toLowerCase()));
    const stock=match?Number(match[2])||0:null;
    const min=match?Number(match[3])||0:null;
    let estado='Sin registro';
    if(stock!=null){
      if(stock<=min) estado='Reponer';
      else estado='OK';
    }
    let prioridad='Baja', score=r.n + (r.minutes/60);
    if(estado==='Reponer') score+=20;
    if(stock===0) score+=15;
    if(score>=25||(r.n>=5&&estado!=='OK')) prioridad='Alta';
    else if(score>=12||r.n>=3) prioridad='Media';
    return {...r,stock,min,estado,prioridad,score,part:match?match[0]:null};
  }).sort((a,b)=>b.score-a.score);

  const altas=rows.filter(r=>r.prioridad==='Alta').length;
  const reponer=rows.filter(r=>r.estado==='Reponer').length;
  document.getElementById('tcKpis').innerHTML=[
    ['Componentes con falla',rows.length,'En el periodo filtrado'],
    ['Prioridad alta',altas,'Comprar / revisar pronto'],
    ['Stock a reponer',reponer,'Bajo mínimo en inventario'],
    ['Horas paro asociadas',(rows.reduce((a,r)=>a+r.minutes,0)/60).toFixed(1)+' h','Suma de eventos clasificados']
  ].map(x=>`<div class="card kpi"><div class="label">${esc(x[0])}</div><div class="value" style="font-size:22px">${esc(String(x[1]))}</div><div class="sub">${esc(x[2])}</div></div>`).join('');

  safeChartDestroy(state.charts,'tc');
  const top=rows.slice(0,10);
  const ctx=document.getElementById('tcChart');
  if(ctx){
    state.charts.tc=new Chart(ctx,{
      type:'bar',
      data:{labels:top.map(r=>r.comp),datasets:[
        {label:'Eventos',data:top.map(r=>r.n),backgroundColor:'#7a8a93'},
        {label:'Horas paro',data:top.map(r=>+(r.minutes/60).toFixed(2)),backgroundColor:'#c9303f'}
      ]},
      options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{position:'bottom'}},scales:{y:{beginAtZero:true}}}
    });
  }
  document.getElementById('tcTable').innerHTML=rows.length?rows.map((r,i)=>`<tr>
    <td>${i+1}</td><td><strong>${esc(r.comp)}</strong>${r.part&&r.part!==r.comp?' <span class="muted">('+esc(r.part)+')</span>':''}</td>
    <td>${r.n}</td><td>${(r.minutes/60).toFixed(1)}</td>
    <td>${r.stock!=null?r.stock:'—'}</td><td>${r.min!=null?r.min:'—'}</td>
    <td>${r.estado==='Reponer'?badge('Reponer'):r.estado==='OK'?badge('Disponible'):'<span class="muted">Sin registro</span>'}</td>
    <td><span class="badge ${r.prioridad==='Alta'?'b-bad':r.prioridad==='Media'?'b-warn':'b-info'}">${r.prioridad}</span></td>
  </tr>`).join(''):'<tr><td colspan="8" class="empty">Sin componentes clasificados en el periodo — importa eventos o reclasifica</td></tr>';
}

export function renderBacklog(){
  document.getElementById('cr_personas').value=state.db.crew.personasTotal||'';
  document.getElementById('cr_horas').value=state.db.crew.horasSemanaPersona||'';
  document.getElementById('cr_indirecto').value=state.db.crew.indirectoPct||'';
  document.getElementById('cr_reserva').value=state.db.crew.reservaEmergenciaPct||'';

  const abiertas=state.db.workOrders.filter(x=>x.status!=='Cerrada');
  document.getElementById('backlogOtTable').innerHTML=abiertas.map(x=>`<tr><td>${esc(x.id)}</td><td>${esc(x.machine)}</td><td>${esc(x.fault)}</td><td>${Number(x.downtime)||0}</td><td style="text-align:center"><input type="checkbox" ${x.ready?'checked':''} onchange="backlogToggleReady(${argJs(idDe(x)||x.id)},this.checked)"></td></tr>`).join('')||'<tr><td colspan="5" class="empty">Sin OTs abiertas</td></tr>';

  const st=getBacklogStats();
  document.getElementById('bkReadyWork').textContent=st.readyWork.toFixed(1);
  document.getElementById('bkNetCapacity').textContent=st.netCapacity.toFixed(1);
  document.getElementById('bkRatio').textContent=st.ratio.toFixed(2)+' sem.';

  if(state.charts.backlog){try{state.charts.backlog.destroy()}catch{}}
  state.charts.backlog=new Chart(document.getElementById('backlogChart'),{type:'bar',data:{labels:['Ready Work (h)','Net Crew Capacity (h/sem)'],datasets:[{data:[st.readyWork,st.netCapacity],backgroundColor:[st.ratio>=2&&st.ratio<=4?'#4d8f26':st.ratio<2?'#c98a12':'#c9303f','#2b7cb8']}]},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false},title:{display:true,text:'Referencia sana SMRP: 2 a 4 semanas de Ready Backlog'}}}});
}

