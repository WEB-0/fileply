import { renameRules } from './core/rename-rules.js';
import { english, localize } from './lang.js';
import { getTool } from './registry.js';
import { activeIntake } from './core/ui.js';
import { fileChoices } from './core/file-choices.js';
import { shelf } from './core/shelf.js';
import { h, fill, icon, toast } from './core/dom.js';
import { actionsFor, commonActions } from './core/file-actions.js';
import { zipOutputs, download, fmtBytes, describeError } from './core/files.js';

const t = (ko, en) => english ? localize(en) : ko;

export function mountTray(go) {
  const label = t('작업 파일', 'Work files');
  const count = h('span', { class: 'tray-count' });
  const dialog = h('dialog', { class: 'file-tray', 'aria-labelledby': 'tray-title' });
  const trigger = h('button', { type: 'button', id: 'work-files', 'aria-haspopup': 'dialog',
    onclick() { paint(); dialog.showModal(); revealSelection(); } }, icon('files'), h('span', { class: 'tray-label' }, label), count);
  const list = h('ul', { class: 'tray-list' });
  const tools = h('div', { class: 'tray-tools' });
  const summary = h('span', { role: 'status' });
  const add = h('input', { type: 'file', multiple: true, hidden: true, onchange() {
    shelf.remember(add.files); add.value = '';
  } });
  let anchor = null;
  function revealSelection() {
    const row = list.querySelector('input:checked')?.closest('li');
    list.scrollTop = row ? row.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop - 1 : 0;
  }
  function selectGroup(match) {
    anchor = null;
    shelf.select(shelf.rows.filter(match).map(row => row.file));
    revealSelection();
  }
  const all = h('input', { type: 'checkbox', onchange() { selectGroup(() => all.checked); } });
  const groups = h('div', { class:'tray-groups' }, [false,true].map(result => h('button', {
    type:'button', class:'btn btn-sm', onclick() { selectGroup(row => row.result === result); },
  }, result ? t('결과만', 'Results only') : t('원본만', 'Originals only'))));
  const hint = h('small', { class:'tray-range' }, t('Shift + 클릭으로 범위 선택', 'Shift + click to select a range'));
  const clear = h('button', { type: 'button', class: 'text-button', onclick() {
    if (confirm(t('이 탭의 작업 목록을 비울까요? 저장하지 않은 결과는 먼저 내려받으세요.',
      'Clear the work list in this tab? Download any unsaved results first.'))) shelf.clear();
  } }, t('목록 비우기', 'Clear list'));
  let busy = false;
  const save = h('button', { type: 'button', class: 'btn btn-primary', async onclick() {
    const files = shelf.selection;
    if (!files.length || busy) return;
    busy = save.disabled = true;
    try {
      if (files.length === 1) download(files[0], files[0].name);
      else download(await zipOutputs(files.map(file => ({ name: file.name, blob: file }))), 'Fileply.zip');
    } catch (e) { toast(describeError(e), 'error'); }
    finally { busy = false; if (dialog.open) actions(); }
  } });
  const rename=renameRules(()=>shelf.selection, async names=>{
    if (busy) return;
    const files=shelf.selection;
    busy=save.disabled=true;
    try {
      const zip=await zipOutputs(files.map((blob,i)=>({blob,name:names[i]})));
      download(zip,'Fileply.zip');
    } catch(e){toast(describeError(e),'error');}
    finally{busy=false;if(dialog.open) actions();}
  },t('새 이름으로 ZIP 저장','Save renamed copies as ZIP'));
  function actions() {
    const files = shelf.selection, n = files.length;
    all.checked = n > 0 && n === shelf.size;
    all.indeterminate = n > 0 && n < shelf.size;
    if(n>=2) {
      if (!rename.box.isConnected) choicesTitle.before(rename.box);
      rename.update();
    } else rename.box.remove();
    save.disabled = busy || !n;
    save.textContent = n > 1 ? t('선택한 파일 ZIP 저장', 'Download ZIP') : t('내려받기', 'Download');
    summary.textContent = (english ? n + ' selected' : n + '개 선택') + ' · ' + fmtBytes(files.reduce((s,f) => s + f.size, 0));
    const ids = actionsFor(files);
    if (!ids.length) ids.push(...commonActions(files));
    else if (!ids.includes('share-check')) ids.push('share-check');
    if (n && !ids.includes('batch-rename')) ids.push('batch-rename');
    const receive = activeIntake(files);
    const current = document.querySelector('.tool-head h1')?.textContent;
    const open = receive ? h('button', {
      type: 'button', class: 'btn btn-primary btn-sm tray-import',
      onclick() { dialog.close(); receive(); },
    }, english ? 'Open in ' + current : current + '에서 열기') : null;
    const choices = ids.map(getTool).filter(tool => tool && !(open && tool.title === current));
    fill(tools, open, choices.length || open ? fileChoices(choices, id => {
      dialog.close();
      go(id, files);
    }, { files, limit: 6 }) : h('p', { class: 'muted' }, !n
      ? t('작업할 파일을 선택하세요.', 'Select files to continue.')
      : t('이 조합을 함께 열 도구가 없어요. 파일을 따로 선택해 보세요.', 'No tool accepts this selection. Try selecting one file.')));
  }
  function paint() {
    clear.disabled = all.disabled = !shelf.size;
    const rows = shelf.rows;
    anchor = null;
    hint.hidden = rows.length < 3;
    groups.hidden = !rows.some(r=>r.result) || !rows.some(r=>!r.result);
    const items = rows.map((row, i) => {
      const { file, result, selected } = row;
      const checkbox = h('input', { type: 'checkbox', checked: selected, onclick(event) {
        if (!anchor || !event.shiftKey) anchor = { index:i, checked:checkbox.checked };
        const start = Math.min(anchor.index, i), end = Math.max(anchor.index, i);
        shelf.select(rows.filter((r, j) => j >= start && j <= end ? anchor.checked : r.selected).map(r => r.file));
      } });
      return h('li', null, h('label', null, checkbox,
        h('span', null, h('strong', { title: file.name }, file.name),
          h('small', null, result ? t('결과', 'Result') : t('원본', 'Original'), ' · ', fmtBytes(file.size)))),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': t('목록에서 빼기 ', 'Remove ') + file.name,
          onclick() { shelf.remove(file); (list.querySelectorAll('button')[Math.min(i, shelf.size - 1)] || close).focus(); } }, icon('close')));
    });
    fill(list, items.length ? items : h('li', { class: 'tray-empty' },
      t('파일을 추가하거나 여기에 끌어 놓으세요.', 'Add files or drop them here.')));
    actions();
  }
  function sync(selectionOnly) {
    count.textContent = shelf.size;
    trigger.setAttribute('aria-label', label + ' (' + shelf.size + ')');
    if (!dialog.open) return;
    if (selectionOnly) {
      const rows = shelf.rows;
      list.querySelectorAll('input').forEach((el, i) => { el.checked = rows[i].selected; });
      actions();
    } else paint();
  }
  const close = h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('닫기', 'Close'),
    onclick() { dialog.close(); } }, icon('close'));
  const choicesTitle=h('h3',null,t('선택한 파일로 작업','Use selection in'));
  dialog.append(h('div', { class: 'tray-inner' },
    h('div', { class: 'tray-line' }, h('h2', { id: 'tray-title' }, label), close),
    h('p', { class: 'tray-help' }, t('도구를 옮겨도 원본과 결과가 남아요. 새로고침하거나 탭을 닫으면 목록이 사라져요.',
      'Originals and results stay here when you switch tools. Reloading or closing the tab clears this list.')),
    add, h('div', { class: 'tray-line' },
      h('div', {class:'tray-selection'}, h('label', null, all, t('전체 선택', 'Select all')), groups), clear,
      h('button', { class: 'btn btn-sm', type: 'button', onclick: () => add.click() }, icon('plus'), t('파일 추가', 'Add files'))),
    list, h('div', { class: 'tray-line' }, summary, hint, save), choicesTitle, tools));
  dialog.ondragover = e => e.preventDefault();
  dialog.ondrop = e => { e.preventDefault(); e.stopPropagation(); shelf.remember(e.dataTransfer.files); };
  dialog.onclose = () => { rename.box.open=false; rename.box.remove(); fill(list); fill(tools); };
  window.addEventListener('hashchange', () => dialog.close());
  document.querySelector('.top').append(trigger);
  document.body.append(dialog);
  shelf.subscribe(sync);
  sync();
}
