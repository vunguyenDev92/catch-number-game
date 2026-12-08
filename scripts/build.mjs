import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
const root = process.cwd();
const dist = join(root, 'dist');
const files = [
  ['/index.html', 'text/html; charset=utf-8'],
  ['/style.css', 'text/css; charset=utf-8'],
  ['/game.js', 'text/javascript; charset=utf-8'],
  ['/three.module.js', 'text/javascript; charset=utf-8'],
  ['/assets/village-hero.jpg', 'image/jpeg'],
  ['/assets/binoculars.png', 'image/png'],
  ['/assets/boots.svg', 'image/svg+xml'],
  ['/assets/radar.svg', 'image/svg+xml'],
];
const assets = Object.fromEntries(files.map(([path, type]) => {
  const base64 = readFileSync(join(root, 'web', path.slice(1))).toString('base64');
  return [path, { type, body: base64.match(/.{1,32768}/g) || [] }];
}));
const source = readFileSync(join(root, 'worker/index.js'), 'utf8');
rmSync(dist, { recursive: true, force: true });
mkdirSync(join(dist, 'server'), { recursive: true });
writeFileSync(join(dist, 'server/index.js'), source.replace('__ASSETS__', JSON.stringify(assets)));
console.log('Built Worker and game assets.');
