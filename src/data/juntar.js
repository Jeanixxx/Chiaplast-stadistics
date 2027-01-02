/**
 * Juntar un respaldo con lo que ya hay en el equipo. Lógica pura (tests/etapa2-unit.mjs).
 *
 * Reglas:
 *  - Nada se borra: ni en el equipo ni en la nube.
 *  - Lo que falta se agrega. Si el mismo registro está en los dos, queda el cambiado más tarde; si no se puede saber, el del equipo.
 *  - Lo que se borró a propósito (en este equipo o en la nube) no regresa; se cuenta aparte para decirlo.
 *  - Mismo registro = mismo identificador; si no, mismo código de máquina, persona o mes del tablero.
 *  - Folio, plan o contenido igual solo cuentan si a uno de los dos le falta el identificador: dos paros idénticos con
 *    identificadores distintos son dos paros. Uno repetido se ve y se borra; uno perdido no.
 *  - De una persona, lo del Rol de comidas se compara aparte, con su propia hora.
 *  - Preventivos: queda la revisión más alta y las anteriores de los dos.
 *  - El avance de lectura del buzón de las tablets es de cada equipo: el del archivo no se toma.
 *  - Lista de máquinas: desde la lista única se juntan los cambios de cada quien por máquina; ante la duda manda el equipo.
 *  - Máquinas recién instaladas que nadie ha tocado toman el identificador del archivo, para no subirse repetidas a la nube.
 */
import { CLAVE_BORRADOS, CLAVE_CATALOGO, CLAVE_DB, CLAVE_FINANZAS, CLAVE_FOTOS, CLAVE_HORAS_CONFIG, CLAVE_TABLA, ESPEJOS, ETIQUETAS, MARCAS, RE_LISTA_PREVENTIVOS, RE_TABLERO_MES,
  claves, conservar, esObjeto, huella, idDe, leerJson, leerLocales, mesesEnBase } from './respaldo.js';
import { mealVacio, seed } from './seed.js';
import { canon, conMarcasDe, conRol, horaRol, rolDe, sinMarcas, sinRol } from './registros.js';
import { leerFinanzas } from '../domain/finanzas.js';
import { numero } from '../domain/saneo.js';
import { esTablero, juntarTableros } from '../domain/catalogo.js';
import { TIPO } from '../domain/pendientes.js';
import { esRegistro, juntarRegistros } from '../domain/preventivos.js';
import { regresarAvance } from './buzon.js';

const marcasDe = t => [t.board?.done || {}, t.board?.quitadas || {}];
const copia = x => JSON.parse(JSON.stringify(x));
const horaDe = fila => {
  const t = Array.isArray(fila) ? fila.slice(-2).find(x => typeof x === 'string' && x.startsWith('__cloudts:'))?.slice(10) : fila._cloudUpdatedAt;
  return Date.parse(t || '') || 0;
};
/** La misma fila con otro identificador. */
function conId(fila, id) {
  if (!Array.isArray(fila)) return { ...fila, _supabaseId: id };
  const hora = fila.find(x => typeof x === 'string' && x.startsWith('__cloudts:')) || '__cloudts:';
  return [...fila.filter(x => !(typeof x === 'string' && MARCAS.test(x))), '__cloudid:' + id, hora];
}

/** Con qué se reconoce el mismo registro cuando el identificador de la nube no coincide. '' = solo por contenido. */
function claveNatural(coleccion, f) {
  if (coleccion === 'machines') return String(f.id);
  if (coleccion === 'meal.employees') return String(f.nombre).trim().toUpperCase();
  if (coleccion === 'pmChecks' && f._syncKind === 'pmBoard') return 'tablero ' + f.month;
  if (['kanban', 'reminders', 'technicalNotes', 'dailyChecks', 'pmChecks'].includes(coleccion)) return f.id ? String(f.id) : '';
  return '';
}
/** Registros sin identificador de la nube (archivos muy viejos): folio o plan. */
function claveVieja(coleccion, f) {
  if (coleccion === 'workOrders') return JSON.stringify([f.id, f.date, f.machine, f.fault]);
  if (coleccion === 'pm') return JSON.stringify(f.slice(0, 3));
  return '';
}

const fechaDe = f => String((Array.isArray(f) ? f[0] : f.date || f.createdAt) || '').slice(0, 10);
const NUEVO_ARRIBA = ['events', 'workOrders', 'history', 'technicalNotes', 'dailyChecks', 'pmChecks', 'kanban'];

