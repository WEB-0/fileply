// A camera may include an independent JPEG even when the raw codec is
// unsupported. Do not substitute it silently for the sensor data.
export async function embeddedPreview(file) {
  if (file.size > 200 * 1024 ** 2) return null;
  const b = new Uint8Array(await file.arrayBuffer());
  const hits = [];
  // Read marker lengths so an EXIF thumbnail cannot truncate the outer JPEG.
  for (let start = 0; start < b.length - 10 && hits.length < 48; start++) {
    if (b[start] !== 255 || b[start + 1] !== 216 || b[start + 2] !== 255) continue;
    let p = start + 2,
      w = 0,
      h = 0;
    while (p + 6 < b.length && b[p] === 255) {
      const tag = b[p + 1],
        size = b[p + 2] * 256 + b[p + 3];
      if (size < 2 || p + size + 2 > b.length) break;
      if ([192, 193, 194].includes(tag)) {
        h = b[p + 5] * 256 + b[p + 6];
        w = b[p + 7] * 256 + b[p + 8];
      }
      p += size + 2;
      if (tag === 218) {
        if (w * h < 160 * 120 || w * h > 60000000) break;
        while (p + 1 < b.length && !(b[p] === 255 && b[p + 1] === 217)) p++;
        if (p + 1 < b.length) hits.push({ start, end: p + 2, area: w * h });
        start = p;
        break;
      }
    }
  }
  for (const { start, end } of hits.sort((a, b) => b.area - a.area)) {
    const blob = file.slice(start, end, 'image/jpeg');
    try {
      const bitmap = await createImageBitmap(blob);
      bitmap.close();
      return new File([blob], file.name.replace(/\.[^.]+$/, '-preview.jpg'), { type: 'image/jpeg' });
    } catch {
      /* try the next smaller embedded preview */
    }
  }
  return null;
}
