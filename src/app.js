/**
 * La app completa (la abre main.js). Carga los módulos en el mismo orden que el app.js original
 * y expone en window solo los handlers referenciados desde el HTML (onclick, onchange, ...).
 */
import './vendor.js';
import './core/state.js';
import './domain/machines.js';
import './data/seed.js';
import { reclasificarEventosExistentes } from './domain/failure-classifier.js';
import './domain/production.js';
import { closeMobileMenu, exportCSV, hardRefreshApp, toggleDarkMode, toggleFocusMode, toggleMobileMenu, toggleNavGroup, undoLastChange } from './core/ui.js';
import { clearWeeklyImport, importWeeklyReport, previewWeeklyImport } from './features/weekly-import.js';
import { clearMonthlyImport, importMonthlyReport, previewMonthlyImport } from './features/monthly-import.js';
import './ui/navigation.js';
import { clearMachineSelection, onSidePeriodChange, setDashToday, shiftDashDate } from './views/dashboard.js';
import { agregarMaquinaDB, closeWO, completePm, editKeywords, eliminarMaquinaDB, regresarMaquinaDB, renderEvents, renderMachineDB, resetMachineDB, updateMaquinaDB } from './views/operations.js';
import { renderPrediccionesAvanzadas } from './domain/predictions.js';
import { historyDeleteRow, historyDeleteSelected, historyEditDesc, historyExportSelected, historyGoTo, historySelectFiltered, historySelectPage, historyToggleSel } from './views/history.js';
import { abrirParo, revisarRepetidos } from './features/paros.js';
import { exportPowerBI } from './features/powerbi-export.js';
import { removePerson, renderPersonAnalysis, renderTeam, savePerson, selectTeamPerson, teamSetField } from './features/team.js';
import './ui/charts.js';
import { togglePreventiveMachine } from './views/preventive.js';
import { setMachinePeriod } from './views/machine-detail.js';
import { closeModal, openModal, saveEvent, savePart, savePm, saveWO } from './ui/modals.js';
import { agregarEmpleadoComida, agregarHistorialComida, archivarSemanaComidas, generarSemanaComidas, limpiarSemanalComidas, mealEliminarEmpleado, mealEliminarHistorial, mealSetField, recalcularComidas, showMealTab } from './features/meals.js';
import { exportData, importData } from './features/respaldo.js';
import { descargarInforme } from './features/report-pdf.js';
import { agregarNegligencia, negligenciaEliminar } from './features/purchases.js';
import { backlogToggleReady, fichaUsarFiltro, guardarCrew, renderFichaMaquina, renderSemanaPlanta, renderTableroCompra } from './views/backlog.js';
import { crearPmRecomendado, renderPmRecommendations } from './views/pm-recommendations.js';
import { copiarFinanciero, exportarFinancieroPDF, onFinHorasChange, onFinMachineChange, renderFinanciero, usarHorasRealesFin } from './features/financial.js';
import { pantallaCerrada } from './core/cerrados.js';
import { abrirLimpieza, aceptarSugeridas, bajarEnsayo, ensayarLimpieza, pasarLimpieza, responderDudoso, verTodosDudosos } from './features/limpieza.js';
import { bajarCopiaLista, cerrarResumenLista, compartirLista, decidirMaquina, precisarDesdeFila, resolverChoque } from './features/lista-unica.js';
import { abrirFichaDudosa, abrirPlano, cerrarPlano } from './features/plano.js';
import { traerPreventivos } from './features/recibir-preventivos.js';
import { guardarCuenta, verComoSeCuenta, verFormula, volverAFormula } from './features/formulas.js';
import './bootstrap.js';
import { mtAddNote, mtAddReminder, mtAddTask, mtCompleteReminder, mtDeleteNote, mtDeleteReminder, mtDeleteTask, mtMoveTask, mtPmAllOk, mtPmCsv, mtPmReset, mtPmSetDate, mtSaveDaily, mtSavePreventive, mtShiftMonth, mtUpdatePmChecklist } from './tools/maintenance-tools.js';
import './sync/supabase-sync.js';

