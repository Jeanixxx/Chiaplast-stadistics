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
- **`PRUEBA-no-instalar-en-planta-apk`**: si no hay secretos. Se instala como «Statistics Prueba», aparte de la app real y con sus propios datos. Abre sin cuenta y nunca se conecta a la nube de trabajo; puede conectarse a una nube de prueba (ver «Tablets (1.7.0)»). No sirve para actualizar.

**No desinstales la app de un equipo de trabajo sin respaldar antes**: desinstalar borra lo que no esté en la nube. La primera vez que se pase de una APK de depuración a la versión final sí hay que desinstalar, porque la firma cambia.

## Versión

El número sale de `package.json` (única fuente) y se ve en el panel de sincronización (esquina inferior derecha). Android calcula `versionCode` a partir de él: 1.8.0 es 10800.

Para avisar de una versión nueva, la app lee `statistics.json` del almacén **privado** `chiaplast-versiones` de Supabase, solo con sesión iniciada. Si no existe, no dice nada. Formato:

```json
{
  "version": "1.8.0",
  "notas": "Qué cambia, en una línea",
  "windows": { "archivo": "Chiaplast-1.8.0.exe", "sha256": "64 caracteres" },
  "android": { "archivo": "chiaplast-1.8.0.apk", "sha256": "64 caracteres" }
}
```

## Probar localmente

Para probar la versión web desde el código fuente: `npm run build` y después sirve la carpeta `dist/` con cualquier servidor HTTP estático (por ejemplo, `python3 -m http.server 8000 --directory dist`). No abras `index.html` con doble clic: el service worker necesita HTTP(S). El usuario final de Windows no necesita hacerlo si utiliza el instalador `.exe`.

## Sincronización Supabase

La aplicación utiliza la URL HTTPS del proyecto Supabase configurada en `src/sync/supabase-sync.js`. Esa URL no debe reemplazarse por `localhost`: localhost es únicamente para el servidor de pruebas local.

La sincronización usa la tabla `public.chiaplast_reportes` y, cuando exista y esté marcada como lista, cambia sola a `public.chiaplast_registros` (ver «Limpiar duplicados y tabla nueva»). Comparte entre sesiones autenticadas fallas/eventos, órdenes de trabajo, preventivos, cambios a la lista de máquinas, tarjetas, chasis, refacciones, historial, registros de personal, rol de comidas, palabras clave, cuadrilla y los valores de Justificación de compras. Se conserva una copia local para trabajar sin conexión; los cambios se envían al recuperar internet e iniciar sesión. Los indicadores, gráficas, disponibilidad calculada, MTBF/MTTR, tendencias y predicciones se calculan en la aplicación y no se guardan como registros centrales. Las eliminaciones se sincronizan mediante marcadores de borrado. Antes de subir se baja todo, por páginas; si la bajada se corta dice «Incompleto, no se subió nada» y no sube. Esta ampliación requiere validar las políticas RLS existentes y probar con dos sesiones antes de considerarla lista para producción.

La clave de cliente configurada es una publishable key. Nunca agregar una clave `service_role` o una clave secreta al HTML, JavaScript o APK. En esta etapa se solicita acceso compartido para todos los usuarios autenticados. Las políticas RLS de la tabla en uso deben permitirles leer y escribir los registros operativos compartidos; no se deben ejecutar aún las migraciones nuevas de `supabase/migrations/`, porque el sincronizador no las usa. Las migraciones son un diseño posterior y requieren revisión y pruebas por separado.

### Identificadores

Cada máquina, persona, ajuste y preventivo tiene un identificador que sale de su nombre o de su captura (`src/domain/uuid.js`), así que dos equipos que no se han visto no suben lo mismo dos veces. Lo demás recibe uno al azar. Lo que ya está en la nube conserva el suyo.

### Limpiar duplicados y tabla nueva

Lo que ya está repetido en la nube se junta en una tabla aparte; la de hoy no se borra ni se cambia. Los pasos, en este orden y con todos los equipos ya en 1.6.0 o más nueva y sincronizados, y si las tablets ya mandan pendientes, desde uno con la 1.8.0 (las anteriores no conservan qué se eliminó, y una tablet podría regresarlo; la 1.5.0 no sabe qué paros ya se juntaron o se separaron, y la 1.4.0 juntaría dos folios de la misma máquina y el mismo día):

