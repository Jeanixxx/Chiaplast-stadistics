/** Módulo: features/weekly-import.js */
import { services } from '../core/services.js';

import { state } from '../core/state.js';

import { badge, esc, save, toast } from '../core/ui.js';

import { camposClasificacion } from '../domain/failure-classifier.js';

import { MACHINES, allMachineIds, iso, parseKg } from '../domain/machines.js';

import { SIN_PRECISAR, maquinaEscrita } from '../domain/catalogo.js';

import { parseDuration } from '../domain/duracion.js';

import { folioNuevo, foliosDe } from '../domain/ordenes.js';

import { agregarParo, compararPegado, fijar, inicioDe } from '../domain/paros.js';

import { olvidarParos, parosActuales } from '../domain/production.js';

import { numero } from '../domain/saneo.js';

import { azar } from '../data/registros.js';

import { lineaDeParo, uno } from './paros.js';

import { ensurePerson } from './team.js';


export function machineFilter(){
  const ids=new Set(MACHINES());
  let list=state.db.machines.filter(m=>ids.has(m.id));
  if(state.selectedMachine) list=list.filter(m=>m.id===state.selectedMachine);
  return list;
}

/** Nombre de la lista para lo que se escribe en un reporte. area: la del reporte, si se puso; solo hace falta para FLEJADORA. */
export function normalizeMachine(raw,area){
  const conocida=maquinaEscrita(raw,area);
  if(conocida) return conocida;
  const s=String(raw||'').trim().toUpperCase().replace(/\s+/g,' ').replace(/_/g,'-');
  if(s==='D4') return 'BD-4';
  // Pattern matches
  let m;
  if((m=s.match(/^BSL[- ]?(\d+)$/))) return 'BSL-'+m[1];
  if((m=s.match(/^SL[- ]?0*(\d+)$/))) return 'BSL-'+m[1];
  if((m=s.match(/^BW[- ]?(\d+)$/))) return 'BW-'+m[1];
  if((m=s.match(/^BN[- ]?(\d+)$/))) return 'BN-'+m[1];
  if((m=s.match(/^B[- ]?0*(\d+)$/))) return 'B-'+String(m[1]).padStart(2,'0');
  if((m=s.match(/^BD[- ]?(\d+)$/))) return 'BD-'+m[1];
  if((m=s.match(/^BM[- ]?(\d+)$/))) return 'BM-'+m[1];
  if((m=s.match(/^BK[- ]?(\d+)$/))) return 'BK-'+m[1];
  if((m=s.match(/^BNG[- ]?(\d+)$/))) return 'BNG-'+m[1];
  if((m=s.match(/^BC[- ]?(\d+)$/))) return 'BC-'+m[1];
  if((m=s.match(/^IMP[- ]?(\d+)$/))) return 'IMP-'+m[1];
  if((m=s.match(/^ECB[- ]?(\d+)$/))) return 'ECB-'+m[1];
  if((m=s.match(/^CRI[- ]?(\d+)$/))) return 'CRI-'+m[1];
  if((m=s.match(/^EXT[- ]?A(\d+)$/))) return 'EXT-A'+m[1];
  if((m=s.match(/^EXT[- ]?N(\d+)$/))) return 'EXT-N'+m[1];
  if((m=s.match(/^EXT[- ]?(\d+)$/))) return 'EXT-'+m[1];
  if((m=s.match(/^SELLADORA\s*M?\s*(\d+)$/))) return 'SELLADORA M'+m[1];
  // Con otras palabras alrededor («HORNO DE SELLADO»), solo si no trae un número que no está en la lista.
  if(/\d/.test(s)) return s;
  const suelta=['HORNO','FLEJADORA','ELEVADOR'].find(x=>s.includes(x));
  return suelta?maquinaEscrita(suelta==='HORNO'?'HORNO M':suelta,area):s;
}

const soloLetras=s=>String(s||'').toUpperCase().replace(/[^A-Z0-9ÁÉÍÓÚÜÑ]/g,'');
const numeros=s=>String(s||'').replace(/\D/g,'').replace(/^0+/,'');

/** Código tal como está en la Base de máquinas aunque lo hayan escrito de otra forma («BK9» es bk-9, «b7» es B-7). Si no está, el código normalizado. */
export function maquinaDelCatalogo(raw,area){
  const ids=allMachineIds(), texto=String(raw||'').trim(), norma=normalizeMachine(raw,area);
  if(!soloLetras(texto)) return norma;
  return ids.find(id=>id===texto)
    || ids.find(id=>soloLetras(id)===soloLetras(texto))
    || ids.find(id=>normalizeMachine(id)===norma && numeros(id)===numeros(texto)) // «HORNO M2» no es HORNO M
    || ids.find(id=>soloLetras(id)===soloLetras(norma))
    || norma;
}