Object.assign(window, {
  abrirFichaDudosa,
  abrirLimpieza,
  abrirParo,
  abrirPlano,
  aceptarSugeridas,
  agregarEmpleadoComida,
  agregarHistorialComida,
  agregarMaquinaDB,
  agregarNegligencia,
  archivarSemanaComidas,
  backlogToggleReady,
  bajarCopiaLista,
  bajarEnsayo,
  cerrarPlano,
  cerrarResumenLista,
  clearMachineSelection,
  clearMonthlyImport,
  clearWeeklyImport,
  closeMobileMenu,
  closeModal,
  closeWO,
  completePm,
  copiarFinanciero,
  crearPmRecomendado,
  descargarInforme,
  editKeywords,
  eliminarMaquinaDB,
  ensayarLimpieza,
  exportCSV,
  exportData,
  exportPowerBI,
  exportarFinancieroPDF,
  fichaUsarFiltro,
  generarSemanaComidas,
  guardarCrew,
  guardarCuenta,
  hardRefreshApp,
  historyDeleteRow,
  historyDeleteSelected,
  historyEditDesc,
  historyExportSelected,
  historyGoTo,
  historySelectFiltered,
  historySelectPage,
  historyToggleSel,
  importData,
  importMonthlyReport,
  importWeeklyReport,
  limpiarSemanalComidas,
  mealEliminarEmpleado,
  mealEliminarHistorial,
  mealSetField,
  mtAddNote,
  mtAddReminder,
  mtAddTask,
  mtCompleteReminder,
  mtDeleteNote,
  mtDeleteReminder,
  mtDeleteTask,
  mtMoveTask,
  mtPmAllOk,
  mtPmCsv,
  mtPmReset,
  mtPmSetDate,
  mtSaveDaily,
  mtSavePreventive,
  mtShiftMonth,
  mtUpdatePmChecklist,
  negligenciaEliminar,
  onFinHorasChange,
  onFinMachineChange,
  onSidePeriodChange,
  openModal,
  pasarLimpieza,
  precisarDesdeFila,
  previewMonthlyImport,
  previewWeeklyImport,
  recalcularComidas,
  reclasificarEventosExistentes,
  regresarMaquinaDB,
  removePerson,
  renderEvents,
  renderFichaMaquina,
  renderFinanciero,
  renderMachineDB,
  renderPersonAnalysis,
  renderPmRecommendations,
  renderPrediccionesAvanzadas,
  renderSemanaPlanta,
  renderTableroCompra,
  renderTeam,
  resetMachineDB,
  resolverChoque,
  compartirLista,
  decidirMaquina,
  responderDudoso,
  revisarRepetidos,
  saveEvent,
  savePart,
  savePerson,
  savePm,
  saveWO,
  selectTeamPerson,
  setDashToday,
  setMachinePeriod,
  shiftDashDate,
  showMealTab,
  teamSetField,
  toggleDarkMode,
  toggleFocusMode,
  toggleMobileMenu,
  toggleNavGroup,
  togglePreventiveMachine,
  traerPreventivos,
  undoLastChange,
  updateMaquinaDB,
  usarHorasRealesFin,
  verComoSeCuenta,
  verFormula,
  verTodosDudosos,
  volverAFormula,
});

// Lo de una pantalla que esta cuenta no ve tampoco corre llamándolo directo.
Object.entries({
  financiero: { copiarFinanciero, exportarFinancieroPDF, onFinHorasChange, onFinMachineChange, renderFinanciero, usarHorasRealesFin },
  comidas: { agregarEmpleadoComida, agregarHistorialComida, archivarSemanaComidas, generarSemanaComidas, limpiarSemanalComidas, mealEliminarEmpleado, mealEliminarHistorial, mealSetField, recalcularComidas, showMealTab },
  negligencia: { agregarNegligencia, negligenciaEliminar },
}).forEach(([vista, funciones]) => Object.entries(funciones).forEach(([nombre, hacer]) => { window[nombre] = (...datos) => (pantallaCerrada(vista) ? undefined : hacer(...datos)); }));

// Service worker: solo cachea la interfaz estática (ver sw.js).
if (location.protocol === "https:" || location.protocol === "http:") {
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js", { scope: "./" })
        .catch(error => console.warn("[Chiaplast PWA] No se pudo registrar el service worker:", error));
    });
  }
}
