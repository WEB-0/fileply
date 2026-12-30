import { t } from './_studio.js';
import { lib } from '../core/libs.js';
import { acceptFor } from '../core/file-actions.js';
import { baseName, UserError } from '../core/files.js';

// Read the application ID from the root element in Android binary XML.
function packageID(data) {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength),
    u16 = (i) => v.getUint16(i, true),
    u32 = (i) => v.getUint32(i, true);
  if (u16(0) !== 3) return;
  let pool;
  for (let i = u16(2); i + 8 < data.length; ) {
    const type = u16(i),
      next = i + u32(i + 4);
    if (next <= i || next > data.length) return;
    if (type === 1) {
      const head = i + u16(i + 2),
        count = u32(i + 8),
        start = i + u32(i + 20),
        utf8 = u32(i + 16) & 256;
      pool = (id) => {
        if (id >= count) return;
        let pos = start + u32(head + id * 4);
        const length = () => {
          const x = data[pos++];
          return x & 128 ? ((x & 127) << 8) | data[pos++] : x;
        };
        let size;
        if (utf8) {
          length();
          size = length();
        } else {
          size = 2 * u16(pos);
          pos += 2;
        }
        if (pos + size > next || size > 2048) return;
        return new TextDecoder(utf8 ? 'utf-8' : 'utf-16le').decode(data.subarray(pos, pos + size));
      };
    }
    if (type === 258 && pool) {
      const ext = i + u16(i + 2),
        n = u16(ext + 12),
        width = u16(ext + 10);
      if (n > 1024 || width < 20) return;
      for (let j = 0; j < n; j++) {
        const a = ext + u16(ext + 8) + j * width;
        if (a + 20 > next) break;
        if (pool(u32(a + 4)) === 'package') return pool(u32(a + 8)) || pool(u32(a + 16));
      }
      return;
    }
    i = next;
  }
}

export default {
  accept: acceptFor('android-package'),
  rawFiles: true,
  dropHint: 'Android · APK · AAB',
  help: [
    t(
      '앱의 파일별 용량, ABI, DEX 메서드 참조 수를 확인합니다.',
      'Read app sizes, ABIs and DEX method references.',
    ),
    t(
      'AAB 변환 도우미는 Python 3, JDK 17과 공식 bundletool 1.18.3이 필요합니다.',
      'The AAB helper requires Python 3, JDK 17 and official bundletool 1.18.3.',
    ),
  ],
  options: [
    { id: 'helper', type: 'check', label: t('AAB용 로컬 변환 도우미도 받기', 'Include local AAB build helper') },
  ],
  action: t('패키지 보고서 만들기', 'Create package report'),
  note: t(
    '앱을 실행하지 않습니다. 변환 도우미는 PC에서 직접 실행하며 임시 서명한 시험용 APK를 만듭니다. 배포나 업데이트에는 사용하지 마세요.',
    'No app is executed. Run the optional helper on your computer for a temporary test APK. Do not distribute or use it for updates.',
  ),
  async run({ files: [f], opts }) {
    const zip = await (await lib.jszip()).loadAsync(f);
    const bundle = /\.aab$/i.test(f.name),
      manifest = bundle ? 'base/manifest/AndroidManifest.xml' : 'AndroidManifest.xml';
    const entries = Object.values(zip.files).filter((x) => !x.dir);
    if (!zip.file(manifest) || entries.length > 60000 || zip.file(manifest)._data.uncompressedSize > 8 * 1024 ** 2)
      throw new UserError(t('올바른 Android 패키지를 고르세요.', 'Choose a valid Android package.'));
    const abis = new Set(),
      dex = [],
      sizes = [];
    let scanned = 0;
    for (const entry of entries) {
      const bytes = entry._data.uncompressedSize,
        name = entry.name;
      const abi = name.match(/(?:^|\/)lib\/([^/]+)\/[^/]+\.so$/);
      if (abi) abis.add(abi[1]);
      sizes.push({ name, bytes, compressed: entry._data.compressedSize });
      if (/(?:^|\/)classes\d*\.dex$/.test(name)) {
        let methods = null;
        if ((scanned += bytes) <= 128 * 1024 ** 2 && bytes >= 112) {
          const b = await entry.async('uint8array');
          if (new TextDecoder().decode(b.slice(0, 4)) === 'dex\n')
            methods = new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(88, true);
        }
        dex.push({ name, methods });
      }
    }
    const report = {
      manifest,
      packageId: bundle ? undefined : packageID(await zip.file(manifest).async('uint8array')),
      bytes: f.size,
      entries: entries.length,
      abis: [...abis],
      dex,
      largest: sizes.sort((a, b) => b.bytes - a.bytes).slice(0, 30),
      review: [
        ...(abis.size > 1 ? ['Review ABI splits for device-specific delivery.'] : []),
        ...(dex.length ? ['Review R8 and resource shrinking in the release build.'] : []),
      ],
    };
    const results = [{ name: baseName(f.name) + '-report.json', text: JSON.stringify(report, null, 2) }];
    if (bundle && opts.helper) {
      // The signed workspace only carries static assets. Reject an HTML
      // fallback or an unexpected script without losing the package report.
      let text;
      try {
        const r = await fetch(new URL('../../assets/universal_apk.txt?v=1', import.meta.url), {
          integrity: 'sha256-N0oDMaJGdu6dDdpMk2MtGVcpsUJiB8h8LzRB6ZSSnXc=',
          signal: AbortSignal.timeout(10000),
        });
        if (!r.ok) throw Error('Helper unavailable');
        text = await r.text();
      } catch {
        results[0].note = t('변환 도우미를 불러오지 못해 보고서만 만들었습니다.',
          'The helper was unavailable. Your report is ready.');
        return results;
      }
      results.push(
        { name: 'universal_apk.py', text },
        {
          name: 'README.txt',
          text: 'Python 3 + JDK 17 + https://github.com/google/bundletool/releases/tag/1.18.3\npython3 universal_apk.py input.aab bundletool-all-1.18.3.jar test.apk\nLocal test only. Each build uses a new temporary test key.',
        },
      );
    }
    return results;
  },
};
