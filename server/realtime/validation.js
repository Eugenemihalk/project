function documentId(payload) {
  const id = Number(payload?.documentId);
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Некорректный ID документа');
  return id;
}
function validateEdit(payload) {
  if (!Number.isSafeInteger(payload?.revision) || payload.revision < 0) throw new Error('Некорректная версия');
  if (typeof payload.title !== 'string' || payload.title.trim().length < 3 || payload.title.length > 255) throw new Error('Название: от 3 до 255 символов');
  if (typeof payload.content !== 'string' || payload.content.length > 50000) throw new Error('Текст: не более 50000 символов');
  if (!['draft', 'published'].includes(payload.status)) throw new Error('Некорректный статус');
  return { title: payload.title.trim(), content: payload.content, status: payload.status };
}
module.exports = { documentId, validateEdit };
