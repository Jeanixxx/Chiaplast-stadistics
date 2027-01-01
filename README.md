# Chiaplast · Gestión integral

Aplicación de gestión de mantenimiento industrial con versión web, instalador de Windows y APK Android nativa basada en WebView (**sin Capacitor en el proceso de compilación Android**).

## Usar en computadora sin Python ni herramientas de programación

La opción recomendada para una computadora Windows es el instalador `.exe` generado por GitHub Actions. El usuario final no necesita instalar Python, Node.js ni abrir una terminal.

1. Abre la pestaña **Actions** del repositorio.
2. Entra en la ejecución completada de **Build Windows installer** correspondiente a la rama `feature/supabase-sync`.
3. Descarga el artefacto `chiaplast-windows-installer`.
4. Extrae el artefacto si GitHub lo entrega como ZIP y ejecuta el instalador `.exe`.

El instalador no está firmado digitalmente, por lo que Windows puede mostrar una advertencia de seguridad. Instálalo únicamente si verificaste que proviene de este repositorio.

## APK de Android

El workflow **Build Android APK** genera una de dos cosas:

- **`chiaplast-android-apk`** (versión final): solo si el repositorio tiene los cuatro secretos de firma `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` y `ANDROID_KEY_PASSWORD`. Todas las versiones finales deben ir firmadas con la misma llave; así se instala una encima de otra sin desinstalar ni perder datos. La llave no está en el repositorio y no se puede volver a crear: guárdala fuera de GitHub. Los pasos están en `herramientas/FIRMA.md`.
- **`PRUEBA-no-instalar-en-planta-apk`**: si no hay secretos. Se instala como «Statistics Prueba», aparte de la app real y con sus propios datos. Abre sin cuenta y nunca se conecta a la nube. No sirve para actualizar.

**No desinstales la app de un equipo de trabajo sin respaldar antes**: desinstalar borra lo que no esté en la nube. La primera vez que se pase de una APK de depuración a la versión final sí hay que desinstalar, porque la firma cambia.

## Versión

El número sale de `package.json` (única fuente) y se ve en el panel de sincronización (esquina inferior derecha). Android calcula `versionCode` a partir de él: 1.3.0 es 10300.

Para avisar de una versión nueva, la app lee `statistics.json` del almacén **privado** `chiaplast-versiones` de Supabase, solo con sesión iniciada. Si no existe, no dice nada. Formato:

```json
{
  "version": "1.3.0",
  "notas": "Qué cambia, en una línea",
  "windows": { "archivo": "Chiaplast-1.3.0.exe", "sha256": "64 caracteres" },
  "android": { "archivo": "chiaplast-1.3.0.apk", "sha256": "64 caracteres" }
}
```

## Probar localmente

Para probar la versión web desde el código fuente: `npm run build` y después sirve la carpeta `dist/` con cualquier servidor HTTP estático (por ejemplo, `python3 -m http.server 8000 --directory dist`). No abras `index.html` con doble clic: el service worker necesita HTTP(S). El usuario final de Windows no necesita hacerlo si utiliza el instalador `.exe`.

## Sincronización Supabase

La aplicación utiliza la URL HTTPS del proyecto Supabase configurada en `supabase-sync.js`. Esa URL no debe reemplazarse por `localhost`: localhost es únicamente para el servidor de pruebas local.

La sincronización operativa de esta rama usa la tabla existente `public.chiaplast_reportes` y comparte entre sesiones autenticadas fallas/eventos, órdenes de trabajo, preventivos, máquinas, tarjetas, chasis, refacciones, historial, registros de personal y rol de comidas. Se conserva una copia local para trabajar sin conexión; los cambios se envían al recuperar internet e iniciar sesión. Los indicadores, gráficas, disponibilidad calculada, MTBF/MTTR, tendencias y predicciones se calculan en la aplicación y no se guardan como registros centrales. Las eliminaciones se sincronizan mediante marcadores de borrado. Esta ampliación requiere validar las políticas RLS existentes y probar con dos sesiones antes de considerarla lista para producción.

La clave de cliente configurada es una publishable key. Nunca agregar una clave `service_role` o una clave secreta al HTML, JavaScript o APK. En esta etapa se solicita acceso compartido para todos los usuarios autenticados. Las políticas RLS de `chiaplast_reportes` deben permitirles leer y escribir los registros operativos compartidos; no se deben ejecutar aún las migraciones nuevas de `supabase/migrations/`, porque el sincronizador de esta rama todavía usa la tabla existente. Las migraciones son un diseño posterior y requieren revisión y pruebas por separado.

