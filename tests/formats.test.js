import test from 'node:test';
import assert from 'node:assert/strict';
import { acceptsSelection, actionsFor, acceptFor, pickAccept } from '../js/core/file-actions.js';
import { rankChoices } from '../js/core/recommendations.js';
import { searchCatalog } from '../js/catalog.js';
import { directory } from '../js/groups.js';
import { getTool, moduleOf, TOOLS } from '../js/registry.js';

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

test('web suggests viewing first, then conversion when supported, for one model only', () => {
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

test('the 3D viewer has its own search result and appears in both relevant categories', () => {
  const viewer = getTool('model-viewer');
  assert.equal(moduleOf(viewer), '../web/model-viewer.js');
  for (const category of ['make', 'formats']) assert.ok(directory(category).includes(viewer));
  for (const query of ['3D 뷰어', '3D viewer', 'STL 보기', 'STEP preview', 'FreeCAD', 'Rhino', ...viewOnly]) {
    assert.equal(searchCatalog(TOOLS, query)[0]?.id, viewer.id, query);
  }
  assert.equal(searchCatalog(TOOLS, '3D 모델 변환')[0]?.id, 'model-convert');
});

test('desktop keeps its original converter and excludes the web viewer from intake and routing', async () => {
  const previous = globalThis.fileplyDesktop;
  try {
    globalThis.fileplyDesktop = true;
    const registry = await import('../js/registry.js?desktop');
    const intake = await import('../js/core/file-actions.js?desktop');
    assert.equal(registry.getTool('model-viewer'), undefined);
    assert.equal(registry.moduleOf(registry.getTool('model-convert')), './tools/model-convert.js');
    for (const ext of viewOnly) {
      assert.ok(!intake.pickAccept.split(',').includes('.' + ext));
      assert.deepEqual(intake.actionsFor([{ name:'model.' + ext }]), []);
    }
    for (const ext of acceptFor('model-convert').split(',')) {
      assert.deepEqual(intake.actionsFor([{ name:'model' + ext }]), ['model-convert']);
    }
  } finally {
    if (previous === undefined) delete globalThis.fileplyDesktop;
    else globalThis.fileplyDesktop = previous;
  }
});
