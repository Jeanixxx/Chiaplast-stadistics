/** Módulo: sync/consultas.js — pedirle algo a la nube y entender qué respondió. No sabe de tablas ni de pantallas. */

/** Hace una consulta: un corte de red puede llegar como error o como excepción. */
export const pedir = consulta => Promise.resolve(consulta).catch(error => ({ data: null, error }));

export const deRed = error => /fetch|network|load failed|timeout|aborted/i.test(error?.message || '') || !error?.message;

export const sinPermiso = error => error?.code === '42501' || /permission denied|row-level security/i.test(error?.message || '');

/** La tabla o la función no existe en esa nube. */
export const noExiste = error => ['PGRST205', 'PGRST202', '42P01', '42883'].includes(error?.code);
