const { test } = require('node:test');
const assert = require('node:assert/strict');
const { documentId, validateEdit } = require('../realtime/validation');
const valid = { revision: 0, title: ' План ', content: '', status: 'draft' };
test('valid edits retain content, normalize title and exclude untrusted fields', () => {
  assert.deepEqual(validateEdit({ ...valid, id: 100, authorId: 'other' }), { title: 'План', content: '', status: 'draft' });
});
test('invalid IDs and malformed edits are rejected', () => {
  assert.equal(documentId({ documentId: '12' }), 12);
  for (const payload of [null, {}, { documentId: 0 }, { documentId: -1 }, { documentId: 1.5 }]) assert.throws(() => documentId(payload));
  for (const payload of [null, {}, { ...valid, revision: -1 }, { ...valid, revision: 0.5 }, { ...valid, title: '  ' }, { ...valid, title: 'x'.repeat(256) }, { ...valid, content: null }, { ...valid, content: 'x'.repeat(50001) }, { ...valid, status: 'bad' }]) assert.throws(() => validateEdit(payload));
});
test('maximum allowed text is accepted without truncation', () => {
  const content = 'я'.repeat(50000);
  assert.equal(validateEdit({ ...valid, content }).content, content);
});
