import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const schemes = JSON.parse(fs.readFileSync(new URL('../src/schemes.json', import.meta.url), 'utf8'));

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

// [text, background, WCAG contrast]
const PAIRS = [
  ['ink', 'bg', 7], ['ink', 'panel', 7], ['ink', 'code', 7],
  ...['soft', 'accent'].flatMap((c) => [[c, 'bg', 4.5], [c, 'panel', 4.5]]),
  ['on-accent', 'accent', 4.5], ['warn', 'bg', 4.5], ['bad', 'panel', 4.5],
  ...['kw', 'str', 'num', 'com', 'fn'].map((c) => [c, 'code', 4]),
  ...['node', 'node1', 'node2', 'note'].map((c) => ['ink', c, 4.5]),
];

test('Every color scheme has a readable light and dark variant with the same colors', () => {
  const names = Object.keys(schemes.standard.dark);
  const problems = [];
  for (const [id, scheme] of Object.entries(schemes)) {
    assert.deepEqual(Object.keys(scheme), ['light', 'dark'], id);
    for (const [theme, colors] of Object.entries(scheme)) {
      assert.deepEqual(Object.keys(colors), names, `${id} ${theme}`);
      for (const [name, value] of Object.entries(colors)) assert.match(value, /^#[0-9a-f]{6}$/, `${id} ${theme} ${name}`);
      assert.equal(luminance(colors.bg) < luminance(colors.ink), theme === 'dark', `${id} ${theme}`);
      for (const [text, back, least] of PAIRS) {
        const ratio = contrast(colors[text], colors[back]);
        if (ratio < least) problems.push(`${id} ${theme}: ${text} on ${back} ${ratio.toFixed(2)} < ${least}`);
      }
    }
  }
  assert.deepEqual(problems, []);
});
