import { english } from '../lang.js';
import { loadScript, lib } from '../core/libs.js';
import { baseName, UserError } from '../core/files.js';
import { canvasBlob } from '../core/image.js';
import { esc } from './_cv-print.js';
const t = (k, e) => (english ? e : k);
const blends = [
  'multiply',
  'screen',
  'overlay',
  'darken',
  'lighten',
  'color dodge',
  'color burn',
  'hard light',
  'soft light',
  'difference',
  'exclusion',
  'hue',
  'saturation',
  'color',
  'luminosity',
];
export async function layers(file, format, progress) {
  if (format === 'psd') return { name: baseName(file.name) + '-original.psd', blob: file };
  const error = () =>
    new UserError(t('레이어가 있는 RGB PSD 파일을 선택하세요.', 'Choose an RGB PSD with layers.'));
  const data = await file.arrayBuffer(),
    v = new DataView(data);
  if (
    data.byteLength < 26 ||
    v.getUint32(0) !== 0x38425053 ||
    v.getUint32(14) * v.getUint32(18) > 32000000 ||
    file.size > 100 * 1024 ** 2
  )
    throw error();
  await loadScript('https://cdn.jsdelivr.net/npm/ag-psd@34.4.1/dist/bundle.js');
  const psd = window.agPsd.readPsd(data, { skipThumbnail: true });
  const Zip = await lib.jszip(),
    zip = new Zip(),
    ora = format === 'ora';
  if (ora) zip.file('mimetype', 'image/openraster', { compression: 'STORE' });
  let n = 0,
    missing = 0;
  const png = (c) => canvasBlob(c, 'image/png');
  async function group(list) {
    let xml = '';
    for (const l of [...list].reverse()) {
      const mode = blends.includes(l.blendMode) ? l.blendMode.replaceAll(' ', '-') : 'src-over';
      const attr =
        ' name="' +
        esc(l.name || 'Layer') +
        '" visibility="' +
        (l.hidden ? 'hidden' : 'visible') +
        '" opacity="' +
        (l.opacity ?? 1) +
        '" composite-op="svg:' +
        mode +
        '"';
      if (l.children) {
        xml += '<stack' + attr + '>' + (await group(l.children)) + '</stack>';
        continue;
      }
      if (!l.canvas) {
        missing++;
        continue;
      }
      const path = 'data/' + String(++n).padStart(4, '0') + '.png';
      progress(null, path);
      zip.file(path, await png(l.canvas));
      xml += '<layer' + attr + ' x="' + (l.left || 0) + '" y="' + (l.top || 0) + '" src="' + path + '"/>';
    }
    return xml;
  }
  const tree = await group(psd.children || []);
  if (!n) throw error();
  zip.file(
    'stack.xml',
    '<image version="0.0.3" w="' + psd.width + '" h="' + psd.height + '"><stack>' + tree + '</stack></image>',
  );
  if (psd.canvas) zip.file('mergedimage.png', await png(psd.canvas));
  return {
    name: baseName(file.name) + '.' + format,
    blob: await zip.generateAsync({ type: 'blob', mimeType: ora ? 'image/openraster' : 'application/zip' }),
    note: n + t('개 레이어 · 생략 ', ' layers · omitted ') + missing,
  };
}
export default {
  accept: '.psd',
  rawFiles: true,
  dropHint: 'Photoshop · PSD',
  help: [
    t(
      'OpenRaster는 레이어 이름·위치·불투명도와 그룹을 저장합니다.',
      'OpenRaster retains layer names, offsets, opacity and groups.',
    ),
    t(
      '개별 그림은 ZIP 안 data 폴더에 위쪽 레이어부터 들어갑니다.',
      'The data folder in the ZIP starts with the top layer.',
    ),
  ],
  options: [
    {
      id: 'format',
      type: 'seg',
      label: t('파일 형식', 'Format'),
      choices: [
        ['ora', 'OpenRaster'],
        ['zip', 'PNG · ZIP'],
      ],
    },
  ],
  action: t('레이어 저장', 'Save layers'),
  note: t(
    '텍스트는 픽셀로 저장합니다. 조정 레이어·마스크·효과 등은 원본과 다를 수 있습니다.',
    'Text becomes pixels. Masks, adjustments and effects may differ.',
  ),
  run: ({ files, opts, progress }) => layers(files[0], opts.format, progress),
};
