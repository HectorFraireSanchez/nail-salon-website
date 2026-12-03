import { legacyCutover } from "../src/data/photo-rollout.mjs";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { galleryImages } from "../src/data/gallery.mjs";
import { stripWebpMetadata } from "../scripts/strip-webp-metadata.mjs";

function chunks(buffer) {
  assert.equal(buffer.toString("latin1", 0, 4), "RIFF");
  assert.equal(buffer.toString("latin1", 8, 12), "WEBP");
  assert.equal(buffer.readUInt32LE(4) + 8, buffer.length);
  const list = [];
  for (let offset = 12; offset < buffer.length;) {
    assert.ok(offset + 8 <= buffer.length);
    const length = buffer.readUInt32LE(offset + 4);
    const end = offset + 8 + length;
    assert.ok(end + (length % 2) <= buffer.length);
    list.push([buffer.toString("latin1", offset, offset + 4), buffer.subarray(offset + 8, end)]);
    offset = end + (length % 2);
  }
  return list;
}

function riff(entries) {
  const out = [Buffer.from("RIFF\0\0\0\0WEBP")];
  for (const [type, content] of entries) {
    const header = Buffer.alloc(8);
    header.write(type, "latin1");
    header.writeUInt32LE(content.length, 4);
    out.push(header, content);
    if (content.length % 2) out.push(Buffer.alloc(1));
  }
  const result = Buffer.concat(out);
  result.writeUInt32LE(result.length - 8, 4);
  return result;
}

const sensitive = new Set(["EXIF", "XMP "]);
function retained(source) {
  return chunks(source).filter(([name]) => !sensitive.has(name)).map(([name, content]) => {
    if (name !== "VP8X") return [name, content];
    const result = Buffer.from(content);
    result[0] &= ~0x0c;
    return [name, result];
  });
}

test("WebP sanitizer retains ICC, compressed pixels, alpha and dimensions", () => {
  const extended = Buffer.from([0x3c, 0, 0, 0, 1, 2, 3, 4, 5, 6]);
  const source = riff([
    ["VP8X", extended], ["ICCP", Buffer.from("profile")],
    ["ALPH", Buffer.from([42])], ["VP8 ", Buffer.from([11, 22, 33])],
    ["EXIF", Buffer.from("embedded location")], ["XMP ", Buffer.from("external data")],
  ]);
  const cleaned = stripWebpMetadata(source);
  assert.deepEqual(chunks(cleaned), retained(source));
  assert.equal(chunks(cleaned)[0][1][0], 0x30);
  assert.equal(stripWebpMetadata(cleaned), cleaned);
  assert.equal(chunks(source)[0][1][0], 0x3c, "source buffer unchanged");
});

test("WebP sanitizer refuses damaged RIFF input", () => {
  assert.throws(() => stripWebpMetadata(Buffer.from("not an image")));
  const bad = riff([["EXIF", Buffer.from("x")]]);
  bad.writeUInt32LE(15, 16);
  assert.throws(() => stripWebpMetadata(bad), /Truncated/);
});

test("all generated gallery WebPs contain only non-EXIF/XMP source chunks; URLs are unchanged", async () => {
  const folder = new URL("../dist/assets/gallery/", import.meta.url);
  if (legacyCutover) {
    await assert.rejects(readdir(folder), { code: 'ENOENT' });
    return;
  }
  const expected = galleryImages.map(({ file }) => file).sort();
  const produced = (await readdir(folder)).filter((name) => name.endsWith(".webp")).sort();
  assert.deepEqual(produced, expected);
  for (const file of expected) {
    const original = await readFile(new URL(`../gallery/${file}`, import.meta.url));
    const delivered = await readFile(new URL(file, folder));
    assert.deepEqual(chunks(delivered), retained(original), file);
  }
});
