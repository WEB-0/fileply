import { english } from '../lang.js';
import { baseName, UserError, extOf } from '../core/files.js';
import { lib } from '../core/libs.js';
import { acceptFor } from '../core/file-actions.js';
const t = (k, e) => (english ? e : k);
export default {
  accept: acceptFor('comic-book'),
  rawFiles: true,
  dropHint: 'CBZ · EPUB',
  help: [
    t('만화책은 파일명 번호 순서로 정리됩니다.', 'Comic pages are sorted by their numeric file names.'),
    t(
      'EPUB의 포함된 그림을 개별 파일로 받을 수도 있습니다.',
      'Extract embedded pictures from EPUB books as individual files.',
    ),
  ],
  options: [
    {
      id: 'format',
      type: 'seg',
      label: t('저장 형식', 'Output'),
      choices: [
        ['pdf', 'PDF'],
        ['images', t('그림', 'Images')],
        ['cbz', 'CBZ'],
      ],
    },
  ],
  action: t('그림 내보내기', 'Export pictures'),
  note: t(
    '암호화된 책과 SVG는 지원하지 않습니다. EPUB 그림은 파일명 순입니다.',
    'No encrypted books or SVG. EPUB images are ordered by file name.',
  ),
  async run({ files: [file], opts, progress }) {
    const bad = () =>
      new UserError(
        t(
          '그림이 포함된 100MB 이하의 일반 책을 선택하세요.',
          'Choose an unencrypted book with pictures under 100 MB.',
        ),
      );
    if (file.size > 100 * 1024 ** 2) throw bad();
    const Zip = await lib.jszip(),
      zip = await Zip.loadAsync(file),
      base = baseName(file.name);
    if (zip.file('META-INF/encryption.xml')) throw bad();
    const pages = zip
      .file(/\.(?:png|jpe?g|gif|webp)$/i)
      .filter((f) => !f.name.startsWith('__MACOSX/'))
      .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
    if (
      !pages.length ||
      pages.length > 1000 ||
      pages.reduce((n, f) => n + f._data.uncompressedSize, 0) > 200 * 1024 ** 2
    )
      throw bad();
    const files = [],
      out = new Zip();
    for (const [i, entry] of pages.entries()) {
      const name = String(i + 1).padStart(4, '0') + '.' + extOf(entry.name);
      const blob = new File([await entry.async('uint8array')], name, {
        type: 'image/' + extOf(name).replace('jpg', 'jpeg'),
      });
      files.push(blob);
      if (opts.format === 'cbz') out.file(name, blob);
    }
    if (opts.format === 'images') return files.map((blob) => ({ blob, name: base + '-' + blob.name }));
    if (opts.format === 'cbz')
      return { name: base + '-pages.cbz', blob: await out.generateAsync({ type: 'blob' }) };
    const pdf = (await import('./image-to-pdf.js')).default;
    const res = await pdf.run({ files, opts: { paper: 'fit', quality: 'high' }, progress });
    return { ...res, name: base + '.pdf' };
  },
};
