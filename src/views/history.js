/** Módulo: views/history.js */
import { services } from '../core/services.js';

import { state } from '../core/state.js';

import { argJs, badge, descargarArchivo, esc, save, toast } from '../core/ui.js';

import { idDe } from '../data/registros.js';

import { camposClasificacion } from '../domain/failure-classifier.js';

import { enAlcance, isAllAreas, iso, nombreArea, parseLocalDate } from '../domain/machines.js';

import { borrarParo, corregirParo, enFechas, tecnicoDe, trozosDe } from '../domain/paros.js';

import { componentesConFalla } from '../domain/predictions.js';

import { eventsInPeriod, olvidarParos, parosActuales, periodRange } from '../domain/production.js';

import { queSeBorra } from '../features/paros.js';


// Renglones elegidos, por su clave: lo que llega de otro equipo no cambia a cuál apuntan.
const historySelected=new Set();

// Descripciones escritas que no se pudieron guardar: clave -> texto. Se siguen viendo, marcadas, hasta que se guarden.
const sinGuardar=new Map();

state._histFilterCache = {key:'', rows:null};

export function invalidateHistoryCache(){ state._histFilterCache={key:'', rows:null}; }

const fechaDe=f=>iso(parseLocalDate(f));

/** Un paro como renglón del historial: [fecha, tipo, máquina, descripción, técnico, resultado]. */
function filaDeParo(p){
  const e=p.evento, r=p.renglones[0], o=p.ordenes[0], cerrado=p.renglones.some(x=>x[5]==='Cerrado')||(r?.[5]==='Abierta' && o?.status==='Cerrada');
  return [e.date, r?.[1]||e.type, e.machine, e.desc, tecnicoDe(p), cerrado?'Cerrado':r?.[5]||(o?(o.status==='Cerrada'?'Cerrado':o.status):'Registrado')];
}

let armados={de:null, filas:[]};
/** Un renglón por paro, tenga o no orden, y los que no son de ningún paro. Lo último capturado primero. { clave, fila, paro, renglon } */
function renglonesDelHistorial(){
  const a=parosActuales();
  if(armados.de===a) return armados.filas;
  const dueno=new Map(), puestos=new Set(), filas=[];
  a.paros.forEach(p=>{ p.renglones.forEach(r=>dueno.set(r,p)); p.repetidos.forEach(x=>x.renglones.forEach(r=>dueno.set(r,null))); });
  const deParo=p=>({clave:p.clave, fila:filaDeParo(p), paro:p, renglon:null});
  state.db.history.filter(Array.isArray).forEach(r=>{
    const p=dueno.get(r);
    if(p===undefined) filas.push({clave:idDe(r)||JSON.stringify(r), fila:r.slice(0,6), paro:null, renglon:r});
    else if(p && !puestos.has(p)){ puestos.add(p); filas.push(deParo(p)); }
  });
  // Un paro sin renglón guardado entra por su fecha.
  const faltan=a.paros.filter(p=>!puestos.has(p)).map(deParo).sort((x,y)=>fechaDe(x.fila[0])<fechaDe(y.fila[0])?1:-1), juntas=[];
  filas.forEach(f=>{ while(faltan.length && fechaDe(faltan[0].fila[0])>fechaDe(f.fila[0])) juntas.push(faltan.shift()); juntas.push(f); });
  armados={de:a, filas:[...juntas, ...faltan]};
  const hay=new Set(armados.filas.map(f=>f.clave));
  historySelected.forEach(c=>{ if(!hay.has(c)) historySelected.delete(c); });
  return armados.filas;
}
export const filasDelHistorial=()=>renglonesDelHistorial().map(f=>f.fila);
const buscar=clave=>renglonesDelHistorial().find(f=>f.clave===clave);

function historyFilteredRows(){
 const q=(document.getElementById('historyFilter')?.value||'').toLowerCase();
 const scopeIds=enAlcance();
 const period=services.getDashPeriod();
 const {start,end}=periodRange(period, state.dashRefDate), desde=iso(start), hasta=iso(end);
 const todas=renglonesDelHistorial();
 const key=[q,state.selectedMachine||'',state.currentArea||'',period,state.dashRefDate,desde,hasta].join('|');
 if(state._histFilterCache.key===key && state._histFilterCache.todas===todas) return state._histFilterCache.rows;
 // Un paro de varios días sale en el periodo si toca alguno.
 const tocan=new Set(enFechas(parosActuales().paros, desde, hasta).map(x=>x.paro));
 const rows=todas.filter(({fila,paro})=>{
   if(state.selectedMachine && fila[2]!==state.selectedMachine) return false;
   if(fila[2] && fila[2]!=='SIN ASIGNAR' && !scopeIds.has(fila[2])) return false;
   if(paro?!tocan.has(paro):fechaDe(fila[0])<desde || fechaDe(fila[0])>hasta) return false;
   if(!q) return true;
   const mas=paro?[...paro.renglones.map(r=>r[5]), ...paro.ordenes.map(o=>o.id)]:[];
   return [...fila,...mas].join(' ').toLowerCase().includes(q);
 });
 state._histFilterCache={key, todas, rows};
 return rows;
}

