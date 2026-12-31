/**
 * Limpieza pura de registros que llegan de fuera (nube, respaldo JSON, datos viejos del equipo).
 * Solo toca los campos que deben ser número y traen otra cosa; lo demás se deja igual.
 */
const CAMPOS_NUMERO = {
  events: ['minutes', 'confianza'],
  workOrders: ['downtime'],
  negligencia: ['horas'],
  machines: ['runtime', 'cycles', 'availability', 'powerKwh', 'dailyTarget'],
  pmChecks: ['completed', 'fails', 'total'],
  'meal.employees': ['vecesAsignado'],
  'config.crew': ['personasTotal', 'horasTurno', 'horasSemanaPersona', 'indirectoPct', 'reservaEmergenciaPct'],
  'config.meal': ['numSemana', 'nextId'],
};
// Refacciones es una lista: [nombre, categoría, existencia, mínimo, equipo]
const POSICIONES_NUMERO = { parts: [2, 3] };

/** Número a partir de lo que venga: "12" -> 12, "1,200 kg" -> 1200, "45 min" -> 45; lo que no se entiende -> 0. */
export function numero(valor) {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : 0;
  if (typeof valor !== 'string') return 0;
  const texto = valor.trim();
  const directo = Number(texto);
  if (Number.isFinite(directo)) return directo;
  const m = texto.match(/^(-?\d[\d,]*(?:\.\d+)?)\s*[a-z%.]{0,12}$/i);
  return m ? Number(m[1].replace(/,/g, '')) || 0 : 0;
}

/** Devuelve la misma fila si está bien, o una copia corregida (mismo orden de campos). */
export function sanearFila(coleccion, fila) {
  if (!fila || typeof fila !== 'object') return fila;
  const claves = Array.isArray(fila) ? POSICIONES_NUMERO[coleccion] : CAMPOS_NUMERO[coleccion];
  let copia = null;
  const poner = (clave, valor) => { if (!copia) copia = Array.isArray(fila) ? fila.slice() : { ...fila }; copia[clave] = valor; };
  (claves || []).forEach(clave => {
    const valor = fila[clave];
    if (valor === undefined || valor === null) return;
    if (typeof valor !== 'number' || !Number.isFinite(valor)) poner(clave, numero(valor));
  });
  if (coleccion === 'meal.employees' && !Array.isArray(fila)) {
    if (typeof fila.nombre !== 'string') poner('nombre', String(fila.nombre ?? ''));
    if (typeof fila.id === 'string' && /^\d+$/.test(fila.id)) poner('id', Number(fila.id));
  }
  return copia || fila;
}

/** Aplica sanearFila a toda la base (la modifica). */
export function sanearDb(db) {
  if (!db || typeof db !== 'object') return db;
  const lista = (dueno, campo, coleccion) => {
    if (dueno && Array.isArray(dueno[campo])) dueno[campo].forEach((fila, i, filas) => {
      const limpia = sanearFila(coleccion, fila);
      if (limpia !== fila) filas[i] = limpia;
    });
  };
  ['events', 'workOrders', 'negligencia', 'machines', 'pmChecks', 'parts'].forEach(c => lista(db, c, c));
  lista(db.meal, 'employees', 'meal.employees');
  if (db.crew) db.crew = sanearFila('config.crew', db.crew);
  if (db.meal?.config) db.meal.config = sanearFila('config.meal', db.meal.config);
  return db;
}
