const { Server } = require('socket.io');

const roomName = id => `document:${id}`;
const { documentId, validateEdit } = require('./validation');
function createRealtimeServer(httpServer, { repository, authenticate }) {
  const io = new Server(httpServer, {
    cors: { origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173' },
    maxHttpBufferSize: 256000,
  });
  io.use(async (socket, next) => {
    try { socket.data.user = await authenticate(socket.handshake.auth?.token); next(); }
    catch { next(new Error('UNAUTHORIZED')); }
  });
  function presence(id) {
    const users = new Map();
    for (const sid of io.sockets.adapter.rooms.get(roomName(id)) || []) {
      const user = io.sockets.sockets.get(sid)?.data.user;
      if (user) users.set(user.id, { id: user.id, email: user.email });
    }
    io.to(roomName(id)).emit('document:presence', { documentId: id, users: [...users.values()] });
  }
  io.on('connection', socket => {
    const user = { id: socket.data.user.id, email: socket.data.user.email };
    let windowStart = Date.now(), count = 0, joining = false;
    const expiryTimer = socket.data.user.exp ? setTimeout(() => socket.disconnect(true), Math.max(0, socket.data.user.exp * 1000 - Date.now())) : null;
    const notice = (id, kind) => socket.to(roomName(id)).emit('document:notice', { documentId: id, kind, user, at: new Date().toISOString() });
    function leave() {
      const id = socket.data.documentId;
      if (!id) return;
      notice(id, 'leave');
      socket.to(roomName(id)).emit('document:typing', { documentId: id, user, isTyping: false });
      socket.leave(roomName(id));
      socket.data.documentId = null;
      presence(id);
    }
    function handle(event, action) {
      socket.on(event, async (payload, ack) => {
        const respond = typeof ack === 'function' ? ack : () => {};
        try {
          if (Date.now() - windowStart >= 1000) { count = 0; windowStart = Date.now(); }
          if (++count > 20) return respond({ ok: false, code: 'RATE_LIMIT', error: 'Слишком много событий. Повторите через секунду.' });
          await action(payload, respond);
        } catch (error) {
          // Database internals are never returned to the browser.
          const internal = /Sequelize|Database|Connection/.test(error.name);
          respond({ ok: false, error: internal ? 'Ошибка сохранения. Повторите позже.' : error.message });
        }
      });
    }
    handle('document:join', async (payload, ack) => {
      if (joining) return ack({ ok: false, error: 'Вход уже выполняется' });
      joining = true;
      try {
        const id = documentId(payload);
        if (!await repository.get(id)) return ack({ ok: false, error: 'Документ не найден' });
        if (!socket.connected) return;
        leave();
        await socket.join(roomName(id));
        socket.data.documentId = id;
        // Subscribe first, then read: updates during loading cannot be missed.
        const document = await repository.get(id);
        if (!document) { leave(); return ack({ ok: false, error: 'Документ удалён' }); }
        ack({ ok: true, document }); notice(id, 'join'); presence(id);
      } finally { joining = false; }
    });
    function membership(payload) {
      const id = documentId(payload);
      if (!socket.rooms.has(roomName(id))) throw new Error('Сначала войдите в комнату документа');
      return id;
    }
    handle('document:sync', async (payload, ack) => {
      const document = await repository.get(membership(payload));
      ack(document ? { ok: true, document } : { ok: false, error: 'Документ удалён' });
    });
    handle('document:update', async (payload, ack) => {
      const id = membership(payload), data = validateEdit(payload);
      const document = await repository.save(id, payload.revision, data);
      if (!document) return ack({ ok: false, code: 'CONFLICT', error: 'Документ изменён другим участником', document: await repository.get(id) });
      io.to(roomName(id)).emit('document:updated', document);
      ack({ ok: true, document });
    });
    handle('document:typing', async payload => {
      const id = membership(payload);
      socket.to(roomName(id)).volatile.emit('document:typing', { documentId: id, user, isTyping: Boolean(payload.isTyping) });
    });
    handle('document:leave', async (_, ack) => { leave(); ack({ ok: true }); });
    socket.on('disconnecting', leave);
    socket.on('disconnect', () => clearTimeout(expiryTimer));
  });
  return io;
}
module.exports = { createRealtimeServer, validateEdit };
