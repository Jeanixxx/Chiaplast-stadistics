/**
 * Candado de toda la app mientras se restaura un respaldo: nada se guarda, nada se sincroniza y la pantalla queda tapada
 * con el mismo cargador del arranque. No importa nada para poder usarse antes de que la app cargue.
 */
let bloqueado = false;
let quisoGuardar = false;

export const estaBloqueado = () => bloqueado;
/** Solo detiene los guardados (restauración que no se pudo recuperar: se reintenta al volver a abrir). */
export function bloquearGuardado() { bloqueado = true; }
export function anotarGuardadoPendiente() { quisoGuardar = true; }

const tragar = e => { e.preventDefault(); e.stopImmediatePropagation(); };

export function bloquearPantalla(texto) {
  bloqueado = true;
  document.getElementById('bootLoader')?.remove(); // puede ir ya de salida
  const capa = document.createElement('div'), giro = document.createElement('div'), letrero = document.createElement('div');
  capa.id = 'bootLoader';
  capa.dataset.bloqueo = '1';
  capa.style.zIndex = '30000'; // también encima del panel de sincronización y del acceso
  giro.className = 'spinner';
  letrero.className = 'muted';
  letrero.setAttribute('role', 'status');
  letrero.textContent = texto;
  capa.append(giro, letrero);
  document.body.appendChild(capa);
  document.activeElement?.blur?.();
  window.addEventListener('keydown', tragar, true);
}

/** Quita el bloqueo. Devuelve true si mientras tanto algo quiso guardar (hay que volver a llamar a save()). */
export function desbloquearPantalla() {
  window.removeEventListener('keydown', tragar, true);
  document.querySelector('#bootLoader[data-bloqueo]')?.remove();
  const habia = quisoGuardar;
  bloqueado = quisoGuardar = false;
  return habia;
}
