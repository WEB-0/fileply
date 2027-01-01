import {typedCell,styleSheets} from './_excel-values.js';
import { hasModel } from './_ocr-languages.js';
import { scanReader, recognitionField } from './_scan-reader.js';
import { scanTables } from './_scan-table.js';
import { ruledGrid } from './_ruled-grid.js';
import { english, uiText, localize } from '../lang.js';
// PDF 표를 Excel로 — 글자의 위치를 보고 행과 열을 나눠 칸에 옮깁니다
import { baseName, tick } from '../core/files.js';
import { openDoc, exportPages } from '../core/pdf.js';
import { lib } from '../core/libs.js';
import { h } from '../core/dom.js';
import { pageItems, groupRows, joinItems, median, hasBigGap, findSeparators, leftOut, noText, partHint } from './_cv-text.js';
import { fillIn, letterPictures, scanOf, textOn, withText } from './_pdf-pictures.js';

function toValue(s) {
  const t = s.trim();
  if (t.length <= 15 && /^-?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/.test(t) && !/^-?0\d/.test(t)) return Number(t.replace(/,/g, ''));
  return t;
}

/** 행들을 칸 배열(aoa)로 바꿉니다. */
function toGrid(rows, seps, em,value) {
  const edges = [Math.min(...rows.map(r => r.x0)), ...seps, Math.max(...rows.map(r => r.x1))];
  const colOf = x => { let c = 0; while (c < seps.length && x > seps[c]) c++; return c; };
  // 여러 열에 걸친 글자는 제 폭이나 열 폭의 절반을 처음 채우는 열에 둡니다.
  const colOfPart = (x0, x1) => {
    for (let c = colOf(x0); c < seps.length; c++) {
      if (Math.min(x1, edges[c + 1]) - Math.max(x0, edges[c]) >= Math.min(x1 - x0, edges[c + 1] - edges[c]) / 2) return c;
    }
    return seps.length;
  };
  return rows.map(r => {
    const cells = [];
    if (!hasBigGap(r, em)) cells[colOf(r.x0 + 0.5)] = [...r.items];     // 제목·문장 줄은 한 칸에 통째로
    else {
      // 이어진 낱말은 한 칸에 둡니다. 두 열에 걸친 제목도 나뉘지 않습니다.
      const parts = [];
      for (const it of r.items) {
        const last = parts.at(-1)?.at(-1);
        if (last && it.x - last.x1 < it.size && !seps.some(x => x > last.x1 - 0.5 && x < it.x + 0.5)) parts.at(-1).push(it);
        else parts.push([it]);
      }
      for (const part of parts) (cells[colOfPart(part[0].x, part.at(-1).x1)] ||= []).push(...part);
    }
    const out = [];
    for (let c = 0; c <= seps.length; c++) out.push(cells[c] ? value(joinItems(cells[c])) : null);
    return out;
  });
}

/** 쪽들을 읽어 표로 만듭니다. → [{ n, grid }] */
async function readTables(doc, idx, oneSheet, progress = () => {}, rules = true, recognize, value=toValue, file, signal) {
  const pages = [], scans = [];
  for (let k = 0; k < idx.length; k++) {
    if (k % 4 === 0) { progress(k / idx.length * (hasModel(recognize) ? 0.1 : 1), uiText`${k + 1} / ${idx.length}쪽 읽는 중`); await tick(); }
    const page = await doc.getPage(idx[k] + 1);
    const { items, rotation } = await pageItems(page, { upright: true, typed: true });
    // 숫자가 그림으로 들어 있는 쪽은 숫자가 빠진 표가 되므로, 스캔한 쪽처럼 읽어야 옮깁니다.
    const letters = items.length ? await letterPictures(doc, idx[k] + 1, { items, rotation }).catch(() => []) : [];
    if (letters.length || !items.length) {
      pages.push({ n: idx[k] + 1, rows: [], merges: [], ...(letters.length && { letters, items, rotation }) });
      scans.push(pages.at(-1));
      continue;
    }
    const scan = await scanOf(doc, idx[k] + 1).catch(() => null);
    const table = rules && await ruledGrid(page, items, value,undefined,rotation).catch(() => null);
    page.cleanup();
    pages.push({ n: idx[k] + 1, rows: table ? [] : groupRows(items.filter(i => !i.vertical)), merges: [], scan, ...table });
    if (scan) scans.push(pages.at(-1));
  }
  if (scans.length && hasModel(recognize)) {
    const reader = scanReader(recognize, progress, file, signal);
    try {
      const found = await scanTables(doc, scans, reader, rules, (f, m) => progress(0.1 + f * 0.9, m));
      for (const page of scans) {
        const read = found.get(page.n);
        if (page.scan && !read.items.length) continue;
        const all = page.letters ? fillIn(page.items, read.items, page.letters) : withText(read.items, await textOn(doc, page, read));
        // What is typed on a scan can run another way than its lines. It gets rows of its own below them.
        const items = page.letters ? all : all.filter(i => !i.vertical), below = page.letters ? [] : all.filter(i => i.vertical);
        const table = rules && await (page.letters ? ruledGrid(await doc.getPage(page.n), items, value, undefined, page.rotation)
          : ruledGrid(null, items, value, read.segments)).catch(() => null);
        Object.assign(page, { rows: table ? [] : groupRows(items.filter(i => !i.vertical)), merges: [], grid: undefined, scan: null, below }, table);
      }
    } finally { await reader.close(); }
  }
  const emOf = rows => median(rows.flatMap(r => r.items.map(i => i.size))) || 10;
  if (oneSheet) {
    // 여러 쪽에 걸친 표의 열이 어긋나지 않도록 모든 쪽을 함께 보고 열을 정합니다.
    const all = pages.flatMap(p => p.rows), em = emOf(all), seps = findSeparators(all, em);
    for (const p of pages) p.grid ??= toGrid(p.rows, seps, em,value);
  } else {
    for (const p of pages) { const em = emOf(p.rows); p.grid ??= toGrid(p.rows, findSeparators(p.rows, em), em,value); }
  }
  for (const { grid, below = [] } of pages) grid.push(...below.map(({ str }) => [value(str)]));
  return pages;
}

