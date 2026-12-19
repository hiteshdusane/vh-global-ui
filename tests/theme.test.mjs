import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';

async function loadTheme(value) {
  const result = await build({
    entryPoints: ['src/theme.ts'], bundle: true, write: false, format: 'cjs',
    define: { 'import.meta.env.VITE_SITE_THEME': JSON.stringify(value) ?? 'undefined' },
  });
  const properties = new Map();
  const root = { dataset: {}, style: { setProperty: (name, color) => properties.set(name, color) } };
  const context = { module: { exports: {} }, document: { documentElement: root } };
  runInNewContext(result.outputFiles[0].text, context);
  return { api: context.module.exports, root, properties };
}

function luminance(hex) {
  const channels = hex.slice(1).match(/../g).map((value) => {
    const channel = parseInt(value, 16) / 255;
    return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
  });
  return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
}

test('missing and unknown deployment flags preserve glass without overriding its colors', async () => {
  for (const value of [undefined, '', 'unknown', 'frosted-glass']) {
    const { api, root, properties } = await loadTheme(value);
    api.initializeTheme();
    assert.equal(api.siteTheme, 'frosted-glass');
    assert.equal(root.dataset.theme, 'frosted-glass');
    assert.equal(properties.size, 0);
  }
});

test('deployment selection is normalized and applies before rendering, at the document root', async () => {
  const { api, root, properties } = await loadTheme(' MATERIAL-EXPRESSIVE ');
  api.initializeTheme();
  assert.equal(root.dataset.theme, 'material-expressive');
  assert.ok(properties.size > 20);
  for (const value of properties.values()) assert.match(value, /^#[0-9a-f]{6}$/i);
});

test('both Material schemes meet AA contrast for their text and surface role pairs', async () => {
  for (const theme of ['material-expressive', 'tonal-spot']) {
    const { api, properties } = await loadTheme(theme);
    api.initializeTheme();
    for (const [background, foreground] of [
      ['primary', 'on-primary'], ['primary-container', 'on-primary-container'],
      ['secondary-container', 'on-secondary-container'], ['tertiary-container', 'on-tertiary-container'],
      ['surface', 'on-surface'], ['surface-container-high', 'on-surface-variant'],
      ['inverse-surface', 'inverse-on-surface'], ['error-container', 'on-error-container'],
    ]) {
      const values = [background, foreground].map((role) => luminance(properties.get(`--md-sys-color-${role}`)));
      const contrast = (Math.max(...values) + .05) / (Math.min(...values) + .05);
      assert.ok(contrast >= 4.5, `${theme}: ${foreground} on ${background} has ${contrast.toFixed(2)} contrast`);
    }
  }
});

test('Expressive and Tonal Spot produce distinct palettes', async () => {
  const expressive = await loadTheme('material-expressive');
  const tonal = await loadTheme('tonal-spot');
  expressive.api.initializeTheme();
  tonal.api.initializeTheme();
  assert.notEqual(expressive.properties.get('--md-sys-color-primary'), tonal.properties.get('--md-sys-color-primary'));
  assert.notEqual(expressive.properties.get('--md-sys-color-tertiary-container'), tonal.properties.get('--md-sys-color-tertiary-container'));
});
