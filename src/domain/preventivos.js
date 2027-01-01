/**
 * Registro único de preventivos. Puro: recibe db.pmChecks (tests/etapa4-unit.mjs).
 *
 * Un preventivo se escribe una vez. El tablero del mes, el plano, el Dashboard, el CSV y los informes preguntan aquí qué hay hecho;
 * nadie guarda «hecho» aparte. En db.pmChecks viven tres cosas:
 *  - registros (v:1): capturados aquí, traídos de Informes o anotados a mano. Se guardan compactos (compactar) con los campos de la
 *    1.4.0 a la vista, para que esa versión los abra;
 *  - chequeos de antes (sin v): cuentan como preventivo liberado, sin tiempo;
 *  - tableros del mes de antes (pmBoard): ya nadie los escribe. Sus marcas se leen al vuelo como registros de origen «tablero».
 *
 * Hecho en el mes = al menos un registro liberado, sin quitar, con fecha en el mes. No liberada no cuenta: sigue pendiente.
 */
import { MACHINE_DB, casillaDe, esTablero, idPropia, marcasActuales, marcasDelMes, nombreArea, tablerosDe } from './catalogo.js';
import { canon } from './canon.js';
import { LISTAS, SOPL, ZONAS } from './listas-preventivo.js';
import { soloNumero } from './saneo.js';

export const FORMATO_PREVENTIVOS = 'chiaplast-preventivos';

export const esRegistro = r => r?.v === 1 && typeof r.id === 'string';
/** Marca sin formato: solo dice máquina y fecha, y es lo único que se puede quitar desde el tablero. */
export const esMarca = r => r.origen === 'mano' || r.origen === 'tablero';

const idMano = (fecha, maquinaId) => 'mano:' + fecha + ':' + maquinaId;
const idTablero = (mes, maquinaId) => 'tablero:' + mes + ':' + maquinaId;
const ms = t => Date.parse(t || '') || 0;
/** Nunca antes que lo que corrige, aunque el reloj del equipo esté atrasado. */
const despuesDe = (ahora, otra) => new Date(Math.max(ms(ahora), ms(otra) + 1)).toISOString();

/** Identificador de una máquina por su nombre de hoy. */
export const idDeMaquina = (code, lista = MACHINE_DB) => (lista.find(m => m.code === code) || MACHINE_DB.find(m => m.code === code))?.id || idPropia(code);
/** Máquina de un identificador, de hoy o anterior; undefined si no está en la lista. */
export function maquinaDe(maquinaId, lista = MACHINE_DB) {
  const id = casillaDe(maquinaId);
  return lista.find(m => m.id === id) || MACHINE_DB.find(m => m.id === id);
}

// ---------- Forma compacta ----------

const LETRA = { OK: 'O', Falla: 'F', 'N/A': 'N', '': '_' }, LETRA_PRUEBA = { OK: 'O', NO: 'X', '': '_' };
const alReves = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [v, k]));
const PALABRA = alReves(LETRA), PALABRA_PRUEBA = alReves(LETRA_PRUEBA);
const sinNumero = s => String(s ?? '').replace(/^\d+\.\s*/, '').trim().toUpperCase(); // en BSL, Informes numera las zonas

/** Una marca por cada lugar de la lista («.» = no venía), o null si los puntos no van en ese orden. */
function empacar(filas, lista, igual, marca) {
  const out = Array(lista.length).fill('.');
  let i = 0;
  for (const f of filas) {
    while (i < lista.length && !igual(f, lista[i])) i++;
    const m = marca(f);
    if (i === lista.length || m === undefined) return null;
    out[i++] = m;
  }
  while (out[out.length - 1] === '.') out.pop();
  return out;
}

/** «ext:OOF_» o, si la lista no se reconoce, los puntos completos. */
function empacarPuntos(puntos) {
  if (!puntos.length) return undefined;
  const igual = (p, [zona, punto]) => sinNumero(p.zona) === sinNumero(zona) && (sinNumero(p.punto) === sinNumero(punto) || (!p.punto && zona === punto));
  for (const [nombre, lista] of Object.entries(LISTAS)) {
    const marcas = empacar(puntos, lista, igual, p => LETRA[p.resultado]);
    if (marcas) return nombre + ':' + marcas.join('');
  }
  return puntos;
}
function leerPuntos(guardado) {
  if (typeof guardado !== 'string') return Array.isArray(guardado) ? guardado : [];
  const [nombre, letras] = guardado.split(':'), lista = LISTAS[nombre] || [];
  return [...letras].flatMap((l, i) => (l === '.' || !lista[i] ? [] : [{ zona: lista[i][0], punto: lista[i][1], resultado: PALABRA[l] ?? '' }]));
}

