// Photos as slides. Each one is whole, in the middle of a wide slide, and can still be moved or resized.
import { uiText } from '../lang.js';
import { baseName, MIME, tick } from '../core/files.js';
import { fileToCanvas, hasAlpha } from '../core/image.js';
import { lib } from '../core/libs.js';

const WIDTH = 13.333, HEIGHT = 7.5;   // inches, 16:9

export default {
  async run({ files, opts, progress, ctx }) {
    const PptxGenJS = await lib.pptx();
    const pptx = new PptxGenJS();
    pptx.defineLayout({ name: 'WIDE', width: WIDTH, height: HEIGHT });
    pptx.layout = 'WIDE';
    // What the photos were called is seen in the name of the file, and not left inside it.
    pptx.title = uiText('사진');
    for (const [i, file] of files.entries()) {
      progress(i / files.length, uiText`${i + 1} / ${files.length}장 넣는 중`);
      const c = await fileToCanvas(file, { maxSide: opts.max, task: ctx });
      const scale = Math.min(WIDTH / c.width, HEIGHT / c.height), w = c.width * scale, h = c.height * scale;
      const data = hasAlpha(c) ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.9);
      pptx.addSlide().addImage({ data, x: (WIDTH - w) / 2, y: (HEIGHT - h) / 2, w, h, altText: uiText`사진 ${i + 1}` });
      c.width = c.height = 0;
      await tick();
    }
    progress(1, uiText('저장 중'));
    const blob = await pptx.write({ outputType: 'blob' });
    return { name: baseName(files[0].name) + '.pptx', blob: new Blob([blob], { type: MIME.pptx }) };
  },
};
