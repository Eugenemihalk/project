import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { classifySnapshot } from './snapshot';

const fields = doc => ({ title: doc.title, content: doc.content, status: doc.status });

export function useCollaborativeDocument(document, onSaved) {
  const [state, setState] = useState(() => ({
    form: fields(document), revision: document.revision, dirty: false, busy: false,
    connected: false, error: '', conflict: null, users: [], notices: [], typing: {},
  }));
  const current = useRef(state);
  const socketRef = useRef(null);
  const saveTimer = useRef(null);
  const typingAt = useRef(0);
  const sent = useRef(null);
  const savedCallback = useRef(onSaved);
  savedCallback.current = onSaved;
  function update(patch) {
    current.current = { ...current.current, ...patch };
    setState(current.current);
  }
  function receive(doc) {
    if (!doc || String(doc.id) !== String(document.id) || doc.revision < current.current.revision) return;
    savedCallback.current(doc);
    const s = current.current;
    const decision = classifySnapshot(s, doc, sent.current);
    if (decision === 'ignore') return;
    if (decision === 'conflict') {
      clearTimeout(saveTimer.current);
      update({ conflict: doc });
      return;
    }
    update({ form: fields(doc), revision: doc.revision, dirty: false, conflict: null });
  }
  async function save() {
    const s = current.current, socket = socketRef.current;
    if (!socket?.connected || !s.connected || s.busy || !s.dirty || s.conflict) return;
    if (s.form.title.trim().length < 3) return update({ error: 'Название должно содержать от 3 символов' });
    clearTimeout(saveTimer.current);
    sent.current = { ...s.form };
    update({ busy: true, error: '' });
    try {
      const result = await socket.timeout(5000).emitWithAck('document:update', {
        documentId: document.id, revision: s.revision, ...sent.current,
      });
      if (socketRef.current !== socket) return;
      if (result.ok) receive(result.document);
      else update({ error: result.error, conflict: result.code === 'CONFLICT' ? result.document : current.current.conflict });
    } catch {
      if (socketRef.current === socket) update({ error: 'Нет подтверждения сохранения. Черновик оставлен в редакторе; переподключитесь для сверки.' });
    } finally {
      sent.current = null;
      if (socketRef.current === socket) update({ busy: false });
    }
  }
  useEffect(() => {
    const socketURL = import.meta.env.VITE_SOCKET_URL === 'auto'
      ? window.location.origin
      : (import.meta.env.VITE_SOCKET_URL || import.meta.env.VITE_API_URL || 'http://localhost:7000');
    const socket = io(socketURL, {
      auth: { token: localStorage.getItem('token') }, autoConnect: false,
    });
    socketRef.current = socket;
    socket.on('connect', async () => {
      update({ error: '', connected: false });
      try {
        const result = await socket.timeout(5000).emitWithAck('document:join', { documentId: document.id });
        if (socketRef.current !== socket) return;
        if (!result.ok) return update({ error: result.error });
        receive(result.document);
        update({ connected: true });
      } catch {
        if (socketRef.current === socket) update({ error: 'Не удалось войти в комнату. Переподключитесь.' });
      }
    });
    socket.on('document:updated', receive);
    socket.on('document:presence', event => update({ users: event.users }));
    socket.on('document:notice', event => update({
      notices: [...current.current.notices.slice(-9), `${event.user.email} ${event.kind === 'join' ? 'подключился' : 'отключился'}`],
    }));
    socket.on('document:typing', event => update({ typing: {
      ...current.current.typing, [event.user.email]: event.isTyping ? Date.now() + 3000 : 0,
    } }));
    socket.on('disconnect', () => {
      clearTimeout(saveTimer.current);
      update({ connected: false, users: [], typing: {} });
    });
    socket.on('connect_error', error => update({ connected: false, error: error.message === 'UNAUTHORIZED' ? 'Сессия истекла. Выйдите и войдите снова.' : 'Сервер недоступен. Переподключение…' }));
    const typingTimer = setInterval(() => {
      const typing = current.current.typing;
      if (Object.values(typing).some(until => until && until < Date.now())) {
        update({ typing: Object.fromEntries(Object.entries(typing).filter(([, until]) => until > Date.now())) });
      }
    }, 1000);
    socket.connect();
    return () => {
      clearTimeout(saveTimer.current); clearInterval(typingTimer);
      socketRef.current = null;
      socket.disconnect(); socket.removeAllListeners();
    };
  }, [document.id]);
  function change(event) {
    const { name, value } = event.target;
    update({ form: { ...current.current.form, [name]: value }, dirty: true, error: '' });
    if (socketRef.current?.connected && Date.now() - typingAt.current > 800) {
      socketRef.current.volatile.emit('document:typing', { documentId: document.id, isTyping: true });
      typingAt.current = Date.now();
    }
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(save, 600);
  }
  function acceptRemote() {
    const doc = current.current.conflict;
    if (doc) update({ form: fields(doc), revision: doc.revision, conflict: null, dirty: false, error: '' });
  }
  function keepDraft() {
    const doc = current.current.conflict;
    if (doc) update({ revision: doc.revision, conflict: null, dirty: true, error: 'Черновик подготовлен. Сверьте текст и нажмите «Сохранить сейчас».' });
  }
  function reconnect() { socketRef.current?.disconnect().connect(); }
  return { ...state, change, save, acceptRemote, keepDraft, reconnect };
}
