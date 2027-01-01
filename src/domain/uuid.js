/**
 * Identificador fijo: el mismo texto da siempre el mismo uuid (versión 5, RFC 9562), en cualquier equipo y sin red.
 * Así dos equipos que no se han visto no suben dos veces la misma máquina, persona o ajuste. Puro (tests/etapa3-unit.mjs).
 */
// No se cambia nunca: otro valor daría otros identificadores para lo mismo.
const ESPACIO = '6c734e72-263e-4ad2-b192-90c44a5304d8';

const giro = (n, b) => (n << b) | (n >>> (32 - b));

/** SHA-1 en el acto: crypto.subtle es asíncrono y no existe al abrir la app como archivo. No se usa para nada secreto. */
function sha1(bytes) {
  const largo = bytes.length, total = ((largo + 8 >> 6) + 1) * 64, b = new Uint8Array(total), v = new DataView(b.buffer), h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  b.set(bytes);
  b[largo] = 0x80;
  v.setUint32(total - 4, largo * 8);
  for (let i = 0; i < total; i += 64) {
    const w = Array.from({ length: 16 }, (_, j) => v.getInt32(i + j * 4));
    for (let j = 16; j < 80; j++) w[j] = giro(w[j - 3] ^ w[j - 8] ^ w[j - 14] ^ w[j - 16], 1);
    let [a, x, c, d, e] = h;
    w.forEach((palabra, j) => {
      const [f, k] = j < 20 ? [(x & c) | (~x & d), 0x5a827999] : j < 40 ? [x ^ c ^ d, 0x6ed9eba1] : j < 60 ? [(x & c) | (x & d) | (c & d), 0x8f1bbcdc] : [x ^ c ^ d, 0xca62c1d6];
      const t = (giro(a, 5) + f + e + k + palabra) | 0;
      e = d; d = c; c = giro(x, 30); x = a; a = t;
    });
    [a, x, c, d, e].forEach((n, j) => { h[j] = (h[j] + n) | 0; });
  }
  return h.flatMap(n => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
}

export function uuid5(espacio, texto) {
  const b = sha1(new Uint8Array([...espacio.replace(/-/g, '').match(/../g).map(x => parseInt(x, 16)), ...new TextEncoder().encode(texto)])).slice(0, 16);
  b[6] = (b[6] & 15) | 0x50;
  b[8] = (b[8] & 63) | 0x80;
  return b.map(x => x.toString(16).padStart(2, '0')).join('').replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
}

const hechos = new Map(); // se piden muchas veces los mismos

/** tipo: 'maquina', 'lista', 'persona', 'ajuste', 'tablero', 'marca', 'preventivo' o 'pendiente'. */
export function idFijo(tipo, clave) {
  const texto = tipo + ':' + clave;
  if (!hechos.has(texto)) hechos.set(texto, uuid5(ESPACIO, texto));
  return hechos.get(texto);
}

/** Nombre completo sin contar mayúsculas, acentos ni espacios de más. La ñ sí cuenta: Peña y Pena son dos personas. */
export const clavePersona = nombre => String(nombre ?? '').normalize('NFD').replace(/[\u0300-\u0302\u0308]/g, '').normalize('NFC').trim().toUpperCase().replace(/\s+/g, ' ');

export const idPersona = nombre => idFijo('persona', clavePersona(nombre));
