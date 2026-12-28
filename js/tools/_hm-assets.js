import { baseName, fmtBytes, tick, UserError } from '../core/files.js';
import { fileToCanvas, encode } from '../core/image.js';
import { lib } from '../core/libs.js';
import { byteLimit, sizeReport } from '../core/pdf-limit.js';
import { all, direct, invalid, readEntry, savePackage, t, tooLarge } from './_hm-package.js';

function imageType(b) {
  const has = (...magic) => magic.every((x,i) => b[i] === x);
  if (has(255,216,255)) return 'jpg';
  if (has(137,80,78,71,13,10,26,10)) return 'png';
  if (has(71,73,70,56)) return 'gif';
  if (has(66,77)) return 'bmp';
  if (has(73,73,42,0) || has(77,77,0,42)) return 'tif';
  if (has(82,73,70,70) && String.fromCharCode(...b.subarray(8,12)) === 'WEBP') return 'webp';
  return '';
}

export function embedded(pkg) {
  const images = new Set();
  for (const [id,path] of pkg.bins) {
    const mime = pkg.items.get(id).getAttribute('media-type');
    if (/\.(jpe?g|png|gif|bmp|tiff?|webp)$/i.test(path) || /^image\/(jpeg|png|gif|bmp|tiff|webp)$/i.test(mime))
      images.add(path);
  }
  return [...images];
}

// Check dimensions before decoding. Reducing the canvas size alone would not
// bound the browser's initial bitmap allocation. Unsupported encodings stay as-is.
function canResize(source,type) {
  if (source.length < 4096) return false;
  const data = new DataView(source.buffer,source.byteOffset,source.length);
  const fits = (w,h) => w > 0 && h > 0 && w*h <= 60000000;
  if (type === 'png') {
    if (!fits(data.getUint32(16),data.getUint32(20))) return false;
    // Do not flatten an animated PNG to its first frame.
    for (let n=8; n+12 <= source.length; n+=12+data.getUint32(n)) {
      if (data.getUint32(n+4) === 0x6163544c) return false;
      if (data.getUint32(n+4) === 0x49444154) return true;
    }
  }
  if (type === 'jpg') {
    let n = 2;
    while (n+9 <= source.length && source[n++] === 255) {
      while (source[n] === 255) n++;
      if (n+8 > source.length) return false;
      const marker = source[n++], length = data.getUint16(n);
      if (length < 2 || marker === 0xda || marker === 0xd9) return false;
      if (marker >= 0xc0 && marker <= 0xc2)
        return length >= 8 && fits(data.getUint16(n+5),data.getUint16(n+3));
      n += length;
    }
  }
  return false;
}

// Preserve the original codec, image references, print size, clip and alpha.
// If decoding is unsupported or encoding makes the file larger, keep the source.
async function encodeImages(pkg, images, [maxSide,quality], step) {
  const add = new Map();
  for (const [i,path] of images.entries()) {
    step(i / images.length);
    await tick();
    const source = await readEntry(pkg.zip.file(path));
    const type = imageType(source);
    if (!canResize(source,type)) continue;
    let canvas;
    try {
      canvas = await fileToCanvas(new File([source],path,{type:type === 'png' ? 'image/png' : 'image/jpeg'}), { maxSide });
      const encoded = await encode(canvas, type, quality);
      if (encoded.size < source.length) add.set(path, new Uint8Array(await encoded.arrayBuffer()));
    } catch { /* An unsupported embedded image stays byte-for-byte intact. */ }
    finally { if (canvas) canvas.width=canvas.height=0; }
  }
  step(1);
  return { bytes:await savePackage(pkg, { add, keepPreview:true }), count:add.size };
}

export async function compressDocument(pkg, opts, step) {
  const file = pkg.file;
  const target = opts.level === 'target';
  const cap = target ? byteLimit(opts.limitMB) : 0;
  const levels = { clear:[2400,.88], balanced:[1800,.79], small:[1280,.67] };
  const images = embedded(pkg).filter(path => /\.(png|jpe?g)$/i.test(path));
  // Try the clearest copy first. Each pass starts with the original embedded
  // images so a smaller budget never causes cumulative JPEG degradation.
  const attempts = target && images.length ? [...Object.values(levels),[960,.55],[640,.45]]
    : [levels[opts.level] || levels.balanced];
  let size = file.size;
  let best = { name:file.name, blob:file, note:t('더 작아지지 않아 원본을 유지했습니다.', 'The original was already smaller and was kept.') };
  if (target && size <= cap) best.note = t('목표 이내여서 원본을 유지했습니다.', 'Already within the target. Original kept.');
  for (let i=0; i<attempts.length && size>cap; i++) {
    const {bytes,count} = await encodeImages(pkg,images,attempts[i], f=>step((i+f)/attempts.length));
    if (bytes.length >= size) continue;
    size = bytes.length;
    const note = t('줄인 그림 ', 'Images optimized: ') + count + ' · ' + fmtBytes(file.size) + ' → ' + fmtBytes(size);
    best = { name:baseName(file.name) + '_small.hwpx', bytes, note };
  }
  if (target) {
    const report = sizeReport(size,opts.limitMB);
    best.overLimit = report.overLimit;
    best.note += ' · ' + report.note;
  }
  return best;
}

