// PDF 글자 조각을 “보이는 그대로의 좌표”(왼쪽 위가 0,0 · 단위 pt)로 읽는 공통 함수
// _pdf-text, pdf-to-xlsx, _ppt-edit 이 함께 씁니다.
import { uiText } from '../lang.js';
import { UserError } from '../core/files.js';
import { formatPages } from '../core/pdf.js';
import { paintedGlyphs } from '../core/pdf-glyphs.js';
import { plainItems } from './_symbols.js';

const CJK = /[\u1100-\u11FF\u3040-\u30FF\u3131-\u318E\u3400-\u9FFF\uAC00-\uD7A3]/;
const WESTERN = /[\p{Script=Latin}\p{Nd}]/u;
// Browsers name the space of some fonts, such as NanumGothic, with a control character.
const CONTROLS = /[\0-\x1F\x7F\uFFFE\uFFFF]/g;
const isWidened = (a, b) => CJK.test(a) ? WESTERN.test(b) : WESTERN.test(a) && CJK.test(b);

/**
 * Compares the text with the letters that the page draws. Word and LibreOffice widen the gap between a digit
 * and a Hangul letter, and pdf.js reads that gap as a space: “2026 년”. If the page draws its real spaces, the
 * others are taken out again. pdf.js also leaves out the space at the end of a line. With `ends`, every piece
 * learns whether a space is drawn after it. Hangul draws the letters of its own fonts as pictures (Type 3). A
 * space alone is an empty piece then, and a space behind other letters is missing.
 */
async function checkSpaces(page, items, ends) {
  const texts = items.filter(it => it.str?.trim());
  const suspect = texts.some((it, i) => /\S\s+\S/.test(it.str) && [...it.str.matchAll(/(\S)\s+(?=(\S))/g)].some(m => isWidened(m[1], m[2]))
    || i && isWidened(texts[i - 1].str.trim().at(-1), it.str.trim()[0]));
  if (!suspect && !(ends && texts.some(it => CJK.test(it.str)))) return;
  const { fnArray, argsArray } = await page.getOperatorList();
  const letters = [];
  let space = false;
  fnArray.forEach((fn, i) => {
    if (fn !== window.pdfjsLib.OPS.showText) return;
    const [glyphs] = argsArray[i];
    if (!glyphs.length) space = true;
    for (const glyph of glyphs) {
      const text = glyph?.unicode?.replace?.(CONTROLS, ' ');
      if (typeof text !== 'string') continue;
      if (!text.trim()) { space = true; continue; }
      for (const char of text.normalize('NFKC')) { letters.push({ char, space }); space = false; }
    }
  });
  const isDrawing = ({ fontName }) => page.commonObjs.has(fontName) && page.commonObjs.get(fontName)?.isType3Font;
  // Walk both lists side by side. Give up if they do not show the same letters.
  const found = [];
  let at = 0, last = '', drawn = 0, guessed = 0;
  for (const it of texts) {
    let gap = !!last, out = '', index = 0;
    for (const char of it.str) {
      if (!char.trim()) { gap = true; out += char; index++; continue; }
      let real = true;
      for (const part of char.normalize('NFKC')) {
        if (letters[at]?.char !== part) return;
        if (part === char.normalize('NFKC')[0]) real = letters[at].space;
        at++;
      }
      if (gap && last) {
        if (isWidened(last, char)) { if (real === false) found.push({ it, index: out.trimEnd().length ? out.length : 0 }); }
        else if (/\s$/.test(out)) real ? drawn++ : guessed++;
      }
      gap = false;
      last = char;
      out += char;
    }
    const next = letters[at] ?? { space };
    if (!next.space && isDrawing(it)) next.space = undefined;
    it.ended = next.space;
  }
  if (drawn <= guessed) return;
  const cuts = new Map();
  for (const { it, index } of found) cuts.set(it, [...(cuts.get(it) ?? []), index]);
  for (const [it, places] of cuts) {
    if (places.includes(0)) it.joined = true;
    for (const index of places.filter(Boolean).reverse()) it.str = it.str.slice(0, index).trimEnd() + it.str.slice(index);
  }
}

