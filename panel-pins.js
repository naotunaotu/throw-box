// Only references and view preferences are shared. Note bodies stay in the library.
const PanelPins = (() => {
  const key = 'throw-box.panel-pins.v1';
  const read = () => {
    try {
      const saved = JSON.parse(localStorage.getItem(key));
      if (Array.isArray(saved?.pins)) return saved;
    } catch {}
    return {pins: [], selected: 0};
  };
  let state = read();
  let onChange = () => {};
  function commit() {
    localStorage.setItem(key, JSON.stringify(state));
    onChange();
  }
  window.addEventListener('storage', event => {
    if (event.key !== key) return;
    state = read();
    onChange();
  });
  const find = (kind, value) => state.pins.findIndex(p => p.kind === kind && p.key === value);
  function toggle(kind, value) {
    if (!value) return;
    state = read();
    const index = find(kind, value);
    if (index < 0) {
      state.selected = state.pins.push({kind, key: value}) - 1;
    } else {
      state.pins.splice(index, 1);
      if (state.selected > index) state.selected--;
      state.selected = Math.max(0, Math.min(state.selected, state.pins.length - 1));
    }
    commit();
  }
  const api = {toggle, has: (kind, value) => find(kind, value) >= 0, onChange: fn => { onChange = fn; }};
  const byId = id => document.getElementById(id);
  const panel = byId('reference');
  if (!panel) return api;

  const source = byId('reference-source');
  const mode = byId('reference-mode');
  const summary = byId('reference-summary');
  const list = byId('reference-list');
  const body = byId('reference-body');
  const split = byId('reference-split');
  let library, group = [], shown, libraryLocked = false;
  const detail = createPinDetail({panel, noteContent, refresh:() => render(true)});
  api.onHide = detail.onHide;
  const expand = panel.querySelector('.reference-tools .pin-expand');
  function visibleNote(note) {
    return libraryLocked ? {...note, locked:true} : note;
  }
  const selected = () => state.pins[state.selected];
  const picker = byId('pin-picker');
  const query = byId('pin-query');
  const results = byId('pin-results');
  const savePin = byId('save-pin');
  const isOpen = () => picker.matches(':popover-open');
  api.closePicker = () => { if (isOpen()) picker.hidePopover(); };

  let recent, tagNames, limit;
  function showChoices() {
    if (!isOpen() || !library) return;
    if (!recent) {
      recent = [...library].sort((a,b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
      tagNames = [...new Set(recent.flatMap(n => n.tags || []))];
    }
    const term = query.value.trim().toLowerCase();
    const fragment = document.createDocumentFragment();
    function choice(kind, key, label) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'pin-choice';
      const pinned = api.has(kind, key);
      button.setAttribute('aria-pressed', String(pinned));
      const text = document.createElement('span');
      text.textContent = label;
      const action = document.createElement('span');
      action.textContent = pinned ? '解除' : '固定';
      button.append(text, action);
      button.onclick = () => {
        toggle(kind, key);
        api.closePicker();
        byId('input').focus();
      };
      return button;
    }
    const matches = tagNames.filter(tag => ('#' + tag).toLowerCase().includes(term));
    if (matches.length) {
      const row = document.createElement('div');
      row.className = 'pin-tags';
      for (const tag of matches.slice(0, limit)) row.append(choice('tag', tag, '#' + tag));
      fragment.append(row);
    }
    let count = 0;
    for (const note of recent) {
      if (term && !toPlainText(note.text).toLowerCase().includes(term)) continue;
      if (++count > limit) break;
      fragment.append(choice('note', note.id, getNoteTitle(note)));
    }
    if (count > limit || matches.length > limit) {
      const more = document.createElement('button');
      more.textContent = 'さらに表示';
      more.onclick = () => { limit += 30; showChoices(); };
      fragment.append(more);
    }
    if (!fragment.childElementCount) fragment.append(term ? '該当するメモやタグはありません' : '保存したメモやタグがここに表示されます');
    results.replaceChildren(fragment);
  }
  function resetChoices() {
    limit = 20;
    results.scrollTop = 0;
    showChoices();
  }
  query.oninput = resetChoices;
  picker.addEventListener('beforetoggle', event => {
    if (event.newState === 'open') {
      query.value = '';
      savePin.hidden = !hasContent() || !!appendTargetId;
    }
  });
  picker.addEventListener('toggle', () => {
    if (isOpen()) resetChoices();
    else results.replaceChildren();
  });
  savePin.onclick = () => {
    api.closePicker();
    if (!appendTargetId) addItem(true);
  };
  api.setNotes = (notes, locked = libraryLocked) => {
    libraryLocked = !!locked;
    library = notes;
    recent = null;
    detail.sync(notes, libraryLocked);
    state = read();
    render();
  };
  onChange = render;

  function render(fromDetail = false) {
    if (!library || detail.active) return;
    if (!fromDetail) {
      if (!body.hidden && shown) detail.remember(body);
      for (const text of list.querySelectorAll('.pin-text[data-position]')) detail.remember(text);
    }
    let ids;
    if (state.pins.length) {
      ids = new Map(library.map(note => [note.id, note]));
      const tags = new Set(library.flatMap(note => note.tags || []));
      const old = selected();
      const valid = state.pins.filter(p => p.kind === 'tag' ? tags.has(p.key) : ids.has(p.key));
      if (valid.length !== state.pins.length) {
        state.pins = valid;
        state.selected = Math.max(0, valid.indexOf(old));
        localStorage.setItem(key, JSON.stringify(state));
      }
      source.replaceChildren(...valid.map((p, i) => {
        const label = p.kind === 'tag' ? '#' + p.key : toPlainText(ids.get(p.key).text).trim().split('\n')[0].slice(0, 60) || '固定したメモ';
        return new Option(label, String(i));
      }));
    }
    if (isOpen()) showChoices();
    const pin = selected();
    panel.hidden = !pin;
    if (!pin) {
      list.replaceChildren();
      source.replaceChildren();
      shown = null;
      group = [];
      body.replaceChildren();
      return;
    }
    const single = state.view === 'single';
    mode.title = single ? '一覧表示に切り替え' : 'プルダウン表示に切り替え';
    mode.setAttribute('aria-label', mode.title);
    mode.querySelector('path').setAttribute('d', single
      ? 'M4 5h16M4 12h16M4 19h16'
      : 'M3 5h18v14H3z M8 10l4 4 4-4');
    summary.hidden = single;
    expand.hidden = source.hidden = body.hidden = byId('reference-unpin').hidden = !single;
    list.hidden = single;
    if (!single) {
      byId('reference-pages').hidden = true;
      shown = null;
      body.replaceChildren();
      const added = list.children.length < state.pins.length;
      renderList(ids);
      resize();
      for (const text of list.querySelectorAll('.pin-text[data-position]')) detail.restore(text);
      if (added) list.children[state.selected]?.scrollIntoView({block:'nearest'});
      return;
    }
    list.replaceChildren();
    source.selectedIndex = state.selected;
    source.title = source.selectedOptions[0].textContent;
    group = library.filter(note => pin.kind === 'tag' ? note.tags?.includes(pin.key) : note.id === pin.key);
    resize();
    showPage(Math.max(0, group.findIndex(note => note.id === pin.current)));
  }

  function noteContent(note) {
    const template = document.createElement('template');
    template.innerHTML = note.text || '';
    for (const el of template.content.querySelectorAll('*')) {
      if (el.namespaceURI !== 'http://www.w3.org/1999/xhtml' || !['BR','P','DIV','B','STRONG','I','EM','U','S','UL','OL','LI','CODE','PRE','IMG'].includes(el.tagName)) {
        el.replaceWith(...el.childNodes);
        continue;
      }
      for (const attr of el.getAttributeNames()) {
        if (el.tagName !== 'IMG' || !['src','alt'].includes(attr)) el.removeAttribute(attr);
      }
    }
    return template.content;
  }

  mode.onclick = () => {
    state.view = state.view === 'single' ? 'list' : 'single';
    commit();
    if (!list.hidden) list.children[state.selected]?.scrollIntoView({block:'nearest'});
  };

  function renderList(ids) {
    const top = list.scrollTop;
    const fragment = document.createDocumentFragment();
    const groups = new Map();
    for (const pin of state.pins) {
      if (pin.kind === 'tag' && !pin.collapsed) groups.set(pin.key, []);
    }
    if (groups.size) {
      for (const note of library) {
        for (const tag of new Set(note.tags || [])) groups.get(tag)?.push(note);
      }
    }
    summary.textContent = '固定中　' + state.pins.length + '件';
    let changed = false;
    state.pins.forEach((pin, index) => {
      const card = byId('reference-card').content.firstElementChild.cloneNode(true);
      const title = card.querySelector('.pin-title');
      const text = card.querySelector('.pin-text');
      const pages = card.querySelector('.pin-pages');
      const isTag = pin.kind === 'tag';
      const label = isTag ? '#' + pin.key : getNoteTitle(ids.get(pin.key));
      title.firstElementChild.textContent = label;
      title.title = label;
      title.setAttribute('aria-expanded', String(!pin.collapsed));
      title.onclick = () => {
        pin.collapsed = !pin.collapsed;
        if (!pin.collapsed) state.selected = index;
        commit();
        const updated = list.children[index];
        (pin.collapsed ? updated.querySelector('.pin-title') : updated).scrollIntoView({block:'nearest'});
      };
      card.querySelector('.pin-remove').onclick = () => toggle(pin.kind, pin.key);
      const grip = card.querySelector('.pin-grip');
      grip.hidden = state.pins.length === 1;
      enableReorder(grip, index);
      const enlarge = card.querySelector('.pin-expand');
      enlarge.hidden = text.hidden = !!pin.collapsed;
      pages.hidden = !isTag || !!pin.collapsed;
      if (!pin.collapsed) {
        const notes = isTag ? groups.get(pin.key) : [ids.get(pin.key)];
        const position = Math.max(0, notes.findIndex(n => n.id === pin.current));
        const note = notes[position];
        if (isTag) {
          if (pin.current !== note.id) {
            pin.current = note.id;
            changed = true;
          }
          pages.querySelector('span').textContent = (position + 1) + ' / ' + notes.length;
          pages.querySelectorAll('button').forEach((button, i) => {
            const target = notes[position + (i ? 1 : -1)];
            button.disabled = !target;
            button.onclick = () => {
              pin.current = target.id;
              state.selected = index;
              commit();
              list.children[index].scrollIntoView({block:'nearest'});
            };
          });
        }
        detail.track(text, pin, visibleNote(note));
        enlarge.onclick = () => detail.open(text, visibleNote(note));
        const content = noteContent(note);
        // Avoid repeating a short, plain first line already visible in the heading.
        const first = content.firstChild;
        if (!isTag && label.length <= 18 && first?.nodeType === Node.TEXT_NODE &&
            first.textContent.trim() === label && first.nextSibling?.nodeName === 'BR') {
          first.nextSibling.remove();
          first.remove();
        }
        text.append(content);
      }
      fragment.append(card);
    });
    list.replaceChildren(fragment);
    list.scrollTop = top;
    if (changed) localStorage.setItem(key, JSON.stringify(state));
  }

  function movePin(from, to) {
    if (from === to || !state.pins[to]) return;
    const current = selected();
    const [item] = state.pins.splice(from, 1);
    state.pins.splice(to, 0, item);
    state.selected = state.pins.indexOf(current);
    commit();
    list.children[to]?.querySelector('.pin-grip').scrollIntoView({block:'nearest'});
  }

  function enableReorder(grip, index) {
    grip.onkeydown = event => {
      if (!['ArrowUp','ArrowDown'].includes(event.key)) return;
      event.preventDefault();
      const to = index + (event.key === 'ArrowUp' ? -1 : 1);
      movePin(index, to);
      list.children[to]?.querySelector('.pin-grip').focus();
    };
    let target = index;
    const clear = () => {
      for (const row of list.children) row.classList.remove('drop-before','drop-after');
    };
    grip.onpointerdown = event => {
      if (event.button !== 0) return;
      target = index;
      grip.setPointerCapture(event.pointerId);
      event.preventDefault();
    };
    grip.onpointermove = event => {
      if (!grip.hasPointerCapture(event.pointerId)) return;
      const y = event.clientY;
      const bounds = list.getBoundingClientRect();
      if (y < bounds.top + 16) list.scrollTop -= 12;
      if (y > bounds.bottom - 16) list.scrollTop += 12;
      clear();
      target = 0;
      for (const row of list.children) {
        if (row.getBoundingClientRect().bottom > y) break;
        target++;
      }
      target = Math.min(target, list.children.length - 1);
      if (target !== index) list.children[target].classList.add(target < index ? 'drop-before' : 'drop-after');
    };
    grip.onpointerup = event => {
      if (!grip.hasPointerCapture(event.pointerId)) return;
      grip.onpointermove(event);
      clear();
      movePin(index, target);
    };
    grip.onlostpointercapture = clear;
  }

  function showPage(index) {
    const pin = selected();
    const note = group[index];
    if (pin.kind === 'tag' && pin.current !== note.id) {
      pin.current = note.id;
      localStorage.setItem(key, JSON.stringify(state));
    }
    byId('reference-pages').hidden = pin.kind !== 'tag';
    byId('reference-count').textContent = (index + 1) + ' / ' + group.length;
    byId('reference-prev').disabled = index === 0;
    byId('reference-next').disabled = index === group.length - 1;
    if (shown?.id !== note.id || shown?.text !== note.text) {
      body.replaceChildren(noteContent(note));
    }
    shown = note;
    detail.track(body, pin, visibleNote(note));
    expand.onclick = () => detail.open(body, visibleNote(note));
    detail.restore(body);
  }

  source.onchange = () => {
    state.selected = source.selectedIndex;
    commit();
    byId('input').focus();
  };
  byId('reference-unpin').onclick = () => toggle(selected().kind, selected().key);
  function step(delta) {
    const pin = selected();
    const index = group.findIndex(n => n.id === pin.current) + delta;
    if (group[index]) {
      detail.remember(body);
      showPage(index);
    }
  }
  byId('reference-prev').onclick = () => step(-1);
  byId('reference-next').onclick = () => step(1);
  // Clicking a paging button should not move the caret out of an unfinished draft.
  panel.addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); });

  const sizeKey = key + '.height';
  let ratio = Number(localStorage.getItem(sizeKey)) || 0.45;
  function resize(value = ratio) {
    if (panel.hidden) return;
    const height = window.innerHeight;
    const max = Math.max(108, height - 300);
    const pixels = Math.round(Math.min(max, Math.max(108, height * value)));
    const folded = !list.hidden && state.pins.every(pin => pin.collapsed);
    panel.classList.toggle('folded', folded);
    panel.style.height = folded ? 'auto' : pixels + 'px';
    panel.style.maxHeight = pixels + 'px';
    split.tabIndex = folded ? -1 : 0;
    split.setAttribute('aria-valuenow', Math.round(pixels / height * 100));
    return pixels / height;
  }
  window.addEventListener('resize', () => resize());
  let grabOffset = 0;
  split.onpointerdown = e => {
    if (e.button !== 0 || panel.classList.contains('folded')) return;
    grabOffset = e.clientY - panel.getBoundingClientRect().top;
    split.setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  split.onpointermove = e => {
    if (split.hasPointerCapture(e.pointerId)) ratio = resize(1 - (e.clientY - grabOffset) / innerHeight);
  };
  split.onpointerup = split.onpointermove;
  split.onlostpointercapture = () => localStorage.setItem(sizeKey, ratio);
  split.onkeydown = e => {
    if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    ratio = resize(resize() + (e.key === 'ArrowUp' ? 0.05 : -0.05));
    localStorage.setItem(sizeKey, ratio);
  };
  return api;
})();
