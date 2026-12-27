import test from 'node:test';
import assert from 'node:assert/strict';
import { actionsFor, acceptFor } from '../js/core/file-actions.js';
import { getTool } from '../js/registry.js';

const suggest = (...names) => actionsFor(names.map(name => ({ name })));

test('special formats get a matching tool and never enter an incompatible batch', () => {
  for (const [ext, id] of Object.entries({
    step: 'model-convert', stl: 'model-convert', igs: 'model-convert', dxf: 'drawing-convert', dwg: 'dwg-convert',
  })) {
    assert.ok(getTool(id));
    assert.ok(acceptFor(id).includes('.' + ext));
    assert.deepEqual(suggest('a.' + ext.toUpperCase()), [id]);
    assert.deepEqual(suggest('a.' + ext, 'b.pdf'), []);
  }
});