const esMedida = v => v === null || typeof v === 'number';
function empacarMediciones(filas) {
  if (!filas.length) return undefined;
  const marcas = empacar(filas, ZONAS, (f, zona) => f.punto === zona, f => (esMedida(f.temp) && esMedida(f.amp) ? (f.temp ?? '') + '/' + (f.amp ?? '') : undefined));
  return marcas ? marcas.join('|') : filas;
}
function leerMediciones(guardado) {
  if (typeof guardado !== 'string') return Array.isArray(guardado) ? guardado : [];
  return guardado.split('|').flatMap((m, i) => { const [temp, amp] = m.split('/').map(x => (x === '' ? null : Number(x))); return m === '.' ? [] : [{ punto: ZONAS[i], temp, amp }]; });
}

function empacarPruebas(filas) {
  if (!filas.length) return undefined;
  return empacar(filas, SOPL, (f, punto) => f.punto === punto, f => LETRA_PRUEBA[f.resultado])?.join('') || filas;
}
const leerPruebas = guardado => (typeof guardado === 'string' ? [...guardado].flatMap((l, i) => (l === '.' ? [] : [{ punto: SOPL[i], resultado: PALABRA_PRUEBA[l] ?? '' }])) : Array.isArray(guardado) ? guardado : []);

/** [1,2,3,8] -> «1-3,8»; «» = lleva grasera y no se marcó ninguno. */
function empacarGrasera(puntos) {
  const tramos = [];
  puntos.forEach(n => { const t = tramos[tramos.length - 1]; if (t && t[1] === n - 1) t[1] = n; else tramos.push([n, n]); });
  return tramos.map(([a, b]) => (a === b ? String(a) : a + '-' + b)).join(',');
}
const leerGrasera = texto => (texto ? texto.split(',').flatMap(t => { const [a, b = a] = t.split('-').map(Number); return Array.from({ length: b - a + 1 }, (_, i) => a + i); }) : []);

// Inicio y fin del mismo día del preventivo: solo la hora.
const soloHora = (t, fecha) => (/^.{10}T\d\d:\d\d$/.test(t || '') && t.startsWith(fecha + 'T') ? t.slice(11) : t);
const conDia = (t, fecha) => (/^\d\d:\d\d$/.test(t || '') ? fecha + 'T' + t : t || null);

const FIRMAS = { c: 'ccm', r: 'responsable', p: 'produccion' };
const SIEMPRE = new Set(['technician', 'checks', 'completed', 'fails', 'total', 'notes']); // la 1.4.0 los lee de todos
const ligero = o => Object.fromEntries(Object.entries(o).filter(([k, v]) => SIEMPRE.has(k) || !(v === undefined || v === null || v === false || (v === '' && k !== 'grasera') || (Array.isArray(v) && !v.length))));

