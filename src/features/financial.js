/** Módulo: features/financial.js */
import { services } from '../core/services.js';
import { jsPDF } from '../vendor.js';
import { Chart } from '../vendor.js';

import { state } from '../core/state.js';

import { descargarArchivo, esc, finEjemplos, saveFinConfig, toast } from '../core/ui.js';

import { calcularFinanciero } from '../domain/finanzas.js';

import { MACHINES, iso } from '../domain/machines.js';

import { CLASES, esFalla } from '../domain/paros.js';

import { numerosDe, periodRange } from '../domain/production.js';

import { textoFallas, textoVienen, verHoras } from '../domain/ver-numeros.js';


// ================= JUSTIFICACIÓN FINANCIERA DE COMPRAS =================

export function fillFinMachineSelect(){
  const sel=document.getElementById('finMachine');
  if(!sel) return;
  const cur=sel.value||window._finMachinePref||'';
  const ids=MACHINES();
  sel.innerHTML='<option value="">(Elegir máquina)</option>'+ids.map(m=>`<option value="${esc(m)}">${esc(m)}</option>`).join('');
  if(cur && [...sel.options].some(o=>o.value===cur)) sel.value=cur;
  else if(state.selectedMachine && ids.includes(state.selectedMachine)) sel.value=state.selectedMachine;
  window._finMachinePref=undefined;
}

export function onFinMachineChange(){
  const m=document.getElementById('finMachine')?.value||'';
  if(m && !horasPropias()) usarHorasRealesFin(false);
  else renderFinanciero();
  saveFinConfig(true);
}

/** Horas escritas a mano, o guardadas por una versión que no anotaba de dónde salieron: cambiar de máquina no las toca. */
const horasPropias=()=>!!document.getElementById('finHorasHombre')?.value && state.finHoras.de!=='paros';

/** De dónde salen las horas, para decirlo en pantalla. */
function textoHoras(){
  const {de,maquina,nota}=state.finHoras, otra='Para usar las fallas de la máquina elegida, toca «Usar horas reales del periodo».';
  if(nota) return nota;
  if(!document.getElementById('finHorasHombre')?.value) return '';
  return de==='paros'?`Horas guardadas antes, tomadas de los paros de ${maquina}. Para ponerlas al día con las fallas del periodo, toca «Usar horas reales del periodo».`:de==='mano'?'Horas de paro escritas a mano. '+otra
    :'Horas de paro guardadas antes: revisa que sean de esta máquina. '+otra;
}

export function usarHorasRealesFin(showToast){
  const machine=document.getElementById('finMachine')?.value||state.selectedMachine||'';
  if(!machine){
    if(showToast!==false) toast('Selecciona una máquina para usar horas reales','err');
    return;
  }
  const period=services.getDashPeriod();
  // Comprar la refacción evita una falla, no un preventivo: solo cuentan las horas de las fallas.
  const n=numerosDe([machine], period, state.dashRefDate), otros=Object.keys(CLASES).filter(c=>n.clases[c].n && !esFalla(c,n.cuenta)), nOtros=otros.reduce((a,c)=>a+n.clases[c].n,0);
  const {start,end}=periodRange(period, state.dashRefDate), fechas=period==='day'?'el '+iso(start):'del '+iso(start)+' al '+iso(end);
  // Las que empezaron en el periodo se cuentan igual que en las demás pantallas; las que ya venían se dicen aparte, porque sus horas también entran.
  const deFallas=n.fallas?n.fallas+(n.fallas===1?' falla de ':' fallas de ')+machine:textoVienen(n)+', de '+machine, tambien=n.fallas && n.vienen?' Entra también '+textoVienen(n)+'.':'';
  const hours=Math.round(n.minDeFalla/60*100)/100; // para la cuenta en pesos, con centésimas
  const el=document.getElementById('finHorasHombre');
  state.finHoras={de:'paros',maquina:machine,vista:machine};
  if(el){
    el.value=hours>0?hours:'';
    el.style.transition='background-color .5s';
    el.style.backgroundColor='#e6f1dc';
    setTimeout(()=>{ el.style.backgroundColor=''; },1500);
  }
  const aparte=otros.length?` ${nOtros===1?'1 paro que no es falla no se contó':nOtros+' paros que no son falla no se contaron'} (${otros.map(c=>CLASES[c].toLowerCase()).join(', ')}).`:'';
  state.finHoras.nota=(hours>0?`Horas de paro: ${verHoras(n.minDeFalla)} de ${deFallas}, ${fechas}.`+tambien+(n.sinDuracion?` ${n.sinDuracion} sin duración anotada.`:'')
    :`${machine} no tiene ${!n.paros?'paros registrados':n.fallas||n.vienen?'fallas con duración':'fallas registradas'} ${fechas}: escribe las horas a mano.`)+aparte;
  if(showToast!==false){
    toast(hours>0?(verHoras(n.minDeFalla)+' reales · '+textoFallas(n)+' en el periodo'):'Sin horas de falla en el periodo: escribe las horas a mano');
  }
  renderFinanciero();
}