1. En Supabase, editor de SQL: `supabase/etapa-3/1-tabla-nueva.sql` y después `supabase/etapa-3/2-cerrar-tabla-vieja.sql`. Desde el segundo, las versiones anteriores siguen abriendo y guardando en su equipo, pero ya no suben.
2. En la app, Base de máquinas, botón **Limpiar duplicados**: «Ensayar» dice cuántos registros hay y cuántos quedarían, sin cambiar nada; «Revisar» pregunta lo que la app no puede decidir; «Pasar a la tabla nueva» comprueba que la de hoy ya esté cerrada, copia, vuelve a leer, compara y solo entonces marca la tabla como lista.
3. Los demás equipos cambian solos en su siguiente sincronización. Lo que un equipo no había subido se sube a la tabla nueva; si choca con algo de la nube, sale en Base de máquinas para elegir.

Para regresar: `supabase/etapa-3/3-regresar.sql` abre otra vez la tabla de hoy y quita la marca de lista, para que ningún otro equipo se pase a la nueva. Un equipo que ya pasó a la nueva no regresa solo. Lo que se capturó en la nueva no se copia a la de antes.

Con las reglas nuevas, cualquier cuenta con sesión puede leer y escribir. Por eso las inscripciones libres y las sesiones anónimas deben estar apagadas en Supabase.

## Compilación y pruebas

