// The detail editor is separate from the composer and survives library refreshes.
function createPinDetail({panel, noteContent, refresh}) {
  const $ = id => document.getElementById(id);
  const detail = $('pin-detail');
  const doc = $('pin-document');
  const status = $('pin-state');
  const edit = $('pin-edit');
  const error = $('pin-error');
  const scrollKey = 'throw-box.pin-scroll.v1';
  let positions = new Map();
  try { positions = new Map(JSON.parse(localStorage.getItem(scrollKey))); } catch {}
  let positionTimer, session;
  function persist() {
    clearTimeout(positionTimer);
    localStorage.setItem(scrollKey, JSON.stringify([...positions].slice(-500)));
  }
  function remember(node) {
    if (node === doc && session?.clampedTop === node.scrollTop) return;
    const id = node.dataset.position;
    if (!id || !node.clientHeight) return;
    positions.delete(id);
    if (node.scrollTop) positions.set(id, node.scrollTop);
    clearTimeout(positionTimer);
    positionTimer = setTimeout(persist, 200);
  }
  function restore(node) {
    const id = node.dataset.position;
    const top = positions.get(id) || 0;
    node.scrollTop = top;
    for (const image of node.querySelectorAll('img')) {
      if (!image.complete && top) image.onload = () => {
        if (node.dataset.position === id && positions.get(id) === top) node.scrollTop = top;
      };
    }
  }
  panel.addEventListener('scroll', event => {
    const node = event.target;
    if (node === doc && session && doc.scrollTop !== session.clampedTop) delete session.clampedTop;
    if (node.dataset?.position && (!session || node === doc)) remember(node);
  }, true);
  window.addEventListener('beforeunload', persist);

  function track(node, pin, note) {
    node.dataset.position = JSON.stringify([pin.kind, pin.key, note.id]);
    node.title = note.locked ? 'ロック中' : 'ダブルクリックで編集';
    node.ondblclick = event => {
      if (!note.locked) open(node, note, event);
    };
  }
  function open(node, note, event) {
    if (session) return;
    const offset = event && event.clientY - node.getBoundingClientRect().top;
    remember(node);
    const nodeScroll = node.scrollTop;
    session = {id:note.id, tags:note.tags, base:note.text || '', locked:note.locked};
    doc.dataset.position = node.dataset.position;
    doc.replaceChildren(noteContent(note));
    detail.hidden = false;
    panel.classList.add('show-detail');
    edit.hidden = !!note.locked;
    edit.textContent = '編集';
    status.textContent = note.locked ? 'ロック中' : '一時拡大';
    restore(doc);
    if (doc.scrollTop < nodeScroll) session.clampedTop = doc.scrollTop;
    if (event) startEdit(event.clientX, doc.getBoundingClientRect().top + offset);
    else doc.focus({preventScroll:true});
  }
  function startEdit(x, y) {
    const s = session;
    if (!s || s.editing || s.locked) return;
    s.editing = true;
    // Use the complete stored markup, including the first line and append markers.
    const top = doc.scrollTop;
    doc.innerHTML = s.base;
    s.saved = doc.innerHTML;
    doc.contentEditable = 'true';
    doc.focus({preventScroll:true});
    doc.scrollTop = top;
    const range = Number.isFinite(x) && document.caretRangeFromPoint(x, y);
    if (range && doc.contains(range.startContainer)) {
      const selection = getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    }
    edit.textContent = '完了';
    status.textContent = '編集中';
  }
  function fail(message) {
    error.hidden = false;
    error.querySelector('span').textContent = message;
    status.textContent = '未保存';
  }
  async function save(s) {
    if (s !== session || !s.editing) return true;
    clearTimeout(s.timer);
    if (s.pending) return s.pending;
    if (s.composing) return false;
    s.pending = (async () => {
      try {
        while (s === session && s.saved !== doc.innerHTML) {
          if (s.composing) return false;
          const text = doc.innerHTML;
          status.textContent = '保存中…';
          const saved = await window.electronAPI.updateNote({id:s.id, text, expectedText:s.base});
          if (!saved) {
            fail('元のメモが変更・削除されたか、ロックされています。上書きを止めました。');
            return false;
          }
          s.saved = s.base = text;
        }
        error.hidden = true;
        status.textContent = '保存済み';
        return true;
      } catch {
        fail('保存できませんでした。「完了」で再試行できます。');
        return false;
      }
    })();
    try { return await s.pending; }
    finally { s.pending = null; }
  }
  function close() {
    remember(doc);
    clearTimeout(session.timer);
    session = null;
    doc.contentEditable = 'false';
    delete doc.dataset.position;
    doc.replaceChildren();
    detail.hidden = true;
    error.hidden = true;
    panel.classList.remove('show-detail');
    refresh();
  }
  async function finish() {
    const s = session;
    if (!s || s.copying || !(await save(s)) || s !== session) return;
    if (!s.editing || s.saved === doc.innerHTML) close();
  }
  function schedule() {
    const s = session;
    if (!s?.editing || s.composing) return;
    clearTimeout(s.timer);
    status.textContent = '編集中';
    s.timer = setTimeout(() => save(s), 350);
  }
  doc.oninput = schedule;
  doc.oncompositionstart = () => { if (session) session.composing = true; };
  doc.oncompositionend = () => {
    if (!session) return;
    session.composing = false;
    if (document.body.classList.contains('hidden')) finish();
    else schedule();
  };
  doc.onpaste = e => {
    if (!session?.editing) return;
    e.preventDefault();
    const plain = e.clipboardData.getData('text/plain');
    if (plain) document.execCommand('insertText', false, plain);
  };
  doc.ondrop = e => e.preventDefault();
  doc.ondblclick = e => startEdit(e.clientX, e.clientY);
  doc.onkeydown = e => {
    if (e.isComposing) return;
    if (e.key === 'Escape' || (e.ctrlKey && e.key === 'Enter')) {
      e.preventDefault();
      finish();
    }
  };
  $('pin-return').onclick = finish;
  edit.onclick = () => session.editing ? finish() : startEdit();
  $('pin-discard').onclick = () => {
    if (!session.pending && !session.copying && confirm('未保存の変更を破棄しますか？')) close();
  };
  $('pin-copy').onclick = async () => {
    const s = session;
    if (s.pending || s.copying) return;
    clearTimeout(s.timer);
    s.copying = true;
    doc.contentEditable = 'false';
    try {
      const id = crypto.randomUUID();
      const created = await window.electronAPI.createNote({id, text:doc.innerHTML, tags:s.tags});
      if (!created.some(note => note.id === id)) throw new Error('Copy failed');
      close();
    } catch {
      s.copying = false;
      doc.contentEditable = 'true';
      fail('別のメモに保存できませんでした。本文をコピーして残してください。');
    }
  };
  return {
    track, restore, remember, open,
    get active() { return !!session; },
    sync(notes, locked) {
      if (!session) return;
      const current = notes.find(n => n.id === session.id);
      const unavailable = !current || locked || current.locked;
      if (!session.editing) {
        if (!current || current.text !== session.base || !!unavailable !== !!session.locked) close();
      } else if (unavailable && !session.copying) {
        doc.contentEditable = 'false';
        if (session.saved === doc.innerHTML && !session.pending) close();
        else fail('削除またはロックされたため、変更を保存できません。');
      } else if (!session.copying) {
        doc.contentEditable = 'true';
      }
    },
    onHide() { if (session) finish(); persist(); }
  };
}
