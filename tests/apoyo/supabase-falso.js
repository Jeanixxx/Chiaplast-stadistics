// Sustituye a @supabase/supabase-js en las pruebas: la "nube" vive en el proceso de la prueba (tests/etapa1.mjs).
// Nunca se conecta a ningún servicio.
// La tabla nueva solo existe si la página expone window.nubeNueva (tests/apoyo/navegador.mjs); si no, responde como la API real.
// Lo mismo el buzón y la lista de tablets (supabase/etapa-6): solo existen si la página expone window.nubeTablets.
const NUEVA = 'chiaplast_registros', DE_TABLETS = ['chiaplast_tablet_envios', 'chiaplast_tablets'];
const noExiste = tabla => ((tabla === NUEVA && !window.nubeNueva) || (DE_TABLETS.includes(tabla) && !window.nubeTablets) ? { code: 'PGRST205', message: "Could not find the table 'public." + tabla + "' in the schema cache" } : null);

/** Se arma encadenando y se ejecuta al esperarla, como la real. El tope de filas por respuesta lo pone la nube de la prueba. */
function consulta(tabla, count, columnas) {
  const pide = { tabla, desde: null, orden: false, limite: null, id: null, igual: {}, mayor: {}, por: '', columnas };
  const q = {
    // Cada columna aparte; el identificador, además, como lo piden las tablas de siempre.
    gt(columna, valor) { if (columna === 'id') pide.desde = valor; pide.mayor[columna] = valor; return q; },
    eq(columna, valor) { if (columna === 'id') pide.id = valor; pide.igual[columna] = valor; return q; },
    order(columna) { pide.orden = true; pide.por = columna; return q; },
    limit(n) { pide.limite = n; return q; },
    then: (bien, mal) => (pide.usuario = quien(), noExiste(tabla) ? Promise.resolve(JSON.stringify({ error: noExiste(tabla) })) : window.nubeLeer(JSON.stringify(pide))).then(JSON.parse)
      .then(r => (r.error ? { data: null, error: typeof r.error === 'string' ? { message: r.error } : r.error } : { data: r.filas, error: null, count: count ? r.total : null })).then(bien, mal),
  };
  return q;
}

/** Quién tiene la sesión: la nube de la prueba decide qué ve (supabase/etapa-7/4-costos-y-comidas.sql). */
const quien = () => { const s = localStorage.getItem('prueba-sesion'); return s === '1' ? 'prueba' : s || ''; };

const avisar = new Set(); // a quién le interesa lo que llega: [tabla, función]
/** La prueba avisa de una inserción como el tiempo real de la nube. */
if (typeof window !== 'undefined') window.nubeAvisar = (tabla, fila) => avisar.forEach(([t, hacer]) => { if (t === tabla) hacer({ new: fila }); });

export function createClient(url, clave) {
  if (typeof window !== 'undefined') window.nubeCliente = { url, clave };
  const sesion = () => (localStorage.getItem('prueba-sesion') ? { user: { id: quien() } } : null);
  const abrirCanal = () => { const suyos = [], canal = { suyos, on: (_tipo, { table }, hacer) => { suyos.push([table, hacer]); return canal; }, subscribe: () => { suyos.forEach(x => avisar.add(x)); return canal; } }; return canal; };
  let alCambiar = () => {};
  return {
    auth: {
      getSession: async () => ({ data: { session: sesion() }, error: null }),
      onAuthStateChange(hacer) { alCambiar = hacer; },
      signOut: async ({ scope = 'global' } = {}) => { localStorage.removeItem('prueba-sesion'); window.nubeSalida = scope; alCambiar('SIGNED_OUT', null); return { error: null }; },
      // Con una cuenta de la nube de la prueba entra, y avisa a la app antes de contestar, como la real.
      signInWithPassword: async ({ email }) => {
        const quien = await window.nubeEntrar?.(email);
        if (quien) { localStorage.setItem('prueba-sesion', quien); alCambiar('SIGNED_IN', sesion()); }
        return { data: { session: sesion() }, error: window.nubeEntrar && !quien ? { message: 'Invalid login credentials' } : null };
      },
    },
    from: tabla => ({
      select: (columnas, { count } = {}) => consulta(tabla, count, columnas),
      upsert: async (filas, { ignoreDuplicates = false } = {}) => {
        if (noExiste(tabla)) return { error: noExiste(tabla) };
        const r = await window.nubeEscribir(JSON.stringify(filas), ignoreDuplicates, tabla, quien());
        return { error: r?.error || null };
      },
      // Cambiar un registro por su identificador: así se pregunta si la tabla acepta cambios.
      update: cambios => ({ eq: async (_columna, id) => ({ error: (await window.nubeCambiar(JSON.stringify(cambios), id, tabla, quien()))?.error || null }) }),
    }),
    storage: {
      from: () => ({
        download: async () => {
          const texto = await window.nubeVersion();
          return texto === null ? { data: null, error: { message: 'Object not found' } } : { data: new Blob([texto]), error: null };
        },
        createSignedUrl: async () => ({ data: null, error: { message: 'prueba' } }),
      }),
    },
    rpc: async nombre => (window.nubeRpc ? JSON.parse(await window.nubeRpc(nombre, sesion()?.user.id || '')) : { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.' + nombre + ' without parameters in the schema cache' } }),
    channel: abrirCanal,
    removeChannel: async canal => { canal?.suyos?.forEach(x => avisar.delete(x)); },
  };
}