function updateHistorySelCount(){
  const el=document.getElementById('historySelCount');
  if(el) el.textContent=historySelected.size+' seleccionados';
}

export function historyToggleSel(clave,on){
  if(on) historySelected.add(clave); else historySelected.delete(clave);
  updateHistorySelCount();
}

export function historySelectPage(on){
  const rows=historyFilteredRows();
  const limit=Number(document.getElementById('historyPageSize')?.value)||50;
  const slice=rows.slice(state.historyPage*limit, state.historyPage*limit+limit);
  slice.forEach(({clave})=>{ if(on) historySelected.add(clave); else historySelected.delete(clave); });
  renderHistory();
}

export function historySelectFiltered(on){
  const rows=historyFilteredRows();
  if(on) rows.forEach(({clave})=>historySelected.add(clave));
  else historySelected.clear();
  renderHistory();
}

/** Borra esos renglones; el que es de un paro se lleva el paro completo. */
function borrar(filas){
  filas.forEach(({paro,renglon})=>{
    if(paro) borrarParo(state.db,paro);
    else state.db.history=state.db.history.filter(r=>r!==renglon);
  });
  olvidarParos();
  const guardado=save();
  olvidarParos();
  renderHistory();
  return guardado;
}

export function historyDeleteSelected(){
  const filas=renglonesDelHistorial().filter(f=>historySelected.has(f.clave)), paros=filas.filter(f=>f.paro).map(f=>f.paro), otros=filas.length-paros.length;
  if(!filas.length){ toast('No hay registros seleccionados','err'); return; }
  if(!confirm('¿Eliminar '+filas.length+' registros del historial?'+(paros.length?'\n\n'+paros.length+(paros.length===1?' es un paro. ':' son paros. ')+queSeBorra(paros):'')+(otros && paros.length?'\n\nLos otros '+otros+' solo están en el Historial.':''))) return;
  if(borrar(filas)) toast(filas.length+' registros eliminados');
}

export function historyDeleteRow(clave){
  const f=buscar(clave);
  if(!f) return;
  if(!confirm('¿Eliminar este registro del historial?'+(f.paro?'\n\nEs un paro. '+queSeBorra([f.paro]):''))) return;
  if(borrar([f])) toast('Registro eliminado');
}

export function historyExportSelected(){
  const elegidas=renglonesDelHistorial().filter(f=>historySelected.has(f.clave)), source=(elegidas.length?elegidas:historyFilteredRows()).map(f=>f.fila);
  if(!source.length){ toast('Nada que exportar','err'); return; }
  const rows=[['Fecha','Tipo','Máquina','Descripción','Técnico','Resultado']];
  source.forEach(h=>rows.push([h[0],h[1],h[2],String(h[3]||'').replace(/;/g,','),h[4],h[5]]));
  const csv='\uFEFF'+rows.map(r=>r.map(c=>`"${String(c??'').replace(/"/g,'""')}"`).join(';')).join('\n');
  const blob=new Blob([csv],{type:'text/csv;charset=utf-8;'});
  descargarArchivo('historial_seleccion_'+iso(new Date())+'.csv',blob,'CSV exportado ('+source.length+')');
}

/** Página del historial (0 = primera); renderHistory la ajusta si se pasa. */
export function historyGoTo(page){ state.historyPage=page; renderHistory(); }

