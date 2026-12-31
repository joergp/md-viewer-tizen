import test from 'node:test';
import assert from 'node:assert/strict';
import { toggleTask } from '../src/app/tasks.js';

test('switches only the checkbox in the given line and keeps line breaks', () => {
  const text = '# A\r\n- [ ] one\r\n  1. [x] two\n> * [X] three\n';
  assert.deepEqual(toggleTask(text, 1), { text: text.replace('[ ] one', '[x] one'), done: true });
  assert.deepEqual(toggleTask(text, 2), { text: text.replace('[x] two', '[ ] two'), done: false });
  assert.deepEqual(toggleTask(text, 3), { text: text.replace('[X] three', '[ ] three'), done: false });
});

test('lines without a checkbox stay untouched', () => {
  for (const line of ['- one', '[ ] one', '- [link](x)', '- text [ ] one']) assert.equal(toggleTask(line, 0), null);
  assert.equal(toggleTask('- [ ] one', 5), null);
});