/** The letters of a field of which one sees at least half on a page that is cut there, in lines as the page draws them. */
function seenLines(glyphs, vp, { x0, x1, y: top, bottom }, size, isComb) {
  const lines = [];
  for (const { text, from, to, scan } of glyphs) {
    const [x, y] = vp.convertToViewportPoint(...from), [end] = vp.convertToViewportPoint(...to), middle = (x + end) / 2;
    if (scan || middle < Math.max(0, x0 - 1) || middle > Math.min(vp.width, x1) || y < Math.max(0, top) || y > Math.min(vp.height, bottom + 1)) continue;
    const line = lines.at(-1);
    if (line && Math.abs(y - line.y) < size * .4) {
      line.str += (isComb || x - line.x1 < size * .15 ? '' : ' ') + text;
      line.x1 = end;
    } else lines.push({ str: text, x, x1: end, y });
  }
  return lines;
}

/** What was typed into the fields of a form, and text boxes put on top of a page. */
async function typedItems(page, vp) {
  const items = [];
  let drawn;
  for (const note of await page.getAnnotations()) {
    // A password is masked on the page.
    if (note.hidden || note.noView || note.fieldFlags & 0x2000) continue;
    const isMark = note.checkBox || note.radioButton;
    let str = '';
    if (note.subtype === 'FreeText') str = note.contentsObj?.str ?? '';
    else if (note.subtype !== 'Widget' || note.fieldType === 'Sig' || note.pushButton) continue;
    else if (note.checkBox) str = note.fieldValue === note.exportValue ? '☑' : '☐';
    else if (note.radioButton) str = note.fieldValue != null && note.fieldValue === note.buttonValue ? '◉' : '○';
    else str = [note.fieldValue ?? ''].flat().map(value => note.options?.find(option => option.exportValue === value)?.displayValue ?? value).join(', ');
    const [ax, ay, bx, by] = vp.convertToViewportRectangle(note.rect);
    const x = Math.min(ax, bx), top = Math.min(ay, by), width = Math.abs(ax - bx), height = Math.abs(ay - by);
    const area = { x0: x, x1: x + width, y: top, bottom: top + height };
    const values = String(str).split(/\r\n?|\n/).map(line => line.trim());
    const size = isMark ? Math.min(height, 14) : note.defaultAppearanceData?.fontSize || Math.min(12, height / values.length * .75);
    let lines;
    // pdf.js leaves out the text beside a cropped page, but not what was typed there.
    if (!isMark && (x < -1 || top < -1 || area.x1 > vp.width + 1 || area.bottom > vp.height + 1)) {
      if (!drawn) await paintedGlyphs(page, window.pdfjsLib, drawn = new Map()).catch(() => {});
      lines = seenLines(drawn.get(note.id) ?? [], vp, area, size, note.comb);
    } else if (isMark && (x + width / 2 < 0 || x + width / 2 > vp.width || top + height / 2 < 0 || top + height / 2 > vp.height)) continue;
    else lines = values.map((str, i) => ({ str, x: x + 2, y: values.length > 1 ? top + (i + 1) * size * 1.2 : top + height / 2 + size * .35,
      x1: x + Math.min(width, 2 + size * [...str].reduce((sum, c) => sum + (CJK.test(c) ? 1 : .55), 0)) }));
    for (const line of lines) if (line.str) {
      items.push({ ...line, size, joined: null, typed: true, origin: [line.x, line.y], advance: 0, angle: 0, unsupported: true, area });
    }
  }
  return items;
}

/** Put an entry after its label or, if it has none, below the line above it. */
export function addTyped(items, item) {
  const most = (list, value) => list.reduce((a, b) => value(b) > value(a) ? b : a);
  const beside = items.filter(other => !other.vertical && Math.abs(other.y - item.y) < Math.max(item.size, other.size) * .7);
  const before = beside.filter(other => other.x <= item.x), above = items.filter(other => other.y < item.y);
  if (beside.length) item.y = most(before.length ? before : beside, other => before.length ? other.x : -other.x).y;
  let at = before.length ? items.indexOf(most(before, other => other.x)) + 1
    : beside.length ? items.indexOf(most(beside, other => -other.x))
      : above.length ? items.indexOf(most(above, other => other.y)) + 1 : 0;
  // That line may be written in several pieces.
  const goesOn = (a, b) => Math.abs(a.y - b.y) < a.size * .3 && b.x > a.x && b.x - a.x1 < a.size * 1.5;
  if (!beside.length) while (at && at < items.length && goesOn(items[at - 1], items[at])) at++;
  items.splice(at, 0, item);
}

