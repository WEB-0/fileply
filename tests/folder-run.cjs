const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:4173/';
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage();
    await p.goto(base + '?dev&lang=ko');
    await p.waitForFunction(() => window.PS);

    const result = await p.evaluate(async () => {
      const { lib } = await import('./js/core/libs.js');
      const { scan, distinctDirectories } = await import('./js/tools/_folder-jobs.js');
      const { plan, default: workflow } = await import('./js/tools/workflow.js');
      const { safeSettings } = await import('./js/core/presets.js');
      const { optionsForm } = await import('./js/core/ui.js');
      const root = await navigator.storage.getDirectory(),
        create = { create: true };
      const src = await root.getDirectoryHandle('in', create),
        dest = await root.getDirectoryHandle('out', create);
      const add = async (name, size) => {
        const h = await src.getFileHandle(name, create);
        const w = await h.createWritable();
        await w.write(await PS.sample.image(size, 90, { name }));
        await w.close();
      };
      await add('first.jpg', 160);
      await add('second.jpg', 120);
      const args = {
        src,
        dest,
        settings: { groups: { image: ['png'] } },
        group: () => 'image',
        seen: new Map(),
        stop: () => false,
        progress() {},
      };
      const a = await scan(args),
        b = await scan(args);
      await add('second.jpg', 500);
      const c = await scan(args);
      const widths = [];
      for await (const dir of dest.values())
        for await (const entry of dir.values()) {
          const bitmap = await createImageBitmap(await entry.getFile());
          widths.push(bitmap.width);
          bitmap.close();
        }
      const form = optionsForm(workflow.options, {});
      form.el.querySelector('.task-order>div:nth-child(3) button').click();
      const saved = safeSettings(workflow.options, form.values);
      const pdf = await PS.sample.pdf(4);
      const cfg = { ...saved, number: true, per: 2, compress: false, format: 'pdf' };
      const ids = plan([pdf], cfg).map((s) => s.id);
      const [out] = await PS.run('workflow', [pdf], cfg);
      const input = await (await lib.pdflib()).PDFDocument.load(await out.blob.arrayBuffer());
      return [
        a.done,
        b.done,
        c.done,
        widths.sort((a, b) => a - b),
        await distinctDirectories(src, dest),
        await distinctDirectories(root, dest),
        saved.order,
        ids,
        input.getPageCount(),
        safeSettings(workflow.options, { order: 'gggg' }).order === undefined,
      ];
    });
    console.log(result);
    assert.deepEqual(result, [
      2,
      0,
      1,
      [120, 160, 500],
      true,
      false,
      'gpnc',
      ['page-numbers', 'nup'],
      2,
      true,
    ]);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