/** Registro del contrato con Informes -> como se guarda. Lo que no tiene dato no se escribe. */
export function compactar(r, lista) {
  const m = maquinaDe(r.maquinaId, lista), code = m?.code || r.maquinaId.slice(r.maquinaId.indexOf(':') + 1), area = m?.area || '', puntos = r.puntos || []; // sin máquina: un folio viejo de Informes que no dice cuál
  return ligero({
    id: r.id, v: 1, _syncKind: r.baja ? 'pmBaja' : undefined, // con esto la 1.4.0 no enseña lo quitado en «Últimas ejecuciones»
    date: r.fecha, machine: code, area, machineLabel: area ? nombreArea(area) + ' · ' + code : code || 'Máquina sin identificar', technician: r.hizo || '',
    checks: puntos.filter(p => p.resultado === 'Falla').map(p => ({ zone: p.zona, item: p.punto, v: 'Falla' })),
    completed: puntos.filter(p => p.resultado === 'OK').length, fails: r.fallas || 0, total: puntos.length, notes: r.observaciones || '', createdAt: r.creado,
    maquinaId: casillaDe(r.maquinaId), folio: r.folio, revision: r.revision > 1 ? r.revision : undefined, hora: r.hora, inicio: soloHora(r.inicio, r.fecha), fin: soloHora(r.fin, r.fecha), minutos: r.minutos,
    noLiberada: r.estado === 'no_liberada', resultado: r.resultado, ccm: r.ccm, libero: r.libero,
    puntos: empacarPuntos(puntos), mediciones: empacarMediciones(r.mediciones || []), pruebas: empacarPruebas(r.pruebas || []), grasera: r.grasera ? empacarGrasera(r.grasera) : undefined, hz: r.hz,
    piezas: r.piezas, comentarios: r.comentarios, firmas: Object.keys(FIRMAS).filter(k => r.firmas?.[FIRMAS[k]]).join(''), fotos: r.fotos || undefined,
    origen: r.origen, modificado: r.modificado === r.creado ? undefined : r.modificado, baja: !!r.baja, alcance: r.alcance, actividad: r.actividad, anteriores: r.anteriores,
  });
}

// Una revisión anterior no repite lo que ya dice la última, ni lo que sale de sus puntos.
const DE_LA_ULTIMA = ['id', 'v', '_syncKind', 'machine', 'area', 'machineLabel', 'maquinaId', 'checks', 'completed', 'total', 'anteriores', 'regreso', 'recibido', '_supabaseId', '_cloudId', '_cloudUpdatedAt'];
const comoAnterior = r => Object.fromEntries(Object.entries(r).filter(([k]) => !DE_LA_ULTIMA.includes(k)));
const revisionDe = r => r.revision || 1;
const modificadoDe = r => r.modificado || r.createdAt || '';

/** Lo guardado, como registro del contrato. Un chequeo de antes también. */
export function completo(f) {
  const deAntes = !esRegistro(f);
  return {
    v: 1, id: String(f.id ?? ''), folio: f.folio || '', revision: revisionDe(f), maquinaId: deAntes ? idDeMaquina(f.machine) : f.maquinaId || '', maquina: f.machine || '', area: f.area || '', fecha: f.date, hora: f.hora || '',
    inicio: conDia(f.inicio, f.date), fin: conDia(f.fin, f.date), minutos: f.minutos ?? null, estado: f.noLiberada ? 'no_liberada' : 'liberada', resultado: f.resultado || '', ccm: f.ccm || '', hizo: f.technician || '', libero: f.libero || '',
    puntos: deAntes ? (f.checks || []).map(c => ({ zona: c.zone, punto: c.item, resultado: c.v || '' })) : leerPuntos(f.puntos),
    mediciones: deAntes ? (f.measures || []).map(x => ({ punto: x.point, temp: x.temp === '' ? null : soloNumero(x.temp) ?? null, amp: x.amp === '' ? null : soloNumero(x.amp) ?? null })) : leerMediciones(f.mediciones),
    pruebas: deAntes ? (f.tests || []).map(x => ({ punto: x.item, resultado: x.v || '' })) : leerPruebas(f.pruebas),
    grasera: deAntes ? (f.grease?.length ? f.grease : null) : typeof f.grasera === 'string' ? leerGrasera(f.grasera) : null,
    hz: f.hz ?? null, fallas: Number(f.fails) || 0, piezas: f.piezas || [], observaciones: f.notes || '', comentarios: f.comentarios || '',
    firmas: Object.fromEntries(Object.entries(FIRMAS).map(([k, nombre]) => [nombre, String(f.firmas || '').includes(k)])), fotos: f.fotos || 0,
    origen: f.origen || 'statistics', creado: f.createdAt || '', modificado: modificadoDe(f), baja: !!f.baja,
    ...(f.alcance ? { alcance: f.alcance, actividad: f.actividad || '' } : {}),
  };
}
/** Revisiones anteriores de un registro guardado, de la más nueva a la primera. */
export const revisionesAnteriores = f => (f.anteriores || []).map(a => completo({ ...a, v: 1, id: f.id, machine: f.machine, area: f.area, maquinaId: f.maquinaId })).sort((a, b) => b.revision - a.revision);

// ---------- Cuál de dos versiones del mismo registro queda ----------

