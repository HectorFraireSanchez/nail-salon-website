import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { galleryImages } from '../src/data/gallery.mjs';
import { LEGACY_JOB, LEGACY_FILES, legacyId } from '../photo-studio/legacy-import.mjs';
import { sanitizeJpeg } from '../photo-studio/jpeg.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');

async function optimized(source, edge, quality, cap) {
  const converted = await sharp(source, { failOn: 'error', limitInputPixels: 8_000_000 })
    .autoOrient().resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#fff' }).toColourspace('srgb').jpeg({ quality, chromaSubsampling: '4:2:0' }).toBuffer();
  return sanitizeJpeg(converted, { maxEdge: edge, maxBytes: cap });
}

export async function buildLegacyPhotoImport(root, dist) {
  const output = path.join(dist, '_photo-import');
  await rm(output, { force: true, recursive: true });
  // Refuse unexpected additions, omissions, or replacement bytes. The owner approved exactly this set.
  const filenames = Object.keys(LEGACY_FILES);
  const metadata = new Map(galleryImages.map(image => [image.file, image.alt]));
  if (metadata.size !== filenames.length || filenames.some(name => !metadata.has(name))) {
    throw new Error('The approved legacy gallery no longer matches the curated source list.');
  }
  const photos = [];
  try {
    for (const file of filenames) {
      const source = path.join(root, 'gallery', file);
      const approvedBytes = await readFile(source);
      const sourceHash = sha(approvedBytes);
      if (sourceHash !== LEGACY_FILES[file]) throw new Error(`The approved legacy source ${file} changed. Review before importing it.`);
      const [small, large] = await Promise.all([
        optimized(approvedBytes, 480, 82, 256 * 1024), optimized(approvedBytes, 1440, 88, 1024 * 1024)
      ]);
      const dir = path.join(output, file);
      await mkdir(dir, { recursive: true });
      await Promise.all([writeFile(path.join(dir, 'small.jpg'), small.bytes), writeFile(path.join(dir, 'large.jpg'), large.bytes)]);
      photos.push({ file, id: legacyId(sha(LEGACY_JOB + '/' + file)), alt: metadata.get(file),
        sourceHash, smallHash: sha(small.bytes), largeHash: sha(large.bytes) });
    }
    await writeFile(path.join(output, 'manifest.json'), JSON.stringify({ version: LEGACY_JOB, photos }) + '\n');
  } catch (error) {
    await rm(output, { force: true, recursive: true });
    throw error;
  }
}
