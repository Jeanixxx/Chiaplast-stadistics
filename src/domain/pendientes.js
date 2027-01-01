/**
 * Pendientes (Kanban) y recordatorios entre Statistics y las tablets de Informes. Puro (tests/etapa7-unit.mjs).
 *
 * Una tablet deja en el buzón un renglón por cambio. `aplicar` es la misma regla en las dos apps: si se cambia aquí, se cambia allá.
 * En el registro viajan, además de lo que se ve:
 *  - envio: número del último renglón del buzón que ya trae;
 *  - estadoEn: cuándo se movió, terminó o atendió en una computadora; editadoEn: cuándo se cambió lo demás.
 */
import { CATALOGO, MACHINE_DB, areaDe, maquinaActual, nombreArea, zonaDe } from './catalogo.js';
import { canon } from './canon.js';
import { idFijo } from './uuid.js';

export const COLECCION = { tarea: 'kanban', recordatorio: 'reminders' };
export const TIPO = { kanban: 'tarea', reminders: 'recordatorio' };
const ESTADO = { tarea: 'status', recordatorio: 'done' };
const ms = t => Date.parse(t || '') || 0;

// ---------- Lo que manda una tablet ----------

const DIA = /^(\d{4})-(\d{2})-(\d{2})$/;
const esDia = v => { const p = DIA.exec(v), d = p && new Date(Date.UTC(+p[1], +p[2] - 1, +p[3])); return !!d && d.toISOString().slice(0, 10) === v; };
/** Sin medios emojis ni el carácter nulo: la nube no los acepta. Los deja un corte a la mitad. */
export const sinSueltos = t => t.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF\0]/g, x => (x.length === 2 ? x : ''));
/** El registro con sus textos limpios; el mismo si no había nada que quitar. */
export function limpiar(r) {
  const sucios = Object.entries(r && typeof r === 'object' ? r : {}).filter(([, v]) => typeof v === 'string' && sinSueltos(v) !== v);
  return sucios.length ? { ...r, ...Object.fromEntries(sucios.map(([k, v]) => [k, sinSueltos(v)])) } : r;
}
const texto = tope => v => (typeof v === 'string' ? sinSueltos(v.trim().slice(0, tope)) : undefined);
const uno = bien => v => (bien(v) ? v : undefined);
const dia = uno(v => v === '' || (typeof v === 'string' && esDia(v)));
/** Cómo se lee cada campo; undefined = no se entiende y ese campo no se toma. */
const COMUNES = { title: v => texto(300)(v) || undefined, owner: texto(200), details: texto(4000), createdAt: uno(v => typeof v === 'string' && ms(v) > 0) };
const CAMPOS = {
  tarea: { ...COMUNES, due: dia, status: uno(v => ['todo', 'doing', 'done'].includes(v)) },
  recordatorio: { ...COMUNES, date: dia, time: uno(v => v === '' || (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v))), done: uno(v => typeof v === 'boolean'), tarea: texto(200) },
};
const VACIO = {
  tarea: { machine: '', machineLabel: 'General', due: '', owner: '', details: '', status: 'todo' },
  recordatorio: { date: '', time: '', owner: '', details: '', machine: '', machineLabel: 'General', done: false },
};

/** La máquina con su nombre de aquí. Con nombres iguales (FLEJADORA) el área sale de la etiqueta: «BSL · FLEJADORA». */
function maquinaDe({ machine, machineLabel }) {
  const nombre = texto(200)(machine), etiqueta = texto(200)(machineLabel) || '', corte = etiqueta.indexOf(' · ');
  if (nombre === undefined) return {};
  if (!nombre || /^general$/i.test(nombre)) return { machine: '', machineLabel: etiqueta || 'General' };
  const area = corte > 0 ? areaDe(etiqueta.slice(0, corte)) : '', code = maquinaActual(nombre, area), suya = MACHINE_DB.find(m => m.code === code)?.area || area;
  return { machine: code, machineLabel: suya ? nombreArea(suya) + ' · ' + code : code };
}

/** Identificador en la nube de uno que nació en una tablet: el mismo en todas partes. */
export const idDeTablet = (tipo, id) => idFijo('pendiente', tipo + ':' + id);

/** De lo que no nació en una tablet, una tablet solo cambia el estado. */
export function soloEstado(envio) {
  const k = ESTADO[envio.tipo];
  return { ...envio, baja: false, cambios: k in envio.cambios ? { [k]: envio.cambios[k] } : {} };
}

