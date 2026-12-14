function attachTagCompletion(field, getTags) {
  const menu = document.createElement('div');
  menu.className = 'tag-completion';
  menu.id = field.id + '-tag-list';
  menu.setAttribute('role', 'listbox');
  menu.setAttribute('aria-label', 'タグ候補');
  menu.hidden = true;
  document.body.append(menu);
  field.setAttribute('aria-controls', menu.id);
  field.setAttribute('aria-autocomplete', 'list');

  let composing = false;
  let active = -1;
  let token = null;

  function close() {
    menu.hidden = true;
    field.removeAttribute('aria-activedescendant');
    active = -1;
    token = null;
  }

  function currentToken() {
    const selection = window.getSelection();
    if (document.activeElement !== field || !field.isContentEditable ||
        !selection.isCollapsed || !selection.rangeCount) return null;
    const caret = selection.getRangeAt(0);
    const node = caret.startContainer;
    if (node.nodeType !== Node.TEXT_NODE || !field.contains(node)) return null;
    // IME commits can leave the hash and the tag in adjacent text nodes.
    let first = node;
    let prefix = node.data.slice(0, caret.startOffset);
    while (first.previousSibling?.nodeType === Node.TEXT_NODE) {
      first = first.previousSibling;
      prefix = first.data + prefix;
    }
    const match = prefix.match(/(?:^|\s)([#＃][^\s#＃.,!?;:()[\]{}"'<>。、]*)$/u);
    if (!match) return null;
    let offset = prefix.length - match[1].length;
    while (first !== node && offset >= first.length) {
      offset -= first.length;
      first = first.nextSibling;
    }
    const range = caret.cloneRange();
    range.setStart(first, offset);
    const suffix = node.data.slice(caret.startOffset);
    const tail = suffix.match(/^[^\s#＃.,!?;:()[\]{}"'<>。、]*/u)[0];
    range.setEnd(node, caret.startOffset + tail.length);
    return {range, caret, query: match[1].slice(1).toLowerCase()};
  }

  function choose(tag) {
    if (!token || composing) return;
    const range = token.range;
    close();
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    // Keep the replacement in Chromium's normal undo and input history.
    const atEnd = range.endOffset === range.endContainer.length && !range.endContainer.nextSibling;
    document.execCommand('insertText', false, '#' + tag + (atEnd ? ' ' : ''));
    close();
  }

  function refresh() {
    close();
    if (composing) return;
    const target = currentToken();
    if (!target) return;
    const {query, caret} = target;
    const prefix = [];
    const partial = [];
    for (const tag of getTags()) {
      const name = tag.toLowerCase();
      if (name.startsWith(query)) prefix.push(tag);
      else if (name.includes(query)) partial.push(tag);
      if (prefix.length === 5) break;
    }
    const matches = prefix.concat(partial).slice(0, 5);
    if (!matches.length) return;
    token = target;
    menu.replaceChildren();
    matches.forEach((tag, index) => {
      const option = document.createElement('div');
      option.id = menu.id + '-' + index;
      option.setAttribute('role', 'option');
      option.textContent = '#' + tag;
      option.addEventListener('mousedown', event => event.preventDefault());
      option.addEventListener('click', () => choose(tag));
      menu.append(option);
    });
    const rect = caret.getBoundingClientRect();
    const box = field.getBoundingClientRect();
    menu.hidden = false;
    const left = Math.min(rect.left, box.right - menu.offsetWidth);
    const below = rect.bottom + 5;
    const top = below + menu.offsetHeight <= innerHeight - 8 ? below : rect.top - menu.offsetHeight - 5;
    menu.style.left = Math.max(8, left) + 'px';
    menu.style.top = Math.max(8, top) + 'px';
  }

  field.addEventListener('compositionstart', () => { composing = true; close(); });
  field.addEventListener('compositionend', () => { composing = false; refresh(); });
  field.addEventListener('input', refresh);
  field.addEventListener('click', refresh);
  field.addEventListener('blur', close);
  field.addEventListener('scroll', close);
  window.addEventListener('resize', close);
  document.addEventListener('selectionchange', () => {
    if (!token) return;
    const selection = window.getSelection();
    if (!selection.isCollapsed || selection.focusNode !== token.caret.startContainer ||
        selection.focusOffset !== token.caret.startOffset) close();
  });
  field.addEventListener('keydown', event => {
    if (!token || composing || event.isComposing || event.keyCode === 229) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return close();
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'Enter' && active >= 0 && !event.shiftKey) {
      event.preventDefault();
      choose(menu.children[active].textContent.slice(1));
    } else if (['Tab', 'ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      const backwards = event.key === 'ArrowUp' || (event.key === 'Tab' && event.shiftKey);
      const count = menu.children.length;
      active = backwards ? (active <= 0 ? count - 1 : active - 1) : (active + 1) % count;
      Array.from(menu.children).forEach((option, i) => option.setAttribute('aria-selected', String(i === active)));
      field.setAttribute('aria-activedescendant', menu.children[active].id);
    }
  });
  return {close, choose, get open() { return !!token; }};
}