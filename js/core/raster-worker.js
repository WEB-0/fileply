const base = 'https://cdn.jsdelivr.net/npm/@imagemagick/magick-wasm@0.0.47/dist/';
self.onmessage = async ({ data: { file, from, to, quality, animation, max } }) => {
  try {
    const { ImageMagick, initializeImageMagick, MagickReadSettings, ResourceLimits } = await import(
      base + 'index.js'
    );
    await initializeImageMagick(new URL(base + 'x86/magick.wasm'));
    ResourceLimits.width = 24000n;
    ResourceLimits.height = 24000n;
    ResourceLimits.memory = 384n * 1024n * 1024n;
    ResourceLimits.disk = 0n;
    const settings = new MagickReadSettings();
    settings.format = from.toUpperCase();
    settings.frameCount = 1;
    const input = new Uint8Array(await file.arrayBuffer());
    if (animation) {
      const result = ImageMagick.readCollection(input, from.toUpperCase(), (frames) => {
        const count = frames.length;
        if (!count || count * frames[0].width * frames[0].height > 45000000) throw Error();
        frames.coalesce();
        for (const frame of frames) {
          const scale = max ? max / Math.max(frame.width, frame.height) : 1;
          if (scale < 1)
            frame.resize(
              Math.max(1, Math.round(frame.width * scale)),
              Math.max(1, Math.round(frame.height * scale)),
            );
          frame.quality = quality || 90;
        }
        return { count, bytes: frames.write(to.toUpperCase(), (b) => b.slice()) };
      });
      self.postMessage(result, [result.bytes.buffer]);
      return;
    }
    const bytes = ImageMagick.read(input, settings, (im) => {
      if (im.width * im.height > 60000000) throw Error();
      im.autoOrient();
      im.strip();
      if (to !== 'png') im.quality = quality;
      // A photo without see-through parts takes a quarter less space, and older programs can open it.
      if (im.hasAlpha && im.isOpaque) im.hasAlpha = false;
      // The usual levels make files about a tenth smaller, but a large photo would run into the time limit.
      if (to === 'avif') im.settings.setDefine('HEIC', 'speed', '8');
      if (to === 'jxl') im.settings.setDefine('JXL', 'effort', '4');
      return im.write(to.toUpperCase(), (b) => b.slice());
    });
    if (!bytes.length) throw Error();
    self.postMessage({ bytes }, [bytes.buffer]);
  } catch {
    self.postMessage({
      error: [
        '이미지를 처리하지 못했습니다. 파일 형식·크기와 인터넷 연결을 확인하세요.',
        'Could not process this image. Check its format, size and your connection.',
      ],
    });
  }
};