/** Un renglón del buzón -> { orden, recibido, tipo, id, nube, nuevo, baja, cambios, visto }, o null si no se entiende. Es texto de otra app: quien lo pinte lo escapa. */
export function leerEnvio(fila) {
  const r = fila?.registro, orden = Number(fila?.orden);
  if (!r || typeof r !== 'object' || r.v !== 1 || !Object.hasOwn(COLECCION, r.tipo) || typeof r.id !== 'string' || !r.id || r.id.length > 200 || !Number.isSafeInteger(orden) || !r.cambios || typeof r.cambios !== 'object') return null;
  const fijo = idDeTablet(r.tipo, r.id), nuevo = r.nuevo === true, cambios = maquinaDe(r.cambios);
  Object.entries(CAMPOS[r.tipo]).forEach(([campo, leer]) => { const v = leer(r.cambios[campo]); if (v !== undefined) cambios[campo] = v; });
  const hora = v => (typeof v === 'string' && ms(v) > 0 ? v : ''), envio = { orden, recibido: fila.recibido_en, tipo: r.tipo, id: r.id, nube: nuevo ? fijo : String(r.nube || ''), nuevo, baja: r.baja === true, cambios, visto: { estado: hora(r.visto?.estado), resto: hora(r.visto?.resto) } };
  return envio.nube === fijo ? envio : soloEstado(envio);
}

/**
 * Un envío sobre el registro que hay (null = no existe). Devuelve el mismo registro si no cambia nada, uno nuevo, o null si no queda ninguno.
 * borrado: alguien lo eliminó en Statistics. Solo el alta trae createdAt: sin él no nace, porque estaría incompleto.
 */
export function aplicar(actual, envio, borrado = false) {
  if (actual && (Number(actual.envio) || 0) >= envio.orden) return actual;
  if (borrado || (!actual && (!envio.nuevo || envio.baja || !envio.cambios.title || !envio.cambios.createdAt))) return actual;
  if (envio.baja) return null;
  if (!actual) return { id: envio.id, ...VACIO[envio.tipo], ...envio.cambios, envio: envio.orden };
  // Lo que se cambió en la computadora después de que llegó el envío se queda, salvo que la tablet ya lo tuviera a la vista (visto): así el reloj
  // adelantado de una computadora no borra lo que se hizo después. updatedAt: así lo dejan la 1.7.0 y las anteriores al mover una tarea.
  const aqui = { estado: Math.max(ms(actual.estadoEn), ms(actual.updatedAt)), resto: ms(actual.editadoEn) }, llego = ms(envio.recibido), sale = { ...actual };
  Object.entries(envio.cambios).forEach(([campo, v]) => { const k = campo === ESTADO[envio.tipo] ? 'estado' : 'resto'; if (aqui[k] <= Math.max(llego, ms(envio.visto?.[k]))) sale[campo] = v; });
  sale.envio = envio.orden;
  return sale;
}

// ---------- Lo que hace la persona ----------

/** Mueve una tarea. Al terminarla se atienden los avisos que se programaron para ella: si no, sonarían en la tablet. Al reabrirla regresan solo esos: llevan su misma hora. */
export function mover(db, id, status, ahora = new Date().toISOString()) {
  const t = db.kanban.find(x => x.id === id);
  if (!t) return false;
  const suyos = db.reminders.filter(r => r.tarea === id && (status === 'done' ? !r.done : t.status === 'done' && r.done && r.estadoEn && r.estadoEn === t.estadoEn));
  suyos.forEach(r => Object.assign(r, { done: status === 'done', estadoEn: ahora }));
  Object.assign(t, { status, updatedAt: ahora, estadoEn: ahora });
  return true;
}

export function atender(db, id, ahora = new Date().toISOString()) {
  const r = db.reminders.find(x => x.id === id);
  if (r) Object.assign(r, { done: true, estadoEn: ahora });
  return !!r;
}

const PROPIOS = ['envio', 'estadoEn', 'editadoEn'];
/** Para saber si dice lo mismo: no cuentan las horas ni el número de envío. */
export const loQueDice = f => (f && typeof f === 'object' ? Object.fromEntries(Object.entries(f).filter(([k]) => !PROPIOS.includes(k))) : f);

