// Layout coordinates are millimetres on an A4 landscape sheet. All three
// orthographic views share the same scale, irrespective of the viewer zoom.
const width = 297, height = 210, pixels = 12;
const labels = {
  ko: {
    title:'3면도', projection:'제3각법', top:'평면도', front:'정면도', side:'우측면도', home:'입체도',
    reference:'참고용', bounds:'전체 크기', units:'단위', assumed:'mm 가정', scale:'축척', sheet:'용지',
  },
  en: {
    title:'Three views', projection:'Third-angle projection', top:'Top', front:'Front', side:'Right', home:'3D view',
    reference:'Reference only', bounds:'Overall size', units:'Units', assumed:'Assumed mm', scale:'Scale', sheet:'Sheet',
  },
  ja: {
    title:'三面図', projection:'第三角法', top:'平面図', front:'正面図', side:'右側面図', home:'立体図',
    reference:'参考図', bounds:'外形寸法', units:'単位', assumed:'mmと仮定', scale:'尺度', sheet:'用紙',
  },
  'zh-CN': {
    title:'三视图', projection:'第三角投影法', top:'俯视图', front:'主视图', side:'右视图', home:'立体图',
    reference:'仅供参考', bounds:'外形尺寸', units:'单位', assumed:'假定为 mm', scale:'比例', sheet:'图纸',
  },
  'zh-TW': {
    title:'三視圖', projection:'第三角投影法', top:'俯視圖', front:'前視圖', side:'右側視圖', home:'立體圖',
    reference:'僅供參考', bounds:'外形尺寸', units:'單位', assumed:'假設為 mm', scale:'比例', sheet:'圖紙',
  },
};

// Embed a single, opaque print-resolution image. Localized type is drawn by the
// browser so offline drawings need neither a PDF library nor downloadable fonts.
async function sheetPDF(canvas) {
  const image = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .96));
  if (image?.type !== 'image/jpeg') throw Error('pdf');
  const w = (width * 72 / 25.4).toFixed(5), h = (height * 72 / 25.4).toFixed(5);
  const commands = `q ${w} 0 0 ${h} 0 0 cm /Sheet Do Q\n`;
  const objects = [
    ['<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>'],
    ['<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents 4 0 R /Resources << /XObject << /Sheet 5 0 R >> >> >>`],
    [`<< /Length ${commands.length} >>\nstream\n`, commands, 'endstream'],
    [`<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.size} >>\nstream\n`, image, '\nendstream'],
  ];
  const parts = [new Blob(['%PDF-1.6\n%', new Uint8Array([255,255,255,255,10])])];
  let offset = parts[0].size;
  let table = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const content of objects) {
    table += String(offset).padStart(10, '0') + ' 00000 n \n';
    const part = new Blob([parts.length + ' 0 obj\n', ...content, '\nendobj\n']);
    parts.push(part);
    offset += part.size;
  }
  parts.push(table, `trailer\n<< /Size ${parts.length + 1} /Root 1 0 R >>\nstartxref\n${offset}\n%%EOF\n`);
  return new Blob(parts, {type:'application/pdf'});
}

// Round the ratio, not the displayed dimensions. Recompute the render scale
// from the printed ratio so measurements also agree on a 100% print.
function fitScale(w, h, d) {
  const max = Math.min(128 / w, 68 / h, 76 / d, 110 / (h + d));
  if (!Number.isFinite(max)) return {scale:1, label:'—'};
  const enlarge = max >= 1;
  const n = enlarge ? max : 1 / max;
  const step = 10 ** (Math.floor(Math.log10(n)) - 1);
  const ratio = Number(((enlarge ? Math.floor(n / step) : Math.ceil(n / step)) * step).toPrecision(2));
  return {scale:enlarge ? ratio : 1 / ratio, label:enlarge ? ratio + ' : 1' : '1 : ' + ratio};
}

