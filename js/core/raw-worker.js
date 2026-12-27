// This worker is created only for camera originals. Pin the decoder and
// terminate the worker after each image to reclaim its WASM memory.
// Baseline little-endian TIFF. LibRaw returns interleaved RGB samples in
// a Uint16Array. Keep the original 16 bits per component all the way to disk.
function tiff16(width, height, data) {
  const header = new Uint8Array(160);
  const v = new DataView(header.buffer);
  const short = (at, value) => v.setUint16(at, value, true);
  const long = (at, value) => v.setUint32(at, value, true);
  short(0, 0x4949);
  short(2, 42);
  long(4, 8);
  const tags = [
    [256, 4, 1, width],
    [257, 4, 1, height],
    [258, 3, 3, 148],
    [259, 3, 1, 1],
    [262, 3, 1, 2],
    [273, 4, 1, header.length],
    [274, 3, 1, 1],
    [277, 3, 1, 3],
    [278, 4, 1, height],
    [279, 4, 1, data.byteLength],
    [284, 3, 1, 1],
  ];
  short(8, tags.length);
  tags.forEach(([tag, type, count, value], i) => {
    const pos = 10 + 12 * i;
    short(pos, tag);
    short(pos + 2, type);
    long(pos + 4, count);
    long(pos + 8, value);
  });
  for (let i = 148; i < 154; i += 2) short(i, 16);
  return new Blob([header, data], { type: 'image/tiff' });
}

self.onmessage = async ({ data: { file, raw, highDepth, preview } }) => {
  try {
    const { default: init } = await import('https://cdn.jsdelivr.net/npm/libraw-wasm@1.6.0/dist/libraw.js');
    const { LibRaw } = await init();
    const decoder = new LibRaw();
    const ev = Math.max(-3, Math.min(3, Number(raw?.ev) || 0));
    const auto = raw?.wb === 'auto';
    decoder.open(new Uint8Array(await file.arrayBuffer()), {
      useCameraWb: !auto,
      useAutoWb: auto,
      outputBps: highDepth ? 16 : 8,
      halfSize: !!preview || !!raw?.half,
      outputColor: 1,
      bright: 2 ** ev,
      highlight: 2,
    });
    const meta = decoder.metadata(false);
    const area = (meta.raw_width || meta.width) * (meta.raw_height || meta.height);
    if (area > 160000000 || (!preview && !raw?.half && area > 65000000)) throw Error();
    const { width, height, colors, bits, data } = decoder.imageData();
    if (highDepth) {
      if (
        !width ||
        !height ||
        width * height > 60000000 ||
        bits !== 16 ||
        colors !== 3 ||
        !(data instanceof Uint16Array) ||
        data.length !== width * height * 3
      )
        throw Error();
      self.postMessage({ width, height, blob: tiff16(width, height, data) });
      return;
    }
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
    const orig = preview && !raw?.half ? { width: width * 2, height: height * 2 } : { width, height };
    self.postMessage({ width, height, pixels, orig, large: area > 65000000 }, [pixels.buffer]);
  } catch {
    self.postMessage({
      error: [
        'RAW를 열 수 없어요. 카메라 형식과 연결 상태를 확인하거나 해상도를 줄여 주세요.',
        'RAW decoding failed. Check connectivity, camera support or try half size.',
      ],
    });
  }
};
