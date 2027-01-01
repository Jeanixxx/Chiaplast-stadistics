/** Librerías de terceros empaquetadas (sin CDN). Se importan por nombre desde cada módulo. */
import ChartJs from 'chart.js/auto';
import { jsPDF as JsPDF } from 'jspdf';
import { createClient } from '@supabase/supabase-js';

/* Colores de gráfica comunes: la letra sigue al tema y las series sin color propio usan esta lista.
   Los lienzos del PDF llevan data-papel y siempre van en claro. */
const SERIES = ['#005a93', '#c98a12', '#78888f', '#2b8a7e', '#7a5a9a', '#5b9bd5', '#a3743c', '#9aa86b'];
const SERIES_OSCURO = ['#4a9bd6', '#d99a1c', '#9aa9ae', '#4db6a6', '#a98bc8', '#86bde6', '#c99a62', '#b9c78a'];
export class Chart extends ChartJs {
  constructor(lienzo, config) {
    const nodo = lienzo?.canvas || lienzo;
    const oscuro = !nodo?.dataset?.papel && document.documentElement.classList.contains('dark');
    const base = ChartJs.defaults;
    if (base) Object.assign(base, { color: oscuro ? '#c3cfcb' : '#45545e', borderColor: oscuro ? '#33433f' : '#dfe4e3', font: { ...base.font, family: '"Public Sans",system-ui,sans-serif', size: 13 } });
    const redonda = ['doughnut', 'pie'].includes(config?.type), lista = oscuro ? SERIES_OSCURO : SERIES;
    (config?.data?.datasets || []).forEach((d, i) => {
      if (d.backgroundColor === undefined) d.backgroundColor = redonda ? (d.data || []).map((_, n) => lista[n % lista.length]) : lista[i % lista.length];
      if (redonda && d.borderColor === undefined) d.borderColor = oscuro ? '#16201e' : '#ffffff';
    });
    super(lienzo, config);
  }
}
export const jsPDF = JsPDF;
export { createClient };
