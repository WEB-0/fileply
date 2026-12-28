import { baseName, tick, UserError } from '../core/files.js';
import { exportPages } from '../core/pdf.js';
import { lib } from '../core/libs.js';
import { all, direct, invalid, itemPath, packageLimit, readEntry, readPackage, readXml, savePackage,
  sectionPath, serialize, t, tooLarge } from './_hm-package.js';

const unsupported = () => new UserError(t(
  '쪽 경계를 정확히 나눌 수 없습니다. 여러 쪽에 걸친 표나 개체가 있는지 확인하고 해당 쪽을 함께 저장하세요.',
  'Cannot locate a safe page boundary. Keep pages with a continuous table or object together.'));
const incompatible = () => new UserError(t(
  '문서 서식이나 개체를 안전하게 옮길 수 없습니다. 원본을 확인하거나 PDF로 변환해 작업하세요.',
  'These styles or objects cannot be transferred safely. Check the original or use PDF instead.'));
const paragraphs = section => direct(section.documentElement,'p');

function checkParts(pkg) {
  // Linked charts, master pages, history and custom parts have independent
  // relationships. Never silently drop or misdirect them in a new document.
  if (Object.keys(pkg.zip.files).some(path => /^(History|XMLTemplate|DocHistory|Chart|Contents\/(master|chart|history))/i.test(path)) ||
      all(pkg.header,'trackChange').length) throw incompatible();
  for (const item of pkg.items.values()) {
    if (!/^(Contents\/(header|section\d+)\.xml|settings\.xml|BinData\/[^/]+)$/i.test(itemPath(item))) throw incompatible();
  }
  for (const section of pkg.sections) {
    const body = section.documentElement;
    if (!body.children.length || body.children.length !== paragraphs(section).length) throw incompatible();
  }
}

function binaryRefs(pkg) {
  const used = new Set();
  for (const root of [pkg.header, ...pkg.sections]) for (const el of root.querySelectorAll('[binaryItemIDRef]')) {
    const id = el.getAttribute('binaryItemIDRef');
    if (id && id !== '0') used.add(id);
  }
  for (const id of used) if (!pkg.bins.has(id)) throw incompatible();
  return used;
}

// HWPX has separate ID spaces for fonts (one per language), paragraph styles,
// character styles, numbering and object resources. Reserve every destination
// before changing any references, including forward and next-style references.
const lists = ['fontfaces','borderFills','charProperties','tabProperties','numberings','bullets',
  'paraProperties','styles','memoProperties'];
const refs = {
  borderFillIDRef:'borderFills', charPrIDRef:'charProperties', tabPrIDRef:'tabProperties',
  outlineShapeIDRef:'numberings', numberingIDRef:'numberings', bulletIDRef:'bullets',
  paraPrIDRef:'paraProperties', styleIDRef:'styles', nextStyleIDRef:'styles',
  memoShapeIDRef:'memoProperties', binaryItemIDRef:'binary',
};

function rewriteRefs(root, maps) {
  for (const node of [root,...all(root,'*')]) {
    for (const attr of Array.from(node.attributes)) {
      let kind = Object.hasOwn(refs,attr.name) && refs[attr.name];
      if (node.localName === 'fontRef') kind = 'font:' + attr.name.toUpperCase();
      if (node.localName === 'heading' && attr.name === 'idRef')
        kind = node.getAttribute('type') === 'BULLET' ? 'bullets' : 'numberings';
      const value = maps.get(kind)?.get(attr.value);
      if (value != null) attr.value = value;
    }
  }
}