/**
 * 한 쪽의 글자 조각들. 쪽이 돌아가 있어도(/Rotate) 화면에 보이는 방향으로 맞춥니다.
 * → { items: [{ str, x, x1, y, size, trail, vertical }], width, height }   (PDF에 적힌 순서 그대로)
 *    x~x1: 가로 범위, y: 글자 밑줄(baseline)의 세로 위치(아래로 갈수록 커짐), size: 글자 크기
 *    trail: 조각 뒤에 빈칸이 있었는지(알 수 없으면 undefined), joined: 틈은 있어도 빈칸 없이 이어지는 앞 조각
 * ends 이면 줄 끝의 빈칸까지 확인합니다. typed 이면 서식 칸에 입력한 값과 쪽 위에 적은 글상자도 읽습니다.
 * upright 이면 글자 대부분이 옆으로 누운 쪽을 바로 세워 읽고, 그때의 회전 각도를 rotation 으로 돌려줍니다.
 * 그 각도를 이미 알면 rotation 으로 넘깁니다.
 */
export async function pageItems(page, { upright = false, typed = false, ends = false, rotation } = {}) {
  let vp = page.getViewport({ scale: 1, rotation });
  const tc = await page.getTextContent();
  const T = window.pdfjsLib.Util.transform;
  for (const it of tc.items) if (it.str) it.str = it.str.replace(CONTROLS, ' ');
  await checkSpaces(page, tc.items, ends);
  await plainItems(page, tc.items);
  if (upright) {
    const turns = [0, 0, 0, 0];
    for (const it of tc.items) {
      if (!it.str?.trim()) continue;
      const m = T(vp.transform, it.transform);
      turns[(Math.round(Math.atan2(m[1], m[0]) / (Math.PI / 2)) + 4) % 4] += it.str.length;
    }
    const most = turns.indexOf(Math.max(...turns));
    if (most) vp = page.getViewport({ scale: 1, rotation: (vp.rotation - most * 90 + 360) % 360 });
  }
  const items = [];
  for (const it of tc.items) {
    if (!('str' in it)) continue;
    if (!it.str || !it.str.trim()) {
      // 빈칸만 있는 조각: 바로 앞 조각 뒤에 빈칸이 있었다는 표시만 남깁니다.
      if (it.str && items.length) items[items.length - 1].trail = true;
      continue;
    }
    const m = T(vp.transform, it.transform);
    const size = Math.hypot(m[2], m[3]) || it.height || 10;
    const ang = Math.atan2(m[1], m[0]);
    const str = it.str;
    // 앞뒤 빈칸만큼 가로 범위를 줄입니다(빈칸 너비는 글자 크기의 0.3배쯤으로 어림).
    const lead = str.length - str.trimStart().length, trail = str.length - str.trimEnd().length;
    const w = Math.max(0, (it.width || 0) * Math.cos(ang));
    let x = m[4] + Math.min(w, lead * size * 0.3);
    let x1 = m[4] + w - Math.min(w, trail * size * 0.3);
    if (x1 < x) x1 = x;
    const offset=Math.min(it.width||0,lead*size*.3);
    const origin=[m[4]+offset*Math.cos(ang),m[5]+offset*Math.sin(ang)];
    const advance=Math.max(0,(it.width||0)-offset-trail*size*.3);
    const unsupported=it.dir!=='ltr' || Math.abs(m[2]*Math.cos(ang)+m[3]*Math.sin(ang))>size*.04;
    items.push({ origin,advance,angle:ang,unsupported,joined: it.joined && items.at(-1),font: it.fontName,str: str.trim(), x, x1, y: m[5], size, trail: trail > 0 || it.ended, angled: Math.abs(ang) > .015 || it.dir !== 'ltr', vertical: Math.abs(Math.sin(ang)) > 0.7 });
  }
  if (typed) for (const item of await typedItems(page, vp)) addTyped(items, item);
  return { items, width: vp.width, height: vp.height, rotation: vp.rotation };
}

