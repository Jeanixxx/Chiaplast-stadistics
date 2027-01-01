/** Módulo: views/operations.js */
import { services } from '../core/services.js';
import { Chart } from '../vendor.js';

import { state } from '../core/state.js';

import { argJs, badge, emptyState, esc, escAttr, flashLastTableRow, save, toast } from '../core/ui.js';

import { camposClasificacion } from '../domain/failure-classifier.js';

import { numero } from '../domain/saneo.js';

import { MACHINE_DB, enAlcance, guardarEnLista, isAllAreas, iso, nombreArea, parseLocalDate } from '../domain/machines.js';

import { azar, idDe } from '../data/registros.js';

import { areaDe, idPropia, kgDe } from '../domain/catalogo.js';

import { compactar, idDeMaquina, nuevoRegistro, preventivos, ultimaDelPlan } from '../domain/preventivos.js';

import { cerrarOrden, paroDeOrden } from '../domain/ordenes.js';

import { parseDuration, textoDuracion } from '../domain/duracion.js';

import { trozosDe } from '../domain/paros.js';

import { eventsInPeriod, numerosDe, parosActuales, periodRange, productionFromEvents, textoKg } from '../domain/production.js';

import { machineFilter } from '../features/weekly-import.js';

import { abrirParo, abrirVentana, avisoRepetidos, guardarParos, ponerAlDia, uno, verFecha } from '../features/paros.js';

import { notaSinParos, parado, textoAparte, textoFallas, verHoras, verParado } from '../domain/ver-numeros.js';



export function renderMachineTiles(){
  const root=document.getElementById('machineTiles');
  if(!root)return;
  const period=services.getDashPeriod();
  const machines=machineFilter();
  root.innerHTML=machines.map(machine=>{
    const events=eventsInPeriod(machine.id,period,false,state.dashRefDate);
    const n=numerosDe([machine.id],period,state.dashRefDate), stopPct=parado(n)||0, nota=notaSinParos(n);
    // Parada sin ninguna falla: se dice por qué paró.
    const otros=!n.fallas && !n.vienen && textoAparte(n);
    const production=productionFromEvents(events);
    const target=kgDe(machine.dailyTarget);
    return `<button type="button" class="machine-tile" data-machine="${escAttr(machine.id)}" aria-label="Abrir detalle de ${escAttr(machine.id)}">
      <span class="machine-title"><strong>${esc(machine.id)}</strong>${badge(machine.status)}</span>
      <span class="machine-metric">${textoFallas(n)}${otros?', '+otros:''} · ${verHoras(n.total)} de paro</span>
      <span class="machine-metric">Real ${Math.round(production.actual).toLocaleString('es-MX')} / ${Math.round(production.target).toLocaleString('es-MX')} kg</span>
      <span class="machine-metric">Desperdicio ${Math.round(production.waste).toLocaleString('es-MX')} kg · Objetivo diario ${target===null?'sin dato':target.toLocaleString('es-MX')+' kg'}</span>
      <span class="machine-progress"><span class="flex" style="font-size:13px"><span>% parado${nota?' · '+nota:''}</span><strong>${verParado(n)}</strong></span>
        <span class="progress"><span style="width:${stopPct}%;background:${stopPct>15?'var(--red)':stopPct>5?'var(--yellow)':'var(--green)'}"></span></span>
      </span>
    </button>`;
  }).join('')||'<div class="empty">No hay máquinas para el área seleccionada.</div>';
  root.onclick=event=>{
    const tile=event.target.closest('button[data-machine]');
    if(!tile||!root.contains(tile))return;
    const select=document.getElementById('machineSelect');
    if(!select)return;
    select.value=tile.dataset.machine;
    select.dispatchEvent(new Event('change',{bubbles:true}));
  };
}

