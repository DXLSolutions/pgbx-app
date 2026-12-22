// The approved palette and the bundled typeface: a style change must not alter a colour token, add a colour or lose the font.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const FONT = 'vendor/inter-latin-var-5.3.2.woff2';
const PALETTE = {
  'green-900': '#052414', 'green-800': '#0B4A2C', 'green-700': '#12603A', 'green-50': '#EDF4EF',
  'gold-700': '#7E5E10', 'gold-500': '#C8962B', 'gold-300': '#E2B65A', 'gold-50': '#FAF3E2',
  bg: '#F6F4EE', surface: '#FFFFFF', fill: '#EDEAE2', 'fill-2': '#E2DED3',
  text: '#17241C', 'text-2': '#55635A', 'text-3': '#7F8A83', border: 'rgba(23,36,28,.09)', 'border-2': 'rgba(23,36,28,.18)',
  'on-dark': '#FFFFFF', 'on-dark-2': 'rgba(255,255,255,.74)', 'on-dark-3': 'rgba(255,255,255,.54)',
  success: '#1D7744', 'success-bg': '#E4F1E8', warning: '#8A5200', 'warning-bg': '#FAF0DA', danger: '#AE3A28', 'danger-bg': '#F8E7E3',
  info: '#12603A', 'info-bg': '#EAF2EC',
};

test('the approved colour tokens are unchanged', () => {
  const css = read('index.html').match(/<style>([\s\S]*)<\/style>/)[1];
  for (const [k, v] of Object.entries(PALETTE)) assert.deepEqual([...css.matchAll(new RegExp(`--${k}:([^;]+);`, 'g'))].map(m => m[1]), [v], '--' + k);
});

test('the app font is bundled, declared and copied into the native build', () => {
  assert.ok(fs.statSync(FONT).size > 10000);
  for (const f of ['index.html', 'live/index.html', 'demo/index.html']) assert.ok(read(f).includes(`url(/${FONT})`) || read(f).includes(`url("/${FONT}")`), f);
  assert.ok(read('scripts/build.mjs').includes(FONT));
  assert.match(read('vendor/LICENSES.txt'), /Inter \(SIL Open Font License/);
});
