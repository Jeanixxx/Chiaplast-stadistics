// Sustituye a @supabase/supabase-js en las pruebas: la "nube" vive en el proceso de la prueba (tests/etapa1.mjs).
// Nunca se conecta a ningún servicio.
// La tabla nueva solo existe si la página expone window.nubeNueva (tests/apoyo/navegador.mjs); si no, responde como la API real.
const NUEVA = 'chiaplast_registros';
const noExiste = tabla => (tabla === NUEVA && !window.nubeNueva ? { code: 'PGRST205', message: "Could not find the table 'public." + tabla + "' in the schema cache" } : null);

/** Se arma encadenando y se ejecuta al esperarla, como la real. El tope de filas por respuesta lo pone la nube de la prueba. */
function consulta(tabla, count) {
  const pide = { tabla, desde: null, orden: false, limite: null, id: null };
  const q = {
    gt(_columna, valor) { pide.desde = valor; return q; },
    eq(_columna, valor) { pide.id = valor; return q; },
    order() { pide.orden = true; return q; },
    limit(n) { pide.limite = n; return q; },
    then: (bien, mal) => (noExiste(tabla) ? Promise.resolve(JSON.stringify({ error: noExiste(tabla) })) : window.nubeLeer(JSON.stringify(pide))).then(JSON.parse)
      .then(r => (r.error ? { data: null, error: typeof r.error === 'string' ? { message: r.error } : r.error } : { data: r.filas, error: null, count: count ? r.total : null })).then(bien, mal),
  };
  return q;
}

export function createClient() {
  const sesion = () => (localStorage.getItem('prueba-sesion') ? { user: { id: 'prueba' } } : null);
  const canal = { on: () => canal, subscribe: () => canal };
  return {
    auth: {
      getSession: async () => ({ data: { session: sesion() }, error: null }),
      onAuthStateChange() {},
      signOut: async () => { localStorage.removeItem('prueba-sesion'); return { error: null }; },
      signInWithPassword: async () => ({ data: { session: sesion() }, error: null }),
    },
    from: tabla => ({
      select: (_columnas, { count } = {}) => consulta(tabla, count),
      upsert: async (filas, { ignoreDuplicates = false } = {}) => {
        if (noExiste(tabla)) return { error: noExiste(tabla) };
        const r = await window.nubeEscribir(JSON.stringify(filas), ignoreDuplicates, tabla);
        return { error: r?.error || null };
      },
      // Cambiar un registro por su identificador: así se pregunta si la tabla acepta cambios.
      update: cambios => ({ eq: async (_columna, id) => ({ error: (await window.nubeCambiar(JSON.stringify(cambios), id, tabla))?.error || null }) }),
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
    channel: () => canal,
    removeChannel: async () => {},
  };
}
