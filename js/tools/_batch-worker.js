self.onmessage = async ({ data: { file, target } }) => {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const { width, height } = bitmap;
    if (width * height > 12000000) return self.postMessage({});
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (target === 'jpg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(bitmap, 0, 0);
    const type = 'image/' + (target === 'jpg' ? 'jpeg' : target);
    const blob = await canvas.convertToBlob({ type, quality: 0.9 });
    self.postMessage(blob.type === type ? { blob } : {});
  } catch {
    self.postMessage({});
  } finally {
    bitmap?.close();
  }
};
