import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const merge = createRequire(import.meta.url)('../src/service/merge.js');

test('ticks from the TV survive edits, also with other line breaks', () => {
  const base = '# A\r\n- [ ] one\r\n- [ ] two\r\n- [x] three';
  const current = '# A\r\n- [x] one\r\n- [ ] two\r\n- [ ] three';
  assert.equal(merge(base, current, '# New\n- [ ] zero\n- [ ] one\n- [x] two\n- [x] three'), '# New\n- [ ] zero\n- [x] one\n- [x] two\n- [ ] three');
});

test('equal lines are told apart, reworded ones keep the edited text', () => {
  assert.equal(merge('- [ ] a\n- [ ] a', '- [ ] a\n- [x] a', 'x\n- [ ] a\n- [ ] a'), 'x\n- [ ] a\n- [x] a');
  assert.equal(merge('- [ ] a', '- [x] a', '- [ ] b'), '- [ ] b');
});

test('any other change on the TV is a conflict', () => {
  assert.equal(merge('a', 'b', 'c'), null);
  assert.equal(merge('- [ ] a', '- [ ] a\n- [ ] b', 'c'), null);
});
