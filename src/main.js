/**
 * Punto de entrada. Si una restauración quedó a medias, primero se termina o se deshace, y solo entonces
 * se carga la app (app.js), que lee los datos al evaluarse. Sin nada pendiente la app abre de inmediato.
 */
import { antesDeAbrir } from './core/recuperacion.js';

antesDeAbrir().then(() => import('./app.js'));
