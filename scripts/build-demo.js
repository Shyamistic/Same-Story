import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const project = fileURLToPath(new URL('../', import.meta.url));
const result = await build({
  root: path.join(project, 'web'),
  base: './',
  mode: 'demo',
  build: {
    write: false,
    modulePreload: { polyfill: false },
    rollupOptions: { output: { inlineDynamicImports: true } }
  }
});
const { output } = result;
const entry = output.find(file => file.type === 'chunk' && file.isEntry);
const style = output.find(file => file.type === 'asset' && file.fileName.endsWith('.css'));
if (!entry || !style) throw new Error('The demo build did not emit a script and stylesheet.');
const template = await readFile(path.join(project, 'web', 'index.html'), 'utf8');
const inline = template
  .replace('</head>', () => '<style>' + style.source + '</style>\n  </head>')
  .replace('<script type="module" src="/main.js"></script>', () =>
    '<script type="module">' + entry.code.replaceAll(/<\/script/gi, '<\\/script') + '</script>');
const destination = path.join(project, 'demo');
await mkdir(destination, { recursive: true });
await writeFile(path.join(destination, 'same-story.html'), inline);
console.log('Open demo/same-story.html in a browser.');
