// Plano de la planta con un acomodo inventado: botón, colores, ficha, dudas y la app sin el acomodo. No usa ni enseña el plano real.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { Nube, preparar } from './apoyo/navegador.mjs';

const { equipo, check, caso, terminar, conPantalla } = await preparar('plano');
// Informes lleva el mismo archivo. Si cambia, cambia en las dos apps.
const HUELLA = 'ffc8c409292f888bf9d5f4031db9e14291ac04a6f63d405124f1d4383264c38c';

/** Corre antes que la app. Queda fijo: si en este equipo está el acomodo real, no lo reemplaza. */
function conAcomodo() {
  const datos = {
    w: 400, h: 200, pasos: [],
    areas: [['CAM', 'CAM', 0, 20, 200, 100], ['DIM', 'DIM', 200, 20, 200, 100]],
    bloques: [[10, 30, 50, 30, '', 'CAM:BK-1', ''], [70, 30, 50, 30, '', 'CAM:BK-2', ''], [130, 30, 50, 30, '', 'CAM:FLEJADORA', 'duda inventada'], [10, 70, 50, 30, 'X', '', 'caja inventada'], [210, 30, 50, 30, '', 'DIM:BM-1', '']],
    sinLugar: [['DIM:HORNO-5', 'DIM', '']],
  };
  Object.defineProperty(window, 'PLANO_DATOS', { value: datos, writable: false, configurable: false });
  // jsdom no trae ventanas <dialog>; un navegador sí, y usa las suyas.
  const D = window.HTMLDialogElement?.prototype;
  if (D && !D.showModal) { D.showModal = function () { this.setAttribute('open', ''); }; D.close = function () { this.removeAttribute('open'); }; }
}
function sinAcomodo() { Object.defineProperty(window, 'PLANO_DATOS', { value: undefined, writable: false, configurable: false }); }

async function abrirCon(guion, opciones) {
  const e = await equipo(new Nube(), opciones);
  await e.context.addInitScript(guion);
  await e.abrir();
  return e;
}
const sinErrores = e => check(!e.errores.length, 'sin errores ' + e.errores.slice(0, 2).join(' | '));
const registrar = (e, maquina, tipo) => e.page.evaluate(([m, t]) => { window.openModal('event'); document.getElementById('e_m').value = m; document.getElementById('e_t').value = t; document.getElementById('e_min').value = 10; document.getElementById('e_d').value = 'algo'; window.saveEvent(); }, [maquina, tipo]);
const abierto = e => e.page.evaluate(() => document.getElementById('planoVentana').hasAttribute('open'));
const verArea = (e, a) => e.page.evaluate(x => { document.querySelector(`#planoDibujo .plano-areas [data-area="${x}"]`).click(); }, a);
const tocar = (e, id) => e.page.evaluate(x => { document.querySelector(`#planoDibujo [data-maq="${x}"]`).dispatchEvent(new MouseEvent('click', { bubbles: true })); }, id);
/** «clase|lo que se lee» de una máquina del área que se está viendo. */
const ver = (e, id) => e.page.evaluate(x => { const g = document.querySelector(`#planoDibujo [data-maq="${x}"]`), c = g.querySelector('.plano-maq') || g; return (['falla', 'aten', 'bien'].find(k => c.classList.contains(k)) || '') + '|' + g.getAttribute('aria-label'); }, id);
const esperado = async (e, id, clase, texto) => { const v = await ver(e, id); check(v === clase + '|' + texto, id + ': ' + v); };

await caso('1) Archivos', async () => {
  check(createHash('sha256').update(await readFile('src/plano/plano.js')).digest('hex') === HUELLA, 'plano.js es el mismo de Informes, byte por byte');
  check((await readFile('.gitignore', 'utf8')).split(/\r?\n/).includes('plano-datos.js'), 'el acomodo está en .gitignore');
  const pagina = await readFile('dist/index.html', 'utf8'), sw = await readFile('dist/sw.js', 'utf8'), hay = existsSync('src/plano/plano-datos.js');
  check([pagina.includes('src="plano-datos.js"'), existsSync('dist/plano-datos.js'), sw.includes('./plano-datos.js')].every(x => x === hay), hay ? 'la compilación lleva el acomodo' : 'sin el acomodo, la compilación no lo pide');
  check(['plano.js', 'plano.css'].every(f => sw.includes('./' + f)), 'el dibujo abre sin red');
});

