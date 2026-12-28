import { english, localize } from '../lang.js';
import { h, icon, fill } from '../core/dom.js';
import { baseName, describeError, download, MIME, outputNames, tick, UserError } from '../core/files.js';
import { lib } from '../core/libs.js';
import { shelf } from '../core/shelf.js';
import { loadPdf, newPdf, savePdf } from '../core/pdf.js';
import { mountSimpleTool } from '../core/ui.js';
import { fillTemplate, planMerge, worksheets } from './_mail-data.js';
import { openHwp } from './hwp-to-pdf.js';

const t = (ko, en) => english ? localize(en) : ko;
const formats = [
  ['hwpx', t('개별 HWPX', 'Individual HWPX files')],
  ['pdf', t('개별 PDF', 'Individual PDFs')],
  ['combined', t('전체 PDF 한 개', 'One combined PDF')],
  ['all', t('개별 HWPX·PDF와 전체 PDF', 'Individual HWPX, PDF and combined PDF')],
];

// Generate a fresh, clearly labelled teaching example only after the user asks.
// Use identical field names in the two files, including in translated examples.
async function sampleFiles() {
  const [{ HwpDocument }, XLSX] = await Promise.all([lib.rhwp(), lib.xlsx()]);
  const columns = [t('번호', 'ID'), t('이름', 'Name'), t('학교', 'School'), t('과정명', 'Course')];
  const school = t('여의도중', 'Yeouido Middle School');
  const course = t('정보 교육', 'Computing');
  const title = t('교육활동 수료증', 'Course certificate');
  const note = t('연습용 예시 문서', 'Practice sample');
  const doc = HwpDocument.createEmpty();
  try {
    doc.createBlankDocument();
    doc.setPageDef(0, JSON.stringify({ marginTop: 15_000 }));
    const lines = [note, title, ...columns.map(label => label + '     {{' + label + '}}'),
      t('위 학생은 해당 교육활동을 이수하였습니다.', 'This student completed the course shown above.')];
    for (const [i, text] of lines.entries()) {
      doc.insertText(0, i, 0, text);
      if (i < lines.length - 1) doc.splitParagraph(0, i, doc.getParagraphLength(0, i));
    }
    for (const [i, text] of lines.entries()) {
      const isTitle = i === 1;
      doc.applyCharFormat(0, i, 0, text.length, JSON.stringify({
        bold: isTitle, fontSize: isTitle ? 2450 : i === 0 ? 1050 : 1400,
        textColor: i === 0 ? '#56697f' : '#203044',
      }));
      doc.applyParaFormat(0, i, JSON.stringify({
        alignment: 'center', spacingAfter: isTitle ? 7100 : 2400, spacingBefore: i === 6 ? 4700 : 0,
      }));
    }
    const sheet = XLSX.utils.aoa_to_sheet([columns,
      ['001', t('김하늘', 'Alex Example'), school, course],
      ['002', t('박다온', 'Sam Example'), school, course],
    ]);
    sheet['!cols'] = [10, 20, 28, 26].map(wch => ({ wch }));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, t('명단', 'Roster'));
    const excel = XLSX.write(book, { type: 'array', bookType: 'xlsx' });
    return [
      new File([doc.exportHwpx()], title + '_' + note + '.hwpx', { type: MIME.hwpx }),
      new File([excel], school + '_' + note + '.xlsx', { type: MIME.xlsx }),
    ];
  } finally { doc.free(); }
}

function samplePanel(tool, ctx) {
  const status = h('span', { class: 'hint', role: 'status' });
  const button = h('button', { class: 'btn btn-sm', type: 'button', async onclick() {
    button.disabled = true;
    fill(status, t('예시 만드는 중…', 'Preparing example…'));
    try {
      const files = await sampleFiles();
      fill(status);
      if (ctx.active === false || tool.state.files.length) return;
      ctx.samples = files;
      tool.addFiles(files);
      for (const file of files) shelf.remove(file);
    } catch (error) { fill(status, describeError(error)); }
    finally { button.disabled = false; }
  } }, t('예시로 해보기', 'Try an example'));
  return h('aside', { class: 'mail-sample' },
    h('div', null, h('strong', null, t('여의도중 교육활동 수료증 예시', 'Sample course certificate')),
      h('p', { class: 'hint' }, t('양식과 두 명의 명단을 불러옵니다. 두 파일을 내려받아 수정할 수 있어요.',
        'Try a template and a two-person roster. Download both to adapt them.')), status), button);
}

function sampleDownloads(files, ctx) {
  if (!ctx?.samples?.every(file => files.includes(file))) return null;
  const labels = [t('예시 양식 받기 (HWPX)', 'Download template (HWPX)'), t('예시 명단 받기 (Excel)', 'Download roster (Excel)')];
  return h('div', { class: 'mail-fields' }, ctx.samples.map((file, i) =>
    h('button', { type: 'button', class: 'btn btn-sm', onclick: () => download(file, file.name) }, icon('download'), labels[i])));
}

