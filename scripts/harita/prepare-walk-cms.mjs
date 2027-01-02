import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const plugin = 'hizliulasim-walk-reports';
const src = join(root, 'wordpress/plugins', plugin);
const out = join(root, '.tmp/walk-cms', plugin);
const leaflet = join(root, 'node_modules/leaflet');
const { version } = JSON.parse(await readFile(join(leaflet, 'package.json'), 'utf8'));
if (version !== '1.9.4') throw Error('Check the Leaflet version in the WordPress plugin before packaging.');

await mkdir(join(root, '.tmp/walk-reports/pending'), { recursive: true, mode: 0o700 });
await mkdir(join(out, 'vendor'), { recursive: true });
for (const file of [plugin + '.php', 'panel.php', 'admin.css', 'admin.js']) {
  await copyFile(join(src, file), join(out, file));
}
for (const file of ['leaflet.js', 'leaflet.css']) {
  await copyFile(join(leaflet, 'dist', file), join(out, 'vendor', file));
}
await copyFile(join(leaflet, 'LICENSE'), join(out, 'vendor/LICENSE'));
console.log(out);
