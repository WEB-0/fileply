import { folderPanel } from './_folder-jobs.js';
import { english, uiText, localize } from '../lang.js';
import { h, icon, fill } from '../core/dom.js';
import { recoveryBanner } from '../core/reload.js';
import { presetBar, choosePreset } from '../core/presets.js';
import { shelf } from '../core/shelf.js';
import { extOf, fmtBytes } from '../core/files.js';
import { batchAccept, kindOf } from '../core/file-actions.js';
import { dropzone, showResult } from '../core/ui.js';
import { createJob, targets, routes, original, runJobs, usesDpi, usesPages } from './_batch.js';

function group(file) {
  const kind = kindOf(file);
  return kind === 'hangul' ? extOf(file.name) : kind;
}

function formatLabel(target) {
  return target === 'webp' ? 'WebP' : target.toUpperCase();
}

function guidance({ file, target }) {
  if (!target) return uiText('지원 안 됨');
  const path = routes(file).get(target);
  if (path?.length > 1) return [extOf(file.name),...path].map(formatLabel).join(' → ');
  if (extOf(file.name) === 'docx') return 'DOCX → ' + formatLabel(target);
  if (original(file, target)) return uiText('원본 유지');
  if (kindOf(file) === 'hangul' && target === 'docx') return english ? 'Word document' : 'Word 문서';
  if (kindOf(file) === 'image') return target === 'pdf' ? uiText('A4 한 장') : uiText('사진 한 장');
  if (['png', 'jpg', 'webp'].includes(target)) return uiText('쪽마다 이미지');
  if (target === 'pdf') return uiText('이미지 PDF');
  if (['txt', 'docx', 'md', 'html'].includes(target)) return uiText('본문 글자');
  if (target === 'pptx') return uiText('쪽마다 슬라이드');
  if (target === 'xlsx') return uiText('쪽마다 시트');
  return uiText('한글 문서');
}

