import { english, localize } from '../lang.js';
import { lib } from '../core/libs.js';
import { baseName, extOf, outputNames, readBytes, safeName, UserError } from '../core/files.js';
import { readPackage, savePackage, tooLarge } from './_hm-package.js';
import { replaceText, textGroups } from './_hm-text.js';

const t = (ko, en) => english ? localize(en) : ko;
const maxRows = 500;
const sizeError = () => new UserError(t('명단을 500행, 200열, 16MB 이내로 나눠 주세요.', 'Split the roster into groups of up to 500 records, 200 columns and 16 MB.'));
const fields = /\{\{([^{}\r\n]{1,100})\}\}/gu;
const key = name => name.trim().normalize('NFC');
const templateCache = new WeakMap();
const rosterCache = new WeakMap();

function cached(map, file, read) {
  if (!map.has(file)) map.set(file, read(file).catch(error => { map.delete(file); throw error; }));
  return map.get(file);
}

function csvText(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { return new TextDecoder('euc-kr').decode(bytes); }
}

async function workbook(file) {
  if (file.size > 16 * 1024 * 1024) throw sizeError();
  const bytes = await readBytes(file);
  const csv = extOf(file.name) === 'csv';
  const XLSX = await lib.xlsx();
  // Reject large ZIP expansions before the workbook parser allocates its tables.
  if (!csv && bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const JSZip = await lib.jszip();
    const zip = await JSZip.loadAsync(bytes);
    let uncompressed = 0;
    for (const entry of Object.values(zip.files)) {
      if (entry.dir) continue;
      const n = entry._data.uncompressedSize;
      if (!Number.isSafeInteger(n) || n < 0 || (uncompressed += n) > 80 * 1024 * 1024) throw sizeError();
    }
  }
  // A CSV identifier such as 001 must stay text. In Excel preserve the displayed
  // value, including number formats. No formula is evaluated or linked file opened.
  const options = { sheetRows: 1024, cellHTML: false, cellStyles: true, cellText: true };
  let book;
  try {
    book = csv ? XLSX.read(csvText(bytes), { ...options, type: 'string', raw: true })
      : XLSX.read(bytes, { ...options, type: 'array' });
  } catch {
    throw new UserError(t('명단 파일을 열 수 없습니다. 암호를 해제하거나 CSV로 저장해 보세요.', 'Cannot open the roster. Remove its password or save it as CSV.'));
  }
  const sheets = book.SheetNames.filter((name, i) => !book.Workbook?.Sheets?.[i]?.Hidden && book.Sheets[name]?.['!ref']);
  if (!sheets.length) throw new UserError(t('보이는 시트에 명단이 없습니다.', 'No visible worksheet contains a roster.'));
  return { book, sheets, utils: XLSX.utils };
}

export async function worksheets(file) {
  return (await cached(rosterCache, file, workbook)).sheets;
}

// PDF 양식에서도 한글 메일머지와 같은 표시값·숨김 행·열·용량 검사를 사용합니다.
export async function readRosterRows(file, selection) {
  return parseRows(await cached(rosterCache, file, workbook), selection);
}

function parseRows({ book, sheets, utils }, selection) {
  const name = selection || sheets[0];
  if (!sheets.includes(name)) throw new UserError(t('시트 이름을 확인하세요.', 'Check the worksheet name.') + ' ' + sheets.join(' · '));
  const sheet = book.Sheets[name];
  const { s, e } = utils.decode_range(sheet['!fullref'] || sheet['!ref']);
  if (![s.c, s.r, e.c, e.r].every(Number.isSafeInteger) || e.c - s.c >= 200 || e.r >= 1024) throw sizeError();
  const headers = new Map(), rows = [];
  let header = true;
  for (let r = s.r; r <= e.r; r++) {
    if (sheet['!rows']?.[r]?.hidden) continue;
    const cells = new Map();
    for (let c = s.c; c <= e.c; c++) {
      if (sheet['!cols']?.[c]?.hidden) continue;
      const address = utils.encode_cell({ r, c });
      const cell = sheet[address];
      if (!cell || cell.t === 'z') continue;
      if (cell.t === 'e' || (cell.f && cell.v == null)) {
        throw new UserError(address + ' · ' + t('수식 결과를 확인하고 값으로 붙여 넣으세요.', 'Check the formula and paste its result as a value.'));
      }
      const value = String(cell.w ?? cell.v ?? '').replace(/[\t\r\n]+/g, ' ').trim();
      if (value) cells.set(c, value);
    }
    if (!cells.size) continue;
    if (header) {
      for (const [col, value] of cells) {
        const field = key(value);
        if (headers.has(field) || field === '#' || /[{}]/.test(field)) {
          throw new UserError(t('중복되거나 쓸 수 없는 열 제목입니다.', 'Duplicate or reserved column heading.') + ' ' + value);
        }
        headers.set(field, col);
      }
      header = false;
    } else {
      if (rows.length >= maxRows) throw sizeError();
      rows.push({ row: r + 1, values: new Map(Array.from(headers, ([label, col]) => [label, cells.get(col) || ''])) });
    }
  }
  if (!rows.length) throw new UserError(t('첫 행에 열 제목을, 다음 행부터 명단을 넣어 주세요.', 'Add column headings followed by at least one record.'));
  return { name, sheets, headers, rows };
}

