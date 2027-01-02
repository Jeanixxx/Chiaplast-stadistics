/** Módulo: features/report-pdf.js */
import { services } from '../core/services.js';
import { jsPDF } from '../vendor.js';
import { Chart } from '../vendor.js';

import { state } from '../core/state.js';

import { pantallaCerrada } from '../core/cerrados.js';

import { descargarArchivo, esc, toast } from '../core/ui.js';

import { MACHINES, isAllAreas, iso, nombreArea } from '../domain/machines.js';

import { cuantasDelMes, preventivos } from '../domain/preventivos.js';

import { CLASES, HORAS_SUPUESTAS, leerCuenta } from '../domain/paros.js';

import { componenteDe } from '../domain/predictions.js';

import { diasDe, downtimeMinutes, en90Dias, esCorto, eventsInPeriod, numerosDe, periodRange, textoFueraDeLista } from '../domain/production.js';

import { MISMO_DIA, fijo, notaSinParos, soloMismoDia, textoVienen, verHoras, verNumero } from '../domain/ver-numeros.js';

import { mToDisplay } from './meals.js';

import { TEAM, collectPersonJobs, personStats, textoHorasDe, trabajosDelPeriodo } from './team.js';



import { recomendarRefacciones } from '../views/history.js';

// ================= INFORME PDF =================

export function fillReportMachineSelect(){
  const sel=document.getElementById('reportMachine');
  if(!sel)return;
  const cur=sel.value;
  sel.innerHTML='<option value="">'+esc(state.selectedMachine?'La del filtro de arriba: '+state.selectedMachine:'Todas ('+(isAllAreas()?'toda la planta':nombreArea(state.currentArea))+')')+'</option>'+MACHINES().map(m=>`<option value="${esc(m)}">${esc(m)}</option>`).join('');
  if([...sel.options].some(o=>o.value===cur))sel.value=cur;
}

function tempCanvas(w,h){
  const c=document.createElement('canvas');c.width=w;c.height=h;c.style.position='fixed';c.style.left='-9999px';c.dataset.papel='1';
  document.body.appendChild(c);return c;
}

const PERIODOS={day:'Día',week:'Semana',month:'Mes'};
const enDias=n=>n.mtbf===null?'sin dato':fijo(n.mtbf)+' días';

const DIAS=['domingos','lunes','martes','miércoles','jueves','viernes','sábados'];
/** Cómo se contó, con lo que la planta todavía no confirma dicho como supuesto. maquinas: las de numerosDe. */
function comoSeConto(maquinas){
  const cuenta=leerCuenta(state.db), supuesto=' (supuesto, falta confirmar)', areas=[...new Set(maquinas.filter(m=>!m.soloSuma).map(m=>m.area))];
  const conocidas=areas.filter(a=>cuenta.horas[a]), faltan=areas.filter(a=>!cuenta.horas[a]), sinDescanso=areas.filter(a=>!cuenta.descanso[a]), nombres=l=>l.map(a=>nombreArea(a)||'Sin área').join(', ');
  return 'Cómo se contó: '+[
    ...conocidas.map(a=>nombres([a])+' trabaja '+cuenta.horas[a]+' h por día (confirmado)'),
    ...(faltan.length?[HORAS_SUPUESTAS+' h por día en '+nombres(faltan)+supuesto]:[]),
    ...areas.filter(a=>cuenta.descanso[a]).map(a=>nombres([a])+(cuenta.descanso[a]==='no'?' trabaja los 7 días':' descansa los '+DIAS[cuenta.descanso[a]])+' (confirmado)'),
    ...(sinDescanso.length?['los 7 días en '+nombres(sinDescanso)+supuesto]:[]),
    (cuenta.mismoDia==='una'?'varias fallas del mismo día en una máquina son una':'dos fallas el mismo día son dos')+(cuenta.confirmado.mismoDia?'':supuesto),
    'un apagón suma horas de paro y '+(cuenta.apagonEsFalla?'sí':'no')+' es falla'+(cuenta.confirmado.apagon?'':supuesto)
  ].join('; ')+'. Lo que se marcó como repetido cuenta una vez.';
}