/** 같은 높이에 있는 조각을 한 행으로 묶습니다(위에서 아래로, 왼쪽에서 오른쪽으로 정렬). */
export function groupRows(items) {
  const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  const rows = [];
  for (const it of sorted) {
    const r = rows[rows.length - 1];
    if (r && Math.abs(it.y - r.y) <= Math.max(2, Math.min(it.size, r.size) * 0.45)) {
      r.items.push(it);
      r.y += (it.y - r.y) / r.items.length;
      r.size = Math.max(r.size, it.size);
    } else rows.push({ y: it.y, size: it.size, items: [it] });
  }
  for (const r of rows) {
    r.items.sort((a, b) => a.x - b.x);
    r.x0 = r.items[0].x;
    r.x1 = Math.max(...r.items.map(i => i.x1));
  }
  return rows;
}

/** 나란한 조각들을 한 문자열로 잇습니다. 틈이 벌어져 있으면 빈칸을 넣습니다. */
export function joinItems(list, wideGap = null) {
  let s = '', last = null;
  for (const it of list) {
    if (last) {
      const gap = it.x - last.x1, em = Math.min(it.size, last.size);
      if (wideGap && gap > em * 2.5) s += wideGap;
      else if ((last.spaced ?? gap > em * (it.joined === last ? 0.6 : 0.18)) && !/\s$/.test(s)) s += ' ';
    }
    s += it.str;
    last = it;
  }
  return s;
}

