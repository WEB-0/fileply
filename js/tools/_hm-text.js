// A run boundary can be just a font change. A control, tab, line break, table
// cell or paragraph boundary must never turn two unrelated words into a match.
export function textGroups(section) {
  const groups = [];
  for (const p of section.getElementsByTagNameNS('*', 'p')) {
    let group;
    for (const run of p.children) {
      if (run.localName !== 'run') { group = null; continue; }
      for (const field of run.children) {
        if (field.localName !== 't') { group = null; continue; }
        for (const node of field.childNodes) {
          if (node.nodeType !== 3 && node.nodeType !== 4) { group = null; continue; }
          if (!node.data.length) continue;
          if (!group) groups.push(group = []);
          group.push(node);
        }
      }
    }
  }
  return groups;
}

// Return edit ranges in UTF-16 offsets on the original, concatenated text.
// Insert at the first matched character, leaving the other runs' styles alone.
// The new text is never parsed as XML or searched again for another match.
export function replaceText(section, editsFor) {
  let count = 0;
  const changed = new Set();
  for (const group of textGroups(section)) {
    const original = group.map(n => n.data).join('');
    const edits = editsFor(original);
    if (!edits?.length) continue;
    let last = 0;
    for (const { start, end, value } of edits) {
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < last ||
          end <= start || end > original.length || typeof value !== 'string' ||
          /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff\ud800-\udfff]/u.test(value))
        throw new Error('Invalid HWPX text edit');
      last = end;
    }
    count += edits.length;
    let offset = 0, i = 0;
    for (const node of group) {
      const limit = offset + node.data.length;
      let keepFrom = offset, result = '';
      while (i < edits.length && edits[i].start < limit) {
        const edit = edits[i];
        if (edit.start >= offset) result += original.slice(keepFrom, edit.start) + edit.value;
        keepFrom = Math.min(limit, edit.end);
        if (edit.end > limit) break;
        i++;
      }
      if (keepFrom !== offset) {
        const p = node.parentElement.parentElement.parentElement;
        changed.add(p);
        node.replaceWith(node.ownerDocument.createTextNode(result + original.slice(keepFrom, limit)));
      }
      offset = limit;
      if (i === edits.length) break;
    }
  }
  for (const p of changed) {
    for (const line of Array.from(p.children)) if (line.localName === 'linesegarray') line.remove();
  }
  return count;
}

// Old previews can leak the original values even when the body was updated.
// Keep package paths valid for readers that expect these optional entries.
export function clearPreview(zip) {
  for (const path of Object.keys(zip.files)) {
    if (/^Preview\/PrvText\.txt$/i.test(path)) zip.file(path, new Uint8Array([255,254]), { createFolders:false });
    else if (/^Preview\/PrvImage\.png$/i.test(path)) {
      zip.file(path, 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        { base64:true, createFolders:false });
    } else if (/^Preview\//i.test(path) && !zip.files[path].dir) zip.remove(path);
  }
}
