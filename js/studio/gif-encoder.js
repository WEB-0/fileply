// Opaque GIF89a frames. Keep only the current frame and compressed output.
function quantizer(pixelCount) {
  // 5:8:5 histogram. Preserve all 256 gray levels, including dark materials.
  const bins = 1 << 18;
  const count = new Uint32Array(bins);
  const red = new Uint32Array(bins), green = new Uint32Array(bins), blue = new Uint32Array(bins);
  const lookup = new Uint8Array(bins), pixels = new Uint8Array(pixelCount);
  const keys = new Uint32Array(Math.min(bins, pixels.length));
  const key = (r,g,b) => ((r & 248) << 10) | (g << 5) | (b >> 3);

  // Bisect the channel with the largest weighted squared error at its mean.
  // On each pass, spend the next palette entry where it helps the most.
  function box(start,end) {
    let n = 0, r = 0, g = 0, b = 0, rr = 0, gg = 0, bb = 0;
    for (let i = start; i < end; i++) {
      const k = keys[i], w = count[k], x = red[k], y = green[k], z = blue[k];
      n += w;
      r += w*x; g += w*y; b += w*z;
      rr += w*x*x; gg += w*y*y; bb += w*z*z;
    }
    rr = (rr - r*r/n)*.30;
    gg = (gg - g*g/n)*.52;
    bb = (bb - b*b/n)*.18;
    const error = end-start === 1 ? 0 : Math.max(rr,gg,bb);
    const axis = error === rr ? red : error === gg ? green : blue;
    const split = (axis === red ? r : axis === green ? g : b)/n;
    return {start,end,error,axis,split,r:Math.round(r/n),g:Math.round(g/n),b:Math.round(b/n)};
  }

  return rgba => {
    let used = 0;
    for (let i = 0; i < rgba.length; i += 4) {
      const r = rgba[i], g = rgba[i+1], b = rgba[i+2], k = key(r,g,b);
      if (!count[k]++) keys[used++] = k;
      red[k] += r; green[k] += g; blue[k] += b;
    }
    for (let i = 0; i < used; i++) {
      const k = keys[i], w = count[k];
      red[k] = Math.round(red[k]/w);
      green[k] = Math.round(green[k]/w);
      blue[k] = Math.round(blue[k]/w);
    }
    const boxes = [box(0,used)];
    while (boxes.length < 256) {
      let best = 0;
      for (let i = 1; i < boxes.length; i++) if (boxes[i].error > boxes[best].error) best = i;
      const {start,end,error,axis,split} = boxes[best];
      if (!error) break;
      let mid = start;
      for (let i = start; i < end; i++) {
        const k = keys[i];
        if (axis[k] >= split) continue;
        keys[i] = keys[mid];
        keys[mid++] = k;
      }
      boxes[best] = box(start,mid);
      boxes.push(box(mid,end));
    }
    const depth = Math.max(1, Math.ceil(Math.log2(boxes.length)));
    const palette = new Uint8Array(3 << depth);
    boxes.forEach(({start,end,r,g,b},i) => {
      palette.set([r,g,b],3*i);
      for (let j = start; j < end; j++) {
        const k = keys[j];
        lookup[k] = i;
        count[k] = red[k] = green[k] = blue[k] = 0;
      }
    });
    for (let i = 0, j = 0; i < rgba.length; i += 4)
      pixels[j++] = lookup[key(rgba[i],rgba[i+1],rgba[i+2])];
    return {depth,palette,pixels};
  };
}

function lzw(pixels, depth) {
  const min = Math.max(2,depth), clear = 1 << min, end = clear + 1;
  const dict = new Uint32Array(8192);
  // GIF packs variable-width codes LSB first, in blocks of at most 255 bytes.
  const data = new Uint8Array(2*pixels.length + 32);
  data[0] = min;
  let block = 1, pos = 2, bits = 0, buffer = 0, width = min+1, next = end+1;
  function write(code) {
    buffer |= code << bits;
    bits += width;
    while (bits >= 8) {
      data[pos++] = buffer & 255;
      buffer >>>= 8;
      bits -= 8;
      if (++data[block] === 255) block = pos++;
    }
    // The decoder learns a new prefix one code later than the encoder.
    if (next === 1 << width && width < 12) width++;
  }
  write(clear);
  let prefix = pixels[0];
  for (let i = 1; i < pixels.length; i++) {
    const c = pixels[i], key = (prefix << 8) | c;
    let slot = Math.imul(key,0x9e3779b1) >>> 19;
    while (dict[slot] && (dict[slot] >>> 12) !== key) slot = (slot+1) & 8191;
    if (dict[slot]) {
      prefix = dict[slot] & 4095;
      continue;
    }
    write(prefix);
    if (next < 4096) dict[slot] = (key << 12) | next++;
    else {
      write(clear);
      dict.fill(0);
      next = end+1;
      width = min+1;
    }
    prefix = c;
  }
  write(prefix);
  write(end);
  if (bits) {
    data[block]++;
    data[pos++] = buffer;
  }
  if (data[block]) pos++; // Zero-length block terminator.
  return data.slice(0,pos);
}

export const gifPixelBudget = 96_000_000;

export function checkGifSize(width,height,count) {
  if (!Number.isInteger(width) || width < 1 || width > 960 ||
      !Number.isInteger(height) || height < 1 || height > 960 ||
      !Number.isInteger(count) || count < 1 || count > 400 ||
      width*height*count > gifPixelBudget) throw RangeError('GIF size');
}

export function createGif(width,height = width) {
  checkGifSize(width,height,1);
  const quantize = quantizer(width*height);
  const dim = [width & 255,width >> 8,height & 255,height >> 8];
  const text = new TextEncoder();
  const parts = [
    text.encode('GIF89a'), new Uint8Array([...dim,0x70,0,0,0x21,0xff,11]),
    text.encode('NETSCAPE2.0'), new Uint8Array([3,1,0,0,0]), // Loop indefinitely.
  ];
  let count = 0;
  return {
    addFrame(rgba,delay) {
      checkGifSize(width,height,count+1);
      if (rgba.length !== width*height*4 || !Number.isInteger(delay) || delay < 1 || delay > 65535)
        throw RangeError('GIF frame');
      const {pixels,palette,depth} = quantize(rgba);
      parts.push(new Uint8Array([
        0x21,0xf9,4,4,delay & 255,delay >> 8,0,0,
        0x2c,0,0,0,0,...dim,0x80 | (depth-1),
      ]),palette,lzw(pixels,depth));
      count++;
    },
    finish() {
      if (!count) throw Error('Empty GIF');
      return new Blob([...parts,new Uint8Array([0x3b])],{type:'image/gif'});
    },
  };
}