## Compilación y pruebas

```bash
npm ci          # dependencias exactas (lockfile)
npm run build   # genera dist/: bundle JavaScript, HTML, CSS, manifest y service worker
npm test        # unitarias, respaldo, humo y etapas 1 y 2 en Chromium sobre dist/ (requiere Playwright; ver abajo)
```

- Las librerías (Chart.js, jsPDF y Supabase) se empaquetan dentro de `dist/app.js`; ya no se cargan desde CDN.
- Windows: Electron genera un instalador `.exe` (`npm run build:windows`).
- Android: el workflow copia `dist/` al WebView nativo (sin Capacitor en el proceso de compilación).
- Para `npm test` la primera vez: `npx playwright install chromium`.


## Datos y limitaciones actuales

La aplicación principal mantiene datos en `localStorage`. El sincronizador cubre las colecciones operativas indicadas arriba; no sincroniza preferencias de interfaz ni métricas derivadas. Borrar datos de la app o cambiar de navegador puede afectar los datos locales. Exporta un respaldo antes de actualizar.

### Respaldo

El botón **JSON** descarga un archivo con todo lo del equipo: la base, el catálogo de máquinas editado, las listas de preventivos del Dashboard, las fotos de las notas y los valores de finanzas. No incluye la sesión ni datos internos de la sincronización. Lleva una suma de comprobación: un archivo cortado o editado se rechaza.

El botón **⇧** lo importa (también acepta los respaldos del formato anterior). Revisa el archivo y abre la ventana «Esto va a cambiar», con cuántos registros son nuevos, cuántos cambian y cuántos se quedan en cada lista. Hay dos opciones:

- **Juntar** (la normal): agrega lo que falta y no borra nada, ni en el equipo ni en la nube. Si un registro está en los dos, queda el que se cambió más tarde; si no se puede saber, el del equipo. Dos paros idénticos con identificadores distintos se quedan los dos: uno repetido se ve y se borra, uno perdido no. Lo que se borró a propósito después del respaldo no regresa, y la ventana dice cuántos son. Las palabras clave, la cuadrilla y los ajustes se quedan los del equipo, salvo que sigan como de fábrica.
- **Dejar este equipo igual que el archivo**: para un equipo nuevo o recién instalado. Cambia lo del equipo por lo del archivo, después de preguntar otra vez.

En los dos casos guarda antes una copia de lo actual (en las descargas y dentro de la app) y aplica todo o nada con la pantalla tapada; si algo falla o la app se cierra a la mitad, los datos vuelven a como estaban. Después, en el panel de sincronización queda el botón «Volver a lo que había antes de importar».

Un respaldo de antes de la sincronización no trae identificadores: hay que iniciar sesión para importarlo, porque así cada registro se reconoce contra la nube y no se sube repetido. La ventana dice cuántos entrarían como nuevos. Con sesión iniciada no borra nada de la nube: lo más nuevo que haya ahí vuelve a bajar, y lo que ya se borró ahí sigue borrado.

Las personas del equipo no vienen en el código: un equipo nuevo empieza con la lista vacía y la recibe de la nube al iniciar sesión.

### Si algo no se guardó

Cuando la memoria del equipo está llena sale «No se guardó» y se queda a la vista hasta que la persona guarde algo o cierre el aviso; una sincronización no lo quita. En el Historial, una descripción que no se guardó queda marcada «Sin guardar» con lo que se escribió. La ventana sigue abierta con lo escrito, y tocar Guardar otra vez no repite el registro.

### Paros de máquinas sin dar de alta

Los totales solo suman las máquinas de la Base de máquinas. Al pegar un reporte, la vista previa marca las que no están dadas de alta; sus paros se guardan y se enseñan aparte, junto al total de toda la planta, como «Fuera de lista: X h». Viendo un área dice «Hay X h fuera de lista en la planta».

## Estructura del código

