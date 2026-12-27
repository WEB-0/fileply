import test from 'node:test';
import assert from 'node:assert/strict';
import { safeSettings } from '../js/core/presets.js';

test('preset storage accepts valid controls only', () => {
  const fields = [
    { id: 'format', type: 'seg', choices: [['pdf','PDF']] }, { id: 'dpi', type:'number', min:72, max:300 },
    { id:'enabled', type:'check' }, { id:'name', type:'text' }, { id:'source', type:'file' }, { id:'pages', type:'pages' },
  ];
  const data = { format:'pdf', dpi:150, enabled:false, name:'private', source:{}, pages:'1-5', password:'test' };
  assert.deepEqual(safeSettings(fields,data), {format:'pdf',dpi:150,enabled:false});
  assert.deepEqual(safeSettings(fields,{dpi:900,format:'missing',enabled:1}),{});
});