await caso('2) Sin el acomodo la app abre igual y el botón no sale', async () => {
  const e = await abrirCon(sinAcomodo);
  const r = await e.page.evaluate(() => { window.abrirPlano(); return { botones: [...document.querySelectorAll('[data-plano]')].map(b => b.hidden), abierta: document.getElementById('planoVentana').hasAttribute('open') }; });
  check(r.botones.length === 2 && r.botones.every(Boolean) && !r.abierta, 'los dos botones siguen ocultos');
  await e.ir('fichaMaquina');
  check((await e.texto('fichaContent')).includes('Disponibilidad'), 'la ficha funciona');
  sinErrores(e);
  await e.context.close();
});

await caso('3) Colores según los datos', async () => {
  const e = await abrirCon(conAcomodo);
  const donde = await e.page.evaluate(() => [...document.querySelectorAll('[data-plano]')].map(b => b.closest('.view').id + ':' + b.textContent + ':' + b.hidden));
  check(donde.join() === 'fichaMaquina:Plano de la planta:false,tarjetas:Plano de la planta:false', donde.join());
  await e.ir('tarjetas');
  await e.boton('Plano de la planta', '#tarjetas');
  check(await abierto(e), 'abre la ventana');
  await verArea(e, 'CAM');
  await esperado(e, 'CAM:BK-1', '', 'BK-1, sin datos');
  await esperado(e, 'CAM:FLEJADORA', '', 'FLEJADORA, sin datos, por confirmar: duda inventada');
  await e.boton('Cerrar', '#planoVentana');
  check(!await abierto(e), 'Cerrar la cierra');
  // Preventivo del mes marcado en el tablero. Lo demás llega con la ventana abierta y se repinta solo.
  await e.ir('mtCalendar');
  await e.page.evaluate(() => { document.querySelector('#mtPmPlant [data-id="CAM:BK-1"]').click(); });
  await e.ir('tarjetas');
  await e.boton('Plano de la planta', '#tarjetas');
  check(/^bien\|BK-1, Preventivo \d\d\/\d\d$/.test(await ver(e, 'CAM:BK-1')), 'preventivo marcado: ' + await ver(e, 'CAM:BK-1'));
  await registrar(e, 'BK-1', 'Apagón');
  await esperado(e, 'CAM:BK-1', 'aten', 'BK-1, 1 evento');
  await registrar(e, 'BK-1', 'Falla');
  await registrar(e, 'FLEJADORA CAM', 'Sensor');
  await registrar(e, 'BSL-1', 'Falla');
  await esperado(e, 'CAM:BK-1', 'falla', 'BK-1, 1 falla');
  await esperado(e, 'CAM:FLEJADORA', 'aten', 'FLEJADORA, 1 evento, por confirmar: duda inventada');
  await esperado(e, 'CAM:BK-2', '', 'BK-2, sin datos');
  const lista = await e.texto('planoLista');
  check(/Falla \(1\): BK-1, 1 falla\.\s*Por atender \(1\): FLEJADORA CAM, 1 evento\.\s*Sin color: 3\.\s*Con datos, pero no están en el plano \(1\): BSL-1, 1 falla\./.test(lista), 'en lista: ' + lista);
  check(/Falla:.*Por atender:.*Preventivo hecho:.*Sin color:/.test(await e.texto('planoReglas')), 'la leyenda dice las cuatro reglas');
  // Otro día: los paros ya no son de ese periodo, el preventivo del mes sí.
  const dia = await e.valor('sideRefDateInput'), otro = dia.slice(0, 8) + (dia.endsWith('-01') ? '02' : '01');
  await e.poner({ sideRefDateInput: otro });
  check(/^bien\|/.test(await ver(e, 'CAM:BK-1')) && (await e.texto('planoPeriodo')).startsWith('Día ' + otro), 'al cambiar la fecha cambian los colores');
  // Una OT abierta cuenta sin importar su fecha; cerrada, no.
  await e.page.evaluate(() => { window.openModal('person'); document.getElementById('per_n').value = 'Persona Inventada'; window.savePerson(); window.openModal('workOrder'); document.getElementById('f_d').value = '2026-01-15'; document.getElementById('f_m').value = 'BK-2'; document.getElementById('f_f').value = 'algo'; window.saveWO(); });
  await esperado(e, 'CAM:BK-2', 'falla', 'BK-2, 1 OT abierta');
  await e.page.evaluate(() => { window.closeWO(JSON.parse(localStorage.getItem('SL_CMMS_DB_v2')).workOrders.find(x => x.machine === 'BK-2').id); });
  await esperado(e, 'CAM:BK-2', '', 'BK-2, sin datos');
  sinErrores(e);
  await e.context.close();
});

