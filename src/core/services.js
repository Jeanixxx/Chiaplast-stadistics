/**
 * Registro de servicios de capas superiores (inversión de dependencias).
 * Los módulos de dominio y núcleo llaman a estas funciones sin importar vistas, modales o gráficas,
 * que son capas superiores. src/bootstrap.js registra las implementaciones reales antes de arrancar.
 */
export const services = {
  /** true si quedó guardado; false si no (ya se avisó a la persona). */
  save: () => true,
  navigateToView: () => {},
  closeModal: () => {},
  openModal: () => {},
  /** Lo completa sync/supabase-sync.js. sinNube = compilación de prueba; pendientes = hay cambios de este equipo que la nube aún no tiene. */
  estadoSync: () => ({ sinNube: false, sesion: false, ocupada: false, pendientes: false }),
  /** Resuelve a true solo si la sincronización terminó completa. */
  sincronizarAhora: async () => false,
  /** Pregunta antes de cerrar sesión (features/cerrar-sesion.js). salir() cierra la sesión. */
  pedirCierre: salir => salir(),
  /** Identificadores que la nube tiene como borrados, según la última sincronización completa. */
  borradosEnNube: () => new Set(),
  leerVersionPublicada: async () => null,
  enlaceInstalador: async () => null,
  /** Tras cada sincronización completa y tras cada guardado (features/actualizacion.js). */
  trasSincronizar: () => {},
  anotarConteo: () => {},
  updateDashPeriodLabel: () => {},
  syncPeriodControls: () => {},
  render: () => {},
  /** Si ya es otro día, pasa la fecha de trabajo a hoy (views/dashboard.js). */
  revisarDia: () => {},
  /** (hoy): las herramientas de mantenimiento pasan a hoy sus fechas atrasadas, menos las de un formulario a medias. */
  pasarFechas: () => {},
  getDashPeriod: () => 'day',
  syncMaintenanceStorageFromDb: () => {},
  destroyCharts: () => {},
  destroyFinCharts: () => {},
  invalidateHistoryCache: () => {},
  /** El historial como se ve, un renglón por paro (views/history.js): [[fecha, tipo, máquina, descripción, técnico, resultado]]. */
  filasDelHistorial: () => [],
  /** Avisos de la lista única en Base de máquinas (features/lista-unica.js). */
  renderAvisosLista: () => {},
  /** Lectura y escritura de la nube para la limpieza (sync/supabase-sync.js). */
  nube: null,
  /**
   * Las tablets de Informes (sync/supabase-sync.js). estado(): { estado, filas, leido, nuevos, danados, omitidos }; estado: 'cargando', 'ok', 'sinSesion', 'sinNube',
   * 'sinBuzon', 'sinPermiso', 'sinRed' o 'error'. recorridos(dia): { estado, filas }. nube(): identificador de la nube en uso.
   * subio(ruta, fila): desde cuándo tiene la nube ese pendiente tal como está; 0 = todavía no.
   */
  tablets: { estado: () => ({ estado: 'cargando', filas: [] }), recorridos: async () => ({ estado: 'sinNube', filas: [] }), nube: () => '', subio: () => 0 },
  /** Cambió lo que se sabe de las tablets; dia: llegó un recorrido de esa fecha (views/tablets.js). */
  pintarTablets: () => {},
  /** En qué tablets está cada pendiente a la vista (views/pendientes.js). */
  pintarLlegadas: () => {},
  fillAreaSelectUI: () => {},
  fillReportMachineSelect: () => {},
  fillFinMachineSelect: () => {},
  fillFichaMachineSelect: () => {},
  fillNegligenciaMachineSelect: () => {},
  /** Las listas de máquinas de Kanban, Recordatorios, Bitácora, Chequeo diario y Preventivo (tools/maintenance-tools.js). */
  fillToolMachineSelects: () => {},
};

/** Configuración de vistas; navigation.js la completa. Vive aquí para evitar un ciclo core -> ui. */
export const VIEW_CONFIG = {};
