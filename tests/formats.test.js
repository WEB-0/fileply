import test from 'node:test';
import assert from 'node:assert/strict';
import { acceptsSelection, actionsFor, acceptFor, pickAccept, videoGifAccept } from '../js/core/file-actions.js';
import { rankChoices } from '../js/core/recommendations.js';
import { searchCatalog } from '../js/catalog.js';
import { directory } from '../js/groups.js';
import { CATEGORIES, getTool, moduleOf, TOOLS } from '../js/registry.js';

const viewOnly = ['gltf','dae','fbx','fcstd','bim','3dm','3ds'];
const suggest = (...names) => actionsFor(names.map(name => ({ name })));

test('special formats get a matching tool and never enter an incompatible batch', () => {
  for (const [ext, id] of Object.entries({
    dxf: 'drawing-convert', dwg: 'dwg-convert', gltf: 'model-viewer',
  })) {
    assert.ok(getTool(id));
    assert.ok(acceptFor(id).includes('.' + ext));
    assert.deepEqual(suggest('a.' + ext.toUpperCase()), [id]);
    assert.deepEqual(suggest('a.' + ext, 'b.pdf'), []);
  }
});

test('suggest viewing first, then conversion when supported, for one model only', () => {
  const picker = pickAccept.split(',');
  assert.equal(new Set(picker).size, picker.length);
  for (const ext of ['step','stp','iges','igs','brep','stl','obj','ply','glb','3mf',...viewOnly]) {
    const files = [{ name: 'model.' + ext.toUpperCase() }];
    const expected = viewOnly.includes(ext) ? ['model-viewer'] : ['model-viewer', 'model-convert'];
    assert.ok(picker.includes('.' + ext));
    assert.deepEqual(actionsFor(files), expected);
    assert.deepEqual(rankChoices(expected.map(getTool).reverse(), files).map(tool => tool.id), expected);
    for (const id of ['model-viewer', 'model-convert']) {
      assert.equal(acceptFor(id).split(',').includes('.' + ext), expected.includes(id));
      assert.equal(acceptsSelection(id, files), expected.includes(id));
      assert.equal(acceptsSelection(id, [...files, { name:'second.stl' }]), false);
      assert.equal(acceptsSelection(id, [...files, { name:'page.pdf' }]), false);
    }
  }
});

test('the 3D viewer has its own search result and appears in one group', () => {
  const viewer = getTool('model-viewer');
  assert.equal(moduleOf(viewer), '../js/studio/model-viewer.js');
  assert.ok(directory('cad').includes(viewer));
  for (const id of ['make', 'formats', 'other']) assert.ok(!directory(id).includes(viewer), id);
  for (const query of ['3D 뷰어', '3D viewer', 'STL 보기', 'STEP preview', 'FreeCAD', 'Rhino', ...viewOnly]) {
    assert.equal(searchCatalog(TOOLS, query)[0]?.id, viewer.id, query);
  }
  assert.equal(searchCatalog(TOOLS, '3D 모델 변환')[0]?.id, 'model-convert');
});

test('suggest GIF creation for one to forty images and keep mixed selections out', () => {
  const gif = getTool('image-gif');
  assert.equal(moduleOf(gif), '../js/studio/image-gif.js');
  assert.ok(directory('image').includes(gif));
  for (const query of ['GIF', '사진 GIF', '움짤', 'GIF maker']) {
    assert.equal(searchCatalog(TOOLS, query)[0]?.id, gif.id, query);
  }
  assert.ok(acceptsSelection(gif.id, [{ name:'paste', type:'image/png' }]));
  const batch = Array.from({length:40}, (_,i) => ({ name:i + (i % 2 ? '.JPG' : '.webp') }));
  assert.ok(acceptsSelection(gif.id, batch));
  assert.ok(!acceptsSelection(gif.id, [...batch, {name:'extra.png'}]));
  assert.ok(!suggest('photo.jpg','video.mp4').includes(gif.id));
  assert.ok(!suggest('photo.jpg','document.pdf').includes(gif.id));
});

test('offer video GIFs for one compatible clip, keeping video editing first', () => {
  const gif = getTool('video-gif');
  assert.equal(moduleOf(gif), '../js/studio/video-gif.js');
  assert.ok(directory('media').includes(gif));
  for (const query of ['동영상 GIF', '영상 움짤', 'video to gif', 'trim clip gif']) {
    assert.equal(searchCatalog(TOOLS, query)[0]?.id, gif.id, query);
  }
  assert.deepEqual(videoGifAccept.split(',').sort(), ['.m4v','.mkv','.mov','.mp4','.ogv','.webm']);
  for (const ext of videoGifAccept.split(',')) {
    const files = [{name:'clip' + ext.toUpperCase()}];
    const ranked = rankChoices(actionsFor(files).map(getTool), files);
    assert.deepEqual(ranked.slice(0,2).map(tool => tool.id), ['video-edit',gif.id]);
  }
  for (const names of [['audio.mp3'], ['clip.avi'], ['clip.mp4','other.mov'], ['clip.mp4','photo.png']]) {
    assert.ok(!suggest(...names).includes(gif.id));
  }
});

test('desktop shares the web catalog, studio modules and file suggestions', async () => {
  const previous = globalThis.fileplyDesktop;
  try {
    globalThis.fileplyDesktop = true;
    const registry = await import('../js/registry.js?desktop');
    const intake = await import('../js/core/file-actions.js?desktop');
    assert.deepEqual(registry.CATEGORIES, CATEGORIES);
    assert.deepEqual(registry.TOOLS.map(t => t.id), TOOLS.map(t => t.id));
    assert.equal(intake.pickAccept, pickAccept);
    for (const id of ['model-viewer', 'image-gif', 'video-gif', 'model-convert']) {
      const route = registry.moduleOf(registry.getTool(id));
      assert.equal(route, moduleOf(getTool(id)));
      const tool = (await import(new URL(route, new URL('../js/app.js', import.meta.url)))).default;
      assert.equal(typeof (id === 'model-convert' ? tool.run : tool.mount), 'function');
    }
    for (const ext of acceptFor('model-viewer').split(',')) {
      const files = [{ name:'model' + ext }];
      assert.deepEqual(intake.actionsFor(files), actionsFor(files));
    }
    assert.ok(intake.acceptsSelection('image-gif', [{name:'a.jpg'},{name:'b.png'}]));
    assert.ok(intake.acceptsSelection('video-gif', [{name:'clip.mp4'}]));
  } finally {
    if (previous === undefined) delete globalThis.fileplyDesktop;
    else globalThis.fileplyDesktop = previous;
  }
});