await caso('4) Tocar una máquina abre su ficha; lo que falta confirmar se dice', async () => {
  const e = await abrirCon(conAcomodo);
  await e.ir('tarjetas');
  await e.boton('Plano de la planta', '#tarjetas');
  await verArea(e, 'CAM');
  await tocar(e, 'CAM:BK-2');
  const enFicha = () => e.page.evaluate(() => document.querySelector('.view.active').id + ':' + document.getElementById('fichaMachineSelect').value + ':' + document.querySelector('#fichaContent .value').textContent);
  check(!await abierto(e) && await enFicha() === 'fichaMaquina:BK-2:BK-2', 'abre la ficha de BK-2');
  await e.boton('Plano de la planta', '#fichaMaquina');
  await tocar(e, 'CAM:FLEJADORA');
  check(await abierto(e) && /^FLEJADORA CAM: por confirmar\. duda inventada\. Abrir la ficha de FLEJADORA CAM$/.test(await e.texto('planoDuda')), 'con duda no abre sola: ' + await e.texto('planoDuda'));
  check(await e.page.evaluate(() => document.activeElement.textContent) === 'Abrir la ficha de FLEJADORA CAM', 'el foco queda en el botón del aviso');
  await e.page.evaluate(() => { document.querySelector('#planoDibujo [data-duda]').dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  check(await e.texto('planoDuda') === '' && await e.page.evaluate(() => document.querySelector('#planoDibujo .plano-aviso').textContent.includes('caja inventada')), 'una caja sin máquina solo dice qué falta');
  await verArea(e, 'DIM');
  await tocar(e, 'DIM:HORNO-5'); // la duda viene de la lista de máquinas, no del dibujo
  check(/^HORNO-5: por confirmar\. /.test(await e.texto('planoDuda')), 'duda de la lista: ' + await e.texto('planoDuda'));
  await e.boton('Abrir la ficha de HORNO-5', '#planoDuda');
  check(!await abierto(e) && await enFicha() === 'fichaMaquina:HORNO-5:HORNO-5', 'la persona decide y abre la ficha');
  // Una máquina que se quitó de la lista no se cambia por otra.
  await e.ir('tarjetas');
  await e.page.evaluate(() => { const f = [...document.querySelectorAll('#machineDbTable tr')].find(t => t.querySelectorAll('input')[1].value === 'BM-1'); f.querySelector('.btn.red').click(); });
  await e.boton('Plano de la planta', '#tarjetas');
  await esperado(e, 'DIM:BM-1', '', 'BM-1, no está en la Base de máquinas');
  await tocar(e, 'DIM:BM-1');
  check(await abierto(e) && /No está en la Base de máquinas de este equipo\.$/.test(await e.texto('planoDuda')), 'lo dice y no abre otra');
  sinErrores(e);
  await e.context.close();
});

if (conPantalla) await caso('5) En un teléfono de 360 px: Escape, foco y nada se sale', async () => {
  const e = await abrirCon(conAcomodo, { ancho: 360, alto: 640 });
  await e.ir('tarjetas');
  await e.page.evaluate(() => { const b = document.querySelector('#tarjetas [data-plano]'); b.focus(); b.click(); });
  await verArea(e, 'CAM');
  for (let i = 0; i < 3; i++) await e.page.evaluate(() => { document.querySelector('#planoDibujo [data-zoom="1"]')?.click(); });
  const m = await e.page.evaluate(() => {
    const v = document.getElementById('planoVentana'), r = v.getBoundingClientRect(), marco = v.querySelector('.plano-marco'), cuerpo = v.querySelector('.plano-cuerpo');
    return { cabe: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight + 1, cuerpo: cuerpo.scrollWidth <= cuerpo.clientWidth, dibujo: marco.scrollWidth > marco.clientWidth, pagina: document.documentElement.scrollWidth <= innerWidth,
      botones: [...v.querySelectorAll('button')].every(b => b.getBoundingClientRect().height >= 42), letra: [...v.querySelectorAll('button,p,li,summary,small')].every(x => parseFloat(getComputedStyle(x).fontSize) >= 13) };
  });
  check(Object.values(m).every(Boolean), 'medidas: ' + JSON.stringify(m));
  await e.page.keyboard.press('Escape');
  check(!await abierto(e) && await e.page.evaluate(() => document.activeElement.hasAttribute('data-plano')), 'Escape cierra y el foco regresa al botón');
  sinErrores(e);
  await e.context.close();
});

await terminar();
