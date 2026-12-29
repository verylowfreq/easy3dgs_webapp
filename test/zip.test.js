import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { makeZip } from '../docs/zip.js';
import { zipTexts } from '../docs/advice.js';

test('the zip lists every file with the right place, size and checksum', () => {
  const m = { duration: 5, width: 1920, height: 1080, sharpMedian: 3000 };
  const files = [...zipTexts(m, 16, ['frames_1.jpg']), { name: 'frames_1.jpg', data: Uint8Array.from({ length: 5000 }, (_, i) => i * 7) }];
  const zip = Buffer.from(makeZip(files, new Date(2026, 11, 29, 10, 0, 0)));
  const end = zip.length - 22;
  assert.equal(zip.readUInt32LE(end), 0x06054b50);
  assert.equal(zip.readUInt16LE(end + 10), files.length);
  let at = zip.readUInt32LE(end + 16);
  for (const f of files) {
    assert.equal(zip.readUInt32LE(at), 0x02014b50);
    const data = Buffer.from(f.data), local = zip.readUInt32LE(at + 42), nameLen = zip.readUInt16LE(at + 28);
    assert.equal(zip.toString('utf8', at + 46, at + 46 + nameLen), f.name);
    assert.equal(zip.readUInt32LE(at + 24), data.length);
    assert.equal(zip.readUInt32LE(local), 0x04034b50);
    assert.deepEqual(zip.subarray(local + 30 + nameLen, local + 30 + nameLen + data.length), data);
    if (zlib.crc32) assert.equal(zip.readUInt32LE(at + 16), zlib.crc32(data));
    at += 46 + nameLen;
  }
  assert.equal(at, end);
  assert.match(files[0].data, /frames_1\.jpg/);
});