export async function drawingPDF({info, name, locale, render}) {
  const l = labels[locale] ?? labels.en;
  const {size, mm, zUp} = info;
  const xyz = [size.x, size.y, size.z].map(n => n * mm);
  const [w,h,d] = zUp ? [xyz[0],xyz[2],xyz[1]] : xyz;
  const {scale, label} = fitScale(w,h,d);
  const format = n => n >= 1e7 || (n > 0 && n < .001) ? n.toExponential(3) :
    n.toLocaleString(locale, {maximumSignificantDigits:6, useGrouping:false});
  const canvas = document.createElement('canvas');
  canvas.width = width * pixels;
  canvas.height = height * pixels;
  const ctx = canvas.getContext('2d', {alpha:false});
  // Specify the font in device pixels for consistent hinting at print size.
  const ink = '#182a40', muted = '#50677b', rule = '#c7d4de', blue = '#155b99';
  function text(value, x, y, fontSize, color = ink, weight = 550, maxWidth = 120, align = 'left') {
    ctx.font = weight + ' ' + (fontSize * pixels) + 'px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = align;
    ctx.fillStyle = color;
    ctx.fillText(value, x * pixels, y * pixels, maxWidth * pixels);
  }
  function line(x, y, endX, endY, color = rule, weight = .22) {
    ctx.beginPath();
    ctx.moveTo(x * pixels, y * pixels);
    ctx.lineTo(endX * pixels, endY * pixels);
    ctx.strokeStyle = color;
    ctx.lineWidth = weight * pixels;
    ctx.stroke();
  }
  function rect(x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(x * pixels, y * pixels, w * pixels, h * pixels);
  }
  // With a short span the arrows and label move outside the extension lines.
  function dimension(x, y, length, vertical = false) {
    if (!length) return;
    const radius = length * scale / 2;
    const outside = radius < 16;
    ctx.save();
    ctx.translate(x * pixels, y * pixels);
    if (vertical) ctx.rotate(-Math.PI / 2);
    const at = vertical ? -7 : 7;
    const span = radius + (outside ? 4 : 0);
    line(-span, at, span, at, blue);
    for (const sign of [-1, 1]) {
      const end = sign * radius;
      line(end, Math.sign(at), end, at + Math.sign(at) * 2, muted, .16);
      const base = end + sign * (outside ? 2.3 : -2.3);
      ctx.beginPath();
      ctx.moveTo(end * pixels, at * pixels);
      ctx.lineTo(base * pixels, (at - .52) * pixels);
      ctx.lineTo(base * pixels, (at + .52) * pixels);
      ctx.fillStyle = blue;
      ctx.fill();
    }
    const number = format(length);
    const box = Math.min(25, number.length * 2.3 + 3);
    if (outside && vertical) {
      text(number, 0, at - 4, 3.4, blue, 620, box - 1.5, 'center');
    } else if (outside) {
      text(number, span + 1.5, at, 3.4, blue, 620, box - 1.5);
    } else {
      rect(-box/2, at - 2.5, box, 5, '#fff');
      text(number, 0, at, 3.4, blue, 620, box - 1.5, 'center');
    }
    ctx.restore();
  }

  // Leave room for the title, dimension lines and lower title block. The upper
  // row expands for deep objects, the lower row for tall ones.
  const split = Math.max(85, Math.min(119, 98 + (d - h) * scale / 2));
  const left = 92, right = 226, upper = (35 + split) / 2, lower = (split + 183) / 2;
  rect(0, 0, width, height, '#fff');
  rect(165, 24, 122, split - 24, '#f2f6fa');
  text('Fileply', 10, 15.5, 5.8, blue, 780);
  line(34, 11, 34, 20);
  const file = Array.from(name);
  const title = file.length > 56 ? file.slice(0, 43).join('') + '…' + file.slice(-11).join('') : name;
  text(title, 40, 15.5, 5.2, ink, 680, 156);
  text(l.title + '   /   ' + l.projection, 287, 15.5, 3.8, ink, 630, 84, 'right');
  line(10, 24, 287, 24, ink, .55);
  line(165, 24, 165, 181);
  line(10, split, 287, split);
  line(10, 181, 287, 181, ink, .55);
  for (const [view, x, y, axes] of [
    ['top',10,24,zUp ? 'X · Y' : 'X · Z'], ['home',165,24,l.reference],
    ['front',10,split,zUp ? 'X · Z' : 'X · Y'], ['side',165,split,zUp ? 'Y · Z' : 'Z · Y'],
  ]) {
    text(l[view], x + 5, y + 7.2, 3.6, ink, 660);
    text(axes, x + 26, y + 7.2, 3, muted);
  }

  // A two-millimetre gutter (including pixel rounding) avoids cutting off
  // silhouettes. Blit immediately so the same WebGL buffer can be reused.
  function view(key, x, y, width, height, ratio) {
    const pw = Math.ceil((width * ratio + 2) * pixels);
    const ph = Math.ceil((height * ratio + 2) * pixels);
    const image = render(key, pw, ph, ph / (ratio * pixels * mm));
    ctx.drawImage(image, x * pixels - pw / 2, y * pixels - ph / 2, pw, ph);
    if (width && height) return;
    // A plane seen exactly edge-on has no triangle area in the rasterizer.
    line(x - width * ratio / 2, y - height * ratio / 2, x + width * ratio / 2, y + height * ratio / 2, ink);
  }
  view('top', left, upper, w, d, scale);
  view('front', left, lower, w, h, scale);
  view('side', right, lower, d, h, scale);
  // Project the eight bounding-box corners onto the display's home camera
  // basis (direction -.62, .43, 1). This inset has its own fit.
  const horizontal = Math.hypot(.62, 1), distance = Math.hypot(horizontal, .43);
  const isoW = (w + .62 * d) / horizontal;
  const isoH = (h * horizontal + (.62 * w + d) * .43 / horizontal) / distance;
  view('home', right, upper, isoW, isoH,
    isoW || isoH ? Math.min(99 / isoW, (split - 45) / isoH) : 1);
  dimension(left, lower + h * scale / 2, w);
  dimension(left - w * scale / 2, lower, h, true);
  dimension(right, lower + h * scale / 2, d);

  for (const [x, key, value, space] of [
    [10, l.bounds + '   (X × Y × Z)', xyz.map(format).join(' × '), 125],
    [146, l.units, info.assumed ? l.assumed : 'mm', 43],
    [201, l.scale, label, 39],
    [252, l.sheet, 'A4', 35],
  ]) {
    if (x > 10) line(x - 6, 185, x - 6, 201);
    text(key, x, 189, 3.1, muted);
    text(value, x, 196, 4.4, ink, 640, space);
  }
  return sheetPDF(canvas);
}
