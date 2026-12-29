import { english, localize } from '../lang.js';
import { extOf, safeName, UserError } from '../core/files.js';
import { color, koreanFont, viewInfo, viewRectToUser } from '../core/pdf.js';

const t = (ko, en) => english ? localize(en) : ko;
const key = value => String(value ?? '').trim().normalize('NFC');
const isField = o => o?.type === 'field' && !o.hidden;
const maxRows = 50;
const maxFields = 500;
const limitError = () => new UserError(t('명단을 50행, 200열, 16MB 이내로 나눠 주세요.', 'Use up to 50 records, 200 columns and 16 MB per roster.'));

function checked(value, location) {
  const s = key(value).toLowerCase();
  if (['1', 'true', 'yes', 'y', 'on', 'o', '예', '네', '동의', '체크', '✓', '✔', '☑', '○'].includes(s)) return true;
  if (['', '0', 'false', 'no', 'n', 'off', 'x', '아니오', '아니요', '미동의', '해제', '☐', '×'].includes(s)) return false;
  throw new UserError(location + ' · ' + t('체크 값은 예 또는 아니오로 입력하세요.', 'Use yes or no for a checkbox.'));
}

async function jsonRows(file) {
  let data;
  try { data = JSON.parse(await file.text()); }
  catch { throw new UserError(t('JSON 명단을 읽을 수 없습니다.', 'Cannot read the JSON roster.')); }
  if (!Array.isArray(data) || !data.length || data.length > maxRows) throw limitError();
  return data.map((record, i) => {
    if (!record || Array.isArray(record) || typeof record !== 'object') {
      throw new UserError(t('JSON 명단은 한 사람당 객체 하나를 담은 배열로 만드세요.', 'Use a JSON array with one object per record.'));
    }
    const values = new Map();
    for (const [name, value] of Object.entries(record)) {
      const label = key(name);
      if (values.size >= 200) throw limitError();
      if (!label || values.has(label) || (value != null && typeof value === 'object')) {
        throw new UserError(t('JSON 열 이름과 값을 확인하세요.', 'Check JSON column names and values.') + ' ' + (i + 1) + ' · ' + label);
      }
      values.set(label, String(value ?? '').trim());
    }
    return { row: i + 1, values };
  });
}

function visibleFields(items) {
  const fields = items.flat().filter(isField);
  if (fields.length > maxFields) {
    throw new UserError(t('한 PDF에 입력란을 500개까지 넣을 수 있습니다.', 'Use up to 500 fields per PDF.'));
  }
  return fields;
}

// Keep unsanitized keys for the editor. Only exported PDF names and filenames are rewritten.
export async function readRoster(file, fields) {
  const columns = new Map();
  for (const o of visibleFields(fields)) {
    const name = key(o.name);
    if (!name) throw new UserError(t('명단과 연결할 입력란의 이름을 지정하세요.', 'Name each field before matching it to the roster.'));
    if (columns.has(o.name) && columns.get(o.name).kind !== o.kind) {
      throw new UserError(t('글자 칸과 체크 칸의 이름을 다르게 지정하세요.', 'Use different names for text fields and checkboxes.') + ' ' + name);
    }
    columns.set(o.name, o);
  }
  if (!columns.size) throw new UserError(t('PDF에 입력란을 먼저 추가하세요.', 'Add a field to the PDF first.'));
  if (!['xlsx', 'xls', 'csv', 'json'].includes(extOf(file.name))) {
    throw new UserError(t('Excel, CSV 또는 JSON 명단을 선택하세요.', 'Choose an Excel, CSV or JSON roster.'));
  }
  if (file.size > 16 * 1024 * 1024) throw limitError();
  let rows;
  if (extOf(file.name) === 'json') rows = await jsonRows(file);
  else {
    const { readRosterRows } = await import('./_mail-data.js');
    rows = (await readRosterRows(file)).rows;
  }
  if (rows.length > maxRows) throw limitError();
  return rows.map(({ row, values }, i) => {
    const matched = Object.create(null);
    for (const [raw, field] of columns) {
      const name = key(raw);
      const where = row + ' · ' + name;
      if (!values.has(name)) {
        throw new UserError(t('명단 첫 행과 입력란 이름을 맞춰 주세요.', 'Match the column headings to the field names.') + ' ' + where);
      }
      const value = values.get(name).replace(/[\t\r\n]+/g, ' ');
      if (value.length > 1000) throw new UserError(t('입력값을 1,000자 이내로 줄여 주세요.', 'Limit field values to 1,000 characters.') + ' ' + where);
      matched[raw] = field.kind === 'checkbox' ? checked(value, where) : value;
    }
    const name = values.get('이름') || values.get('성명') || values.get('Name') || values.get('name') || '';
    const suffix = Array.from(name.replace(/[\u202a-\u202e\u2066-\u2069]/g, '')).slice(0, 48).join('');
    const serial = String(i + 1).padStart(3, '0');
    return { name: safeName(serial + (suffix ? '_' + suffix : '')) + '.pdf', values: matched };
  });
}