function combine(pages) {
  const grid = [], merges = [];
  for (const page of pages) {
    const offset = ({r,c}) => ({r:r+grid.length,c});
    for (const m of page.merges) merges.push({s:offset(m.s),e:offset(m.e)});
    for (const row of page.grid) grid.push(row);
  }
  return {grid, merges};
}

function sheetOf(XLSX, {grid, merges},typed) {
  const ws = XLSX.utils.aoa_to_sheet(typed?grid.map(row=>row.map(typedCell)):grid);
  if (merges.length) ws['!merges'] = merges;
  const n = Math.max(0, ...grid.map(r => r.length));
  ws['!cols'] = Array.from({ length: n }, (_, c) => {
    let w = 6;
    for (const r of grid) { const v = r[c]; if (v != null) w = Math.max(w, [...String(v)].reduce((s, ch) => s + (ch.charCodeAt(0) > 255 ? 2 : 1.1), 1)); }
    return { wch: Math.min(60, Math.ceil(w)) };
  });
  return ws;
}

const def = {
  action: uiText('Excel로 바꾸기'),
  help: [
    uiText('표가 들어 있는 PDF를 넣습니다.'),
    uiText('미리 보기에서 칸이 제대로 나뉘는지 확인합니다.'),
    uiText('‘Excel로 바꾸기’를 누르고, 내려받은 파일에서 어긋난 곳만 손봅니다.'),
  ],
  options: [
    recognitionField,
    {id:'typed',type:'check',default:true,showIf:o=>o.format!=='csv',label:english?localize('Use Excel numbers, dates, currencies and percentages'):'숫자·날짜·통화·백분율 자동 인식',hint:english?localize('Codes such as 001 stay text. Turn off to keep all cells as text.'):'001 같은 코드는 글자로 유지해요. 끄면 모든 값을 글자로 저장해요.'},
    {id:'style',type:'check',default:true,showIf:o=>o.format!=='csv',label:english?localize('Cell borders, alignment and wrapping'):'셀 테두리·정렬·자동 줄 바꿈',hint:english?localize('Available for up to 30,000 cells.'):'3만 칸까지 적용해요.'},
    { id: 'rules', type: 'check', default: true, label: english ? localize('Detect ruled tables and merged cells') : '표 테두리와 병합된 셀 인식' },
    { id: 'pages', type: 'pages', label: uiText('바꿀 쪽') },
    { id: 'sheets', type: 'seg', label: uiText('시트 구성'), default: 'page', choices: [['page', uiText('쪽마다 시트')], ['one', uiText('한 시트에 이어서')]], hint: uiText('명렬표처럼 표가 여러 쪽에 이어지면 ‘한 시트에 이어서’가 편합니다.') },
    { id: 'format', type: 'seg', label: uiText('형식'), default: 'xlsx', choices: [['xlsx', 'Excel (XLSX)'], ['csv', 'CSV']] },
  ],
  note: english ? localize('Separate ruled tables are stacked in reading order. Enable OCR for image-only pages. Check numbers against the original. CSV cannot store merges.') : '여러 표는 위에서 아래로 이어 붙여요. 스캔한 쪽은 글자 인식을 켜고 숫자를 확인하세요. CSV에는 병합이 없어요.',
  // 첫 쪽이 어떻게 나뉘는지 표로 보여 줍니다.
  async preview({ files, opts }) {
    const doc = await openDoc(files[0]);
    try {
      const first = exportPages(opts.pages, doc.numPages)[0];
      const [pg] = await readTables(doc, [first], false, undefined, opts.rules,opts.recognize);
      if (!pg.grid.length) return h('p', { class: 'muted' }, uiText`${first + 1}쪽에는 옮길 글자가 없습니다.`);
      const rows = pg.grid.slice(0, 40);
      const spans = new Map();
      for (const {s,e} of pg.merges) {
        for (let i=s.r;i<=e.r;i++) for (let j=s.c;j<=e.c;j++) spans.set(i+','+j,null);
        spans.set(s.r+','+s.c,{rowSpan:e.r-s.r+1,colSpan:e.c-s.c+1});
      }
      return h('div', { class: 'cv-gridprev' },
        h('div', { class: 'cv-textprev-cap' }, uiText`${first + 1}쪽 · ${pg.grid.length}행 × ${pg.grid[0].length}열` + (pg.grid.length > 40 ? uiText(' (앞 40행만 표시)') : '')),
        h('div', { class: 'cv-grid-scroll' }, h('table', { class: 'cv-grid' },
          rows.map((r,i) => h('tr', null, r.map((v,j) => spans.get(i+','+j) === null ? null : h('td', { ...spans.get(i+','+j), class: typeof v === 'number' ? 'num' : '' }, v == null ? '' : String(v))))))),
        pg.scan && h('p', { class: 'muted' }, partHint));
    } finally { doc.destroy(); }
  },
  async run({ files, opts, progress, signal }) {
    const file = files[0], base = baseName(file.name);
    const doc = await openDoc(file);
    try {
      const idx = [...new Set(exportPages(opts.pages, doc.numPages))];
      const one = opts.sheets === 'one';
      const read = await readTables(doc, idx, one, (f, m) => progress(f * 0.9, m), opts.rules,opts.recognize,opts.format==='csv'?toValue:s=>s, file, signal);
      const pages = read.filter(p => p.grid.length), empty = read.filter(p => !p.grid.length), numbers = list => list.map(p => p.n - 1);
      const textless = numbers(empty.filter(p => !p.letters)), pictured = numbers(read.filter(p => p.scan || p.letters && !p.grid.length));
      if (pages.every(p => p.scan)) throw noText(uiText('옮길 수 있는 글자가 없습니다. 스캔한 문서라면 ‘글자 인식 (OCR)’ 도구를 먼저 써 주세요.'), pictured.length > 0);
      progress(0.92, uiText('표 파일을 만드는 중'));
      const XLSX = await lib.xlsx();
      const sheets = one
        ? [{ name: uiText('표'), ...combine(pages) }]
        : pages.map(p => ({ name: uiText`${p.n}쪽`, grid: p.grid, merges: p.merges }));
      const note = s => uiText`${s.grid.length}행 × ${Math.max(...s.grid.map(r => r.length))}열`, left = leftOut(textless, pictured);
      if (opts.format === 'csv') {
        // 엑셀이 한글을 제대로 읽도록 BOM 을 붙입니다.
        return sheets.map((s, i) => ({
          name: sheets.length > 1 ? `${base}_${s.name}.csv` : `${base}.csv`,
          blob: new Blob(['﻿' + XLSX.utils.sheet_to_csv(XLSX.utils.aoa_to_sheet(s.grid))], { type: 'text/csv;charset=utf-8' }),
          note: note(s) + (i ? '' : left),
        }));
      }
      const wb = XLSX.utils.book_new();
      for (const s of sheets) XLSX.utils.book_append_sheet(wb, sheetOf(XLSX, s,opts.typed!==false), s.name);
      let bytes=new Uint8Array(XLSX.write(wb, { type:'array',bookType:'xlsx',compression:true }));
      const cells=sheets.reduce((n,s)=>s.grid.reduce((count,row)=>count+row.length,n),0);
      if(opts.style!==false&&cells<=30000){
        const zip=await (await lib.jszip()).loadAsync(bytes);
        bytes=await styleSheets(zip,sheets);
      }
      return {
        name: base + '.xlsx', bytes, textless, pictured,
        note: (sheets.length > 1 ? uiText`시트 ${sheets.length}개` : note(sheets[0])) + left,
      };
    } finally { doc.destroy(); }
  },
};
export default def;
