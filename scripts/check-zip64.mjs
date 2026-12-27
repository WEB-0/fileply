// Opt in with Node 22+ and Python 3. Streams >4 GiB twice, with and without DEFLATE.
import { mkdtemp, open, rm, statfs, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { streamZip } from '../js/core/disk-zip.js';
const size = 2 ** 32 + 777;
const fs = await statfs(tmpdir());
if (fs.bavail * fs.bsize < 11 * 1024 ** 3) throw Error('Need 11 GiB free temporary space');
const dir = await mkdtemp(join(tmpdir(), 'fileply-zip64-'));
try {
  const src = join(dir, 'data.bin');
  const f = await open(src, 'wx');
  try {
    await f.truncate(size);
    await f.write(Buffer.from('HEAD'), 0, 4, 0);
    await f.write(Buffer.from('BOUNDARY'), 0, 8, 2 ** 32 - 4);
    await f.write(Buffer.from('TAIL'), 0, 4, size - 4);
  } finally {
    await f.close();
  }
  // Node 24.21 openAsBlob truncates this input size to 777 bytes.
  // Read from the actual file by 64-bit offset, like a browser File slice.
  const input = await open(src, 'r');
  try {
    const blob = {
      size: (await input.stat()).size,
      slice(start, end) {
        return {
          async arrayBuffer() {
            const buffer = new Uint8Array(Math.min(size, end) - start);
            const { bytesRead } = await input.read(buffer, 0, buffer.length, start);
            if (bytesRead !== buffer.length) throw Error('Short read');
            return buffer.buffer;
          },
        };
      },
    };
    if (blob.size !== size) throw Error('Input size mismatch');
    for (const compress of [false, true]) {
      const out = join(dir, 'check.zip');
      const handle = {
        getFile: async () => ({ size: 0 }),
        async createWritable() {
          const file = await open(out, 'wx');
          let pos = 0;
          return {
            seek(n) {
              pos = n;
            },
            async write(data) {
              let i = 0;
              while (i < data.length) {
                const { bytesWritten: n } = await file.write(data, i, data.length - i, pos);
                if (!n) throw Error('Short write');
                pos += n;
                i += n;
              }
            },
            close: () => file.close(),
            abort: () => file.close(),
          };
        },
      };
      const bytes = await streamZip(
        [
          { name: '大文件.bin', blob },
          { name: '끝.txt', blob: new Blob(['done']) },
        ],
        handle,
        { compress },
      );
      execFileSync(
        'python3',
        [
          '-c',
          `
from zipfile import ZipFile
import sys
with ZipFile(sys.argv[1]) as z:
 a,b=z.infolist()
 assert a.compress_type == int(sys.argv[2]) and a.file_size == 2**32+777
 assert a.filename == '大文件.bin' and z.read('끝.txt') == b'done'
 assert (b.header_offset>2**32) == (a.compress_type == 0)
 with z.open(a) as f:
  assert f.read(4)==b'HEAD'
  for _ in range(4095): assert len(f.read(1024*1024))==1024*1024
  assert len(f.read(1024*1024-8))==1024*1024-8
  assert f.read(8)==b'BOUNDARY'
  assert f.read()==bytes(769)+b'TAIL'
`,
          out,
          compress ? '8' : '0',
        ],
        { stdio: 'inherit' },
      );
      console.log({ compress, input: blob.size, bytes, checked: 'CRC, boundary, next entry' });
      await unlink(out);
    }
  } finally {
    await input.close();
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
