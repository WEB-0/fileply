import { checkGifSize, createGif } from './gif-encoder.js';

export const fps = 12;

// Render a single cycle at exact sample times, independent of playback and device speed.
export async function renderGif({size,seconds,background,draw,progress,signal}) {
  signal.throwIfAborted();
  const count = seconds * fps;
  if (!Number.isInteger(count) || count < 1 || count > 8*fps ||
      !Number.isInteger(size) || size < 1 || size > 512) throw RangeError('GIF dimensions or duration');
  // Centiseconds in GIF are integers. Round boundaries so the total stays exact.
  const boundary = i => Math.round(i*100/fps);
  const delays = Array.from({length:count}, (_,i) => boundary(i+1) - boundary(i));
  return encodeFrames({width:size,height:size,delays,progress,signal,draw(ctx,index) {
    const view = draw(index/fps);
    ctx.fillStyle = background;
    ctx.fillRect(0,0,size,size);
    ctx.drawImage(view,0,0,size,size);
  }});
}

// The Mac app serves signed modules over a custom WKWebView scheme. It can
// load page modules even when WebKit cannot start a worker at the same URL.
function gifWorker() {
  if (globalThis.location?.protocol === 'fileply:' || typeof Worker !== 'function') return null;
  try { return new Worker(new URL('./gif-worker.js',import.meta.url),{type:'module'}); }
  catch { return null; }
}

// Send one frame at a time so large image sequences never queue uncompressed bitmaps.
export async function encodeFrames({width,height,delays,draw,progress,signal}) {
  signal.throwIfAborted();
  if (!Array.isArray(delays)) throw RangeError('GIF delays');
  const count = delays.length;
  checkGifSize(width,height,count);
  for (const delay of delays)
    if (!Number.isInteger(delay) || delay < 1 || delay > 65535) throw RangeError('GIF delay');
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d',{willReadFrequently:true,alpha:false});
  const worker = gifWorker();
  const local = worker ? null : createGif(width,height);
  let onAbort, timer;
  try {
    return await new Promise((resolve,reject) => {
      let frame = 0, stopped = false;
      function fail(error) {
        stopped = true;
        reject(error);
      }
      onAbort = () => fail(signal.reason);
      signal.addEventListener('abort',onAbort,{once:true});
      async function next() {
        if (stopped) return;
        // A video seek can settle after cancellation or a worker startup error.
        await draw(ctx,frame);
        if (stopped) return;
        const pixels = ctx.getImageData(0,0,width,height).data;
        const delay = delays[frame++];
        if (worker) {
          worker.postMessage({pixels,delay,width,height,last:frame===count},[pixels.buffer]);
        } else {
          local.addFrame(pixels,delay);
          complete(frame===count ? local.finish() : null);
        }
      }
      function complete(data) {
        if (stopped) return;
        try {
          progress?.(frame,count);
          if (data) resolve(data);
          else if (worker) next().catch(fail);
          // Yield between in-page frames so paint and cancellation can run.
          else timer = setTimeout(() => next().catch(fail),0);
        } catch (e) { fail(e); }
      }
      if (worker) {
        worker.onerror = worker.onmessageerror = fail;
        worker.onmessage = ({data}) => complete(data);
      }
      next().catch(fail);
    });
  } finally {
    clearTimeout(timer);
    if (worker) {
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      worker.terminate();
    }
    signal.removeEventListener('abort',onAbort);
  }
}