function parseExcelRows(text,area){
  return String(text||'')
    .split(/\r?\n/)
    .map(x=>x.trimEnd())
    .filter(x=>x.trim())
    .map((line,index)=>{
      const cols=line.includes('\t') ? line.split('\t') : line.split(/\s{2,}/);
      const c=cols.map(x=>String(x||'').trim());
      return {
        row:c[0]||String(index+1),
        type:c[1]||'CORRECTIVO',
        rawMachine:c[2]||'',
        machine:maquinaDelCatalogo(c[2],area),
        description:c[3]||'',
        start:c[4]||'',
        end:c[5]||'',
        duration:c[6]||'',
        value1:c[7]||'',
        value2:c[8]||'',
        extra:c.slice(9).join(' | ')
      };
    });
}

/** Máquina escrita en el reporte que no está en la Base de máquinas: sus paros no entran en los totales. */
export const sinAlta=machine=>!!machine && machine!=='SIN ASIGNAR' && machine!==SIN_PRECISAR && !allMachineIds().includes(machine);
export const SIN_ALTA='esta máquina no está dada de alta';

export function estadoFila(r,miss){
  if(!miss.length) return '<span class="badge b-ok">OK</span>';
  return miss.length===1 && sinAlta(r.machine)?'<span class="badge b-warn">Sin alta</span>':'<span class="badge b-warn">Incompleto</span>';
}

/** Lo que venía escrito y, si no es HH:MM, los minutos que se van a guardar. */
export function verDuracion(texto){
  const d=parseDuration(texto);
  return esc(texto)+(d.ok && !/^(\d{1,3}:\d{2}|\d+)$/.test(d.raw)?` <span class="muted">= ${d.minutes} min</span>`:'');
}

const CUAL_FLEJADORA='no se sabe cuál FLEJADORA es. Escribe el área del reporte (CAM, DIM o BSL) o dilo después en Base de máquinas. Mientras tanto cuenta en el total de la planta';

/** Aviso de la vista previa. */
export function avisoSinAlta(filas){
  const fuera=filas.filter(r=>sinAlta(r.machine)), dudosas=filas.filter(r=>r.machine===SIN_PRECISAR).length;
  return (dudosas?`<div class="notice"><strong>${dudosas} fila(s):</strong> ${CUAL_FLEJADORA}.</div>`:'')+(fuera.length?`<div class="notice"><strong>${fuera.length} fila(s):</strong> ${SIN_ALTA} (${esc([...new Set(fuera.map(r=>r.machine))].join(', '))}).</div>`:'');
}

/** Renglones para el resumen: qué filas se guardaron pero no van a sumar. */
export function avisosImportadas(filas){
  const dudosas=filas.filter(r=>r.machine===SIN_PRECISAR).length, fuera=filas.filter(r=>sinAlta(r.machine)), sinLeer=filas.filter(r=>r.duration && !parseDuration(r.duration).ok);
  return (dudosas?`<div class="notice">${dudosas} fila(s): ${CUAL_FLEJADORA}.</div>`:'')
    +(fuera.length?`<div class="notice">${fuera.length} fila(s) de ${esc([...new Set(fuera.map(r=>r.machine))].join(', '))}: ${SIN_ALTA}. El paro se guardó y se cuenta aparte como «Fuera de lista».</div>`:'')
    +(sinLeer.length?`<div class="notice">${sinLeer.length} fila(s) con una duración que no se entendió (${esc(sinLeer.slice(0,5).map(r=>'«'+r.duration+'»').join(', '))}): quedaron en 0 minutos.</div>`:'');
}

// ---------- Lo pegado contra lo que ya está ----------

/** Casillas «Agregar» que la persona cambió en cada pantalla. Valen solo para ese mismo texto, fecha y área. */
const elegidas={};

/** Qué se agrega si nadie dice otra cosa. Lo parecido entra y queda como posible repetido; dos iguales sin hora pueden ser dos trabajos. */
export const agregarSola=(estado,fila)=>estado==='nuevo'||estado==='parecido'||(estado==='doble' && inicioDe(fila.start)===null);

