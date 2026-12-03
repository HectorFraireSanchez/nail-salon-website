// Remove WebP metadata by copying RIFF chunks, not by re-encoding the image.
// This retains the compressed pixels, color profile, canvas dimensions, and alpha.
export function stripWebpMetadata(input) {
  if (!Buffer.isBuffer(input) || input.length < 20
    || input.toString("latin1", 0, 4) !== "RIFF" || input.toString("latin1", 8, 12) !== "WEBP"
    || input.readUInt32LE(4) !== input.length - 8) {
    throw new Error("Invalid WebP RIFF container");
  }

  const output = [Buffer.from(input.subarray(0, 12))];
  let changed = false;
  for (let offset = 12; offset < input.length;) {
    if (offset + 8 > input.length) throw new Error("Truncated WebP chunk header");
    const type = input.toString("latin1", offset, offset + 4);
    const size = input.readUInt32LE(offset + 4);
    const end = offset + 8 + size + (size % 2); // RIFF pads odd-length chunks.
    if (end > input.length) throw new Error("Truncated WebP chunk data");
    if (type === "EXIF" || type === "XMP ") {
      changed = true;
    } else if (type === "VP8X") {
      if (size !== 10) throw new Error("Invalid extended WebP chunk");
      const chunk = Buffer.from(input.subarray(offset, end));
      const cleanFlags = chunk[8] & ~0x0c; // EXIF bit 3 and XMP bit 2.
      changed ||= cleanFlags !== chunk[8];
      chunk[8] = cleanFlags;
      output.push(chunk);
    } else {
      output.push(input.subarray(offset, end));
    }
    offset = end;
  }
  if (!changed) return input;
  const result = Buffer.concat(output);
  result.writeUInt32LE(result.length - 8, 4);
  return result;
}
