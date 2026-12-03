import assert from 'node:assert/strict';
import test from 'node:test';
import { portalHtml } from '../portal.mjs';
import { categories, scaledDimensions } from '../portal-client.mjs';

test('resizing keeps proportions and never upscales', () => {
  assert.deepEqual(scaledDimensions(4032, 3024, 1440), [1440, 1080]);
  assert.deepEqual(scaledDimensions(3024, 4032, 480), [360, 480]);
  assert.deepEqual(scaledDimensions(200, 125, 480), [200, 125]);
  assert.deepEqual(scaledDimensions(1, 1000, 480), [1, 480]);
  assert.throws(() => scaledDimensions(10000, 10000, 480), /too large/);
  assert.throws(() => scaledDimensions(0, 100, 480), /unreadable/);
});

test('portal has accessible private upload, permission and status controls', () => {
  const html = portalHtml();
  assert.match(html, /name="robots" content="noindex,nofollow"/);
  assert.match(html, /name="apple-mobile-web-app-capable" content="yes"/);
  assert.match(html, /<label [^>]*for="photos">Choose photos/);
  assert.match(html, /id="photos"[^>]*\bmultiple\b[^>]*\.heic,\.heif/);
  assert.match(html, /id="consent" type="checkbox"/);
  assert.match(html, /id="publish"[^>]*\bdisabled\b/);
  assert.match(html, /id="upload-status"[^>]*role="status"/);
  assert.match(html, /id="library-status"[^>]*role="status"/);
  assert.match(html, /Add to Home Screen/);
  assert.match(html, /<script type="module" src="\/photo-studio\/app.js"><\/script>/);
  assert.doesNotMatch(html, /<style\b|\son\w+=|style=/);
  assert.deepEqual(Object.keys(categories), ['manicure', 'pedicure', 'builder-gel', 'dip', 'acrylic', 'nail-art', 'other']);
});
