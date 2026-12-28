// No URL, metadata or file name comes from the image. The model is read from
// the signed application bundle or the same origin as the web workspace.
const vendor = new URL('../../vendor/photo-ai/', import.meta.url);
const models = {
  cutout: {name:'u2netp', bytes:4574861, hash:'309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8'},
  enhance: {name:'sr', bytes:240078, hash:'85f36ff88cc504a24af5e0602148bc56a8aa09a58eca8c0da2756f3e8186035e'},
};
const edge = 224, border = 8, stride = edge - 2 * border;
const pause = () => new Promise(resolve => setTimeout(resolve, 0));

async function openModel(mode) {
  const ort = await import('../../vendor/photo-ai/ort.wasm.min.mjs');
  ort.env.logLevel = 'error';
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = vendor.href;
  // Old desktop clients accept JSON assets, not .onnx paths.
  const expected = models[mode];
  const response = await fetch(new URL(expected.name+'.json', vendor), {credentials:'omit',referrerPolicy:'no-referrer'});
  if (!response.ok) throw Error('Model unavailable');
  const {base64, sha256} = await response.json();
  if (sha256 !== expected.hash || base64.length !== Math.ceil(expected.bytes/3)*4) throw Error('Unexpected model');
  const raw = atob(base64);
  if (raw.length !== expected.bytes) throw Error('Unexpected model size');
  const data = new Uint8Array(raw.length);
  for (let i=0;i<data.length;i++) data[i] = raw.charCodeAt(i);
  if (globalThis.crypto?.subtle) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
    if (Array.from(digest, b => b.toString(16).padStart(2,'0')).join('') !== sha256)
      throw Error('Invalid model data');
  }
  const session = await ort.InferenceSession.create(data, { executionProviders: ['wasm'], logSeverityLevel: 3 });
  return {
    async predict(input, shape) {
      const tensor = new ort.Tensor('float32', input, shape);
      const name = session.outputNames[0];
      const outputs = await session.run({ [session.inputNames[0]]: tensor }, [name]);
      return outputs[name].data;
    },
    release: () => session.release(),
  };
}

async function segment(model, pixels) {
  const n = 320 * 320;
  const rgb = new Float32Array(n * 3);
  let max = 1, contrast = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    max = Math.max(max, pixels[i], pixels[i+1], pixels[i+2]);
    contrast = Math.max(contrast, Math.abs(pixels[i]-pixels[0]), Math.abs(pixels[i+1]-pixels[1]), Math.abs(pixels[i+2]-pixels[2]));
  }
  if (contrast < 5) throw Error('No subject');
  for (let j = 0, i = 0; j < n; j++, i += 4) {
    rgb[j] = (pixels[i] / max - 0.485) / 0.229;
    rgb[n+j] = (pixels[i+1] / max - 0.456) / 0.224;
    rgb[2*n+j] = (pixels[i+2] / max - 0.406) / 0.225;
  }
  const mask = await model.predict(rgb, [1,3,320,320]);
  if (mask.length !== n) throw Error('Invalid matte');
  let min = 1, high = 0;
  for (const x of mask) { min = Math.min(min, x); high = Math.max(high, x); }
  if (!(high - min > 0.05)) throw Error('No subject');
  return Uint8ClampedArray.from(mask, x => 255 * (x - min) / (high - min));
}

// A halo larger than the receptive field keeps seams out of the final image.
// Only luminance goes through the sub-pixel CNN. The caller scales chroma and
// alpha once, independently of tile boundaries.
async function upscale(model, {pixels, width:w, height:h}, progress, cancelled) {
  const out = new Uint8ClampedArray(w * h * 9);
  const tile = new Float32Array(edge ** 2);
  let completed = 0;
  const count = Math.ceil(w / stride) * Math.ceil(h / stride);
  for (let y = 0; y < h; y += stride) for (let x = 0; x < w; x += stride) {
    if (cancelled()) throw new DOMException('Stopped','AbortError');
    for (let sy = 0; sy < edge; sy++) {
      const row = w * Math.max(0, Math.min(h-1, y + sy - border));
      for (let sx = 0; sx < edge; sx++) {
        const i = 4 * (row + Math.max(0, Math.min(w-1, x + sx - border)));
        tile[sy*edge + sx] = (0.299*pixels[i] + 0.587*pixels[i+1] + 0.114*pixels[i+2]) / 255;
      }
    }
    const result = await model.predict(tile, [1,1,edge,edge]);
    if (result.length !== edge * edge * 9) throw Error('Invalid SR tile');
    const rows = Math.min(h-y, stride) * 3, cols = Math.min(w-x, stride) * 3;
    for (let j = 0; j < rows; j++) {
      const dst = (3*y+j) * (3*w) + 3*x;
      const src = (3*border+j) * (3*edge) + 3*border;
      for (let i = 0; i < cols; i++) out[dst+i] = result[src+i] * 255;
    }
    progress(++completed / count);
    if (completed < count) await pause();
  }
  return out;
}

export async function infer(input, progress, cancelled = () => false) {
  const model = await openModel(input.mode);
  try {
    if (cancelled()) throw new DOMException('Stopped', 'AbortError');
    progress(0);
    return input.mode === 'cutout' ? await segment(model, input.pixels) : await upscale(model, input, progress, cancelled);
  } finally {
    await model.release();
  }
}
