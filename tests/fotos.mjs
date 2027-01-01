// Fotos de las pantallas con datos inventados, para revisar el aspecto. Uso: node tests/fotos.mjs <prefijo>
// En GitHub no se pueden descargar archivos desde todos lados: la foto sale en el registro como texto (base64).
import { preparar } from './apoyo/navegador.mjs';
const { equipo } = await preparar('fotos');
const prefijo = process.argv[2] || 'ahora';
const f = (n, maquina, falla, dur, kg = '', malos = '') => [n, 'CORRECTIVO', maquina, falla, '08:00', '09:00', dur, kg, malos].join('\t');
const PAROS = [f(1, 'BM-2', 'Cambio de balero', '02:00', '4000', '320'), f(2, 'EXT-9', 'Resistencia quemada', '01:30', '1500', '140'), f(3, 'BK-3', 'Sello de fondo abierto', '00:45', '2000', '90'), f(4, 'BN-1', 'Fotocelda desalineada', '00:20', '4000', '60'), f(5, 'EXT-A7', 'Motor principal caliente', '03:10', '900', '210')].join('\n');
const foto = async (p, nombre, entera = false) => {
  await p.waitForTimeout(900);
  const b = await p.screenshot({ type: 'jpeg', quality: 62, fullPage: entera });
  console.log(`FOTO ${prefijo}-${nombre} ${b.toString('base64')}`);
};
for (const [tam, ancho, alto] of [['tel', 412, 892], ['pc', 1280, 800]]) {
  const e = await equipo(undefined, { fecha: '2026-12-15T10:00', ancho, alto });
  await e.page.evaluate(() => { document.getElementById('bootLoader')?.remove(); });
  await foto(e.page, tam + '-entrada');
  await e.page.evaluate(() => { document.getElementById('chiaplastAuthGate').hidden = true; });
  await e.ir('importar'); await e.poner({ weeklyPaste: PAROS }); await e.boton('Analizar tabla', '#importar');
  await foto(e.page, tam + '-reporte');
  await e.boton('Agregar al historial', '#importar');
  await e.page.evaluate(() => document.getElementById('toast').classList.remove('show'));
  for (const v of ['dashboard', 'historial', 'mtCalendar', 'tarjetas', 'correctivo']) { await e.ir(v); await e.page.evaluate(() => { closeMobileMenu(); scrollTo(0, 0); }); await foto(e.page, tam + '-' + v); }
  if (await e.page.evaluate(() => !!globalThis.dibujarPlano && typeof abrirPlano === 'function')) { await e.page.evaluate(() => abrirPlano()); await foto(e.page, tam + '-plano'); await e.page.evaluate(() => { const b = [...document.querySelectorAll('#planoDibujo button')].find(x => /^CAM/.test(x.textContent)); b?.click(); }); await foto(e.page, tam + '-plano-area'); await e.page.evaluate(() => cerrarPlano()); }
  if (tam === 'tel') { await e.page.evaluate(() => toggleMobileMenu()); await foto(e.page, 'tel-menu'); }
  if (tam === 'pc') { await e.ir('dashboard'); await e.page.evaluate(() => toggleDarkMode()); await foto(e.page, 'pc-oscuro'); }
  await e.context.close();
}
process.exit(0);
