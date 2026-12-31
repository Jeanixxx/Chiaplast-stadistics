/**
 * Restauración a prueba de cierres. El diario vive en su propia IndexedDB para no ocupar el espacio de localStorage.
 *
 * localStorage llega al disco después que IndexedDB (segundos, a veces minutos). Tras un apagón puede faltar lo último
 * que se escribió ahí aunque el diario ya esté guardado, así que nunca se da por hecho: se compara una marca.
 *
 *   1. señal en localStorage     3. escribir los datos y, al final, la marca «número:aplicado»
 *   2. diario «aplicando»        4. diario «aplicado» + copia previa    5. quitar la señal
 *
 * Al abrir, recuperar() deja siempre todo lo anterior o todo lo nuevo. Aquí no se toca la pantalla (tests/diario.mjs).
 */
/** Señal: hay una restauración en curso. Mientras existe, la app no se abre sin recuperar antes. */
export const CLAVE_EN_CURSO = 'SL_RESTAURACION_EN_CURSO';
/** Última restauración que quedó completa en localStorage: «número:aplicado» o «número:revertido». */
export const CLAVE_MARCA = 'SL_RESTAURACION_MARCA';
/** Se abrió la app sin poder leer el diario: lo que haya en él ya no manda sobre lo que la persona siguió trabajando. */
const CLAVE_SIN_REVISAR = 'SL_RESTAURACION_SIN_REVISAR';

const BASE = 'chiaplast-statistics-restauracion';
const ALMACEN = 'registros';
const DIA = 24 * 60 * 60 * 1000;

/**
 * Base del diario sobre IndexedDB. cambiar(ids, hacer) lee esos registros y guarda lo que devuelva hacer(valores)
 * ([[id, valor | null], ...]) en una sola transacción: o entra todo o nada. Resuelve a los valores leídos.
 */