function appendStyles(base, source, maps, serial) {
  const dst = all(base.header,'refList')[0], src = all(source.header,'refList')[0];
  if (!dst || !src) throw incompatible();
  const pending = [];
  function reserve(dest, input, name, attr) {
    const index = new Map();
    maps.set(name,index);
    let next = ['borderFills','numberings','bullets'].includes(name) ? 1 : 0;
    for (const old of dest.children) next = Math.max(next,Number(old.getAttribute('id'))+1);
    for (const entry of input.children) {
      const id = entry.getAttribute('id');
      if (!/^\d+$/.test(id) || index.has(id) || !Number.isInteger(next) || next >= 65535) throw incompatible();
      const copy = entry.cloneNode(true);
      index.set(id,String(next));
      copy.setAttribute('id',String(next++));
      if (name === 'styles') {
        for (const key of ['name','engName']) if (copy.hasAttribute(key))
          copy.setAttribute(key,copy.getAttribute(key) + ' (' + serial + ')');
      }
      pending.push({dest,copy,attr});
    }
  }
  for (const input of src.children) {
    const name = input.localName;
    if (!lists.includes(name)) {
      if (input.childElementCount) throw incompatible();
      continue;
    }
    let dest = direct(dst,name)[0];
    if (!dest) {
      dest = input.cloneNode(false);
      const after = Array.from(dst.children).find(el => lists.indexOf(el.localName) > lists.indexOf(name));
      dst.insertBefore(dest, after || null);
    }
    if (name !== 'fontfaces') reserve(dest,input,name,'itemCnt');
    else {
      for (const font of input.children) {
        const lang = font.getAttribute('lang');
        let face = Array.from(dest.children).find(el=>el.getAttribute('lang') === lang);
        if (!face) { face = font.cloneNode(false); dest.append(face); }
        reserve(face,font,'font:'+lang,'fontCnt');
      }
      dest.setAttribute('itemCnt',String(dest.childElementCount));
    }
  }
  for (const {dest,copy,attr} of pending) {
    rewriteRefs(copy,maps);
    dest.append(copy);
    dest.setAttribute(attr,String(dest.childElementCount));
  }
}

async function appendBins(base, source, add) {
  const index = new Map();
  const list = all(base.manifest,'manifest')[0];
  let seq = base.bins.size;
  for (const [id, path] of source.bins) {
    const ext = /\.([a-z0-9]{1,10})$/i.exec(path)?.[1];
    if (!ext) throw incompatible();
    let key, dest;
    do {
      key = 'image' + (++seq);
      dest = 'BinData/' + key + '.' + ext;
    } while (base.items.has(key) || base.zip.file(dest) || add.has(dest));
    index.set(id,key);
    const item = source.items.get(id).cloneNode(true);
    item.setAttribute('id',key);
    item.setAttribute('href',dest);
    list.append(item);
    base.items.set(key,item);
    base.bins.set(key,dest);
    add.set(dest,await readEntry(source.zip.file(path)));
  }
  return index;
}

async function updateRdf(pkg, add) {
  const path = 'META-INF/container.rdf';
  if (!pkg.zip.file(path)) return;
  const doc = await readXml(pkg.zip,path);
  const templates = [];
  for (const description of direct(doc.documentElement,'Description')) {
    let found = false;
    for (const el of [description,...all(description,'*')]) for (const attr of el.attributes) {
      if (sectionPath.test(attr.value)) {
        if (attr.value === pkg.paths[0]) templates.push(description);
        found = true;
      }
    }
    if (found) description.remove();
  }
  for (let i=0;i<pkg.sections.length;i++) for (const node of new Set(templates)) {
    const copy = node.cloneNode(true);
    for (const el of [copy,...all(copy,'*')]) for (const attr of el.attributes) {
      if (sectionPath.test(attr.value)) attr.value = 'Contents/section'+i+'.xml';
    }
    doc.documentElement.append(copy);
  }
  add.set(path,serialize(doc));
}

function updateSpine(pkg) {
  const items = all(pkg.manifest,'item').filter(item=>sectionPath.test(itemPath(item)));
  const ids = new Set(items.map(item=>item.getAttribute('id')));
  const links = all(pkg.manifest,'itemref').filter(ref=>ids.has(ref.getAttribute('idref')));
  if (!items.length || !links.length) throw invalid();
  const paths = pkg.sections.map((_,i) => 'Contents/section'+i+'.xml');
  for (const [i,path] of paths.entries()) {
    const id = 'section'+i;
    if (pkg.items.has(id) && !ids.has(id)) throw invalid();
    const item = items[0].cloneNode(false), link = links[0].cloneNode(false);
    item.setAttribute('id',id);
    item.setAttribute('href',path);
    link.setAttribute('idref',id);
    items[0].before(item);
    links[0].before(link);
  }
  for (const node of [...items,...links]) node.remove();
  pkg.header.documentElement.setAttribute('secCnt',String(paths.length));
  pkg.paths = paths;
}

function pageText(doc,page) {
  return JSON.parse(doc.getPageText(page)).replace(/[\r\n]/g,'');
}