/** Por fila: { estado, con, agregar }. filas: con date, machine, description, start y duration. pantalla: 'diario' o 'mensual'. Una fila sin fecha no se compara ni se agrega. */
export function revisarPegado(pantalla,filas,firma){
  if(elegidas[pantalla]?.firma!==firma) elegidas[pantalla]={firma,casillas:new Map()};
  const con=filas.map((r,i)=>({i,f:{date:r.date,machine:r.machine||'SIN ASIGNAR',start:r.start,minutes:durationToMinutes(r.duration),desc:r.description}})).filter(x=>x.f.date), out=filas.map(()=>({estado:'sin-fecha',con:null,agregar:false}));
  compararPegado(con.map(x=>x.f),parosActuales().paros).forEach((c,j)=>{
    const {i,f}=con[j];
    out[i]={estado:c.estado, con:c.estado==='doble'?con[c.con].i:c.con, agregar:elegidas[pantalla].casillas.get(i)??agregarSola(c.estado,f)};
  });
  return out;
}

/** «3 nuevas · 5 ya estaban · 1 por revisar» */
function conteoPegado(plan){
  const n=(...e)=>plan.filter(p=>e.includes(p.estado)).length, sinFecha=n('sin-fecha');
  return [uno(n('nuevo'),'nueva','nuevas'), uno(n('ya'),'ya estaba','ya estaban'), n('parecido','doble')+' por revisar', ...(sinFecha?[uno(sinFecha,'sin fecha','sin fecha')]:[])].join(' · ');
}
const seAgregan=plan=>`Se agregan <strong>${plan.filter(p=>p.agregar).length}</strong> de ${plan.length}. La casilla «Agregar» lo cambia en cada fila.`;

export function resumenPegado(plan){
  const revisar=plan.some(p=>p.estado==='parecido'||p.estado==='doble');
  return `<div class="${revisar?'notice':'success'}"><strong>${conteoPegado(plan)}</strong><br><span data-van>${seAgregan(plan)}</span></div>`;
}

export const TITULOS_PEGADO='<th>Agregar</th><th>¿Ya está?</th>';
/** Las dos primeras celdas de una fila de la vista previa. */
export function celdasPegado(p,i,filas){
  const nota=t=>`<div style="font-size:13px;min-width:200px;margin-top:4px">${esc(t)}</div>`;
  const dice={
    nuevo:()=>'<span class="badge b-ok">Nueva</span>',
    ya:()=>'<span class="badge b-info">Ya estaba</span>',
    parecido:()=>'<span class="badge b-warn">¿Es el mismo?</span>'+nota('Guardado: '+lineaDeParo(p.con)),
    doble:()=>'<span class="badge b-warn">Dos veces en lo pegado</span>'+nota('Igual a la fila '+(filas[p.con].row||p.con+1)),
    'sin-fecha':()=>'<span class="badge b-bad">Sin fecha</span>',
  }[p.estado]();
  return `<td><label style="display:flex;align-items:center;justify-content:center;min-width:42px;min-height:42px"><input type="checkbox" data-agregar="${i}" aria-label="Agregar la fila ${esc(filas[i].row||i+1)}" style="width:20px;height:20px"${p.agregar?' checked':''}${p.estado==='sin-fecha'?' disabled':''}></label></td><td>${dice}</td>`;
}
/** Las casillas de la vista previa recién pintada. */
export function escucharCasillas(box,pantalla,plan){
  box.onchange=e=>{
    const i=e.target.dataset?.agregar;
    if(i===undefined) return;
    elegidas[pantalla].casillas.set(Number(i),e.target.checked);
    plan[i].agregar=e.target.checked;
    box.querySelector('[data-van]').innerHTML=seAgregan(plan);
  };
}

/** Agrega un paro importado con su renglón y, si es correctivo, su orden cerrada. folios: los que ya hay. */
export function agregarImportado(r,{date,tecnico,resultado,prefijo,folios,kgTarget=0,kgActual=0}){
  const machine=r.machine||'SIN ASIGNAR', minutes=durationToMinutes(r.duration);
  agregarParo(state.db,{
    clave:azar(),
    datos:{date,machine,type:r.type,severity:'Media',desc:r.description,minutes,kgTarget,kgActual,start:r.start,end:r.end,duration:r.duration,tecnico,...camposClasificacion(r.description)},
    renglon:[date,String(r.type).toUpperCase(),machine,r.description,tecnico,resultado],
    orden:String(r.type).toUpperCase().includes('CORRECTIVO')?{id:folioNuevo(folios,prefijo),date,machine,fault:r.description,priority:'Media',status:'Cerrada',downtime:minutes/60,technician:tecnico}:null
  });
}

