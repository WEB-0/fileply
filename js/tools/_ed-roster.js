import { english, localize } from '../lang.js';
import { h, icon, fill, modal, toast } from '../core/dom.js';
import { describeError, download } from '../core/files.js';
import { readRoster } from './_ed-forms.js';

const t = (ko, en) => english ? localize(en) : ko;
const label = value => String(value ?? '').trim().normalize('NFC');
const literal = value => h('bdi', { dir:'auto' }, value);
const title = t('명단으로 개인별 PDF 만들기', 'Create a PDF for each person');

function preview(rows, columns) {
  const cell = value => {
    if (typeof value === 'boolean') return h('td', null,
      value ? t('예', 'Yes') : t('아니오', 'No'));
    return h('td', null, value ? literal(value) :
      h('span', { class:'ed-roster-empty' }, t('빈칸', 'Blank')));
  };
  return h('table', { 'aria-label':t('개인별 파일명과 입력값', 'Filenames and field values') },
    h('thead', null, h('tr', null, h('th', { scope:'col' }, t('파일 이름', 'Filename')),
      columns.map(c => h('th', { scope:'col' }, literal(label(c.name)))))),
    h('tbody', null, rows.map(row => h('tr', null,
      h('th', { scope:'row' }, literal(row.name)),
      columns.map(c => cell(row.values[c.name]))))));
}

// Only export header names. Form values can contain personal information.
function csvTemplate(names) {
  const header = names.map(s => '"' + s.replace(/"/g, '""') + '"').join(',');
  download(new Blob(['\ufeff', header, '\r\n'], { type:'text/csv;charset=utf-8' }), t('명단_양식.csv', 'Roster.csv'));
}

export async function chooseRoster(fields) {
  try {
    const byName = new Map();
    for (const o of fields.flat()) {
      if (o?.type !== 'field' || o.hidden) continue;
      const name = label(o.name);
      if (!name || (byName.has(name) && byName.get(name).kind !== o.kind)) {
        toast(t('입력칸마다 이름을 지정하고 체크박스에는 다른 이름을 사용하세요.',
          'Name each field and give checkboxes distinct names from text fields.'), 'warn');
        return null;
      }
      byName.set(name, o);
    }
    if (!byName.size) {
      toast(t('PDF에 입력칸이나 체크박스를 먼저 추가하세요.', 'Add a text field or checkbox to the PDF first.'), 'warn');
      return null;
    }
    const columns = [...byName.values()];
    const names = [...byName.keys()];
    let generation = 0, rows = null;
    const input = h('input', { type:'file', hidden:true, accept:'.csv,.xlsx,.xls,.json',
      'aria-label':t('명단 파일', 'Roster file'), onchange() {
        const file = input.files?.[0];
        input.value = '';
        if (file) load(file);
      } });
    const select = h('button', { type:'button', class:'btn ed-roster-select', onclick:()=>input.click() },
      icon('files'), t('명단 선택', 'Choose roster'));
    const fileName = h('span', { class:'ed-roster-file' }, 'Excel · CSV · JSON');
    const result = h('div', { class:'ed-roster-table', hidden:true, tabIndex:0, role:'region',
      'aria-label':t('입력값 미리보기', 'Preview field values') });
    const summary = h('p', { role:'status', class:'ed-roster-status' });
    const more = h('p', { class:'small muted', hidden:true },
      t('표를 좌우로 밀어 나머지 열을 확인하세요.', 'Scroll the table sideways to check the other columns.'));
    const error = h('p', { role:'alert', class:'field-issue' });
    const note = h('p', { class:'ed-roster-note' }, icon('form'), t(
      '최대 50행까지 한 행당 PDF 한 개를 만듭니다. 저장 후에도 입력값을 바꿀 수 있습니다. 숨김 칸과 읽기 전용 칸, 첨부 파일은 원본대로 남을 수 있으니 공유 전에 확인하세요.',
      'Create one PDF per row, up to 50 rows. Fields remain editable. Check for original content in hidden or read-only fields and attachments before sharing.'));
    const createLabel = t('PDF 만들기', 'Create PDFs');
    const create = h('button', { type:'button', class:'btn btn-primary ed-roster-create', disabled:true,
      onclick:()=>{ if (rows) dialog.close(rows); } }, createLabel);
    const cancel = h('button', { type:'button', class:'btn', onclick:()=>dialog.close(null) }, t('취소', 'Cancel'));
    // Do not place formula-like headings into a CSV that will be opened in Excel.
    const csvSafe = names.length <= 200 && names.every(s =>
      !/^[=+@-]|[\x00-\x1f{}]|^#$/u.test(s.normalize('NFKC')));
    const template = csvSafe ? h('button', { type:'button', class:'btn btn-sm btn-ghost ed-roster-template',
      onclick() { try { csvTemplate(names); } catch (e) { error.textContent = describeError(e); } } },
      icon('download'), t('CSV 양식 받기', 'Download CSV template')) : null;
    const picker = h('div', { class:'ed-roster-picker' }, input, select, fileName, template);
    const body = h('section', { class:'ed-roster-dialog' },
      h('p', null, t('명단 첫 행에 아래 입력칸 이름을 적고, 두 번째 행부터 한 사람씩 입력하세요.',
        'Use these field names as column headings. Add one person per row below them.')),
      h('div', { class:'ed-roster-columns' }, names.map(name => literal(name))),
      columns.some(o=>o.kind === 'checkbox') ? h('p', { class:'small muted' },
        t('체크박스는 예 또는 아니오로 입력하세요. 빈칸은 체크하지 않습니다.',
          'Use Yes or No for checkboxes. A blank leaves the box unchecked.')) : null,
      picker, error, summary, result, more, note);
    const dialog = modal({ title, wide:true, body, actions:[] });
    dialog.box.append(h('div', { class:'modal-foot ed-roster-foot' }, cancel, create));
    dialog.element.ondragover = e => e.preventDefault();
    dialog.element.ondrop = e => {
      e.preventDefault();
      e.stopPropagation();
      const files = e.dataTransfer.files;
      if (files.length === 1) load(files[0]);
      else if (files.length > 1) toast(t('명단 파일 한 개만 선택하세요.', 'Choose one roster file at a time.'), 'warn');
    };
    select.focus();
    const watch = new ResizeObserver(() => { more.hidden = result.scrollWidth <= result.clientWidth + 1; });
    watch.observe(result);

    async function load(file) {
      const request = ++generation;
      rows = null;
      create.disabled = true;
      create.textContent = createLabel;
      fill(fileName, literal(file.name));
      fill(result);
      result.hidden = more.hidden = true;
      error.textContent = '';
      summary.textContent = t('명단을 확인하는 중…', 'Checking roster…');
      try {
        const next = await readRoster(file, fields);
        if (!body.isConnected || request !== generation) return;
        fill(result, preview(next, columns));
        result.hidden = false;
        result.scrollLeft = result.scrollTop = 0;
        const n = next.length;
        summary.textContent = english ? n + (n === 1 ? ' PDF' : ' PDFs') + ' · Check the filenames and values.' :
          'PDF ' + n + '개 · 파일 이름과 입력값을 확인하세요.';
        create.textContent = english ? (n === 1 ? 'Create 1 PDF' : 'Create ' + n + ' PDFs') : 'PDF ' + n + '개 만들기';
        rows = next;
        create.disabled = false;
      } catch (e) {
        if (!body.isConnected || request !== generation) return;
        summary.textContent = '';
        error.textContent = describeError(e);
      }
    }
    try { return await dialog; }
    finally { watch.disconnect(); }
  } catch (e) {
    toast(describeError(e), 'warn');
    return null;
  }
}