/** Escribieron las horas a mano: se quedan aunque cambie la máquina. Si las borran, vuelven a salir de los paros. */
export function onFinHorasChange(){
  const de=document.getElementById('finHorasHombre')?.value?'mano':'';
  state.finHoras={de,maquina:'',vista:document.getElementById('finMachine')?.value||''};
  renderFinanciero();
}

/** Las horas de los paros son de todas las fallas del periodo, no de una. */
const alcanceAhorro=()=>state.finHoras.de==='paros'?'con las horas de falla del periodo':'por evento';

const pesos=n=>n==null?'—':'$'+n.toLocaleString('es-MX');

export function renderFinanciero(){
  services.fillFinMachineSelect();
  const machine=document.getElementById('finMachine')?.value||'';
  // Cambió la máquina en el filtro de arriba: las horas de los paros de la anterior no valen para esta.
  if(machine && machine!==state.finHoras.vista && !horasPropias()) return usarHorasRealesFin(false);
  state.finHoras.vista=machine||state.finHoras.vista;
  const capturado=id=>{ const v=document.getElementById(id)?.value??''; return v===''?null:Number(v)||0; };
  const costoRefaccion=capturado('finCostoRefaccion');
  const horasHombre=capturado('finHorasHombre');
  const costoHora=capturado('finCostoHora');
  const perdidaProdHora=capturado('finPerdidaProd');
  const multas=capturado('finMultas');
  const r=calcularFinanciero({costoRefaccion,horasHombre,costoHora,perdidaProdHora,multas});
  const {costoHombre,perdidaProduccion,costoTotal,ahorro,porcentajeAhorro,porcentajeMas,faltan}=r;
  const completo=!faltan.length, pct=n=>n==null?'—':n.toFixed(1)+'%';

  const kpisEl=document.getElementById('finKpis');
  if(kpisEl){
    kpisEl.innerHTML=[
      ['Costo refacción',pesos(costoRefaccion),costoRefaccion==null?'Falta capturarlo':'Inversión en stock','Costo estimado de comprar/tener la refacción en inventario'],
      ['Horas hombre',pesos(costoHombre),costoHombre==null?'Faltan horas de paro o costo por hora':horasHombre+' h × '+pesos(costoHora),'Mano de obra de una persona durante todo el paro'],
      ['Producción perdida',pesos(perdidaProduccion),perdidaProduccion==null?'Faltan horas de paro o pérdida por hora':pesos(perdidaProdHora)+'/h × '+horasHombre+' h','Valor de la producción no realizada por el paro'],
      ['COSTO TOTAL REAL',pesos(costoTotal),porcentajeMas==null?(completo?'':'Captura los datos de abajo para ver el resultado'):porcentajeMas.toFixed(1)+'% más que solo la refacción','Costo total de NO tener la refacción a tiempo']
    ].map((x,i)=>`<div class="card kpi" title="${esc(x[3])}"${i===3?' style="border:2px solid var(--red)"':''}><div class="label">${x[0]}</div><div class="value"${i===3?' style="color:var(--red);font-size:22px"':''}>${x[1]}</div><div class="sub">${x[2]}</div><div class="hint">${esc(x[3])}</div></div>`).join('');
  }
  const nota=document.getElementById('finNota');
  if(nota) nota.textContent=[
    completo?'':'Falta capturar: '+faltan.join(', ')+'.',
    multas==null&&completo?'Multas sin capturar: se cuentan como $0.':'',
    textoHoras(),
    finEjemplos().length?'Mismo valor que la versión anterior traía de ejemplo, revisa que sea el tuyo: '+finEjemplos().join(', ')+'.':''
  ].filter(Boolean).join(' ');

  renderWaterfall(...(completo?[costoRefaccion, costoHombre, perdidaProduccion, multas||0, costoTotal]:[0,0,0,0,0]));
  renderStackedBar(...(completo?[costoRefaccion, costoHombre, perdidaProduccion, multas||0, costoTotal]:[0,0,0,0,0]));
  renderAreaChart(perdidaProdHora||0, horasHombre||0);
  saveFinConfig();

  const items=[
    ['Refacción',costoRefaccion],
    ['Horas hombre',costoHombre],
    ['Producción perdida',perdidaProduccion],
    ['Multas / penalizaciones',multas]
  ];
  const tbody=document.getElementById('finDetalleTable');
  if(tbody){
    tbody.innerHTML=items.map(([c,v])=>`<tr><td>${esc(c)}</td><td>${pesos(v)}</td><td>${completo&&costoTotal>0?pct((v||0)/costoTotal*100):'—'}</td></tr>`).join('');
  }
  const setTxt=(id,t)=>{ const el=document.getElementById(id); if(el) el.textContent=t; };
  setTxt('finTotalDisplay',pesos(costoTotal));
  setTxt('finComparacionDisplay',porcentajeMas==null?'—':'+'+pct(porcentajeMas)+' vs. refacción');
  setTxt('finCostoHoraDisplay',pesos(perdidaProdHora));
  setTxt('finAhorroDisplay',pesos(ahorro));
  setTxt('finAhorroAlcance',alcanceAhorro());
  setTxt('finAhorroPctDisplay',pct(porcentajeAhorro));
  const pctRec=porcentajeAhorro==null?null:100-porcentajeAhorro;
  setTxt('finRecomendacionPct',pct(pctRec));
  const badge=document.getElementById('finRecomendacionBadge');
  if(badge){
    badge.textContent=pctRec==null?'SIN DATOS':pctRec<20?'URGENTE':pctRec<40?'ATENCIÓN':'VIABLE';
    badge.className='badge '+(pctRec==null?'b-info':pctRec<20?'b-bad':pctRec<40?'b-warn':'b-ok');
  }

  state.finData={machine,costoRefaccion,horasHombre,costoHora,perdidaProdHora,multas:multas||0,multasSinCapturar:multas==null,costoTotal,ahorro,porcentajeAhorro,porcentajeMas,faltan};
}

