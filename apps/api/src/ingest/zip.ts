import { inflateRawSync } from 'node:zlib';

export type ZipEntry = { name: string; method: number; compressedSize: number; offset: number };

/** Reads the central directory only; nothing is decompressed. Returns [] if this is not a zip. */
export function zipEntries(bytes: Uint8Array): ZipEntry[] {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) return [];
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0 || end + 22 > buf.length) return [];
  const entries: ZipEntry[] = [];
  let at = buf.readUInt32LE(end + 16);
  for (let i = buf.readUInt16LE(end + 10); i > 0; i--) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== 0x02014b50) return [];
    const nameLength = buf.readUInt16LE(at + 28);
    entries.push({
      name: buf.toString('utf8', at + 46, at + 46 + nameLength),
      method: buf.readUInt16LE(at + 10),
      compressedSize: buf.readUInt32LE(at + 20),
      offset: buf.readUInt32LE(at + 42),
    });
    at += 46 + nameLength + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  }
  return entries;
}

/**
 * True if the zip really inflates to within the limits. Declared sizes can lie,
 * so each entry is inflated with a hard output cap and thrown away.
 */
export function fitsWhenInflated(bytes: Uint8Array, maxTotal: number, maxXml: number): boolean {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let total = 0;
  let xml = 0;
  for (const e of zipEntries(bytes)) {
    if (e.offset + 30 > buf.length) return false;
    const start = e.offset + 30 + buf.readUInt16LE(e.offset + 26) + buf.readUInt16LE(e.offset + 28);
    const data = buf.subarray(start, start + e.compressedSize);
    const isXml = /\.(xml|rels)$/i.test(e.name);
    const room = Math.min(maxTotal - total, isXml ? maxXml - xml : Infinity);
    let size = data.length;
    if (e.method === 8) {
      try {
        size = inflateRawSync(data, { maxOutputLength: room + 1 }).length;
      } catch {
        return false;
      }
    } else if (e.method !== 0) return false;
    if (size > room) return false;
    total += size;
    if (isXml) xml += size;
  }
  return true;
}
