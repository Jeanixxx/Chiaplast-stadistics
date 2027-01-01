/** Módulo: tools/maintenance-tools.js */
import { services } from '../core/services.js';

import { state } from '../core/state.js';

import { argJs, avisarNoGuardo, descargarArchivo, esc, save, toast } from '../core/ui.js';

import { nombreArea } from '../domain/machines.js';

import { PM_ITEMS, PM_LAYOUT, tablerosDe, verEtiqueta, zonaDe } from '../domain/catalogo.js';

import { CAM_CHECK, DIM_CHECK, EXT_CHECK, LISTA_POR_CONFIRMAR, MQ, SOPL, ZONAS } from '../domain/listas-preventivo.js';

import { atender, mover } from '../domain/pendientes.js';

import { aMano, compactar, esMarca, estadoDelMes, idDeMaquina, mesesConPreventivo, nuevoRegistro, poner, preventivos, quitar, ultimasEjecuciones } from '../domain/preventivos.js';

import { soloNumero } from '../domain/saneo.js';

import { CAJA_RECORRIDOS, CAJA_TABLETS, pintarTablets } from '../views/tablets.js';

import { llegadaDe, origenDe, pintarLlegadas } from '../views/pendientes.js';

import { responderTableroSuelto, tablerosSueltos } from '../features/monthly-import.js';

import { abrirPreventivo, fechaCorta, insigniaEnLista, nombreDeRegistro, verMinutos, verPreventivo } from '../views/preventivo-detalle.js';


import { VIEW_CONFIG } from '../core/services.js';


state.db.kanban=state.db.kanban||[];

state.db.reminders=state.db.reminders||[];

state.db.technicalNotes=state.db.technicalNotes||[];

state.db.dailyChecks=state.db.dailyChecks||[];

state.db.pmChecks=state.db.pmChecks||[];

var $=function(id){return document.getElementById(id);};

var escT=function(v){return typeof esc==='function'?esc(String(v==null?'':v)):String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});};

var today=function(){var d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};

