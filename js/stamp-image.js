// Keep the original transparent pixels. Only the size on paper is scaled.
export async function stampImage(canvas, isSeal, unitsPerMm) {
  const { width, height } = canvas;
  const scale = (isSeal ? 18 : 25) * unitsPerMm / Math.max(width, height);
  const units = n => Math.max(1, Math.round(n * scale));
  const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!png) throw new Error('PNG encoding failed');
  return { png, w: units(width), h: units(height) };
}