/** «5 ya estaban y no se agregaron · 1 sin agregar porque quitaste su casilla», para el resumen. */
export function textoNoAgregadas(plan){
  const fuera=plan.filter(p=>!p.agregar && p.estado!=='sin-fecha'), ya=fuera.filter(p=>p.estado==='ya').length, dobles=fuera.filter(p=>p.estado==='doble').length, otras=fuera.length-ya-dobles;
  return [ya?uno(ya,'ya estaba','ya estaban'):'', dobles?uno(dobles,'venía','venían')+' dos veces en lo pegado':'', otras?uno(otras,'se dejó','se dejaron')+' sin agregar':''].filter(Boolean).join(' · ');
}

/** El reporte trae los kg de un paro que se había pegado sin ellos (del mensual): se completan en el que ya estaba. Devuelve cuántos. */
function completarKg(rows,plan){
  let n=0;
  rows.forEach((r,i)=>{
    const p=plan[i], objetivo=parseKg(r.value1), muerto=parseKg(r.value2);
    if(p.estado!=='ya' || p.agregar || !(objetivo>0 || muerto>0)) return;
    const queda=parosActuales().paros.find(x=>x===p.con || x.repetidos.includes(p.con))||p.con;
    if(numero(queda.evento.kgTarget)>0 || numero(queda.evento.kgActual)>0) return;
    Object.assign(fijar(state.db,queda).evento,{kgTarget:objetivo,kgActual:muerto});
    n++;
  });
  return n;
}

/** Filas del reporte diario como se van a comparar y a guardar, con la fecha de arriba. */
function leerDiario(){
  const texto=document.getElementById('weeklyPaste').value, area=document.getElementById('weeklyArea').value, date=document.getElementById('weeklyDate').value || iso(new Date());
  const rows=parseExcelRows(texto,area).map(r=>({...r,date}));
  return {rows, date, plan:revisarPegado('diario',rows,JSON.stringify([texto,area,date]))};
}
// Con otra fecha o área la comparación es otra.
['weeklyDate','weeklyArea'].forEach(id=>document.getElementById(id)?.addEventListener('change',()=>{ if(document.getElementById('weeklyPreview').innerHTML) previewWeeklyImport(); }));