var uid=function(){return window.crypto&&crypto.randomUUID?crypto.randomUUID():'mt-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,9);};

var machines=function(){return typeof state.LIVE_MACHINE_DB!=='undefined'?state.LIVE_MACHINE_DB:[];};

var machineOptions=function(){return machines().map(function(m){return '<option value="'+escT(m.code)+'" data-id="'+escT(m.id)+'">'+escT(nombreArea(m.area))+' · '+escT(m.code)+'</option>';}).join('');};

var areas=function(){return Array.from(new Set(machines().map(function(m){return m.area;})));};

var areaOptions=function(){return areas().map(function(a){return '<option value="'+escT(a)+'">'+escT(nombreArea(a))+'</option>';}).join('');};

/** false = no se guardó y ya se avisó: no vaciar los campos ni decir que se guardó. */
var persist=function(){return save();};

var toastT=function(s){if(typeof toast==='function')toast(s);else alert(s);};

var evidenceKey='CP_MAINT_NOTE_EVIDENCE_V1';

var evidenceRead=function(){try{return JSON.parse(localStorage.getItem(evidenceKey)||'{}');}catch{return {};}};

/** Fotos de una nota: solo imágenes guardadas en el equipo (data:image/...). */
var fotosDe=function(ev,id){var l=ev&&ev[id];return Array.isArray(l)?l.filter(function(x){return typeof x==='string'&&/^data:image\//.test(x);}):[];};

var evidenceWrite=function(x){try{localStorage.setItem(evidenceKey,JSON.stringify(x));return true;}catch(e){avisarNoGuardo(e);return false;}};

function installUI(){
 var main=document.querySelector('main');if(!main)return;
 if(!$('mtKanban')){var w=document.createElement('div');w.id='mtToolViews';
 w.innerHTML=
 '<section id="mtKanban" class="view"><div class="card"><div class="section-title">Kanban</div><p class="muted">Tareas de mantenimiento compartidas entre usuarios. Con fecha límite, suenan ese día a las 8:00 a. m. en las tablets de esa área.</p><div class="formgrid"><div class="field"><label>Tarea</label><input id="mtTaskTitle" maxlength="140" placeholder="Revisar chumacera de BM-2"></div><div class="field"><label>Máquina</label><select id="mtTaskMachine"><option value="">General</option>'+machineOptions()+'</select></div><div class="field"><label>Fecha límite</label><input id="mtTaskDue" type="date"></div><div class="field"><label>Responsable</label><input id="mtTaskOwner" maxlength="80"></div></div><div class="field"><label>Detalle</label><textarea id="mtTaskDetails" rows="2"></textarea></div><button class="btn primary mt" onclick="mtAddTask()">Agregar tarea</button></div><div id="mtKanbanBoard" class="grid layout3 mt"></div></section>'+
 '<section id="mtReminders" class="view"><div class="card"><div class="section-title">Recordatorios</div><p class="muted">Los recordatorios se comparten y suenan en las tablets de esa área con Informes 1.6.0; los generales, en todas. Sin hora, suenan a las 8:00 a. m. La tablet los recibe al tener la app abierta; después suenan aunque esté cerrada, si la tablet tiene permitidos los avisos.</p><div class="formgrid"><div class="field"><label>Recordatorio</label><input id="mtReminderTitle" maxlength="140"></div><div class="field"><label>Máquina</label><select id="mtReminderMachine"><option value="">General</option>'+machineOptions()+'</select></div><div class="field"><label>Fecha</label><input id="mtReminderDate" type="date" value="'+today()+'"></div><div class="field"><label>Hora</label><input id="mtReminderTime" type="time"></div><div class="field"><label>Responsable</label><input id="mtReminderOwner" maxlength="80"></div></div><div class="field"><label>Detalle</label><textarea id="mtReminderDetails" rows="2"></textarea></div><button class="btn primary mt" onclick="mtAddReminder()">Guardar recordatorio</button></div><div class="card mt"><div class="section-title">Avisos programados</div><div style="overflow:auto"><table><thead><tr><th>Fecha</th><th>Recordatorio</th><th>Máquina</th><th>Responsable</th><th>Estado</th><th></th></tr></thead><tbody id="mtReminderRows"></tbody></table></div></div></section>'+
 '<section id="mtNotes" class="view"><div class="card"><div class="section-title">Bitácora: notas y evidencias</div><p class="muted">El texto se comparte por la nube; las fotos se guardan en el dispositivo que las adjunta.</p><div class="formgrid"><div class="field"><label>Área</label><select id="mtNoteArea">'+areaOptions()+'</select></div><div class="field"><label>Máquina</label><select id="mtNoteMachine"><option value="">General</option>'+machineOptions()+'</select></div><div class="field"><label>Título</label><input id="mtNoteTitle" maxlength="140"></div></div><div class="field"><label>Nota técnica</label><textarea id="mtNoteBody" rows="4" maxlength="3000" placeholder="Síntoma, diagnóstico, acción y recomendación"></textarea></div><div class="field"><label>Fotografías (máximo 4)</label><input id="mtNotePhotos" type="file" accept="image/*" multiple></div><button class="btn primary mt" onclick="mtAddNote()">Guardar nota</button></div><div id="mtNoteRows" class="grid layout2 mt"></div></section>'+
 '<section id="mtDaily" class="view"><div class="card"><div class="section-title">Chequeo diario</div><div class="formgrid"><div class="field"><label>Fecha</label><input id="mtDailyDate" type="date" value="'+today()+'"></div><div class="field"><label>Máquina</label><select id="mtDailyMachine">'+machineOptions()+'</select></div><div class="field"><label>Técnico</label><input id="mtDailyTech" maxlength="80"></div><div class="field"><label>Resultado</label><select id="mtDailyStatus"><option>OK</option><option>Observación</option><option>Falla</option></select></div></div><div class="formgrid mt"><label class="item"><input type="checkbox" id="mtD1"> Limpieza general</label><label class="item"><input type="checkbox" id="mtD2"> Guardas y protecciones</label><label class="item"><input type="checkbox" id="mtD3"> Sin fugas de aceite/aire</label><label class="item"><input type="checkbox" id="mtD4"> Sin ruidos/vibración anormal</label><label class="item"><input type="checkbox" id="mtD5"> Instalación eléctrica</label><label class="item"><input type="checkbox" id="mtD6"> Paro de emergencia</label></div><div class="field mt"><label>Observaciones</label><textarea id="mtDailyNotes" rows="3" maxlength="1500"></textarea></div><button class="btn primary mt" onclick="mtSaveDaily()">Guardar chequeo</button></div>'+CAJA_RECORRIDOS+CAJA_TABLETS+'<div class="card mt"><div class="section-title">Historial de chequeos diarios</div><div style="overflow:auto"><table><thead><tr><th>Fecha</th><th>Máquina</th><th>Técnico</th><th>Resultado</th><th>Observaciones</th></tr></thead><tbody id="mtDailyRows"></tbody></table></div></div></section>'+
 '<section id="mtPreventive" class="view"><div class="card"><div class="section-title">Preventivo</div><div class="formgrid"><div class="field"><label>Fecha</label><input id="mtPmDate" type="date" value="'+today()+'"></div><div class="field"><label>Máquina</label><select id="mtPmMachine" onchange="mtUpdatePmChecklist()">'+machineOptions()+'</select></div><div class="field"><label>Técnico</label><input id="mtPmTech" maxlength="80"></div></div><div id="mtPmChecklist" class="grid layout2 mt"></div><div class="field mt"><label>Observaciones / pendientes</label><textarea id="mtPmNotes" rows="3" maxlength="1500"></textarea></div><button class="btn primary mt" onclick="mtSavePreventive()">Guardar preventivo</button></div>'+CAJA_TABLETS+'<div class="card mt"><div class="flex pv-cabeza"><div class="section-title">Últimas ejecuciones</div><button class="btn" type="button" onclick="document.getElementById(\'mtPmArchivo\').click()">Traer preventivos de Informes</button><input id="mtPmArchivo" type="file" accept=".json" style="display:none" onchange="traerPreventivos(event)"></div><p class="muted">Toca un renglón para ver el detalle. En Informes, el archivo sale con «Enviar archivo a Statistics».</p><div style="overflow:auto"><table><thead><tr><th>Fecha</th><th>Folio</th><th>Área</th><th>Máquina</th><th>Técnico</th><th>Minutos</th><th>Estado</th><th>Avance</th><th>Observaciones</th></tr></thead><tbody id="mtPmRows"></tbody></table></div><p class="muted" id="mtPmCuantas"></p></div></section>'+
 '<section id="mtCalendar" class="view"><div class="card"><div class="section-title">Tablero mensual de preventivos</div><p class="muted">Se llena solo con los preventivos guardados aquí o traídos de Informes. Toca una máquina para ver el suyo o, si falta, para anotar que ya se hizo sin formato. «No lib.» (o «No» en las casillas chicas) es no liberada: sigue pendiente.</p><div id="mtPmSueltos"></div><div class="pm-toolbar"><div class="pm-month"><button class="btn" onclick="mtShiftMonth(-1)">‹</button><strong id="mtPmMonth"></strong><button class="btn" onclick="mtShiftMonth(1)">›</button></div><label class="pm-date">Fecha de lo que anotes <input id="mtPmDateIn" type="date" onchange="mtPmSetDate(this.value)"></label><div class="pm-actions"><button class="btn" onclick="mtPmCsv()">Exportar CSV</button><button class="btn" onclick="mtPmReset()">Reiniciar mes</button></div></div><div class="pm-summary"><b id="mtPmSummaryText"></b><div class="pm-track"><div class="pm-fill" id="mtPmFill" style="width:0"></div></div><small id="mtPmSaved"></small></div><div id="mtPmPlant" class="pm-plant"></div><section class="pm-stats" id="mtPmStats"></section></div></section>';
 main.appendChild(w);
 }
 Object.assign(VIEW_CONFIG,{mtKanban:{title:'Kanban',render:renderKanban},mtReminders:{title:'Recordatorios',render:renderReminders},mtNotes:{title:'Bitácora',render:renderNotes},mtDaily:{title:'Chequeo diario',render:renderDaily},mtPreventive:{title:'Preventivo',render:renderPreventive},mtCalendar:{title:'Tablero mensual',render:renderCalendar}});
 opcionesPuestas=machineOptions();mtUpdatePmChecklist();
}

/** Valor de la lista cuando la máquina elegida se quitó: dice cuál era y no deja guardar hasta elegir otra. */
var FUERA='__fuera__',opcionesPuestas='';

var fueraDeLista=function(id){var s=$(id);if(s.value!==FUERA)return false;toastT(s.selectedOptions[0].textContent);return true;};

/** La lista de máquinas cambió (aquí o en otro equipo). Se conserva lo elegido, también si cambió de nombre, y lo marcado en Preventivo. */
services.fillToolMachineSelects=function(){
 var nuevas=machineOptions();if(nuevas===opcionesPuestas||!$('mtKanban'))return;opcionesPuestas=nuevas;
 ['mtTaskMachine','mtReminderMachine','mtNoteMachine','mtDailyMachine','mtPmMachine'].forEach(function(id){
  var s=$(id),o=s.selectedOptions[0],suya=o&&o.dataset.id,m=suya&&machines().find(function(x){return x.id===suya;}),general=s.querySelector('option[value=""]');
  if(suya&&!m&&o.value!==FUERA){o=document.createElement('option');o.textContent=s.value+' ya no está en la lista: elige otra';o.value=FUERA;o.dataset.id=suya;}
  s.innerHTML=(general?general.outerHTML:'')+nuevas;if(suya&&!m)s.prepend(o);
  if(suya)s.value=m?m.code:FUERA;
 });
 var a=$('mtNoteArea'),area=a.value;a.innerHTML=areaOptions();if(area&&areas().indexOf(area)<0)a.add(new Option(nombreArea(area),area));if(area)a.value=area;
 if($('mtPmMachine').value!==FUERA)mtUpdatePmChecklist(true);
};

function renderKanban(){var h=$('mtKanbanBoard');if(!h)return;var states=[['todo','Por hacer'],['doing','En proceso'],['done','Terminado']];h.innerHTML=states.map(function(s){var rows=state.db.kanban.filter(function(t){return (t.status||'todo')===s[0];});return '<div class="card"><div class="section-title">'+s[1]+' <span class="badge">'+rows.length+'</span></div>'+(rows.length?rows.map(function(t){return '<div class="item mt"><strong>'+escT(t.title)+'</strong>'+origenDe('kanban',t)+'<p class="muted">'+escT(verEtiqueta(t.machineLabel)||'General')+(t.due?' · '+escT(t.due):'')+(t.owner?' · '+escT(t.owner):'')+'</p><p>'+escT(t.details||'')+'</p>'+llegadaDe('kanban',t)+'<div class="actions">'+(s[0]!=='todo'?'<button class="btn" onclick="mtMoveTask('+argJs(t.id)+',\'todo\')">Por hacer</button>':'')+(s[0]!=='doing'?'<button class="btn" onclick="mtMoveTask('+argJs(t.id)+',\'doing\')">En proceso</button>':'')+(s[0]!=='done'?'<button class="btn" onclick="mtMoveTask('+argJs(t.id)+',\'done\')">Terminar</button>':'')+'<button class="btn" onclick="mtDeleteTask('+argJs(t.id)+')">Eliminar</button></div></div>';}).join(''):'<div class="empty">Sin tareas</div>')+'</div>';}).join('');pintarLlegadas();}

export function mtAddTask(){var title=$('mtTaskTitle').value.trim();if(!title)return toastT('Escribe la tarea.');if(fueraDeLista('mtTaskMachine'))return;var code=$('mtTaskMachine').value,m=machines().find(function(x){return x.code===code;});state.db.kanban.unshift({id:uid(),title:title,machine:code,machineLabel:m?nombreArea(m.area)+' · '+m.code:'General',due:$('mtTaskDue').value,owner:$('mtTaskOwner').value.trim(),details:$('mtTaskDetails').value.trim(),status:'todo',createdAt:new Date().toISOString()});if(!persist())return;['mtTaskTitle','mtTaskDue','mtTaskOwner','mtTaskDetails'].forEach(function(i){$(i).value='';});renderKanban();toastT('Tarea agregada');}

export function mtMoveTask(id,status){if(mover(state.db,id,status)){persist();renderKanban();}}

export function mtDeleteTask(id){if(confirm('¿Eliminar esta tarea?')){state.db.kanban=state.db.kanban.filter(function(x){return x.id!==id;});persist();renderKanban();}}

function renderReminders(){var h=$('mtReminderRows');if(!h)return;var rows=state.db.reminders.slice().sort(function(a,b){return String(a.date||'').localeCompare(String(b.date||''));});h.innerHTML=rows.length?rows.map(function(r){return '<tr><td>'+escT(r.date)+' '+escT(r.time||'')+'</td><td><strong>'+escT(r.title)+'</strong>'+origenDe('reminders',r)+'<div class="muted">'+escT(r.details||'')+'</div>'+llegadaDe('reminders',r)+'</td><td>'+escT(verEtiqueta(r.machineLabel)||'General')+'</td><td>'+escT(r.owner||'—')+'</td><td>'+(r.done?'Atendido':r.date&&r.date<today()?'Vencido':'Pendiente')+'</td><td>'+(r.done?'':'<button class="btn" onclick="mtCompleteReminder('+argJs(r.id)+')">Atender</button>')+' <button class="btn" onclick="mtDeleteReminder('+argJs(r.id)+')">Eliminar</button></td></tr>';}).join(''):'<tr><td colspan="6">No hay recordatorios.</td></tr>';pintarLlegadas();}

export function mtAddReminder(){var title=$('mtReminderTitle').value.trim(),date=$('mtReminderDate').value;if(!title||!date)return toastT('Indica recordatorio y fecha.');if(fueraDeLista('mtReminderMachine'))return;var code=$('mtReminderMachine').value,m=machines().find(function(x){return x.code===code;});state.db.reminders.unshift({id:uid(),title:title,date:date,time:$('mtReminderTime').value,owner:$('mtReminderOwner').value.trim(),details:$('mtReminderDetails').value.trim(),machine:code,machineLabel:m?nombreArea(m.area)+' · '+m.code:'General',done:false,createdAt:new Date().toISOString()});if(!persist())return;['mtReminderTitle','mtReminderTime','mtReminderOwner','mtReminderDetails'].forEach(function(i){$(i).value='';});services.revisarDia();renderReminders();toastT('Recordatorio guardado');}

export function mtCompleteReminder(id){if(atender(state.db,id)){persist();renderReminders();}}

export function mtDeleteReminder(id){if(confirm('¿Eliminar recordatorio?')){state.db.reminders=state.db.reminders.filter(function(x){return x.id!==id;});persist();renderReminders();}}

function compressPhoto(file){return new Promise(function(resolve,reject){var reader=new FileReader();reader.onerror=reject;reader.onload=function(){var img=new Image();img.onerror=reject;img.onload=function(){var scale=Math.min(1,1000/Math.max(img.width,img.height)),c=document.createElement('canvas');c.width=Math.round(img.width*scale);c.height=Math.round(img.height*scale);c.getContext('2d').drawImage(img,0,0,c.width,c.height);resolve(c.toDataURL('image/jpeg',.62));};img.src=reader.result;};reader.readAsDataURL(file);});}

function renderNotes(){var h=$('mtNoteRows');if(!h)return;var ev=evidenceRead();h.innerHTML=state.db.technicalNotes.length?state.db.technicalNotes.map(function(n){return '<div class="card"><div class="flex"><div class="section-title">'+escT(n.title)+'</div><button class="btn" onclick="mtDeleteNote('+argJs(n.id)+')">Eliminar</button></div><div class="muted">'+escT(n.date)+' · '+escT(nombreArea(n.area))+' · '+escT(verEtiqueta(n.machineLabel)||'General')+'</div><p style="white-space:pre-wrap">'+escT(n.body)+'</p>'+fotosDe(ev,n.id).map(function(src){return '<img src="'+escT(src)+'" alt="Evidencia" style="max-width:100%;max-height:220px;object-fit:contain">';}).join('')+'<small class="muted">Texto compartido; fotografías locales</small></div>';}).join(''):'<div class="card muted">No hay notas guardadas.</div>';}

export async function mtAddNote(){var title=$('mtNoteTitle').value.trim(),body=$('mtNoteBody').value.trim();if(!title||!body)return toastT('Completa título y nota.');if(fueraDeLista('mtNoteMachine'))return;var id=uid(),code=$('mtNoteMachine').value,m=machines().find(function(x){return x.code===code;}),photos=[],malas=0;for(var f of Array.from($('mtNotePhotos').files||[]).slice(0,4)){if(f.type.indexOf('image/')===0){try{photos.push(await compressPhoto(f));}catch{malas++;}}}state.db.technicalNotes.unshift({id:id,title:title,body:body,date:today(),area:$('mtNoteArea').value,machine:code,machineLabel:m?nombreArea(m.area)+' · '+m.code:'General',createdAt:new Date().toISOString()});
 var ev=evidenceRead();if(photos.length){ev[id]=photos;if(!evidenceWrite(ev)){state.db.technicalNotes=state.db.technicalNotes.filter(function(n){return n.id!==id;});return;}}
 if(!persist()){if(photos.length){delete ev[id];evidenceWrite(ev);}return;}
 ['mtNoteTitle','mtNoteBody','mtNotePhotos'].forEach(function(i){$(i).value='';});renderNotes();toastT('Nota guardada'+(malas?', pero '+malas+' foto(s) no se pudieron leer':''));}

export function mtDeleteNote(id){if(confirm('¿Eliminar esta nota?')){state.db.technicalNotes=state.db.technicalNotes.filter(function(n){return n.id!==id;});if(persist()){var ev=evidenceRead();delete ev[id];evidenceWrite(ev);}renderNotes();}}

export function mtSaveDaily(){if(fueraDeLista('mtDailyMachine'))return;var code=$('mtDailyMachine').value,m=machines().find(function(x){return x.code===code;});var r={id:uid(),date:$('mtDailyDate').value||today(),machine:code,area:m?m.area:'',machineLabel:m?nombreArea(m.area)+' · '+m.code:code,technician:$('mtDailyTech').value.trim(),status:$('mtDailyStatus').value,checks:[$('mtD1').checked,$('mtD2').checked,$('mtD3').checked,$('mtD4').checked,$('mtD5').checked,$('mtD6').checked],notes:$('mtDailyNotes').value.trim(),createdAt:new Date().toISOString()};state.db.dailyChecks.unshift(r);if(!persist())return;renderDaily();$('mtDailyNotes').value='';$('mtDaily').dataset.guardado='1';services.revisarDia();toastT('Chequeo diario guardado.');}

function renderDaily(){var h=$('mtDailyRows');if(!h)return;pintarTablets();h.innerHTML=state.db.dailyChecks.slice(0,100).map(function(r){return '<tr><td>'+escT(r.date)+'</td><td>'+escT(verEtiqueta(r.machineLabel)||r.machine)+'</td><td>'+escT(r.technician||'—')+'</td><td>'+escT(r.status)+'</td><td>'+escT(r.notes||'—')+'</td></tr>';}).join('')||'<tr><td colspan="5">Sin registros.</td></tr>';}

const GREASE_N=47;

var pad=function(n){return String(n).padStart(2,'0');};

var pmMonth=today().slice(0,7),pmDate=today(),pmElegida='';

var monthName=function(m,short){var p=m.split('-').map(Number);return new Date(p[0],p[1]-1,1).toLocaleDateString('es-MX',{month:short?'short':'long',year:'numeric'});};

var daysIn=function(m){var p=m.split('-').map(Number);return new Date(p[0],p[1],0).getDate();};

var listaMaquinas=function(){return state.LIVE_MACHINE_DB;};

/** Zona de un área; lo que no es CAM, DIM ni BSL usa la lista de puntos de extrusión, como siempre. */
function pmZoneOf(area){return zonaDe(area)||(/2/.test(area)?'EXT2':'EXT1');}

function pmPoints(area){var z=pmZoneOf(area);return z==='CAM'?CAM_CHECK:z==='DIM'?DIM_CHECK:z==='BSL'?MQ.filter(function(g){return g[1].length;}):EXT_CHECK;}

var seg=function(name,opts){return '<span class="pm-seg">'+opts.map(function(o){return '<label><input type="radio" name="'+name+'" value="'+o+'">'+o+'</label>';}).join('')+'</span>';};

/** Equipos de los que la planta no ha dicho qué puntos llevan: se puede guardar con puntos sin revisar. */
var porConfirmar=function(m){return !!m&&LISTA_POR_CONFIRMAR.has(m.tipo);};

var pmZona='',pmPuesta='',claveDe=function(i){return i.id||i.name+'='+i.value;};

/** conservar: true si solo cambió la lista de máquinas; lo ya marcado o escrito se queda mientras los puntos sean los mismos. */
export function mtUpdatePmChecklist(conservar){var h=$('mtPmChecklist');if(!h)return;var code=$('mtPmMachine').value,m=machines().find(function(x){return x.code===code;}),area=m?m.area:'',z=pmZoneOf(area),s=porConfirmar(m)?'<div class="notice">Lista de este equipo por confirmar. Puedes dejar sin marcar los puntos que no lleve.</div>':'';
 if(z.indexOf('EXT')===0){s+='<div class="card"><div class="section-title">Temperatura y consumo</div>'+ZONAS.map(function(n,i){return '<div class="pm-zr"><b>'+escT(n)+'</b><span><input id="mtPmT'+i+'" inputmode="decimal" placeholder="°C"><input id="mtPmA'+i+'" inputmode="decimal" placeholder="A"></span></div>';}).join('')+'</div><div class="card"><div class="section-title">Prueba operativa</div>'+SOPL.map(function(n,i){return '<div class="pm-zr"><b>'+escT(n)+'</b>'+seg('mtPmS'+i,['OK','NO'])+'</div>';}).join('')+'</div>';}
 var k=0;pmPoints(area).forEach(function(g,n){s+='<div class="card"><div class="section-title">'+escT(g[0])+'</div><button class="btn" onclick="mtPmAllOk('+n+')">Marcar zona en OK</button>'+g[1].map(function(t){var id='mtPmP'+n+'_'+(k++);return '<div class="pm-zr"><b>'+escT(t)+'</b>'+seg(id,['OK','Falla','N/A'])+'</div>';}).join('')+'</div>';});
 if(z==='DIM'&&/^(BM|BD)-/i.test(code)){s+='<div class="card"><div class="section-title">Uso de la grasera</div><div class="pm-grease">';for(var p=1;p<=GREASE_N;p++)s+='<label><input type="checkbox" class="mtPmG" value="'+p+'"><span>'+p+'</span></label>';s+='</div></div>';}
 var igual=conservar===true&&z===pmZona,antes=new Map();pmZona=z;if(conservar===true&&s===pmPuesta)return;
 if(igual)h.querySelectorAll('input').forEach(function(i){if(i.type==='text'||i.checked)antes.set(claveDe(i),i.value);});
 h.className='mt';h.innerHTML=pmPuesta=s;
 h.querySelectorAll('input').forEach(function(i){var k=claveDe(i);if(!antes.has(k))return;if(i.type==='text')i.value=antes.get(k);else i.checked=true;});}

export function mtPmAllOk(n){document.querySelectorAll('#mtPmChecklist input[type=radio][value=OK]').forEach(function(i){if(n==null||i.name.indexOf('mtPmP'+n+'_')===0)i.checked=true;});}

export function mtSavePreventive(){if(fueraDeLista('mtPmMachine'))return;var code=$('mtPmMachine').value,m=machines().find(function(x){return x.code===code;}),area=m?m.area:'',date=$('mtPmDate').value||today(),checks=[],miss=null,k=0;
 pmPoints(area).forEach(function(g,n){g[1].forEach(function(t){var c=document.querySelector('input[name="mtPmP'+n+'_'+(k++)+'"]:checked');if(!c&&!miss)miss=t;checks.push({zona:g[0],punto:t,resultado:c?c.value:''});});});
 if(miss&&!porConfirmar(m)){toastT('Falta marcar: '+miss);return;}
 var medida=function(id){var v=$(id).value.trim();return v===''?null:soloNumero(v);},mediciones=[],pruebas=[];
 ZONAS.forEach(function(n,i){if($('mtPmT'+i))mediciones.push({punto:n,temp:medida('mtPmT'+i),amp:medida('mtPmA'+i)});});SOPL.forEach(function(n,i){var c=document.querySelector('input[name="mtPmS'+i+'"]:checked');if(c)pruebas.push({punto:n,resultado:c.value});});
 var grasera=document.querySelector('.mtPmG')?Array.from(document.querySelectorAll('.mtPmG:checked')).map(function(i){return Number(i.value);}):null,d=new Date();
 var fails=checks.filter(function(x){return x.resultado==='Falla';}).length+pruebas.filter(function(x){return x.resultado==='NO';}).length;
 state.db.pmChecks.unshift(compactar(nuevoRegistro({id:uid(),maquinaId:m?m.id:idDeMaquina(code),fecha:date,hora:pad(d.getHours())+':'+pad(d.getMinutes()),hizo:$('mtPmTech').value.trim(),puntos:checks,mediciones:mediciones,pruebas:pruebas,grasera:grasera,fallas:fails,observaciones:$('mtPmNotes').value.trim()}),listaMaquinas()));
 if(!persist())return;renderPreventive();renderCalendar();mtUpdatePmChecklist();$('mtPmNotes').value='';services.revisarDia();toastT('Preventivo registrado'+(fails?' · '+fails+' falla(s)':'')+'.');}

/** «Últimas ejecuciones»: folios, capturas y actividades del plan. Las marcas sin formato solo salen en el tablero. */
function renderPreventive(){var h=$('mtPmRows');if(!h)return;pintarTablets();
 var u=ultimasEjecuciones(preventivos(state.db.pmChecks)),filas=u.filas;
 h.innerHTML=filas.map(function(r){var f=r.fila,fallan=(f.checks||[]).filter(function(x){return x.v==='Falla';}).map(function(x){return x.item;});
  return '<tr data-preventivo="'+escT(r.id)+'"><td><button type="button" class="btn">'+escT(fechaCorta(r.fecha))+'</button></td><td>'+escT(nombreDeRegistro(r)).replace(' · ','<br>')+'</td><td>'+escT(nombreArea(r.area))+'</td><td'+(r.maquina.length<15?' class="pv-codigo"':'')+'>'+escT(r.maquina||'Sin identificar')+'</td><td>'+escT(r.hizo||'Sin dato')+'</td><td>'+escT(verMinutos(r.minutos))+'</td><td>'+insigniaEnLista(r)+'</td><td>'+(Number(f.total)?(Number(f.completed)||0)+'/'+Number(f.total):'Sin dato')+(r.fallas?' · ⚠'+r.fallas:'')+'</td><td>'+escT((fallan.length?'Fallas: '+fallan.join(', ')+'. ':'')+(r.alcance?r.actividad:r.observaciones)||'—')+'</td></tr>';}).join('')||'<tr><td colspan="9">Sin preventivos registrados.</td></tr>';
 $('mtPmCuantas').textContent=(u.total>filas.length?'Se ven las '+filas.length+' más recientes de '+u.total+'. ':'')+'Lo que se anotó sin formato se ve en el tablero mensual.';}

export function mtShiftMonth(delta){var p=pmMonth.split('-').map(Number),d=new Date(p[0],p[1]-1+delta,1);pmMonth=d.getFullYear()+'-'+pad(d.getMonth()+1);pmDate=pmMonth===today().slice(0,7)?today():pmMonth+'-01';pmElegida=today();renderCalendar();}

export function mtPmSetDate(v){if(!v||v.slice(0,7)!==pmMonth){toastT('La fecha debe estar dentro de '+monthName(pmMonth)+'.');$('mtPmDateIn').value=pmDate;return;}pmDate=v;pmElegida=today();}

/** Cómo va el mes, calculado de los registros y de las marcas de antes: maquinaId -> {hecho, registro, todos}. */
var pmEstado=function(month){return estadoDelMes(preventivos(state.db.pmChecks),month);};

/** «Ya se hizo, sin formato»: deja un registro con solo la máquina y la fecha elegida arriba. */
function pmAnotar(it){if(!confirm(it.name+': ya se hizo, sin formato.\n\nFecha: '+fechaCorta(pmDate)+'. Solo se anota la máquina y la fecha; no quedan puntos, tiempo ni quién lo hizo.\n\n¿Anotarlo como hecho?'))return;
 state.db.pmChecks=poner(state.db.pmChecks,aMano(it.id,pmDate),listaMaquinas());if(persist())toastT(it.name+' anotada el '+fechaCorta(pmDate));renderCalendar();}

export function mtPmToggle(id){var it=PM_ITEMS.find(function(i){return i.id===id;});if(!it)return;var month=pmMonth,e=pmEstado(month).get(id);if(!e){pmAnotar(it);return;}
 abrirPreventivo(it.name+' · '+monthName(month),function(lista){var x=estadoDelMes(lista,month).get(id);return x?x.todos:[];},function(){pmAnotar(it);});}

export function mtPmReset(){var lista=preventivos(state.db.pmChecks).filter(function(r){return esMarca(r)&&String(r.fecha).slice(0,7)===pmMonth&&PM_ITEMS.some(function(i){return i.id===r.maquinaId;});}),estado=pmEstado(pmMonth);
 var quedan=PM_ITEMS.filter(function(i){var e=estado.get(i.id);return e&&e.todos.some(function(r){return !esMarca(r);});}).length,nota=quedan?quedan+' máquina(s) con folio o captura se quedan: eso no se quita desde aquí.':'';
 if(!lista.length){toastT('Este mes no tiene marcas que quitar.'+(nota?' '+nota:''));return;}
 if(!confirm('Se '+(lista.length===1?'quitará 1 marca':'quitarán '+lista.length+' marcas')+' sin formato de '+monthName(pmMonth)+'.'+(nota?'\n\n'+nota:'')+'\n\n¿Continuar?'))return;
 state.db.pmChecks=lista.reduce(function(checks,r){return quitar(checks,r,listaMaquinas());},state.db.pmChecks);persist();renderCalendar();}

export function mtPmCsv(){var estado=pmEstado(pmMonth),q=function(v){return '"'+String(v).replace(/^(?=[=+\-@\t\r])/,"'").replace(/"/g,'""')+'"';},rows=[['Zona','Máquina','Preventivo','Fecha','Folio','Quién','Estado']];PM_ITEMS.forEach(function(i){var e=estado.get(i.id),r=e&&e.registro;rows.push([pmTitulo(i.zona),i.name,e&&e.hecho?'Hecho':'Pendiente',e&&e.hecho?fechaCorta(r.fecha):'',r?r.folio:'',r?r.hizo:'',r?(e.hecho?'Liberada':'No liberada'):'']);});descargarArchivo('PREVENTIVO_'+pmMonth.replace('-','')+'.csv',new Blob(['﻿'+rows.map(function(r){return r.map(q).join(',');}).join('\r\n')],{type:'text/csv;charset=utf-8'}),'CSV exportado');}

var pmTitulo=function(zona){return PM_LAYOUT.find(function(z){return z.code===zona;}).title;};

/* En la casilla no cabe la palabra completa; el nombre entero va en el título. */
function corto(t){return t.replace('FLEJADORA','FLEJ.').replace('ELEVADOR','ELEV.').replace('FUELLADORA','FUELL.');}
function pmCell(m,estado,angosta){var id=m.id,e=estado.get(id),hecha=!!e&&e.hecho;return '<button type="button" class="pm-cell'+(hecha?' is-done':e?' is-nolib':'')+(corto(m.short).length>=9&&corto(m.short).indexOf(' ')<0?' is-long':'')+'" data-id="'+escT(id)+'" title="'+escT(m.name)+(!hecha&&e?', no liberada':'')+'" aria-label="'+escT(m.name)+(hecha?', hecho':e?', no liberada, pendiente':', pendiente')+'">'+escT(corto(m.short))+'<small>'+(hecha?escT(fechaCorta(e.registro.fecha).slice(0,5)):e?(angosta?'No':'No lib.'):'')+'</small></button>';}

/** Meses que una versión anterior dejó solo en la memoria de este equipo: se pregunta una vez por cada uno y no se suman solos. */
function pintarSueltos(){$('mtPmSueltos').innerHTML=tablerosSueltos().map(function(t){return '<div class="notice" data-suelto="'+escT(t.mes)+'">Hay marcas de '+escT(monthName(t.mes))+' guardadas solo en este equipo ('+t.marcas+'). ¿Sumarlas?<div class="actions mt"><button class="btn" type="button" data-respuesta="si">Sí, sumarlas</button><button class="btn" type="button" data-respuesta="no">No</button></div></div>';}).join('');}

function renderCalendar(){var h=$('mtPmPlant');if(!h)return;pintarSueltos();var month=pmMonth,days=daysIn(month),lista=preventivos(state.db.pmChecks),estado=estadoDelMes(lista,month),hecha=function(i){var e=estado.get(i.id);return !!e&&e.hecho;},total=PM_ITEMS.length,doneItems=PM_ITEMS.filter(hecha),n=doneItems.length,sinLiberar=PM_ITEMS.filter(function(i){return estado.has(i.id)&&!hecha(i);}).length,pending=total-n,pct=total?Math.round(n*100/total):0,mlabel=monthName(month);
 var noLib=sinLiberar===1?'1 no liberada':sinLiberar+' no liberadas';
 $('mtPmMonth').textContent=mlabel.charAt(0).toUpperCase()+mlabel.slice(1);var di=$('mtPmDateIn');di.min=month+'-01';di.max=month+'-'+pad(days);di.value=pmDate;
 var zs=function(c){var l=PM_ITEMS.filter(function(i){return i.zona===c;});return {total:l.length,done:l.filter(hecha).length};};
 h.innerHTML=PM_LAYOUT.map(function(z){var s=zs(z.code);return '<section class="pm-zone" data-z="'+z.code+'"><div class="pm-zone-head"><h3>'+escT(z.title)+'</h3><span>'+s.done+'/'+s.total+'</span></div><div class="pm-scroll"><div class="pm-grid" style="--cols:'+z.cols+'">'+z.items.map(function(it){return it.group?'<div class="pm-group" style="--span:'+it.span+'"><b>'+escT(it.group)+'</b><div class="pm-subs" style="--n:'+it.cols+'">'+it.subs.map(function(sb){return pmCell(sb,estado,true);}).join('')+'</div></div>':pmCell(it,estado);}).join('')+'</div></div></section>';}).join('');
 // El último cambio del mes: un registro o, si solo hay marcas de antes, su tablero.
 var sv=Math.max.apply(null,[0].concat(state.db.pmChecks.filter(function(r){return r&&String(r.date).slice(0,7)===month;}).map(function(r){return Date.parse(r.modificado||r.createdAt||'')||0;}),tablerosDe(state.db.pmChecks,month).map(function(r){return Number(r.board&&r.board.savedAt)||0;})));
 $('mtPmSummaryText').textContent=n+' de '+total+' · '+pct+'%'+(sinLiberar?' · '+noLib:'');$('mtPmFill').style.width=pct+'%';$('mtPmSaved').textContent=sv?'Último cambio '+new Date(sv).toLocaleString('es-MX',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}):'Sin preventivos este mes';
 var now=today().slice(0,7),el=month===now?new Date().getDate():month<now?days:0,rate=el?n/el:0,rateTxt=el?(rate<10?rate.toFixed(1):Math.round(rate))+'':'—',rateNote=month===now&&el?'Proyección al cierre: '+Math.min(total,Math.round(rate*days)):month<now?'Mes cerrado':'Mes por iniciar',perDay=Array(days).fill(0);
 doneItems.forEach(function(i){var d=Number(String(estado.get(i.id).registro.fecha).slice(8,10));if(d>=1&&d<=days)perDay[d-1]++;});var mx=Math.max.apply(null,[1].concat(perDay));
 var row=function(l,d,t){var p=t?Math.round(d*100/t):0;return '<div class="pm-row"><b>'+escT(l)+'</b><div class="pm-track"><div class="pm-fill" style="width:'+p+'%"></div></div><em>'+d+'/'+t+' · '+p+'%</em></div>';};
 var pend=pending?PM_LAYOUT.map(function(z){var l=PM_ITEMS.filter(function(i){return i.zona===z.code&&!hecha(i);});return l.length?'<div class="pm-pending-zone"><b>'+escT(z.title)+' · '+l.length+'</b><div class="pm-chips">'+l.map(function(i){return estado.has(i.id)?'<span class="pm-chip is-nolib">'+escT(i.name)+' · no liberada</span>':'<span class="pm-chip">'+escT(i.name)+'</span>';}).join('')+'</div></div>':'';}).join(''):'<p class="muted">Todas las máquinas ya tienen su preventivo de este mes.</p>';
 var hist=mesesConPreventivo(lista).slice(0,6).map(function(m){var x=estadoDelMes(lista,m);return {month:m,done:PM_ITEMS.filter(function(i){var e=x.get(i.id);return e&&e.hecho;}).length};});
 var kpi=function(a,b,c){return '<div class="pm-kpi"><span>'+a+'</span><b>'+b+'</b><small>'+escT(c)+'</small></div>';};
 $('mtPmStats').innerHTML='<div class="section-title">Estadísticas de '+escT(mlabel)+'</div><div class="pm-kpis">'+kpi('CON PREVENTIVO',n,'de '+total+' máquinas')+kpi('PENDIENTES',pending,sinLiberar?'por atender, '+noLib:'por atender')+kpi('AVANCE DEL MES',pct+'%','cumplimiento')+kpi('RITMO DIARIO',rateTxt,rateNote)+'</div><div class="pm-panels"><div class="pm-panel"><h3>Avance por área</h3>'+PM_LAYOUT.map(function(z){var s=zs(z.code);return row(z.title,s.done,s.total);}).join('')+'</div><div class="pm-panel"><h3>Preventivos por día</h3><div class="pm-days">'+perDay.map(function(v,i){return '<div class="pm-day" title="Día '+(i+1)+': '+v+'">'+(v?'<u>'+v+'</u>':'')+'<i style="height:'+Math.round(v*100/mx)+'%"></i></div>';}).join('')+'</div><div class="pm-axis">'+perDay.map(function(v,i){return '<span>'+((i===0||(i+1)%5===0)?i+1:'')+'</span>';}).join('')+'</div></div><div class="pm-panel"><h3>Máquinas pendientes</h3>'+pend+'</div><div class="pm-panel"><h3>Historial de meses</h3>'+(hist.length?hist.map(function(x){return row(monthName(x.month,true),x.done,total);}).join(''):'<p class="muted">Aún no hay meses guardados.</p>')+'</div></div>';}

/** Las fechas atrasadas pasan a hoy, menos las que se eligieron hoy y las de un formulario que ya se empezó a llenar. */
services.pasarFechas=function(hoy){
 [['mtReminderDate','mtReminders'],['mtDailyDate','mtDaily'],['mtPmDate','mtPreventive']].forEach(function(p){var campo=$(p[0]),s=$(p[1]);if(!campo||!campo.value||campo.value>=hoy||campo.dataset.elegida===hoy)return;
  var empezado=!s.dataset.guardado&&(Array.from(s.querySelectorAll('textarea,input[inputmode]')).some(function(x){return x.value.trim();})||(p[1]==='mtReminders'&&$('mtReminderTitle').value.trim())||s.querySelector('input:checked'));if(!empezado)campo.value=hoy;});
 if(pmDate<hoy&&pmElegida!==hoy){pmDate=hoy;pmMonth=hoy.slice(0,7);}
};
// Las palomitas del chequeo diario se quedan puestas al guardar: no cuentan como algo a medias hasta que se marque o escriba algo más.
document.addEventListener('input',function(e){var s=e.target.closest&&e.target.closest('#mtDaily');if(s&&/checkbox|textarea/.test(e.target.type))delete s.dataset.guardado;});

document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('#mtPmPlant [data-id]');if(b)mtPmToggle(b.dataset.id);var f=e.target.closest&&e.target.closest('#mtPmRows [data-preventivo]');if(f)verPreventivo(f.dataset.preventivo);
 var s=e.target.closest&&e.target.closest('#mtPmSueltos [data-respuesta]');if(s){var si=s.dataset.respuesta==='si',mes=s.closest('[data-suelto]').dataset.suelto;if(responderTableroSuelto(mes,si)&&si)toastT('Marcas de '+monthName(mes)+' sumadas');renderCalendar();}});

Object.assign(window,{mtAddTask:mtAddTask,mtMoveTask:mtMoveTask,mtDeleteTask:mtDeleteTask,mtAddReminder:mtAddReminder,mtCompleteReminder:mtCompleteReminder,mtDeleteReminder:mtDeleteReminder,mtAddNote:mtAddNote,mtDeleteNote:mtDeleteNote,mtSaveDaily:mtSaveDaily,mtUpdatePmChecklist:mtUpdatePmChecklist,mtSavePreventive:mtSavePreventive,mtShiftMonth:mtShiftMonth,mtPmAllOk:mtPmAllOk,mtPmSetDate:mtPmSetDate,mtPmReset:mtPmReset,mtPmCsv:mtPmCsv});

installUI();

try{services.render();}catch(e){console.warn('[Chiaplast Tools]',e);}

