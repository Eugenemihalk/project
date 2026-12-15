import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifySnapshot } from '../src/realtime/snapshot.js';
const sent = { title: ' План ', content: 'Мой текст', status: 'draft' };
const saved = { title: 'План', content: 'Мой текст', status: 'draft', revision: 1 };
test('server normalization of own successful save does not create a conflict', () => {
  assert.equal(classifySnapshot({ revision: 0, dirty: true }, saved, sent), 'accept');
});
test('concurrent remote changes retain a local draft', () => {
  assert.equal(classifySnapshot({ revision: 0, dirty: true }, { ...saved, content: 'Чужой текст' }, sent), 'conflict');
});
test('late snapshot cannot replace a newer pending conflict', () => {
  assert.equal(classifySnapshot({ revision: 0, dirty: true, conflict: { revision: 2 } }, saved, sent), 'ignore');
});
