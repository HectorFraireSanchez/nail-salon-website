import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import { createRequire } from 'node:module';
import test from 'node:test';
import { portalHtml } from '../portal.mjs';

test('mobile viewport: batch upload, consent, optimized JPEG, duplicate, show/hide and deletion', {
  skip: !process.env.PHOTO_BROWSER_TEST && 'Run with PHOTO_BROWSER_TEST=1 after installing Playwright + Chromium.',
}, async t => {
  const require = createRequire(import.meta.url);
  const { chromium, devices } = require('playwright');
  const browser = await chromium.launch({ executablePath: process.env.PORTAL_CHROMIUM || undefined });
  t.after(() => browser.close());
  const photos = new Map();
  const payloads = [];
  const routes = {
    '/photo-studio/': ['text/html', portalHtml()],
    '/photo-studio/app.css': ['text/css', await readFile(new URL('../portal.css', import.meta.url))],
    '/photo-studio/app.js': ['text/javascript', await readFile(new URL('../portal-client.mjs', import.meta.url))],
  };
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const json = (status, value) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(value));
      };
      const route = routes[url.pathname];
      if (route) {
        res.writeHead(200, { 'Content-Type': route[0], 'Content-Security-Policy': "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; img-src 'self' blob:; style-src 'self'; frame-ancestors 'none'; form-action 'self'" });
        res.end(route[1]);
      } else if (url.pathname === '/photo-studio/api/photos' && req.method === 'GET') {
        const ordered = [...photos.values()].reverse();
        const offset = Number(url.searchParams.get('offset') || 0);
        json(200, { photos: ordered.slice(offset, offset + 1), nextOffset: ordered.length > offset + 1 ? offset + 1 : null });
      } else if (url.pathname === '/photo-studio/api/photos' && req.method === 'POST') {
        const form = await new Request('http://localhost', { method: 'POST', headers: req.headers, body: req, duplex: 'half' }).formData();
        const id = form.get('sourceHash');
        if (photos.has(id)) return json(409, { error: 'Already uploaded.' });
        payloads.push(form);
        const photo = { id, status: 'published', detail: form.get('alt'), alt: form.get('alt'), category: form.get('category'), createdAt: Date.now() };
        photos.set(id, photo);
        json(201, { photo });
      } else if (/^\/photo-studio\/api\/photos\/[0-9a-f]+$/.test(url.pathname)) {
        const id = url.pathname.split('/').at(-1);
        if (req.method === 'PATCH') {
          const parts = [];
          for await (const chunk of req) parts.push(chunk);
          const photo = { ...photos.get(id), ...JSON.parse(Buffer.concat(parts)) };
          photos.set(id, photo);
          json(200, { photo });
        } else if (req.method === 'DELETE') {
          photos.delete(id);
          res.writeHead(204).end();
        } else json(405, { error: 'Method not allowed' });
      } else res.writeHead(404).end();
    } catch (error) { res.writeHead(500).end(error.message); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const page = await browser.newPage({ ...devices['iPhone 13'], defaultBrowserType: undefined });
  t.after(() => page.close());
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('http://127.0.0.1:' + server.address().port + '/photo-studio/');
  const visible = selector => page.locator(selector).waitFor({ state: 'visible' });
  await page.getByText('No studio photos yet.').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);

  const source = buffers => buffers.map(([name, content]) => ({ name, mimeType: 'image/png', buffer: Buffer.from(content, 'base64') }));
  const fixtures = source(await page.evaluate(() => [['first.png', 1800, 1200, '#f4e8e5'], ['second.png', 1200, 1800, '#743f44']].map(([name, width, height, color]) => {
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, width, height);
    return [name, canvas.toDataURL('image/png').split(',').at(-1)];
  })));
  const picker = page.locator('#photos');
  await picker.setInputFiles(fixtures);
  await visible('#queue');
  assert.equal(await page.locator('#publish').isDisabled(), true);
  await page.locator('#queue summary').first().click();
  await page.getByLabel('Service for first.png').selectOption('manicure');
  await page.getByLabel('Description for first.png').fill('Soft rose manicure');
  await page.locator('#consent').check();
  await page.locator('#publish').click();
  await page.getByText('2 photos published.').waitFor();
  assert.equal(payloads.length, 2);
  assert.equal(payloads[0].get('consent'), 'yes');
  assert.equal(payloads[0].get('category'), 'manicure');
  assert.equal(payloads[0].get('alt'), 'Soft rose manicure');
  assert.match(payloads[0].get('sourceHash'), /^[a-f0-9]{64}$/);
  const variants = [];
  for (const key of ['small', 'large']) {
    const file = payloads[0].get(key);
    assert.equal(file.type, 'image/jpeg');
    const bytes = Buffer.from(await file.arrayBuffer());
    assert.equal(bytes.subarray(0, 2).toString('hex'), 'ffd8');
    variants.push(bytes.toString('base64'));
  }
  assert.deepEqual(await page.evaluate(async variants => {
    return Promise.all(variants.map(async data => {
      const image = await createImageBitmap(new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], { type: 'image/jpeg' }));
      const size = [image.width, image.height];
      image.close();
      return size;
    }));
  }, variants), [[480, 320], [1440, 960]]);

  await page.getByRole('button', { name: 'Load older photos' }).click();
  await page.getByText('Soft rose manicure', { exact: true }).waitFor();
  const softRose = page.locator('#library-list li').filter({ hasText: 'Soft rose manicure' });
  await softRose.getByRole('button', { name: 'Hide Soft rose manicure' }).click();
  await softRose.getByText(/Hidden/).waitFor();
  await softRose.getByRole('button', { name: 'Publish Soft rose manicure' }).click();
  await softRose.getByText(/Published/).waitFor();
  await softRose.getByText('Edit details').click();
  await softRose.getByText('Feature this photo').click();
  await softRose.getByRole('button', { name: 'Save details' }).click();
  await softRose.getByText(/Featured/).waitFor();

  await picker.setInputFiles(fixtures[0]);
  await page.locator('#consent').check();
  await page.locator('#publish').click();
  await page.getByText('1 duplicate skipped.').waitFor();

  if (!(await softRose.count())) await page.getByRole('button', { name: 'Load older photos' }).click();
  page.once('dialog', dialog => dialog.accept());
  await softRose.getByRole('button', { name: 'Delete Soft rose manicure' }).click();
  await page.getByText('Photo deleted.').waitFor();
  assert.equal(photos.size, 1);
  assert.deepEqual(errors, []);
});
