export function validWikiTarget(name) {
  return typeof name === 'string' && name.length > 0 && name.length <= 120 &&
    !name.startsWith('.') && !name.includes('..') && !/[\\/#"'<>:|\[\]?*\x00-\x1f]/.test(name);
}

export function backlinkHref(file) {
  const chat = /^chats\/([a-z0-9-]+)\.jsonl?$/.exec(file);
  return chat ? '#/chat/' + chat[1] : '#/files/' + file.split('/').map(encodeURIComponent).join('/');
}