/** 글이 차지하는 폭. 너비가 높이와 같은 글자(한글·한자·가나)가 1입니다. */
export const spanOf = str => [...str].reduce((sum, c) => sum + (/[\u3040-\u30FF\u3131-\u318E\u4E00-\u9FFF\uAC00-\uD7A3]/.test(c) ? 1 : /[.,;:'|!il·()[\]~*-]/.test(c) ? 0.35 : 0.6), 0);

/** 이름으로 보아 굵은 글꼴로 적은 조각인지. 논문을 만드는 TeX은 굵은 글꼴을 Medi 나 CMBX 라고 부릅니다. */
export const isBold = (page, { font }) => page.commonObjs.has(font) && /bold|black|heavy|demi|-medi(?!um)|cmbx|,b\b|견고딕|헤드라인|headline/i.test(page.commonObjs.get(font)?.name ?? '');

/** 맑은 고딕으로 적은 글의 폭 */
export const widthIn = (text, size) => size * [...text].reduce((total, c) => total + (/[\u1100-\uFFEF]/.test(c) ? 0.92 : /[A-Z%&@]/.test(c) ? 0.68 : /[ .,;:'|!il·()[\]~-]/.test(c) ? 0.33 : 0.58), 0);

/** 조각을 낱말로 나눕니다. 글자들이 차지하고 남은 폭을 낱말 사이 빈칸이 고르게 나눠 가집니다. */
export function wordsOf(item) {
  const words = item.str.split(/\s+/), last = words.length - 1;
  if (!last) return [item];
  const letters = spanOf(words.join('')), width = item.x1 - item.x;
  const unit = Math.min(item.size, width / (letters + last * 0.25)), space = (width - letters * unit) / last;
  let next = item.x;
  return words.map((str, i) => {
    const x = next, x1 = i === last ? item.x1 : x + spanOf(str) * unit;
    next = x1 + space;
    return { ...item, str, x, x1, trail: i === last ? item.trail : true };
  });
}

/** 스캔본은 글자를 먼저 읽으면 바꿀 수 있으므로 다른 오류와 구분합니다. `pictured`는 글자 일부만 그림인 문서입니다. */
export const noText = (message, pictured = false) => Object.assign(new UserError(message), { reason: 'scan', pictured });
/** What a note says of pages whose letters a file lacks, all of them or some. */
export const leftOut = (empty, partly) => (empty.length ? uiText` · 추출된 글자가 없는 쪽: ${formatPages(empty)}쪽` : '')
  + (partly.length ? uiText` · 그림 속 글자가 빠진 쪽: ${formatPages(partly)}쪽` : '');
/** What the preview of such a page says. */
export const partHint = uiText('글자 일부가 그림으로 들어 있는 PDF입니다. 글자를 먼저 읽어야 바꿀 수 있습니다.');

export const median = arr => {
  if (!arr.length) return 0;
  const a = [...arr].sort((x, y) => x - y);
  return a[a.length >> 1];
};

/** 한 행 안에 칸을 나눌 만큼 큰 틈이 있는지. 낱말 사이보다 넓은 틈이 셋 넘게 있어도 칸으로 봅니다. */
/** 한 열의 글자들이 맞춰 선 쪽. 맞춰 서지 않았으면 빈 글자입니다. */
export function sideOf(cells) {
  const spread = at => Math.max(...cells.map(at)) - Math.min(...cells.map(at));
  const left = spread(({ x0 }) => x0), right = spread(({ x1 }) => x1);
  return Math.min(left, right) < 2 ? right < left ? 'right' : 'left' : spread(({ x0, x1 }) => x0 + x1) < 4 ? 'center' : '';
}
export function hasBigGap(row, em) {
  let narrow = 0;
  for (let i = 1; i < row.items.length; i++) {
    const gap = row.items[i].x - row.items[i - 1].x1;
    if (gap >= em) return true;
    if (gap >= em * 0.6) narrow++;
  }
  return narrow > 2;
}

/** 좁아도 경계인 틈: 왼쪽은 오른쪽 맞춤, 오른쪽은 왼쪽 맞춤이라 거의 모든 행의 글자가 한자리에서 끝나고 시작합니다. */
function isAligned(table, x) {
  const pairs = table.flatMap(({ items }) => {
    const next = items.findIndex(it => (it.x + it.x1) / 2 > x);
    return next > 0 ? [[items[next - 1], items[next]]] : [];
  });
  const end = median(pairs.map(([a]) => a.x1)), start = median(pairs.map(([, b]) => b.x));
  const lined = pairs.filter(([a, b]) => Math.abs(a.x1 - end) < 1 && Math.abs(b.x - start) < 1).map(([a]) => a.x);
  // 길이가 모두 같으면 ‘1반 김하나’처럼 한 칸에 든 낱말일 수 있습니다.
  return lined.length >= Math.max(5, pairs.length * 0.8) && Math.max(...lined) - Math.min(...lined) > 2;
}

/**
 * 표처럼 생긴 행들에서 “어느 행의 글자도 지나가지 않는 세로 띠”를 찾아 열의 경계로 삼습니다.
 * → 경계의 x 좌표 배열(오름차순)
 */
export function findSeparators(rows, em) {
  const table = rows.filter(r => hasBigGap(r, em));
  if (!table.length) return [];
  const STEP = 0.25, lo = Math.min(...table.map(r => r.x0)), at = x => Math.round((x - lo) / STEP);
  // 자리마다 몇 행이 지나가는지
  const cover = new Uint16Array(Math.max(1, at(Math.max(...table.map(r => r.x1)))));
  for (const r of table) for (const it of r.items) for (let i = at(it.x); i < at(it.x1); i++) cover[i]++;
  // `allow`개 행까지만 지나가는 띠
  const strips = (allow, from = 0, to = cover.length) => {
    const out = [];
    for (let i = from, start = -1; i <= to; i++) {
      const empty = i < to && cover[i] <= allow;
      if (empty && start < 0) start = i;
      if (!empty && start >= 0) {
        if (start > 0 && i < cover.length) out.push({ start, end: i, width: (i - start) * STEP, middle: lo + (start + i) / 2 * STEP });
        start = -1;
      }
    }
    return out;
  };
  // 행이 많으면 한두 행이 삐져나와도 봐주고, 여러 행이 한자리에서 갈라지는 좁은 틈도 경계로 봅니다.
  const allow = Math.floor(table.length * 0.04), many = table.length > 4;
  const enough = many ? em * 0.6 : em * 0.75 + 2;
  const seps = strips(allow).filter(({ width }) => width >= enough);
  // 제목은 왼쪽, 숫자는 오른쪽에 맞춘 표에서는 제목 한 줄이 틈을 막습니다. 경계는 그 제목도 비켜 가는 자리에 둡니다.
  if (many) for (const strip of strips(allow + 1)) {
    if (seps.some(({ middle }) => middle > lo + strip.start * STEP && middle < lo + strip.end * STEP)) continue;
    if (strip.width < enough && (strip.width < 1 || !isAligned(table, strip.middle))) continue;
    const [free] = strips(allow, strip.start, strip.end).sort((a, b) => b.width - a.width);
    seps.push(free ?? strip);
  }
  return seps.map(({ middle }) => middle).sort((a, b) => a - b);
}
