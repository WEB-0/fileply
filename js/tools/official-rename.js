import { h, fill, icon } from '../core/dom.js';
import { dropzone } from '../core/ui.js';
import { download, fmtBytes, describeError } from '../core/files.js';
import { zipCopies } from '../core/disk-zip.js';
import { officialPlan } from '../core/official-names.js';
import { english, localize } from '../lang.js';

const t = (ko, en) => english ? localize(en) : ko;
const btn = (text, onclick, cls = 'btn btn-sm') => h('button', { type:'button', class:cls, onclick }, text);
const samples = [
  '(여의도중-123 (첨부) 교육지원청 중등교육과) 연수 신청서(서식).xlsx',
  '여의도중_융합교육(STEAM) 연수 안내 [여의도중-123 (본문)].pdf',
  '교육지원청_동아리 운영 계획(수정안) (여의도중-124 (본문)).hwp',
  '연수 신청 접수 안내 [여의도중-125 (정보)].hox',
].map(name => ({ name }));

export default {
  multiple: true,
  accept: '',
  help: [
    t('문서번호가 앞에 있으면 발신부서까지 한 묶음으로 인식합니다.', 'A leading document stamp includes the sender if present.'),
    t('문서번호가 뒤에 있으면 첫 밑줄까지를 발신부서로 봅니다. 제목에 밑줄이 있으면 앞부분을 확인하세요.', 'For trailing stamps, the first underscore marks the end of the sender. Check titles containing underscores.'),
    t('같은 이름에는 번호가 붙습니다. 목록에서 뺀 파일은 저장하지 않습니다.', 'Duplicates get numbers. Remove files to exclude them from the ZIP.'),
  ],
  mount(root, ctx) {
    let files = [], rows = [], job, page = 0;
    const size = 40;
    const kept = ctx.modeDrafts?.get(ctx.id) ?? { front:true, back:true, labels:'' };
    const front = h('input', { type:'checkbox', checked:kept.front, onchange:update });
    const back = h('input', { type:'checkbox', checked:kept.back, onchange:update });
    const labels = h('select', { class:'inp', onchange:update }, [
      ['', t('모두 지우기', 'Remove all')],
      ['attachments', t('붙임·첨부만 남기기', 'Keep attachment labels')],
      ['all', t('본문·첨부·정보 모두 남기기', 'Keep all labels')],
      ['number', t('번호까지 남기고 본문 표시만 지우기', 'Keep the number without the body label')],
    ].map(([value, text]) => h('option', { value, selected:value === kept.labels }, text)));
    const frontText = t('앞부분 지우기', 'Remove prefix');
    const backText = t('뒷부분 지우기', 'Remove suffix');
    const place = (box, label, details) => {
      box.setAttribute('aria-label', label);
      return h('label', { class:'of-place' }, box, h('span', null, h('strong',null,label), h('small',null,details)));
    };
    const choices = h('div', { class:'of-options' },
      place(front, frontText, t('발신부서와 밑줄 또는 맨 앞의 문서번호 묶음', 'Sender and underscore or a leading document stamp')),
      place(back, backText, t('제목 뒤 소괄호·대괄호 안의 문서번호 묶음', 'Trailing document stamp in parentheses or brackets')),
      h('label', { class:'of-keep' }, t('본문·첨부 표시', 'Document type labels'), labels));
    const zone = dropzone({ multiple:true, onFiles:add,
      title:t('공문 파일을 여기에 놓으세요', 'Drop documents here'),
      hint:t('본문과 첨부파일을 함께 선택하세요. 저장 형식은 자동으로 구분합니다.', 'Select documents and attachments together. Formats are recognized automatically.') });
    const total = h('span', { class:'rn-hint' });
    const clear = btn(t('목록 비우기','Clear list'), () => { files = []; refresh(); }, 'text-button');
    const bar = h('div', { class:'rn-bar' }, zone, total, clear);
    const heading = h('h2');
    const stats = h('span', { class:'rn-stats', role:'status' });
    const table = h('div', { class:'rn-table' });
    const pages = h('div', { class:'rn-pages' });
    const notice = h('p', { class:'rn-hint of-notice', role:'status' });
    const single = btn(t('파일로 저장','Save one copy'), () => download(rows[0].file, rows[0].name), 'btn');
    const save = btn([icon('download'), t('ZIP으로 저장','Save ZIP')], saveCopies, 'btn btn-primary rn-save');
    const stop = btn(t('중지','Stop'), () => job?.abort());
    stop.hidden = true;
    const buttons = h('div', { class:'rn-row of-buttons' }, single, save);
    const title = h('div', { class:'rn-row rn-title' }, heading, stats, buttons, stop);
    const preview = h('section', { class:'rn-preview' }, title, notice, table, pages);
    const view = h('div', { class:'rn of-view' }, bar, choices, preview);
    root.append(view);
    ctx.currentFiles = () => files.slice();
    ctx.shareForm?.(ctx.currentFiles, () => ({ front:front.checked, back:back.checked, labels:labels.value }));
    ctx.onCleanup(() => { job?.abort(); files = []; rows = []; });

    function add(incoming) {
      if (job) return;
      files = [...new Set([...files, ...incoming])];
      page = 0;
      refresh();
    }
    function refresh() {
      const empty = !files.length;
      view.classList.toggle('rn-empty', empty);
      clear.hidden = total.hidden = buttons.hidden = empty;
      total.textContent = files.length + t('개',' files') + ' · ' + fmtBytes(files.reduce((n,f) => n + f.size, 0));
      zone.querySelector('.dz-title').textContent = empty
        ? t('공문 파일을 여기에 놓으세요','Drop documents here') : t('파일 추가','Add files');
      heading.textContent = empty ? t('정리 예시','Examples') : t('변경 미리보기','Preview');
      update();
    }
    function update() {
      const empty = !files.length;
      const enabled = front.checked || back.checked;
      labels.disabled = !enabled;
      rows = officialPlan(empty ? samples : files, {
        front:front.checked, back:back.checked, labels:labels.value,
      });
      const changed = rows.filter(row => row.changed).length;
      const numbered = rows.filter(row => row.numbered).length;
      const long = rows.some(row => row.long);
      stats.textContent = empty ? t('취소선 부분을 지웁니다.', 'Struck text will be removed.')
        : t('변경 ', 'Changed ') + changed + ' / ' + rows.length + (numbered ? t(' · 중복 번호 ', ' · Numbered ') + numbered : '');
      notice.textContent = !enabled ? t('지울 위치를 선택하세요.', 'Select a position to remove.')
        : empty ? '' : long ? t('255바이트를 넘는 이름이 있습니다. 해당 파일을 빼거나 지울 위치를 조정하세요.', 'Shorten names over 255 bytes or remove the files.')
        : !changed ? t('선택한 위치에 지울 공문 정보가 없습니다.', 'No matching stamps in the selected position.')
        : files.length !== changed ? t('변경 없는 파일도 ZIP에 포함됩니다.', 'The ZIP includes unchanged files.') : '';
      if (!empty && !long && front.checked && rows.some(row => row.parts?.suffix && row.parts.prefix.includes('_'))) {
        notice.textContent = [notice.textContent, t('첫 밑줄 앞도 제목이라면 ‘앞부분 지우기’를 끄세요.', 'If the title starts before the first underscore, turn off Remove prefix.')].filter(Boolean).join(' ');
      }
      single.hidden = files.length !== 1;
      single.disabled = save.disabled = empty || !enabled || !changed || long || !!job;
      page = Math.min(page, Math.floor((rows.length - 1) / size));
      paint();
    }
    function original(row) {
      if (!row.matched) return row.file.name;
      const { prefix, title, suffix } = row.parts;
      const part = (value, drop) => value && drop ? h('del', null, value) : value;
      return [part(prefix, front.checked), title, part(suffix, back.checked), row.extension];
    }
    function line(row) {
      const remove = btn(icon('close'), () => {
        files = files.filter(f => f !== row.file);
        refresh();
      }, 'icon-btn');
      remove.setAttribute('aria-label', t('목록에서 빼기 ', 'Remove ') + row.file.name);
      const label = row.long ? t('이름이 너무 깁니다','Name too long')
        : row.numbered ? t('중복 번호','Numbered') : !row.changed ? t('변경 없음','Unchanged') : '';
      return h('div', { class:'rn-entry' + (row.changed ? ' rn-changed' : '') },
        h('span', { dir:'auto' }, original(row)), icon('arrowR'),
        h('div', null, h('bdi', null, row.name), label && h('small', { class:row.long ? 'rn-warn' : '' }, label)),
        files.length ? remove : null);
    }
    function paint() {
      fill(table, h('div', { class:'rn-entry rn-head' }, h('span',null,t('기존 이름','Original name')), h('span'),
        h('span',null,t('저장할 이름','New name'))), rows.slice(page * size, (page+1) * size).map(line));
      table.scrollTop = 0;
      fill(pages);
      if (rows.length <= size) return;
      const prev = btn(t('이전','Previous'), () => { page--; paint(); });
      const next = btn(t('다음','Next'), () => { page++; paint(); });
      prev.disabled = page === 0;
      next.disabled = (page + 1) * size >= rows.length;
      fill(pages, prev, (page + 1) + ' / ' + Math.ceil(rows.length / size), next);
    }
    async function saveCopies() {
      if (job || save.disabled) return;
      job = new AbortController();
      bar.inert = choices.inert = buttons.inert = pages.inert = table.inert = true;
      buttons.hidden = true;
      stop.hidden = false;
      notice.textContent = '0%';
      try {
        const blob = await zipCopies(rows.map(row => ({ name:row.name, blob:row.file })), {
          signal:job.signal, progress:n => { notice.textContent = Math.floor(100*n) + '%'; },
        });
        if (ctx.active && !job.signal.aborted) {
          download(blob, t('Fileply-공문.zip','Fileply-documents.zip'));
          notice.textContent = t('ZIP 다운로드를 시작했습니다.', 'ZIP download started.');
        }
      } catch (e) {
        notice.textContent = e.name === 'AbortError' ? t('저장을 취소했습니다.', 'Save cancelled.') : describeError(e);
      } finally {
        job = null;
        bar.inert = choices.inert = buttons.inert = pages.inert = table.inert = false;
        stop.hidden = true;
        buttons.hidden = false;
      }
    }
    add(ctx.initialFiles || []);
  },
};