/** Deshacer es un cambio de ahora: se queda con lo que ya trae de las tablets y con hora nueva en lo que regresó. */
export function alRegresar(coleccion, antes, actual, ahora = new Date().toISOString()) {
  const estado = ESTADO[TIPO[coleccion]], sin = ({ [estado]: _e, updatedAt: _u, ...f }) => canon(loQueDice(f)); // eslint-disable-line no-unused-vars
  return {
    ...antes, ...(actual.envio ? { envio: actual.envio } : {}),
    ...(antes[estado] !== actual[estado] ? { estadoEn: ahora } : actual.estadoEn ? { estadoEn: actual.estadoEn } : {}), ...(sin(antes) !== sin(actual) ? { editadoEn: ahora } : actual.editadoEn ? { editadoEn: actual.editadoEn } : {}),
  };
}

// ---------- En qué tablets está ----------

const terminado = (coleccion, r) => (coleccion === 'kanban' ? r.status === 'done' : !!r.done);

/** Cuándo suena en la tablet: su fecha y hora; sin hora, 8:00 a. m. null = no suena (sin fecha o ya terminado). */
export function cuandoSuena(coleccion, r) {
  const f = DIA.exec((coleccion === 'kanban' ? r.due : r.date) || ''), h = /^(\d{2}):(\d{2})/.exec((coleccion === 'reminders' && r.time) || '08:00');
  return !f || !h || terminado(coleccion, r) ? null : new Date(+f[1], +f[2] - 1, +f[3], +h[1], +h[2]);
}

/** Lo que la tablet necesita para el aviso. Si no cambia, el que ya tiene sigue sirviendo. */
export const loQueSuena = (coleccion, r) => canon([terminado(coleccion, r), ...['title', 'machine', 'due', 'date', 'time', 'owner', 'details'].map(k => r[k] || '')]);

const AREAS = new Map(CATALOGO.areas.map(a => [a.id, a.nombre]));
/** Área de una máquina como la conoce Informes, que aparta las imprentas (IMP); '' = de toda la planta o no se sabe. */
export function areaDeTablet(r, lista) {
  const m = r.machine ? lista.find(x => x.code === r.machine) : null, propia = String(m?.id || '').split(':')[0], etiqueta = String(r.machineLabel || '');
  return !r.machine ? '' : AREAS.has(propia) ? propia : zonaDe(m?.area || etiqueta.slice(0, Math.max(0, etiqueta.indexOf(' · '))));
}

const PRONTO = 2 * 60 * 60 * 1000;
/**
 * Qué se dice de un pendiente que va a sonar: { texto, pronto } o null si no hay nada que decir. No se sabe si sonó: nunca se dice.
 * tablets: { estado, filas, conPendientes }. subio: cuándo llegó a la nube tal como está; 0 = todavía no. deTablet: nació en una tablet.
 */
export function enQueTablets({ coleccion, registro, tablets, subio = 0, deTablet = false, lista = [], ahora = new Date() }) {
  const hora = cuandoSuena(coleccion, registro), filas = tablets.filas || [], decir = (texto, pronto = false) => ({ texto, pronto });
  if (!hora || (!filas.length && !['ok', 'sinBuzon', 'sinNube'].includes(tablets.estado))) return null; // sin la lista no se sabe
  const activas = filas.filter(t => t.activa !== false), area = areaDeTablet(registro, lista), suyas = activas.filter(t => !area || !t.areas?.length || t.areas.includes(area));
  const estan = suyas.filter(t => subio && ms(t.pendientes_en) > subio), mudas = estan.filter(t => t.suena === false), otras = estan.filter(t => t.suena !== false), pronto = hora - ahora < PRONTO;
  const nombres = l => l.slice(0, 3).map(t => String(t.nombre || 'Tablet')).join(', ') + (l.length > 3 ? ' y ' + (l.length - 3) + ' más' : ''), falta = 'no suena: falta un permiso en ' + (mudas.length > 1 ? 'esas tablets.' : 'la tablet.');
  if (otras.length) return decir('Ya está en ' + nombres(otras) + (mudas.length ? '. En ' + nombres(mudas) + ' ' + falta : ''));
  if (mudas.length) return decir('Está en ' + nombres(mudas) + ', pero ahí ' + falta, pronto);
  if (deTablet) return null; // está en la que lo puso
  if (!activas.length) return decir('No hay tablets conectadas: no va a sonar.');
  if (!tablets.conPendientes) return decir('Las tablets todavía no reciben pendientes: no va a sonar.');
  if (!suyas.length) return decir('Ninguna tablet es de ' + AREAS.get(area) + ': no va a sonar.');
  return decir('Todavía no llega a ninguna tablet', pronto);
}