```
index.html               Marcado de la interfaz (punto de entrada; carga dist/app.js)
src/
  main.js                Entrada: resuelve una restauración a medias y luego carga app.js
  app.js                 Orden de carga, handlers expuestos en window y service worker
  vendor.js              Chart.js, jsPDF y Supabase empaquetados (globales window.Chart, window.jspdf, window.supabase)
  core/version.js        Número de versión (lo pone el build) y lectura del aviso de versión nueva
  core/recuperacion.js   Primer módulo: termina o deshace una restauración a medias y avisa a otras ventanas
  core/bloqueo.js        Tapa la pantalla y detiene los guardados mientras se restaura
  core/descargas.js      Entrega de archivos (navegador, Windows y Android)
  core/state.js          Estado mutable único (state.db, state.currentView, ...)
  core/services.js       Registro de servicios de capas superiores (render, navegación, selectores); lo completa bootstrap.js
  core/format.js         Escape HTML y badges (puros)
  core/ui.js             Guardado (save devuelve false si no cupo + hooks), notificaciones, preferencias
  data/seed.js           Datos iniciales (semilla, sin personas)
  data/respaldo.js       Formato, revisión y plan de restauración de respaldos (puro)
  data/juntar.js         Junta un respaldo con lo que ya hay en el equipo (puro)
  data/diario.js         Restauración a prueba de cierres: diario y copia previa en IndexedDB
  domain/dates.js        Fechas locales puras (iso, parseLocalDate, now) y qué hacer al cambiar de día
  domain/duracion.js     Lee la duración de un paro (puro)
  domain/finanzas.js     Cálculo de la justificación de compras (puro)
  domain/saneo.js        Limpieza de números en registros que llegan de fuera (puro)
  domain/proxima-falla.js  Cálculo puro de próxima falla (con pruebas unitarias)
  domain/                Reglas de negocio sin DOM: máquinas, clasificación de fallas, producción, predicciones
  features/              Flujos: importación semanal/mensual, equipo, comidas, informes PDF, compras, financiero
  ui/                    Navegación, modales, gráficas
  views/                 Una vista por módulo: dashboard, operaciones, preventivo, historial, backlog...
  tools/maintenance-tools.js  Kanban, recordatorios, notas técnicas, chequeos diarios y preventivo
  sync/supabase-sync.js  Autenticación y sincronización con Supabase (usa saveHooks; no reemplaza funciones globales)
  styles/styles.css      Estilos
pwa/sw.template.js       Plantilla del service worker (el build genera versión de caché y lista de precarga)
scripts/build-web.mjs    Build con esbuild
tests/unit.mjs           Pruebas unitarias de lógica pura
tests/respaldo.mjs       Pruebas unitarias de respaldo, restauración, números y versión
tests/diario.mjs         Cierres de golpe en cada paso de una restauración
tests/smoke.mjs          Prueba de humo end-to-end
tests/etapa1.mjs         Pruebas en navegador con una nube falsa
tests/etapa2-unit.mjs    Lógica de la etapa 2: duraciones, cambio de día, finanzas, juntar y botones en línea
tests/etapa2.mjs         Pruebas en navegador de la etapa 2 (memoria llena, reloj, menú, importar)
```

Convenciones: los módulos se comunican por `import`/`export`; el estado compartido vive solo en `state`. Las capas bajas (núcleo, dominio, features) no importan vistas ni modales: llaman a `services`, que `bootstrap.js` completa. El grafo de imports no tiene ciclos. Solo los handlers que el HTML invoca (`onclick="..."`) se exponen en `window`.

## Interfaz de acceso y estado de sincronización

La rama `feature/supabase-schema-v1` incluye una pantalla de inicio de sesión de estilo industrial para CHIAPLAST. El sistema muestra la aplicación detrás de la pantalla de acceso y permite entrar con una sesión válida de Supabase Auth. No se ofrece alta libre de cuentas desde esta pantalla; las cuentas deben existir o ser creadas por el procedimiento autorizado de la organización.

El indicador flotante de la esquina inferior derecha cambia de forma y animación para distinguir conexión, envío, recepción, sincronización completada, error y falta de internet. Al pulsarlo se muestran el detalle del estado, la acción de sincronizar manualmente y el cierre de sesión. Si no hay internet, la aplicación indica que los cambios se conservan localmente y vuelve a intentar sincronizar cuando se recupera la conexión.

La interfaz no constituye por sí sola un control de autorización de base de datos: los permisos reales siguen dependiendo de Supabase Auth y las políticas RLS. Se debe validar la experiencia con una cuenta real antes de fusionar y desplegar.