export function renderPm(){
 const scopeIds=enAlcance(), hechos=preventivos(state.db.pmChecks);
 const rows=state.db.pm.map((r,i)=>({r,i})).filter(({r})=>{
   if(state.selectedMachine && r[0]!==state.selectedMachine) return false;
   if(!scopeIds.has(r[0])) return false;
   return true;
 });
 document.getElementById('pmTable').innerHTML=rows.map(({r,i})=>`<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td>${esc(r[2])}</td><td>${esc(ultimaDelPlan(hechos,r))}</td><td>${esc(r[4])}</td><td>${badge(r[5])}</td><td><button class="btn" onclick="completePm(${i})">Ejecutar</button></td></tr>`).join('')||'<tr><td colspan="7" class="empty">Sin planes preventivos en el alcance actual</td></tr>';
}

export function completePm(i){
 state.db.pm[i][3]=iso(new Date()); const d=new Date(); d.setDate(d.getDate()+({'Semanal':7,'Quincenal':15,'Mensual':30,'Trimestral':90,'Diaria':1}[state.db.pm[i][2]]||30));state.db.pm[i][4]=iso(d);
 const [machine,actividad]=state.db.pm[i];
 state.db.history.unshift([iso(new Date()),'Preventivo',machine,`Ejecutado: ${actividad}`,'Usuario','Cerrado']);
 // Una actividad suelta no es el preventivo del mes: queda en «Últimas ejecuciones» y no cuenta en el tablero.
 state.db.pmChecks.unshift(compactar(nuevoRegistro({id:azar(),maquinaId:idDeMaquina(machine,state.LIVE_MACHINE_DB),fecha:iso(new Date()),alcance:'actividad',actividad,observaciones:'Actividad del plan: '+actividad}),state.LIVE_MACHINE_DB));
 if(!save()) return;services.render();toast('Preventivo ejecutado y reprogramado');
}

export function renderWO(){
 const scopeIds=enAlcance();
 const period=services.getDashPeriod();
 const {start,end}=periodRange(period, state.dashRefDate);
 const rows=state.db.workOrders.filter(x=>{
   if(state.selectedMachine && x.machine!==state.selectedMachine) return false;
   if(!scopeIds.has(x.machine) && x.machine!=='SIN ASIGNAR') return false;
   const d=parseLocalDate(x.date);
   if(d<start || d>end) return false;
   return true;
 });
 const lbl=document.getElementById('woFilterLabel');
 if(lbl){
   const areaTxt=isAllAreas()?'Toda la planta':nombreArea(state.currentArea);
   const machTxt=state.selectedMachine||'todas las máquinas';
   lbl.textContent=`Filtro: ${areaTxt} · ${machTxt} · ${iso(start)}${period==='day'?'':' → '+iso(end)} · ${rows.length} OT`;
 }
 const deOrden=new Map();
 parosActuales().paros.forEach(p=>[p,...p.repetidos].forEach(x=>x.ordenes.forEach(o=>deOrden.set(o,{min:x.minutos,repetido:x!==p,clave:p.clave}))));
 const horas=x=>{
   const p=deOrden.get(x);
   if(p?.repetido) return '<span class="muted">Repetida, no suma</span>';
   return esc(Math.round((p?p.min/60:numero(x.downtime))*100)/100);
 };
 document.getElementById('woTable').innerHTML=rows.map(x=>`<tr><td>${esc(x.id)}</td><td>${esc(x.date)}</td><td>${esc(x.machine)}</td><td>${esc(x.fault)}</td><td>${badge(x.priority)}</td><td>${badge(x.status)}</td><td>${horas(x)}</td><td><button class="btn" onclick="closeWO(${argJs(idDe(x))})">${x.status==='Cerrada'?'Ver':'Cerrar'}</button>${x.status!=='Cerrada' && deOrden.has(x)?` <button class="btn" onclick="abrirParo(${argJs(deOrden.get(x).clave)})">Ver</button>`:''}</td></tr>`).join('')||`<tr><td colspan="8">${emptyState('No hay OT en este filtro','Cambia área/periodo o crea una nueva orden.','<button class="btn primary" onclick="openModal(\'workOrder\')">+ Nueva OT</button>')}</td></tr>`;
}

