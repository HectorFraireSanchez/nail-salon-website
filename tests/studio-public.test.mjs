import assert from "node:assert/strict";
import { test } from "node:test";
import { homePage, galleryPage, servicesPage } from "../src/site.mjs";
import { chooseHomePhotos, readStudioPhotos } from "../src/public/studio-photos.js";

const now = Date.parse("2026-12-03T00:00:00Z");
const days = 86_400_000;
function image(number, category, ago = 0, more = {}) {
  const id = `test-photo-${number}`;
  return {
    id, category, width: 800, height: 1000, createdAt: new Date(now - ago * days).toISOString(),
    small: `/studio-photos/${id}/small.jpg`,
    large: `/studio-photos/${id}/large.jpg`, ...more,
  };
}

test("public feed uses only unique valid photos and canonical same-origin derivatives", () => {
  const payload = { photos: [
    image(1, "pedicure", 3),
    image(2, "manicure", 4, { small: "//other.example/track.jpg" }),
    image(3, "builder-gel", 2, { width: 1441 }),
    image(4, "other", 2, { alt: "   " }),
    image(4, "other", 2, { alt: "Duplicate" }),
    image(5, "acrylic", -30), image(6, "__proto__"), null,
    image(7, "dip", 0, { alt: "Pink dip set" }),
  ] };
  assert.deepEqual(readStudioPhotos(payload, now).map(({ id, alt }) => [id, alt]), [
    ["test-photo-7", "Pink dip set"], ["test-photo-4", "Nail work by Utopian Nails"],
    ["test-photo-1", "Pedicure by Utopian Nails"],
  ]);
  assert.deepEqual(readStudioPhotos({ photos: null }), []);
});

test("home balances freshness, diversity and featured work without repeats", () => {
  const photos = readStudioPhotos({ photos: [
    image(1, "pedicure"), image(2, "pedicure", 1),
    image(3, "pedicure", 2, { featured: true }),
    image(4, "builder-gel", 5), image(5, "dip", 6), image(6, "other", 0),
    image(7, "acrylic", 100),
  ] }, now);
  assert.deepEqual(chooseHomePhotos(photos, now).map(({ id }) => id),
    [3, 4, 5, 1, 6, 2].map((n) => `test-photo-${n}`));
});

test("static routes keep the curated crawlable gallery and add selective photo mounts", () => {
  const home = homePage();
  assert.match(home, /data-studio-home/);
  assert.equal((home.match(/<img src="\/assets\/gallery\//g) || []).length, 6);
  const gallery = galleryPage();
  assert.match(gallery, /data-studio-gallery/);
  assert.match(gallery, /data-lightbox-trigger/);
  assert.equal((servicesPage().match(/data-studio-service="/g) || []).length, 4);
});
