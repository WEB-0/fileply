// Classify possible patterns without returning the matched identifiers.
export function nameSignals(name) {
  const text = name.normalize('NFKC').slice(0, 1024);
  const flags = [];
  if (/(^|\D)(?:0(?:1[016789]|2|[3-6]\d|70)|\+82[- .]?1[016789])[-_. ]?\d{3,4}[-_. ]?\d{4}(?!\d)/.test(text)) flags.push('phone');
  if (/(^|\D)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])[-_ ]?[1-8]\d{6}(?!\d)/.test(text)) flags.push('id');
  if (/[\w.+-]+@[\w.-]+\.[a-z]{2,}/i.test(text)) flags.push('email');
  return flags;
}

export function imageType(bytes) {
  const at = (offset, s) => [...s].every((ch,i) => bytes[offset+i] === ch.charCodeAt(0));
  if (at(0, '\xff\xd8\xff')) return 'jpg';
  if (at(0, '\x89PNG\r\n\x1a\n')) return 'png';
  if (at(0, 'RIFF') && at(8, 'WEBP')) return 'webp';
  return '';
}
