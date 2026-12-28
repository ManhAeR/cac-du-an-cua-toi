import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { toWindowsExtendedPath } from './files';

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i += 1) {
  let c = i;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

const ALREADY_COMPRESSED_EXTS = new Set([
  '.zip', '.rar', '.7z', '.gz', '.bz2', '.xz', '.zst',
  '.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif',
  '.mp4', '.mkv', '.mov', '.webm', '.mp3', '.aac', '.ogg', '.flac', '.pdf',
]);

export interface ZipInputEntry {
  absPath: string;
  archivePath: string;
}

interface CentralDirRecord {
  nameBuf: Buffer;
  method: number;
  crc: number;
  compSize: number;
  uncompSize: number;
  localOffset: number;
  dosTime: number;
  dosDate: number;
}

function toDosTimeDate(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getFullYear()) - 1980;
  const dosDate = ((year & 0x7f) << 9) | (((date.getMonth() + 1) & 0x0f) << 5) | (date.getDate() & 0x1f);
  const dosTime =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    ((Math.floor(date.getSeconds() / 2)) & 0x1f);
  return { dosTime, dosDate };
}

/**
 * Pure-Node ZIP archive writer (UTF-8 filenames via bit 11, Store for already-compressed
 * formats, fast Deflate level 1 for text/code/documents). Zero external dependencies.
 */
export async function createZipArchive(
  entries: ZipInputEntry[],
  outputZipPath: string,
): Promise<{ path: string; size: number; entryCount: number }> {
  const outExt = toWindowsExtendedPath(path.resolve(outputZipPath));
  fs.mkdirSync(toWindowsExtendedPath(path.dirname(path.resolve(outputZipPath))), {
    recursive: true,
  });

  const handle = await fs.promises.open(outExt, 'w');
  const records: CentralDirRecord[] = [];
  let offset = 0;

  try {
    for (const entry of entries) {
      const normalizedName = entry.archivePath.replace(/\\/g, '/').replace(/^\/+/, '');
      if (!normalizedName) continue;

      const extPath = toWindowsExtendedPath(path.resolve(entry.absPath));
      const stat = await fs.promises.stat(extPath);
      if (!stat.isFile()) continue;

      const raw = await fs.promises.readFile(extPath);
      const ext = path.extname(normalizedName).toLowerCase();
      const useStore = raw.length < 128 || ALREADY_COMPRESSED_EXTS.has(ext);
      const payload = useStore ? raw : zlib.deflateRawSync(raw, { level: 1 });
      const method = useStore ? 0 : 8;
      const checksum = crc32(raw);
      const nameBuf = Buffer.from(normalizedName, 'utf8');
      const { dosTime, dosDate } = toDosTimeDate(new Date(stat.mtimeMs));

      const localHeader = Buffer.alloc(30);
      localHeader.writeUInt32LE(0x04034b50, 0); // Local file header signature
      localHeader.writeUInt16LE(20, 4); // Version needed 2.0
      localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
      localHeader.writeUInt16LE(method, 8);
      localHeader.writeUInt16LE(dosTime, 10);
      localHeader.writeUInt16LE(dosDate, 12);
      localHeader.writeUInt32LE(checksum, 14);
      localHeader.writeUInt32LE(payload.length, 18);
      localHeader.writeUInt32LE(raw.length, 22);
      localHeader.writeUInt16LE(nameBuf.length, 26);
      localHeader.writeUInt16LE(0, 28);

      const localOffset = offset;
      await handle.write(localHeader, 0, localHeader.length, offset);
      offset += localHeader.length;
      await handle.write(nameBuf, 0, nameBuf.length, offset);
      offset += nameBuf.length;
      if (payload.length > 0) {
        await handle.write(payload, 0, payload.length, offset);
        offset += payload.length;
      }

      records.push({
        nameBuf,
        method,
        crc: checksum,
        compSize: payload.length,
        uncompSize: raw.length,
        localOffset,
        dosTime,
        dosDate,
      });
    }

    const centralDirStart = offset;
    for (const rec of records) {
      const cd = Buffer.alloc(46);
      cd.writeUInt32LE(0x02014b50, 0); // Central directory signature
      cd.writeUInt16LE(20, 4); // Version made by
      cd.writeUInt16LE(20, 6); // Version needed
      cd.writeUInt16LE(0x0800, 8); // UTF-8 flag
      cd.writeUInt16LE(rec.method, 10);
      cd.writeUInt16LE(rec.dosTime, 12);
      cd.writeUInt16LE(rec.dosDate, 14);
      cd.writeUInt32LE(rec.crc, 16);
      cd.writeUInt32LE(rec.compSize, 20);
      cd.writeUInt32LE(rec.uncompSize, 24);
      cd.writeUInt16LE(rec.nameBuf.length, 28);
      cd.writeUInt16LE(0, 30);
      cd.writeUInt16LE(0, 32);
      cd.writeUInt16LE(0, 34);
      cd.writeUInt16LE(0, 36);
      cd.writeUInt32LE(0, 38);
      cd.writeUInt32LE(rec.localOffset, 42);

      await handle.write(cd, 0, cd.length, offset);
      offset += cd.length;
      await handle.write(rec.nameBuf, 0, rec.nameBuf.length, offset);
      offset += rec.nameBuf.length;
    }

    const centralDirSize = offset - centralDirStart;
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0); // End of central directory signature
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(records.length, 8);
    eocd.writeUInt16LE(records.length, 10);
    eocd.writeUInt32LE(centralDirSize, 12);
    eocd.writeUInt32LE(centralDirStart, 16);
    eocd.writeUInt16LE(0, 20);

    await handle.write(eocd, 0, eocd.length, offset);
    offset += eocd.length;
  } finally {
    await handle.close();
  }

  return {
    path: path.resolve(outputZipPath),
    size: offset,
    entryCount: records.length,
  };
}
