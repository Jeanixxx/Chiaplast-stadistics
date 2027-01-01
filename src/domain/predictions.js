/** Módulo: domain/predictions.js */
import { Chart } from '../vendor.js';

import { services } from '../core/services.js';

import { state } from '../core/state.js';

import { badge, esc, escAttr } from '../core/ui.js';

import { camposClasificacion, normTxt } from './failure-classifier.js';

import { MACHINES, enAlcance, iso, parseLocalDate } from './machines.js';

import { esFalla, leerCuenta } from './paros.js';

import { parosActuales } from './production.js';

import { MINIMO_FALLAS, TOPE_INTERVALOS, avisosDe, cuandoFalla, deDonde, predecir, vaEn } from './proxima-falla.js';

import { verValor } from './ver-numeros.js';

const EARLY_SIGNAL_WORDS=['ruido','vibracion','vibración','calentando','calienta','falseaba','falseo','intermitente','chispa','humo','olor','extraño','anomal','prealarm','pre-alarm','sobrecorriente','sobretemperatura'];

const INSIGNIA={alta:'b-bad',media:'b-warn',baja:'b-ok'};

/** Componente de un paro, o ''. Si no lo trae escrito sale de su descripción; se recuerda en la memoria y no se escribe en la base. */
export function componenteDe(paro){
  const e=paro.evento, bueno=c=>c && c!=='No especificado' ? c : '';
  return paro.componente ??= bueno(e.componente) || (e.desc ? bueno(camposClasificacion(e.desc).componente) : '');
}

/**
 * Componentes de las fallas de una lista de eventsInPeriod, del que más se repite al que menos: [{ comp, n, minutes }]. comp: '' = sin clasificar.
 * Sale del paro, no del evento en pantalla: no cambia según qué pantalla se abrió antes.
 */
export function componentesConFalla(evs){
  const cuenta=leerCuenta(state.db), por=new Map();
  evs.filter(e=>esFalla(e.clase,cuenta)).forEach(e=>{
    const comp=componenteDe(e.paro_), x=por.get(comp)||{comp,n:0,minutes:0};
    x.n++; x.minutes+=Number(e.minutes)||0;
    por.set(comp,x);
  });
  return [...por.values()].sort((a,b)=>b.n-a.n);
}

/** Lo elegido en Predictivo. El Dashboard usa lo mismo, para avisar de lo que allá sale en riesgo. */
const opciones=()=>({dias:Number(document.getElementById('predHistDays')?.value)||60, minimo:Number(document.getElementById('predMinEvents')?.value)||MINIMO_FALLAS});

/** Única fuente de riesgo: las predicciones del alcance actual, por máquina y por máquina + componente (ver predecir). No guarda nada. */
export function prediccionesActuales(){
  return predecir({
    paros:parosActuales().paros, maquinas:new Set(state.selectedMachine?[state.selectedMachine]:MACHINES()),
    cuenta:leerCuenta(state.db), hoy:iso(new Date()), componenteDe, ...opciones()
  });
}

/** Paros recientes del alcance, para el patrón semanal y las señales en el texto. */
function parosDelHistorial(dias, soloFallas){
  const alcance=enAlcance(), cuenta=leerCuenta(state.db), corte=new Date();
  corte.setDate(corte.getDate()-dias);
  const desde=iso(corte);
  return parosActuales().paros.filter(p=>{
    const {machine,date}=p.evento;
    if(!date || (state.selectedMachine && machine!==state.selectedMachine)) return false;
    if(machine && machine!=='SIN ASIGNAR' && !alcance.has(machine)) return false;
    return iso(parseLocalDate(date))>=desde && (!soloFallas || esFalla(p.clase,cuenta));
  });
}

function fillPredCompFilter(pares){
  const sel=document.getElementById('predCompFilter');
  if(!sel) return;
  const cur=sel.value;
  const list=[...new Set(pares.map(p=>p.componente))].sort();
  sel.innerHTML='<option value="">Todos los componentes</option>'+list.map(c=>`<option value="${esc(c)}">${esc(c)}</option>`).join('');
  if(cur && list.includes(cur)) sel.value=cur;
}