```bash
npm ci          # dependencias exactas (lockfile)
npm run build   # genera dist/: bundle JavaScript, HTML, CSS, manifest y service worker
npm test        # unitarias, respaldo, humo y etapas 1 a 7 en Chromium sobre dist/ (requiere Playwright; ver abajo)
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

### Lista única de máquinas

La lista sale de `src/data/catalogo-maquinas.json`, el mismo archivo, byte por byte, que usa la app de tablet. Una prueba revisa su huella. Cada máquina tiene un nombre que no se repite en la planta; la app reconoce los nombres anteriores. Los kg por día que no se conocen quedan como «sin dato», que no es lo mismo que cero, y esa máquina no entra en las cuentas de producción estimada.

Altas, cambios de kg o de área y bajas se guardan como diferencias con esa lista y llegan a los demás equipos. Lo que venía de una lista editada con la 1.3.0 vale en ese equipo, pero no se comparte hasta que alguien lo confirma en Base de máquinas.

La primera vez que se abre la 1.4.0, los datos del equipo se pasan a esta lista: todo o nada y con copia de antes. Base de máquinas enseña las horas de paro por mes antes y después; pueden subir, porque entran máquinas que antes no se contaban. Un paro de «FLEJADORA» que no dice de qué área era cuenta en el total de la planta hasta que alguien diga cuál fue.

### Un solo registro de preventivo

Un preventivo se escribe una vez, en `pmChecks`. El tablero del mes, el plano, la lista del Dashboard, el CSV y el informe PDF lo calculan de ahí (`src/domain/preventivos.js`); ninguno guarda «hecho» aparte.

- **Hecho en el mes**: al menos un preventivo liberado con fecha en ese mes. Una máquina cuenta una vez. «No liberada» se ve aparte y sigue pendiente.
- **Ya se hizo, sin formato**: desde el tablero o el Dashboard queda un registro con solo la máquina y la fecha. Se ve en el tablero, no en «Últimas ejecuciones», y se puede quitar. Lo que se capturó aquí se quita desde su detalle. Un folio no se quita: se corrige en Informes.
- **Marcas de las versiones anteriores**: se siguen viendo, pero ya no se escriben. Quitar una deja un registro que lo dice; el tablero viejo no se toca. Si un mes quedó solo en la memoria de un equipo, el tablero mensual pregunta una vez si se suma. Un equipo con la 1.4.0 no ve en su tablero lo que se registra con esta versión; en sus «Últimas ejecuciones» sí.
- **Lo que no se sabe** dice «Sin dato», nunca cero.
- Los preventivos no entran a paros, MTTR, MTBF ni disponibilidad.

**Traer preventivos de Informes** (en Preventivo, junto a «Últimas ejecuciones») recibe el archivo `Preventivos-Informes-….json`. Primero enseña cuántos son nuevos, corregidos o ya estaban, y guarda todo o nada al confirmar. Traer el mismo archivo otra vez, o en otro equipo, no repite nada. Una corrección llega como revisión del mismo folio y la anterior se puede ver. Un folio que pasa a correctivo se queda en la lista como «Correctivo» y deja de contar. Las fotos y los dibujos de las firmas se quedan en la tablet.

Las listas de puntos están en `src/domain/listas-preventivo.js`. Una lista que ya se usó no se cambia: se agrega otra, porque los registros guardados solo llevan una letra por punto. «Limpiar duplicados» se corre con todos los equipos en la 1.6.0 o más nueva (ver arriba).

### Plano de la planta

En Base de máquinas y en Ficha de máquina hay un botón «Plano de la planta». Colorea cada máquina con los datos del periodo elegido y, al tocarla, abre su ficha. El acomodo de la planta va en `src/plano/plano-datos.js`, el mismo archivo que en Informes. Si se quita, la app arma y funciona igual, sin el botón.

### Deshacer

Deshacer repone solo los registros que se cambiaron en ese equipo. Si otra persona los cambió después, los deja como están y lo dice.

Deshacer la importación de un archivo de Informes quita de la nube solo lo que ese equipo subió. Si otro equipo trajo el mismo preventivo, el suyo se queda y vuelve a aparecer en la siguiente sincronización; cada equipo marca lo que trajo con `_propio`, que no viaja. Una corrección deshecha deja de valer hasta la revisión que se deshizo; una revisión mayor entra normal. El registro lo guarda en `regresos: [{ regresoDe, a, hora }]` y conserva todas sus revisiones.

### Cerrar sesión

Si falta algo por enviar, la app dice qué. Al cerrar sesión los datos se quedan en el equipo. Si ya no falta nada, también ofrece borrarlos del equipo, con un respaldo antes.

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
  core/cerrados.js       Lo que la cuenta con sesión no puede ver y qué pantallas lo usan
  core/convertir.js      Una sola vez: pasa los datos guardados a la lista única, con copia previa
  core/deshacer.js       Deshacer registro por registro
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
  data/catalogo-maquinas.json  Lista única de máquinas (compartida con la app de tablet; no se edita aquí)
  data/registros.js      Qué se comparte y cómo se compara cada registro (puro)
  data/conversion.js     Plan para pasar lo guardado a la lista única (puro)
  data/limpieza.js       Junta los repetidos de la nube y dice qué falta decidir (puro)
  data/cambio-tabla.js   Paso de un equipo a la tabla nueva (puro)
  data/ventanas.js       Junta lo que guardaron dos ventanas abiertas en el mismo equipo (puro)
  data/diario.js         Restauración a prueba de cierres: diario y copia previa en IndexedDB
  domain/catalogo.js     Nombres, áreas, kg y casillas del tablero a partir de la lista única (puro)
  domain/preventivos.js  Registro único de preventivos: qué está hecho, forma compacta, revisiones y archivo de Informes (puro)
  domain/listas-preventivo.js  Puntos que se revisan en cada tipo de equipo (puro)
  domain/uuid.js         Identificador fijo de máquinas, personas y ajustes (puro)
  domain/dates.js        Fechas locales puras (iso, parseLocalDate, now) y qué hacer al cambiar de día
  domain/duracion.js     Lee la duración de un paro (puro)
  domain/finanzas.js     Cálculo de la justificación de compras (puro)
  domain/saneo.js        Limpieza de números en registros que llegan de fuera (puro)
  domain/proxima-falla.js  Cálculo puro de próxima falla (con pruebas unitarias)
  domain/ver-numeros.js  Cómo se escriben horas, MTTR, MTBF, disponibilidad y número de fallas en pantallas y PDF (puro)
  domain/                Reglas de negocio sin DOM: máquinas, clasificación de fallas, producción, predicciones
  features/              Flujos: importación semanal/mensual, equipo, comidas, informes PDF, compras, financiero, limpieza de repetidos, cierre de sesión
  ui/                    Navegación, modales, gráficas
  views/                 Una vista por módulo: dashboard, operaciones, preventivo, historial, backlog...
  tools/maintenance-tools.js  Kanban, recordatorios, notas técnicas, chequeos diarios y preventivo
  features/recibir-preventivos.js  Traer el archivo de preventivos de Informes
  data/buzon.js          Junta lo que mandaron las tablets y lleva hasta dónde se leyó (puro)
  data/dias-vistos.js    Últimos siete días de recorridos vistos, en IndexedDB
  domain/tablets.js      Cómo va cada tablet y cómo se acomoda un día de recorridos (puro)
  views/tablets.js       Tarjeta «Tablets» y recorridos del día
  views/pendientes.js    En qué tablets está cada pendiente y cuáles nacieron en una
  sync/buzon.js          Lecturas del buzón de las tablets; nunca escribe
  sync/consultas.js      Qué respondió la nube: sin red, sin permiso, no existe
  sync/nube-prueba.js    Nube de prueba de la compilación de prueba
  plano/plano.js, plano.css  Dibujo del plano; plano.js es el mismo archivo, byte por byte, que en la app de tablet (features/plano.js decide los colores)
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
tests/etapa3-unit.mjs    Lógica de la etapa 3: lista única, identificadores, conversión, deshacer y limpieza
tests/etapa3.mjs         Pruebas en navegador de la etapa 3 (sincronización, conversión, tabla nueva, cerrar sesión)
tests/plano.mjs          Plano de la planta con un acomodo inventado, y la app sin el acomodo
tests/etapa6-unit.mjs    Lógica de la etapa 6: buzón, avance, tres equipos al azar
tests/etapa6.mjs         Pruebas en navegador de la etapa 6 (tablets, recorridos, cuenta de tablet, nube de prueba)
tests/etapa6-sql.sh      El SQL de la etapa 6 en un PostgreSQL propio y desechable
tests/etapa7-unit.mjs    Lógica de la etapa 7: la regla de los envíos, en qué tablets está, equipos y una tablet al azar
tests/etapa7.mjs         Pruebas en navegador de la etapa 7 (Kanban, Recordatorios, tarjeta «Tablets»)
tests/etapa7-sql.sh      El SQL de la etapa 7; con JSON=json, con la columna como está en la nube de trabajo
tests/permisos-unit.mjs  Costos y comidas por cuenta: sincronización, respaldo, tabla nueva y cuatro equipos al azar; con ANTERIOR=carpeta de la 1.7.0, uno sin actualizar
tests/permisos.mjs       Lo mismo en navegador: menú, informe, respaldo, cambio de cuenta y limpieza
tests/permisos-sql.sh    El SQL de los permisos
tests/datos/envios-casos.json  La regla de los envíos en casos: el mismo archivo, byte por byte, que en la app de tablet
supabase/etapa-3/        Pasos de SQL de la tabla nueva, para correr a mano
supabase/etapa-6/        Pasos de SQL del buzón de las tablets, para correr a mano
supabase/etapa-7/        SQL de los pendientes de las tablets, para correr a mano: 1-pendientes.sql, 2-regresar.sql y 3-tablet-perdida.sql; y de los permisos: 4-costos-y-comidas.sql y 5-abrir-costos-y-comidas.sql
```

