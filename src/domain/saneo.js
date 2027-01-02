/**
 * Limpieza pura de registros que llegan de fuera (nube, respaldo JSON, datos viejos del equipo).
 * Solo toca los campos que deben ser número y traen uno escrito como texto; lo demás se deja igual.
 */
const CAMPOS_NUMERO = {
  events: ['minutes', 'confianza'],
  workOrders: ['downtime'],
  negligencia: ['horas'],
  machines: ['runtime', 'cycles', 'availability', 'powerKwh', 'dailyTarget'],
  pmChecks: ['completed', 'fails', 'total'],
  'meal.employees': ['vecesAsignado'],
  'meal.rol': ['vecesAsignado'],
  'config.crew': ['personasTotal', 'horasTurno', 'horasSemanaPersona', 'indirectoPct', 'reservaEmergenciaPct'],
  'config.meal': ['numSemana', 'nextId'],
};
// Refacciones es una lista: [nombre, categoría, existencia, mínimo, equipo]
const POSICIONES_NUMERO = { parts: [2, 3] };

const SIMPLE = /^[+-]?(\d+(\.\d+)?|\.\d+)$/;
const COMA_DECIMAL = /^[+-]?\d+,\d{1,2}$/;                    // "1,5"
const MILES = /^[+-]?\d{1,3}(,\d{3})+\.\d+$|^[+-]?\d{1,3}(,\d{3}){2,}$/; // "1,200.50" o "1,200,300"

/**
 * Convierte un texto solo si es un número y nada más: "12" -> 12, "1,5" -> 1.5, "1,200.50" -> 1200.5.
 * Lo que no es seguro ("1:30", "3 piezas", "1,200") se deja como se escribió: nadie más tiene ese dato.
 * Al mostrarlo se escapa y al calcular se usa numero().
 */
export function soloNumero(valor) {
  if (typeof valor !== 'string') return valor;
  const texto = valor.trim();
  if (SIMPLE.test(texto)) return Number(texto);
  if (COMA_DECIMAL.test(texto)) return Number(texto.replace(',', '.'));
  return MILES.test(texto) ? Number(texto.replace(/,/g, '')) : valor;
}

/** Para calcular: el número, o 0 si no se entiende. Nunca NaN ni texto. */
export function numero(valor) {
  const n = soloNumero(valor);
  return typeof n === 'number' && Number.isFinite(n) ? n : 0;
}

/** Devuelve la misma fila si está bien, o una copia corregida (mismo orden de campos). */
export function sanearFila(coleccion, fila) {
  if (!fila || typeof fila !== 'object') return fila;
  const claves = Array.isArray(fila) ? POSICIONES_NUMERO[coleccion] : CAMPOS_NUMERO[coleccion];
  let copia = null;
  const poner = (clave, valor) => { if (!copia) copia = Array.isArray(fila) ? fila.slice() : { ...fila }; copia[clave] = valor; };
  (claves || []).forEach(clave => {
    const limpio = soloNumero(fila[clave]);
    if (limpio !== fila[clave] && typeof limpio === 'number') poner(clave, limpio);
  });
  if (coleccion === 'meal.employees' && !Array.isArray(fila)) {
    if (typeof fila.nombre !== 'string') poner('nombre', String(fila.nombre ?? ''));
    if (typeof fila.id === 'string' && /^(0|[1-9]\d{0,14})$/.test(fila.id)) poner('id', Number(fila.id));
  }
  return copia || fila;
}

// Renglones de ejemplo que traía la lista vieja.
const EJEMPLOS_EQUIPO = new Set(['Reporte diario', 'Carlos Méndez', 'Ana Torres', 'Luis Pérez', 'Sofía Ramírez']);

/** Las versiones viejas guardaban al personal en `team`: lo pasa a la lista de personas sin repetir nombres (modifica la base). */
export function pasarEquipo(db, mealVacio) {
  if (!Array.isArray(db?.team)) return db;
  const meal = db.meal ||= mealVacio(), personas = meal.employees ||= [], config = meal.config ||= mealVacio().config;
  const igual = s => String(s ?? '').trim().toUpperCase(), ya = new Set(personas.map(p => igual(p.nombre)));
  db.team.forEach(t => {
    const nombre = t?.[0];
    if (!igual(nombre) || EJEMPLOS_EQUIPO.has(nombre) || ya.has(igual(nombre))) return;
    const id = numero(config.nextId) || Math.max(0, ...personas.map(p => numero(p.id))) + 1;
    personas.push({ id, nombre: String(nombre), grupo: 'A', turnoNoche: false, enCapacitacion: false, ausencias: '', ultimaFecha: '', vecesAsignado: 0, activo: true, rol: t[1] || 'Técnico', especialidad: t[2] || 'General', estado: t[4] || 'Disponible' });
    ya.add(igual(nombre));
    config.nextId = id + 1;
  });
  delete db.team;
  return db;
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
