// This worker is created only for camera originals. Pin the decoder and
// terminate the worker after each image to reclaim its WASM memory.
self.onmessage = async ({ data: { file, raw } }) => {
  try {
    const { default: init } = await import('https://cdn.jsdelivr.net/npm/libraw-wasm@1.6.0/dist/libraw.js');
    const { LibRaw } = await init();
    const decoder = new LibRaw();
    const ev = Math.max(-3, Math.min(3, Number(raw?.ev) || 0));
    const auto = raw?.wb === 'auto';
    decoder.open(new Uint8Array(await file.arrayBuffer()), {
      useCameraWb: !auto,
      useAutoWb: auto,
      outputBps: 8,
      outputColor: 1,
      bright: 2 ** ev,
      highlight: 2,
    });
    const meta = decoder.metadata(false);
    if ((meta.raw_width || meta.width) * (meta.raw_height || meta.height) > 65000000) throw Error();
    const { width, height, colors, bits, data } = decoder.imageData();
    if (
      !width ||
      !height ||
      bits !== 8 ||
      ![1, 3, 4].includes(colors) ||
      data.length !== width * height * colors ||
      width * height > 60000000
    )
      throw Error();
    const pixels = new Uint8ClampedArray(width * height * 4);
    for (let i = 0, j = 0; i < data.length; i += colors) {
      pixels[j++] = data[i];
      pixels[j++] = data[i + (colors === 1 ? 0 : 1)];
      pixels[j++] = data[i + (colors === 1 ? 0 : 2)];
      pixels[j++] = 255;
    }
    self.postMessage({ width, height, pixels }, [pixels.buffer]);
  } catch {
    self.postMessage({
      error: [
        'RAW를 열 수 없어요. 인터넷 연결과 카메라 형식, 사진 크기(최대 6천만 화소)를 확인하세요.',
        'RAW decoding failed. Check connectivity, camera support and dimensions (up to 60 MP).',
      ],
    });
  }
};
