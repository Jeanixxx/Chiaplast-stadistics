/**
 * Primer módulo que se ejecuta: si una restauración quedó a medias, regresa los datos a como estaban
 * antes de que state.js los lea.
 */
import { recuperarRestauracion } from '../data/respaldo.js';

export const estadoRecuperacion = recuperarRestauracion(localStorage);