/** Compara sin lo que pone la app sola: marcas de sincronización, el número de cada persona (cada equipo lleva el suyo) y, en máquinas, contadores y capacidad (la fija el catálogo). */
function mismoContenido(coleccion, a, b) {
  const limpia = f => {
    if (Array.isArray(f)) return JSON.stringify(f.filter(x => !(typeof x === 'string' && MARCAS.test(x))));
    const quitar = ['_supabaseId', '_cloudId', '_cloudUpdatedAt', '_propio', ...(coleccion === 'meal.employees' ? ['id'] : []), ...(coleccion === 'machines' ? ['runtime', 'cycles', 'availability', 'powerKwh', 'lastPowerOutage', 'dailyTarget'] : [])];
    return JSON.stringify(Object.entries(coleccion === 'meal.employees' ? sinRol(f) : f).filter(([k]) => !quitar.includes(k)).sort(([x], [y]) => (x < y ? -1 : 1)));
  };
  return limpia(a) === limpia(b);
}

/**
 * Junta dos bases sin modificarlas. borrados: Set de identificadores borrados. codigos: máquinas del catálogo ya juntado.
 * Devuelve { db, resumen } con resumen[coleccion] = { nuevos, cambian, quedan, borrados }.
 */
function juntarBases(aqui, archivo, { borrados, codigos, conNube, ahora }) {
  const db = copia(aqui), resumen = {};
  const filasDe = (base, k) => { const v = k.startsWith('meal.') ? base.meal?.[k.slice(5)] : base[k]; return Array.isArray(v) ? v : []; };
  // Con la lista única, las máquinas salen de los cambios a la lista (catalogo) y no se juntan aparte.
  const unica = !!db.listaUnica && !!archivo.listaUnica;
  if (unica) resumen.machines = { nuevos: 0, cambian: 0, quedan: filasDe(db, 'machines').length, borrados: 0 };
  Object.keys(ETIQUETAS).filter(k => !['fotos', 'listas', unica ? 'machines' : 'catalogo'].includes(k)).forEach(k => {
    const filas = filasDe(db, k), entran = filasDe(archivo, k), n = { nuevos: 0, cambian: 0, quedan: 0, borrados: 0 };
    const libres = new Set(filas.keys()), parejas = new Map();
    // faltaId: solo son pareja si a uno de los dos le falta el identificador.
    const emparejar = (clave, faltaId) => {
      const donde = new Map(), sinId = new Map(), poner = (m, c, i) => { if (m.has(c)) m.get(c).push(i); else m.set(c, [i]); };
      libres.forEach(i => { const c = clave(filas[i]); if (!c) return; poner(donde, c, i); if (!idDe(filas[i])) poner(sinId, c, i); });
      entran.forEach((f, j) => {
        if (parejas.has(j)) return;
        const fila = (faltaId && idDe(f) ? sinId : donde).get(clave(f)) || [];
        while (fila.length && !libres.has(fila[0])) fila.shift();
        if (!fila.length) return;
        parejas.set(j, fila[0]); libres.delete(fila.shift());
      });
    };
    emparejar(idDe);
    emparejar(f => claveNatural(k, f));
    emparejar(f => claveVieja(k, f), true);
    emparejar(f => huella(k, f), true);

    // La semana de comidas es una sola cosa: si aquí ya hay una, no se mezclan días de otra.
    const cerrada = k === 'meal.semanaActual' && filas.length > 0;
    const nuevas = [];
    let cambiadas = 0;
    entran.forEach((f, j) => {
      const i = parejas.get(j);
      if (i === undefined) {
        if (borrados.has(idDe(f)) || (k === 'machines' && !codigos.has(String(f.id)))) n.borrados++;
        else if (!cerrada) nuevas.push(k === 'pmChecks' && esRegistro(f) ? { ...copia(f), _propio: 1 } : copia(f)); // lo trae este equipo
        return;
      }
      const mia = filas[i], igual = mismoContenido(k, mia, f);
      if (k === 'machines' && !conNube && idDe(f) && idDe(f) !== idDe(mia) && !horaDe(mia)) { // recién instalada, sin tocar
        filas[i] = { ...copia(f), dailyTarget: mia.dailyTarget };
        if (!igual) cambiadas++;
      } else if (k === 'pmChecks' && esTablero(f) && esTablero(mia) && (idDe(f) !== idDe(mia) || horaDe(f) > horaDe(mia))) {
        // El mismo mes en dos equipos: se suman las palomitas, menos las que se quitaron después. El mismo tablero más viejo no aporta nada.
        const junta = juntarTableros(copia(f), mia);
        if (canon(marcasDe(junta)) === canon(marcasDe(mia))) return;
        filas[i] = { ...junta, updatedAt: ahora, _cloudUpdatedAt: ahora };
        cambiadas++;
      } else if (k === 'pmChecks' && esRegistro(f) && esRegistro(mia)) {
        // De un preventivo queda la última revisión, sin importar cuál de los dos se guardó más tarde.
        const junta = juntarRegistros(sinMarcas(f), sinMarcas(mia));
        if (canon(junta) === canon(sinMarcas(mia))) return;
        filas[i] = conMarcasDe(junta, idDe(mia) || idDe(f), ahora, mia, f);
        cambiadas++;
      } else if (!igual && horaDe(f) > horaDe(mia)) {
        filas[i] = idDe(mia) ? conId(copia(f), idDe(mia)) : copia(f);
        if (TIPO[k] && (f.envio || 0) < (mia.envio || 0)) regresarAvance(db, f.envio || 0); // lo que las tablets le cambiaron después se vuelve a leer
        if (k === 'meal.employees' && f.id !== mia.id) { // su número aquí no cambia: el del archivo puede ser de otra persona
          filas[i].id = mia.id;
          if (idDe(f) === idDe(mia)) filas[i]._cloudUpdatedAt = ahora; // la nube tiene el otro número con esa misma hora
        }
        cambiadas++;
      } else if (!idDe(mia) && idDe(f)) {
        filas[i] = conId(mia, idDe(f)); // mismo registro sin identificador: toma el del archivo
      }
      if (k === 'meal.employees') {
        const suyo = (Date.parse(horaRol(f)) || 0) > (Date.parse(horaRol(mia)) || 0);
        if (suyo && filas[i] === mia && canon(rolDe(f)) !== canon(rolDe(mia))) cambiadas++;
        filas[i] = conRol(filas[i], suyo ? f : mia);
      }
    });
    n.nuevos = nuevas.length; n.cambian = cambiadas; n.quedan = filas.length - cambiadas;
    if (k !== 'catalogo' || filas.length + nuevas.length) resumen[k] = n;
    if (k === 'meal.employees') numerarPersonas(filas, nuevas, ahora);
    if (cerrada && parejas.size < entran.length) n.aparte = true;
    const juntas = NUEVO_ARRIBA.includes(k) ? intercalar(filas, nuevas) : [...filas, ...nuevas];
    if (!juntas.length && !filasDe(aqui, k).length) return;
    if (k.startsWith('meal.')) { if (!esObjeto(db.meal)) db.meal = mealVacio(); db.meal[k.slice(5)] = juntas; } else db[k] = juntas;
  });
  return { db, resumen };
}

