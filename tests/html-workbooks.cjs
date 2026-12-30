// node tests/html-workbooks.cjs http://127.0.0.1:4173/ msedge
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const base = process.argv[2] || 'http://127.0.0.1:4173/';

(async () => {
  const browser = await chromium.launch({ channel: process.argv[3] || 'chrome' });
  try {
    const page = await browser.newPage({ serviceWorkers: 'block' });
    const requests = [];
    await page.route('**/roster-probe-*', route => {
      requests.push(route.request().url());
      return route.abort();
    });
    await page.goto(base + '?dev&lang=ko');
    await page.waitForFunction(() => window.PS?.go);
    const results = await page.evaluate(async () => {
      const { toHtml } = await import('./js/tools/doc-to-pdf.js');
      const { readRosterRows } = await import('./js/tools/_mail-data.js');
      const check = async html => {
        const file = new File([html], '명단.xls');
        const print = (await toHtml(file)).html;
        const roster = await readRosterRows(file);
        return {
          print,
          headers: [...roster.headers.keys()],
          rows: roster.rows.map(row => [...row.values.values()]),
        };
      };
      const records = (label, value) => `<tr><td>${label}</td>${'<td>SECRET</td>'.repeat(6)}<td>${value}</td></tr>`;
      const mixed = await check(`<html><head><style>
        @import url('/roster-probe-style');
        tr.skip, .private { display: none !important }
        col.zero { width: 0pt }
      </style></head><body><table>
        <colgroup><col><col hidden><col style="display: none" span=2><col width=0><col class=zero></colgroup>
        <colgroup class=private span=1></colgroup><colgroup><col></colgroup>
        <tr hidden><td>SECRET</td></tr>
        ${records('이름', '학교')}
        <tr></tr>
        <tr style="display:none"><td>SECRET<img src="/roster-probe-image"></td></tr>
        <tr class="extra skip"><td>SECRET</td></tr>
        <tr height=0><td>SECRET</td></tr>
        <tr style="height:0pt"><td>SECRET</td></tr>
        <tr hidden><td>SECRET</td></tr>
        ${records('홍길동', '서울')}
      </table></body></html>`);
      const plain = await check('<table><tr><td>이름</td></tr><tr><td>김철수</td></tr></table>');
      const cells = await check('<table><tr><th>이름</th><th style="display:none">SECRET</th><th>부서</th></tr>'
        + '<tr><td>김철수</td><td hidden data-v="SECRET">SECRET</td><td>교육</td></tr></table>');
      return { mixed, plain, cells };
    });
    assert.doesNotMatch(results.mixed.print, /SECRET/);
    assert.match(results.mixed.print, /이름.*학교.*홍길동.*서울/s);
    assert.deepEqual(results.mixed.headers, ['이름', '학교']);
    assert.deepEqual(results.mixed.rows, [['홍길동', '서울']]);
    assert.deepEqual(results.plain.rows, [['김철수']]);
    assert.match(results.plain.print, /김철수/);
    assert.doesNotMatch(results.cells.print, /SECRET/);
    assert.deepEqual(results.cells.headers, ['이름', '부서']);
    assert.deepEqual(results.cells.rows, [['김철수', '교육']]);
    assert.deepEqual(requests, []);
    console.log('HTML .xls hidden rows and columns excluded in print and rosters, no resource requests.');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
