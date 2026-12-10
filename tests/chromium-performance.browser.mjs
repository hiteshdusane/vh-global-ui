import { homeScenario } from './home-performance-scenario.mjs';
import { glassScenario } from './glass-effects-scenario.mjs';
// Run against Vite preview. TEST_URL defaults to localhost:5174.
// Optional: --mobile, --scroll-only; CHROME_PATH also supports Edge.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const profile = await mkdtemp(join(tmpdir(), 'vhn-production-browser-'));
const browser = spawn(process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
let socket;
const watchdog = setTimeout(() => { console.error('Browser verification timed out'); browser.kill(); process.exitCode = 1; }, 30000);
try {
  const endpoint = await new Promise((resolve, reject) => {
    browser.once('error', reject);
    browser.once('exit', (code) => reject(new Error(`Browser exited: ${code}`)));
    browser.stderr.on('data', (chunk) => {
      const match = chunk.toString().match(/DevTools listening on (ws:\/\/\S+)/);
      if (match) resolve(match[1]);
    });
  });
  socket = new WebSocket(endpoint);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let id = 0;
  const pending = new Map();
  socket.onclose = () => {
    for (const request of pending.values()) request.reject(new Error('Browser connection closed'));
    pending.clear();
  };
  const events = new Map();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    events.get(message.method)?.(message.params);
    if (!message.id) return;
    const request = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) request.reject(new Error(JSON.stringify(message.error)));
    else request.resolve(message.result);
  };
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    pending.set(++id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params, sessionId }));
  });
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Page.enable', {}, sessionId);
  if (process.argv.includes('--fixture-api')) {
    // Keep route/enquiry regressions testable without a live catalogue or CORS changes.
    const category = { productMainCategoryId: 'fixture-main', name: 'Cocopeat' };
    const subcategory = { productSubCategoryId: 'fixture-sub', name: 'Blocks', productMainCategory: category };
    const product = { productId: 'fixture-product', name: 'Cocopeat block', shortDescription: 'Catalogue fixture',
      longDescription: 'Fixture product details', price: 100, minimumQuantity: 10,
      productSubCategory: subcategory, primaryImageUrl: '/images/cocopeat-process-blocks.webp', additionalImageUrls: [] };
    const origin = new URL(process.env.TEST_URL || 'http://127.0.0.1:5174').origin;
    events.set('Fetch.requestPaused', async ({ requestId, request }) => {
      const path = new URL(request.url).pathname;
      const data = path.endsWith('/main-category') ? [category]
        : path.includes('sub-category') ? { content: [subcategory], totalCount: 1, totalPages: 1 }
        : path.endsWith('/all') ? { content: [product], totalCount: 1, totalPages: 1 } : product;
      await send('Fetch.fulfillRequest', { requestId, responseCode: 200,
        responseHeaders: [
          { name: 'Content-Type', value: 'application/json' },
          { name: 'Access-Control-Allow-Origin', value: origin },
          { name: 'Access-Control-Allow-Methods', value: 'GET, POST, OPTIONS' },
          { name: 'Access-Control-Allow-Headers', value: 'content-type' },
        ], body: Buffer.from(JSON.stringify({ success: true, data })).toString('base64'),
      }, sessionId);
    });
    await send('Fetch.enable', { patterns: [{ urlPattern: '*://*/api/v1/products/*' }] }, sessionId);
  }
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  const width = process.argv.includes('--mobile') ? 390 : 1440;
  await send('Emulation.setDeviceMetricsOverride', { width, height: 1100, deviceScaleFactor: 1, mobile: width < 640 }, sessionId);
  if (process.argv.includes('--reduced-motion')) await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }, sessionId);
  await send('Page.navigate', { url: process.env.TEST_URL || 'http://127.0.0.1:5174' }, sessionId);
  const result = JSON.parse(await evaluate(process.argv.includes('--glass-audit') ? `(${glassScenario})(${width}, ${process.argv.includes('--navigation-theme')})` : `(${homeScenario})(${width}, ${process.argv.includes('--scroll-only')})`));
  if (!process.argv.includes('--glass-audit')) assert.equal(result.overflow, false, 'Horizontal overflow');
  if (process.argv.includes('--fixture-api') && !process.argv.includes('--glass-audit')) {
    assert.equal(result.products, 1, 'Fixture catalogue must render a product');
    result.directRoutes = [];
    for (const [path, selector] of [
      ['/products/fixture-product', '.product-detail-page'],
      ['/cocopeat-specs?q=fixture', '#cocopeat-expertise'],
      ['/contact', '.contact-rich'],
    ]) {
      await send('Page.navigate', { url: new URL(path, process.env.TEST_URL || 'http://127.0.0.1:5174').href }, sessionId);
      const page = await evaluate(`(async () => {
        const deadline = performance.now() + 8000;
        while (!document.querySelector(${JSON.stringify(selector)})) {
          if (performance.now() > deadline) throw new Error('Direct route failed');
          await new Promise(requestAnimationFrame);
        }
        for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame);
        return { path: location.pathname, hash: location.hash, search: location.search,
          mainCount: document.querySelectorAll('main').length,
          overflow: document.documentElement.scrollWidth > innerWidth };
      })()`);
      assert.equal(page.mainCount, 1, 'Resolved route must have one main landmark');
      assert.equal(page.overflow, false, 'Direct route horizontal overflow');
      if (path.startsWith('/cocopeat-specs')) {
        assert.equal(page.path, '/about');
        assert.equal(page.hash, '#cocopeat-expertise');
        assert.equal(page.search, '?q=fixture');
      }
      result.directRoutes.push(page);
    }
  }
  console.log(JSON.stringify({ browser: process.env.CHROME_PATH || 'Chrome', width, ...result }));
  if (process.argv.includes('--screenshots')) {
    await evaluate('window.scrollTo({top: 0, behavior: "instant"})');
    const screenshot = await send('Page.captureScreenshot', { format: 'png' }, sessionId);
    const output = join(tmpdir(), `vhn-glass-chrome-${width}.png`);
    await writeFile(output, Buffer.from(screenshot.data, 'base64'));
    console.log('Screenshot:', output);
  }
} finally {
  clearTimeout(watchdog);
  socket?.close();
  browser.kill();
  await new Promise(resolve => browser.exitCode !== null || browser.signalCode !== null ? resolve() : browser.once('exit', resolve));
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
