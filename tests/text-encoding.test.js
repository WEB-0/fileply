import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeText, readWorkbook } from '../js/core/files.js';

test('text saved by Windows apps decodes as UTF-8, UTF-16 or CP949', () => {
  const utf16 = Buffer.from('\ufeff견적서', 'utf16le');
  for (const bytes of [
    Buffer.from('견적서'),
    Buffer.from('\ufeff견적서'),
    utf16,
    Buffer.from(utf16).swap16(),
    Buffer.from([0xb0, 0xdf, 0xc0, 0xfb, 0xbc, 0xad]),
  ]) assert.equal(decodeText(new Uint8Array(bytes)), '견적서');
  // Binary data must be reported instead of being compared as broken characters.
  assert.throws(() => decodeText(Uint8Array.of(0xff, 0x00, 0x80, 0xff), { fatal: true }), TypeError);
});

test('one cut character does not change the encoding of the whole file', () => {
  const name = Buffer.from('이름'), cp949 = Buffer.from([0xc0, 0xcc, 0xb8, 0xa7]);
  assert.equal(decodeText(new Uint8Array(Buffer.concat([name, Buffer.from([0xea, 0xb0]), Buffer.from('</td>'), name]))), '이름\ufffd</td>이름');
  assert.equal(decodeText(new Uint8Array(Buffer.concat([cp949, Buffer.from([0xb0]), Buffer.from('</td>'), cp949]))), '이름\ufffd</td>이름');
});

test('HTML workbook charset resolves ambiguous Korean bytes, with BOM taking precedence', () => {
  const read = bytes => readWorkbook({ read: value => value }, bytes);
  const cp949 = Buffer.from([0xc8, 0xab, 0xc3, 0xb6]); // 홍철 in CP949, also valid UTF-8
  for (const meta of [
    '<meta charset="euc-kr">',
    '<META http-equiv="Content-Type" content="text/html; charset=ks_c_5601-1987">',
    '<meta charset=CP949>',
  ]) {
    const head = '<html><head>' + meta + '</head><body><table><tr><td>';
    const tail = '</td></tr></table></body></html>';
    const html = Buffer.concat([Buffer.from(head), cp949, Buffer.from(tail)]);
    assert.equal(read(html), head + '홍철' + tail);
    assert.equal(read(Buffer.concat([Buffer.from('\ufeff'), html])), html.toString());
    assert.equal(read(Buffer.from('\ufeff' + head + '표' + tail, 'utf16le')), head + '표' + tail);
    assert.equal(read(Buffer.from(head + '표' + tail)), head + '표' + tail);
  }
  const sample = '<html><!--<meta charset=cp949>--><body><table><tr><td>ȫö</td></tr></table></body></html>';
  assert.equal(read(Buffer.from(sample)), sample);
});

test('web pages named .xls reach the spreadsheet reader as text, real workbooks as bytes', () => {
  const XLSX = { read: (data, options) => ({ data, ...options }) };
  const page = '<table><tr><td>이름</td></tr></table>';
  const cp949 = Buffer.concat([Buffer.from('\r\n\t<table><tr><td>'), Buffer.from([0xc0, 0xcc, 0xb8, 0xa7]), Buffer.from('</td></tr></table>')]);
  for (const bytes of [Buffer.from(page), Buffer.from('\ufeff' + page), Buffer.from('\ufeff' + page, 'utf16le'), cp949]) {
    assert.deepEqual(readWorkbook(XLSX, new Uint8Array(bytes), { sheetRows: 5 }), { data: page, sheetRows: 5, type: 'string' });
  }
  // xlsx (ZIP), xls (compound file) and tab-separated text stay as they are.
  for (const start of [[0x50, 0x4b, 3, 4], [0xd0, 0xcf, 0x11, 0xe0], [0x41, 0x09, 0xb0, 0xa1]]) {
    const bytes = Uint8Array.from(start);
    assert.deepEqual(readWorkbook(XLSX, bytes), { data: bytes, type: 'array' });
  }
});
