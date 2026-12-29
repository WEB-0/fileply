import { gifPixelBudget } from './gif-encoder.js';

// Both the player and the encoder use the same schedule, in hundredths of a second.
export function imageSequence(sources, {ratio, size, effect, duration}) {
  const first = sources[0]._orig || sources[0];
  const aspect = {original:first.width/first.height, square:1, wide:16/9, tall:9/16}[ratio];
  const width = Math.max(1,Math.round(size*Math.min(1,aspect)));
  const height = Math.max(1,Math.round(size*Math.min(1,1/aspect)));
  const period = Math.round(duration*100);
  const frames = [];
  let elapsed = 0;
  function add(index,delay,zoom=1,pan=0,mix=0) {
    frames.push({index,delay,start:elapsed,zoom,pan,mix});
    elapsed += delay;
  }
  if (sources.length === 1) {
    const steps = Math.round(duration*12);
    for (let i=0; i<steps; i++) {
      const phase = (1-Math.cos(2*Math.PI*i/steps))/2;
      const delay = Math.round(period*(i+1)/steps) - Math.round(period*i/steps);
      if (effect==='pan') add(0,delay,1.2,phase*2-1);
      else add(0,delay,1+phase*.18);
    }
  } else {
    // Hold each image as a single frame. Spend the remaining pixel budget on fades.
    const maxSteps = Math.floor(gifPixelBudget / (width*height*sources.length));
    const blends = effect==='fade' ? Math.min(5,maxSteps-1,Math.max(1,Math.floor(period/14))) : 0;
    const delay = Math.min(7,Math.floor(period*.5/(blends || 1)));
    for (let i=0; i<sources.length; i++) {
      add(i,period-blends*delay);
      for (let j=1; j<=blends; j++) add(i,delay,1,0,j/(blends+1));
    }
  }
  return {width,height,frames,total:elapsed};
}

// Keep the matte in each slide so transparent images also dissolve to the
// correct background. The scratch canvas is reused throughout the loop.
export function imagePainter(sources, {width,height,frames}, {background,fit}) {
  let scratch;
  function slide(ctx, source, zoom, pan) {
    ctx.fillStyle = background;
    ctx.fillRect(0,0,width,height);
    const scale = (fit==='cover' ? Math.max : Math.min)(width/source.width,height/source.height);
    const w = source.width*scale*zoom, h = source.height*scale*zoom;
    const travel = Math.min(width*.09,w*(zoom-1)/zoom/2);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source,(width-w)/2+pan*travel,(height-h)/2,w,h);
  }
  return (ctx,i) => {
    const {index,zoom,pan,mix} = frames[i];
    slide(ctx,sources[index],zoom,pan);
    if (!mix) return;
    if (!scratch) {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      scratch = canvas.getContext('2d');
    }
    slide(scratch,sources[(index+1)%sources.length],1,0);
    ctx.globalAlpha = mix;
    ctx.drawImage(scratch.canvas,0,0);
    ctx.globalAlpha = 1;
  };
}