export function abrirBase(idb, limite = 8000) {
  const abrir = () => new Promise((bien, mal) => {
    let tarde = false;
    const reloj = setTimeout(() => { tarde = true; mal(new Error('El almacén del diario no respondió')); }, limite);
    const r = idb.open(BASE, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(ALMACEN, { keyPath: 'id' });
    r.onsuccess = () => { if (tarde) { r.result.close(); return; } clearTimeout(reloj); bien(r.result); };
    r.onerror = () => { clearTimeout(reloj); mal(r.error || new Error('No se pudo abrir el diario')); };
  });
  return {
    async cambiar(ids, hacer) {
      const db = await abrir();
      try {
        return await new Promise((bien, mal) => {
          const tx = db.transaction(ALMACEN, hacer ? 'readwrite' : 'readonly', { durability: 'strict' }), almacen = tx.objectStore(ALMACEN);
          let valores = [];
          tx.oncomplete = () => bien(valores);
          tx.onabort = tx.onerror = () => mal(tx.error || new Error('No se pudo guardar el diario'));
          const escribir = () => (hacer?.(valores) || []).forEach(([id, valor]) => (valor === null ? almacen.delete(id) : almacen.put({ id, valor })));
          if (!ids.length) { escribir(); return; }
          let faltan = ids.length;
          const pedidos = ids.map(id => almacen.get(id));
          pedidos.forEach(p => { p.onsuccess = () => { if (--faltan) return; valores = pedidos.map(x => x.result?.valor); escribir(); }; });
        });
      } finally { db.close(); }
    },
  };
}

/** Deja en localStorage los valores dados y, hasta el final, la marca. Se puede repetir. */
function poner(almacen, pares, marca) {
  const crece = ([k, valor]) => valor.length - (almacen.getItem(k) || '').length;
  pares.forEach(([k, valor]) => { if (valor === null) almacen.removeItem(k); });
  // Primero lo que se hace más chico, para no ocupar nunca más que el inicio o el final.
  pares.filter(([, valor]) => valor !== null).sort((a, b) => crece(a) - crece(b))
    .forEach(([k, valor]) => { if (almacen.getItem(k) !== valor) almacen.setItem(k, valor); });
  if (pares.some(([k, valor]) => almacen.getItem(k) !== valor)) throw new Error('No se guardaron todos los datos');
  almacen.setItem(CLAVE_MARCA, marca);
}

/** Si esto falla no importa: la marca ya dice que terminó y al abrir se quita. */
function quitarSenal(almacen) { try { almacen.removeItem(CLAVE_EN_CURSO); } catch {} }

async function regresar(almacen, base, meta, antes) {
  poner(almacen, antes, meta.numero + ':revertido');
  await base.cambiar([], () => [['diario', { ...meta, estado: 'revertido' }]]);
  quitarSenal(almacen);
}

/**
 * Aplica [[clave, valor | null], ...] completo o nada. La señal ya debe estar puesta (la quita al terminar).
 * igual() se consulta justo antes de escribir: si algo cambió desde la copia, lanza error.cambio.
 * Errores: sinDiario = no hubo diario y no se tocó nada; pendiente = ni regresar se pudo, se corrige al volver a abrir.
 */
export async function aplicarConDiario({ almacen, base, plan, copia, igual = () => true, ahora = Date.now() }) {
  const meta = { numero: ahora.toString(36) + Math.random().toString(36).slice(2, 8), estado: 'aplicando', fecha: ahora };
  const antes = plan.map(([k]) => [k, almacen.getItem(k)]);
  try {
    await base.cambiar([], () => [['diario', meta], ['diario_datos', { antes, despues: plan }]]);
  } catch (error) { error.sinDiario = true; throw error; }
  // Desde aquí y hasta terminar de escribir no se cede el turno.
  if (!igual() || antes.some(([k, valor]) => almacen.getItem(k) !== valor)) {
    await base.cambiar([], () => [['diario', null], ['diario_datos', null]]).catch(() => {});
    throw Object.assign(new Error('Los datos cambiaron durante la restauración'), { cambio: true });
  }
  try {
    poner(almacen, plan, meta.numero + ':aplicado');
    await base.cambiar([], () => [['diario', { ...meta, estado: 'aplicado' }], ['copia_previa', copia], ['copia_previa_fecha', new Date(ahora).toISOString()]]);
  } catch (error) {
    try { await regresar(almacen, base, meta, antes); } catch { error.pendiente = true; }
    throw error;
  }
  quitarSenal(almacen);
}

/**
 * Al abrir. Devuelve 'nada', 'aplicada' o 'revertida'; lanza si no se pudo (se reintenta en el siguiente arranque).
 * alEscribir() se llama antes de tocar datos que la app ya abierta pudo haber leído.
 */
export async function recuperar(almacen, base, { ahora = Date.now(), alEscribir = () => {} } = {}) {
  const [meta] = await base.cambiar(['diario']);
  const senal = almacen.getItem(CLAVE_EN_CURSO) !== null;
  const sinRevisar = almacen.getItem(CLAVE_SIN_REVISAR) !== null;
  const listo = resultado => { almacen.removeItem(CLAVE_EN_CURSO); almacen.removeItem(CLAVE_SIN_REVISAR); return resultado; };
  // Señal sin diario: se cerró antes de empezar a escribir.
  if (!meta) return listo('nada');
  if (almacen.getItem(CLAVE_MARCA) === meta.numero + ':' + meta.estado) {
    // Se conserva un día: hasta entonces no es seguro que localStorage ya esté en el disco.
    if (ahora - meta.fecha > DIA) await olvidar(base, meta.numero);
    return listo(!senal ? 'nada' : meta.estado === 'aplicado' ? 'aplicada' : 'revertida');
  }
  if (!senal && (meta.estado !== 'aplicado' || sinRevisar)) {
    // Sin señal ni marca, localStorage es el de antes de restaurar: no hay nada que deshacer.
    await olvidar(base, meta.numero, true);
    return listo('nada');
  }
  const [datos] = await base.cambiar(['diario_datos']);
  if (!datos) throw new Error('Diario incompleto');
  almacen.setItem(CLAVE_EN_CURSO, meta.numero); // si esto también se corta, el siguiente arranque recupera antes de abrir
  alEscribir();
  if (meta.estado === 'aplicado') {
    poner(almacen, datos.despues, meta.numero + ':aplicado');
    return listo('aplicada');
  }
  await regresar(almacen, base, meta, datos.antes);
  return listo('revertida');
}

/** Borra el diario solo si sigue siendo el mismo (y no uno que otra ventana acaba de empezar). */
function olvidar(base, numero, enCualquierEstado = false) {
  return base.cambiar(['diario'], ([meta]) => (meta?.numero === numero && (enCualquierEstado || meta.estado !== 'aplicando') ? [['diario', null], ['diario_datos', null]] : []));
}

/** La app abrió sin poder leer el diario. */
export function anotarSinRevisar(almacen) { try { almacen.setItem(CLAVE_SIN_REVISAR, '1'); } catch {} }

export const leerCopiaPrevia = async base => (await base.cambiar(['copia_previa']))[0] || '';
export const leerFechaCopiaPrevia = async base => (await base.cambiar(['copia_previa_fecha']))[0] || '';