export function renderHistory(){
 const rows=historyFilteredRows();
 const limit=Number(document.getElementById('historyPageSize')?.value)||50;
 const total=rows.length;
 const pages=Math.max(1, Math.ceil(total/limit));
 if(state.historyPage>=pages) state.historyPage=pages-1;
 if(state.historyPage<0) state.historyPage=0;
 const slice=rows.slice(state.historyPage*limit, state.historyPage*limit+limit);
 const period=services.getDashPeriod();
 const {start,end}=periodRange(period, state.dashRefDate);
 const hl=document.getElementById('historyFilterLabel');
 if(hl){
   const areaTxt=isAllAreas()?'Toda la planta':nombreArea(state.currentArea);
   const machTxt=state.selectedMachine||'todas las máquinas';
   hl.textContent=`Filtro: ${areaTxt} · ${machTxt} · ${iso(start)}${period==='day'?'':' → '+iso(end)} · ${total} registros`;
 }
 const nota=texto=>`<div class="muted" style="font-size:13px;white-space:nowrap">${esc(texto)}</div>`;
 const dias=p=>{ const n=p?trozosDe(p).length:1; return n>1?nota(n+' días'):''; };
 const cierre=(p,fecha)=>{ const c=p && (p.ordenes.find(o=>o.cerrada)?.cerrada||p.cerrado); return c && c!==fechaDe(fecha)?nota('el '+c):''; };
 const descripcion=(clave,texto)=>{
   const pendiente=sinGuardar.get(clave), k=argJs(clave);
   return `<input value="${esc(pendiente??texto)}" aria-label="Descripción" style="min-width:220px${pendiente==null?'':';border-color:var(--red)'}" onchange="historyEditDesc(${k},this.value)">`
     +(pendiente==null?'':`<div class="actions" style="margin-top:4px"><span class="badge b-bad">Sin guardar</span><button class="btn" onclick="historyEditDesc(${k},this.closest('td').querySelector('input').value)">Guardar</button></div>`);
 };
 document.getElementById('historyTable').innerHTML=slice.map(({clave,fila:r,paro})=>`<tr>
   <td><input type="checkbox" aria-label="Elegir" ${historySelected.has(clave)?'checked':''} onchange="historyToggleSel(${argJs(clave)},this.checked)"></td>
   <td>${esc(r[0])}${dias(paro)}</td><td>${esc(r[1])}</td><td>${esc(r[2])}</td>
   <td>${descripcion(clave,r[3])}</td>
   <td>${esc(r[4])}</td><td>${esc(r[5])}${cierre(paro,r[0])}</td>
   <td><div class="actions" style="flex-wrap:nowrap">${paro?`<button class="btn" onclick="abrirParo(${argJs(clave)})">Ver</button>`:''}<button class="btn red" aria-label="Eliminar" onclick="historyDeleteRow(${argJs(clave)})">✕</button></div></td></tr>`).join('')||`<tr><td colspan="8" class="empty">Sin registros en el alcance actual (área / máquina / periodo)</td></tr>`;
 const pager=document.getElementById('historyPager');
 if(pager){
   pager.innerHTML=`<button class="btn" onclick="historyGoTo(${state.historyPage-1})" ${state.historyPage<=0?'disabled':''}>← Anterior</button>
     <span class="muted" style="font-size:13px">Página ${state.historyPage+1} de ${pages} · mostrando ${slice.length} de ${total}</span>
     <button class="btn" onclick="historyGoTo(${state.historyPage+1})" ${state.historyPage>=pages-1?'disabled':''}>Siguiente →</button>`;
 }
 updateHistorySelCount();
 const ca=document.getElementById('historyCheckAll');
 if(ca) ca.checked=slice.length>0 && slice.every(({clave})=>historySelected.has(clave));
}

/** Cambia la descripción. Si es de un paro, también en Fallas y eventos y en su orden. */
export function historyEditDesc(clave,value){
  const f=buscar(clave);
  if(!f) return;
  const marcada=sinGuardar.delete(clave);
  if(f.paro && value!==f.paro.evento.desc) corregirParo(state.db,f.paro,{desc:value,...camposClasificacion(value)},new Date().toISOString());
  else if(f.renglon) f.renglon[3]=value;
  olvidarParos();
  const guardado=save();
  olvidarParos();
  if(!guardado){ sinGuardar.set(clave,value); renderHistory(); return; } // lo escrito se queda a la vista, marcado
  if(marcada) renderHistory();
  toast('Descripción actualizada');
}

/** Componentes que más fallaron en el periodo, de lo que se está viendo o de una máquina. */
export function recomendarRefacciones(maquina=''){
  const evs=eventsInPeriod(maquina, services.getDashPeriod(), !maquina, state.dashRefDate);
  return componentesConFalla(evs).filter(x=>x.comp).slice(0,8).map(({comp,n})=>({
    comp,freq:n,prioridad:n>=5?'Alta':n>=3?'Media':'Baja'
  }));
}

export function renderParts(){
 document.getElementById('partsTable').innerHTML=state.db.parts.map(r=>`<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td>${Number(r[2])||0}</td><td>${Number(r[3])||0}</td><td>${esc(r[4])}</td><td>${(Number(r[2])||0)<=(Number(r[3])||0)?badge('Reponer'):'Disponible'}</td></tr>`).join('')||'<tr><td colspan="6" class="empty">Sin refacciones</td></tr>';
 const reco=document.getElementById('partsRecoList');
 if(reco){
   const top=recomendarRefacciones();
   reco.innerHTML=top.length?top.map((x,i)=>`<div class="item"><div class="flex"><span><strong>${i+1}.</strong> ${esc(x.comp)}</span><span class="badge ${x.prioridad==='Alta'?'b-bad':x.prioridad==='Media'?'b-warn':'b-info'}">${x.freq}× · ${x.prioridad}</span></div>
     <div class="muted" style="font-size:13px;margin-top:4px">Sugerencia: mantener stock mínimo de refacción asociada a «${esc(x.comp)}».</div></div>`).join(''):'<div class="empty">Sin componentes clasificados en el periodo para recomendar stock</div>';
 }
}