/**
 * La revisión más alta; con la misma, la modificada más tarde. Una que volvió con Deshacer (regreso) le gana a la revisión que se
 * deshizo, salvo que esa se haya vuelto a traer después (recibido). Todos los equipos eligen igual.
 */
function gana(a, b) {
  const ra = revisionDe(a), rb = revisionDe(b);
  if (ra !== rb) { const [alta, baja] = ra > rb ? [a, b] : [b, a]; return (baja.regreso && baja.regreso > (alta.recibido || '') ? baja : alta) === a; }
  if (ms(modificadoDe(a)) !== ms(modificadoDe(b))) return ms(modificadoDe(a)) > ms(modificadoDe(b));
  // Empate: el mismo para todos, sin contar las revisiones anteriores (se juntan aparte) ni, de entrada, lo que sale de los puntos.
  const texto = x => [canon(comoAnterior(x)), canon({ ...x, anteriores: 0 })], [a1, a2] = texto(a), [b1, b2] = texto(b);
  return a1 !== b1 ? a1 > b1 : a2 >= b2;
}

/** Junta dos versiones guardadas del mismo registro, sin marcas de sincronización. Las revisiones anteriores de las dos se conservan. */
export function juntarRegistros(a, b) {
  const [queda, otra] = gana(a, b) ? [a, b] : [b, a], por = new Map();
  [...(otra.anteriores || []), comoAnterior(otra), ...(queda.anteriores || [])].forEach(x => {
    const ya = por.get(revisionDe(x));
    if (revisionDe(x) < revisionDe(queda) && (!ya || !gana(ya, x))) por.set(revisionDe(x), x);
  });
  const { anteriores, ...sola } = queda; // eslint-disable-line no-unused-vars
  return por.size ? { ...sola, anteriores: [...por.values()].sort((x, y) => revisionDe(x) - revisionDe(y)) } : sola;
}

/** Deshacer: la versión de antes lleva hora nueva; si no, al sincronizar le ganaría la que se acaba de deshacer. */
export function alDeshacer(antes, despues, ahora = new Date().toISOString()) {
  if (!esRegistro(antes) || !esRegistro(despues)) return antes;
  return revisionDe(antes) < revisionDe(despues) ? { ...antes, regreso: ahora } : { ...antes, modificado: despuesDe(ahora, modificadoDe(despues)) };
}
/** Para saber si un registro dice lo mismo: esas horas no cuentan. */
export const sinHoras = f => (esRegistro(f) ? { ...f, modificado: '', regreso: '', recibido: '' } : f);

// ---------- Qué preventivos hay ----------

/** Hasta qué hora se quitó cada marca en los tableros de un mes: { casilla: ms }. */
function quitadasDe(checks, mes) {
  const out = {};
  tablerosDe(checks, mes).forEach(t => Object.entries(t.board?.quitadas || {}).forEach(([k, h]) => { const id = casillaDe(k); out[id] = Math.max(out[id] || 0, Number(h) || 0); }));
  return out;
}

/** Todos los preventivos vigentes, con las marcas de antes al vuelo: [{...registro, fila}]. fila = lo guardado, o null si es una marca del tablero de antes. */
export function preventivos(checks) {
  const filas = (Array.isArray(checks) ? checks : []).filter(r => r && typeof r === 'object'), out = [], marcasGuardadas = new Map(), quitadas = new Map();
  filas.filter(esRegistro).forEach(f => {
    if (f.origen === 'tablero') marcasGuardadas.set(f.id, f);
    if (!f.baja) out.push({ ...completo(f), fila: f });
  });
  const marcas = new Map([...new Set(filas.filter(esTablero).map(t => String(t.month)))].map(mes => [mes, marcasActuales(marcasDelMes(filas, mes))]));
  filas.filter(f => !esRegistro(f) && !f._syncKind).forEach(f => {
    const r = completo(f), mes = String(r.fecha).slice(0, 7);
    if (!quitadas.has(mes)) quitadas.set(mes, quitadasDe(filas, mes));
    const quitada = quitadas.get(mes)[r.maquinaId];
    if (quitada && quitada >= ms(r.creado) && !marcas.get(mes)?.[r.maquinaId]) return; // con la 1.4.0 quitaron su palomita: lo quitado sigue quitado
    out.push({ ...r, fila: f });
  });
  marcas.forEach((hechas, mes) => Object.entries(hechas).forEach(([maquinaId, v]) => {
    const id = idTablero(mes, maquinaId), guardada = marcasGuardadas.get(id), t = Number(v?.t) || 0;
    if (guardada && (!guardada.baja || t <= ms(modificadoDe(guardada)))) return; // quitada aquí; una puesta después con la 1.4.0 sí se ve
    const hora = new Date(t).toISOString();
    out.push({ ...completo({ id, v: 1, maquinaId, machine: maquinaDe(maquinaId)?.code, area: maquinaDe(maquinaId)?.area, date: String(v?.d || '').startsWith(mes) ? v.d : mes + '-01', origen: 'tablero', createdAt: hora }), fila: null });
  }));
  return out;
}