/** Lo nuevo va por fecha entre lo del equipo (lo más reciente arriba), sin mover lo que ya estaba. */
function intercalar(filas, nuevas) {
  const pendientes = nuevas.map((f, i) => [fechaDe(f), i, f]).sort(([a, i], [b, j]) => (a === b ? i - j : a < b ? 1 : -1)), out = [];
  filas.forEach(f => {
    const fecha = fechaDe(f);
    while (pendientes.length && pendientes[0][0] > fecha) out.push(pendientes.shift()[2]);
    out.push(f);
  });
  return [...out, ...pendientes.map(([, , f]) => f)];
}

/** Dos personas distintas no pueden quedar con el mismo número: cambiar o quitar a una afectaría a la otra. */
function numerarPersonas(filas, nuevas, ahora) {
  const usados = new Set(filas.map(p => numero(p.id)));
  let siguiente = Math.max(19, ...filas.map(p => numero(p.id)), ...nuevas.map(p => numero(p.id))) + 1;
  nuevas.forEach(p => { if (usados.has(numero(p.id))) { p.id = siguiente++; p._cloudUpdatedAt = ahora; } usados.add(numero(p.id)); });
}

/** Ajustes sueltos: se queda lo del equipo, salvo que siga como de fábrica. Devuelve los nombres de lo que se toma del archivo. */
function juntarAjustes(db, archivo, horas, ahora) {
  const tomados = [], tomar = (nombre, clave, hacer) => { hacer(); delete horas[clave]; tomados.push(nombre); };
  const lista = x => JSON.stringify(x || []);
  if (archivo.keywords?.length && lista(archivo.keywords) !== lista(db.keywords) && (!db.keywords || lista(db.keywords) === lista(seed.keywords))) {
    tomar('palabras clave', 'config.keywords', () => { db.keywords = copia(archivo.keywords); });
  }
  const capturada = c => numero(c?.personasTotal) > 0 || numero(c?.horasSemanaPersona) > 0;
  if (capturada(archivo.crew) && !capturada(db.crew)) tomar('cuadrilla', 'config.crew', () => { db.crew = copia(archivo.crew); });
  if (Object.keys(archivo.cuenta || {}).length && !Object.keys(db.cuenta || {}).length) tomar('cómo se cuentan los paros', 'config.cuenta', () => { db.cuenta = copia(archivo.cuenta); });
  if (esObjeto(archivo.meal?.config)) {
    const fabrica = JSON.stringify(mealVacio().config);
    if (!db.meal?.config || JSON.stringify(db.meal.config) === fabrica) {
      if (JSON.stringify({ ...archivo.meal.config, nextId: mealVacio().config.nextId }) !== fabrica) tomar('rol de comidas', 'config.meal', () => { db.meal = { ...(db.meal || mealVacio()), config: copia(archivo.meal.config) }; });
    }
  }
  if (db.meal?.config) {
    const mayor = Math.max(19, ...(db.meal.employees || []).map(p => numero(p.id)));
    if (numero(db.meal.config.nextId) <= mayor) { db.meal.config.nextId = mayor + 1; horas['config.meal'] = ahora; }
  }
  return tomados;
}

