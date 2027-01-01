/** Módulo: features/monthly-import.js */
import { services } from '../core/services.js';

import { state } from '../core/state.js';

import { badge, esc, save, toast } from '../core/ui.js';

import { foliosDe } from '../domain/ordenes.js';

import { olvidarParos } from '../domain/production.js';

import { iso } from '../domain/machines.js';

import { RE_TABLERO_MES, claves, esObjeto, leerJson, mesesEnBase } from '../data/respaldo.js';

import { esRegistro } from '../domain/preventivos.js';

import { ensurePerson } from './team.js';

import { uno } from './paros.js';

import { SIN_ALTA, TITULOS_PEGADO, agregarImportado, avisoSinAlta, avisosImportadas, celdasPegado, escucharCasillas, estadoFila, maquinaDelCatalogo, parseDuration, resumenPegado, revisarPegado, sinAlta, textoNoAgregadas, verDuracion } from './weekly-import.js';


// ================= REPORTE MENSUAL =================

const MESES_ES = {
  'enero':1,'febrero':2,'marzo':3,'abril':4,'mayo':5,'junio':6,
  'julio':7,'agosto':8,'septiembre':9,'setiembre':9,'octubre':10,'noviembre':11,'diciembre':12
};

function parseSpanishDate(str){
  const s=String(str||'').trim().toLowerCase()
    .replace(/\s+/g,' ')
    .replace(/[ºª]/g,'')
    .normalize('NFD').replace(/[\u0300-\u036f]/g,''); // quita acentos
  // "1 de agosto de 2026" / "01 de agosto 2026" / "1 agosto 2026"
  let m=s.match(/^(\d{1,2})\s*(?:de\s+)?([a-z]+)\s*(?:de\s+)?(\d{4})$/);
  if(m){
    const day=+m[1];
    const mon=MESES_ES[m[2]];
    const year=+m[3];
    if(mon && day>=1 && day<=31) return iso(new Date(year, mon-1, day, 12, 0, 0));
  }
  // fallback YYYY-MM-DD o DD/MM/YYYY
  if(/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0,10);
  m=s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if(m) return iso(new Date(+m[3], +m[2]-1, +m[1], 12, 0, 0));
  return null;
}

function parseMonthlyRows(text,area){
  return String(text||'')
    .split(/\r?\n/)
    .map(x=>x.trimEnd())
    .filter(x=>x.trim())
    .map((line,index)=>{
      // Prefer tab, else 2+ spaces
      let cols = line.includes('\t') ? line.split('\t') : line.split(/\s{2,}/);
      // Si se pegó con un solo espacio entre campos, intentar separar por patrones conocidos
      if(cols.length < 4){
        // Heurística: fecha al inicio, luego tipo (MAYÚSCULAS), máquina (código), resto descripción + horas
        const alt = line.match(/^(.+?)\s+(CORRECTIVO|PREVENTIVO|EVENTO|FALLA|APAG[OÓ]N|E-STOP|ALARMA)?\s*([A-Z0-9][\w\- ]*?[A-Z0-9\d])?\s+(.+?)(?:\s+(\d{1,2}:\d{2}\s*(?:a\.?\s*m\.?|p\.?\s*m\.?)?)\s+(\d{1,2}:\d{2}\s*(?:a\.?\s*m\.?|p\.?\s*m\.?)?)?\s+(\d{1,2}:\d{2}))?$/i);
        if(alt){
          cols = [alt[1]||'', alt[2]||'', alt[3]||'', alt[4]||'', alt[5]||'', alt[6]||'', alt[7]||''];
        }
      }
      const c = cols.map(x=>String(x||'').trim());
      const dateRaw = c[0]||'';
      const dateIso = parseSpanishDate(dateRaw) || '';
      const type = (c[1]||'').toUpperCase() || (c[3] ? 'EVENTO' : 'NOTA');
      const rawMachine = c[2]||'';
      const machine = rawMachine ? maquinaDelCatalogo(rawMachine,area) : 'SIN ASIGNAR';
      // Si la descripción quedó vacía pero hay texto en columnas posteriores, juntar
      let description = c[3]||'';
      let start = c[4]||'', end = c[5]||'', duration = c[6]||'';
      // Casos donde tipo/máquina vacíos y la descripción está en col 1 o 2
      if(!c[1] && !c[2] && c[3]===''){
        // "2 de agosto de 2026			maquinas en reposo			00:00"
        // tras split por tabs: [fecha, '', '', 'maquinas...', '', '', '00:00'] o similar
        description = c.find((v,i)=>i>0 && v && !/^\d{1,2}:\d{2}/.test(v) && !/a\.?\s*m\.?|p\.?\s*m\.?/i.test(v)) || description;
        duration = c.find(v=>/^\d{1,2}:\d{2}$/.test(v)) || duration;
      }
      // Ajuste: a veces la descripción arrastra horas si no había tabs
      if(!duration && !line.includes('\t')){
        const dm = description.match(/(\d{1,2}:\d{2})\s*$/);
        if(dm){ duration=dm[1]; description=description.replace(/\s*\d{1,2}:\d{2}\s*$/,'').trim(); }
      }
      return {
        row: String(index+1),
        linea: line,
        dateRaw,
        date: dateIso,
        type,
        rawMachine,
        machine,
        description: description || (type==='NOTA' ? 'Sin descripción' : ''),
        start,
        end,
        duration
      };
    });
}

