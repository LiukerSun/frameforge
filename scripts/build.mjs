import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, 'dist');
const assets = [];
async function copyTree(source, target, include = () => true) {
  await mkdir(path.join(output, target), { recursive: true });
  for (const entry of await readdir(source, { withFileTypes: true })) {
    const from = path.join(source, entry.name);
    const to = path.posix.join(target, entry.name);
    if (entry.isDirectory()) await copyTree(from, to, include);
    else if (include(entry.name)) {
      await cp(from, path.join(output, to));
      assets.push(to);
    }
  }
}
await copyTree(path.join(root, 'app'), '');
await copyTree(path.join(root, 'node_modules/@ffmpeg/ffmpeg/dist/esm'), 'vendor/api', name => name.endsWith('.js'));
await copyTree(path.join(root, 'node_modules/@ffmpeg/core/dist/esm'), 'vendor/core');
await copyTree(path.join(root, 'node_modules/libheif-js/libheif-wasm'), 'vendor/heif',
  name => ['libheif.js', 'libheif.wasm', 'LICENSE'].includes(name));
const bunny = path.join(root, 'node_modules/mediabunny');
await mkdir(path.join(output, 'vendor/mediabunny'), { recursive: true });
for (const [source, target] of [['dist/bundles/mediabunny.min.mjs', 'mediabunny.js'], ['LICENSE', 'LICENSE']]) {
  const asset = 'vendor/mediabunny/' + target;
  await cp(path.join(bunny, source), path.join(output, asset));
  assets.push(asset);
}
const template = await readFile(path.join(root, 'scripts/sw.template.js'), 'utf8');
const hash = createHash('sha256').update(template);
for (const asset of assets.sort()) hash.update(asset).update(await readFile(path.join(output, asset)));
const version = hash.digest('hex').slice(0, 16);
await writeFile(path.join(output, 'sw.js'), template.replace('__VERSION__', version).replace('/*__ASSETS__*/ []', JSON.stringify(assets)));
console.log('Built ' + assets.length + ' offline assets in ' + output);
