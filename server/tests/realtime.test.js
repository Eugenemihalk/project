const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { io: connect } = require('socket.io-client');
const { createRealtimeServer } = require('../realtime/documentServer');

// A real Socket.IO transport; only persistence and token lookup are substituted.
async function setup(t) {
  const rows = new Map([1, 2].map(id => [id, { id, title: 'Документ', content: 'Текст', status: 'draft', revision: 0 }]));
  const repository = {
    async get(id) { return rows.has(id) ? { ...rows.get(id) } : null; },
    async save(id, revision, data) {
      const row = rows.get(id);
      if (!row || row.revision !== revision) return null;
      const saved = { ...row, ...data, revision: revision + 1 };
      rows.set(id, saved);
      return { ...saved };
    },
  };
  const server = http.createServer();
  const io = createRealtimeServer(server, { repository, authenticate: async token => {
    if (!['alice', 'bob'].includes(token)) throw new Error('UNAUTHORIZED');
    return { id: token, email: `${token}@example.com` };
  }});
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const clients = [];
  t.after(async () => { clients.forEach(s => s.disconnect()); await new Promise(resolve => io.close(resolve)); });
  async function client(token) {
    const s = connect(`http://127.0.0.1:${server.address().port}`, { auth: { token }, reconnection: false });
    clients.push(s);
    await once(s, 'connect'); return s;
  }
  return { client, rows, url: `http://127.0.0.1:${server.address().port}` };
}
const emit = (s, name, data) => s.timeout(2000).emitWithAck(name, data);
const join = (s, documentId = 1) => emit(s, 'document:join', { documentId });
const edit = { documentId: 1, revision: 0, title: 'Новый заголовок', content: 'Правка Алисы', status: 'draft' };

test('unauthorized socket is rejected', async t => {
  const { url } = await setup(t);
  const socket = connect(url, { auth: { token: 'bad' }, reconnection: false });
  t.after(() => socket.disconnect());
  const [err] = await once(socket, 'connect_error');
  assert.match(err.message, /UNAUTHORIZED/);
});
test('two clients synchronize a saved revision and stale edits are rejected', async t => {
  const { client, rows } = await setup(t);
  const a = await client('alice'), b = await client('bob');
  assert.equal((await join(a)).document.revision, 0); await join(b);
  const received = once(b, 'document:updated');
  const saved = await emit(a, 'document:update', edit);
  assert.equal(saved.ok, true);
  assert.equal((await received)[0].content, edit.content);
  const conflict = await emit(b, 'document:update', { ...edit, content: 'Правка Боба' });
  assert.equal(conflict.code, 'CONFLICT');
  assert.equal(conflict.document.revision, 1);
  assert.equal(rows.get(1).content, edit.content);
});
test('rooms are isolated and require membership; malformed input is rejected', async t => {
  const { client } = await setup(t);
  const a = await client('alice'), b = await client('bob');
  await join(a); await join(b, 2);
  let leaked = false; b.on('document:updated', () => { leaked = true; });
  assert.equal((await emit(b, 'document:update', edit)).ok, false);
  assert.equal((await emit(a, 'document:update', null)).ok, false);
  assert.equal((await emit(a, 'document:update', { ...edit, content: 'x'.repeat(50001) })).ok, false);
  await emit(a, 'document:update', edit);
  await emit(b, 'document:sync', { documentId: 2 });
  assert.equal(leaked, false);
  assert.equal((await join(a, 999)).ok, false);
});
test('join, typing and disconnect notify other participants', async t => {
  const { client } = await setup(t);
  const a = await client('alice'), b = await client('bob'); await join(a);
  const joined = once(a, 'document:notice'); await join(b);
  assert.equal((await joined)[0].kind, 'join');
  const typing = once(a, 'document:typing'); b.emit('document:typing', { documentId: 1, isTyping: true });
  assert.equal((await typing)[0].user.email, 'bob@example.com');
  const left = once(a, 'document:notice'); const presence = once(a, 'document:presence'); b.disconnect();
  assert.equal((await left)[0].kind, 'leave');
  assert.equal((await presence)[0].users.length, 1);
});
test('simultaneous writes accept only one revision', async t => {
  const { client, rows } = await setup(t);
  const a = await client('alice'), b = await client('bob'); await join(a); await join(b);
  const results = await Promise.all([emit(a, 'document:update', edit), emit(b, 'document:update', { ...edit, content: 'Боб' })]);
  assert.equal(results.filter(r => r.ok).length, 1);
  assert.equal(results.filter(r => r.code === 'CONFLICT').length, 1);
  assert.equal(rows.get(1).revision, 1);
});