const comparar = (x, y) => (x < y ? -1 : x > y ? 1 : 0);
export const porFecha = (a, b) => comparar(a.fecha + a.hora, b.fecha + b.hora) || comparar(a.creado, b.creado);

/**
 * Cómo va cada máquina en un mes: Map de maquinaId a { hecho, registro, todos }. lista: lo que devuelve preventivos().
 * registro = el que manda: liberado antes que no liberado, folio antes que marca, y el más reciente, igual que en Informes. Una actividad suelta del plan no cuenta.
 */
export function estadoDelMes(lista, mes) {
  const por = new Map();
  lista.filter(r => String(r.fecha).startsWith(mes) && !r.alcance).sort(porFecha).forEach(r => { if (por.has(r.maquinaId)) por.get(r.maquinaId).push(r); else por.set(r.maquinaId, [r]); });
  return new Map([...por].map(([id, todos]) => {
    const liberados = todos.filter(r => r.estado === 'liberada'), folio = liberados.filter(r => !esMarca(r)).pop();
    // Con folio liberado, la marca a mano o de antes de ese mismo mes ya no dice nada.
    return [id, { hecho: liberados.length > 0, registro: folio || liberados[liberados.length - 1] || todos[todos.length - 1], todos: folio ? todos.filter(r => !esMarca(r)) : todos }];
  }));
}

/** Preventivos de un día: Map de maquinaId a [registros]. Tampoco entran las actividades sueltas del plan. */
export function delDia(lista, fecha) {
  const por = new Map();
  lista.filter(r => r.fecha === fecha && !r.alcance).forEach(r => por.set(r.maquinaId, [...(por.get(r.maquinaId) || []), r]));
  return por;
}

/** Fecha de la última vez que se hizo una actividad del plan maestro ([máquina, actividad, frecuencia, última, ...]). */
export function ultimaDelPlan(lista, plan) {
  const suyas = lista.filter(r => r.alcance === 'actividad' && r.maquina === plan[0] && r.actividad === plan[1]).map(r => r.fecha);
  return [String(plan[3] || ''), ...suyas].sort().pop();
}

// ---------- Anotar y quitar ----------

const VACIO = { v: 1, folio: '', revision: 1, hora: '', inicio: null, fin: null, minutos: null, estado: 'liberada', resultado: '', ccm: '', hizo: '', libero: '', puntos: [], mediciones: [], pruebas: [], grasera: null, hz: null, fallas: 0, piezas: [], observaciones: '', comentarios: '', firmas: {}, fotos: 0, baja: false };
export const nuevoRegistro = (datos, ahora = new Date().toISOString()) => ({ ...VACIO, origen: 'statistics', creado: ahora, modificado: ahora, ...datos });
/** «Ya se hizo, sin formato»: solo máquina y fecha. Con el mismo identificador en todos los equipos no se duplica. */
export const aMano = (maquinaId, fecha, ahora) => nuevoRegistro({ id: idMano(fecha, maquinaId), maquinaId, fecha, origen: 'mano' }, ahora);

/** Lista nueva con ese registro puesto: arriba si no estaba, en su lugar si ya estaba (por ejemplo, quitado). */
export function poner(checks, registro, lista) {
  const i = checks.findIndex(f => esRegistro(f) && f.id === registro.id);
  if (i < 0) return [compactar(registro, lista), ...checks];
  const mia = checks[i], marcas = Object.fromEntries(['_supabaseId', '_cloudUpdatedAt'].filter(k => k in mia).map(k => [k, mia[k]]));
  return checks.map((f, j) => (j === i ? { ...compactar({ ...registro, modificado: despuesDe(registro.modificado, modificadoDe(mia)) }, lista), ...marcas } : f));
}