/** Catálogo: lo de este equipo manda; si nunca se editó, mandan los datos del archivo. Lo quitado a propósito no regresa. */
function juntarCatalogo(editadoAqui, delArchivo, fabrica, codigosBorrados) {
  const aqui = editadoAqui || fabrica;
  if (!delArchivo) return { filas: aqui, nuevos: 0, cambian: 0, cambio: false };
  const clave = m => m.area + '\n' + m.code, codigos = new Set(aqui.map(m => m.code)), deFabrica = new Set(fabrica.map(m => m.code));
  const quitada = m => codigosBorrados.has(m.code) || (!!editadoAqui && deFabrica.has(m.code));
  // Una máquina que cambió de área se reconoce por su código, si solo hay una con ese código en cada lado.
  const suyas = new Map(delArchivo.map(m => [clave(m), m])), unicas = lista => new Map(lista.filter(m => lista.filter(x => x.code === m.code).length === 1).map(m => [m.code, m]));
  const unaAqui = unicas(aqui), unaAlla = unicas(delArchivo);
  let cambian = 0;
  const filas = editadoAqui ? aqui.slice() : aqui.map(m => {
    const s = suyas.get(clave(m)) || (unaAqui.has(m.code) ? unaAlla.get(m.code) : undefined);
    if (!s || (s.area === m.area && numero(s.dailyKg) === numero(m.dailyKg))) return m;
    cambian++;
    return s;
  });
  const faltan = delArchivo.filter(m => m.code && !codigos.has(m.code) && !quitada(m));
  return { filas: [...filas, ...faltan], nuevos: faltan.length, cambian, cambio: faltan.length + cambian > 0 };
}

/**
 * Plan para juntar: lista de escrituras [clave, valor|null] para aplicar con el mismo diario que la restauración, y lo que se enseña antes.
 * enNube: identificadores que la nube tiene como borrados. conNube: este equipo ya tiene lo de la nube (con sesión y recién sincronizado).
 * fabrica: catálogo con el que viene la app. cerrados: los tipos que esta cuenta no ve (conservar, en respaldo.js).
 */
