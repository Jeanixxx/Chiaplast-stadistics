/**
 * Las cuentas de la 1.5.0 y anteriores, tal como salían, para enseñarlas junto a las nuevas durante el primer mes.
 * Nada más las usa. Puro: recibe los eventos guardados.
 */
import { iso, parseLocalDate } from './dates.js';
import { claseDe, descansaEse, diasDeTrabajo, esFalla, horasDeArea, intervaloMedio, trozosDe } from './paros.js';

export const DIAS_DE_COMPARACION = 31;
/** true mientras no pasen 31 días desde que este equipo abrió por primera vez la versión con las cuentas nuevas. */
export const seComparan = (desde, hoy) => /^\d{4}-\d{2}-\d{2}$/.test(desde || '') && (parseLocalDate(hoy) - parseLocalDate(desde)) / 86400000 < DIAS_DE_COMPARACION;

/** maquinas: Set de nombres. desde y hasta: AAAA-MM-DD. */
export function numerosAnteriores(eventos, maquinas, desde, hasta) {
  const evs = (eventos || []).filter(e => e && maquinas.has(e.machine) && iso(parseLocalDate(e.date)) >= desde && iso(parseLocalDate(e.date)) <= hasta);
  const orden = evs.map(e => ({ d: parseLocalDate(e.date), min: Number(e.minutes) || 0 })).sort((a, b) => a.d - b.d);
  const total = orden.reduce((a, x) => a + x.min, 0), dias = Math.round((parseLocalDate(hasta) - parseLocalDate(desde)) / 86400000) + 1;
  let suma = 0, n = 0;
  for (let i = 1; i < orden.length; i++) { const dif = (orden[i].d - orden[i - 1].d) / 86400000; if (dif > 0 && dif < 400) { suma += dif; n++; } }
  return {
    total, paros: evs.length, mtbf: n ? suma / n : null, mttr: orden.length ? total / orden.length / 60 : null,
    disponibilidad: maquinas.size === 1 ? Math.max(0, 100 - total / (dias * 1440) * 100) : null,
  };
}

const entre = (dia, desde, hasta) => dia >= desde && dia <= hasta;
const sumar = (lista, de) => lista.reduce((a, x) => a + de(x), 0);
/** Días entre una fecha y la siguiente como se contaban antes: las del mismo día se saltaban. */
function intervaloDeAntes(fechas) {
  const orden = fechas.map(parseLocalDate).sort((a, b) => a - b), dias = orden.slice(1).map((d, i) => (d - orden[i]) / 86400000).filter(x => x > 0 && x < 400);
  return dias.length ? sumar(dias, x => x) / dias.length : null;
}

/**
 * Por qué un número ya no es el de antes: se pasa de la cuenta vieja a la nueva cambiando una regla a la vez, y se dicen solo las
 * que movieron el número. que: 'total' (minutos), 'mttr' (horas), 'mtbf' (días) o 'disponibilidad'; los tres últimos, de una sola máquina.
 * Devuelve { antes, ahora, pasos: [{ razon, antes, despues }] }; ahora sale igual que en indicadores().
 */
export function porQueCambio({ que, eventos, paros, maquinas, desde, hasta, hoy, cuenta, hayRegistros = true }) {
  const suyas = new Set(maquinas.map(m => m.id)), limite = hoy && hoy < hasta ? hoy : hasta;
  const fila = (e, min, trozos) => ({ machine: e.machine, dia: iso(parseLocalDate(e.date)), min, clase: claseDe(e.type), trozos });
  const deParos = lista => lista.filter(p => suyas.has(p.evento.machine)).map(p => fila(p.evento, p.minutos, trozosDe(p)));
  const todos = deParos(paros.flatMap(p => [p, ...p.repetidos])), quedan = deParos(paros), delPeriodo = lista => lista.filter(x => entre(x.dia, desde, hasta));
  const fallas = delPeriodo(quedan).filter(x => esFalla(x.clase, cuenta)), conDuracion = fallas.filter(x => x.min > 0);
  const min = lista => sumar(delPeriodo(lista), x => x.min), porDias = fin => sumar(quedan, x => sumar(x.trozos.filter(t => entre(t.dia, desde, fin)), t => t.min));
  const promedio = (lista, n = lista.length) => (n ? sumar(lista, x => x.min) / 60 / n : null);
  const antes = numerosAnteriores(eventos, suyas, desde, hasta)[que], pasos = [];
  let va = antes;
  const paso = (razon, valor) => { if ((va === null) !== (valor === null) || Math.abs(va - valor) > 1e-9) pasos.push({ razon, antes: va, despues: valor }); va = valor; };

  if (que === 'total') {
    paso('ordenes', min(todos));
    paso('repetidos', min(quedan));
    paso('dias', porDias(hasta));
  } else if (que === 'mttr') {
    paso('ordenes', promedio(delPeriodo(todos)));
    paso('repetidos', promedio(delPeriodo(quedan)));
    paso('clases', promedio(fallas));
    paso('sinDuracion', promedio(conDuracion));
    if (cuenta.mismoDia === 'una') paso('mismoDia', promedio(conDuracion, new Set(conDuracion.map(x => x.dia)).size));
  } else if (que === 'mtbf') {
    const dias = lista => delPeriodo(lista).map(x => x.dia);
    paso('ordenes', intervaloDeAntes(dias(todos)));
    paso('repetidos', intervaloDeAntes(dias(quedan)));
    paso('clases', intervaloDeAntes(dias(fallas)));
    paso('mismoDia', intervaloMedio(dias(fallas), cuenta.mismoDia)?.dias || null); // 0 días no es un intervalo
  } else {
    const diasDe = fin => (fin < desde ? 0 : Math.round((parseLocalDate(fin) - parseLocalDate(desde)) / 86400000) + 1), horas = horasDeArea(cuenta, maquinas[0].area) * 60;
    const libre = (perdido, dias, delDia = 1440) => (dias ? Math.max(0, 100 - perdido / (dias * delDia) * 100) : null), porDia = new Map();
    quedan.forEach(x => x.trozos.filter(t => entre(t.dia, desde, limite)).forEach(t => porDia.set(t.dia, (porDia.get(t.dia) || 0) + t.min)));
    paso('ordenes', libre(min(todos), diasDe(hasta)));
    paso('repetidos', libre(min(quedan), diasDe(hasta)));
    paso('dias', libre(porDias(hasta), diasDe(hasta)));
    paso('hoy', libre(porDias(limite), diasDe(limite)));
    paso('horas', libre(porDias(limite), diasDe(limite), horas));
    const { area } = maquinas[0], trabaja = diasDeTrabajo(cuenta, area, desde, limite), deTrabajo = [...porDia].filter(([dia]) => !descansaEse(cuenta, area, dia)).map(([, m]) => m);
    paso('descanso', libre(sumar(deTrabajo, m => m), trabaja, horas));
    paso('tope', libre(sumar(deTrabajo, m => Math.min(m, horas)), trabaja, horas));
    if (!hayRegistros) paso('sinRegistros', null);
  }
  return { antes, ahora: va, pasos };
}