function askForOther(file, ctx) {
  const needRoster = /\.hwpx?$/i.test(file.name);
  const label = needRoster ? t('Excel·CSV 명단 추가', 'Add an Excel or CSV roster') : t('한글 양식 추가', 'Add a Hangul template');
  const picker = h('input', { type: 'file', hidden: true, accept: needRoster ? '.xlsx,.xls,.csv' : '.hwp,.hwpx',
    onchange() {
      const added = picker.files[0];
      if (added && picker.isConnected) ctx.addOther([added]);
    } });
  return h('div', { class: 'doc-report' }, picker, h('button', { class: 'btn', type: 'button', onclick: () => picker.click() }, icon('plus'), label),
    h('p', { class: 'hint' }, t('양식의 {{이름}}에는 명단의 이름 열이 들어갑니다.', 'The Name column fills {{Name}} in the template.')));
}

async function preview({ files, opts, ctx, setOption }) {
  if (files.length === 1 && ctx?.addOther) return askForOther(files[0], ctx);
  const roster = files.find(file => /\.(?:xlsx?|csv)$/i.test(file.name));
  const sheets = roster && files.length === 2 ? await worksheets(roster) : [];
  if (sheets.length && opts.sheet && !sheets.includes(opts.sheet)) {
    opts.sheet = '';
    setOption?.('sheet', '', { silent: true });
  }
  const sheet = sheets.length > 1 ? h('select', { class: 'inp', 'aria-label': t('시트', 'Worksheet'),
    onchange: () => setOption('sheet', sheet.value) },
    sheets.map(v => h('option', { value: v, selected: v === (opts.sheet || sheets[0]) }, v))) : null;
  let plan;
  // Keep the worksheet picker active if the first sheet is a cover or lacks a column.
  try { plan = await planMerge(files, opts); }
  catch (error) {
    if (!sheet) throw error;
    return h('section', { class: 'doc-report' }, sheet, h('p', { class: 'hint' }, describeError(error)));
  }
  const { rows, pkg, columns, blanks } = plan;
  const output = opts.output || 'hwpx';
  const summary = h('p', { class: 'hint' }, t('명단 ', 'Records ') + rows.length + ' · ' + t('연결한 항목 ', 'Matched fields ') + columns.length,
    blanks ? ' · ' + t('빈칸 ', 'Blanks ') + blanks : '');
  const example = h('div', { class: 'mail-example' });
  const rowInput = h('select', { class: 'inp', 'aria-label': t('확인할 행', 'Review record'), onchange: showRow },
    rows.map((record, i) => h('option', { value: String(i) }, t('명단 행 ', 'Row ') + record.row)));
  let revision = 0;
  function showRow() {
    const ticket = ++revision;
    const record = rows[Number(rowInput.value)];
    const name = output === 'combined' ? plan.combinedName
      : output === 'pdf' ? baseName(record.name) + '.pdf' : record.name;
    const documentView = h('div', { class: 'mail-page' });
    const actual = h('button', { class: 'btn btn-sm', type: 'button', async onclick() {
      actual.disabled = true;
      fill(documentView, h('div', { class: 'spinner' }));
      let hw;
      try {
        const bytes = await fillTemplate(pkg, record);
        hw = await openHwp(new File([bytes], record.name));
        if (ticket !== revision || ctx?.active === false) return;
        const canvas = h('canvas', { class: 'preview-sheet', 'aria-label': t('완성된 첫 쪽', 'First page of the merged document') });
        const { w, h: height } = hw.sizes[0];
        hw.doc.renderPageToCanvas(0, canvas, Math.min(1.5, 1800 / Math.max(w, height)));
        fill(documentView, canvas);
      } catch (e) { fill(documentView, h('p', { class: 'hint' }, describeError(e))); }
      finally { hw?.doc.free(); actual.disabled = false; }
    } }, icon('zoomIn'), t('첫 쪽 확인', 'Preview first page'));
    fill(example, h('strong', { class: 'mail-name' }, name),
      h('dl', { class: 'mail-map' }, columns.map(label => h('div', null, h('dt', null, '{{' + label + '}}'),
        h('dd', null, record.values.get(label) || t('빈칸', 'Blank'))))),
      actual, documentView);
  }
  showRow();
  let pattern = opts.pattern || '';
  return h('section', { class: 'doc-report' }, sampleDownloads(files, ctx), summary,
    h('div', { class: 'mail-pickers' }, sheet, rowInput),
    example, output === 'combined' ? null : [h('p', { class: 'hint' }, t('파일명에 넣을 열 제목을 누르세요.', 'Select a heading to insert it in the file name.')),
    h('div', { class: 'mail-fields' }, [...columns.filter(v => v !== '#'), '#'].map(label =>
      h('button', { class: 'chip', type: 'button', onclick() {
        const next = '{{' + label + '}}';
        pattern = pattern ? pattern + '_' + next : next;
        setOption('pattern', pattern);
      } }, label === '#' ? t('순번', 'Sequence') : label)))]);
}