/** Cierra una orden o, si ya está cerrada, abre su paro. id: el identificador de esa fila, porque hay folios de antes que se repiten. */
export function closeWO(id){
  ponerAlDia();
  const buscar=()=>{ ponerAlDia(); return state.db.workOrders.find(o=>idDe(o)===id); }, x=buscar();
  if(!x){ toast('Esa orden ya no está: se borró en otro equipo','err'); return; }
  const cerrada=x.status==='Cerrada', p=paroDeOrden(parosActuales().paros,x), tiempo=p?textoDuracion(p.minutos):'';
  if(cerrada && p){ abrirParo(p.clave); return; }
  abrirVentana((cerrada?'Orden ':'Cerrar orden ')+x.id,`<p style="margin:8px 0;overflow-wrap:anywhere"><strong>${esc(x.machine)}</strong> · ${esc(verFecha(x.date))} · ${esc(x.fault)}</p>
    <p class="muted" style="font-size:13px;margin:0 0 8px">${esc(x.technician||'Sin técnico')}${cerrada?' · Cerrada'+(x.cerrada?' el '+esc(verFecha(x.cerrada)):'')+', sin tiempo de paro':''}</p>
    <div class="formgrid"><div class="field full"><label for="ot_tiempo">Tiempo de paro</label><input id="ot_tiempo" value="${escAttr(tiempo)}" placeholder="Ej. 2 h 30, 01:30 o 90 (minutos)"></div></div>
    <p class="muted" style="font-size:13px;margin:8px 0 0">${p?'Corrígelo si no es el correcto.':'Si la máquina no paró, déjalo vacío.'}</p>
    <div class="actions mt"><button class="btn primary" type="button" id="otCerrar">${cerrada?'Guardar':'Cerrar orden'}</button></div>`);
  document.getElementById('otCerrar').addEventListener('click',()=>{
    const campo=document.getElementById('ot_tiempo'), escrito=campo.value.trim(), d=parseDuration(escrito), orden=buscar();
    if(!orden){ services.closeModal(); services.render(); toast('Esa orden ya no está: se borró en otro equipo','err'); return; }
    if(escrito!==tiempo && !d.ok && (escrito || p)){ campo.focus(); toast(escrito?'No se entiende el tiempo de paro. Escríbelo como «2 h 30», «01:30» o «90» (minutos)':'Falta el tiempo de paro. Si la máquina no paró, escribe 0','err'); return; }
    if(cerrada && escrito===tiempo){ services.closeModal(); return; }
    cerrarOrden(state.db,orden,{fecha:iso(new Date()),minutos:escrito===tiempo?undefined:d.minutes,datos:{...camposClasificacion(orden.fault),tecnico:orden.technician},cuando:new Date().toISOString()});
    if(!guardarParos(cerrada?'Orden guardada':'OT cerrada')) return; // la ventana sigue abierta con lo escrito
    services.closeModal();
    flashLastTableRow('woTable');
  });
}