Convenciones: los módulos se comunican por `import`/`export`; el estado compartido vive solo en `state`. Las capas bajas (núcleo, dominio, features) no importan vistas ni modales: llaman a `services`, que `bootstrap.js` completa. El grafo de imports no tiene ciclos. Solo los handlers que el HTML invoca (`onclick="..."`) se exponen en `window`.

## Interfaz de acceso y estado de sincronización

La rama `feature/supabase-schema-v1` incluye una pantalla de inicio de sesión de estilo industrial para CHIAPLAST. El sistema muestra la aplicación detrás de la pantalla de acceso y permite entrar con una sesión válida de Supabase Auth. No se ofrece alta libre de cuentas desde esta pantalla; las cuentas deben existir o ser creadas por el procedimiento autorizado de la organización.

El indicador flotante de la esquina inferior derecha cambia de forma y animación para distinguir conexión, envío, recepción, sincronización completada, error y falta de internet. Al pulsarlo se muestran el detalle del estado, la acción de sincronizar manualmente y el cierre de sesión. Si no hay internet, la aplicación indica que los cambios se conservan localmente y vuelve a intentar sincronizar cuando se recupera la conexión.

La interfaz no constituye por sí sola un control de autorización de base de datos: los permisos reales siguen dependiendo de Supabase Auth y las políticas RLS. Se debe validar la experiencia con una cuenta real antes de fusionar y desplegar.

## Paros y números (1.6.0)

Un paro es una sola fila de `events`. Su orden (`workOrders[].paro`) y su renglón del historial (`history[][6]`) llevan su clave, y Fallas y eventos, Órdenes e Historial enseñan el mismo registro. Lo guardado por versiones anteriores se reconoce al leer, sin escribir nada. Todo sale de `src/domain/paros.js`:

- **Paro total:** la suma de todos los paros del periodo. Uno de varios días se reparte entre sus días.
- **MTTR:** horas de las fallas entre el número de fallas con duración.
- **MTBF:** promedio de días entre una falla y la siguiente de la misma máquina.
- **Disponibilidad:** horas que trabaja menos horas de paro, entre horas que trabaja. El periodo en curso se cuenta hasta hoy. El día de descanso del área no es de trabajo: su paro suma horas de paro, pero no baja la disponibilidad.

Falta que la planta confirme tres supuestos, que se contestan en la app, en «Cómo se cuentan los paros»: cuántas horas trabaja cada área al día y qué día descansa (24 h, los 7 días), si un apagón es falla (no) y si dos fallas el mismo día son una o dos (dos). Un paro repetido que se junta sigue guardado con `repetidoDe` y se puede separar.

`src/domain/numeros-anteriores.js` guarda las cuentas de la 1.5.0 para enseñarlas junto a las nuevas durante 31 días; después se puede quitar.

## Tablets (1.7.0)

Las tablets con Informes 1.5.0 pueden dejar en la nube sus preventivos y sus recorridos, y Statistics los lee solo. El archivo «Enviar archivo a Statistics» sigue sirviendo igual. Cada tablet deja sus renglones en un buzón que solo crece (`chiaplast_tablet_envios`); no lee, no cambia y no borra nada.

**Preventivos.** Entran en cada sincronización con las mismas reglas que el archivo: una corrección es una revisión y la anterior se conserva. Al llegar sale «Llegaron 2 preventivos de las tablets». De ahí suben a la tabla de siempre, así que un equipo que sigue en la 1.6.0 también los recibe.

- Lo recibido no es un cambio de la persona: no aparece en Deshacer. Un preventivo o una revisión que se deshizo en un equipo no regresa solo; si hace falta, se trae con el archivo. Una revisión mayor sí entra. Si el que se deshizo nunca llegó a subir y otro equipo lo lee del buzón, ese equipo lo comparte y vuelve, igual que cuando otro equipo trae el mismo archivo.
- Hasta dónde se leyó (`db.buzon`) se guarda junto con los preventivos: o quedan los dos o ninguno. No viaja a la nube ni se toma de un respaldo al juntar; restaurar un respaldo lo regresa y se vuelve a leer desde ahí.
- Siempre se releen los 300 números anteriores, porque la nube puede confirmar un renglón después que otro con número mayor.
- Uno dañado se salta y se dice en la tarjeta «Tablets». Uno de un formato más nuevo también, y se lee solo al actualizar Statistics.
- Si el buzón no existe o falla, la sincronización de siempre sigue igual.

**Tarjeta «Tablets»**, en Preventivo y en Chequeo diario: cada tablet con su última señal, cuántos dijo que le faltan y su versión. Ámbar si le falta enviar, si lleva más de 24 horas sin señal o si todavía no se conecta; gris si está desactivada.

**Recorridos de las tablets**, en Chequeo diario: por día y por área, con las máquinas que tienen falla primero. Se leen de la nube al abrir el día y no se guardan en la base ni en el respaldo. Los últimos siete días vistos quedan en el equipo para verlos sin internet, diciendo de cuándo son.

**Prenderlo**, en este orden:

1. Statistics 1.7.0 puede instalarse antes que nada: sin el buzón, no se nota.
2. En Supabase, Authentication: que las inscripciones libres y las sesiones anónimas estén apagadas. Una cuenta que no esté dada de alta como tablet cuenta como persona y entra a Statistics.
3. En el editor de SQL: `supabase/etapa-6/1-tablets.sql` y después `supabase/etapa-6/2-archivos.sql`. No cambian datos y se pueden correr más de una vez. El segundo deja que cada tablet lea su aviso de versión nueva y nada más del almacén de archivos.
4. `supabase/etapa-6/3-revisar.sql`, que solo lee. **No debe salir ningún renglón que empiece con «ARREGLAR»**: es algo que la cuenta de una tablet también alcanzaría. Se corre otra vez cada que se agregue una tabla, una vista o una función. También enseña qué cuentas entran a Statistics.
5. Crear una cuenta para cada tablet en Authentication > Users y darla de alta en el editor SQL: `select public.chiaplast_alta_tablet('correo', 'Tablet DIM');`. Desde ese momento esa cuenta ya no entra a Statistics: dice «Esta cuenta es de una tablet. Entra con la tuya.».
6. Conectar la tablet desde Informes 1.5.0.