export function planDeJuntar(almacen, dbActual, respaldo, { enNube = new Set(), conNube = false, fabrica = [], cerrados = [], ahora = new Date().toISOString() } = {}) {
  const aparte = conservar(respaldo, dbActual, cerrados);
  const locales = leerLocales(almacen, dbActual), suyos = respaldo.locales || {}, plan = new Map();
  const pendientes = leerJson(almacen.getItem(CLAVE_BORRADOS) || '[]', []);
  const borrados = new Set([...enNube, ...(Array.isArray(pendientes) ? pendientes : []).map(b => b?.id).filter(Boolean)]);
  const codigosBorrados = new Set((respaldo.db.machines || []).filter(m => borrados.has(idDe(m))).map(m => String(m.id)));
  const editado = leerJson(locales[CLAVE_CATALOGO] || 'null', null);
  const catalogo = juntarCatalogo(Array.isArray(editado) && editado.length ? editado : null, dbActual.listaUnica && respaldo.db.listaUnica ? null : leerJson(suyos[CLAVE_CATALOGO] || 'null', null), fabrica, codigosBorrados);
  const codigos = new Set([...catalogo.filas.map(m => String(m.code)), ...(dbActual.machines || []).map(m => String(m.id))]);

  const { db, resumen } = juntarBases(dbActual, respaldo.db, { borrados, codigos, conNube, ahora });
  Object.keys(respaldo.db).forEach(k => { if (db[k] === undefined && !['cuenta', 'buzon'].includes(k)) db[k] = copia(respaldo.db[k]); });
  const horas = leerJson(almacen.getItem(CLAVE_HORAS_CONFIG) || '{}', {});
  const ajustes = juntarAjustes(db, respaldo.db, horas, ahora);

  if (catalogo.cambio) plan.set(CLAVE_CATALOGO, JSON.stringify(catalogo.filas));
  if (catalogo.nuevos || catalogo.cambian) resumen.catalogo = { nuevos: catalogo.nuevos, cambian: catalogo.cambian, quedan: catalogo.filas.length - catalogo.nuevos - catalogo.cambian, borrados: 0 };
  const conDinero = texto => Object.entries(leerFinanzas(leerJson(texto || 'null', null)).campos).some(([k, v]) => k !== 'horasHombre' && v !== '');
  if (conDinero(suyos[CLAVE_FINANZAS]) && !conDinero(locales[CLAVE_FINANZAS])) {
    plan.set(CLAVE_FINANZAS, suyos[CLAVE_FINANZAS]);
    delete horas['config.finanzas'];
    ajustes.push('justificación de compras');
  }
  // Fotos: las de cada nota que aquí no tiene ninguna, si la nota está.
  const mias = leerJson(locales[CLAVE_FOTOS] || '{}', {}), fotos = leerJson(suyos[CLAVE_FOTOS] || '{}', {}), notas = new Set((db.technicalNotes || []).map(x => x.id));
  const faltan = Object.keys(esObjeto(fotos) ? fotos : {}).filter(id => notas.has(id) && !mias?.[id]?.length && fotos[id]?.length);
  const cuenta = (ids, de) => ids.reduce((a, id) => a + (de[id]?.length || 0), 0);
  if (faltan.length) plan.set(CLAVE_FOTOS, JSON.stringify({ ...mias, ...Object.fromEntries(faltan.map(id => [id, fotos[id]])) }));
  if (faltan.length) resumen.fotos = { nuevos: cuenta(faltan, fotos), cambian: 0, quedan: cuenta(Object.keys(mias), mias), borrados: 0 };
  // Listas del Dashboard por fecha: se suman; si una máquina está en las dos, manda la de aquí.
  const listas = { nuevos: 0, cambian: 0, quedan: Object.keys(locales).filter(k => RE_LISTA_PREVENTIVOS.test(k)).length, borrados: 0 }, meses = mesesEnBase(db);
  Object.keys(suyos).forEach(k => {
    const mes = k.match(RE_TABLERO_MES)?.[1];
    if (mes && !meses.has(mes) && !(k in locales)) plan.set(k, suyos[k]);
    if (!RE_LISTA_PREVENTIVOS.test(k)) return;
    const mia = leerJson(locales[k] || 'null', null), junta = JSON.stringify({ ...leerJson(suyos[k], {}), ...mia });
    if (!mia) listas.nuevos++;
    else if (junta === JSON.stringify(mia) || Object.keys(leerJson(suyos[k], {})).every(m => m in mia)) return;
    else { listas.cambian++; listas.quedan--; }
    plan.set(k, junta);
  });
  if (listas.nuevos || listas.cambian) resumen.listas = listas;

  plan.set(CLAVE_DB, JSON.stringify(db));
  plan.set(CLAVE_TABLA, null); // el archivo puede ser de antes de la limpieza: al recargar se vuelve a reconocer registro por registro
  // Copias que la app vuelve a escribir sola: si quedaran, al abrir se mezclarían versiones anteriores.
  ESPEJOS.forEach(k => plan.set(k, null));
  claves(almacen).forEach(k => { if (RE_TABLERO_MES.test(k) && !(k in locales) && !plan.has(k)) plan.set(k, null); });
  if (JSON.stringify(horas) !== (almacen.getItem(CLAVE_HORAS_CONFIG) ?? '{}')) plan.set(CLAVE_HORAS_CONFIG, JSON.stringify(horas));
  aparte.forEach(k => delete resumen[k]);
  const suma = campo => Object.values(resumen).reduce((a, n) => a + n[campo], 0);
  return { plan: [...plan], resumen, ajustes, nuevos: suma('nuevos'), cambian: suma('cambian'), borrados: suma('borrados') };
}