/** El PDF y el resumen copiado solo salen con los datos completos. */
function faltaCapturar(){
  renderFinanciero();
  if(!state.finData.faltan.length) return false;
  toast('Falta capturar: '+state.finData.faltan.join(', '),'err');
  return true;
}

function renderWaterfall(costoRef, costoHH, costoProd, multas, total){
  const ctx=document.getElementById('waterfallChart');
  if(!ctx) return;
  if(state.finCharts.waterfall){ try{state.finCharts.waterfall.destroy()}catch{} }
  if(total<=0 && costoRef<=0 && costoHH<=0 && costoProd<=0 && multas<=0){
    state.finCharts.waterfall=new Chart(ctx,{
      type:'bar',
      data:{labels:['Sin datos'],datasets:[{data:[0],backgroundColor:'#a5b1b7'}]},
      options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false},title:{display:true,text:'Configura los costos para ver el análisis'}}}
    });
    return;
  }
  const labels=['Refacción','Horas hombre','Prod. perdida','Multas','TOTAL'];
  const increments=[costoRef,costoHH,costoProd,multas,total];
  const colors=['#4d8f26','#c98a12','#b8651b','#c9303f','#c9303f'];
  let run=0;
  const base=[], rise=[];
  for(let i=0;i<4;i++){
    base.push(run);
    rise.push(increments[i]);
    run+=increments[i];
  }
  base.push(0);
  rise.push(total);
  state.finCharts.waterfall=new Chart(ctx,{
    type:'bar',
    data:{
      labels,
      datasets:[
        {label:'base',data:base,backgroundColor:'transparent',stack:'w',borderWidth:0},
        {label:'Costo',data:rise,backgroundColor:colors,stack:'w',borderRadius:4}
      ]
    },
    options:{
      responsive:true,maintainAspectRatio:false,
      plugins:{
        legend:{display:false},
        tooltip:{callbacks:{label:c=>{
          if(c.datasetIndex===0) return null;
          return '$'+Number(c.raw||0).toLocaleString('es-MX');
        }}}
      },
      scales:{
        x:{stacked:true},
        y:{stacked:true,beginAtZero:true,ticks:{callback:v=>'$'+Number(v).toLocaleString('es-MX')}}
      }
    }
  });
}

