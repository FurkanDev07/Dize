// Arayüz, yazı tipleri ve Monaco işçileri bağlantısız çalışan tek bir HTML olur.
import * as esbuild from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
process.chdir(path.dirname(fileURLToPath(import.meta.url)));
const read = p => readFile(p, 'utf8');
const fileData = async p => (await readFile(p)).toString('base64');
const buildConfig = {
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'chrome112',
  charset: 'utf8',
  minify: true,
  treeShaking: true,
  legalComments: 'none',
  write: false,
  loader: { '.ttf': 'dataurl', '.woff2': 'dataurl', '.png': 'dataurl', '.svg': 'dataurl' },
  define: { 'import.meta.url': '"https://dize.invalid/"' },
};
const workers = {};
for (const [name, p] of Object.entries({
  editor: 'editor/editor.worker',
  ts: 'language/typescript/ts.worker',
  css: 'language/css/css.worker',
  html: 'language/html/html.worker',
  json: 'language/json/json.worker',
})) {
  const result = await esbuild.build({
    ...buildConfig,
    entryPoints: [`node_modules/monaco-editor/esm/vs/${p}.js`],
    outfile: `${name}.js`,
  });
  const js = result.outputFiles.find(f => f.path.endsWith('.js'));
  workers[name] = gzipSync(js.contents, { level: 9, mtime: 0 }).toString('base64');
  console.log(name + ' worker', js.contents.length, '->', workers[name].length);
}
const iconMap = {};
for (const name of new Set((await read('src/simgeler.txt')).trim().split(/\s+/).filter(Boolean))) {
  const file = await read(`node_modules/lucide-static/icons/${name}.svg`);
  iconMap[name] = file
    .slice(file.indexOf('>', file.indexOf('<svg')) + 1, file.lastIndexOf('</svg>'))
    .replace(/>\s+</g, '><')
    .trim();
}
const samples = {};
for (const name of [
  'assets/palet.svg',
  'src/utils/pano.js',
  'src/main.js',
  'sunucu.py',
  'src/style.css',
  '.gitignore',
  'index.html',
  'package.json',
  'README.md',
]) {
  samples[name] = (await read('../Ornek/palet-studio/' + name)).replace(/\r\n/g, '\n');
}
for (const name of ['assets/daglar.webp', 'assets/gun-batimi.webm']) {
  const data = await readFile('../Ornek/palet-studio/' + name);
  samples[name] = { data: data.toString('base64'), size: data.length };
}
const notices = [await read('Bildirimler.txt')];
for (const doc of [
  '@xterm/xterm/LICENSE',
  '@xterm/addon-fit/LICENSE',
  'monaco-editor/LICENSE',
  'monaco-editor/ThirdPartyNotices.txt',
  '@vscode/diff/LICENSE',
  'dompurify/LICENSE',
  'marked/LICENSE.md',
  'lucide-static/LICENSE',
  'fflate/LICENSE',
  '@fontsource-variable/inter/LICENSE',
  '@fontsource-variable/jetbrains-mono/LICENSE',
]) {
  notices.push(doc + '\n\n' + (await read('node_modules/' + doc)).trim());
}
const noticeText = notices
  .join('\n\n━━━━━━━━━━━━━━━━━━━━━━━\n\n')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;');
const plugin = {
  name: 'dize-assets',
  setup(b) {
    b.onResolve({ filter: /^dize:assets$/ }, () => ({ path: 'maps.js', namespace: 'dize' }));
    b.onLoad({ filter: /.*/, namespace: 'dize' }, () => ({
      loader: 'js',
      contents: `export const icons=${JSON.stringify(iconMap)};export const samples=${JSON.stringify(samples)};export const scripts=${JSON.stringify(workers)};`,
    }));
  },
};
const app = await esbuild.build({
  ...buildConfig,
  entryPoints: ['src/app.js'],
  outfile: 'app.js',
  plugins: [plugin],
});
let js = app.outputFiles.find(f => f.path.endsWith('.js')).text;
let css = app.outputFiles.find(f => f.path.endsWith('.css'))?.text || '';
const ranges = {
  latin:
    'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2190-21FF,U+2212,U+2215,U+FEFF,U+FFFD',
  'latin-ext':
    'U+0100-0130,U+0132-0151,U+0154-02AF,U+02B0-02FF,U+0300-0303,U+0305-0307,U+0309-0328,U+032A-036F,U+1E00-1EFF,U+20A0-20AB,U+20AD-20C0',
};
for (const [font, folder] of [
  ['Inter', 'inter'],
  ['JetBrains Mono', 'jetbrains-mono'],
])
  for (const key of Object.keys(ranges)) {
    const data = await fileData(
      `node_modules/@fontsource-variable/${folder}/files/${folder}-${key}-wght-normal.woff2`
    );
    css += `@font-face{font-family:'${font}';font-style:normal;font-weight:100 900;font-display:swap;src:url(data:font/woff2;base64,${data}) format('woff2');unicode-range:${ranges[key]}}`;
  }
css += '\n' + (await read('src/style.css')) + '\n' + (await read('src/extras.css'));
const logo = (await read('src/logo.svg')).trim();
const html = (await read('src/shell.html'))
  .replaceAll('<!--LOGO-->', () => logo)
  .replace('FAVICON', () => `data:image/svg+xml;base64,${Buffer.from(logo).toString('base64')}`)
  .replace('<!--NOTICES-->', () => noticeText)
  .replace('/*STYLE*/', () => css.replace(/<\/style/gi, '<\\/style'))
  .replace('/*SCRIPT*/', () =>
    js.replace(/<script/gi, x => '\\x3c' + x.slice(1)).replace(/<\/script/gi, '<\\/script')
  );
await mkdir('../Dize/Assets', { recursive: true });
await writeFile('../Dize/Assets/Dize.html', html);
console.log('Arayüz:', Buffer.byteLength(html), 'bayt');