function cellText(cell) {
  const paragraphs = direct(cell,'subList').flatMap(list => direct(list,'p'));
  return paragraphs.map(p => direct(p,'run').flatMap(run => direct(run,'t')).map(el =>
    Array.from(el.childNodes, n => {
      if (n.nodeType === 3 || n.nodeType === 4) return n.data;
      if (n.localName === 'tab') return '\t';
      if (n.localName === 'lineBreak') return '\n';
      return ' ';
    }).join('')
  ).join('')).join('\n');
}

function number(el, name, fallback) {
  const attr = el?.getAttribute(name);
  if (attr == null) return fallback;
  if (!/^\d+$/.test(attr)) throw invalid();
  return Number(attr);
}

// Keep each original table as a worksheet with true merged cells. A combined
// sheet also allows filtering by document when many forms are submitted.
function tableData(table, state) {
  const rows = direct(table,'tr');
  const height = number(table,'rowCnt',rows.length), width = number(table,'colCnt',0);
  if (!height || !width) throw invalid();
  state.area += height * width;
  if (state.area > 300000 || width > 1024 || height > 65536) throw tooLarge();
  const values = Array.from({length:height}, () => Array(width).fill(''));
  const occupied = new Uint8Array(height * width);
  const merges = [];
  for (const [row,tr] of rows.entries()) {
    let cursor = 0;
    for (const cell of direct(tr,'tc')) {
      const address = direct(cell,'cellAddr')[0], span = direct(cell,'cellSpan')[0];
      while (cursor < width && occupied[row * width + cursor]) cursor++;
      const r = number(address,'rowAddr',row), c = number(address,'colAddr',cursor);
      const h = number(span,'rowSpan',1), w = number(span,'colSpan',1);
      if (!h || !w || r+h > height || c+w > width) throw invalid();
      for (let y=r;y<r+h;y++) for (let x=c;x<c+w;x++) {
        if (occupied[y*width+x]) throw invalid();
        occupied[y*width+x]=1;
      }
      const value = cellText(cell);
      if (value.length > 32767) throw new UserError(t('Excel 한 셀의 최대 글자 수를 넘었습니다.', 'A cell exceeds the Excel text limit.'));
      values[r][c] = value;
      if (w > 1 || h > 1) merges.push({ s:{r,c}, e:{r:r+h-1,c:c+w-1} });
      cursor = c+w;
    }
  }
  return { values, merges };
}

export async function collectAssets(pkg, type, state, step) {
  if (type !== 'tables') {
    const paths = embedded(pkg);
    let index = 0;
    for (const [i,path] of paths.entries()) {
      step(i / paths.length);
      const bytes = await readEntry(pkg.zip.file(path));
      const ext = imageType(bytes);
      if (!ext) continue;
      const name = baseName(pkg.file.name) + '_' + String(++index).padStart(3,'0') + '.' + ext;
      state.images.push({ bytes, name });
    }
  }
  if (type !== 'images') {
    let index = 0;
    for (const section of pkg.sections) for (const table of all(section,'tbl')) {
      if (state.tables.length >= 300) throw tooLarge();
      state.tables.push({ file:pkg.file.name, index:++index, ...tableData(table,state) });
    }
  }
}

export async function finishAssets({ images, tables }) {
  if (!images.length && !tables.length) throw new UserError(t('추출할 그림이나 표가 없습니다. 선택한 항목을 확인하세요.',
    'No matching images or tables were found. Check your selection.'));
  if (!tables.length) return images;
  const XLSX = await lib.xlsx();
  const { book_new, book_append_sheet, aoa_to_sheet } = XLSX.utils;
  const book = book_new();
  const cols = Math.max(...tables.map(({values}) => values[0].length));
  const height = tables.reduce((n,table)=>n+table.values.length,0);
  // Combining a narrow tall table and a very wide one can create a huge
  // sparse rectangle. Keep all individual sheets even if that summary is omitted.
  if (tables.length > 1 && height * (cols+3) <= 1500000) {
    const rows = [[t('파일 이름','File name'), t('표','Table'), t('행','Row'),
      ...Array.from({length:cols},(_,i)=>t('열 ','Column ') + (i+1))]];
    for (const {file,index,values} of tables) {
      for (const [i,data] of values.entries()) rows.push([file,index,i+1,...data]);
    }
    const sheet = aoa_to_sheet(rows);
    sheet['!autofilter'] = { ref:sheet['!ref'] };
    sheet['!cols'] = [{wch:32},{wch:8},{wch:8}];
    book_append_sheet(book, sheet, t('전체 표','All tables'));
  }
  for (const [i,{values,merges}] of tables.entries()) {
    // Plain strings, including "=..." and leading zeros, never become formulas.
    const sheet = aoa_to_sheet(values);
    sheet['!merges'] = merges;
    sheet['!cols'] = Array.from({length:values[0].length},()=>({wch:20}));
    book_append_sheet(book, sheet, t('표 ','Table ') + (i+1));
  }
  const bytes = new Uint8Array(XLSX.write(book, { bookType:'xlsx', type:'array', compression:true }));
  return [{ name:baseName(tables[0].file)+'_tables.xlsx', bytes, note:t('표 ','Tables: ')+tables.length }, ...images];
}
