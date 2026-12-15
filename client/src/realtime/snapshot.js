// Decide whether an incoming server snapshot may replace the local draft.
export function classifySnapshot(current, incoming, sent) {
  const latest = Math.max(current.revision, current.conflict?.revision ?? -1);
  if (incoming.revision < latest) return 'ignore';
  const ownSave = sent && incoming.title === sent.title.trim()
    && incoming.content === sent.content && incoming.status === sent.status;
  if (current.dirty && !ownSave) return incoming.revision > current.revision ? 'conflict' : 'ignore';
  return 'accept';
}