export function renderEvents(){
 const scopeIds=enAlcance();
 const list=eventsInPeriod('',services.getDashPeriod(),false,state.dashRefDate).filter(x=>scopeIds.has(x.machine) || x.machine==='SIN ASIGNAR');
 // Lo que no trae los 4 niveles se clasifica solo para enseñarlo
 list.forEach(x=>{
   if(x.desc && (!x.sintoma || !x.componente || x.clasificacion==null)) Object.assign(x, camposClasificacion(x.desc));
 });
 document.getElementById('repetidosAviso').innerHTML=avisoRepetidos();
 document.getElementById('eventList').innerHTML=list.map(x=>{
   const conf=Number(x.confianza)||0;
   const niveles=[
     x.sintoma && x.sintoma!=='No especificado'?'Síntoma: '+x.sintoma:'',
     x.componente && x.componente!=='No especificado'?'Componente: '+x.componente:'',
     x.modo_falla && x.modo_falla!=='No especificado'?'Modo de falla: '+x.modo_falla:'',
     x.accion && x.accion!=='No especificado'?'Acción: '+x.accion:''
   ].filter(Boolean).join(' · ');
   const catBadge=x.clasificacion && x.clasificacion!=='No clasificada'
     ? `<span class="badge ${conf>80?'b-ok':conf>50?'b-warn':'b-info'}" title="Principal ${conf}%">${esc(x.clasificacion)} · ${conf}%</span>`
     : `<span class="badge b-info">Sin clasificar</span>`;
   const keys=(x.palabras_clave||[]).slice(0,6).join(', '), p=x.paro_, dias=trozosDe(p), minutos=n=>Math.round((Number(n)||0)*100)/100;
   const paro=`Paro: ${minutos(x.minutes)} min`+(dias.length>1?` en este periodo; en total ${minutos(p.minutos)} min en ${dias.length} días, del ${esc(dias[0].dia)} al ${esc(dias[dias.length-1].dia)}`:'');
   return `<div class="item">
     <div class="flex"><strong>${esc(x.machine)} • ${esc(x.type)}</strong><span style="display:flex;gap:6px;flex-wrap:wrap">${catBadge}${badge(x.severity)}</span></div>
     <div style="font-size:13px;margin:4px 0;color:var(--muted)">${esc(niveles||'Sin desglose semántico')}</div>
     <div style="font-size:13px;margin:4px 0">${esc(x.desc)}</div>
     <div class="muted" style="font-size:13px">${esc(x.date)} • ${paro}${textoKg(x)?' • '+textoKg(x):''}${keys?' · 🔑 '+esc(keys):''}${p.repetidos.length?' · '+uno(p.repetidos.length,'repetido juntado','repetidos juntados'):''}</div>
     <div class="actions" style="margin-top:8px"><button class="btn" type="button" onclick="abrirParo(${argJs(p.clave)})">Ver o corregir</button></div>
   </div>`;
 }).join('')||'<div class="empty">Sin eventos en el filtro actual (área / máquina / periodo)</div>';

 // Tops 4 niveles
 const countField=(field)=>{
   const c={};
   list.forEach(ev=>{
     const v=ev[field];
     if(!v || v==='No especificado' || v==='No clasificada') return;
     c[v]=(c[v]||0)+1;
   });
   return Object.entries(c).sort((a,b)=>b[1]-a[1]);
 };
 const renderTopList=(arr,elId)=>{
   const el=document.getElementById(elId);
   if(!el) return;
   el.innerHTML=arr.length?arr.slice(0,6).map(([k,v],i)=>
     `<div class="item"><div class="flex"><span style="font-size:13px"><strong>${i+1}.</strong> ${esc(k)}</span><span class="badge b-warn">${v}×</span></div></div>`
   ).join(''):'<div class="empty">Sin datos</div>';
 };
 renderTopList(countField('sintoma'),'topSintomas');
 renderTopList(countField('componente'),'topComponentes');
 renderTopList(countField('modo_falla'),'topModos');

 // Donut por tipo de evento
 if(state.charts.event){try{state.charts.event.destroy()}catch{}}
 const evTypes={};
 list.forEach(x=>evTypes[x.type]=(evTypes[x.type]||0)+(Number(x.minutes)||0)/60);
 const evCtx=document.getElementById('eventChart');
 if(evCtx){
   state.charts.event=new Chart(evCtx,{type:'doughnut',data:{labels:Object.keys(evTypes).length?Object.keys(evTypes):['Sin paros'],datasets:[{data:Object.keys(evTypes).length?Object.values(evTypes):[1]}]},options:{responsive:true,maintainAspectRatio:false}});
 }

 // Barras por componente (o clasificación principal)
 if(state.charts.categorias){try{state.charts.categorias.destroy()}catch{}}
 const conteo={};
 list.forEach(ev=>{
   const cat=(ev.componente && ev.componente!=='No especificado')?ev.componente:(ev.clasificacion||'No clasificada');
   conteo[cat]=(conteo[cat]||0)+1;
 });
 const labels=Object.keys(conteo).sort((a,b)=>conteo[b]-conteo[a]);
 const data=labels.map(l=>conteo[l]);
 const catCtx=document.getElementById('categoriasFallasChart');
 if(catCtx){
   state.charts.categorias=new Chart(catCtx,{
     type:'bar',
     data:{labels:labels.slice(0,12),datasets:[{label:'Frecuencia',data:data.slice(0,12),backgroundColor:['#2b7cb8','#4d8f26','#c98a12','#c9303f','#7a8a93','#5aa6cf','#b8651b','#8b5cf6','#7a8a93']}]},
     options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false}},scales:{y:{beginAtZero:true,ticks:{stepSize:1}}}}
   });
 }
 const topEl=document.getElementById('topFallasCats');
 if(topEl){
   topEl.innerHTML=labels.length?labels.slice(0,8).map((cat,i)=>
     `<div class="item"><div class="flex"><span style="font-size:13px"><strong>${i+1}.</strong> ${esc(cat)}</span><span class="badge b-warn">${conteo[cat]}×</span></div></div>`
   ).join(''):'<div class="empty">Sin categorías detectadas en el filtro</div>';
 }
 renderKeywordChart(list);
}

