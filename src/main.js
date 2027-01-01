/**
 * Punto de entrada. Si una restauración quedó a medias, primero se termina o se deshace, y solo entonces
 * se carga la app (app.js), que lee los datos al evaluarse. Sin nada pendiente la app abre de inmediato.
 * La primera vez que se abre la 1.4.0 también se pasan los datos a la lista única de máquinas.
 */
import { antesDeAbrir } from './core/recuperacion.js';
import { convertirAlAbrir } from './core/convertir.js';

antesDeAbrir().then(convertirAlAbrir).then(() => import('./app.js'));
