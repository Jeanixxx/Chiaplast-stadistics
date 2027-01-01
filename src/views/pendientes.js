/** Módulo: views/pendientes.js — lo que se dice de las tablets en Kanban y Recordatorios: de dónde vino cada uno y en qué tablets está. */
import { services } from '../core/services.js';

import { state } from '../core/state.js';

import { esc } from '../core/ui.js';

import { idDe } from '../data/registros.js';

import { TIPO, enQueTablets, idDeTablet } from '../domain/pendientes.js';

const nacioEnTablet = (ruta, fila) => idDe(fila) === idDeTablet(TIPO[ruta], fila.id);

/** «De la tablet», para lo que nació en una. */
export const origenDe = (ruta, fila) => (nacioEnTablet(ruta, fila) ? ' <span class="badge b-info">De la tablet</span>' : '');

const pintar = (caja, dice) => { caja.textContent = dice?.texto || ''; caja.className = 'llegada' + (dice?.pronto ? ' badge b-warn' : ''); caja.hidden = !dice; };

/** Renglón que dice en qué tablets está. Lo llena pintarLlegadas(), al pintar la lista y cada vez que se sabe algo de las tablets. */
export const llegadaDe = (ruta, fila) => `<div class="llegada" data-llegada="${ruta}" data-id="${esc(idDe(fila))}" hidden></div>`;

export function pintarLlegadas() {
  const cajas = [...document.querySelectorAll('[data-llegada]')];
  if (!cajas.length) return;
  const tablets = services.tablets.estado(), por = { kanban: new Map(state.db.kanban.map(f => [idDe(f), f])), reminders: new Map(state.db.reminders.map(f => [idDe(f), f])) };
  cajas.forEach(caja => {
    const ruta = caja.dataset.llegada, registro = por[ruta].get(caja.dataset.id);
    pintar(caja, registro && enQueTablets({ coleccion: ruta, registro, tablets, subio: services.tablets.subio(ruta, registro), deTablet: nacioEnTablet(ruta, registro), lista: state.LIVE_MACHINE_DB }));
  });
}

services.pintarLlegadas = pintarLlegadas;
