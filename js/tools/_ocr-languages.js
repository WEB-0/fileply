import { locale, uiText } from '../lang.js';

// Only these Tesseract models can be selected, including from imported settings.
const models = {
  'kor+eng': ['kor', 'eng'],
  kor: ['kor'],
  eng: ['eng'],
  chi_sim: ['chi_sim'],
  chi_tra: ['chi_tra'],
  jpn: ['jpn'],
};
export const defaultModel = { ja: 'jpn', 'zh-CN': 'chi_sim', 'zh-TW': 'chi_tra' }[locale] || 'kor+eng';
export const modelChoices = [
  ['kor+eng', uiText('한국어 + 영어')],
  ['kor', uiText('한국어')],
  ['eng', uiText('영어')],
  ['chi_sim', '简体中文'],
  ['chi_tra', '繁體中文'],
  ['jpn', '日本語'],
];
export const hasModel = (key) => Object.hasOwn(models, key);
export const languagesFor = (key) => [...models[hasModel(key) ? key : defaultModel]];

const cjk = { chi_sim: 'SC', chi_tra: 'TC', jpn: 'JP' };
// Load a font only for a searchable CJK PDF. The source text is never
// included in the request. The font is subset locally before embedding.
export async function layerFont(pdf, text, language) {
  const { koreanFont, subsetFont } = await import('../core/pdf.js');
  if (!Object.hasOwn(cjk, language)) return koreanFont(pdf, text);
  const { lib, fetchBytes } = await import('../core/libs.js');
  const code = cjk[language];
  const url =
    'https://raw.githubusercontent.com/google/fonts/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/notosans' +
    code.toLowerCase() +
    '/NotoSans' +
    code +
    '%5Bwght%5D.ttf';
  const [fontkit, bytes] = await Promise.all([lib.fontkit(), fetchBytes(url)]);
  pdf.registerFontkit(fontkit);
  const small = await subsetFont(bytes, [...new Set(text + ' ')].join(''));
  return pdf.embedFont(small, { subset: false });
}