// Reopen every edited output before offering it for download. Reject a page
// lost to unsupported layout, an unreadable package or a content mismatch.
async function finish(pkg, add, omit, expected) {
  const { HwpDocument } = await lib.rhwp();
  await updateRdf(pkg,add);
  if (pkg.zip.file('settings.xml')) {
    const settings = await readXml(pkg.zip,'settings.xml');
    for (const caret of all(settings,'CaretPosition')) {
      for (const key of ['listIDRef','paraIDRef','pos']) caret.setAttribute(key,'0');
    }
    add.set('settings.xml',serialize(settings));
  }
  updateSpine(pkg);
  const bytes = await savePackage(pkg,{add,omit});
  let output;
  try {
    output = new HwpDocument(bytes);
    if (output.getSectionCount() !== pkg.sections.length || output.pageCount() !== expected.length ||
        expected.some((text,i) => pageText(output,i) !== text)) throw incompatible();
  } catch { throw incompatible(); }
  finally { output?.free(); }
  return bytes;
}

async function layout(pkg, fn) {
  const { HwpDocument } = await lib.rhwp();
  const bytes = pkg.legacy ? await savePackage(pkg) : new Uint8Array(await pkg.file.arrayBuffer());
  let doc;
  try {
    doc = new HwpDocument(bytes);
    if (doc.getSectionCount() !== pkg.sections.length || !doc.pageCount()) throw incompatible();
    if (doc.pageCount() > 1500) throw tooLarge();
    return fn(doc);
  } finally { doc?.free(); }
}

export const pageCount = pkg => layout(pkg, doc=>doc.pageCount());

export async function mergeDocuments(files, step) {
  if (files.length < 2) throw new UserError(t('합칠 문서를 두 개 이상 선택하세요.', 'Choose at least two documents to merge.'));
  if (files.reduce((n,file) => n + file.size,0) > packageLimit) throw tooLarge();
  const expected = [], add = new Map();
  let base, size = 0;
  const styleSets = new Map();
  for (const [i,file] of files.entries()) {
    step(i/files.length);
    await tick();
    const source = await readPackage(file);
    checkParts(source);
    binaryRefs(source);
    size += source.size;
    if (size > packageLimit) throw tooLarge();
    await layout(source,doc => {
      for (let page=0; page<doc.pageCount(); page++) expected.push(pageText(doc,page));
    });
    // Repeated forms often use exactly the same definitions. Reuse their ID
    // maps unless a style depends on a file-specific embedded resource.
    const list = all(source.header,'refList')[0];
    const key = list && !list.querySelector('[binaryItemIDRef]') && new XMLSerializer().serializeToString(list);
    if (!base) {
      base=source;
      if (key) styleSets.set(key,new Map());
      continue;
    }
    const maps = new Map(key && styleSets.get(key) || []);
    maps.set('binary',await appendBins(base,source,add));
    if (!key || !styleSets.has(key)) {
      appendStyles(base,source,maps,i+1);
      if (key) styleSets.set(key,maps);
    }
    for (const section of source.sections) {
      rewriteRefs(section.documentElement,maps);
      base.sections.push(section);
    }
  }
  const bytes = await finish(base,add,new Set(),expected);
  return { bytes, name:baseName(files[0].name)+'_merged.hwpx', note:t('합친 문서 ', 'Documents merged: ') + files.length };
}

function pageMap(pkg, doc) {
  const count = doc.pageCount();
  const body = pkg.sections.map(paragraphs);
  if (body.some((nodes, i) => nodes.length !== doc.getParagraphCount(i))) throw unsupported();
  const carets = JSON.parse(doc.getPageCaretStarts());
  if (carets.length !== count) throw unsupported();
  const starts = JSON.parse(doc.getSectionStarts());
  const text = [], boundaries = [];
  for (let page=0;page<count;page++) {
    text.push(pageText(doc,page));
    const { sec,para,ok } = JSON.parse(doc.getPositionOfPage(page));
    const caret = carets[page];
    if (!ok || !body[sec]?.[para] || caret?.list !== 0 || caret.para !== starts[sec]+para) {
      boundaries.push(null);
      continue;
    }
    const first = JSON.parse(doc.getPageOfPosition(sec,para)).page;
    let offset = 0;
    if (first < page) {
      // Caret positions count leading binary section controls. Subtract the
      // first caret of the same paragraph, then verify against visible text.
      const previous = carets[first];
      offset = caret.pos - (previous.para === caret.para ? previous.pos : 0);
      if (!Number.isSafeInteger(offset) || offset <= 0 || offset >= doc.getParagraphLength(sec,para)) {
        boundaries.push(null);
        continue;
      }
    }
    boundaries.push({sec,para,offset});
  }
  boundaries[0] = {sec:0,para:0,offset:0};
  boundaries.push({sec:body.length,para:0,offset:0});
  return { body, text, boundaries, count };
}

