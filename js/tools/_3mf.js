import { english } from '../lang.js';
import { lib } from '../core/libs.js';
import { UserError } from '../core/files.js';

export async function read3MF(file) {
  const unsupported = () =>
    new UserError(
      english
        ? 'Use a 3MF with one model file and no external parts.'
        : '외부 부품이 없는 단일 모델 3MF를 사용하세요.',
    );
  const zip = await (await lib.jszip()).loadAsync(file);
  const models = zip.file(/\.model$/i);
  if (models.length !== 1 || models[0]._data.uncompressedSize > 48 * 1024 ** 2) throw unsupported();
  const xml = new DOMParser().parseFromString(await models[0].async('string'), 'application/xml');
  const scale = { micron: 0.001, millimeter: 1, centimeter: 10, meter: 1000, inch: 25.4, foot: 304.8 }[
    xml.documentElement.getAttribute('unit') || 'millimeter'
  ];
  if (!Number.isFinite(scale) || xml.querySelector('parsererror')) throw unsupported();
  const elements = (el, tag) => Array.from(el.getElementsByTagNameNS('*', tag));
  const objects = new Map(elements(xml, 'object').map((obj) => [obj.getAttribute('id'), obj]));
  const results = [];
  let budget = 1000000;
  function visit(item, parents, mirrored = false) {
    const object = objects.get(item.getAttribute('objectid'));
    if (!object || parents.length > 24 || --budget < 0) throw unsupported();
    const m = item.getAttribute('transform')?.trim().split(/\s+/).map(Number);
    if (m && (m.length !== 12 || !m.every(Number.isFinite))) throw unsupported();
    // Each reflection reverses winding. Two nested reflections cancel.
    if (m) {
      const [a, b, c, d, e, f, g, h, i] = m;
      const determinant = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
      if (determinant < 0) mirrored = !mirrored;
    }
    const transforms = [m, ...parents];
    for (const component of elements(object, 'component')) visit(component, transforms, mirrored);
    const order = mirrored ? ['v1', 'v3', 'v2'] : ['v1', 'v2', 'v3'];
    for (const mesh of elements(object, 'mesh')) {
      const vertices = elements(mesh, 'vertex'),
        triangles = elements(mesh, 'triangle');
      budget -= triangles.length;
      if (budget < 0) throw unsupported();
      const positions = new Float32Array(vertices.length * 3);
      vertices.forEach((v, i) => {
        let p = ['x', 'y', 'z'].map((a) => parseFloat(v.getAttribute(a)));
        for (const t of transforms)
          if (t) p = [0, 1, 2].map((j) => p[0] * t[j] + p[1] * t[j + 3] + p[2] * t[j + 6] + t[j + 9]);
        positions.set(
          p.map((n) => n * scale),
          i * 3,
        );
      });
      const indices = triangles.flatMap((t) => order.map((k) => parseFloat(t.getAttribute(k))));
      results.push({ positions, indices });
    }
  }
  for (const item of elements(xml, 'item')) visit(item, []);
  return results;
}
