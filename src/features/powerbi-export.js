/** Módulo: features/powerbi-export.js */

import { descargarArchivo } from '../core/ui.js';

import { camposClasificacion } from '../domain/failure-classifier.js';

import { iso } from '../domain/machines.js';

import { trozosDe } from '../domain/paros.js';

import { parosActuales } from '../domain/production.js';

/**
 * Filas del archivo. Uno por cada día de cada paro, para que la suma por fecha dé lo mismo que la pantalla; id_paro dice cuáles
 * son el mismo. Los repetidos que se juntaron no salen y las órdenes que solo tenían horas sí.
 */
export function filasPowerBI(paros){
  const rows=[['fecha','maquina','tipo','sintoma','componente','modo_falla','accion','minutos_paro','descripcion','confianza','clase','dia_de_paro','id_paro']];
  paros.forEach(p=>{
    const e=p.evento.sintoma||!p.evento.desc?p.evento:{...p.evento,...camposClasificacion(p.evento.desc)}, trozos=trozosDe(p);
    trozos.forEach(({dia,min},i)=>rows.push([
      dia, e.machine||'', e.type||'',
      e.sintoma||'', e.componente||'', e.modo_falla||'', e.accion||'',
      Math.round(min*100)/100, String(e.desc||'').replace(/;/g,','), e.confianza||'',
      p.clase, (i+1)+' de '+trozos.length, p.clave
    ]));
  });
  return rows;
}

export function exportPowerBI(){
  const rows=filasPowerBI(parosActuales().paros);
  const csv='\uFEFF'+rows.map(r=>r.map(c=>`"${String(c??'').replace(/"/g,'""')}"`).join(';')).join('\n');
  const blob=new Blob([csv],{type:'text/csv;charset=utf-8;'});
  descargarArchivo('eventos_powerbi_'+iso(new Date())+'.csv',blob,'CSV BI exportado ('+(rows.length-1)+' filas)');
}
