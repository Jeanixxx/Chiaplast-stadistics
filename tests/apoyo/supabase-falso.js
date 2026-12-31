// Sustituye a @supabase/supabase-js en las pruebas: la "nube" vive en el proceso de la prueba (tests/etapa1.mjs).
// Nunca se conecta a ningún servicio.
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
      select: async () => ({ data: JSON.parse(await window.nubeLeer()), error: null }),
      upsert: async filas => { await window.nubeEscribir(JSON.stringify(filas)); return { error: null }; },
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
