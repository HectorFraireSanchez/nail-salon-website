// Keep only the JPEG drawing data. Canvas writes 8-bit RGB JPEG; trust neither its claimed MIME
// nor its metadata. Walk progressive/multi-scan streams too, including byte-stuffing and restarts.
export function sanitizeJpeg(input, { maxEdge, maxBytes }) {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input);
  const reject = () => { throw new Error('Use a valid JPEG photo within the upload size limit.'); };
  if (b.length < 12 || b.length > maxBytes || b[0] !== 0xff || b[1] !== 0xd8) reject();
  const keep = [b.subarray(0, 2)];
  let pos = 2, width = 0, height = 0, channels = 0, scans = 0, markers = 0;
  let hasQ = false, hasH = false;
  const allowed = new Set([0xc0, 0xc1, 0xc2, 0xc4, 0xda, 0xdb, 0xdd]);
  while (pos < b.length) {
    if (b[pos++] !== 0xff || ++markers > 300) reject();
    while (b[pos] === 0xff) pos++;
    const marker = b[pos++];
    const start = pos - 2; // drop marker fill bytes
    if (marker === 0xd9) {
      if (!width || !scans || !hasQ || !hasH || pos !== b.length) reject();
      keep.push(b.subarray(start, pos));
      const length = keep.reduce((sum, chunk) => sum + chunk.length, 0);
      const bytes = new Uint8Array(length);
      let written = 0;
      for (const chunk of keep) { bytes.set(chunk, written); written += chunk.length; }
      return { bytes, width, height };
    }
    const metadata = (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe;
    if ((!metadata && !allowed.has(marker)) || pos + 2 > b.length) reject();
    const size = (b[pos] << 8) | b[pos + 1];
    const end = pos + size;
    if (size < 2 || end > b.length) reject();
    if (marker >= 0xc0 && marker <= 0xc2) {
      if (width || size < 11 || b[pos + 2] !== 8) reject();
      height = (b[pos + 3] << 8) | b[pos + 4];
      width = (b[pos + 5] << 8) | b[pos + 6];
      channels = b[pos + 7];
      if (!height || !width || width > maxEdge || height > maxEdge
        || ![1, 3].includes(channels) || size !== 8 + channels * 3) reject();
    }
    if (marker === 0xdb) {
      // Require well-formed 8-bit quantization tables; upload encoders don't need 16-bit tables.
      if (size < 67 || (size - 2) % 65 !== 0) reject();
      for (let i = pos + 2; i < end; i += 65) if (b[i] > 3) reject();
      hasQ = true;
    }
    if (marker === 0xc4) {
      if (size < 20) reject();
      for (let i = pos + 2; i < end;) {
        if (i + 17 > end || (b[i] >> 4) > 1 || (b[i] & 15) > 3) reject();
        const count = b.subarray(i + 1, i + 17).reduce((a, x) => a + x, 0);
        if (!count || count > 256 || (i += 17 + count) > end) reject();
      }
      hasH = true;
    }
    if (marker === 0xdd && size !== 4) reject();
    if (!metadata) keep.push(b.subarray(start, end));
    pos = end;
    if (marker === 0xda) {
      const n = b[end - size + 2];
      if (!width || n < 1 || n > channels || size !== 6 + n * 2 || ++scans > 64) reject();
      const entropy = pos;
      while (pos < b.length) {
        if (b[pos++] !== 0xff) continue;
        const ff = pos - 1;
        while (b[pos] === 0xff) pos++;
        const code = b[pos];
        if (code === 0 || (code >= 0xd0 && code <= 0xd7)) { pos++; continue; }
        pos = ff;
        break;
      }
      if (pos === entropy || pos === b.length) reject();
      keep.push(b.subarray(entropy, pos));
    }
    if (keep.length > 300) reject();
  }
  reject();
}