export function editKeywords(){
 const cur=(state.db.keywords||[]).join(', ');
 const val=prompt('Palabras clave a buscar en las descripciones de fallas (separadas por coma):', cur);
 if(val===null)return;
 state.db.keywords=val.split(',').map(s=>s.trim()).filter(Boolean);
 if(!save()) return;
 renderEvents();
}

function renderKeywordChart(pool){
 const list=state.db.keywords||[];
 document.getElementById('keywordListLabel').textContent='Buscando en el filtro actual: '+list.join(' · ');
 const counts=list.map(k=>({k,matches:pool.filter(x=>(x.desc||'').toLowerCase().includes(k.toLowerCase()))}));
 counts.sort((a,b)=>b.matches.length-a.matches.length);
 if(state.charts.keyword){try{state.charts.keyword.destroy()}catch{}}
 const cv=document.getElementById('keywordChart');
 if(cv){
   state.charts.keyword=new Chart(cv,{type:'bar',data:{labels:counts.map(c=>c.k),datasets:[{label:'Menciones en fallas',data:counts.map(c=>c.matches.length),backgroundColor:'#c98a12'}]},options:{indexAxis:'y',responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false}},scales:{x:{beginAtZero:true}}}});
 }
 document.getElementById('keywordDetail').innerHTML=counts.filter(c=>c.matches.length>0).map(c=>{
   const porMaquina={};
   c.matches.forEach(x=>{porMaquina[x.machine]=(porMaquina[x.machine]||0)+1;});
   const top=Object.entries(porMaquina).sort((a,b)=>b[1]-a[1]).slice(0,5).map(([m,n])=>`${m} (${n})`).join(', ');
   return `<div class="item"><div class="flex"><strong>${esc(c.k)}</strong><span class="badge b-warn">${c.matches.length}×</span></div><div class="muted" style="font-size:13px">Máquinas: ${esc(top)}</div></div>`;
 }).join('')||'<div class="empty">Sin coincidencias en el filtro actual. Cambia área/periodo o registra más fallas.</div>';
}

export function renderMachineDB(){
  const af=document.getElementById('mdbAreaFilter');
  if(af && !af.dataset.filled){
    af.innerHTML='<option value="">Todas las áreas</option>'+state.AREA_ORDER.map(a=>`<option value="${esc(a)}">${esc(nombreArea(a))}</option>`).join('');
    af.dataset.filled='1';
  }
  const areaF=af?.value||'';
  const q=(document.getElementById('mdbSearch')?.value||'').toLowerCase();
  const rows=state.LIVE_MACHINE_DB.map((r,i)=>({r,i})).filter(({r})=>{
    if(areaF && r.area!==areaF) return false;
    if(q && !String(r.code).toLowerCase().includes(q) && !String(r.area).toLowerCase().includes(q)) return false;
    return true;
  });
  const tb=document.getElementById('machineDbTable');
  if(!tb) return;
  tb.innerHTML=rows.map(({r,i})=>`<tr>
    <td><input value="${esc(nombreArea(r.area))}" style="width:120px" onchange="updateMaquinaDB(${i},'area',this.value)"></td>
    <td><input value="${esc(r.code)}" style="width:140px" onchange="updateMaquinaDB(${i},'code',this.value)">${r.porConfirmar?` <span class="badge b-warn" title="${esc(r.porConfirmar)}">Por confirmar</span><div class="muted" style="font-size:13px">${esc(r.porConfirmar)}${r.fuera?'. No cuenta en el total de máquinas':''}</div>`:''}</td>
    <td><input type="number" value="${kgDe(r.dailyKg)??''}" placeholder="sin dato" style="width:110px" onchange="updateMaquinaDB(${i},'dailyKg',this.value)"></td>
    <td><button class="btn red" onclick="eliminarMaquinaDB(${i})">✕</button></td>
  </tr>`).join('')||'<tr><td colspan="4" class="empty">Sin máquinas en el catálogo</td></tr>';
  services.renderAvisosLista();
}

