// Construye la app web/PWA en dist/: empaqueta src/ con esbuild (sin CDN) y genera el service worker.
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, rm, copyFile, readFile, writeFile, readdir } from 'node:fs/promises';
import { resolve, join, relative } from 'node:path';

const root = resolve('.');
const dist = resolve('dist');
// Número de versión: única fuente, package.json (Android lo lee del mismo archivo en android/app/build.gradle).
const { version: appVersion } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
if (!/^\d+\.\d+\.\d+$/.test(appVersion)) throw new Error('package.json: la versión debe ser del tipo 1.2.0');

await rm(dist, { recursive: true, force: true });
await mkdir(join(dist, 'icons'), { recursive: true });

// 1) JavaScript: un solo bundle IIFE (funciona con file:// en Electron y en el WebView de Android).
await build({
  entryPoints: [join(root, 'src/main.js')],
  bundle: true,
  format: 'iife',
  target: ['es2020'],
  minify: true,
  outfile: join(dist, 'app.js'),
  legalComments: 'none',
  logLevel: 'warning',
  define: {
    __CHIAPLAST_VERSION__: JSON.stringify(appVersion),
    // CHIAPLAST_PRUEBA=1: compilación que no se conecta a la nube (ver src/sync/supabase-sync.js).
    __CHIAPLAST_PRUEBA__: process.env.CHIAPLAST_PRUEBA === '1' ? 'true' : 'false',
  },
});

// 2) Estáticos.
for (const file of ['index.html', 'manifest.webmanifest']) {
  await copyFile(join(root, file), join(dist, file));
}
await copyFile(join(root, 'src/styles/styles.css'), join(dist, 'styles.css'));
await copyFile(join(root, 'src/styles/uniforme.css'), join(dist, 'uniforme.css'));
await mkdir(join(dist, 'fuentes'), { recursive: true });
for (const fuente of await readdir(join(root, 'src/styles/fuentes'))) await copyFile(join(root, 'src/styles/fuentes', fuente), join(dist, 'fuentes', fuente));
for (const icono of ['chiaplast.svg', 'logo-chiaplast.png']) await copyFile(join(root, 'icons', icono), join(dist, 'icons', icono));
// Plano de la planta. El acomodo (plano-datos.js) es información de la empresa y no está en el repositorio: sin él la app arma igual y el botón no sale.
for (const file of ['plano.js', 'plano.css']) await copyFile(join(root, 'src/plano', file), join(dist, file));
const acomodo = join(root, 'src/plano/plano-datos.js');
if (existsSync(acomodo)) {
  const pagina = await readFile(join(dist, 'index.html'), 'utf8'), conPlano = pagina.replace(/<!-- plano-datos:.*?-->/, '<script src="plano-datos.js" defer></script>');
  if (conPlano === pagina) throw new Error('index.html: falta el lugar de plano-datos');
  await copyFile(acomodo, join(dist, 'plano-datos.js'));
  await writeFile(join(dist, 'index.html'), conPlano);
}

// 3) Service worker: lista de precarga = archivos reales de dist; versión = hash del contenido.
async function listFiles(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await listFiles(full));
    else out.push(full);
  }
  return out;
}
const assets = (await listFiles(dist)).map(f => relative(dist, f).split('\\').join('/')).sort();
const hash = createHash('sha256');
for (const a of assets) hash.update(await readFile(join(dist, a)));
const version = hash.digest('hex').slice(0, 12);
const shell = ['./', ...assets.map(a => './' + a)];
const template = await readFile(join(root, 'pwa/sw.template.js'), 'utf8');
const sw = template
  .replace('const CACHE_NAME = CACHE_PREFIX + "__CACHE_VERSION__";', `const CACHE_NAME = CACHE_PREFIX + "${version}";`)
  .replace('const SHELL = __SHELL__;', `const SHELL = ${JSON.stringify(shell, null, 2)};`);
if (sw.includes('__CACHE_VERSION__') || sw.includes('__SHELL__')) throw new Error('Plantilla de service worker sin sustituir');
await writeFile(join(dist, 'sw.js'), sw);

console.log(`Web/PWA app ${appVersion} built in ${dist} (${assets.length} archivos, cache ${version})`);