async function run({ files, opts = {}, signal, progress = () => {} }) {
  const { rows, pkg, combinedName } = await planMerge(files, opts);
  const output = opts.output || 'hwpx';
  const individual = output === 'pdf' || output === 'all';
  const aggregate = output === 'combined' || output === 'all';
  const combined = aggregate ? await newPdf() : null;
  const converter = individual || aggregate ? (await import('./hwp-to-pdf.js')).default : null;
  const results = [];
  let total = 0;
  for (const [i, record] of rows.entries()) {
    signal?.throwIfAborted();
    const label = t('사본 ', 'Copy ') + (i + 1) + ' / ' + rows.length;
    progress(i / rows.length, label);
    await tick();
    const bytes = await fillTemplate(pkg, record);
    if (output === 'hwpx' || output === 'all') {
      results.push({ name: record.name, bytes });
      total += bytes.length;
    }
    if (converter) {
      const file = new File([bytes], record.name);
      const pdf = await converter.run({ files: [file], opts: { dpi: 170 },
        progress: v => { signal?.throwIfAborted(); progress((i + (v || 0)) / rows.length, label); } });
      if (individual) results.push(pdf);
      if (combined) {
        const part = await loadPdf(pdf.bytes);
        const copies = await combined.copyPages(part, part.getPageIndices());
        for (const page of copies) combined.addPage(page);
      }
      total += pdf.bytes.length * (output === 'all' ? 2 : 1);
    }
    if (total > 300 * 1024 * 1024) {
      throw new UserError(t('결과 용량이 큽니다. 명단을 나눠서 다시 만들어 주세요.', 'Results are too large. Use a smaller group of records.'));
    }
  }
  signal?.throwIfAborted();
  if (combined) results.push({ name: combinedName, bytes: await savePdf(combined) });
  const names = outputNames(results);
  results.forEach((out, i) => { out.name = names[i]; });
  return results;
}

export default {
  accept: '.hwp,.hwpx,.xlsx,.xls,.csv', multiple: true, min: 2, sortable: false, canStop: true,
  action: t('명단으로 문서 만들기', 'Create documents'),
  dropTitle: t('한글 양식과 명단을 고르세요', 'Select a Hangul template and roster'),
  dropHint: t('한글 양식 1개와 Excel·CSV 명단 1개를 함께 넣거나 하나씩 추가하세요.', 'Add one HWP or HWPX template and one Excel or CSV roster together or separately.'),
  help: [
    t('양식 본문이나 표에 {{이름}}, {{학교}}처럼 표시 문구를 넣으세요.', 'Add {{Name}} and {{School}} to the template text or table.'),
    t('명단 첫 행에 이름, 학교처럼 열 제목을 쓰세요. 각 행으로 사본 한 개를 만듭니다.', 'Use Name and School as column headings in the first row. Each record creates one copy.'),
    t('행별 내용과 파일명을 확인하세요. 여러 파일은 ZIP으로 받을 수 있습니다.', 'Review the values and file names. Download multiple files together in a ZIP.'),
  ],
  options: [
    { id: 'output', type: 'select', label: t('저장 형식', 'Output'), default: 'hwpx', choices: formats },
    { id: 'pattern', type: 'text', label: t('개별 파일 이름 규칙', 'Individual file name pattern'),
      placeholder: t('{{번호}}_{{이름}}', '{{ID}}_{{Name}}'), showIf: v => v.output !== 'combined',
      hint: t('비워 두면 양식 이름과 순번을 씁니다. {{#}}은 순번입니다.', 'Leave blank for the template name and a number. {{#}} inserts a sequence number.') },
    { id: 'allowEmpty', type: 'check', label: t('빈칸도 허용', 'Allow blank fields'),
      hint: t('값이 없는 곳의 표시 문구는 지웁니다.', 'Remove the placeholder if a value is missing.') },
    { type: 'note', warn: true, showIf: v => ['combined', 'all'].includes(v.output),
      label: t('전체 PDF에는 모든 사람의 정보가 들어갑니다. 개별 발송 전에 파일을 확인하세요.', 'The combined PDF includes every record. Check the file before sharing.') },
  ],
  note: t('숨긴 행과 열은 제외합니다. 서식과 글꼴이 달라질 수 있으니 저장 전에 첫 쪽을 확인하세요.', 'Hidden rows and columns are skipped. Preview the first page to check layout and fonts.'),
  mount(root, ctx) {
    const tool = mountSimpleTool(root, this, ctx);
    ctx.addOther = tool.addFiles;
    root.append(samplePanel(tool, ctx));
  },
  preview, run,
};