export function renderPrediccionesAvanzadas(){
  const {dias,minimo}=opciones();
  const {componentes}=prediccionesActuales();
  fillPredCompFilter(componentes);
  const compFilter=document.getElementById('predCompFilter')?.value||'';
  const preds=componentes.filter(p=>!compFilter||p.componente===compFilter);
  const pool=parosDelHistorial(dias, document.getElementById('predOnlyCorrectivo')?.value==='1');

  const altas=preds.filter(p=>p.nivel==='alta').length;
  const medias=preds.filter(p=>p.nivel==='media').length;
  const bajas=preds.filter(p=>p.nivel==='baja' && !p.vieja).length;
  const kpis=document.getElementById('predAlertKpis');
  if(kpis){
    kpis.innerHTML=[
      ['Riesgo alto',altas,'Superaron el intervalo medio'],
      ['Riesgo medio',medias,'≥70% del intervalo'],
      ['Riesgo bajo',bajas,'Dentro del patrón'],
      ['Pares analizados',preds.length,'Máquina + componente']
    ].map((x,i)=>`<div class="card kpi"><div class="label">${x[0]}</div><div class="value" style="${i===0&&altas?'color:var(--u-falla)':''}">${x[1]}</div><div class="sub">${x[2]}</div></div>`).join('');
  }

  const alertEl=document.getElementById('predAlertList');
  if(alertEl){
    const urg=preds.filter(p=>p.nivel!=='baja'), vistas=urg.slice(0,8);
    alertEl.innerHTML=urg.length?vistas.map(p=>`
      <div class="item" style="border-left:4px solid ${p.nivel==='alta'?'var(--u-falla)':'var(--u-aten-vivo)'}">
        <div class="flex" style="flex-wrap:wrap">
          <strong>Alerta: ${esc(p.machine)} — ${esc(p.componente)}</strong>
          <span class="badge ${INSIGNIA[p.nivel]}" style="white-space:normal">${p.nivel.toUpperCase()} · ${vaEn(p)}</span>
        </div>
        <div class="muted" style="font-size:13px;margin-top:4px">
          Última falla hace <strong>${p.diasDesde}</strong> día${p.diasDesde===1?'':'s'}: ${cuandoFalla(p)} · ${deDonde(p)}, confianza ${p.confianza}.
          ${p.nivel==='alta'?'Revisar / programar preventivo o stock de refacción.':''}
        </div>
      </div>`).join('')+(urg.length>vistas.length?`<p class="muted" style="font-size:13px">Hay ${urg.length-vistas.length} más en riesgo alto o medio: están en la tabla de abajo.</p>`:'')
      :preds.length?'<div class="success">Ningún componente pasa su intervalo normal con los filtros actuales.</div>'
      :`<div class="notice">Sin datos para avisar por componente: hacen falta ${minimo} fallas del mismo componente en una misma máquina, en los últimos ${dias} días.</div>`;
  }

  const tbody=document.getElementById('predTableAvanzada');
  if(tbody){
    tbody.innerHTML=preds.length?preds.map(p=>`<tr>
      <td><strong>${esc(p.machine)}</strong></td>
      <td>${esc(p.componente)}</td>
      <td>${esc(p.ultima)}</td>
      <td>${verValor('mtbf',p.promedio)}</td>
      <td>${p.diasDesde} d</td>
      <td><span class="badge ${p.vieja?'b-info':INSIGNIA[p.nivel]}">${p.vieja?'ya no aplica':p.nivel}</span></td>
      <td>${p.confianza}</td>
      <td>${p.n}</td>
    </tr>`).join(''):`<tr><td colspan="8" class="empty">Sin pares máquina+componente con ≥${minimo} fallas en ${dias} días. Importa reportes o reclasifica eventos.</td></tr>`;
  }

  // Patrón semanal
  if(state.charts.predWeek){ try{state.charts.predWeek.destroy()}catch{} }
  const days=['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
  const counts=new Array(7).fill(0);
  pool.forEach(p=>{ counts[parseLocalDate(p.evento.date).getDay()]++; });
  const wctx=document.getElementById('predWeekdayChart');
  if(wctx){
    state.charts.predWeek=new Chart(wctx,{
      type:'bar',
      data:{labels:days,datasets:[{label:'Eventos',data:counts,backgroundColor:'#2b7cb8'}]},
      options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false}},scales:{y:{beginAtZero:true,ticks:{stepSize:1}}}}
    });
  }

  // Señales tempranas NLP
  const earlyEl=document.getElementById('predEarlySignals');
  if(earlyEl){
    const hits=[];
    pool.slice().sort((a,b)=>String(b.evento.date).localeCompare(String(a.evento.date))).forEach(p=>{
      const t=normTxt(p.evento.desc||'');
      const found=EARLY_SIGNAL_WORDS.filter(w=>t.includes(normTxt(w)));
      if(found.length) hits.push({e:p.evento,comp:componenteDe(p),found:[...new Set(found)]});
    });
    earlyEl.innerHTML=hits.length?hits.slice(0,15).map(h=>`
      <div class="item">
        <div class="flex"><strong>${esc(h.e.machine)}</strong><span class="badge b-warn">${esc(h.found.join(', '))}</span></div>
        <div style="font-size:13px;margin:4px 0">${esc(h.e.desc)}</div>
        <div class="muted" style="font-size:13px">${esc(h.e.date)} · ${esc(h.comp||'sin componente')}</div>
      </div>`).join(''):'<div class="empty">No se detectaron señales tempranas en el historial filtrado</div>';
  }
}

