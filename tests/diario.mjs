// Restauración con cierres de golpe en cada paso, también cuando localStorage llegó al disco más tarde que IndexedDB.
import { build } from 'esbuild';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const out = join(await mkdtemp(join(tmpdir(), 'chiaplast-diario-')), 'diario.mjs');
await build({ entryPoints: [resolve('src/data/diario.js')], bundle: true, format: 'esm', outfile: out, logLevel: 'silent' });
const { CLAVE_EN_CURSO, CLAVE_MARCA, aplicarConDiario, recuperar, leerCopiaPrevia } = await import(out);

let passed = 0;
const test = async (name, fn) => { const detalle = await fn(); passed++; console.log('ok   ' + name + (detalle ? ' · ' + detalle : '')); };

/** Guarda la historia de lo que se ha escrito en cada almacén, para poder "apagar" en cualquier punto. */
class Equipo {
  constructor(disco = {}, idb = {}) {
    const e = this;
    e.ls = new Map(Object.entries(disco)); e.idb = structuredClone(idb);
    e.lsVersiones = [Object.fromEntries(e.ls)]; e.linea = [{ ls: 0, idb: structuredClone(e.idb) }];
    const anotar = () => { e.lsVersiones.push(Object.fromEntries(e.ls)); e.linea.push({ ls: e.lsVersiones.length - 1, idb: structuredClone(e.idb) }); };
    e.almacen = {
      getItem: k => (e.ls.has(k) ? e.ls.get(k) : null),
      setItem: (k, v) => {
        const usado = [...e.ls].reduce((a, [x, y]) => a + (x === k ? 0 : x.length + y.length), 0);
        if (usado + k.length + v.length > (e.tope ?? Infinity)) throw Object.assign(new Error('lleno'), { name: 'QuotaExceededError' });
        e.ls.set(k, String(v)); anotar();
      },
      removeItem: k => { if (e.ls.delete(k)) anotar(); },
    };
    e.base = {
      async cambiar(ids, hacer) {
        await null;
        const valores = ids.map(id => structuredClone(e.idb[id]));
        const cambios = hacer?.(valores) || [];
        if (cambios.length && e.fallaBase?.(cambios)) throw new Error('IndexedDB falló');
        cambios.forEach(([id, v]) => { if (v === null) delete e.idb[id]; else e.idb[id] = structuredClone(v); });
        if (cambios.length) e.linea.push({ ls: e.lsVersiones.length - 1, idb: structuredClone(e.idb) });
        await null;
        return valores;
      },
    };
  }
  /** Todos los estados que podrían quedar en el disco si se va la luz: IndexedDB en t y localStorage en t o en cualquier momento anterior. */
  apagones() {
    const vistos = new Map();
    this.linea.forEach(({ ls, idb }) => { for (let j = 0; j <= ls; j++) { const x = { ls: this.lsVersiones[j], idb, j }; vistos.set(JSON.stringify([x.ls, x.idb]), x); } });
    return [...vistos.values()];
  }
}

const DATOS = ['db', 'catalogo', 'fotos', 'espejo'];
const datosDe = ls => JSON.stringify(DATOS.map(k => ls[k] ?? null));
const INICIO = { db: 'base de hace rato', catalogo: 'catalogo A', espejo: 'copia', sesion: 'token' };
const plan1 = [['db', 'base del archivo'], ['catalogo', null], ['fotos', 'fotos del archivo'], ['espejo', null]];
const plan2 = [['db', 'otra base mucho más larga del segundo archivo'], ['catalogo', 'catalogo B'], ['fotos', 'f2'], ['espejo', null]];
const restaurar = async (e, plan, ahora = 1000, extra = {}) => {
  e.almacen.setItem(CLAVE_EN_CURSO, '1');
  await aplicarConDiario({ almacen: e.almacen, base: e.base, plan, copia: 'copia de ' + ahora, ahora, ...extra });
};
const abrir = async (x, ahora = 5000) => { const e = new Equipo(x.ls, x.idb); e.resultado = await recuperar(e.almacen, e.base, { ahora }); return e; };

async function revisar(e, validos, final, profundidad) {
  let n = 0;
  for (const x of e.apagones()) {
    const r = await abrir(x);
    n++;
    const queda = datosDe(Object.fromEntries(r.ls));
    assert.ok(validos.has(queda), 'mezcla: ' + queda + ' desde ' + JSON.stringify(x));
    if (x.idb.diario?.estado === 'aplicado' && final(x.idb)) assert.equal(queda, final(x.idb), 'una restauración terminada se perdió');
    assert.equal(r.ls.get(CLAVE_EN_CURSO), undefined);
    assert.equal(r.ls.get('sesion'), 'token');
    // Abrir otra vez no cambia nada más.
    const otra = await abrir({ ls: Object.fromEntries(r.ls), idb: r.idb }, 6000);
    assert.equal(datosDe(Object.fromEntries(otra.ls)), queda);
    if (profundidad > 1) n += await revisar(r, validos, final, profundidad - 1);
  }
  return n;
}