Si después se corre `supabase/etapa-3/1-tabla-nueva.sql`, también le pone el candado a la tabla nueva. Para parar todo, `supabase/etapa-6/4-regresar.sql`: el buzón deja de recibir y lo que llegó se queda.

**Nube de prueba.** En un proyecto nuevo de Supabase, primero `supabase/etapa-6/0-proyecto-de-prueba.sql`, que crea vacía la tabla de Statistics y se niega a correr donde ya exista; después los pasos de arriba. La compilación de prueba no trae escrita la dirección de trabajo y no la acepta. En el panel de sincronización, «Conectar a una nube de prueba» pide la dirección y la clave pública de otro proyecto de Supabase. Al entrar con una cuenta de ese proyecto, los datos de ese dispositivo se suben ahí. La dirección y la clave se guardan solo en el dispositivo y no van en el respaldo.

## Pendientes y recordatorios con las tablets (1.8.0)

Lo que se pone en Kanban y en Recordatorios llega a las tablets con Informes 1.6.0 y suena en ellas. Lo que se pone, se mueve, se termina o se atiende en una tablet regresa solo. Las pantallas siguen en su lugar.

**Cuándo suena en la tablet.** Un recordatorio, a su fecha y hora; sin hora, a las 8:00 a. m. Una tarea con fecha límite, ese día a las 8:00 a. m., si no está terminada. Suena en las tablets del área de su máquina; lo general, en todas. **La tablet recibe los pendientes mientras tiene la app abierta** (al abrir, al volver, al regresar la red y cada 5 minutos); ya que llegó, suena aunque la app esté cerrada. Si llega con su hora ya pasada, no suena: sale «Vencido». En la tablet tienen que estar permitidos los avisos de Informes.

**En qué tablets está.** Cada recordatorio pendiente y cada tarea con fecha límite dicen «Ya está en Tablet DIM» o «Todavía no llega a ninguna tablet», en ámbar si faltan menos de 2 horas. También dicen si no va a sonar: no hay tablets, ninguna es de esa área o la nube todavía no les manda pendientes. Si la tablet avisó que le falta un permiso, dicen «Está en Tablet DIM, pero ahí no suena: falta un permiso en la tablet.», y la tarjeta «Tablets» también. Nunca dicen que sonó, porque no se sabe. Se compara la hora en que cada tablet pidió la lista con la hora en que subió el pendiente (`subidoEn`, en la fila de la nube). Además, la tarjeta «Tablets» solo agrega cuándo recibió pendientes una tablet que no los pide o que lleva más de un día sin pedirlos.

**Lo que llega de una tablet.** Cada cambio es un renglón del buzón con la clase `pendiente`, con su propio avance de lectura (`db.buzon.pendientes`) y las mismas reglas que los preventivos. La regla para aplicarlo (`src/domain/pendientes.js`) es la misma en las dos apps y se prueba con los mismos casos:

- Cada registro lleva el número del último renglón que ya trae (`envio`): repetirlo no cambia nada.
- Si una tarea se movió en los dos lados, queda lo más nuevo: la hora del cambio en la computadora (`estadoEn`) contra la hora en que el de la tablet llegó a la nube. La tablet manda también qué hora tenía el cambio que estaba viendo (`visto`): lo que se hizo después de verlo entra aunque esa computadora tenga el reloj adelantado.
- Lo que se eliminó en Statistics no revive. Desde una tablet solo se elimina lo que nació en una; lleva «De la tablet». De lo que nació en una computadora, una tablet solo cambia si está por hacer, en proceso, terminado o atendido.
- Lo recibido no aparece en Deshacer. Deshacer un movimiento propio cuenta como un cambio nuevo. Deshacer un borrado vuelve a leer el buzón desde ahí: entra lo que las tablets le hicieron mientras no estaba.
- Terminar una tarea atiende los avisos que se programaron para ella en una tablet; si se reabre en Statistics, regresan esos y no los que ya estaban atendidos. Atender uno no termina la tarea. Eliminarla no los quita.
- Una computadora con la 1.7.0 o anterior recibe todo por la tabla de siempre y no estorba, pero no dice en qué tablets está cada uno.

**Prenderlo**, después de los pasos de «Tablets (1.7.0)» y en este orden: primero el SQL, luego las computadoras y al final las tablets.