/** Quita una marca a mano o de antes (un registro de preventivos()). No se borra: queda dicho que se quitó, para que no regrese de otro equipo. */
export const quitar = (checks, registro, lista, ahora = new Date().toISOString()) => poner(checks, { ...registro, baja: true, modificado: despuesDe(ahora, registro.modificado) }, lista);

// ---------- Archivo «Enviar archivo a Statistics» de Informes ----------

const esFecha = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T12:00')) && new Date(s + 'T12:00Z').toISOString().slice(0, 10) === s;
const esObjeto = v => !!v && typeof v === 'object' && !Array.isArray(v);
const texto = v => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
/** Número, o null: un dato que falta nunca se vuelve 0. */
const cifra = v => { const n = typeof v === 'string' ? soloNumero(v) : v; return typeof n === 'number' && Number.isFinite(n) ? n : null; };
const ORIGENES = new Set(['informes', 'historial', 'mano', 'tablero', 'statistics']);

/** Revisa un registro del archivo y lo deja con la forma del contrato; null si está dañado. */
function revisar(r) {
  if (!esObjeto(r) || r.v !== 1 || !texto(r.id) || !/^([^:]+:.+)?$/.test(texto(r.maquinaId)) || !esFecha(texto(r.fecha)) || !['liberada', 'no_liberada'].includes(r.estado)) return null;
  const revision = r.revision === undefined ? 1 : r.revision, listas = ['puntos', 'mediciones', 'pruebas', 'piezas'].map(k => r[k] ?? []);
  if (!Number.isInteger(revision) || revision < 1 || !listas.every(l => Array.isArray(l) && l.every(esObjeto)) || !(r.grasera == null || (Array.isArray(r.grasera) && r.grasera.every(Number.isInteger)))) return null;
  const [puntos, mediciones, pruebas, piezas] = listas, minutos = cifra(r.minutos), de = (v, buenos) => (buenos.includes(v) ? v : '');
  const limpio = {
    v: 1, id: texto(r.id), folio: texto(r.folio), revision, maquinaId: casillaDe(texto(r.maquinaId)), fecha: r.fecha, hora: texto(r.hora), inicio: texto(r.inicio) || null, fin: texto(r.fin) || null,
    minutos: minutos !== null && minutos >= 0 ? minutos : null, estado: r.estado, resultado: texto(r.resultado), ccm: texto(r.ccm), hizo: texto(r.hizo), libero: texto(r.libero),
    puntos: puntos.map(p => ({ zona: texto(p.zona), punto: texto(p.punto), resultado: de(p.resultado, ['OK', 'Falla', 'N/A']) })),
    mediciones: mediciones.map(m => ({ punto: texto(m.punto), temp: cifra(m.temp), amp: cifra(m.amp) })), pruebas: pruebas.map(p => ({ punto: texto(p.punto), resultado: de(p.resultado, ['OK', 'NO']) })),
    grasera: r.grasera ? [...new Set(r.grasera)].filter(n => n > 0 && n < 1000).sort((a, b) => a - b) : null, hz: cifra(r.hz),
    piezas: piezas.map(p => ({ nombre: texto(p.nombre), cantidad: cifra(p.cantidad) })), observaciones: texto(r.observaciones), comentarios: texto(r.comentarios),
    firmas: Object.fromEntries(Object.values(FIRMAS).map(k => [k, r.firmas?.[k] === true])), fotos: cifra(r.fotos) || 0,
    origen: ORIGENES.has(r.origen) ? r.origen : 'informes', creado: texto(r.creado), modificado: texto(r.modificado) || texto(r.creado), baja: r.baja === true,
  };
  return { ...limpio, fallas: cifra(r.fallas) ?? puntos.filter(p => p.resultado === 'Falla').length + pruebas.filter(p => p.resultado === 'NO').length };
}

/** ¿Es el archivo de preventivos de Informes, aunque venga cortado? */
export const esArchivoPreventivos = t => String(t).slice(0, 400).includes('"' + FORMATO_PREVENTIVOS + '"');

