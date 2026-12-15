import React, { useEffect } from 'react';
import { Link } from 'react-router';
import { useDocuments } from '../store/DocumentsContext';
import { useCollaborativeDocument } from './useCollaborativeDocument';

export default function CollaborativeEditor({ document }) {
  const { receiveDocument } = useDocuments();
  const live = useCollaborativeDocument(document, receiveDocument);
  const { form, change } = live;
  useEffect(() => {
    const warn = event => {
      if (live.dirty || live.busy) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [live.dirty, live.busy]);
  return <>
    <Link className="back-link" to="/">← Все документы</Link>
    <div className="page-heading"><div><div className="eyebrow">СОВМЕСТНЫЙ РЕДАКТОР</div>
      <h1>{form.title}<span className="heading-dot">.</span></h1>
      <p>Откройте этот документ во втором окне. Изменения сохраняются после паузы в наборе.</p>
    </div></div>
    <section className="collaboration-panel" aria-label="Участники документа">
      <strong role="status">{live.connected ? '● В сети' : '○ Нет соединения'} · Версия {live.revision}</strong>
      <p>Участники ({live.users.length}): {live.users.map(user => user.email).join(', ') || '—'}</p>
      <div aria-live="polite">{live.notices.map((text, i) => <div key={i}>{text}</div>)}</div>
      <p className="typing-indicator">{Object.entries(live.typing).filter(([, until]) => until > Date.now()).map(([email]) => email).join(', ')}{Object.values(live.typing).some(until => until > Date.now()) ? ' печатает…' : '\u00a0'}</p>
      <button type="button" className="button secondary" onClick={live.reconnect} disabled={live.busy}>Переподключиться</button>
    </section>
    {live.error && <p className="error-banner" role="alert">{live.error}</p>}
    {live.conflict && <section className="conflict-panel" role="alert">
      <h2>Документ изменён другим участником</h2>
      <p>Ваш черновик оставлен ниже. Сверьте его с версией {live.conflict.revision} на сервере:</p>
      <strong>{live.conflict.title}</strong><p>Статус: {live.conflict.status}</p><pre>{live.conflict.content}</pre>
      <button type="button" className="button secondary" onClick={live.acceptRemote}>Принять серверную версию</button>{' '}
      <button type="button" className="button secondary" onClick={live.keepDraft}>Продолжить с моим черновиком</button>
      <p>Второй вариант разрешает повторное сохранение поверх показанной версии. При необходимости объедините тексты вручную.</p>
    </section>}
    <form className="editor-panel" onSubmit={event => { event.preventDefault(); live.save(); }}>
      <div className="editor-heading"><h2>Содержание документа</h2><span role="status">{live.busy ? 'Сохранение…' : live.dirty ? 'Локальный черновик' : 'Сохранено на сервере'}</span></div>
      <fieldset className="editor-fields" disabled={!live.connected || live.busy}>
        <label className="field">Название документа<input name="title" value={form.title} onChange={change} minLength={3} maxLength={255} required /></label>
        <label className="field">Статус<select name="status" value={form.status} onChange={change}><option value="draft">Черновик</option><option value="published">Опубликован</option></select></label>
        <label className="field">Текст документа<textarea name="content" rows={13} maxLength={50000} value={form.content} onChange={change} /><small>{form.content.length} / 50000 символов</small></label>
      </fieldset>
      <div className="editor-footer"><span>Комната document:{document.id}</span><button className="button primary" disabled={!live.connected || live.busy || !live.dirty || Boolean(live.conflict)}>Сохранить сейчас</button></div>
    </form>
  </>;
}
