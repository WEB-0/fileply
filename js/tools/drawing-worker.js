self.onmessage = async ({ data: file }) => {
  try {
    const { Helper } = await import('https://cdn.jsdelivr.net/npm/dxf@5.3.1/+esm');
    const { polylines } = new Helper(await file.text()).toPolylines();
    const lines = polylines.map(p => p.vertices).filter(path => path.length >= 2);
    let left = Infinity, bottom = Infinity, right = -Infinity, top = -Infinity;
    for (const line of lines) for (const [x, y] of line) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw Error();
      left = Math.min(left, x); right = Math.max(right, x);
      bottom = Math.min(bottom, y); top = Math.max(top, y);
    }
    const span = Math.max(right - left, top - bottom);
    if (!(span > 0 && Number.isFinite(span))) throw Error();
    const k = 1900 / span;
    const width = Math.ceil((right-left)*k) + 100;
    const height = Math.ceil((top-bottom)*k) + 100;
    const paths = lines.map(line => 'M' + line.map(([x,y]) =>
      (50+(x-left)*k).toFixed(3) + ' ' + (50+(top-y)*k).toFixed(3)).join('L')).join('');
    // Only numbers are passed through. No DXF text, attributes or URLs.
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+
      '" viewBox="0 0 '+width+' '+height+'"><path stroke="#191919" fill="none" stroke-width="2" d="'+paths+'"/></svg>';
    self.postMessage({ svg });
  } catch {
    self.postMessage({ error: ['선이 있는 텍스트 DXF와 인터넷 연결을 확인하세요.', 'Check your connection and choose a text DXF with linework.'] });
  }
};
