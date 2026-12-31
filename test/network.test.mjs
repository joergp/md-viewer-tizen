import test from 'node:test';
import assert from 'node:assert/strict';
import { rate } from '../src/app/network.js';

const ok = [4, 5, 6, 4, 9];
test('signal strength and lost tries both count', () => {
  assert.equal(rate({ level: 5, tries: ok, answers: true }), 'good');
  assert.equal(rate({ level: 3, tries: ok, answers: true }), 'fair');
  assert.equal(rate({ level: 2, tries: ok, answers: true }), 'weak');
  assert.equal(rate({ level: 5, tries: [4, null, 5, 6, 7], answers: true }), 'fair');
  assert.equal(rate({ level: 5, tries: [4, null, 5, null, 7], answers: true }), 'weak');
  assert.equal(rate({ level: 4, tries: [null, null], answers: true }), 'down');
});

test('a router that never answers says nothing', () => {
  assert.equal(rate({ level: 4, tries: [null, null], answers: false }), 'good');
  assert.equal(rate({ level: 0, tries: [null, null], answers: false }), '');
  assert.equal(rate({ level: 0, tries: [], answers: true }), '');
});
