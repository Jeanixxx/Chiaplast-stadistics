/** Módulo: features/powerbi-export.js */

import { state } from '../core/state.js';

import { descargarArchivo } from '../core/ui.js';

import { iso } from '../domain/machines.js';

export function exportPowerBI(){
  const rows=[['fecha','maquina','tipo','sintoma','componente','modo_falla','accion','minutos_paro','descripcion','confianza']];
  (state.db.events||[]).forEach(e=>{
    rows.push([
      e.date||'', e.machine||'', e.type||'',
      e.sintoma||'', e.componente||'', e.modo_falla||'', e.accion||'',
      e.minutes||0, String(e.desc||'').replace(/;/g,','), e.confianza||''
    ]);
  });
  const csv='\uFEFF'+rows.map(r=>r.map(c=>`"${String(c??'').replace(/"/g,'""')}"`).join(';')).join('\n');
  const blob=new Blob([csv],{type:'text/csv;charset=utf-8;'});
  descargarArchivo('eventos_powerbi_'+iso(new Date())+'.csv',blob,'CSV BI exportado ('+((state.db.events||[]).length)+' filas)');
}