export async function descargarInforme(){
  const status=document.getElementById('reportStatus');
  if(!status){ toast('No se encontró el panel de informes'); return; }
  status.textContent='Generando informe…';
  try{
  const machine=document.getElementById('reportMachine')?.value||state.selectedMachine||''; // sin elegir aquí, la del filtro de arriba: lo mismo que se ve en pantalla
  const chk=id=>!!document.getElementById(id)?.checked;
  const incDash=chk('reportIncDash');
  const incMach=chk('reportIncMach');
  const incTeam=chk('reportIncTeam');
  const incMeal=chk('reportIncMeal');
  const incPm=chk('reportIncPm');
  const incEvents=chk('reportIncEvents');
  const incParts=chk('reportIncParts');
  const period=services.getDashPeriod(), ref=state.dashRefDate;
  const doc=new jsPDF({unit:'pt',format:'a4'});
  const W=doc.internal.pageSize.getWidth();
  let y=50;
  const ensureSpace=(need)=>{ if(y+need>780){ doc.addPage(); y=50; } };
  const parrafo=(texto,sangria=40)=>{ doc.splitTextToSize(texto,W-40-sangria).forEach(t=>{ensureSpace(14);doc.text(t,sangria,y);y+=14;}); };
  const {start,end}=periodRange(period, ref), desde=iso(start), hasta=iso(end), ids=machine?[machine]:undefined;
  const areaTxt=isAllAreas()?'Toda la planta':nombreArea(state.currentArea);
  const fuera=machine?'':textoFueraDeLista(period, ref);
  doc.setFontSize(16);doc.text('Informe de mantenimiento — '+(machine||('Área '+areaTxt)),40,y);
  doc.setFontSize(10);y+=16;doc.text('Fecha de referencia: '+ref+' · Periodo: '+PERIODOS[period]+(period==='day'?'':', del '+desde+' al '+hasta),40,y);
  y+=24;

  if(incDash){
    ensureSpace(80);
    const r=numerosDe(ids, period, ref), cuantas=r.maquinas.filter(m=>!m.soloSuma && !m.fuera).length;
    const nota=[notaSinParos(r), r.enCurso && r.dias && !r.sinRegistros?'hasta el '+r.hasta:''].filter(Boolean).join(', ');
    doc.setFontSize(13);doc.text('Dashboard — KPIs',40,y);y+=16;
    doc.setFontSize(10);
    parrafo('Disponibilidad: '+verNumero('disponibilidad',r)+(nota?' ('+nota+')':'')+' · Máquinas en alcance: '+cuantas);
    parrafo('Paro total: '+verHoras(r.total)+' en '+r.paros+(r.paros===1?' paro':' paros')+(r.paros?' ('+Object.entries(r.clases).filter(([,c])=>c.n).map(([k,c])=>CLASES[k].toLowerCase()+' '+verHoras(c.min)).join(', ')+')':''));
    const mismoDia=soloMismoDia(r)?' ('+MISMO_DIA+')':'';
    const mtbf=enDias(r)+(r.mtbf===null && esCorto(r)?' en el periodo'+mismoDia+'; en los últimos 90 días, '+enDias(en90Dias(r)):mismoDia);
    const deFallas=[textoVienen(r), r.sinDuracion?r.sinDuracion+' sin duración anotada':''].filter(Boolean).join(', ');
    parrafo('Fallas: '+r.fallas+(deFallas?' ('+deFallas+')':'')+' · MTTR: '+verNumero('mttr',r)+' · MTBF: '+mtbf);
    if(fuera) parrafo(fuera+' (máquinas sin dar de alta; no se suma al total)');
    parrafo(comoSeConto(r.maquinas));
    y+=6;
  }

  if(incMach){
    ensureSpace(120);
    const evs=eventsInPeriod(machine||null, period, !machine, ref);
    const mins=downtimeMinutes(evs);
    const byDay={};evs.forEach(x=>diasDe(x).forEach(({dia,min})=>{byDay[dia]=(byDay[dia]||0)+min/60;}));
    const days=Object.keys(byDay).sort();
    const freq={};evs.forEach(x=>{const k=x.desc||x.type;freq[k]=(freq[k]||0)+1;});
    const top=Object.entries(freq).sort((a,b)=>b[1]-a[1]).slice(0,6);
    const cv=tempCanvas(900,420);
    const ch=new Chart(cv,{type:'bar',data:{labels:days.length?days:['Sin datos'],datasets:[{label:'Horas paradas',data:days.length?days.map(d=>+byDay[d].toFixed(2)):[0],backgroundColor:'#c9303f'}]},options:{responsive:false,animation:false,scales:{y:{beginAtZero:true}}}});
    await new Promise(r=>setTimeout(r,80));
    ensureSpace(280);
    doc.setFontSize(13);doc.text('Desempeño de máquinas',40,y);y+=8;
    const img=ch.toBase64Image();doc.addImage(img,'PNG',40,y,W-80,(W-80)*420/900);
    y+=(W-80)*420/900+16;
    doc.setFontSize(10);
    doc.text('Eventos: '+evs.length+' · Horas paradas: '+verHoras(mins)+(fuera?' · '+fuera:''),40,y);y+=14;
    doc.text('Incidencias más recurrentes:',40,y);y+=14;
    top.forEach(([k,n])=>{ensureSpace(14);doc.text('• '+String(k).slice(0,70)+' ('+n+'x)',48,y);y+=13;});
    ch.destroy();cv.remove();
    y+=8;
  }

  if(incTeam){
    ensureSpace(120);
    const todos=trabajosDelPeriodo(period,ref).filter(t=>!machine||t.maquina===machine);
    const ranking=TEAM().map(r=>{const jobs=collectPersonJobs(r[0],period,ref,todos);const st=personStats(jobs);return Object.assign({name:r[0]},st);}).sort((a,b)=>b.hours-a.hours);
    const cv=tempCanvas(900,Math.max(300,ranking.length*32||300));
    const ch=new Chart(cv,{type:'bar',data:{labels:ranking.length?ranking.map(p=>p.name):['Sin personal'],datasets:[{label:'Horas',data:ranking.length?ranking.map(p=>+p.hours.toFixed(2)):[0],backgroundColor:'#2b7cb8'}]},options:{indexAxis:'y',responsive:false,animation:false,scales:{x:{beginAtZero:true}}}});
    await new Promise(r=>setTimeout(r,80));
    ensureSpace(260);
    doc.setFontSize(13);doc.text('Desempeño de personal'+(machine?' en '+machine:''),40,y);y+=8;
    const imgH=Math.min(420,(W-80)*cv.height/cv.width);
    const img=ch.toBase64Image();doc.addImage(img,'PNG',40,y,W-80,imgH);
    y+=imgH+14;
    doc.setFontSize(10);
    ranking.forEach(p=>{ensureSpace(14);doc.text(p.name+': '+p.count+(p.count===1?' trabajo · ':' trabajos · ')+textoHorasDe(p),40,y);y+=13;});
    ch.destroy();cv.remove();
    y+=8;
  }

  if(incMeal && !pantallaCerrada('comidas')){
    ensureSpace(80);
    doc.setFontSize(13);doc.text('Rol de comidas',40,y);y+=16;
    doc.setFontSize(10);
    const semana=(state.db.meal.semanaActual&&state.db.meal.semanaActual.length)?state.db.meal.semanaActual:null;
    if(semana){
      semana.forEach(d=>{ensureSpace(14);doc.text(d.dia+' ('+mToDisplay(d.fecha)+')  AM: '+d.manana+'  PM: '+d.tarde,40,y);y+=14;});
    }else{
      const ultimos=(state.db.meal.historial||[]).slice(-14);
      if(!ultimos.length){doc.text('Sin registros de rol de comidas.',40,y);y+=14;}
      else ultimos.forEach(r=>{ensureSpace(14);doc.text(mToDisplay(r.fecha)+' ('+r.dia+') · '+r.turno+' · '+r.empleado,40,y);y+=14;});
    }
    y+=8;
  }

  if(incPm){
    ensureSpace(80);
    doc.setFontSize(13);doc.text('Plantilla / planes preventivos',40,y);y+=16;
    doc.setFontSize(10);
    const mes=iso(ref).slice(0,7),{total,hechas,sinLiberar}=cuantasDelMes(preventivos(state.db.pmChecks),mes,{area:isAllAreas()?'':state.currentArea,code:machine,maquinas:state.LIVE_MACHINE_DB});
    if(total){doc.text('Preventivos de '+mes+': '+hechas+' de '+total+' hechos'+(sinLiberar?' · '+sinLiberar+' sin liberar':''),40,y);y+=15;}
    const pms=(state.db.pm||[]).filter(p=>!machine||p[0]===machine).slice(0,25);
    if(!pms.length){doc.text('Sin planes preventivos en el alcance.',40,y);y+=14;}
    else pms.forEach(p=>{ensureSpace(14);doc.text((p[0]||'')+' · '+(p[1]||'')+' · '+(p[2]||'')+' · prox: '+(p[4]||''),40,y);y+=13;});
    y+=8;
  }

  if(incEvents){
    ensureSpace(120);
    const evs=eventsInPeriod(machine||null, period, !machine, ref);
    const byComp={};
    evs.forEach(e=>{
      const c=componenteDe(e.paro_)||e.paro_.evento.clasificacion||e.type||'Otro';
      byComp[c]=(byComp[c]||0)+1;
    });
    const labels=Object.keys(byComp).sort((a,b)=>byComp[b]-byComp[a]).slice(0,10);
    const cv=tempCanvas(900,360);
    const ch=new Chart(cv,{type:'bar',data:{labels:labels.length?labels:['Sin datos'],datasets:[{data:labels.length?labels.map(l=>byComp[l]):[0],backgroundColor:'#7a8a93'}]},options:{responsive:false,animation:false,plugins:{legend:{display:false}},scales:{y:{beginAtZero:true}}}});
    await new Promise(r=>setTimeout(r,80));
    ensureSpace(260);
    doc.setFontSize(13);doc.text('Fallas y eventos (componentes)',40,y);y+=8;
    const img=ch.toBase64Image();doc.addImage(img,'PNG',40,y,W-80,(W-80)*360/900);
    y+=(W-80)*360/900+14;
    doc.setFontSize(10);doc.text('Total eventos en alcance: '+evs.length,40,y);y+=16;
    ch.destroy();cv.remove();
  }

  if(incParts){
    ensureSpace(120);
    const top=recomendarRefacciones(machine);
    const cv=tempCanvas(900,320);
    const ch=new Chart(cv,{type:'bar',data:{labels:top.length?top.map(t=>t.comp):['Sin datos'],datasets:[{label:'Frecuencia',data:top.length?top.map(t=>t.freq):[0],backgroundColor:'#c98a12'}]},options:{responsive:false,animation:false,plugins:{legend:{display:false}},scales:{y:{beginAtZero:true}}}});
    await new Promise(r=>setTimeout(r,80));
    ensureSpace(240);
    doc.setFontSize(13);doc.text('Ranking componentes / refacciones'+(machine?' de '+machine:''),40,y);y+=8;
    const img=ch.toBase64Image();doc.addImage(img,'PNG',40,y,W-80,(W-80)*320/900);
    y+=(W-80)*320/900+14;
    doc.setFontSize(10);
    top.forEach(t=>{ensureSpace(14);doc.text(t.comp+': '+t.freq+'x · prioridad '+t.prioridad,40,y);y+=13;});
    ch.destroy();cv.remove();
  }

  const entregado=await descargarArchivo('informe_mantenimiento_'+ref+'.pdf',doc.output('blob'),'PDF generado');
  status.textContent=entregado?'Informe descargado.':'El informe no se guardó. Inténtalo de nuevo.';
  }catch(err){
    console.error(err);
    status.textContent='Error al generar el informe: '+(err?.message||'desconocido');
    toast('Error al generar PDF','err');
  }
}

