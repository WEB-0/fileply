import { gifPixelBudget } from './gif-encoder.js';
import { encodeFrames } from './gif-export.js';

// Sample the half-open range [start,end). Rounding frame boundaries rather than
// each frame delay keeps the loop length accurate to GIF's hundredth of a second.
export function videoPlan({start,end,duration,sourceWidth,sourceHeight,size,fps}) {
  const ticks = Math.round((end-start)*100);
  if (![start,end,duration].every(Number.isFinite) || start<0 || end>duration || ticks<4)
    return {error:'range'};
  const scale = size / Math.max(sourceWidth,sourceHeight);
  const width = Math.max(1,Math.round(sourceWidth*scale));
  const height = Math.max(1,Math.round(sourceHeight*scale));
  const count = Math.max(2,Math.round(ticks*fps/100));
  const limit = Math.min(400,Math.floor(gifPixelBudget/(width*height)));
  if (count>limit) return {error:'limit',maxSeconds:Math.floor(100*limit/fps)/100};
  const boundary = i=>Math.round(i*ticks/count);
  const delays = Array.from({length:count},(_,i)=>boundary(i+1)-boundary(i));
  return {width,height,delays,seconds:ticks/100,time:i=>start+(end-start)*i/count};
}

// Media events may arrive in either order after a seek. Read only a decoded
// frame, and detach every listener on cancellation, replacement or decode error.
function waitFor(media,signal,ready,begin) {
  signal.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const cleanup = new AbortController();
    const opts = {signal:cleanup.signal};
    const timeout = setTimeout(()=>finish(Error('Video timeout')),20000);
    function finish(error) {
      clearTimeout(timeout);
      cleanup.abort();
      if (error) reject(error);
      else resolve();
    }
    function check() {
      if (media.error) finish(media.error);
      else if (ready()) finish();
    }
    for (const type of ['loadedmetadata','durationchange','loadeddata','canplay','seeked','error'])
      media.addEventListener(type,check,opts);
    signal.addEventListener('abort',()=>finish(signal.reason),opts);
    try { begin(); check(); } catch (e) { finish(e); }
  });
}

export async function seekFrame(media,time,signal) {
  await waitFor(media,signal,()=>!media.seeking && media.readyState>=2,()=>{
    if (media.currentTime!==time || media.seeking) media.currentTime=time;
  });
}

export async function loadVideo(media,url,signal) {
  await waitFor(media,signal,()=>media.readyState>=1,()=>{media.src=url;});
  if (!media.videoWidth || !media.videoHeight) throw Error('Missing video');
  // Browser screen recordings may omit the WebM duration. Seek beyond the
  // recording once to let the decoder discover the actual end.
  if (!Number.isFinite(media.duration)) {
    await waitFor(media,signal,()=>Number.isFinite(media.duration) && !media.seeking,()=>{
      media.currentTime=1e9;
    });
  }
  if (!(media.duration>0)) throw Error('Empty video');
  await seekFrame(media,0,signal);
}

export function releaseVideo(media) {
  media.pause();
  media.removeAttribute('src');
  media.load();
}

// Decode on a private paused element. Neither scrubbing nor the preview's
// playback clock can change which frames go into the file.
export async function withDecoder(url,signal,run) {
  const decoder=document.createElement('video');
  decoder.preload='auto';
  decoder.muted=decoder.playsInline=true;
  try {
    await loadVideo(decoder,url,signal);
    return await run(decoder);
  } finally { releaseVideo(decoder); }
}

export function videoGif(url,plan,signal,progress) {
  const {width,height,delays,time}=plan;
  return withDecoder(url,signal,media=>encodeFrames({
    width,height,delays,progress,signal,
    async draw(ctx,i) {
      await seekFrame(media,time(i),signal);
      signal.throwIfAborted();
      ctx.fillStyle='#fff';
      ctx.fillRect(0,0,width,height);
      ctx.imageSmoothingQuality='high';
      ctx.drawImage(media,0,0,width,height);
    },
  }));
}
