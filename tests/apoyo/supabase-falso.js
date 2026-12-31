// Sustituye a @supabase/supabase-js en las pruebas: la "nube" vive en el proceso de la prueba (tests/etapa1.mjs).
// Nunca se conecta a ningún servicio.
/** Se arma encadenando y se ejecuta al esperarla, como la real. El tope de filas por respuesta lo pone la nube de la prueba. */
function consulta(count) {
  const pide = { desde: null, orden: false, limite: null };
  const q = {
    gt(_columna, valor) { pide.desde = valor; return q; },
    order() { pide.orden = true; return q; },
    limit(n) { pide.limite = n; return q; },
    then: (bien, mal) => window.nubeLeer(JSON.stringify(pide)).then(JSON.parse)
      .then(r => (r.error ? { data: null, error: { message: r.error } } : { data: r.filas, error: null, count: count ? r.total : null })).then(bien, mal),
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
      signOut: async () => ({ error: null }),
      signInWithPassword: async () => ({ data: { session: sesion() }, error: null }),
    },
    from: () => ({
      select: (_columnas, { count } = {}) => consulta(count),
      upsert: async (filas, { ignoreDuplicates = false } = {}) => { await window.nubeEscribir(JSON.stringify(filas), ignoreDuplicates); return { error: null }; },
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
