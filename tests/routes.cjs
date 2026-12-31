const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4173/';
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage();
    await p.goto(base + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);
    let workers = 0;
    p.on('worker', (w) => {
      if (w.url().includes('_batch-worker')) workers++;
    });
    const result = await p.evaluate(async () => {
      const { createJob, routes, runJobs } = await import('./js/tools/_batch.js');
      const jpg = await PS.sample.image(170, 80, { name: 'one.jpg' });
      const pdf = await PS.sample.pdf(2);
      const jobs = [jpg, jpg, pdf, jpg].map((file, i) => ({
        ...createJob(file),
        target: ['png', 'webp', 'bmp', 'pptx'][i],
      }));
      const run = () => runJobs(jobs, { dpi: 100, parallel: true, stopped: () => false, update() {} });
      await run();
      if (jobs.some((j) => j.error)) throw Error(jobs.map((j) => j.error).join(','));
      await run();
      const { lib } = await import('./js/core/libs.js');
      const zip = await (await lib.jszip()).loadAsync(jobs[3].outputs[0].blob);
      return [
        routes(jpg).get('pptx'),
        routes(pdf).get('pptx'),
        routes(pdf).get('bmp'),
        jobs.map((j) => j.outputs.length),
        !!zip.file('ppt/slides/slide1.xml'),
        jobs.slice(0, 2).map((j) => j.outputs[0].blob.type),
        await jobs[2].outputs[0].blob.slice(0, 2).text(),
      ];
    });
    assert.deepEqual(result, [
      ['pptx'],
      ['pptx'],
      ['png', 'bmp'],
      [1, 1, 2, 1],
      true,
      ['image/png', 'image/webp'],
      'BM',
    ]);
    assert.equal(workers, 2);
    console.log('Two image workers, direct and intermediate paths, multi-page output and retry passed.');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
