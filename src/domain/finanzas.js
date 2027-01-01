/** Justificación de compras: cálculo puro. null = sin capturar. */

/** Valores de ejemplo que las versiones anteriores a 1.3.0 traían escritos y guardaban solos como si la persona los hubiera capturado. */
export const EJEMPLO = { costoRefaccion: '25000', horasHombre: '8', costoHora: '350', perdidaProd: '5000', multas: '15000' };

/**
 * Cómo se guarda un campo vacío. No puede ir vacío ni faltar: la versión anterior lo rellenaría con el ejemplo y los dos
 * equipos se pasarían el dato uno al otro sin parar. «0.00» no lo escribe nadie a mano; un cero capturado se guarda como «0».
 */
export const VACIO = '0.00';

/** Lo guardado -> lo que va en los campos. ejemplos: campos que siguen con el valor de fábrica junto a otros que sí se capturaron. */
export function leerFinanzas(guardado) {
  const campos = {}, igual = k => String(guardado?.[k]) === EJEMPLO[k], dinero = ['costoRefaccion', 'costoHora', 'perdidaProd', 'multas'];
  const nadieCapturo = dinero.every(igual);
  Object.keys(EJEMPLO).forEach(k => {
    const v = guardado?.[k];
    campos[k] = v == null || v === VACIO || (nadieCapturo && igual(k)) ? '' : String(v);
  });
  return { campos, ejemplos: nadieCapturo ? [] : dinero.filter(igual) };
}

/** Multas es opcional (se cuenta 0); sin los otros cuatro datos no hay total. */
export function calcularFinanciero({ costoRefaccion, horasHombre, costoHora, perdidaProdHora, multas }) {
  const faltan = [['costo de la refacción', costoRefaccion], ['horas de paro', horasHombre], ['costo por hora hombre', costoHora], ['pérdida de producción por hora', perdidaProdHora]]
    .filter(([, v]) => v == null).map(([nombre]) => nombre);
  const por = (a, b) => (a == null || b == null ? null : a * b);
  const costoHombre = por(horasHombre, costoHora), perdidaProduccion = por(horasHombre, perdidaProdHora);
  if (faltan.length) return { faltan, costoHombre, perdidaProduccion, costoTotal: null, ahorro: null, porcentajeAhorro: null, porcentajeMas: null };
  const costoTotal = costoRefaccion + costoHombre + perdidaProduccion + (multas || 0), ahorro = costoTotal - costoRefaccion;
  return {
    faltan, costoHombre, perdidaProduccion, costoTotal, ahorro,
    porcentajeAhorro: costoTotal > 0 ? ahorro / costoTotal * 100 : null,  // parte del costo total que se evita
    porcentajeMas: costoRefaccion > 0 ? ahorro / costoRefaccion * 100 : null, // cuánto más cuesta que solo la refacción
  };
}