function renderStackedBar(costoRef, costoHH, costoProd, multas, total){
  const ctx=document.getElementById('stackedBarChart');
  if(!ctx) return;
  if(state.finCharts.stacked){ try{state.finCharts.stacked.destroy()}catch{} }
  state.finCharts.stacked=new Chart(ctx,{
    type:'bar',
    data:{
      labels:['Escenario falla\n(sin stock)','Escenario óptimo\n(refacción en stock)'],
      datasets:[
        {label:'Refacción',data:[costoRef,costoRef],backgroundColor:'#4d8f26',borderRadius:4},
        {label:'Horas hombre',data:[costoHH,0],backgroundColor:'#c98a12',borderRadius:4},
        {label:'Prod. perdida',data:[costoProd,0],backgroundColor:'#b8651b',borderRadius:4},
        {label:'Multas',data:[multas,0],backgroundColor:'#c9303f',borderRadius:4}
      ]
    },
    options:{
      responsive:true,maintainAspectRatio:false,
      plugins:{
        legend:{position:'bottom'},
        tooltip:{callbacks:{label:c=>c.dataset.label+': $'+Number(c.raw||0).toLocaleString('es-MX')}}
      },
      scales:{
        x:{stacked:true},
        y:{stacked:true,beginAtZero:true,ticks:{callback:v=>'$'+Number(v).toLocaleString('es-MX')}}
      }
    }
  });
}

function renderAreaChart(perdidaHora, horas){
  const ctx=document.getElementById('areaChart');
  if(!ctx) return;
  if(state.finCharts.area){ try{state.finCharts.area.destroy()}catch{} }
  const horasMax=Math.max(Math.ceil(horas*1.5)||12, 12);
  const labels=[], data=[];
  for(let h=0;h<=horasMax;h++){
    labels.push(h+'h');
    data.push(perdidaHora*h);
  }
  state.finCharts.area=new Chart(ctx,{
    type:'line',
    data:{
      labels,
      datasets:[{
        label:'Pérdida acumulada (MXN)',
        data,
        fill:true,
        backgroundColor:'rgba(201,48,63,0.28)',
        borderColor:'#c9303f',
        borderWidth:3,
        tension:0.25,
        pointRadius:2
      }]
    },
    options:{
      responsive:true,maintainAspectRatio:false,
      plugins:{
        legend:{display:false},
        tooltip:{callbacks:{label:c=>'$'+Number(c.raw||0).toLocaleString('es-MX')}}
      },
      scales:{
        y:{beginAtZero:true,ticks:{callback:v=>'$'+Number(v).toLocaleString('es-MX')}},
        x:{title:{display:true,text:'Horas de paro',font:{size:13}}}
      }
    }
  });
}

