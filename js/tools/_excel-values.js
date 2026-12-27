// Restrict conversion to unambiguous year-first dates and complete
// numbers. Never create a formula from text extracted from a document.
export function typedCell(value) {
  if (typeof value !== 'string') return value;
  const text = value.trim();
  const date =
    text.match(/^(\d{4})([-./])\s*(\d{1,2})\2\s*(\d{1,2})\.?$/) ||
    text.match(/^(\d{4})(년)\s*(\d{1,2})월\s*(\d{1,2})일$/);
  if (date) {
    const y = +date[1],
      m = +date[3],
      d = +date[4];
    const utc = new Date(Date.UTC(y, m - 1, d));
    if (y < 1900 || m !== utc.getUTCMonth() + 1 || d !== utc.getUTCDate()) return value;
    const serial = (utc - Date.UTC(1899, 11, 31)) / 86400000;
    return { t: 'n', v: serial + (serial >= 60 ? 1 : 0), z: 'yyyy-mm-dd' };
  }
  const parsed = text.match(
    /^([+-]?)([$₩€£¥]?)\s*([+-]?)((?:[1-9]\d{0,2}(?:,\d{3})+|[1-9]\d*|0)(?:\.\d+)?)\s*(%|원|USD|EUR|KRW)?$/,
  );
  if (!parsed) return value;
  const [, before, prefix, after, raw, suffix] = parsed;
  if ((before && after) || (prefix && suffix) || raw.replace(/\D/g, '').length > 15) return value;
  const num = Number((before || after) + raw.replaceAll(',', ''));
  const places = raw.split('.')[1]?.length || 0;
  const pattern =
    (raw.includes(',') || prefix || (suffix && suffix !== '%') ? '#,##0' : '0') +
    (places ? '.' + '0'.repeat(places) : '');
  const code =
    (prefix ? '"' + prefix + '"' : '') +
    pattern +
    (suffix === '%' ? '%' : suffix ? '"' + (suffix === '원' ? '' : ' ') + suffix + '"' : '');
  return { t: 'n', v: suffix === '%' ? num / 100 : num, z: code };
}

// Reuse the number format of every cell. Add table borders and alignment
// without changing strings or adding any formulas to the sheet.
export async function styleSheets(zip, sheets) {
  const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const read = async (name) =>
    new DOMParser().parseFromString(await zip.file(name).async('string'), 'application/xml');
  const save = (name, dom) => zip.file(name, new XMLSerializer().serializeToString(dom));
  const styles = await read('xl/styles.xml');
  const find = (root, name) => root.getElementsByTagNameNS(ns, name)[0];
  const append = (list, node) => {
    const index = list.children.length;
    list.appendChild(node);
    list.setAttribute('count', String(index + 1));
    return index;
  };
  const child = (root, name, attrs = {}) => {
    const node = styles.createElementNS(ns, name);
    for (const [key, val] of Object.entries(attrs)) node.setAttribute(key, String(val));
    root.appendChild(node);
    return node;
  };
  const border = styles.createElementNS(ns, 'border');
  for (const side of ['left', 'right', 'top', 'bottom'])
    child(child(border, side, { style: 'thin' }), 'color', { rgb: 'FFD6D8DC' });
  child(border, 'diagonal');
  const borderId = append(find(styles, 'borders'), border);
  const xfs = find(styles, 'cellXfs'),
    known = new Map();
  function styled(base, numeric) {
    const key = base + '-' + numeric;
    if (!known.has(key)) {
      const xf = xfs.children[base].cloneNode(true);
      xf.setAttribute('applyBorder', '1');
      xf.setAttribute('borderId', String(borderId));
      xf.setAttribute('applyAlignment', '1');
      find(xf, 'alignment')?.remove();
      child(xf, 'alignment', { horizontal: numeric ? 'right' : 'left', vertical: 'center', wrapText: '1' });
      known.set(key, append(xfs, xf));
    }
    return known.get(key);
  }
  for (let i = 0; i < sheets.length; i++) {
    const name = 'xl/worksheets/sheet' + (i + 1) + '.xml';
    const doc = await read(name);
    for (const c of Array.from(doc.getElementsByTagNameNS(ns, 'c'))) {
      const t = c.getAttribute('t') || 'n';
      c.setAttribute('s', String(styled(Number(c.getAttribute('s') || 0), t === 'n')));
    }
    save(name, doc);
  }
  save('xl/styles.xml', styles);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