const NADA = ' No se cambió nada.';
/** Lee el archivo sin tocar nada: { ok:false, error } o { ok:true, creado, equipo, registros: [guardables], danados }. */
export function leerArchivo(contenido, lista) {
  const t = String(contenido).replace(/^\uFEFF/, '');
  if (/"chiaplast-informes-respaldo"/.test(t.slice(0, 400))) return { ok: false, error: 'Este es el respaldo de Informes, no el archivo de preventivos. En Informes toca «Enviar archivo a Statistics».' + NADA };
  if (/"chiaplast-statistics-respaldo"/.test(t.slice(0, 400))) return { ok: false, error: 'Este es un respaldo de Statistics. Ábrelo con el botón ⇧ de la barra de arriba.' + NADA };
  let a;
  try { a = JSON.parse(t); } catch { return { ok: false, error: (esArchivoPreventivos(t) ? 'El archivo de preventivos está incompleto o dañado. Vuelve a enviarlo desde Informes.' : 'Este archivo no es de preventivos de Informes.') + NADA }; }
  if (a?.formato !== FORMATO_PREVENTIVOS) return { ok: false, error: 'Este archivo no es de preventivos de Informes.' + NADA };
  if (Number(a.v) > 1) return { ok: false, error: 'Este archivo es de una versión más nueva de Informes. Actualiza Statistics y vuelve a intentarlo.' + NADA };
  if (a.v !== 1 || !Array.isArray(a.registros) || (a.total !== undefined && a.total !== a.registros.length)) return { ok: false, error: 'El archivo de preventivos está incompleto o dañado. Vuelve a enviarlo desde Informes.' + NADA };
  const por = new Map();
  let danados = 0;
  a.registros.forEach(r => {
    const ultima = revisar(r);
    if (!ultima) { danados++; return; }
    const anteriores = (Array.isArray(r.anteriores) ? r.anteriores : []).map(x => revisar(esObjeto(x) ? { ...x, id: ultima.id, maquinaId: x.maquinaId || ultima.maquinaId } : x));
    danados += anteriores.filter(x => !x).length;
    const junta = anteriores.filter(Boolean).map(x => compactar(x, lista)).reduce((todo, x) => (revisionDe(x) < revisionDe(todo) ? juntarRegistros(todo, x) : todo), compactar(ultima, lista));
    por.set(ultima.id, por.has(ultima.id) ? juntarRegistros(por.get(ultima.id), junta) : junta);
  });
  return { ok: true, creado: texto(a.creado), equipo: texto(a.equipo), registros: [...por.values()], danados };
}

/**
 * Qué pasaría al recibir esos registros: no cambia nada. Devuelve la lista nueva y los números que se enseñan antes de confirmar.
 * Mayor revisión: se actualiza y la de antes queda en anteriores. La misma: solo si se modificó después. Lo demás no se toca.
 */
export function prever(checks, registros, lista, ahora = new Date().toISOString()) {
  const lugar = new Map(checks.map((f, i) => [esRegistro(f) ? f.id : '', i])), out = checks.slice(), nuevas = [], r = { nuevos: 0, corregidos: 0, iguales: 0, quitadas: 0, sinMaquina: 0 };
  registros.forEach(f => {
    const i = lugar.get(f.id), mia = out[i];
    if (!maquinaDe(f.maquinaId, lista)) r.sinMaquina++;
    if (i === undefined) { nuevas.push(f); if (f.baja) r.quitadas++; else r.nuevos++; return; }
    const { _supabaseId, _cloudUpdatedAt, ...propia } = mia, sube = revisionDe(f) > revisionDe(mia);
    const dice = ({ anteriores, ...x }) => canon(sinHoras(x)), cambio = revisionDe(f) === revisionDe(mia) && ms(modificadoDe(f)) > ms(modificadoDe(mia)) && dice(f) !== dice(propia); // eslint-disable-line no-unused-vars
    if (!sube && !cambio) { r.iguales++; return; }
    out[i] = { ...juntarRegistros(propia, sube && propia.regreso ? { ...f, recibido: ahora } : f), ...(_supabaseId ? { _supabaseId, _cloudUpdatedAt: _cloudUpdatedAt || '' } : {}) };
    if (f.baja && !mia.baja) r.quitadas++; else r.corregidos++;
  });
  return { ...r, checks: [...nuevas, ...out] };
}