const listaDespues = (inicio, plan) => { const ls = { ...inicio }; plan.forEach(([k, v]) => { if (v === null) delete ls[k]; else ls[k] = v; }); return ls; };

await test('se va la luz en cada paso, hasta tres veces seguidas: queda todo lo de antes o todo lo nuevo', async () => {
  const e = new Equipo(INICIO);
  e.almacen.setItem('db', 'base de ahora'); // un guardado reciente que quizá no llegó al disco
  await restaurar(e, plan1);
  const nuevo = datosDe(listaDespues(INICIO, plan1));
  const validos = new Set([datosDe(INICIO), datosDe({ ...INICIO, db: 'base de ahora' }), nuevo]);
  assert.equal(datosDe(Object.fromEntries(e.ls)), nuevo);
  return await revisar(e, validos, () => nuevo, 3) + ' apagones';
});

await test('dos restauraciones en menos de un minuto', async () => {
  const e = new Equipo(INICIO);
  await restaurar(e, plan1, 1000);
  const n1 = listaDespues(INICIO, plan1), n2 = listaDespues(n1, plan2);
  assert.equal(await recuperar(e.almacen, e.base, { ahora: 1500 }), 'nada');
  await restaurar(e, plan2, 2000);
  assert.equal(await leerCopiaPrevia(e.base), 'copia de 2000');
  const validos = new Set([INICIO, n1, n2].map(datosDe));
  return await revisar(e, validos, idb => datosDe(idb.diario.fecha === 1000 ? n1 : n2), 2) + ' apagones';
});

await test('sin espacio o con IndexedDB fallando: regresa solo y todo queda igual', async () => {
  const usado = Object.entries(INICIO).reduce((a, [k, v]) => a + k.length + v.length, 0);
  let n = 0;
  for (let tope = usado + 20; tope < usado + 120; tope += 3) {
    const e = new Equipo(INICIO); e.tope = tope;
    let error = null;
    try { await restaurar(e, plan2); } catch (x) { error = x; e.ls.delete(CLAVE_EN_CURSO); }
    // Si ni la marca cupo, se corrige al volver a abrir con más lugar.
    if (error?.pendiente) { e.ls.set(CLAVE_EN_CURSO, '1'); e.tope = Infinity; await recuperar(e.almacen, e.base); }
    assert.equal(datosDe(Object.fromEntries(e.ls)), datosDe(error ? INICIO : listaDespues(INICIO, plan2)), 'tope ' + tope);
    if (error) n++;
  }
  assert.ok(n > 3);
  for (const estado of ['aplicando', 'aplicado']) {
    const e = new Equipo(INICIO); e.fallaBase = c => c.some(([, v]) => v?.estado === estado);
    await assert.rejects(restaurar(e, plan2), x => !!x.sinDiario === (estado === 'aplicando'));
    assert.equal(datosDe(Object.fromEntries(e.ls)), datosDe(INICIO), estado);
  }
});

await test('la base que casi llena el espacio también se restaura', async () => {
  const grande = 'x'.repeat(4_900_000), e = new Equipo({ ...INICIO, db: grande }); e.tope = 5_242_880;
  await restaurar(e, [['db', 'y' + grande], ['espejo', null]]);
  assert.equal(e.ls.get('db').length, 4_900_001);
});

await test('si algo cambia entre la copia y la escritura, no se toca nada', async () => {
  const e = new Equipo(INICIO);
  await assert.rejects(restaurar(e, plan1, 1000, { igual: () => false }), x => x.cambio === true);
  const f = new Equipo(INICIO), cambiar = f.base.cambiar;
  f.base.cambiar = async (...a) => { f.ls.set('db', 'capturado mientras tanto'); return cambiar(...a); };
  await assert.rejects(restaurar(f, plan1), x => x.cambio === true);
  assert.equal(f.ls.get('db'), 'capturado mientras tanto');
  assert.deepEqual([e.idb, f.idb], [{}, {}]);
});

await test('el diario se borra después de un día y nunca mientras otra restauración está en curso', async () => {
  const e = new Equipo(INICIO);
  await restaurar(e, plan1, 1000);
  await recuperar(e.almacen, e.base, { ahora: 1000 + 3600e3 });
  assert.equal(e.idb.diario.estado, 'aplicado');
  await recuperar(e.almacen, e.base, { ahora: 1000 + 25 * 3600e3 });
  assert.equal(e.idb.diario, undefined);
  assert.equal(e.idb.copia_previa, 'copia de 1000');
  assert.ok(e.ls.get(CLAVE_MARCA));
});

await test('si se trabajó sin poder leer el diario, lo trabajado manda', async () => {
  const e = new Equipo({ ...INICIO, db: 'un día de trabajo', SL_RESTAURACION_SIN_REVISAR: '1' }, { diario: { numero: 'n', estado: 'aplicado', fecha: 1 }, diario_datos: { antes: [], despues: plan1 } });
  assert.equal(await recuperar(e.almacen, e.base), 'nada');
  assert.equal(e.ls.get('db'), 'un día de trabajo');
  assert.equal(e.idb.diario, undefined);
});

console.log(`\n${passed} pruebas del diario OK`);