export function renderPredictive(){
 document.getElementById('predictiveTable').innerHTML=(state.db.predictive||[]).filter(x=>!state.selectedMachine||x[1]===state.selectedMachine).map(x=>`<tr>${x.map((v,i)=>`<td>${i===6?badge(v):esc(v)}</td>`).join('')}</tr>`).join('')||'<tr><td colspan="7" class="empty">Sin mediciones</td></tr>';
 const p=(state.db.predictive||[]).filter(x=>x[1]===(state.selectedMachine||MACHINES()[0]));
 document.getElementById('conditionCards').innerHTML=p.slice(0,3).map(x=>`<div class="card"><div class="muted" style="font-size:13px">${esc(x[2])}</div><div style="font-size:23px;font-weight:800;margin:5px 0">${esc(x[3])} ${esc(x[4])}</div>${badge(x[6])}<div class="muted mt" style="font-size:13px">Umbral: ${esc(x[5])}</div></div>`).join('')||'<div class="empty">Sin datos de condición</div>';
 const listEl=document.getElementById('predNextFailList');
 if(listEl){
   const {maquinas}=prediccionesActuales(), faltan=(state.selectedMachine?1:MACHINES().length)-maquinas.length;
   const sin=faltan?`<p class="muted" style="font-size:13px">${faltan===1?'1 máquina':faltan+' máquinas'} sin fallas suficientes para estimar (hacen falta ${MINIMO_FALLAS}, no todas del mismo día).</p>`:'';
   listEl.innerHTML=maquinas.length?maquinas.map(r=>`<div class="item" data-maquina="${escAttr(r.machine)}"><div class="flex" style="flex-wrap:wrap"><strong>${esc(r.machine)}</strong><span class="badge ${r.vieja?'b-info':INSIGNIA[r.nivel]}">${cuandoFalla(r)}</span></div>
       <div class="muted" style="font-size:13px;margin-top:4px">${vaEn(r).replace(/^./,c=>c.toUpperCase())} · ${deDonde(r)}</div></div>`).join('')+sin
     :`<div class="empty">Insuficientes fallas (≥${MINIMO_FALLAS} de una misma máquina) para estimar próxima falla</div>`;
 }
 renderPrediccionesAvanzadas();
}

/** Próxima falla estimada de una máquina, con todas sus fallas. null si no hay suficientes. */
export function predecirProximaFalla(machineId){
  return predecir({paros:parosActuales().porMaquina.get(machineId)||[], maquinas:new Set([machineId]), cuenta:leerCuenta(state.db), hoy:iso(new Date()), dias:0, componenteDe:()=>''}).maquinas[0]||null;
}

// ---------- «Alertas activas» del Dashboard ----------

const AVISOS_A_LA_VISTA=6;
const plural=(n,uno,varios)=>n+' '+(n===1?uno:varios);

