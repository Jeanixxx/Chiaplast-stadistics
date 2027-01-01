/**
 * Lee la duración de un paro. Puro, sin dependencias.
 * Entiende «01:10», «26:30», «02:30:00», «1:05 h», «90», «90 min», «2,5 h», «1h30», «1 día(s) 2 h 30 min» y la hora de Excel
 * sin formato (0.0444444444 de día). Lo que no es seguro devuelve ok:false para que la persona lo revise: nunca otro número.
 */
const UNIDADES = [
  { a: /^d(?:ias?)?$/, min: 1440 },
  { a: /^h(?:oras?|rs?|s)?$/, min: 60 },
  { a: /^m(?:in(?:s|utos?)?)?$/, min: 1 },
  { a: /^s(?:eg(?:s|undos?)?)?$/, min: 1 / 60 },
];
const RELOJ = /^(\d{1,3}):([0-5]?\d)(?::([0-5]\d))?(?: ?h(?:oras?|rs?|s)?)?$/;

const numero = t => Number(t.replace(',', '.'));

function minutos(texto) {
  const s = texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\u00a0/g, ' ')
    .replace(/\(s\)/g, 's').replace(/\b(?:aprox(?:imad[oa](?:mente)?)?|unos|unas|(?:de )?paro(?: de)?|(?:en )?total)\b[.:]?|[~()]/g, ' ').replace(/\s+/g, ' ').trim();
  let m = s.match(RELOJ);
  if (m) return Number(m[1]) * 60 + Number(m[2]) + Number(m[3] || 0) / 60;
  if (/^\d+$/.test(s)) return Number(s); // solo un número entero son minutos: «2.00» o «1,00» puede ser horas
  if (/^\d+\.(?=\d*[1-9])\d{5,}$/.test(s)) { // días de Excel: solo si da minutos cerrados
    const n = Number(s) * 1440;
    return Math.abs(n - Math.round(n)) < 0.02 ? n : null;
  }
  // Partes de mayor a menor, sin repetir: «1 dia 2 h 30 min», «2h30m», «1h30», «1 dia 02:30».
  let resto = s, total = 0, nivel = -1;
  while (resto) {
    if (nivel === 0 && (m = resto.match(RELOJ))) return total + Number(m[1]) * 60 + Number(m[2]) + Number(m[3] || 0) / 60;
    if (nivel === 1 && /^[0-5]?\d$/.test(resto)) return total + Number(resto);
    m = resto.match(/^(\d+(?:[.,]\d{1,2})?) ?([a-z]+)\.?(?=$|[ ,\d])(?: ?,)?(?: (?:y|con)(?= ))? ?/);
    const i = m ? UNIDADES.findIndex(u => u.a.test(m[2])) : -1;
    if (i <= nivel) return null;
    total += numero(m[1]) * UNIDADES[i].min;
    nivel = i;
    resto = resto.slice(m[0].length);
  }
  return nivel < 0 ? null : total;
}

export function parseDuration(v) {
  const raw = String(v ?? '').trim();
  if (!raw) return { minutes: 0, ok: false, empty: true, raw };
  const n = minutos(raw);
  return n === null ? { minutes: 0, ok: false, empty: false, raw } : { minutes: Math.round(n), ok: true, raw };
}

/** 150 -> «2 h 30 min». Lo que escribe se vuelve a leer igual. */
export function textoDuracion(minutes) {
  const min = Math.round(Number(minutes) || 0), h = Math.floor(min / 60), m = min % 60;
  return h ? h + ' h' + (m ? ' ' + m + ' min' : '') : m + ' min';
}
