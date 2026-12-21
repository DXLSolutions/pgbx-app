// The files the customer app is made from, shared by the build and its test (tests/build.test.mjs). Their hash is
// written into the production bundle, so the test can tell when live/app.js is older than the code.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const walk = (root, dir) => fs.readdirSync(path.join(root, dir), { withFileTypes: true })
  .flatMap(e => (e.isDirectory() ? walk(root, path.join(dir, e.name)) : e.name.endsWith('.js') ? [path.join(dir, e.name).split(path.sep).join('/')] : []));
// app.js and its modules in src/ (sorted, so the order doesn't depend on how the disk lists them)
export const appModules = root => ['app.js', ...walk(root, 'src').sort()];
// everything that goes into the production bundle
export const sourceFiles = root => [...appModules(root), 'live.js', 'vendor/htm-preact-standalone-3.1.1.module.js'];
export const sourceHash = root => crypto.createHash('sha256').update(sourceFiles(root).map(f => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n')).join('\0')).digest('hex').slice(0, 16);
