// Production build of the customer app: same code as the demo, switched to the real API with every demo shortcut,
// sample record and prototype label removed (see BUILD in app.js).
//
//   npm run build:app ->  dist/          self-contained web app for the native projects (mobile/, Capacitor webDir)
//                       live/index.html  the production web app at /live on the same Vercel deployment
//
// The demo stays at / for presentations. Options: --api https://api.example.com  sets the server the native app calls
// (default: apiOrigin in app.config.json).
//
// The production app is one minified file (app.js, its modules in src/, live.js and the Preact/htm library) with the
// build fixed to production, so most demo-only code is dropped and the phone loads one small script instead of thirty.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { config } from './apply-config.mjs';            // also writes app.config.json into every file that needs it
import { sourceHash } from './sources.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = k => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : undefined; };
const api = arg('api') || config.apiOrigin;
if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(api)) { console.error('--api must be an https origin without a path'); process.exit(1); }

// BUILD and LIVE become build-time constants (`define`), so every `!LIVE && …` and `LIVE ? … : demo` branch is removed.
// For that they must be free names while each module is parsed: this plugin takes them out of every module's import from
// src/env.js, and out of env.js itself. (Left as imports, esbuild would only put the value in after removing dead code,
// and the demo-only code would stay in the bundle.)
const ENV = path.join(ROOT, 'src', 'env.js');
const ENV_IMPORT = /^import \{([^}]*)\} from ('(?:\.\.?\/)+(?:src\/)?env\.js');\n/m;
const productionEnv = {
  name: 'production-env',
  setup(b) {
    b.onLoad({ filter: /\.js$/ }, async a => {
      if (!a.path.startsWith(ROOT + path.sep) || a.path.startsWith(path.join(ROOT, 'node_modules'))) return undefined;
      // (line endings normalised: a Windows checkout has CRLF, and the patterns below expect \n)
      const src = (await fs.promises.readFile(a.path, 'utf8')).replace(/\r\n/g, '\n');
      if (a.path === ENV) {
        const fixed = src.replace(/const BUILD = [^\n]+\nconst LIVE = BUILD === 'production';\n/, '').replace(/^export \{ LIVE, /m, 'export { ');
        if (/const (BUILD|LIVE) =|export \{[^}]*\b(BUILD|LIVE)\b/.test(fixed)) throw new Error('src/env.js: the BUILD / LIVE lines changed; update scripts/build.mjs');
        return { contents: fixed, loader: 'js' };
      }
      const m = src.match(ENV_IMPORT);
      if (!m) return undefined;
      const keep = m[1].split(',').map(n => n.trim()).filter(n => n && n !== 'LIVE' && n !== 'BUILD');
      return { contents: src.replace(ENV_IMPORT, keep.length ? `import { ${keep.join(', ')} } from ${m[2]};\n` : ''), loader: 'js' };
    });
  },
};
async function bundle() {
  const r = await esbuild.build({ entryPoints: [path.join(ROOT, 'app.js')], bundle: true, minify: true, format: 'esm', plugins: [productionEnv],
    define: { LIVE: 'true', BUILD: '"production"' },
    target: ['es2020', 'safari14'], write: false, legalComments: 'none', logLevel: 'warning' });
  if (r.warnings.length) throw new Error('esbuild warnings: fix them in app.js / src first');
  return `/* PGBX ${config.version} (${config.build}) · production build of app.js, src/, live.js and htm-preact (licences: vendor/LICENSES.txt) · source ${sourceHash(ROOT)} */\n` + r.outputFiles[0].text;
}
const prodJs = await bundle();
// Firebase login (email and Google): its own file, loaded by live.js only on the login screen when the server uses Firebase
async function firebaseBundle() {
  const r = await esbuild.build({ entryPoints: [path.join(ROOT, 'firebase-login.js')], bundle: true, minify: true, format: 'esm',
    target: ['es2020', 'safari14'], write: false, legalComments: 'none', logLevel: 'warning' });
  return `/* PGBX ${config.version} (${config.build}) · Firebase login (firebase-login.js + Firebase JS SDK, Apache-2.0) */\n` + r.outputFiles[0].text;
}
const fbJs = await firebaseBundle();
// Google's servers the Firebase login talks to: Firebase Auth, its Google sign-in window and reCAPTCHA
export const FIREBASE_CSP = {
  script: 'https://www.google.com https://www.gstatic.com https://apis.google.com',
  connect: 'https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com https://www.google.com',
  frame: 'https://www.google.com https://recaptcha.google.com https://pgbx-ac0f5.firebaseapp.com',
  img: 'https://www.gstatic.com https://www.google.com',
};

function production(html, { assetBase }) {
  let out = html
    .replace('<meta name="pgbx-build" content="demo">', `<meta name="pgbx-build" content="production">\n<meta name="pgbx-api" content="${api}">`)
    .replace(/<meta name="description" content="[^"]*">/, '<meta name="description" content="PGBX: buy 999.0 gold and silver at live prices, hold it in your wallet and collect it at PGBX dealers.">')
    .replace(/<div class="page-caption">[^<]*<\/div>\n?/, '')
    .replace('<script type="module" src="app.js"></script>', `<script type="module" src="${assetBase}app.js"></script>`)
    .replace(/<!-- the app's modules[^>]*-->\n?/, '')
    .replace(/<link rel="modulepreload" href="[^"]+">\n?/g, '');                 // everything is in the one bundle
  if (!out.includes('content="production"') || !out.includes(`src="${assetBase}app.js"`)) throw new Error('index.html changed: update scripts/build.mjs');
  return out;
}
const index = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').replace(/\r\n/g, '\n');   // the same result on Windows

// dist/: everything the native app bundles
const dist = path.join(ROOT, 'dist');
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(path.join(dist, 'vendor'), { recursive: true });
fs.writeFileSync(path.join(dist, 'index.html'), production(index, { assetBase: '' }));
fs.writeFileSync(path.join(dist, 'app.js'), prodJs);
fs.writeFileSync(path.join(dist, 'firebase-login.js'), fbJs);
for (const f of ['favicon.svg', 'vendor/LICENSES.txt']) fs.copyFileSync(path.join(ROOT, f), path.join(dist, f));
// PGBX_PUSH lists the platforms whose push setup is complete (e.g. "android,ios"); empty means push stays off.
const push = String(process.env.PGBX_PUSH || '').split(',').map(x => x.trim()).filter(x => ['android', 'ios'].includes(x)).join(',');
fs.writeFileSync(path.join(dist, 'bridge.js'), fs.readFileSync(path.join(ROOT, 'mobile', 'bridge.js'), 'utf8').replace('__PGBX_PUSH__', push));
// The native app has no server to send security headers, so its policy is in the page: scripts only from the app
// itself (plus Cloudflare's human check when PGBX switches it on), network only to the PGBX API. (No frame-ancestors:
// browsers ignore it in a <meta> policy and log an error; nothing can frame the app's WebView anyway.)
const csp = `default-src 'self'; script-src 'self' https://challenges.cloudflare.com ${FIREBASE_CSP.script}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: ${FIREBASE_CSP.img}; connect-src ${api} ${FIREBASE_CSP.connect}; frame-src https://challenges.cloudflare.com ${FIREBASE_CSP.frame}; base-uri 'self'; form-action 'none'; object-src 'none'`;
const withBridge = fs.readFileSync(path.join(dist, 'index.html'), 'utf8')
  .replace('<link rel="icon" href="/favicon.svg"', '<link rel="icon" href="favicon.svg"')
  .replace(/<link rel="manifest"[^>]*>\n?/, '')
  .replace(/<link rel="apple-touch-icon"[^>]*>\n?/, '')
  .replace('<meta charset="utf-8">', `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="${csp}">`)
  .replace('<script type="module" src="app.js"></script>', '<script type="module" src="bridge.js"></script>\n<script type="module" src="app.js"></script>');
fs.writeFileSync(path.join(dist, 'index.html'), withBridge);

// live/: the production web app, with its own bundle at /live/app.js
fs.mkdirSync(path.join(ROOT, 'live'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'live', 'app.js'), prodJs);
fs.writeFileSync(path.join(ROOT, 'live', 'firebase-login.js'), fbJs);
fs.writeFileSync(path.join(ROOT, 'live', 'manifest.webmanifest'), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8')), start_url: '/live/', scope: '/live/' }, null, 2) + '\n');
fs.writeFileSync(path.join(ROOT, 'live', 'index.html'), production(index, { assetBase: '/live/' }).replace('href="/manifest.webmanifest"', 'href="/live/manifest.webmanifest"').replace('<title>PGBX</title>', '<title>PGBX</title>\n<!-- Generated by scripts/build.mjs from index.html. Do not edit. -->'));

// demo/: the clickable demo at /demo, the same page as index.html with absolute addresses. vercel.json sends / to /live,
// so visitors get the real app. No web manifest and no search engines: nobody should install or find the demo by mistake.
const demo = index.replace(/<link rel="manifest"[^>]*>\n?/, '<meta name="robots" content="noindex, nofollow">\n')
  .replace(/(<link rel="modulepreload" href="|<script type="module" src=")(?!\/)/g, '$1/')
  .replace('<title>PGBX</title>', '<title>PGBX demo</title>\n<!-- Generated by scripts/build.mjs from index.html. Do not edit. -->');
if (!demo.includes('src="/app.js"') || !demo.includes('<title>PGBX demo</title>') || !demo.includes('noindex')) throw new Error('index.html changed: update scripts/build.mjs');
fs.mkdirSync(path.join(ROOT, 'demo'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'demo', 'index.html'), demo);
console.log(`Built dist/ (native, API ${api}), demo/ and live/ (web): ${config.appId} ${config.version} (${config.build}), app ${Math.round(prodJs.length / 1024)} KB, Firebase login ${Math.round(fbJs.length / 1024)} KB`);
