import { english } from '../lang.js';
import { h, fill } from './dom.js';
import { baseName, outputNames } from './files.js';
const t = (ko, en) => (english ? en : ko);

export function renamePlan(files, rule) {
  const stems = files.map((file, i) => {
    const initial = baseName(file.name);
    const text = rule.find ? initial.split(rule.find).join(rule.replace) : initial;
    const changed =
      rule.letter === 'upper' ? text.toUpperCase() : rule.letter === 'lower' ? text.toLowerCase() : text;
    const n = String(rule.start + i).padStart(rule.width, '0');
    const body = rule.prefix + changed + rule.suffix;
    return rule.position === 'first' ? n + '-' + body : rule.position === 'last' ? body + '-' + n : body;
  });
  return outputNames(files, stems);
}

export function renameRules(read, apply, title) {
  const fields = {};
  const field = (id, label, props = {}, choices) => {
    const ctrl = h(
      choices ? 'select' : 'input',
      { class: 'inp rule-' + id, autocomplete: 'off', ...props },
      choices?.map(([value, text]) => h('option', { value }, text)),
    );
    fields[id] = ctrl;
    return h('label', null, label, ctrl);
  };
  const preview = h('div', { class: 'rename-preview', 'aria-live': 'polite' });
  let planned = [];
  const submit = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-sm rule-apply',
      onclick() {
        update();
        if (!submit.disabled) apply(planned);
      },
    },
    title,
  );
  const box = h(
    'details',
    { class: 'rename-rules', oninput: update, ontoggle: update },
    h('summary', null, t('파일 이름 일괄 변경', 'Batch rename')),
    h(
      'div',
      { class: 'rename-fields' },
      field('find', t('찾을 글자', 'Find'), { maxLength: 80 }),
      field('replace', t('바꿀 글자', 'Replace with'), { maxLength: 80 }),
      field('prefix', t('앞에 추가', 'Prefix'), { maxLength: 60 }),
      field('suffix', t('뒤에 추가', 'Suffix'), { maxLength: 60 }),
      field('letter', t('대소문자', 'Letter case'), {}, [
        ['keep', t('그대로', 'Keep')],
        ['upper', 'ABC'],
        ['lower', 'abc'],
      ]),
      field('position', t('번호 위치', 'Numbering'), {}, [
        ['none', t('없음', 'None')],
        ['first', t('앞', 'Before')],
        ['last', t('뒤', 'After')],
      ]),
      field('start', t('시작 번호', 'Start at'), {
        type: 'number',
        value: 1,
        min: 0,
        max: 999999,
        required: true,
      }),
      field('width', t('자릿수', 'Digits'), { type: 'number', value: 2, min: 1, max: 8, required: true }),
    ),
    preview,
    submit,
  );
  function update() {
    if (!box.open) return;
    const rule = Object.fromEntries(
      Object.entries(fields).map(([id, el]) => [id, el.type === 'number' ? el.valueAsNumber : el.value]),
    );
    fields.start.disabled = fields.width.disabled = rule.position === 'none';
    const files = read();
    if (!files.length || !fields.start.validity.valid || !fields.width.validity.valid) {
      submit.disabled = true;
      fill(preview);
      return;
    }
    planned = renamePlan(files, rule);
    const long = planned.some((name) => new TextEncoder().encode(name).length > 255);
    submit.disabled = long || planned.every((name, i) => name === files[i].name);
    fill(
      preview,
      ...planned.slice(0, 3).map((name, i) => h('div', null, files[i].name + ' → ' + name)),
      long ? h('strong', null, t('이름을 더 짧게 입력하세요.', 'Shorten the names.')) : null,
    );
  }
  return { box, update };
}
