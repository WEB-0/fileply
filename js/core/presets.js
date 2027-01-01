import { download } from './files.js';
import { english, localize } from '../lang.js';
import { h, fill, icon, toast, confirmBox, promptBox } from './dom.js';

// Opt-in only. Never serialize the form, arbitrary text fields or File objects.
const tools = new Set([
  'workflow',
  'model-convert',
  'drawing-convert',
  'slides-export',
  'media-convert',
  'font-convert',
  'archive-create',
  'archive-open',
  'ebook-export',
  'hwp-batch',
  'image-convert',
  'image-compress',
  'image-resize',
  'image-to-pdf',
  'image-to-hwpx',
  'pdf-to-image',
  'pdf-to-pptx',
  'pdf-to-docx',
  'pdf-to-hwpx',
  'pdf-to-xlsx',
  'compress',
  'nup',
  'booklet',
  'ocr',
  'grayscale',
]);

export const supportsSettings = (id) => tools.has(id) || id === 'batch-convert';

function permitted(f, value) {
  if (f.type==='order') return typeof value==='string' && value.length===f.choices.length && [...value].sort().join('')===f.choices.map(c=>c[0]).sort().join('');
  if (['select', 'seg'].includes(f.type)) return f.choices.some(([v]) => v === value);
  if (f.type === 'color') return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
  if (f.type === 'check') return typeof value === 'boolean';
  if (['number', 'range'].includes(f.type))
    return Number.isFinite(value) && value >= (f.min ?? 0) && value <= (f.max ?? 100000);
  return false;
}

// `was` is the name that a field had when older presets were saved.
export function safeSettings(fields, values) {
  const saved = (f) => values?.[f.id] ?? values?.[f.was];
  return Object.fromEntries(
    fields.filter((f) => f.id && permitted(f, saved(f))).map((f) => [f.id, saved(f)]),
  );
}

export function formPresets(id, fields, form) {
  if (!tools.has(id) || !Object.keys(safeSettings(fields, form.values)).length) return null;
  return presetBar(
    id,
    () => safeSettings(fields, form.values),
    (values) => {
      const safe = safeSettings(fields, values);
      for (const [key, value] of Object.entries(safe)) form.set(key, value);
      return Object.keys(safe).length;
    },
    undefined,
    form.validate,
    (values) => safeSettings(fields, values),
  );
}

const presetKey = (id) => 'ps:presets:1:' + id;
function readPresets(id) {
  try {
    const rows = JSON.parse(localStorage.getItem(presetKey(id)));
    if (Array.isArray(rows))
      return rows.filter(
        (row) =>
          typeof row?.name === 'string' &&
          row.name.trim() &&
          row.name.length <= 48 &&
          row.settings &&
          typeof row.settings === 'object' &&
          !Array.isArray(row.settings),
      );
  } catch {
    /* Browser storage can be disabled. */
  }
  return [];
}

// Only pass the name between screens. Each tool validates its own settings.
export function savedTasks() {
  return [...tools, 'batch-convert'].flatMap((id) => readPresets(id).map(({ name }) => ({ id, name })));
}
export function choosePreset(container, name) {
  if (!name) return;
  const list = container.querySelector('.preset-list');
  if (!list) return;
  list.value = name;
  if (list.value) list.dispatchEvent(new Event('change'));
  else toast(english ? 'Preset no longer available.' : '저장한 설정을 찾을 수 없어요.', 'warn');
}

