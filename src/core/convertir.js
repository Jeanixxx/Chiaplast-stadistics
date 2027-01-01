/**
 * Una sola vez, antes de que la app lea los datos: los pasa a la lista única de máquinas (data/conversion.js) con copia previa
 * y todo o nada, con el mismo diario de las restauraciones. Si no se puede, no cambia nada, la app abre y se intenta la próxima vez.
 */
import { CLAVE_COPIA, hayQueConvertir, planDeConversion } from '../data/conversion.js';
import { CLAVE_EN_CURSO, abrirBase, aplicarConDiario } from '../data/diario.js';
import { aplicarPlan, crearRespaldo } from '../data/respaldo.js';
import { conCandado, hayIndexedDB, recuperacion } from './recuperacion.js';
import { VERSION } from './version.js';

/** Registro del diario donde queda la copia de antes. Aparte de la de las importaciones, para que una no borre a la otra. */
export const COPIA_LISTA = 'copia_lista_unica';

/** '' no hizo falta | 'hecha' | 'fallo' (no se cambió nada). */
export let conversion = '';

export async function convertirAlAbrir() {
  if (recuperacion.estado === 'fallida') return;
  try { if (!hayQueConvertir(localStorage)) return; } catch { return; }
  const letrero = document.querySelector('#bootLoader .muted');
  if (letrero) letrero.textContent = 'Poniendo la lista nueva de máquinas…';
  await recuperacion.revisada; // el diario es uno: primero termina la revisión del arranque
  await conCandado(async () => {
    if (!hayQueConvertir(localStorage)) return; // la hizo otra ventana mientras esta esperaba
    try {
      const { db, plan } = planDeConversion(localStorage), copia = crearRespaldo(db, localStorage, 'anterior a ' + VERSION);
      localStorage.setItem(CLAVE_EN_CURSO, String(Date.now()));
      try {
        if (!hayIndexedDB()) throw Object.assign(new Error('Sin IndexedDB'), { sinDiario: true });
        await aplicarConDiario({ almacen: localStorage, base: abrirBase(window.indexedDB, 60000), plan, copia, guardarComo: COPIA_LISTA });
      } catch (error) {
        if (!error.sinDiario) throw error;
        aplicarPlan(localStorage, [...plan, [CLAVE_COPIA, copia]]); // todo junto: si la copia no cabe, tampoco se cambia nada
        localStorage.removeItem(CLAVE_EN_CURSO);
      }
      conversion = 'hecha';
    } catch (error) {
      console.error('[Lista única]', error);
      if (error.pendiente) { recuperacion.estado = 'fallida'; return; } // la señal se queda: se deshace al volver a abrir
      try { localStorage.removeItem(CLAVE_EN_CURSO); } catch {}
      conversion = 'fallo';
    }
  });
}