// A period separates parts of an AcroForm hierarchy. Flat input names must not attach
// a child to an existing field, or combine unrelated inputs when a page is duplicated.
function distinctName(label, used) {
  const base = key(label).replace(/[.\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '_') || 'Field';
  let name = base;
  for (let n = 2; used.has(name); n++) name = base + '_' + n;
  used.add(name);
  return name;
}

// pdf-lib sets a widget's appearance resources, but readers also consult the form's
// default resources when the user clicks into a field. Preserve every existing entry.
function fieldFont(doc, form, font) {
  const { PDFDict, PDFName } = window.PDFLib;
  const child = (dict, name) => {
    const key = PDFName.of(name);
    if (!dict.has(key)) dict.set(key, doc.context.obj({}));
    return dict.lookup(key, PDFDict);
  };
  const fonts = child(child(form.acroForm.dict, 'DR'), 'Font');
  let alias = 'Fileply';
  for (let i = 2; fonts.has(PDFName.of(alias)); i++) alias = 'Fileply' + i;
  fonts.set(PDFName.of(alias), font.ref);
  return alias;
}

function widgetOptions(o, view, size) {
  const sx = size?.W ? view.W / size.W : 1;
  const sy = size?.H ? view.H / size.H : 1;
  const w = o.w * sx, h = o.h * sy;
  if (![o.x, o.y, w, h].every(Number.isFinite) || w < 2 || h < 2) {
    throw new UserError(t('입력란을 조금 더 크게 만드세요.', 'Make the form field a little larger.') + ' ' + key(o.name));
  }
  // addToPage expands the widget by half a border in each direction around
  // the rotated origin. Feed it the inset lower-left point in user space.
  const origin = viewRectToUser(view, {
    x: o.x * sx + 0.5, y: view.H - o.y * sy - h + 0.5, width: 0, height: 0,
  });
  return {
    x: origin.x, y: origin.y, width: w - 1, height: h - 1,
    rotate: window.PDFLib.degrees(view.rot), borderWidth: 1, borderColor: color('#8193ae'),
    textColor: color('#14223a'), backgroundColor: color('#ffffff'),
  };
}

// Update each existing terminal once. Updating every widget separately can undo
// a change made on another page when the same field appears more than once.
function updateExisting(form, changes, font, alias, roster) {
  const { PDFTextField, PDFCheckBox, PDFHexString, PDFName } = window.PDFLib;
  const byName = new Map();
  for (const field of form.getFields()) {
    const name = field.getName();
    if (roster && changes.has(name) && byName.has(name)) {
      throw new UserError(t('원본에 같은 이름의 입력칸이 여러 개 있습니다.', 'Multiple original fields have the same name.') + ' ' + name);
    }
    byName.set(name, field);
  }
  for (const [name, o] of changes) {
    const field = byName.get(name);
    const check = o.kind === 'checkbox';
    if (!(field instanceof (check ? PDFCheckBox : PDFTextField)) || field.isReadOnly()) {
      throw new UserError(t('원본에서 수정할 입력칸을 확인할 수 없습니다.', 'Cannot find an editable field in the original PDF.') + ' ' + name);
    }
    if (roster) {
      // Reset must not reveal the template's values. Never clear a shared
      // parent, since other fields may still rely on its inherited values.
      const terminal = field.acroField;
      const parent = terminal.getParent();
      if (parent && ['V', 'DV'].some(k => parent.getInheritableAttribute(PDFName.of(k)))) {
        throw new UserError(t('상위 양식의 입력값과 기본값을 지운 뒤 명단을 적용하세요.',
          'Clear inherited form values and defaults before applying the roster.') + ' ' + name);
      }
      for (const part of [terminal, ...terminal.getWidgets()]) {
        part.dict.delete(PDFName.of('DV'));
        part.dict.delete(PDFName.of('RV'));
        if (part.dict !== terminal.dict) part.dict.delete(PDFName.of('V'));
      }
    }
    if (check) {
      // Keep custom export names and the PDF's own checked and unchecked icons.
      if (checked(o.value, name)) field.check();
      else field.uncheck();
      form.markFieldAsClean(field.ref);
      if (field.needsAppearancesUpdate()) field.updateAppearances();
      continue;
    }
    const value = String(o.value ?? '');
    const max = field.getMaxLength();
    if (max && value.length > max) {
      throw new UserError(name + ' · ' + t('입력할 수 있는 최대 글자 수는 ', 'The character limit is ') + max);
    }
    field.setText(value);
    // setText('') removes /V. A missing /V causes some readers to show /DV
    // again, so explicitly encode an empty value and keep reset behavior intact.
    if (!value) field.acroField.setValue(PDFHexString.fromText(''));
    field.updateAppearances(font);
    // The new appearance streams have their own resources. Retarget the default
    // appearance, too, so focus/editing uses the font in the AcroForm's DR.
    for (const part of [field.acroField, ...field.acroField.getWidgets()]) {
      const da = part.getDefaultAppearance();
      const token = '/' + font.name + ' ';
      if (da?.includes(token)) part.setDefaultAppearance(da.replace(token, '/' + alias + ' '));
    }
  }
}

/** Add or update AcroForm widgets without flattening the underlying pages.
 * Save with updateFieldAppearances: false to preserve pre-existing appearances. */
export async function writeFields(doc, pages, sizes = [], { roster = false } = {}) {
  const changes = new Map(), additions = [];
  for (const o of pages.flat().filter(isField)) {
    if (!o.existing) additions.push(o);
    else if (roster || o.value !== o.initial) {
      if (changes.has(o.name) && changes.get(o.name).value !== o.value) {
        throw new UserError(t('같은 이름의 입력값이 다릅니다.', 'Different values for the same field.') + ' ' + o.name);
      }
      changes.set(o.name, o);
    }
  }
  const fields = visibleFields([additions, ...changes.values()]);
  if (!fields.length) return;
  const { PDFName, PDFDict, PDFHexString } = window.PDFLib;
  // getForm() removes XFA in pdf-lib. Reject before that can damage the source.
  const previous = doc.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
  if (previous?.has(PDFName.of('XFA'))) {
    throw new UserError(t('XFA 양식에는 새 입력란을 추가할 수 없습니다.', 'Cannot add fields to an XFA form.'));
  }
  const form = doc.getForm();
  const used = new Set(form.acroForm.getFields().map(([field]) => key(field.getPartialName())));
  const texts = fields.filter(o => o.kind !== 'checkbox');
  const allText = texts.map(o => o.value ?? '').join('');
  const font = !texts.length ? null : /[^\x20-\x7e]/.test(allText) ? await koreanFont(doc, allText) : form.getDefaultFont();
  const alias = font && fieldFont(doc, form, font);
  if (changes.size) updateExisting(form, changes, font, alias, roster);
  if (!additions.length) return;
  const pdfPages = doc.getPages();
  for (const [i, objects] of pages.entries()) {
    const page = pdfPages[i];
    const fresh = objects?.filter(o => isField(o) && !o.existing);
    if (!fresh?.length) continue;
    const view = viewInfo(page);
    for (const o of fresh) {
      const name = distinctName(o.name, used);
      const options = widgetOptions(o, view, sizes[i]);
      const check = o.kind === 'checkbox';
      const field = check ? form.createCheckBox(name) : form.createTextField(name);
      field.acroField.dict.set(PDFName.of('TU'), PDFHexString.fromText(key(o.name) || name));
      if (check) {
        field.addToPage(page, options);
        if (checked(o.value, name)) field.check();
      } else {
        const value = String(o.value ?? '').replace(/[\t\r\n]+/g, ' ');
        const fit = Math.min((options.width - 3) / (font.widthOfTextAtSize(value, 1) || 1),
          (options.height - 3) / font.heightAtSize(1));
        const size = Math.max(1, Math.min(fit, (Number(o.size) || 12) * view.H / (sizes[i]?.H || view.H)));
        const appearance = '/' + alias + ' ' + size.toFixed(2) + ' Tf';
        field.acroField.setDefaultAppearance(appearance);
        if (value) field.setText(value);
        field.addToPage(page, { ...options, font });
        field.acroField.setDefaultAppearance(appearance + ' 0.078 0.133 0.227 rg');
      }
      form.markFieldAsClean(field.ref);
    }
  }
}