const title = english ? localize('My presets') : '내 프리셋';
const save = english ? localize('Save settings') : '설정 저장';
const remove = english ? 'Remove preset' : '프리셋 삭제';
const storageError = english ? 'Browser storage unavailable.' : '브라우저 저장 공간을 확인하세요.';
export function presetBar(id, snapshot, apply, hint, validate, sanitize) {
  const key = presetKey(id);
  const read = () => readPresets(id);
  const list = h('select', {
    class: 'inp preset-list',
    'aria-label': title,
    onchange() {
      const item = read().find((row) => row.name === list.value);
      erase.disabled = !item;
      if (!item) return;
      const count = apply(item.settings);
      toast(
        count
          ? english
            ? 'Preset applied.'
            : '프리셋을 적용했습니다.'
          : english
            ? 'No matching settings.'
            : '적용할 수 있는 설정이 없습니다.',
        count ? 'info' : 'warn',
      );
    },
  });
  const erase = h(
    'button',
    {
      type: 'button',
      class: 'icon-btn sm preset-delete',
      title: remove,
      'aria-label': remove,
      async onclick() {
        const name = list.value;
        if (!name || !(await confirmBox(remove, name, english ? localize('Delete') : '삭제', true))) return;
        write(read().filter((p) => p.name !== name));
      },
    },
    icon('trash'),
  );
  const add = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-sm preset-save',
      async onclick() {
        if (validate && !validate()) return;
        const name = (
          await promptBox({
            title: save,
            label: english ? 'Preset name' : '프리셋 이름',
            value: list.value,
            hint:
              hint ||
              (english
                ? 'Save options in this browser. Files, page ranges and typed text are excluded.'
                : '이 브라우저에 옵션만 저장합니다. 파일·쪽 범위·입력한 문구는 저장하지 않습니다.'),
            okLabel: english ? localize('Save') : '저장',
          })
        )?.trim();
        if (!name) return;
        if (name.length > 48)
          return toast(english ? 'Use up to 48 characters.' : '이름은 48자까지 입력하세요.', 'warn');
        if (
          read().some((p) => p.name === name) &&
          !(await confirmBox(
            english ? 'Replace this preset?' : '이 프리셋을 바꿀까요?',
            name,
            english ? 'Replace' : '바꾸기',
          ))
        )
          return;
        const settings = snapshot();
        if (!settings)
          return toast(
            english ? 'Choose a supported file first.' : '지원하는 파일을 먼저 선택하세요.',
            'warn',
          );
        write([...read().filter((p) => p.name !== name), { name, settings }], name);
      },
    },
    icon('bookmark'),
    save,
  );
  function write(data, name = '') {
    try {
      if (data.length) localStorage.setItem(key, JSON.stringify(data));
      else localStorage.removeItem(key);
      refresh(name);
      toolbar();
      toast(
        name
          ? english
            ? 'Preset saved.'
            : '프리셋을 저장했습니다.'
          : english
            ? 'Preset removed.'
            : '프리셋을 삭제했습니다.',
      );
      return true;
    } catch {
      toast(storageError, 'error');
    }
  }
  function refresh(selected = '') {
    const entries = read();
    fill(
      list,
      h('option', { value: '' }, title),
      entries.map((p) => h('option', { value: p.name }, p.name)),
    );
    list.value = selected;
    list.hidden = erase.hidden = !entries.length;
    erase.disabled = !selected;
  }
  refresh();
  // Allow the same preset to be reapplied after adjusting a field.
  const again = h(
    'button',
    {
      type: 'button',
      class: 'icon-btn sm preset-apply',
      title: english ? 'Reapply' : '다시 적용',
      'aria-label': english ? 'Reapply' : '다시 적용',
      onclick() {
        list.dispatchEvent(new Event('change'));
      },
    },
    icon('check'),
  );
  const tr = (ko, en) => (english ? localize(en) : ko);
  const invalid = () =>
    toast(
      tr('이 도구에서 쓸 수 있는 Fileply 설정 파일을 골라 주세요.', 'Choose a Fileply preset for this tool.'),
      'warn',
    );
  function portable(item) {
    const name = item?.name?.trim();
    if (!name || name.length > 48 || /[\x00-\x1f]/.test(name)) throw Error();
    const settings = sanitize(item.settings);
    if (!Object.keys(settings).length) throw Error();
    return { name, settings };
  }
  function exportFile() {
    const preset = portable(read().find((r) => r.name === list.value));
    const json = JSON.stringify({ fileply: 1, tool: id, ...preset }, null, 2);
    const file = new File([json], 'Fileply-' + id + '.json', { type: 'application/json' });
    if (file.size > 65536) throw Error();
    return file;
  }
  const send = h(
    'button',
    {
      type: 'button',
      class: 'text-button preset-export',
      onclick() {
        try {
          const f = exportFile();
          download(f, f.name);
        } catch {
          invalid();
        }
      },
    },
    tr('내보내기', 'Export'),
  );
  const share = h(
    'button',
    {
      type: 'button',
      class: 'text-button preset-share',
      async onclick() {
        try {
          const files = [exportFile()];
          if (navigator.canShare?.({ files })) await navigator.share({ files });
          else download(files[0], files[0].name);
        } catch (e) {
          if (e.name !== 'AbortError') invalid();
        }
      },
    },
    tr('공유', 'Share'),
  );
  const input = h('input', {
    type: 'file',
    class: 'preset-file',
    hidden: true,
    accept: '.json,application/json',
    async onchange() {
      const file = input.files[0];
      input.value = '';
      if (!file) return;
      try {
        if (file.size > 65536) throw Error();
        const data = JSON.parse(await file.text());
        if (data?.tool !== id || data.fileply !== 1 || !data.settings || typeof data.settings !== 'object')
          throw Error();
        const preset = portable(data);
        const replace = read().some((r) => r.name === preset.name);
        if (
          !(await confirmBox(
            replace
              ? tr('같은 이름의 설정을 바꿀까요?', 'Replace the existing preset?')
              : tr('프리셋을 가져올까요?', 'Import preset?'),
            preset.name,
            tr('가져오기', 'Import'),
          ))
        )
          return;
        if (write([...read().filter((r) => r.name !== preset.name), preset], preset.name))
          list.dispatchEvent(new Event('change'));
      } catch {
        invalid();
      }
    },
  });
  const open = h(
    'button',
    { class: 'text-button preset-import', type: 'button', onclick: () => input.click() },
    tr('가져오기', 'Import'),
  );
  const transfer = h('div', { class: 'preset-transfer' }, open, input, send, share);
  function toolbar() {
    send.hidden = !list.value;
    share.hidden = !list.value || !navigator.share;
    transfer.title = tr(
      '프리셋 이름과 설정만 공유해요. 파일과 입력한 문구는 제외해요.',
      'Only the preset name and options are shared. Files and typed text are excluded.',
    );
  }
  toolbar();
  list.addEventListener('change', toolbar);
  return h(
    'div',
    { class: 'presets' },
    h('div', { class: 'preset-choices' }, list, again, erase),
    add,
    transfer,
  );
}
