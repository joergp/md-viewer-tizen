import test from 'node:test';
import assert from 'node:assert/strict';
import MarkdownIt from 'markdown-it';
import { splitColumns } from '../src/app/segments.js';

const md = new MarkdownIt({ html: true });
const split = (text) => splitColumns(text, md.parse(text, {}), 4);

test('splits at the marker and knows the first line of each part', () => {
  assert.deepEqual(split('# A\r\n- x\r\n<!-- column -->\r\n# B\r\n\r\n<!--COLUMN-->\r\nC'), [
    { text: '# A\n- x', firstLine: 0 }, { text: '# B\n', firstLine: 3 }, { text: 'C', firstLine: 6 }]);
});

test('markers in code or within a line do not split', () => {
  for (const text of ['```\n<!-- column -->\n```\nx', 'a <!-- column --> b', '    <!-- column -->\n\nx']) assert.equal(split(text).length, 1, text);
});

test('blank parts are dropped, and nothing is lost beyond four', () => {
  assert.deepEqual(split('<!-- column -->\n# A\n<!-- column -->\n\n<!-- column -->\nB\n<!-- column -->\n').map((p) => p.text.trim()), ['# A', 'B']);
  const parts = split(['a', 'b', 'c', 'd', 'e', 'f'].join('\n<!-- column -->\n'));
  assert.equal(parts.length, 4);
  assert.match(parts[3].text, /^d[^]*e[^]*f$/);
});
