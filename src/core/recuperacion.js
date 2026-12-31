/**
 * Lo primero que se ejecuta: si una restauración quedó a medias, se termina o se deshace antes de que la app lea los datos.
 * También avisa a las demás ventanas: la que no restauró se tapa y recarga, para no guardar encima lo que tenía en memoria.
 */
import { CLAVE_DB, recuperarRestauracion } from '../data/respaldo.js';
import { CLAVE_EN_CURSO, abrirBase, anotarSinRevisar, leerFechaCopiaPrevia, recuperar } from '../data/diario.js';
import { bloquearPantalla, estaBloqueado } from './bloqueo.js';

/** Mensaje para mostrar después de recargar (sessionStorage). */
export const CLAVE_AVISO = 'SL_AVISO_AL_ABRIR';
export const RESTAURANDO = 'Restaurando. No cierres la app…';
const CANDADO = 'chiaplast-statistics-restauracion';

/**
 * estado: 'nada' | 'aplicada' | 'revertida' | 'fallida' (no se guarda nada; se reintenta al volver a abrir).
 * revisada: promesa que la sincronización espera antes de empezar. fechaCopia: copia previa disponible, o ''.
 * otraGuardo: otra ventana guardó después de esta, así que lo que esta tiene en memoria está atrasado.
 */
export const recuperacion = { estado: recuperarRestauracion(localStorage), revisada: Promise.resolve(), fechaCopia: '', otraGuardo: false };

export const hayIndexedDB = () => { try { return !!window.indexedDB; } catch { return false; } };

/** Una sola ventana restaura o recupera a la vez. Con esperar=false resuelve a false si otra lo tiene. */
export function conCandado(hacer, esperar = true) {
  if (!navigator.locks?.request) return Promise.resolve(hacer());
  return navigator.locks.request(CANDADO, esperar ? {} : { ifAvailable: true }, candado => (candado ? hacer() : false));
}

const enCurso = () => { try { return localStorage.getItem(CLAVE_EN_CURSO) !== null; } catch { return false; } };

export async function antesDeAbrir() {
  vigilarOtrasVentanas();
  if (enCurso()) {
    const letrero = document.querySelector('#bootLoader .muted');
    if (letrero) letrero.textContent = RESTAURANDO;
    await conCandado(async () => {
      if (!enCurso()) return; // la terminó otra ventana mientras esta esperaba
      if (!hayIndexedDB()) { localStorage.removeItem(CLAVE_EN_CURSO); return; } // se usó el diario de localStorage, ya revisado arriba
      try {
        const resultado = await recuperar(localStorage, abrirBase(window.indexedDB, 30000));
        if (resultado !== 'nada') recuperacion.estado = resultado;
      } catch (error) {
        console.error('[Respaldo]', error);
        recuperacion.estado = 'fallida';
      }
    });
  }
  if (recuperacion.estado !== 'fallida' && hayIndexedDB()) recuperacion.revisada = revisarDiario();
}

/**
 * Tras un apagón localStorage puede haber vuelto a antes de restaurar, sin señal. Se revisa con la app ya abierta,
 * para no retrasar cada arranque; mientras tanto no se sincroniza.
 */
async function revisarDiario() {
  const base = abrirBase(window.indexedDB, 10000);
  try {
    const resultado = await conCandado(() => recuperar(localStorage, base, { alEscribir: () => bloquearPantalla(RESTAURANDO) }));
    if (resultado !== 'nada') {
      try { sessionStorage.setItem(CLAVE_AVISO, 'Respaldo restaurado'); } catch {}
      location.reload();
      return new Promise(() => {}); // nadie sigue: la página se va
    }
    recuperacion.fechaCopia = await leerFechaCopiaPrevia(base);
  } catch (error) {
    console.warn('[Respaldo] No se pudo revisar el diario:', error);
    if (estaBloqueado()) { location.reload(); return new Promise(() => {}); } // quedó la señal: se recupera antes de abrir
    anotarSinRevisar(localStorage);
  }
}

function vigilarOtrasVentanas() {
  window.addEventListener('storage', ev => {
    if (ev.key === CLAVE_DB) recuperacion.otraGuardo = true;
    if (ev.key !== CLAVE_EN_CURSO) return;
    if (ev.newValue === null) { location.reload(); return; }
    bloquearPantalla(RESTAURANDO);
    // Si la otra ventana se cierra a la mitad no quita la señal, pero sí suelta el candado.
    if (navigator.locks?.request) conCandado(() => location.reload());
  });
}