1. En el editor de SQL: `supabase/etapa-7/1-pendientes.sql`. No cambia datos y se puede correr más de una vez. Si no se ha corrido `supabase/etapa-6/1-tablets.sql`, se detiene y lo dice.
2. Otra vez `supabase/etapa-6/3-revisar.sql`: no debe salir ningún «ARREGLAR».
3. Statistics 1.8.0 en las computadoras.
4. Informes 1.6.0 en las tablets, con los avisos permitidos.

**Si se pierde una tablet**, o alguien más la usa: abre `supabase/etapa-7/3-tablet-perdida.sql` en el editor de SQL, cambia el nombre en la línea marcada y córrelo todo. Esa tablet deja de mandar y de recibir, y los pendientes que puso en las últimas 24 horas se apartan: las demás tablets ya no los ven. No borra nada. Después, cambia la contraseña de esa cuenta en Authentication > Users. Lo que una computadora ya había recogido sigue en Statistics y se elimina ahí.

El orden completo de los SQL en un proyecto de prueba: `etapa-6/0-proyecto-de-prueba.sql`, `etapa-6/1-tablets.sql`, `etapa-6/2-archivos.sql`, `etapa-7/1-pendientes.sql` y `etapa-6/3-revisar.sql`. En la nube de trabajo es el mismo sin el primero. `supabase/etapa-7/3-tablet-perdida.sql` no va en ese orden: solo se corre si se pierde una tablet. Para apagarlo, `supabase/etapa-7/2-regresar.sql`: las tablets dejan de recibir y lo que ya les llegó se queda en ellas.

## Costos y comidas solo para las cuentas que se elijan (1.8.0)

Es opcional. Con todas las computadoras en 1.8.0 y sincronizadas, se corre `supabase/etapa-7/4-costos-y-comidas.sql` en el editor de SQL y se da permiso a cada cuenta, primero a la propia: `select public.chiaplast_dar_permiso('correo');`. Con el primer permiso se cierra para las demás. Para abrirlo a todos otra vez, `supabase/etapa-7/5-abrir-costos-y-comidas.sql`. Ninguno cambia ni borra datos. Una computadora con una versión anterior sigue enseñando lo que ya tenía guardado.

- **Qué deja de ver una cuenta sin permiso:** «Justificación de compras», «Rol de comidas» y su parte del informe PDF. Lo demás sigue en su lugar y el menú dice «Costos y comidas: solo con permiso». Equipo de mantenimiento no cambia. La app le pregunta a la nube en cada sincronización qué está cerrado (`src/core/cerrados.js`): dar o quitar un permiso se nota en la siguiente, sin recargar; con la app a la vista pregunta cada 2 minutos y al volver a la ventana. Sin respuesta vale la última. Sin ninguna, el equipo no pasa a la tabla nueva.
- **Las personas** se siguen compartiendo por Equipo de mantenimiento, sin lo que solo sirve al rol: última fecha, veces asignado, ausencias, turno de noche y capacitación. Con eso se adivina la semana, así que viaja aparte, en el tipo `meal.rol`, una fila por persona (`src/data/registros.js`). El grupo sí se comparte, porque también se captura en Equipo. En la computadora y en los respaldos completos cada persona sigue con todos sus campos. Una nube de antes se acomoda sola cuando sincroniza una cuenta con permiso: primero guarda la fila aparte y en la siguiente vuelta la quita de la persona. Una computadora en 1.7.0 recibe a las personas sin esos campos y lo que mande de ellos ya no cuenta.
- **Lo que ya estaba en el equipo** no se borra: se queda guardado sin enseñarse, no se compara con la nube y no cuenta como pendiente de enviar. Un borrado que no había subido espera. Cuando entra una cuenta con permiso se junta con las reglas de siempre: gana lo más nuevo. Para quitarlo del equipo está «Cerrar sesión y borrar los datos de este equipo», que avisa si queda algo que esa cuenta no ve.
- **Respaldo.** El de una cuenta sin permiso no trae lo cerrado y lo anota (`conteo.sin`). Al importarlo, eso se queda como esté en el equipo. Lleva el formato 2, así que una versión anterior no lo abre y pide actualizar: tomaría lo que falta por vacío. Los respaldos completos siguen igual.
- **Limpiar duplicados** solo lo hace una cuenta que ve todo. La marca de la tabla nueva no dice cuántos registros cerrados hay.
- No protege de quien sepa abrir los datos del navegador en un equipo donde ya estaban guardados.