function layoutRuns(first) {
  const runs = [];
  for (const run of direct(first,'run')) {
    const clean = run.cloneNode(false);
    for (const part of run.children) {
      if (part.localName === 'secPr') clean.append(part.cloneNode(true));
      if (part.localName === 'ctrl' && direct(part,'colPr').length) {
        const ctrl = part.cloneNode(false);
        for (const col of direct(part,'colPr')) ctrl.append(col.cloneNode(true));
        clean.append(ctrl);
      }
    }
    if (clean.childElementCount) runs.push(clean);
  }
  return runs;
}

function trimParagraph(p,start,end) {
  let offset = 0;
  for (const run of direct(p,'run')) for (const part of run.children) {
    if (part.localName === 'secPr' || (part.localName === 'ctrl' && direct(part,'colPr').length)) continue;
    if (part.localName !== 't' || part.childElementCount) throw unsupported();
    const str = part.textContent;
    part.textContent = str.slice(Math.max(0,start-offset), Math.max(0,end-offset));
    offset += str.length;
  }
  if (offset <= start || (end !== Infinity && end > offset)) throw unsupported();
  for (const line of direct(p,'linesegarray')) line.remove();
}

// Only copy paragraphs in the requested span, never the rest of a section.
// When a page starts mid-section, carry page setup without first-page content.
function slicePages(pkg, map, from, to) {
  const start = map.boundaries[from], end = map.boundaries[to];
  if (!start || !end) throw unsupported();
  const sections = [];
  for (let sec=start.sec; sec<=end.sec && sec<pkg.sections.length; sec++) {
    const body = map.body[sec];
    const a = sec === start.sec ? start.para : 0;
    const b = sec === end.sec ? end.para + (end.offset ? 1 : 0) : body.length;
    if (a >= b) continue;
    const root = pkg.sections[sec].documentElement;
    const copy = document.implementation.createDocument(null,null);
    const output = root.cloneNode(false);
    copy.append(output);
    for (let i=a;i<b;i++) {
      const p = body[i].cloneNode(true);
      const lo = sec === start.sec && i === start.para ? start.offset : 0;
      const hi = sec === end.sec && i === end.para ? end.offset : Infinity;
      if (lo || hi !== Infinity) trimParagraph(p,lo,hi);
      if (i === a) {
        if (a) p.prepend(...layoutRuns(body[0]));
        p.setAttribute('pageBreak','0');
        p.setAttribute('columnBreak','0');
      }
      output.append(p);
    }
    if (all(output,'fieldBegin').length !== all(output,'fieldEnd').length) throw unsupported();
    sections.push(copy);
  }
  if (!sections.length) throw unsupported();
  return sections;
}

async function splitPart(pkg, map, pages) {
  const sections = [];
  for (let i=0;i<pages.length;) {
    const first = pages[i];
    while (i+1 < pages.length && pages[i+1] === pages[i]+1) i++;
    sections.push(...slicePages(pkg,map,first,pages[i++]+1));
  }
  const part = { ...pkg, sections, header:pkg.header.cloneNode(true), manifest:pkg.manifest.cloneNode(true) };
  const used = binaryRefs(part);
  const keep = new Set([...used].map(id=>pkg.bins.get(id)));
  const omit = new Set(Object.keys(pkg.zip.files).filter(path => /^BinData\//i.test(path) && !keep.has(path)));
  for (const item of all(part.manifest,'item')) {
    if (/^BinData\//i.test(itemPath(item)) && !used.has(item.getAttribute('id'))) item.remove();
  }
  return finish(part, new Map(), omit, pages.map(i => map.text[i]));
}

export async function splitDocument(pkg, opts, step) {
  checkParts(pkg);
  const map = await layout(pkg, doc=>pageMap(pkg,doc));
  const pages = exportPages(opts.pages,map.count);
  if (pages.length > 1500 || pages.length !== new Set(pages).size)
    throw new UserError(t('같은 쪽을 두 번 선택하지 마세요.', 'Select each page only once.'));
  const groups = opts.split === 'together' ? [pages] : pages.map(i=>[i]);
  if (groups.length > 300) throw tooLarge();
  let total = 0;
  const outputs = [];
  for (const [i,group] of groups.entries()) {
    step(i / groups.length);
    await tick();
    const bytes = await splitPart(pkg,map,group);
    total += bytes.length;
    if (total > packageLimit) throw tooLarge();
    const label = group.length === 1 ? 'p'+String(group[0]+1).padStart(String(map.count).length,'0') : 'selected';
    outputs.push({ name:baseName(pkg.file.name)+'_'+label+'.hwpx', bytes });
  }
  return outputs;
}
