/**
 * Limpieza de duplicados de la nube. Puro: recibe las filas de la tabla vieja y calcula; no escribe nada (tests/etapa3-unit.mjs).
 *
 * Se junta solo lo seguro: la misma máquina de la lista, la misma persona (nombre completo igual), el mismo ajuste, el tablero del mismo
 * mes y el mismo preventivo. Lo demás se pregunta. Cada fila nueva dice de cuáles viejas salió (de_antes) y la tabla vieja no se toca.
 */
import { MACHINE_DB, SIN_PRECISAR, armarLista, filaDeLista, idPropia, juntarTableros, kgDe, maquinaActual, marcasActuales } from '../domain/catalogo.js';
import { esRegistro } from '../domain/preventivos.js';
import { numero } from '../domain/saneo.js';
import { armarParos, paroDeRenglon } from '../domain/paros.js';
import { clavePersona, idFijo, idPersona } from '../domain/uuid.js';
import { parosPorMes } from './conversion.js';
import { AJUSTES, canon, conMarcas, idAjuste, idDe, idRol, leerFilaNube } from './registros.js';
import { ETIQUETAS } from './respaldo.js';

const ms = t => Date.parse(t || '') || 0;
const NOMBRES = { ...ETIQUETAS, catalogo: 'Cambios a la lista de máquinas', 'config.keywords': 'Palabras clave', 'config.crew': 'Cuadrilla', 'config.meal': 'Ajustes del rol de comidas', 'meal.rol': 'Rol de comidas por persona', 'config.cuenta': 'Cómo se cuentan los paros', 'config.finanzas': 'Justificación de compras' };
export const nombreDe = coleccion => NOMBRES[coleccion] || coleccion;

const agrupar = (lista, clave) => { const m = new Map(); lista.forEach(x => { const k = clave(x); if (k === null) return; if (m.has(k)) m.get(k).push(x); else m.set(k, [x]); }); return [...m.values()]; };
const reciente = grupo => grupo.reduce((a, b) => (ms(b.updatedAt) > ms(a.updatedAt) || (ms(b.updatedAt) === ms(a.updatedAt) && canon(b.record) > canon(a.record)) ? b : a));
const texto = s => String(s ?? '').trim().toUpperCase().replace(/\s+/g, ' ');
/** Paros que suman, como filas guardadas: sin los que alguien ya juntó en la app. lista: [{ id, record }]. */
const queCuentan = lista => armarParos({ events: lista.filter(r => r.collection === 'events').map(r => conMarcas(r.record, r.id, '')) }).paros.map(p => p.evento);
const claveDuda = grupo => grupo.map(r => r.id).sort().join('+');

/** Nombres que podrían ser la misma persona: uno contiene todas las palabras del otro, o solo cambia una letra. */
function parecidos(a, b) {
  const x = clavePersona(a).split(' '), y = clavePersona(b).split(' '), [corto, largo] = x.length <= y.length ? [x, y] : [y, x];
  if (corto.length > 1 && corto.every(p => largo.includes(p))) return true;
  const s = x.join(' '), t = y.join(' ');
  if (Math.abs(s.length - t.length) > 1 || s === t) return false;
  let i = 0, j = 0, faltas = 0;
  while (i < s.length && j < t.length) {
    if (s[i] === t[j]) { i++; j++; continue; }
    if (++faltas > 1) return false;
    if (s.length > t.length) i++; else if (s.length < t.length) j++; else { i++; j++; }
  }
  return faltas + (s.length - i) + (t.length - j) <= 1;
}

/**
 * decisiones: { [clave de la duda]: respuesta }. Devuelve:
 *  filas       lo que iría a la tabla nueva: [{ id, collection, record, updatedAt, de_antes }]
 *  crudas      filas que la app no reconoce; se copian igual
 *  marcas      preventivos, tareas y recordatorios borrados: su marca se copia igual, para que lo que mandó una tablet no los regrese
 *  dudas       [{ clave, tipo, titulo, detalle: [texto], opciones: [[valor, texto]], respuesta, sugerida }]; respuesta null = falta decidir
 *  avisos      [texto] para enseñar, sin nada que decidir
 *  conteo      [{ coleccion, antes, despues }]; borrados, las marcas de borrado que no pasan
 *  horas       [{ mes, antes, despues, juntadas }] en minutos
 */