function markers(pkg) {
  const names = new Set();
  let count = 0;
  for (const section of pkg.sections) {
    for (const group of textGroups(section)) {
      const text = group.map(node => node.data).join('');
      for (const match of text.matchAll(fields)) {
        if (++count > 20_000) throw tooLarge();
        names.add(key(match[1]));
      }
      if (/\{\{|\}\}/.test(text.replace(fields, ''))) {
        throw new UserError(t('양식에서 닫히지 않거나 비어 있는 {{표시 문구}}를 확인하세요.', 'Check for incomplete or empty {{fields}} in the template.'));
      }
    }
  }
  if (!names.size) throw new UserError(t('양식의 본문이나 표에 {{이름}}처럼 표시 문구를 넣어 주세요.', 'Place a field such as {{Name}} in a paragraph or table cell.'));
  return [...names];
}

function fileStem(value) {
  const name = safeName(value.replace(/[\u202a-\u202e\u2066-\u2069]/g, ''));
  return safeName(Array.from(name).slice(0, 58).join(''));
}

export async function planMerge(files, opts = {}) {
  const template = files.find(f => /\.hwpx?$/i.test(f.name));
  const roster = files.find(f => /\.(?:xlsx?|csv)$/i.test(f.name));
  if (files.length !== 2 || !template || !roster) {
    throw new UserError(t('한글 양식 한 개와 Excel 또는 CSV 명단 한 개만 넣어 주세요.', 'Add one Hangul template and one Excel or CSV roster.'));
  }
  const [pkg, data] = await Promise.all([
    cached(templateCache, template, readPackage),
    cached(rosterCache, roster, workbook),
  ]);
  const columns = markers(pkg);
  const table = parseRows(data, opts.sheet);
  const { rows, headers } = table;
  const pattern = opts.output === 'combined' ? '' : (opts.pattern || '').trim().replace(/\.(?:hwpx?|pdf)$/i, '');
  if (/\{\{|\}\}/.test(pattern.replace(fields, ''))) {
    throw new UserError(t('파일 이름 규칙에서 {{열 제목}}을 확인하세요.', 'Check {{fields}} in the file name pattern.'));
  }
  if (pattern.length > 240) throw new UserError(t('파일 이름 규칙을 240자 이내로 줄여 주세요.', 'Limit the file name pattern to 240 characters.'));
  const used = new Set([...columns, ...Array.from(pattern.matchAll(fields), m => key(m[1]))]);
  const absent = [...used].filter(label => label !== '#' && !headers.has(label));
  if (absent.length) throw new UserError(t('명단에 없는 열입니다.', 'Missing columns in the roster.') + ' ' + absent.join(' · '));
  const width = Math.max(2, String(rows.length).length);
  let blanks = 0;
  for (const [i, record] of rows.entries()) {
    const serial = String(i + 1).padStart(width, '0');
    record.values.set('#', serial);
    for (const label of used) {
      const value = record.values.get(label);
      if (!value) {
        if (!opts.allowEmpty) throw new UserError(t('빈칸을 확인하세요.', 'Check the blank cell.') + ' ' + record.row + ' · ' + label);
        blanks++;
      } else if (value.length > 4096) throw new UserError(t('내용이 너무 깁니다.', 'The value is too long.') + ' ' + record.row + ' · ' + label);
    }
    const raw = pattern ? pattern.replace(fields, (_, label) => record.values.get(key(label)))
      : baseName(template.name) + '_' + serial;
    record.name = fileStem(raw || serial) + '.hwpx';
  }
  const unique = outputNames(rows);
  rows.forEach((record, i) => { record.name = unique[i]; });
  return { pkg, columns, ...table, blanks, combinedName: fileStem(baseName(template.name)) + '-all.pdf' };
}

export async function fillTemplate(pkg, record) {
  const sections = pkg.sections.map(doc => doc.cloneNode(true));
  for (const section of sections) {
    // Bound expansion for a document that repeats one long spreadsheet field.
    let added = 0;
    replaceText(section, text => Array.from(text.matchAll(fields), match => {
      const value = record.values.get(key(match[1]));
      if ((added += value.length) > 4 * 1024 * 1024) throw tooLarge();
      return { start: match.index, end: match.index + match[0].length, value };
    }));
  }
  return savePackage({ ...pkg, sections });
}
