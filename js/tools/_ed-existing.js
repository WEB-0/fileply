// PDF.js reports AcroForm widgets in user space. The editor uses top-left points
// in the displayed crop box. Each widget is a separate target, even when several
// widgets share a single field value.
const forms = new WeakMap();
function hasAcroForm(doc) {
  if (!forms.has(doc)) {
    forms.set(doc, (async () => {
      if (doc.isPureXfa) return false;
      try {
        const info = (await doc.getMetadata())?.info;
        return !info?.IsXFAPresent && info?.IsAcroFormPresent !== false;
      } catch { return true; } // Damaged metadata need not make annotations unreadable.
    })());
  }
  return forms.get(doc);
}

// Password, file-select and rich-text fields have semantics a plain edit cannot preserve.
const unsupportedText = (1 << 13) | (1 << 20) | (1 << 25);
const hiddenOrReadOnly = 1 | 2 | 32 | 64 | 512;

function widget(annotation, viewport, pageNo, index) {
  const a = annotation;
  if (a.subtype !== 'Widget' || a.hidden || a.readOnly || (a.annotationFlags & hiddenOrReadOnly) ||
    (a.fieldFlags & 1) || !a.fieldName || a.rect?.length !== 4 || !a.rect.every(Number.isFinite)) return;
  const check = a.fieldType === 'Btn' && a.checkBox && !a.radioButton && !a.pushButton;
  if (!check && (a.fieldType !== 'Tx' || (a.fieldFlags & unsupportedText))) return;

  const [x1,y1,x2,y2] = viewport.convertToViewportRectangle(a.rect);
  const x = Math.min(x1,x2), y = Math.min(y1,y2), w = Math.abs(x2-x1), h = Math.abs(y2-y1);
  if (!w || !h || x >= viewport.width || y >= viewport.height || x + w <= 0 || y + h <= 0) return;
  // PDF.js resolves the current widget appearance (including nonstandard on names).
  const value = check ? !!a.fieldValue && a.fieldValue !== 'Off' && (!a.exportValue || a.fieldValue === a.exportValue)
    : String(a.fieldValue ?? '');
  const fontSize = a.defaultAppearanceData?.fontSize;
  const size = fontSize > 0 && Number.isFinite(fontSize) ? fontSize : Math.min(12, Math.max(4,h * .65));
  const id = String(a.id ?? index).replace(/[^\w-]/g,'_');
  return {
    id:'native-' + pageNo + '-' + id, type:'field', kind:check ? 'checkbox' : 'text',
    existing:true, name:a.fieldName, value, initial:value, x, y, w, h, size,
    maxLen:a.maxLen > 0 ? a.maxLen : 0, multiline:!!a.multiLine, required:!!a.required,
  };
}

export async function existingFields(doc, pageNo) {
  if (!await hasAcroForm(doc)) return [];
  const page = await doc.getPage(pageNo);
  const viewport = page.getViewport({ scale:1 });
  const annotations = await page.getAnnotations({ intent:'display' });
  return annotations.map((a,i) => widget(a,viewport,pageNo,i)).filter(Boolean);
}