export function ensayar(filas, decisiones = {}) {
  const todos = [], crudas = [], marcas = [], dudas = [], avisos = [];
  let borrados = 0;
  filas.forEach(f => { const r = leerFilaNube(f); if (!r || (!r.deleted && !(r.collection in NOMBRES))) crudas.push(f); else if (r.deleted && ['pmChecks', 'kanban', 'reminders'].includes(r.collection)) marcas.push(f); else if (r.deleted) borrados++; else if (r.record) todos.push(r); });
  const de = k => todos.filter(r => r.collection === k), out = [];
  const pasar = (r, grupo = [r], cambios = {}) => { const fila = { id: r.id, collection: r.collection, record: r.record, updatedAt: r.updatedAt, de_antes: [...new Set(grupo.map(x => x.id))], ...cambios }; out.push(fila); return fila; };
  const preguntar = (tipo, grupo, titulo, detalle, opciones, sugerida = null) => {
    const clave = tipo + ':' + claveDuda(grupo), dada = decisiones[clave], respuesta = opciones.some(([v]) => v === dada) ? dada : null;
    dudas.push({ clave, tipo, titulo, detalle, opciones, sugerida, respuesta });
    return respuesta;
  };

  limpiarMaquinas();
  limpiarPersonas();
  // Ajustes: queda el más reciente, siempre con el mismo identificador.
  [...Object.keys(AJUSTES), 'config.finanzas'].forEach(k => { const g = de(k); if (g.length) pasar(reciente(g), g, { id: idAjuste(k) }); });
  limpiarTableros();
  const quitados = limpiarParos();
  // Lo demás pasa igual, con su identificador.
  const listos = new Set(['machines', 'catalogo', 'meal.employees', 'meal.rol', 'config.keywords', 'config.crew', 'config.meal', 'config.cuenta', 'config.finanzas', 'pmChecks', 'events', 'workOrders', 'history']);
  todos.filter(r => !listos.has(r.collection)).forEach(r => pasar(r));

  const min = parosPorMes(queCuentan(todos), () => true), minDespues = parosPorMes(queCuentan(out), () => true);
  // Lo de comidas que sigue dentro de una persona cuenta como su fila aparte.
  const aparte = new Set(de('meal.rol').map(r => r.id)), contar = (lista, k) => lista.filter(r => r.collection === k || (k === 'meal.rol' && r.rol && !aparte.has(idRol(r.id)))).length, colecciones = Object.keys(NOMBRES).filter(k => contar(todos, k) || contar(out, k));
  return {
    filas: out, crudas, marcas, dudas, avisos, borrados,
    faltan: dudas.filter(d => d.respuesta === null).length,
    conteo: colecciones.map(k => ({ coleccion: k, antes: contar(todos, k), despues: contar(out, k) })),
    horas: Object.keys(min).sort().map(mes => ({ mes, antes: min[mes].total, despues: minDespues[mes]?.total || 0, juntadas: quitados[mes] || 0 })),
  };

  function limpiarMaquinas() {
    const filasLista = de('catalogo'), cambios = new Map(filasLista.map(r => [r.record.id, r]));
    const porNombre = new Map(agrupar(de('machines'), r => texto(maquinaActual(r.record.id))).map(g => [texto(maquinaActual(g[0].record.id)), g])), usadas = new Set();
    armarLista(filasLista.map(r => r.record)).forEach(m => {
      const nombre = texto(m.code), g = porNombre.get(nombre) || (m.tipo === 'flejadora' ? porNombre.get(texto(SIN_PRECISAR)) : null) || [];
      usadas.add(m.tipo === 'flejadora' && !porNombre.has(nombre) ? texto(SIN_PRECISAR) : nombre);
      let kg = m.dailyKg;
      // Kg distintos entre equipos. El 0 de las versiones anteriores era «sin capturar». Si una persona ya los puso en la lista (la fila trae hora), eso manda.
      const distintos = [...new Set(g.map(r => kgDe(r.record.dailyTarget)).filter(n => n))].filter(n => n !== kg);
      if (distintos.length && !ms(cambios.get(m.id)?.updatedAt)) {
        const opciones = [...new Set([kg, ...distintos])].map(n => [String(n), n === null ? 'Sin dato' : n.toLocaleString('es-MX') + ' kg por día' + (n === kg ? ' (el de la lista)' : '')]);
        const r = preguntar('kg', g, m.code + ': ¿cuántos kg por día?', ['En la nube hay equipos con valores distintos.'], opciones);
        if (r !== null && r !== String(kg)) { kg = r === 'null' ? null : Number(r); cambiarLista({ ...m, dailyKg: kg }); }
      }
      pasar({ id: idFijo('maquina', m.id), collection: 'machines', record: { id: m.code, name: m.code, area: m.area, lista: m.id, dailyTarget: kg, status: 'Operando' }, updatedAt: g.length ? reciente(g).updatedAt : '' }, g);
    });
    // Nombres que no están en la lista: alguien los agregó en su equipo con una versión que no los compartía.
    const quitadas = new Set(filasLista.filter(r => r.record.baja).map(r => texto(r.record.code)));
    porNombre.forEach((g, nombre) => {
      if (usadas.has(nombre) || quitadas.has(nombre) || nombre === texto(SIN_PRECISAR)) return;
      const code = String(g[0].record.id), kgs = g.map(r => kgDe(r.record.dailyTarget)).filter(n => n);
      const paros = de('events').filter(r => texto(r.record.machine) === nombre).length;
      const r = preguntar('maquina', g, code + ' no está en la lista de máquinas', [paros ? paros + ' paro(s) en la nube.' : 'Sin paros en la nube.', 'Si es una máquina de la planta, di de qué área. Si es un nombre mal escrito, no la agregues: sus paros se quedan y se cuentan como «Fuera de lista».'],
        [...[...new Set(MACHINE_DB.map(m => m.area))].map(a => [a, 'Agregar en ' + (a.length === 3 ? a.toUpperCase() : a)]), ['no', 'No agregar']]);
      if (r !== null && r !== 'no') {
        cambiarLista({ id: idPropia(code), area: r, code, dailyKg: kgs[0] ?? null });
        pasar({ id: idFijo('maquina', idPropia(code)), collection: 'machines', record: { id: code, name: code, area: r, lista: idPropia(code), dailyTarget: kgs[0] ?? null, status: 'Operando' }, updatedAt: reciente(g).updatedAt }, g);
      }
    });
    filasLista.forEach(r => { if (!out.some(x => x.collection === 'catalogo' && x.record.id === r.record.id)) pasar(r, agrupar(filasLista, x => x.record.id).find(g => g.includes(r)), { id: idFijo('lista', r.record.id) }); });
  }

  function cambiarLista(m) {
    const { _supabaseId, ...record } = filaDeLista(m);
    out.push({ id: _supabaseId, collection: 'catalogo', record, updatedAt: new Date(ms(todos.reduce((a, r) => (ms(r.updatedAt) > ms(a) ? r.updatedAt : a), '')) || 0).toISOString(), de_antes: [] });
  }

  function limpiarPersonas() {
    const grupos = agrupar(de('meal.employees'), r => clavePersona(r.record.nombre) || r.id), usados = new Set(), filasNuevas = [];
    grupos.sort((a, b) => numero(reciente(a).record.id) - numero(reciente(b).record.id)).forEach(g => {
      const r = reciente(g), distintos = new Set(g.map(x => canon({ ...x.record, id: 0 })));
      if (distintos.size > 1) avisos.push('Persona ' + r.record.nombre + ': estaba ' + g.length + ' veces con datos distintos. Queda lo que se editó más tarde.');
      const fila = pasar(r, g, { id: clavePersona(r.record.nombre) ? idPersona(r.record.nombre) : r.id, record: { ...r.record } });
      filasNuevas.push(fila);
      // Lo suyo de comidas va con ella; el de alguien que ya no está no pasa.
      const suyos = new Set(g.map(x => idRol(x.id))), roles = de('meal.rol').filter(x => suyos.has(x.id)), dentro = g.filter(x => x.rol).map(x => ({ ...x, record: x.rol }));
      if (roles.length + dentro.length) pasar(reciente(roles.length ? roles : dentro), roles, { id: idRol(fila.id), collection: 'meal.rol' });
    });
    // Cada persona con su propio número: si dos lo comparten, cambiar o quitar a una afectaría a la otra.
    let siguiente = Math.max(19, ...filasNuevas.map(f => numero(f.record.id))) + 1;
    filasNuevas.forEach(f => { if (!numero(f.record.id) || usados.has(numero(f.record.id))) f.record.id = siguiente++; usados.add(numero(f.record.id)); });
    const ajuste = de('config.meal');
    if (ajuste.length && numero(reciente(ajuste).record?.nextId) < siguiente) ajuste.forEach(r => { r.record = { ...r.record, nextId: siguiente }; });
    for (let i = 0; i < filasNuevas.length; i++) for (let j = i + 1; j < filasNuevas.length; j++) {
      const a = filasNuevas[i].record.nombre, b = filasNuevas[j].record.nombre;
      if (parecidos(a, b)) avisos.push('Nombres parecidos, no se juntan: ' + a + ' y ' + b + '. Si es la misma persona, quita a una en Equipo de mantenimiento.');
    }
  }

  function limpiarTableros() {
    const checks = de('pmChecks'), tableros = checks.filter(r => r.record._syncKind === 'pmBoard');
    agrupar(tableros, r => r.record.month).forEach(g => {
      const done = {}, r = reciente(g), quitadas = g.map(x => x.record).reduce(juntarTableros).board?.quitadas, siguen = { board: { quitadas } };
      g.forEach(x => Object.entries(marcasActuales(juntarTableros(siguen, x.record).board.done)).forEach(([k, v]) => {
        const ya = done[k];
        if (!ya) { done[k] = v; return; }
        if (ya.d !== v.d) avisos.push('Tablero de ' + r.record.month + ', ' + k.slice(k.indexOf(':') + 1) + ': marcada el ' + [ya.d, v.d].sort().join(' y el ') + '. Queda la primera fecha.');
        if (String(v.d) < String(ya.d)) done[k] = v;
      }));
      pasar(r, g, { record: { ...r.record, board: { ...r.record.board, v: 1, month: r.record.month, done, ...(quitadas ? { quitadas } : {}) } } });
    });
    // Preventivo repetido: misma máquina, día, técnico y respuestas. Uno con registro propio solo es el mismo si tiene el mismo identificador: dos folios del mismo día son dos.
    agrupar(checks.filter(r => r.record._syncKind !== 'pmBoard'), r => { const c = r.record; return esRegistro(c) ? c.id : canon([c.machine, c.date, clavePersona(c.technician), c.checks, c.measures || [], c.tests || [], c.notes || '']); })
      .forEach(g => pasar(reciente(g), g));
  }

  /**
   * Paros, con la orden y el renglón del historial de cada uno: los que llevan su clave o, en lo de antes, los que se crearon junto con él.
   * Lo que alguien ya juntó o separó en la app no se vuelve a preguntar. Devuelve los minutos juntados por mes.
   */
  function limpiarParos() {
    const ordenes = de('workOrders'), historial = de('history'), eventos = de('events'), quitados = {}, fuera = new Map(); // fuera: id que se junta -> fila que queda
    const importada = r => /^OT-(IMP|MEN)-/.test(String(r.record.id));
    const acompana = {
      workOrders: (r, e) => r.record.date === e.date && r.record.machine === e.machine && texto(r.record.fault) === texto(e.desc) && Math.abs(numero(r.record.downtime) * 60 - numero(e.minutes)) < 0.01,
      history: (r, e) => r.record[0] === e.date && r.record[2] === e.machine && texto(r.record[3]) === texto(e.desc),
    };
    const claveDe = r => r.record.paro || r.id, ligada = { workOrders: r => r.record.paro || '', history: r => paroDeRenglon(r.record) }, usadas = new Set(), claves = new Map(), ligas = new Map(); // claves: la del que se junta -> la del que queda. ligas: orden o renglón -> el paro al que pasa
    const pareja = (k, lista, e) => {
      const r = lista.find(x => !usadas.has(x.id) && ligada[k](x) === claveDe(e)) || lista.find(x => !usadas.has(x.id) && !ligada[k](x) && acompana[k](x, e.record));
      if (r) usadas.add(r.id);
      return r;
    };
    const juntar = g => {
      // Queda el que trae kg; si no, el más antiguo. Los kg se conservan vengan de donde vengan.
      const orden = [...g].sort((a, b) => Number(numero(b.record.kgTarget) > 0) - Number(numero(a.record.kgTarget) > 0) || ms(a.updatedAt) - ms(b.updatedAt) || (a.id < b.id ? -1 : 1)), queda = orden[0];
      const suyas = { workOrders: pareja('workOrders', ordenes, queda), history: pareja('history', historial, queda) };
      Object.values(suyas).forEach(r => { if (r) ligas.set(r.id, claveDe(queda)); });
      orden.slice(1).forEach(x => {
        fuera.set(x.id, queda); claves.set(claveDe(x), claveDe(queda));
        const mes = Object.keys(parosPorMes([x.record], () => true))[0];
        quitados[mes] = (quitados[mes] || 0) + numero(x.record.minutes);
        [['workOrders', ordenes], ['history', historial]].forEach(([k, lista]) => { 
          const r = pareja(k, lista, x);
          if (!r) return;
          // Una orden hecha a mano se queda con su folio, ligada al paro que queda; la que escribió una importación se junta.
          if (suyas[k] && (k === 'history' || importada(r))) fuera.set(r.id, suyas[k]); else { ligas.set(r.id, claveDe(queda)); suyas[k] ||= r; }
        });
      });
    };
    const linea = r => { const e = r.record; return [e.date, e.machine, e.start ? e.start + (e.end ? ' a ' + e.end : '') : 'sin hora', numero(e.minutes) + ' min', e.desc].filter(Boolean).join(' · '); };
    const suman = new Set(queCuentan(eventos).map(idDe));
    agrupar(eventos.filter(r => suman.has(r.id)), r => { const e = r.record; return canon(e.start ? [e.date, e.machine, texto(e.start), numero(e.minutes)] : ['', e.date, e.machine, numero(e.minutes), texto(e.desc)]); }).map(g => { const unicos = g.filter(r => r.record.unico); return g.filter(r => !unicos.slice(1).includes(r)); }).filter(g => g.length > 1).forEach(g => {
      const e = g[0].record, iguales = agrupar(g, r => texto(r.record.desc));
      const opciones = [['junta', 'Es el mismo paro: dejar 1'], ['separa', 'Son ' + g.length + ' paros distintos: dejar todos']];
      const tipo = !e.start ? 'paro-sin-hora' : iguales.length > 1 ? 'paro-texto' : 'paro-igual';
      const titulo = e.machine + ', ' + e.date + ': ' + { 'paro-igual': 'el mismo paro está ' + g.length + ' veces', 'paro-texto': g.length + ' paros a la misma hora con texto distinto', 'paro-sin-hora': g.length + ' paros iguales sin hora de inicio' }[tipo];
      if (preguntar(tipo, g, titulo, g.map(linea), opciones, tipo === 'paro-igual' ? 'junta' : null) === 'junta') juntar(g);
    });
    const salieron = new Map();
    fuera.forEach((queda, id) => salieron.set(queda.id, [...(salieron.get(queda.id) || []), id]));
    // Lo que apuntaba a un paro que se juntó apunta al que queda.
    const apuntar = r => {
      const a = r.record, otra = c => claves.get(c) || c;
      if (r.collection === 'history') { const c = ligas.get(r.id) || claves.get(paroDeRenglon(a)); return c && c !== paroDeRenglon(a) ? { record: [...Array.from({ length: 6 }, (_, i) => a[i] ?? ''), 'paro:' + c] } : {}; }
      if (ligas.has(r.id)) return { record: { ...a, paro: ligas.get(r.id), ...(claves.has(a.repetidoDe) ? { repetidoDe: otra(a.repetidoDe) } : {}) } };
      const cambian = ['repetidoDe', ...(r.collection === 'workOrders' ? ['paro'] : [])].filter(k => claves.has(a[k]));
      return cambian.length ? { record: { ...a, ...Object.fromEntries(cambian.map(k => [k, otra(a[k])])) } } : {};
    };
    [...eventos, ...ordenes, ...historial].filter(r => !fuera.has(r.id)).forEach(r => pasar(r, [r, ...(salieron.get(r.id) || []).map(id => ({ id }))], apuntar(r)));
    return quitados;
  }
}

