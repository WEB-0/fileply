import { english } from '../lang.js';
import { acceptFor } from '../core/file-actions.js';
import { UserError, baseName, extOf } from '../core/files.js';

const cdn = 'https://cdn.jsdelivr.net/npm/';
const fail = () =>
  new UserError(
    english
      ? 'Check the font. Use a single font under 32 MB, not a collection.'
      : '32MB 이하의 단일 글꼴을 사용하세요. 글꼴 모음은 지원하지 않습니다.',
  );
let pending;
async function loadCodec(font) {
  if (!pending)
    pending = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('WOFF2')), 30000);
      font.woff2
        .init(cdn + 'fonteditor-core@2.6.3/woff2/woff2.wasm')
        .then(resolve, reject)
        .finally(() => clearTimeout(timer));
    }).catch((e) => {
      pending = null;
      throw e;
    });
  return pending;
}

export default {
  help: english ? [
    "Select WOFF or WOFF2 for web use.",
    "Choose Original outlines to unpack a web font. No font is installed on your device.",
  ] : [
    "웹에 쓸 때는 WOFF 또는 WOFF2를 고르세요.",
    "웹 글꼴을 풀 때는 원래 윤곽 형식을 고르세요. 글꼴은 기기에 설치되지 않습니다.",
  ],
  accept: acceptFor('font-convert'),
  dropHint: 'TTF · OTF · WOFF · WOFF2',
  options: [
    {
      id: 'format',
      type: 'select',
      label: english ? 'Output' : '저장 형식',
      choices: [
        ['woff2', 'WOFF2'],
        ['woff', 'WOFF'],
        ['native', english ? 'Original outlines (TTF / OTF)' : '원래 윤곽 형식 (TTF / OTF)'],
      ],
    },
  ],
  note: english
    ? 'Choose a font you can convert. The outline type determines whether the unpacked file is TTF or OTF.'
    : '변환이 허용된 글꼴을 사용하세요. 웹 글꼴을 풀면 윤곽 형식에 따라 TTF 또는 OTF로 저장됩니다.',
  action: english ? 'Convert font' : '글꼴 변환',
  async run({ files: [file], opts: { format } }) {
    if (file.size < 16 || file.size > 32 * 1024 ** 2) throw fail();
    const ext = extOf(file.name);
    const font = await import('https://cdn.jsdelivr.net/npm/fonteditor-core@2.6.3/+esm');
    const codec = ext === 'woff2' || format === 'woff2' ? await loadCodec(font) : null;
    const zip =
      ext === 'woff' || format === 'woff' ? await import('https://cdn.jsdelivr.net/npm/fflate@0.8.2/+esm') : null;
    let data = await file.arrayBuffer();
    const header = new DataView(data);
    if (
      ext.startsWith('woff') &&
      (header.getUint32(12) > 64 * 1024 ** 2 || header.getUint32(0) !== (ext === 'woff' ? 0x774f4646 : 0x774f4632))
    )
      throw fail();
    if (ext === 'woff2') data = codec.decode(data).buffer;
    if (ext === 'woff') data = font.woff2ttf(data, { inflate: (bytes) => zip.unzlibSync(Uint8Array.from(bytes)) });
    const version = new DataView(data).getUint32(0);
    const native = version === 0x4f54544f ? 'otf' : version === 0x10000 ? 'ttf' : null;
    if (!native) throw fail();
    const target = format === 'native' ? native : format;
    if (target === ext)
      throw new UserError(english ? 'Choose another output format.' : '현재 글꼴과 다른 형식을 고르세요.');
    if (target === 'woff2') data = codec.encode(data);
    if (target === 'woff') {
      data = font.ttf2woff(data, { deflate: (bytes) => zip.zlibSync(Uint8Array.from(bytes)) });
      new DataView(data).setUint32(4, version);
    }
    const blob = new Blob([data], { type: 'font/' + target });
    try {
      await new FontFace('StudioValidation', await blob.arrayBuffer()).load();
    } catch {
      throw fail();
    }
    return { name: baseName(file.name) + '.' + target, blob };
  },
};
