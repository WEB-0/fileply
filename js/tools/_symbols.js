// Word and Hangul write bullets and other marks with symbol fonts. Their codes, U+F020 to U+F0FF, belong to no
// character, so every other font shows an empty box there. Put the ordinary character in their place.

/** Rows of marks by the code of the first one. A space stands for a mark that no ordinary character looks like. */
const table = (rows) => new Map(Object.entries(rows).flatMap(([first, marks]) =>
  [...marks].map((mark, i) => [+first + i, mark]).filter(([, mark]) => mark !== ' ')));

const ROUND = '⓪①②③④⑤⑥⑦⑧⑨⑩⓿❶❷❸❹❺❻❼❽❾❿';
const SYMBOL = table({
  0x21: '!∀#∃%&∋()*+,−./0123456789:;<=>?≅ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ[∴]⊥_‾αβχδεφγηιϕκλμνοπθρστυϖωξψζ{|}~',
  0xA0: '€ϒ′≤⁄∞ƒ♣♦♥♠↔←↑→↓°±″≥×∝∂•÷≠≡≈…⏐⎯↵ℵℑℜ℘⊗⊕∅∩∪⊃⊇⊄⊂⊆∈∉∠∇®©™∏√⋅¬∧∨⇔⇐⇑⇒⇓◊〈®©™∑⎛⎜⎝⎡⎢⎣⎧⎨⎩⎪ 〉∫⌠⎮⌡⎞⎟⎠⎤⎥⎦⎫⎬⎭',
});
const WINGDINGS = table({
  0x22: '✂✁', 0x28: '☎✆✉✉', 0x36: '⌛', 0x3F: '✍ ✌   ☜☞☝☟ ☺ ☹', 0x51: '✈☼ ❄ ✞ ✠✡☪☯',
  0x5D: '☸♈♉♊♋♌♍♎♏♐♑♒♓&&●❍■□□❑❒◆◆◆❖◆☒ ⌘❀✿❝❞', 0x80: ROUND, 0x9E: '·•▪○○○◉◎❍▪□ ✦★✶✴✹✵ ⌖   ✪✰',
  0xD5: '⌫⌦ ➢   ➲', 0xDF: '←→↑↓↖↗↙↘←➔↑↓↖↗↙↘⇦⇨⇧⇩⇔⇕⇖⇗⇙⇘▭▫✗✓☒☑',
});
const WINGDINGS_2 = table({ 0x4F: '✗✓☒☑☒☒', 0x69: ROUND, 0x95: '·••●○○○○⊙⦿▪▪▪■□□□□▣▣    ◆◆◇◇◈', 0xF8: '※⁂' });
const WINGDINGS_3 = table({ 0x70: '▲▼△▽◀▶◁▷◣◢◤◥◀▶▲ ▼▲▼◀▶' });
const WEBDINGS = table({ 0x33: '◀▶▲▼', 0x61: '✔ □   ■', 0x6E: '●   ✗' });
// Without the name of the font, only the usual bullets are certain.
const USUAL = new Map([0xB7, ...[...'lnoqruv§¨«Øàèûüýþ'].map((char) => char.charCodeAt(0))]
  .map((code) => [code, code === 0xB7 ? '•' : WINGDINGS.get(code)]));

const marksOf = (font = '') => /wingdings\W*2/i.test(font) ? WINGDINGS_2 : /wingdings\W*3/i.test(font) ? WINGDINGS_3
  : /wingdings/i.test(font) ? WINGDINGS : /webdings/i.test(font) ? WEBDINGS : /^(\w+\+)?symbol/i.test(font) ? SYMBOL
  // Icon fonts use the same codes for pictures of their own.
  : !font || /symbol/i.test(font) ? USUAL : new Map();

/** The same text with ordinary characters. */
export const plainText = (text, font) => text.replace(/[\uF020-\uF0FF]/g, (mark) => marksOf(font).get(mark.charCodeAt(0) & 0xFF) ?? mark);

/** Do so for the pieces of text on a page of PDF.js. */
export async function plainItems(page, items) {
  const marked = items.filter(({ str }) => /[\uF020-\uF0FF]/.test(str));
  // Only the drawing commands bring the names of the fonts.
  if (marked.length) await page.getOperatorList();
  for (const item of marked) item.str = plainText(item.str, page.commonObjs.has(item.fontName) ? page.commonObjs.get(item.fontName)?.name : '');
}