const mismoNombre=(a,b)=>String(a).trim().toUpperCase().replace(/\s+/g,' ')===String(b).trim().toUpperCase().replace(/\s+/g,' ');

/** Guarda, vuelve a pintar y avisa. Los cambios de la lista llegan a los demás equipos al sincronizar. */
function guardarLista(cambios,aviso){
  const guardado=guardarEnLista(cambios);
  renderMachineDB();
  services.render();
  if(guardado) toast(aviso);
}

export function updateMaquinaDB(i,field,val){
  const r=state.LIVE_MACHINE_DB[i], texto=String(val??'').trim();
  if(!r) return;
  if(field==='code'){
    if(!texto || state.LIVE_MACHINE_DB.some(x=>x!==r && mismoNombre(x.code,texto))){ toast(texto?'Ya hay una máquina con ese nombre':'La máquina necesita un nombre','err'); renderMachineDB(); return; }
  }
  guardarLista([{...r,[field]:field==='dailyKg'?kgDe(texto):field==='area'?areaDe(texto)||r.area:texto}],'Máquina actualizada');
}

export function eliminarMaquinaDB(i){
  const r=state.LIVE_MACHINE_DB[i];
  if(!r) return;
  if(!confirm('¿Quitar '+r.code+' del catálogo? Se quita en todos los equipos. Sus paros no se borran: se cuentan aparte como «Fuera de lista».')) return;
  guardarLista([{...r,baja:true}],'Máquina eliminada del catálogo');
}

export function agregarMaquinaDB(){
  const area=prompt('Área (ej. CAM, DIM, BSL):', nombreArea(state.currentArea==='__ALL__'?(state.AREA_ORDER[0]||'Cam'):state.currentArea));
  if(area===null) return;
  const code=prompt('Código de máquina (ej. BK-9):','');
  if(!code||!code.trim()) return;
  if(state.LIVE_MACHINE_DB.some(x=>mismoNombre(x.code,code))){ toast('Ya hay una máquina con ese nombre','err'); return; }
  const kg=prompt('Capacidad kg/día (déjalo vacío si no se sabe):','');
  // Si es una de la lista que se había quitado, vuelve la misma, con sus datos del tablero.
  const suya=MACHINE_DB.find(m=>mismoNombre(m.code,code));
  guardarLista([{id:suya?.id||idPropia(code), area:areaDe(area)||'Sin área', code:suya?.code||code.trim(), dailyKg:kgDe(kg)}],'Máquina agregada');
}

/** Regresa una máquina quitada a como viene en la lista. */
export function regresarMaquinaDB(id){
  const c=(state.db.catalogo||[]).find(x=>x.id===id);
  if(c) guardarLista([MACHINE_DB.find(m=>m.id===id)||{id,area:c.area,code:c.code,dailyKg:c.kg}],'Máquina agregada');
}

export function resetMachineDB(){
  if(!confirm('¿Restaurar el catálogo original de máquinas? Se quitan las altas, bajas y cambios que se hayan hecho, en todos los equipos.')) return;
  const fabrica=new Map(MACHINE_DB.map(m=>[m.id,m]));
  guardarLista((state.db.catalogo||[]).map(c=>fabrica.get(c.id)||{id:c.id,area:c.area,code:c.code,dailyKg:c.kg,baja:true}),'Catálogo restaurado');
}

export function renderCards(){ renderMachineDB(); }

