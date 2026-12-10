// Read-only CDP audit. No extensions, cache disabled, no network/CPU throttling.
// Usage: node scripts/measure-page-load.mjs [URL] [output.json] [viewport width]
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const url = process.argv[2] || 'http://127.0.0.1:5174/';
const output = process.argv[3];
const width = Number(process.argv[4] || 1440);
const protocol = process.env.AUDIT_PROTOCOL || 'auto';
const profile = await mkdtemp(join(tmpdir(), 'vhn-load-audit-'));
const browser = spawn(process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
  ...(protocol === 'http1' ? ['--disable-http2', '--disable-quic'] : protocol === 'http2' ? ['--disable-quic'] : []),
], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
let socket;
const pending = new Map();
const watchdog = setTimeout(() => browser.kill(), 45000);
try {
  const endpoint = await new Promise((resolve, reject) => {
    browser.once('error', reject);
    browser.once('exit', code => reject(new Error(`Browser exited: ${code}`)));
    browser.stderr.on('data', chunk => {
      const match = chunk.toString().match(/DevTools listening on (ws:\/\/\S+)/);
      if (match) resolve(match[1]);
    });
  });
  socket = new WebSocket(endpoint);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let id = 0;
  const requests = new Map();
  socket.onclose = () => {
    for (const request of pending.values()) request.reject(new Error('Browser closed'));
    pending.clear();
  };
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    const p = message.params;
    if (message.method === 'Network.requestWillBeSent') requests.set(p.requestId, { url: p.request.url, method: p.request.method });
    if (message.method === 'Network.responseReceived') Object.assign(requests.get(p.requestId) || {}, {
      status: p.response.status, protocol: p.response.protocol, headers: p.response.headers, timing: p.response.timing,
    });
    if (message.method === 'Network.loadingFailed') Object.assign(requests.get(p.requestId) || {}, { error: p.errorText });
    const request = pending.get(message.id);
    if (!request) return;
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
  await send('Network.enable', {}, sessionId);
  await send('Network.setCacheDisabled', { cacheDisabled: true }, sessionId);
  await send('Emulation.setDeviceMetricsOverride', { width, height: 1100, deviceScaleFactor: 1, mobile: width < 640 }, sessionId);
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.__loadAudit = { lcp: null, cls: 0 };
    new PerformanceObserver(list => { for (const e of list.getEntries()) window.__loadAudit.lcp = e.startTime; }).observe({type:'largest-contentful-paint',buffered:true});
    new PerformanceObserver(list => { for (const e of list.getEntries()) if (!e.hadRecentInput) window.__loadAudit.cls += e.value; }).observe({type:'layout-shift',buffered:true});
  ` }, sessionId);
  await send('Page.navigate', { url }, sessionId);
  // Fixed measurement window, not an application loading delay. Record incomplete requests too.
  await new Promise(resolve => setTimeout(resolve, 12000));
  const evaluation = await send('Runtime.evaluate', { returnByValue: true, expression: `JSON.stringify({
    url: location.href, title: document.title, heading: document.querySelector('h1')?.textContent,
    viewport: innerWidth, overflow: document.documentElement.scrollWidth > innerWidth,
    navigation: performance.getEntriesByType('navigation')[0]?.toJSON(),
    paints: performance.getEntriesByType('paint').map(e => e.toJSON()),
    observed: window.__loadAudit,
    resources: performance.getEntriesByType('resource').filter(e => /^https?:/.test(e.name)).map(e => e.toJSON())
  })` }, sessionId);
  const report = { timestamp: new Date().toISOString(), cacheDisabled: true, requestedProtocol: protocol, measurementWindowMs: 12000,
    ...JSON.parse(evaluation.result.value), requests: [...requests.values()].filter(r => /^https?:/.test(r.url)) };
  if (output) await writeFile(output, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ url: report.url, width, heading: report.heading, overflow: report.overflow,
    ttfb: report.navigation?.responseStart, dcl: report.navigation?.domContentLoadedEventEnd,
    load: report.navigation?.loadEventEnd, ...report.observed,
    requests: report.requests.length, failures: report.requests.filter(r => r.error).length,
    protocols: [...new Set(report.requests.map(r => r.protocol).filter(Boolean))] }));
} finally {
  clearTimeout(watchdog);
  socket?.close();
  browser.kill();
  await new Promise(resolve => browser.exitCode !== null || browser.signalCode !== null ? resolve() : browser.once('exit', resolve));
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