/** Renglones del reporte del ensayo, para bajarlo como archivo. */
export function reporteDeEnsayo(r, fecha) {
  const h = min => (min / 60).toFixed(2), filas = [['Ensayo de limpieza', fecha], ['No se cambió nada en la nube.'], [], ['Registros', 'Hay', 'Quedan', 'Se juntan']];
  r.conteo.forEach(c => filas.push([nombreDe(c.coleccion), c.antes, c.despues, Math.max(0, c.antes - c.despues)]));
  filas.push(['Marcas de borrado que no pasan', r.borrados], ['Filas que la app no reconoce (se copian igual)', r.crudas.length], [], ['Horas de paro', 'Hay', 'Quedan', 'De paros repetidos']);
  r.horas.forEach(m => filas.push([m.mes, h(m.antes), h(m.despues), h(m.juntadas)]));
  filas.push([], ['Dudosos', r.dudas.length, 'Sin decidir', r.faltan]);
  r.dudas.forEach(d => filas.push([d.titulo, d.opciones.find(([v]) => v === d.respuesta)?.[1] || 'Sin decidir', ...d.detalle]));
  filas.push([], ['Avisos', r.avisos.length], ...r.avisos.map(a => [a]));
  return filas;
}

/** Compara lo que se quiso pasar con lo que la tabla nueva devolvió. Devuelve [] si todo coincide, o los renglones que no. */
export function comprobar(r, leidas) {
  const malos = [], llegaron = new Map(leidas.map(f => [f.id, f]));
  const buenas = leidas.map(leerFilaNube).filter(x => x && !x.deleted);
  r.conteo.forEach(c => { const n = buenas.filter(x => x.collection === c.coleccion).length; if (n !== c.despues) malos.push(nombreDe(c.coleccion) + ': ' + n + ' de ' + c.despues); });
  const horas = parosPorMes(queCuentan(buenas), () => true);
  r.horas.forEach(m => { const n = horas[m.mes]?.total || 0; if (Math.abs(n - m.despues) > 0.01) malos.push('Horas de ' + m.mes + ': ' + (n / 60).toFixed(2) + ' de ' + (m.despues / 60).toFixed(2)); });
  const faltan = [...r.filas, ...r.crudas, ...r.marcas].filter(f => !llegaron.has(f.id)).length, distintas = r.filas.filter(f => { const x = llegaron.get(f.id); return x && canon(leerFilaNube(x)?.record) !== canon(f.record); }).length;
  if (faltan) malos.push(faltan + ' registro(s) no llegaron');
  if (distintas) malos.push(distintas + ' registro(s) llegaron distintos');
  if (r.horas.some(m => Math.abs(m.antes - m.despues - m.juntadas) > 0.01)) malos.push('Las horas que faltan no son las de los paros juntados');
  return malos;
}