export default {
  help: [
    uiText('한글 문서, PDF, 사진을 함께 넣고 파일마다 저장 형식을 고르세요.'),
    uiText('같은 형식으로 맞추려면 목록 위의 ‘한꺼번에 설정’을 쓰세요. 결과 파일당 상한을 넘는 PDF와 JPG는 같은 형식이어도 압축을 시도합니다.'),
    uiText('쪽 범위는 1-3, 5처럼 적습니다. 비워 두면 전체를 변환합니다.'),
    uiText('오류가 난 파일은 설정을 고치고 다시 시도하세요. 완료한 파일은 유지됩니다.'),
  ],
  mount(root, ctx) {
    let jobs = [];
    let requested = ctx.modeDrafts?.get('presetName');
    let previous = ctx.modeDrafts?.get('recovered');
    ctx.currentFiles = () => jobs.map(job=>job.file);
    ctx.readOptions = snapshot;
    let busy = false, stop = false, disposed = false;
    let dpi = 150;
    const rows = new Map();
    const resultCache = new WeakMap();
    ctx.onCleanup(() => { disposed = true; });
    const upload = { accept: batchAccept + ',.docx', multiple: true, onFiles: add, includeUnsupported: true };
    const first = dropzone({ ...upload, title: uiText('변환할 파일을 함께 넣으세요'),
      hint: english ? localize('Hangul, DOCX, PDF and photos · choose an output for each file') : '한글 · DOCX · PDF · 사진을 각각 다른 형식으로 저장해요.' });
    const more = dropzone({ ...upload, compact: true, title: uiText('파일 더 넣기') });
    const count = h('strong');
    const size = h('small');
    const all = h('select', { class: 'inp bc-all', 'aria-label': uiText('한꺼번에 설정'),
      onchange() {
        if (!all.value) return;
        for (const job of jobs) if (job.target) setTarget(job, all.value);
        all.value = '';
        sync();
      },
    });
    const density = h('select', { class: 'inp bc-dpi', 'aria-label': uiText('문서 해상도'),
      onchange() {
        dpi = Number(density.value);
        for (const job of jobs) if (usesDpi(job.file, job.target)) reset(job);
        sync();
      },
    }, [150, 200, 300].map(n => h('option', { value: n }, n + ' dpi')));
    const clear = h('button', { class: 'text-button', type: 'button', onclick: restart }, uiText('모두 비우기'));
    const parallel = h('input',{type:'checkbox',class:'bc-parallel'});
    const settings = h('div', { class: 'bc-settings' }, all,
      h('label', {class:'bc-quality'}, uiText('문서 해상도'), density));
    function budget(label, name) {
      return h('input',{type:'number',class:'inp '+name,min:0.001,max:10000,step:0.001,
        'aria-label':label,placeholder:english ? localize('No limit') : '제한 없음'});
    }
    const fileLabel = english ? 'Per output (MB)' : '결과 파일당 (MB)';
    const zipLabel = english ? localize('Per ZIP (MB)') : 'ZIP당 (MB)';
    const fileBudget = budget(fileLabel, 'bc-limit');
    const zipBudget = budget(zipLabel, 'bc-zip');
    const limits = h('details',{class:'bc-budgets'},
      h('summary',null,english ? localize('Size limits') : '용량 설정'),
      h('div',null,h('label',null,fileLabel,fileBudget),h('label',null,zipLabel,zipBudget)),
      h('p',{class:'hint'},english
        ? 'Over the limit, PDF photos and JPGs may lose quality. Other formats are checked only. Measure and split ZIPs on the results screen.'
        : '상한을 넘는 PDF의 사진과 JPG는 화질이나 크기를 줄입니다. 다른 형식은 용량만 확인합니다. ZIP 나누기는 결과에서 실행하세요.'));
    function setBudget(field, value) {
      field.value = Number.isFinite(value) ? String(value) : '';
      if (!field.validity.valid) field.value = '';
    }
    function resetBudget() {
      for (const job of jobs) {
        if (job.outputs.length) reset(job);
        else status(job);
      }
      sync();
    }
    fileBudget.oninput = resetBudget;
    const list = h('ol', { class: 'bc-list' });
    const summary = h('div', { class: 'bc-summary', role: 'status' });
    const note = h('p', { class: 'bc-note' });
    const output = h('button', { type: 'button', class: 'btn bc-output', onclick: results }, icon('download'), uiText('결과 보기'));
    const start = h('button', { type: 'button', class: 'btn btn-primary btn-lg bc-run', onclick: run });
    const cancel = h('button', { type: 'button', class: 'btn bc-stop',
      onclick() { stop = true; cancel.disabled = true; cancel.textContent = uiText('현재 파일 처리 후 중지'); } });
    // Keep settings by input type and ordinal, never by file name.
    function snapshot() {
      const groups = {};
      for (const job of jobs) if (job.target) (groups[group(job.file)] ||= []).push(job.target);
      return Object.keys(groups).length ? { groups, dpi,
        limitMB:fileBudget.value ? fileBudget.valueAsNumber : undefined,
        zipMB:zipBudget.value ? zipBudget.valueAsNumber : undefined } : null;
    }
    function applySettings(saved) {
      if (busy) return 0;
      const next = [150, 200, 300].includes(saved.dpi) ? saved.dpi : dpi;
      const positions = {};
      let matched = 0;
      for (const job of jobs) {
        const type = group(job.file);
        const targets = saved.groups?.[type];
        if (Array.isArray(targets) && targets.length) {
          const index = positions[type] || 0;
          positions[type] = index + 1;
          const target = targets[index % targets.length];
          if (job.formats.includes(target)) { setTarget(job, target); matched++; }
        }
      }
      if (matched) {
        const previous = fileBudget.value;
        setBudget(fileBudget,saved.limitMB);
        setBudget(zipBudget,saved.zipMB);
        limits.open = !!(fileBudget.value || zipBudget.value);
        if (fileBudget.value !== previous) resetBudget();
      }
      if (matched && next !== dpi) {
        dpi = next;
        density.value = String(next);
        for (const job of jobs) if (usesDpi(job.file, job.target)) reset(job);
      }
      sync();
      return matched;
    }
    function portableBatch(data) {
      const groups={};
      for(const [type,ext] of Object.entries({image:'png',pdf:'pdf',hwp:'hwp',hwpx:'hwpx',document:'docx'})){
        const list=data?.groups?.[type], valid=targets({name:'sample.'+ext});
        if(Array.isArray(list) && list.length>0 && list.length<=1000 && list.every(v=>valid.includes(v))) groups[type]=list;
      }
      if(!Object.keys(groups).length) return {};
      const result={groups,dpi:[150,200,300].includes(data.dpi)?data.dpi:150};
      for(const key of ['zipMB','limitMB']) if(Number.isFinite(data[key]) && data[key]>=.001 && data[key]<=10000) result[key]=data[key];
      return result;
    }
    const presets = presetBar('batch-convert', snapshot, applySettings, english ? 'Saves size limits, DPI and output formats in order for each file type. The pattern repeats. No files, names or ranges are stored.'
      : '용량 상한과 종류별 출력 형식 순서, 해상도를 저장합니다. 파일이 많으면 순서를 반복합니다. 파일·파일명·쪽 범위는 저장하지 않습니다.',undefined,portableBatch);
    let watching=false;
    const folder=folderPanel(ctx,()=>!busy&&validBudgets()?snapshot():null,group,running=>{
      watching=busy=running;
      sync();
    });
    const panel = h('section', { class: 'panel bc-panel' },
      h('div', { class: 'bc-top' }, h('div', null, count, size), clear),
      h('div', { class:'bc-tools' }, settings, presets, limits),
      h('label', {class:'bc-note'}, parallel, english ? localize(' Process small JPG, PNG and WebP conversions in pairs (up to 6 MB each)') : ' 6MB 이하의 JPG·PNG·WebP 변환은 두 개씩 동시에 처리'),
      h('div', { class: 'bc-head', 'aria-hidden': 'true' },
        [uiText('파일 이름'), uiText('바꿀 형식'), uiText('쪽 범위'), uiText('처리 상태')].map(s => h('span', null, s))),
      list, more, note, folder,
      h('div', { class: 'bc-footer' }, summary, h('div', { class: 'bc-buttons' }, output, start, cancel)));

    function reset(job) {
      job.error = '';
      job.outputs = [];
      status(job);
    }

    function setTarget(job, target) {
      if (job.target === target) return;
      job.target = target;
      const { select, pages, placeholder } = rows.get(job);
      select.value = target;
      pages.hidden = !usesPages(job.file, target);
      placeholder.hidden = !pages.hidden;
      reset(job);
    }

    function status(job, state, message) {
      if (disposed) return;
      const { row, label, error, replace } = rows.get(job);
      replace.hidden = !!job.target && !job.error;
      const running = state === 'running';
      const done = job.outputs.length > 0;
      row.dataset.state = !job.target || job.error ? 'error' : running ? 'running' : done ? 'done' : 'ready';
      error.textContent = job.error;
      error.hidden = !job.error;
      const text = running ? message || uiText('변환 중…') : job.error ? uiText('변환 실패')
        : done ? uiText('완료') + ' · ' + fmtBytes(job.outputs.reduce((n, item) => n + item.blob.size, 0)) : guidance(job);
      const over = job.outputs.some(item=>item.overLimit);
      const pending = !done && !running && !job.error && fileBudget.value && fileBudget.validity.valid &&
        job.file.size > Math.round(fileBudget.valueAsNumber * 1000000) &&
        ['jpg', 'pdf'].includes(job.target) && original(job.file, job.target);
      fill(label, done && !over ? icon('check') : null, over ? (english ? 'Over limit' : '한도 초과')
        : pending ? (english ? 'Will compress' : '압축 예정') : text);
      if (running) label.title = text;
      else label.removeAttribute('title');
    }

    function createRow(job) {
      const { file, target, formats } = job;
      const pages = h('input', { class: 'inp bc-range', type: 'text', placeholder: uiText('전체 쪽'),
        'aria-label': file.name + ' · ' + uiText('쪽 범위'), hidden: !usesPages(file, target),
        oninput() { job.pages = pages.value; reset(job); sync(); } });
      const placeholder = h('span', { class: 'bc-no-range', hidden: !pages.hidden }, '—');
      const select = h('select', { class: 'inp bc-format', 'aria-label': file.name + ' · ' + uiText('바꿀 형식'),
        onchange() { setTarget(job, select.value); sync(); } },
        formats.length ? formats.map(id => h('option', { value: id }, formatLabel(id) + (original(file, id) ? (english ? localize(' · Input') : ' · 입력 형식') : '')))
          : h('option', null, '—'));
      const label = h('span', { class: 'bc-state' });
      const error = h('div', { class: 'bc-error' });
      const remove = h('button', { type: 'button', class: 'icon-btn', 'aria-label': file.name + uiText(' 빼기'),
        onclick() {
          const i = jobs.indexOf(job);
          jobs.splice(i, 1);
          row.remove();
          rows.delete(job);
          if (!jobs.length) return restart();
          sync();
          rows.get(jobs[Math.min(i, jobs.length - 1)]).remove.focus();
        } }, icon('close'));
      const replacement = h('input', { type:'file', accept:batchAccept + ',.docx', hidden:true, class:'bc-replacement',
        onchange() {
          const file = replacement.files[0];
          replacement.value = '';
          const index = jobs.indexOf(job);
          if (!file || busy || disposed || index < 0) return;
          const next = createJob(file);
          if (next.formats.includes(job.target)) {
            next.target = job.target;
            if (usesPages(file, next.target)) next.pages = job.pages;
          }
          shelf.remember([file]);
          jobs[index] = next;
          rows.delete(job);
          row.replaceWith(createRow(next));
          sync();
          const controls = rows.get(next);
          (next.target ? controls.select : controls.replace).focus();
        },
      });
      const replace = h('button', { type:'button', class:'btn btn-sm bc-replace',
        onclick:()=>replacement.click(), 'aria-label':(english ? localize('Replace file · ') : '파일 교체 · ')+file.name },
        english ? localize('Replace file') : '파일 교체');
      select.value = target || '';
      pages.value = job.pages;
      const badge = { hangul: 'hwp', pdf: 'badge:PDF', image: 'image' }[kindOf(file)];
      const row = h('li', { class: 'bc-row' },
        h('div', { class: 'bc-file' }, icon(badge || 'warn'),
          h('div', null, h('b', { title: file.name }, file.name), h('small', null, fmtBytes(file.size)))),
        h('label', {class:'bc-target'}, h('span', null, uiText('바꿀 형식')), select),
        h('div', { class: 'bc-pages' }, h('label', null, h('span', null, uiText('쪽 범위')), pages), placeholder),
        label, remove, error, replace, replacement);
      rows.set(job, { row, pages, select, placeholder, label, error, remove, replace });
      status(job);
      return row;
    }

    function add(files) {
      if (busy || disposed) return;
      for (const file of files) {
        const job = createJob(file);
        jobs.push(job);
        list.append(createRow(job));
      }
      sync();
      if (panel.parentNode !== root) fill(root, panel);
      if (previous && jobs.some(job => job.target)) {
        applySettings(previous);
        previous = null;
      }
      if (requested && jobs.some(job => job.target)) {
        choosePreset(presets, requested);
        requested = null;
      }
    }

    function sync() {
      const supported = jobs.filter(job => job.target);
      const common = (supported[0]?.formats || []).filter(id => supported.every(job => job.formats.includes(id)));
      fill(all, h('option', { value: '' }, uiText('한꺼번에 설정')), common.map(id => h('option', { value: id }, formatLabel(id))));
      panel.setAttribute('aria-busy', String(busy));
      all.hidden = supported.length < 2 || !common.length;
      density.hidden = !supported.some(job => usesDpi(job.file, job.target));
      count.textContent = english && jobs.length === 1 ? localize('1 file') : uiText`파일 ${jobs.length}개`;
      size.textContent = fmtBytes(jobs.reduce((n, job) => n + job.file.size, 0));
      const warnings = [];
      if (supported.some(job => kindOf(job.file) === 'hangul' && job.target === 'pdf')) {
        warnings.push(uiText('한글에서 만든 PDF는 쪽마다 그림으로 저장됩니다.'));
      }
      if (supported.some(job => ['hwp', 'hwpx', 'docx', 'xlsx', 'pptx'].includes(job.target))) {
        warnings.push(uiText('문서 변환은 서식이나 줄바꿈이 달라질 수 있습니다. 배포 전에 결과를 확인하세요.'));
      }
      if (supported.some(job => kindOf(job.file) === 'hangul' && (['md', 'html'].includes(job.target) || job.target === 'docx' && job.pages.trim()))) {
        warnings.push(english ? 'Hangul text and tables only. Images and page layout are omitted.' : '한글은 글자와 표만 옮깁니다. 그림과 쪽 배치는 빠집니다.');
      }
      if (supported.some(job => ['txt', 'docx', 'xlsx'].includes(job.target))) {
        warnings.push(uiText('스캔본은 먼저 OCR로 글자를 인식하세요.'));
      }
      if (supported.some(job => ['gif','webp','psd'].includes(extOf(job.file.name)) && !original(job.file, job.target))) {
        warnings.push(english ? 'Only GIF and WebP preserve animation between them. Use PSD layers to export individual layers.' : 'GIF와 WebP 사이에는 움직임을 유지합니다. 레이어별 변환에는 PSD 레이어 추출을 이용하세요.');
      }
      parallel.disabled = busy;
      if (supported.some(job=>routes(job.file).get(job.target)?.length > 1))
        warnings.push(english ? 'Arrows show intermediate formats. Page images may lose text editing and transparency.' : '화살표는 중간 변환 형식이에요. 그림을 거치면 글자 편집이나 투명 배경이 사라질 수 있어요.');
      all.disabled = density.disabled = clear.disabled = busy;
      note.hidden = !warnings.length;
      note.textContent = warnings.join(' ');
      presets.hidden = busy;
      fileBudget.disabled = zipBudget.disabled = busy;
      more.hidden = busy;
      for (const [job, controls] of rows) {
        controls.select.disabled = busy || !job.target;
        controls.replace.disabled = controls.remove.disabled = controls.pages.disabled = busy;
      }
      const pending = supported.filter(job => !job.outputs.length);
      const ready = supported.length - pending.length;
      const failed = pending.filter(job => job.error).length;
      const excluded = jobs.length - supported.length;
      const lines = !busy && !ready && !failed && supported.length
        ? [english ? localize('Ready to convert (') + supported.length + ')' : '변환할 파일 ' + supported.length + '개']
        : [uiText`완료 ${ready} / ${jobs.length}`];
      if (failed) lines.push(uiText`실패 ${failed}`);
      if (excluded) lines.push(uiText`지원 안 됨 ${excluded}`);
      summary.textContent = lines.join(' · ');
      output.hidden = busy || !ready;
      start.hidden = busy || !pending.length;
      start.textContent = failed && failed === pending.length ? uiText('실패한 파일 다시 시도')
        : ready ? uiText('남은 파일 변환') : uiText('일괄 변환하기');
      cancel.hidden = !busy || watching;
      if(folder)folder.hidden=busy&&!watching;
      cancel.disabled = false;
      cancel.textContent = parallel.checked ? (english ? 'Finish active files' : '처리 중인 파일까지만') : uiText('이 파일까지만');
    }

    function restart() {
      if (busy) return;
      jobs = [];
      rows.clear();
      fill(list);
      fill(root, first);
      first.focus();
    }

    function results() {
      if (!validBudgets()) return;
      const completed = jobs.filter(job => job.outputs.length);
      const partial = completed.length !== jobs.length;
      showResult(root, {
        resultCache, zipMB:zipBudget.value ? zipBudget.valueAsNumber : undefined,
        outputs: completed.flatMap(job => job.outputs), inputs: completed.map(job => job.file), ctx,
        heading: partial ? uiText('완료한 파일만 표시합니다') : undefined,
        note: partial ? uiText('옵션으로 돌아가면 남은 파일을 다시 시도할 수 있습니다.') : undefined,
        onBack() { fill(root, panel); panel.scrollIntoView({ block: 'start' }); },
        onReset: restart,
      });
      root.scrollIntoView({ block: 'start' });
    }

    function validBudgets() {
      const field = [fileBudget,zipBudget].find(el=>!el.validity.valid);
      if (!field) return true;
      limits.open = true;
      field.reportValidity();
      return false;
    }
    async function run() {
      if (busy || !validBudgets()) return;
      busy = true;
      stop = false;
      sync();
      const pending = jobs.filter(job => job.target && !job.outputs.length);
      let finished = 0;
      try {
        await runJobs(pending, {
          dpi, parallel:parallel.checked, limitMB:fileBudget.value ? fileBudget.valueAsNumber : undefined,
          stopped: () => stop || disposed,
          update(job, state, message) {
            if (disposed) return;
            status(job, state, message);
            if (state !== 'running') finished++;
            summary.textContent = uiText`처리 중 ${Math.min(finished + 1, pending.length)} / ${pending.length}`;
          },
        });
      } finally {
        busy = false;
        if (!disposed) {
          for (const job of jobs) status(job);
          sync();
          if (jobs.length && jobs.every(job => job.outputs.length)) results();
          else list.querySelector('[data-state="error"]')?.scrollIntoView({ block: 'nearest' });
        }
      }
    }

    if (ctx.initialFiles?.length) add(ctx.initialFiles);
    else fill(root, previous ? recoveryBanner(()=>{ previous = null; first.focus(); }) : null, first);
  },
};