export async function exportarFinancieroPDF(){
  if(faltaCapturar()) return;
  try{
    await new Promise(r=>setTimeout(r,120));
      const doc=new jsPDF({unit:'pt',format:'a4'});
    const W=doc.internal.pageSize.getWidth();
    let y=50;
    doc.setFontSize(16);
    doc.text('Analisis financiero - Justificacion de compras',40,y); y+=22;
    doc.setFontSize(11);
    doc.text('Maquina: '+(state.finData.machine||'—')+'  |  Fecha: '+new Date().toLocaleDateString('es-MX'),40,y); y+=20;
    doc.text('Periodo ref.: '+services.getDashPeriod()+' · '+state.dashRefDate,40,y); y+=28;
    doc.setFontSize(12);
    doc.text('Desglose de costos',40,y); y+=18;
    doc.setFontSize(10);
    const rows=[
      ['Refaccion','$'+state.finData.costoRefaccion.toLocaleString('es-MX')],
      ['Horas hombre ('+state.finData.horasHombre+' h x $'+state.finData.costoHora+')','$'+(state.finData.horasHombre*state.finData.costoHora).toLocaleString('es-MX')],
      ['Produccion perdida','$'+(state.finData.perdidaProdHora*state.finData.horasHombre).toLocaleString('es-MX')],
      ['Multas'+(state.finData.multasSinCapturar?' (sin capturar)':''),'$'+state.finData.multas.toLocaleString('es-MX')],
      ['COSTO TOTAL REAL','$'+state.finData.costoTotal.toLocaleString('es-MX')]
    ];
    rows.forEach(([a,b],i)=>{
      if(i===4) doc.setFont(undefined,'bold');
      doc.text(a,40,y); doc.text(b,W-160,y); y+=16;
      doc.setFont(undefined,'normal');
    });
    y+=12;
    const chartIds=['waterfallChart','stackedBarChart','areaChart'];
    for(const id of chartIds){
      const canvas=document.getElementById(id);
      if(!canvas) continue;
      try{
        if(y>520){ doc.addPage(); y=50; }
        const img=canvas.toDataURL('image/png');
        const h=Math.min(220,(W-80)*0.45);
        doc.setFontSize(11); doc.text(id.replace('Chart',''),40,y); y+=8;
        doc.addImage(img,'PNG',40,y,W-80,h);
        y+=h+16;
      }catch(e){ console.warn('No se pudo embeber',id,e); }
    }
    if(y>720){ doc.addPage(); y=50; }
    const pct=state.finData.costoTotal>0?((state.finData.costoRefaccion/state.finData.costoTotal)*100).toFixed(1):'0';
    doc.setFontSize(11);
    doc.text('Recomendacion: la refaccion representa el '+pct+'% del costo total de falla.',40,y); y+=16;
    doc.text('Ahorro estimado al tener stock: $'+state.finData.ahorro.toLocaleString('es-MX')+' '+alcanceAhorro()+'.',40,y);
    await descargarArchivo('justificacion_compras_'+(state.finData.machine||'general')+'_'+iso(new Date())+'.pdf',doc.output('blob'),'PDF con gráficas generado');
  }catch(err){
    console.error(err);
    toast('Error al generar PDF','err');
  }
}

export function copiarFinanciero(){
  if(faltaCapturar()) return;
  const texto=`ANALISIS FINANCIERO - JUSTIFICACION DE COMPRAS
=============================================
Maquina: ${state.finData.machine||'—'}
Fecha: ${new Date().toLocaleDateString('es-MX')}
Periodo: ${services.getDashPeriod()} · ${state.dashRefDate}

DESGLOSE:
- Refaccion: $${state.finData.costoRefaccion.toLocaleString('es-MX')}
- Horas hombre (${state.finData.horasHombre} h x $${state.finData.costoHora}): $${(state.finData.horasHombre*state.finData.costoHora).toLocaleString('es-MX')}
- Produccion perdida: $${(state.finData.perdidaProdHora*state.finData.horasHombre).toLocaleString('es-MX')}
- Multas${state.finData.multasSinCapturar?' (sin capturar)':''}: $${state.finData.multas.toLocaleString('es-MX')}
---------------------------------------------
COSTO TOTAL REAL: $${state.finData.costoTotal.toLocaleString('es-MX')}${state.finData.porcentajeMas==null?'':' ('+state.finData.porcentajeMas.toFixed(1)+'% mas que solo la refaccion)'}

RECOMENDACION:
La refaccion es el ${state.finData.costoTotal>0?((state.finData.costoRefaccion/state.finData.costoTotal)*100).toFixed(1):0}% del costo total de falla.
Ahorro estimado con stock preventivo: $${state.finData.ahorro.toLocaleString('es-MX')} ${alcanceAhorro()}.`;
  if(navigator.clipboard?.writeText){
    navigator.clipboard.writeText(texto).then(()=>toast('Resumen copiado')).catch(()=>fallbackCopy(texto));
  } else fallbackCopy(texto);
}

function fallbackCopy(texto){
  const ta=document.createElement('textarea');
  ta.value=texto; document.body.appendChild(ta); ta.select();
  try{ document.execCommand('copy'); toast('Resumen copiado'); }catch{ toast('No se pudo copiar','err'); }
  document.body.removeChild(ta);
}