/** Filas del reporte mensual y qué se hace con cada una. */
function leerMensual(){
  const texto=document.getElementById('monthlyPaste').value, area=document.getElementById('monthlyArea').value, rows=parseMonthlyRows(texto,area);
  return {rows, plan:revisarPegado('mensual',rows,JSON.stringify([texto,area]))};
}
// Con otra área la máquina puede ser otra y la comparación también.
document.getElementById('monthlyArea')?.addEventListener('change',()=>{ if(document.getElementById('monthlyPreview').innerHTML) previewMonthlyImport(); });

export function previewMonthlyImport(){
  const {rows,plan}=leerMensual();
  const box=document.getElementById('monthlyPreview');
  if(!rows.length){
    box.innerHTML='<div class="notice">No se encontraron filas para analizar.</div>';
    return;
  }
  let ok=0, warn=0;
  const issues=[];
  const rowStatus=rows.map((r,i)=>{
    const miss=[];
    if(!r.date) miss.push('fecha');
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
        <thead><tr>${TITULOS_PEGADO}<th>#</th><th>Fecha</th><th>Tipo</th><th>Equipo original</th><th>Máquina</th><th>Descripción</th><th>Inicio</th><th>Fin</th><th>Duración</th><th>Estado</th></tr></thead>
        <tbody>
          ${rows.map((r,i)=>{
            const miss=rowStatus[i];
            const st=estadoFila(r,miss);
            return `<tr>${celdasPegado(plan[i],i,rows)}
            <td>${esc(r.row)}</td>
            <td>${r.date?esc(r.date):'<span class="badge b-bad">'+esc(r.dateRaw)+'</span>'}</td>
            <td>${badge(r.type)}</td>
            <td>${esc(r.rawMachine||'—')}</td>
            <td><strong>${esc(r.machine)}</strong></td>
            <td>${esc(r.description)}</td>
            <td>${esc(r.start)}</td>
            <td>${esc(r.end)}</td>
            <td>${verDuracion(r.duration)}</td>
            <td>${st}</td>
          </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>
    <div class="muted" style="font-size:13px;margin-top:10px">
      <strong>Cómo se interpreta:</strong> OK = fecha, máquina, descripción y duración legibles.
      Incompleto = falta campo o duración no legible (puedes importar igual; las filas sin fecha no se agregan y se quedan en el cuadro).
      Los kg desperdiciados del periodo se estiman con <em>capacidad diaria de la máquina × (minutos de paro / minutos que trabaja su área al día)</em> cuando no hay Dato1/Dato2 del reporte diario.
      Sin alta = ${SIN_ALTA}: el paro se guarda, pero se cuenta aparte como «Fuera de lista».
      ${issues.length?`<br><br><strong>Detalle:</strong><br>${issues.slice(0,15).map(esc).join('<br>')}${issues.length>15?'<br>…':''}`:''}
    </div>`;
  escucharCasillas(box,'mensual',plan);
}

export function importMonthlyReport(){
  const {rows,plan}=leerMensual();
  if(!rows.length){toast('No hay filas para importar');return;}
  if(!rows.some(r=>r.date)){ previewMonthlyImport(); toast('Ninguna fila tiene una fecha que se entienda: no se agregó nada','err'); return; }

  const ref=document.getElementById('monthlyRef').value.trim() || 'Reporte mensual';
  const tech=document.getElementById('monthlyTech').value.trim();
  const nuevas=rows.filter((r,i)=>plan[i].agregar), imported=nuevas.length, skipped=rows.filter(r=>!r.date).length;
  if(tech && imported) ensurePerson(tech);
  const area=document.getElementById('monthlyArea').value.trim() || '';
  const techLabel=tech||'Sin asignar';

  const folios=foliosDe(state.db);
  nuevas.forEach(r=>agregarImportado(r,{
    date:r.date, tecnico:techLabel, prefijo:'OT-MEN-', folios,
    resultado:`Mensual • ${ref}${area?' • '+area:''} • ${r.rawMachine||'—'} • ${r.start} - ${r.end} • ${r.duration}`
  }));

  olvidarParos();
  if(imported && !save()) return; // lo pegado sigue en el cuadro
  const otras=textoNoAgregadas(plan);
  document.getElementById('monthlyImportSummary').innerHTML=
    `<div class="success"><strong>${imported?uno(imported,'intervención agregada','intervenciones agregadas'):'No se agregó nada'}</strong>${otras?` · ${otras}`:''}${skipped?` · ${skipped} sin agregar`:''}.<br>
    Referencia: ${esc(ref)} • Responsable: ${esc(techLabel)}${area?' • Área: '+esc(area):''}</div>${skipped?`<div class="notice"><strong>${skipped} fila(s) no se agregaron</strong> porque no se entendió la fecha. Siguen en el cuadro: corrige la fecha (por ejemplo, 2 de agosto de 2026) y vuelve a tocar «Agregar al historial».</div>`:''}${avisosImportadas(nuevas)}`;

  document.getElementById('monthlyPreview').innerHTML='';
  document.getElementById('monthlyPaste').value=rows.filter(r=>!r.date).map(r=>r.linea).join('\n');
  if(skipped) previewMonthlyImport(); // enseña qué les falta
  services.render();
  toast((imported?uno(imported,'fila del reporte mensual agregada','filas del reporte mensual agregadas'):'No se agregó nada')+(otras?' · '+otras:'')+(skipped?' · '+skipped+(skipped===1?' sigue':' siguen')+' en el cuadro':''));
}

export function clearMonthlyImport(){
  document.getElementById('monthlyPaste').value='';
  document.getElementById('monthlyPreview').innerHTML='';
}

/* Puente de las herramientas de mantenimiento con la base operativa sincronizada */

export function importMaintenanceStorageIntoDb(){
  const readArray=key=>{try{const value=JSON.parse(localStorage.getItem(key)||'[]');return Array.isArray(value)?value:[]}catch{return[]}};
  const mergeMissing=(current,incoming)=>{
    const result=Array.isArray(current)?current.slice():[];
    const ids=new Set(result.map(item=>item&&String(item.id||item._supabaseId||item.folio||'')).filter(Boolean));
    incoming.forEach(item=>{if(!item||typeof item!=='object')return;const id=String(item.id||item._supabaseId||item.folio||'');if(!id||!ids.has(id)){result.push(item);if(id)ids.add(id)}});
    return result;
  };
  state.db.kanban=mergeMissing(state.db.kanban,readArray('mtto_kanban'));
  state.db.reminders=mergeMissing(state.db.reminders,readArray('mtto_reminders'));
  state.db.dailyChecks=mergeMissing(state.db.dailyChecks,readArray('mtto_hist'));
  const calendar=readArray('mtto_preventive_calendar');
  const boards=(state.db.pmChecks||[]).filter(item=>item&&item._syncKind==='pmBoard');
  const orders=mergeMissing((state.db.pmChecks||[]).filter(item=>!item||item._syncKind!=='pmBoard'),calendar);
  state.db.pmChecks=orders.concat(boards);
}



/** Qué contestó la persona sobre cada mes suelto: { mes: 'si' | 'no' }. */
const CLAVE_SUELTOS='SL_TABLEROS_SUELTOS_V1';
const respuestasSueltos=()=>{try{return JSON.parse(localStorage.getItem(CLAVE_SUELTOS)||'{}')||{};}catch{return {};}};

/** Tableros del mes que están en la memoria de este equipo y no en la base, sin contestar: [{ mes, marcas, board }]. */
export function tablerosSueltos(){
  const enBase=mesesEnBase(state.db),contestados=respuestasSueltos(),out=[];
  claves(localStorage).forEach(key=>{
    const mes=key.match(RE_TABLERO_MES)?.[1];
    if(!mes||enBase.has(mes)||contestados[mes])return;
    const board=leerJson(localStorage.getItem(key),null),marcas=esObjeto(board?.done)?Object.keys(board.done).filter(k=>k.includes(':')).length:0;
    if(marcas)out.push({mes,marcas,board});
  });
  return out.sort((a,b)=>a.mes<b.mes?1:-1);
}

/** Suma ese mes a la base o no, y recuerda la respuesta. Devuelve false si no se guardó: se vuelve a preguntar. */
export function responderTableroSuelto(mes,sumar){
  const suelto=tablerosSueltos().find(t=>t.mes===mes);
  if(!suelto)return false;
  if(sumar){
    state.db.pmChecks.push({id:'board:'+mes,_syncKind:'pmBoard',month:mes,board:suelto.board,updatedAt:new Date().toISOString()});
    if(!save())return false;
  }
  try{localStorage.setItem(CLAVE_SUELTOS,JSON.stringify({...respuestasSueltos(),[mes]:sumar?'si':'no'}));}catch{}
  return true;
}

export function syncMaintenanceStorageFromDb(){
  const put=(key,value)=>{try{const raw=JSON.stringify(value);if(localStorage.getItem(key)!==raw)localStorage.setItem(key,raw)}catch{}};
  put('mtto_kanban',Array.isArray(state.db.kanban)?state.db.kanban:[]);
  put('mtto_reminders',Array.isArray(state.db.reminders)?state.db.reminders:[]);
  put('mtto_hist',Array.isArray(state.db.dailyChecks)?state.db.dailyChecks:[]);
  const pm=Array.isArray(state.db.pmChecks)?state.db.pmChecks:[];
  put('mtto_preventive_calendar',pm.filter(item=>item&&item._syncKind!=='pmBoard'&&!esRegistro(item))); // los registros solo viven en la base: copiarlos ocuparía el doble
  pm.filter(item=>item&&item._syncKind==='pmBoard'&&/^\d{4}-\d{2}$/.test(item.month||'')).forEach(item=>put('mtto_pm_board_'+item.month,item.board||{}));
}