function renglonDeAviso({machine,nivel,riesgos,mediciones}){
  const lineas=[...mediciones.map(x=>`${esc(x[2])}: ${esc(x[3])} ${esc(x[4])} · ${esc(x[6])}`),
    ...riesgos.slice(0,3).map(r=>`${r.componente?esc(r.componente):'Máquina'}: ${cuandoFalla(r)}; ${vaEn(r)}`),
    ...(riesgos.length>3?['y '+plural(riesgos.length-3,'componente más','componentes más')]:[])];
  const rotulo=[mediciones.length&&'fuera de normal', nivel&&'riesgo '+(nivel==='alta'?'alto':'medio')].filter(Boolean).join(' · ');
  return `<button type="button" class="${nivel==='alta'||mediciones.length?'alert':'notice'}" data-aviso="${escAttr(machine)}" style="display:block;width:100%;min-height:42px;text-align:left;font-family:inherit;color:var(--u-tinta);border-width:0 0 0 4px;cursor:pointer;overflow-wrap:anywhere"><strong>${esc(machine)} • ${rotulo}</strong>${lineas.map(l=>'<br>'+l).join('')}</button>`;
}

/** Riesgo alto y medio, con la misma cuenta de Predictivo, más las mediciones fuera de normal. Tocar una lleva a su máquina. */
export function renderAlertas(){
  const el=document.getElementById('activeAlerts');
  if(!el) return;
  const alcance=new Set(state.selectedMachine?[state.selectedMachine]:MACHINES()), pred=prediccionesActuales();
  const avisos=avisosDe(pred, (state.db.predictive||[]).filter(x=>alcance.has(x[1])&&x[6]!=='Normal')), cuantos=f=>avisos.filter(f).length;
  const sinDatos=pred.revisadas?'':`<div class="notice">Sin datos para avisar: hacen falta ${MINIMO_FALLAS} fallas de una misma máquina${pred.mismoDia?', y no todas del mismo día':''}.</div>`;
  const revisadas=`${pred.revisadas===1?'Se revisó 1 máquina':'Se revisaron '+pred.revisadas+' máquinas'} con ${MINIMO_FALLAS} fallas o más.`;
  let html=sinDatos;
  if(avisos.length){
    const resumen=[[cuantos(a=>a.nivel==='alta'),'en riesgo alto'],[cuantos(a=>a.nivel==='media'),'en riesgo medio'],[cuantos(a=>a.mediciones.length),'con medición fuera de normal']].filter(([n])=>n).map(([n,t])=>n+' '+t).join(', ');
    const muchos=avisos.length>AVISOS_A_LA_VISTA;
    html=(muchos?`<p style="font-size:14px;margin:0 0 4px"><strong>${avisos.length} máquinas con aviso:</strong> ${resumen}. Aquí están las ${AVISOS_A_LA_VISTA} más urgentes.</p>`:'')
      +avisos.slice(0,AVISOS_A_LA_VISTA).map(renglonDeAviso).join('')
      +(muchos?`<div class="actions mt"><button type="button" class="btn" data-todas>Ver todas</button></div>`:'')+sinDatos
      +(pred.revisadas?`<p class="muted" style="font-size:13px;margin:8px 0 0">${revisadas}</p>`:'');
  } else if(pred.revisadas){
    const viejas=pred.maquinas.filter(r=>r.vieja).length;
    html=`<div class="success">${viejas?'Ninguna máquina para avisar':'Ninguna máquina pasa su intervalo normal'}. ${revisadas}${viejas?` ${plural(viejas,'lleva','llevan')} más de ${TOPE_INTERVALOS} veces su intervalo sin fallar: su patrón de antes ya no sirve.`:''}</div>`;
  }
  el.innerHTML=html;
  el.onclick=event=>{
    if(event.target.closest('[data-todas]')){ services.navigateToView('predictivo'); return; }
    const maquina=event.target.closest('[data-aviso]')?.dataset.aviso, select=document.getElementById('machineSelect');
    if(!maquina||!select) return;
    select.value=maquina;
    select.dispatchEvent(new Event('change',{bubbles:true}));
  };
}
