/** Texto para comparar: no depende del orden de los campos (una columna jsonb los devuelve en otro orden). */
export function canon(valor) {
  const ordenar = v => (Array.isArray(v) ? v.map(ordenar) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, ordenar(v[k])])) : v);
  return JSON.stringify(ordenar(valor));
}
