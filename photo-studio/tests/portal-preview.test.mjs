import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

test('local Worker: real HEIC upload publishes into public gallery and can be hidden and deleted', {
  skip: !process.env.PHOTO_WORKER_PREVIEW && 'Set PHOTO_WORKER_PREVIEW to the loopback Wrangler preview URL.',
  timeout: 45_000,
}, async t => {
  const url = new URL(process.env.PHOTO_WORKER_PREVIEW);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'This test must never publish to a remote site.');
  const origin = url.origin;
  const { chromium, devices } = createRequire(import.meta.url)('playwright');
  const browser = await chromium.launch({ executablePath: process.env.PORTAL_CHROMIUM || undefined });
  const context = await browser.newContext({ ...devices['iPhone 13'], defaultBrowserType: undefined });
  const page = await context.newPage();
  t.after(() => browser.close());

  const fixture = fileURLToPath(new URL('fixtures/synthetic-nail-work.heic', import.meta.url));
  const description = 'Synthetic preview only ' + Date.now();
  let uploaded;
  t.after(async () => {
    if (uploaded) await fetch(origin + '/photo-studio/api/photos/' + uploaded, {
      method: 'DELETE', headers: { Origin: origin, 'Sec-Fetch-Site': 'same-origin' },
    });
  });
  const status = page.locator('#upload-status');
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let heicModule = 0;
  page.on('response', response => {
    if (response.url() === origin + '/photo-studio/heic.js' && response.ok()) heicModule++;
  });
  const initial = await page.goto(origin + '/photo-studio/');
  assert.match(initial.headers()['content-security-policy'], /'wasm-unsafe-eval'/);
  assert.match(initial.headers()['cache-control'], /no-store/);
  await page.locator('#photos').setInputFiles(fixture);
  await page.locator('#queue summary').click();
  await page.getByLabel('Service for synthetic-nail-work.heic').selectOption('nail-art');
  await page.getByLabel('Description for synthetic-nail-work.heic').fill(description);
  await page.locator('#consent').check();
  await page.locator('#publish').click();
  await page.waitForFunction(() => /published|Couldn.t publish/.test(document.getElementById('upload-status').textContent));
  assert.equal(await status.textContent(), '1 photo published.', await page.locator('#queue').textContent());
  assert.equal(heicModule, 1, 'Chromium used the locally bundled HEIC fallback.');

  const feed = await fetch(origin + '/api/studio-photos').then(res => res.json());
  const photo = feed.photos.find(row => row.alt === description);
  assert.ok(photo, 'Published image appeared in the public feed.');
  uploaded = photo.id;
  assert.deepEqual([photo.width, photo.height], [720, 1080]);
  for (const path of [photo.small, photo.large]) {
    const image = await fetch(origin + path);
    assert.equal(image.status, 200);
    assert.equal(image.headers.get('content-type'), 'image/jpeg');
    assert.doesNotMatch(Buffer.from(await image.arrayBuffer()).toString('latin1'), /Exif\x00\x00/);
  }

  const gallery = await page.context().newPage();
  await gallery.goto(origin + '/gallery/');
  const tile = gallery.getByRole('button', { name: 'Enlarge: ' + description, exact: true });
  await tile.click();
  await gallery.locator('dialog[open]').waitFor();
  assert.equal(await gallery.locator('dialog[open] img').getAttribute('alt'), description);

  const card = page.locator('#library-list li').filter({ hasText: description });
  await card.getByRole('button', { name: 'Hide ' + description, exact: true }).click();
  await card.getByText(/Hidden/).waitFor();
  assert.equal((await fetch(origin + photo.large)).status, 404);
  assert.ok(!(await fetch(origin + '/api/studio-photos').then(res => res.json())).photos.some(row => row.id === uploaded));
  page.once('dialog', dialog => dialog.accept());
  await card.getByRole('button', { name: 'Delete ' + description, exact: true }).click();
  await page.getByText('Photo deleted.').waitFor();
  uploaded = null;
  assert.deepEqual(errors, []);
});