export function previewWeeklyImport(){
  const {rows,plan}=leerDiario();
  const box=document.getElementById('weeklyPreview');
  if(!rows.length){
    box.innerHTML='<div class="notice">No se encontraron filas para analizar.</div>';
    return;
  }
  let ok=0, warn=0;
  const issues=[];
  const rowStatus=rows.map((r,i)=>{
    const miss=[];
    if(!r.machine || r.machine==='SIN ASIGNAR') miss.push('máquina');
    if(!r.description) miss.push('descripción');
    if(!r.duration) miss.push('duración');
    else if(!parseDuration(r.duration).ok) miss.push('duración ilegible ("'+r.duration+'")');
    if(sinAlta(r.machine)) miss.push(r.machine+': '+SIN_ALTA);
    if(miss.length){ warn++; issues.push('Fila '+(r.row||i+1)+': '+miss.join(', ')); }
    else ok++;
    return miss;
  });
  const head=warn
    ? `<div class="notice"><strong>Indicador:</strong> ${ok} correctas · ${warn} con observaciones · ${rows.length} filas detectadas</div>`
    : `<div class="success"><strong>✓ Indicador:</strong> ${ok}/${rows.length} filas correctas — listo para importar</div>`;
  box.innerHTML=`
    ${resumenPegado(plan)}${head}${avisoSinAlta(rows)}
    <div style="overflow:auto;margin-top:10px">
      <table>
        <thead><tr>${TITULOS_PEGADO}<th>#</th><th>Tipo</th><th>Equipo original</th><th>Máquina</th><th>Descripción</th><th>Inicio</th><th>Fin</th><th>Duración</th><th>Kg objetivo</th><th>Producción muerta</th><th>Estado</th></tr></thead>
        <tbody>
          ${rows.map((r,i)=>{
            const miss=rowStatus[i];
            const st=estadoFila(r,miss);
            return `<tr>${celdasPegado(plan[i],i,rows)}
            <td>${esc(r.row)}</td>
            <td>${badge(r.type)}</td>
            <td>${esc(r.rawMachine)}</td>
            <td><strong>${esc(r.machine)}</strong></td>
            <td>${esc(r.description)}</td>
            <td>${esc(r.start)}</td>
            <td>${esc(r.end)}</td>
            <td>${verDuracion(r.duration)}</td>
            <td>${esc(r.value1)}</td>
            <td>${esc(r.value2)}</td>
            <td>${st}</td>
          </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>
    <div class="muted" style="font-size:13px;margin-top:10px">
      <strong>Cómo se interpreta:</strong> OK = máquina, descripción y duración legible presentes.
      Incompleto = falta algún campo o la duración no se pudo leer (aún así puedes importar).
      Sin alta = ${SIN_ALTA}: el paro se guarda, pero se cuenta aparte como «Fuera de lista».
      ${issues.length?`<br><br><strong>Detalle:</strong><br>${issues.slice(0,15).map(esc).join('<br>')}${issues.length>15?'<br>…':''}`:''}
    </div>`;
  escucharCasillas(box,'diario',plan);
}

function setImportProgress(wrapId, barId, labelId, pct, text){
  const wrap=document.getElementById(wrapId);
  const bar=document.getElementById(barId);
  const lab=document.getElementById(labelId);
  if(wrap) wrap.style.display='block';
  if(bar) bar.style.width=Math.min(100,Math.max(0,pct))+'%';
  if(lab) lab.textContent=text||('Importando… '+Math.round(pct)+'%');
}

export function importWeeklyReport(){
  const {rows,date,plan}=leerDiario();
  if(!rows.length){toast('No hay filas para importar','err');return;}

  setImportProgress('importProgressWrap','importProgressBar','importProgressLabel',5,'Preparando '+rows.length+' filas…');

  const week=document.getElementById('weeklyWeek').value.trim() || ('Día '+date);
  const tech=document.getElementById('weeklyTech').value.trim();
  const area=document.getElementById('weeklyArea').value.trim() || '';
  const nuevas=rows.filter((r,i)=>plan[i].agregar), conKg=completarKg(rows,plan), imported=nuevas.length;
  if(tech && imported) ensurePerson(tech);

  const techLabel=tech||'Sin asignar', folios=foliosDe(state.db);
  nuevas.forEach((r,idx)=>{
    if(idx%5===0) setImportProgress('importProgressWrap','importProgressBar','importProgressLabel',5+(idx/imported)*90, 'Importando '+ (idx+1) +' / '+imported);
    agregarImportado(r,{
      date, tecnico:techLabel, prefijo:'OT-IMP-', folios, kgTarget:parseKg(r.value1), kgActual:parseKg(r.value2),
      resultado:`Importado • ${week}${area?' • '+area:''} • ${r.rawMachine} • ${r.start} - ${r.end} • ${r.duration} • D1:${r.value1} • D2:${r.value2}`
    });
  });

  olvidarParos();
  if((imported || conKg) && !save()){ // lo pegado sigue en el cuadro
    document.getElementById('importProgressWrap').style.display='none';
    return;
  }
  setImportProgress('importProgressWrap','importProgressBar','importProgressLabel',100, imported+' filas importadas');
  const otras=textoNoAgregadas(plan);
  document.getElementById('weeklyImportSummary').innerHTML=
    `<div class="success"><strong>${imported?uno(imported,'intervención agregada','intervenciones agregadas'):'No se agregó nada'}</strong>${otras?` · ${otras}`:''}.<br>
    Fecha: ${esc(date)} • ${esc(week)} • Responsable: ${esc(tech)}${area?' • Área: '+esc(area):''}${conKg?`<br>A ${uno(conKg,'paro que ya estaba se le completaron','paros que ya estaban se les completaron')} los kg del reporte.`:''}</div>${avisosImportadas(nuevas)}`;

  document.getElementById('weeklyPreview').innerHTML='';
  document.getElementById('weeklyPaste').value='';
  services.revisarDia(); // si la fecha no se eligió hoy, el siguiente reporte empieza en hoy
  const hoy=iso(new Date()), sigue=document.getElementById('weeklyDate').value||=hoy;
  if(sigue!==hoy) document.getElementById('weeklyImportSummary').insertAdjacentHTML('beforeend',`<div class="notice">La fecha de arriba sigue en <strong>${esc(sigue)}</strong> para la siguiente hoja. Cámbiala si es de otro día.</div>`);
  services.render();
  toast(imported?uno(imported,'fila agregada','filas agregadas')+' al historial'+(otras?' · '+otras:''):'No se agregó nada: '+otras);
  setTimeout(()=>{ const w=document.getElementById('importProgressWrap'); if(w) w.style.display='none'; }, 1800);
}

export { parseDuration } from '../domain/duracion.js';

export function durationToMinutes(v){
  const p=parseDuration(v);
  return p.minutes;
}

export function clearWeeklyImport(){
  document.getElementById('weeklyPaste').value='';
  document.getElementById('weeklyPreview').innerHTML='';
  services.revisarDia();
}

