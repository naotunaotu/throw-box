const input = document.getElementById('input');
const addNoteButton = document.getElementById('add-note');
if (window.electronAPI.getExportStatus) {
  const warning = document.getElementById('export-warning');
  const show = state => {
    warning.hidden = !state.failed;
    warning.textContent = state.failed ? 'PC内に保存済み · 未書き出し ' + state.failed + ' 件　再試行' : '';
  };
  window.electronAPI.onExportStatus(show);
  window.electronAPI.getExportStatus().then(show);
  warning.onclick = async () => {
    warning.disabled = true;
    try { show(await window.electronAPI.retryExport()); }
    finally { warning.disabled = false; }
  };
}
const closeButton = document.getElementById('close');
const openManagerButton = document.getElementById('open-manager');
const categoryChips = document.getElementById('category-chips');
const composerTagsInput = document.getElementById('composer-tags-input');
const saveStatus = document.getElementById('save-status');
const clearDraftButton = document.getElementById('clear-draft');
const recentNoteChips = document.getElementById('recent-note-chips');
const appendPreview = document.getElementById('append-preview');
const appendPreviewBody = document.getElementById('append-preview-body');

let libraryTags = [];
let recentNotes = [];
let isLibraryLocked = false;
let appendTargetId = null;
let draftTimer = null;
let commitAnimating = false;
let submitting = false;

const DRAFT_STORAGE_KEY = 'brain-anchor-panel-draft-v1';
const RECENT_TAG_STORAGE_KEY = 'brain-anchor-recent-tags-v1';
const RECENT_TAG_LIMIT = 6;
const THEMES = new Set(['dark', 'light']);

function normalizeTheme(theme) {
  return THEMES.has(theme) ? theme : 'dark';
}

function applyTheme(theme) {
  document.body.dataset.theme = normalizeTheme(theme);
}

function normalizeTag(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  return text.replace(/^[#＃]+/, '').trim();
}

function parseTagsText(value) {
  const parts = String(value || '')
    .split(/[\s,]+/)
    .map((part) => normalizeTag(part))
    .filter(Boolean);
  return Array.from(new Set(parts));
}

function isInlineTagCandidate(rawTag, hash = '#') {
  const value = normalizeTag(rawTag);
  if (!value) return false;
  if (/^[0-9０-９]+$/.test(value)) return false;
  if (hash === '#' && /^(?:[0-9a-f]{6}(?:[0-9a-f]{2})?|(?:(?=.*\d)[0-9a-f]{3,4}|([a-f])\1{2,3}))$/i.test(value)) {
    return false;
  }
  if (!/[\p{L}\p{N}]/u.test(value)) return false;
  return true;
}

function extractInlineTagsFromHtml(html) {
  const plain = String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(div|p|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n+/g, '\n');
  const tags = [];
  for (const match of plain.matchAll(/(?:^|[\s\u3000])([#＃])([^\s#＃.,!?;:()[\]{}"'<>。、]+)/g)) {
    const [, hash, rawTag] = match;
    if (!isInlineTagCandidate(rawTag, hash)) continue;
    tags.push(normalizeTag(rawTag));
  }
  return Array.from(new Set(tags));
}

function stripInlineTagsFromHtml(html) {
  return String(html || '')
    .replace(/&nbsp;/gi, '\u00a0')
    .replace(/(^|[\s\u3000>])([#＃])([^\s#＃.,!?;:()[\]{}"'<>。、]+)/g, (match, lead, hash, rawTag) => (
      isInlineTagCandidate(rawTag, hash) ? lead : match
    ))
    .replace(/[ \t]{2,}/g, ' ');
}

function decodeHtmlEntities(value) {
  return String(value || '').replace(
    /&(?:amp|lt|gt|quot|apos|nbsp);|&#(?:x[0-9a-f]+|[0-9]+);/gi,
    (entity) => {
      const names = {
        '&amp;': '&',
        '&lt;': '<',
        '&gt;': '>',
        '&quot;': '"',
        '&apos;': "'",
        '&nbsp;': ' '
      };
      const lower = entity.toLowerCase();
      if (names[lower]) return names[lower];
      const num = lower[2] === 'x' ? parseInt(lower.slice(3, -1), 16) : parseInt(lower.slice(2, -1), 10);
      return num > 0 && num <= 0x10ffff ? String.fromCodePoint(num) : '';
    }
  );
}

function toPlainText(html) {
  const raw = String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(?:div|p|li|tr|h[1-6])\b[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, ' ');
  return decodeHtmlEntities(raw)
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function getNoteTitle(note) {
  const plain = toPlainText(note?.text || '');
  const first = (plain.split('\n')[0] || '').trim();
  if (first) return first;
  if (/<img\b/i.test(String(note?.text || ''))) return '(画像)';
  return '無題';
}

function shortenTitle(text, maxChars = 5) {
  const src = String(text || '');
  return src.length > maxChars ? `${src.slice(0, maxChars)}…` : src;
}

function getNotePreview(note) {
  const rawHtml = String(note?.text || '');
  const segments = rawHtml.split(/<div[^>]*class="append-marker"[^>]*>[\s\S]*?<\/div>/gi);
  const lines = [];
  segments.forEach((segment, segIndex) => {
    const segLines = toPlainText(segment)
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    if (segLines.length === 0) {
      if (/<img\b/i.test(segment)) {
        lines.push(segIndex === 0 ? '(画像)' : '> (画像)');
      }
      return;
    }
    if (segIndex === 0) {
      lines.push(...segLines);
    } else {
      lines.push(`> ${segLines[0]}`, ...segLines.slice(1));
    }
  });
  if (lines.length === 0) return '(本文なし)';
  if (lines.length <= 6) return lines.join('\n');
  const head = lines.slice(0, 2);
  const tail = lines.slice(-3);
  return [...head, '・・・', ...tail].join('\n');
}

function tagsToInput(tags) {
  return (tags || []).map((tag) => `#${tag}`).join(' ');
}

function getCurrentTags() {
  return parseTagsText(composerTagsInput.value);
}

function getCurrentTagsForChipClick() {
  const raw = String(composerTagsInput.value || '');
  if (!raw) return [];
  if (document.activeElement !== composerTagsInput) {
    return getCurrentTags();
  }
  const trailingTyping = !/[\s,]$/.test(raw);
  const parts = raw.split(/[\s,]+/);
  if (trailingTyping && parts.length > 0) parts.pop();
  return Array.from(
    new Set(parts.map((part) => normalizeTag(part)).filter(Boolean))
  );
}

function getMergedTags() {
  const fromInput = getCurrentTags();
  const fromBody = extractInlineTagsFromHtml(input.innerHTML);
  return Array.from(new Set([...fromInput, ...fromBody]));
}

function orderedTags() {
  return [...new Set([...loadRecentTags().filter(tag => libraryTags.includes(tag)), ...libraryTags])];
}

const tagCompletion = attachTagCompletion(input, orderedTags);

function setCurrentTags(tags) {
  composerTagsInput.value = tagsToInput(tags);
  renderTagChips();
}

function applyTagFromChip(tag) {
  if (tagCompletion.open) {
    tagCompletion.choose(tag);
    return;
  }
  const next = getCurrentTagsForChipClick();
  const idx = next.indexOf(tag);
  if (idx >= 0) next.splice(idx, 1);
  else next.push(tag);
  setCurrentTags(next);
  scheduleDraftSave();
  tagCompletion.close();
  input.focus();
}

function loadRecentTags() {
  try {
    const raw = localStorage.getItem(RECENT_TAG_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((tag) => normalizeTag(tag)).filter(Boolean);
  } catch {
    return [];
  }
}

function saveRecentTags(tags) {
  try {
    localStorage.setItem(RECENT_TAG_STORAGE_KEY, JSON.stringify(tags));
  } catch {
    // ignore storage errors
  }
}

function touchRecentTags(tags) {
  if (!Array.isArray(tags) || tags.length === 0) return;
  const next = [...tags, ...loadRecentTags()]
    .map((tag) => normalizeTag(tag))
    .filter(Boolean)
    .filter((tag, index, arr) => arr.indexOf(tag) === index)
    .slice(0, RECENT_TAG_LIMIT);
  saveRecentTags(next);
}

function pruneRecentTagsByLibrary() {
  if (!Array.isArray(libraryTags) || libraryTags.length === 0) {
    saveRecentTags([]);
    return [];
  }
  const allowed = new Set(libraryTags.map((tag) => normalizeTag(tag)).filter(Boolean));
  const next = loadRecentTags().filter((tag) => allowed.has(tag));
  saveRecentTags(next);
  return next;
}

function setSaveStatus(text, state = '') {
  saveStatus.textContent = text;
  saveStatus.classList.remove('dirty', 'saved', 'error');
  if (state) saveStatus.classList.add(state);
}

function setAppendTarget(note) {
  const nextId = note?.id || null;
  const changed = appendTargetId !== nextId;
  appendTargetId = nextId;
  const enabled = !!appendTargetId;
  document.body.classList.toggle('append-mode', enabled);
  if (addNoteButton) addNoteButton.textContent = enabled ? '追記' : 'メモ';
  if (changed && !hasContent()) {
    setSaveStatus('未保存');
  }
  if (!appendPreview) return;
  if (!enabled) {
    appendPreview.classList.add('hidden');
  } else {
    appendPreview.classList.remove('hidden');
    if (appendPreviewBody) appendPreviewBody.textContent = getNotePreview(note);
  }
  renderRecentNoteChips();
}

function playComposerCommitAnimation() {
  if (commitAnimating) return Promise.resolve();
  commitAnimating = true;
  return new Promise((resolve) => {
    input.classList.remove('commit-slide');
    void input.offsetWidth;
    input.classList.add('commit-slide');
    setTimeout(() => {
      input.classList.remove('commit-slide');
      commitAnimating = false;
      resolve();
    }, 210);
  });
}

function clearDraft() {
  try {
    localStorage.removeItem(DRAFT_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

function resetComposerForNewNote() {
  tagCompletion.close();
  if (draftTimer) clearTimeout(draftTimer);
  input.innerHTML = '';
  setCurrentTags([]);
}

function persistDraftNow() {
  try {
    const html = input.innerHTML.trim();
    const tags = getMergedTags();
    const hasImage = !!input.querySelector('img');
    const hasText = input.textContent.trim().length > 0;
    if (!hasText && !hasImage && tags.length === 0) {
      clearDraft();
      setSaveStatus('未保存');
      return;
    }
    localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify({ html, tags, savedAt: Date.now() }));
    setSaveStatus('下書き保存済み', 'saved');
  } catch {
    setSaveStatus('下書き保存失敗');
  }
}

function scheduleDraftSave() {
  if (draftTimer) clearTimeout(draftTimer);
  setSaveStatus('編集中...', 'dirty');
  draftTimer = setTimeout(() => {
    persistDraftNow();
  }, 300);
}

function restoreDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) {
      setSaveStatus('未保存');
      return;
    }
    const draft = JSON.parse(raw);
    if (!draft || typeof draft !== 'object') {
      clearDraft();
      setSaveStatus('未保存');
      return;
    }
    const html = typeof draft.html === 'string' ? draft.html : '';
    const tags = Array.isArray(draft.tags) ? draft.tags.map((tag) => normalizeTag(tag)).filter(Boolean) : [];
    if (!html.trim() && tags.length === 0) {
      setSaveStatus('未保存');
      return;
    }
    input.innerHTML = html;
    setCurrentTags(tags);
    setSaveStatus('下書きを復元しました', 'saved');
  } catch {
    setSaveStatus('未保存');
  }
}

function hasContent() {
  const text = input.textContent.trim();
  return text.length > 0 || !!input.querySelector('img');
}

function buildItem() {
  const tags = getMergedTags();
  return {
    id: crypto.randomUUID(),
    text: stripInlineTagsFromHtml(input.innerHTML).trim(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    tags
  };
}

async function addItem(pinAfterSave = false) {
  if (submitting || !hasContent()) return;

  // 送信内容を先に確保（クリア後に参照しないように）
  const wasAppend = !!appendTargetId;
  const targetId = appendTargetId;
  let appendHtml = null;
  let item = null;
  if (wasAppend) {
    appendHtml = stripInlineTagsFromHtml(input.innerHTML).trim();
    if (!appendHtml) return;
  } else {
    item = buildItem();
  }
  const mergedTags = getMergedTags();
  let savedNotes;
  const submittedHtml = input.innerHTML;
  const submittedTags = composerTagsInput.value;
  submitting = true;
  try {
    if (wasAppend) {
      await window.electronAPI.appendNote({ id: targetId, html: appendHtml, tags: mergedTags });
    } else {
      savedNotes = await window.electronAPI.addItem(item);
      touchRecentTags(item.tags);
    }
  } catch {
    if (draftTimer) clearTimeout(draftTimer);
    persistDraftNow();
    setSaveStatus(wasAppend ? '追記できませんでした。追記先とロック状態を確認してください。' : '保存できませんでした。もう一度お試しください。', 'error');
    return;
  } finally {
    submitting = false;
  }
  if (pinAfterSave === true && !wasAppend) {
    PanelPins.setNotes(savedNotes);
    PanelPins.toggle('note', item.id);
  }
  if (input.innerHTML !== submittedHtml || composerTagsInput.value !== submittedTags) return;

  playComposerCommitAnimation();
  resetComposerForNewNote();
  clearDraft();
  if (document.activeElement !== input) {
    requestAnimationFrame(() => {
      focusComposerInput();
    });
  }

  setSaveStatus(wasAppend ? '追記済み' : '保存済み', 'saved');
  renderTagChips();
}

function renderRecentNoteChips() {
  if (!recentNoteChips) return;
  recentNoteChips.innerHTML = '';
  recentNotes.slice(0, 3).forEach((note) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'recent-note-chip';
    const isActive = appendTargetId === note.id;
    const isLocked = !!(note.locked || isLibraryLocked);
    if (isActive) btn.classList.add('active');
    const fullTitle = getNoteTitle(note);
    btn.textContent = shortenTitle(fullTitle, 5);
    btn.title = isLocked ? `${fullTitle}（ロック中）` : fullTitle;
    if (isLocked && !isActive) {
      btn.disabled = true;
    }
    btn.addEventListener('click', () => {
      if (appendTargetId === note.id) {
        setAppendTarget(null);
        return;
      }
      if (note.locked || isLibraryLocked) return;
      setAppendTarget(note);
    });
    recentNoteChips.appendChild(btn);
  });
}

function renderTagChips() {
  const selectedTags = getCurrentTags();
  const selectedSet = new Set(selectedTags);
  const visible = orderedTags().slice(0, 5);

  categoryChips.innerHTML = '';
  if (visible.length === 0) return;

  visible.forEach((tag) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'category-chip';
    if (selectedSet.has(tag)) button.classList.add('active');
    button.textContent = '#' + tag;
    button.addEventListener('mousedown', event => event.preventDefault());
    button.addEventListener('click', () => applyTagFromChip(tag));
    categoryChips.appendChild(button);
  });
}

function insertHtmlAtCursor(html) {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) {
    input.innerHTML += html;
    return;
  }
  const range = selection.getRangeAt(0);
  range.deleteContents();
  const temp = document.createElement('div');
  temp.innerHTML = html;
  const fragment = document.createDocumentFragment();
  let node;
  while ((node = temp.firstChild)) fragment.appendChild(node);
  range.insertNode(fragment);
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
}

async function handlePaste(event) {
  const items = event.clipboardData?.items;
  if (!items) return;
  const imageItem = Array.from(items).find((item) => item.type.startsWith('image/'));
  if (imageItem) {
    event.preventDefault();
    const file = imageItem.getAsFile();
    if (!file) return;
    const arrayBuffer = await file.arrayBuffer();
    const result = await window.electronAPI.saveImage(arrayBuffer, file.type);
    if (!result || !result.path) return;
    const fileUrl = `file:///${result.path.replace(/\\/g, '/').replace(/ /g, '%20')}`;
    insertHtmlAtCursor(`<img src="${fileUrl}" alt="image" />`);
    scheduleDraftSave();
    return;
  }
  const text = event.clipboardData.getData('text/plain');
  if (text) {
    event.preventDefault();
    document.execCommand('insertText', false, text);
    scheduleDraftSave();
  }
}

addNoteButton.addEventListener('click', () => addItem());

const captureButton = document.getElementById('capture-screen');
captureButton.addEventListener('mousedown', event => event.preventDefault());
captureButton.addEventListener('click', async () => {
  captureButton.disabled = true;
  const selection = window.getSelection();
  const range = selection.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
  try {
    const url = await window.electronAPI.capturePanelScreen();
    if (!url) throw new Error();
    const image = document.createElement('img');
    image.src = url;
    image.alt = 'スクリーンショット';
    input.focus();
    const insert = range && input.contains(range.commonAncestorContainer) ? range : document.createRange();
    if (insert !== range) insert.selectNodeContents(input);
    insert.collapse(false);
    insert.insertNode(image);
    insert.setStartAfter(image);
    insert.collapse(true);
    selection.removeAllRanges();
    selection.addRange(insert);
    persistDraftNow();
  } catch {
    setSaveStatus('画面を撮影できませんでした。画面収録の権限を確認してください。');
  } finally {
    captureButton.disabled = false;
  }
});

input.addEventListener('keydown', (event) => {
  if (event.isComposing) return;
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    addItem();
  }
});

input.addEventListener('input', () => {
  scheduleDraftSave();
});

input.addEventListener('paste', handlePaste);

composerTagsInput.addEventListener('input', () => {
  renderTagChips();
  scheduleDraftSave();
});

composerTagsInput.addEventListener('keydown', (event) => {
  if (event.isComposing) return;
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    addItem();
  }
});

composerTagsInput.addEventListener('blur', () => {
  const tags = getCurrentTags();
  touchRecentTags(tags);
  setCurrentTags(tags);
});

function closePanel() {
  if (!hasContent()) setAppendTarget(null);
  persistDraftNow();
  window.electronAPI.hidePanel();
}

closeButton.addEventListener('click', closePanel);

window.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  if (document.body.classList.contains('hidden')) return;
  if (tagCompletion.open) return;
  if (document.querySelector('#pin-picker:popover-open')) return;
  if (!document.getElementById('pin-detail')?.hidden) return;
  event.preventDefault();
  closePanel();
});

openManagerButton.addEventListener('click', () => {
  window.electronAPI.openManager();
});


clearDraftButton.addEventListener('click', () => {
  resetComposerForNewNote();
  clearDraft();
  setSaveStatus('下書きをクリアしました', 'saved');
});

function focusComposerInput() {
  input.focus();
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(input);
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
}

window.electronAPI.onPanelShow(() => {
  document.body.classList.remove('hidden');
  requestAnimationFrame(() => {
    focusComposerInput();
  });
});

window.electronAPI.onPanelFocusInput(() => {
  requestAnimationFrame(() => {
    if (!document.querySelector('#pin-picker:popover-open')) focusComposerInput();
  });
});

window.electronAPI.onPanelHide(() => {
  tagCompletion.close();
  PanelPins.closePicker();
  PanelPins.onHide();
  if (!hasContent()) setAppendTarget(null);
  persistDraftNow();
  document.body.classList.add('hidden');
});

window.electronAPI.onThemeUpdated((payload) => {
  applyTheme(payload?.theme);
});

async function loadLibrary() {
  const data = await window.electronAPI.getLibrary();
  isLibraryLocked = !!data.libraryLocked;
  PanelPins.setNotes(data.notes || [], data.libraryLocked);
  const noteList = Array.isArray(data.notes) ? [...data.notes] : [];
  recentNotes = noteList
    .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0))
    .slice(0, 3);
  if (appendTargetId) {
    const updatedTarget = recentNotes.find((note) => note.id === appendTargetId);
    if (!updatedTarget) {
      setAppendTarget(null);
    } else if (appendPreviewBody) {
      appendPreviewBody.textContent = getNotePreview(updatedTarget);
    }
  }
  renderRecentNoteChips();
  const rawTags = Array.isArray(data.tags)
    ? data.tags
    : (data.notes || []).flatMap((note) => (Array.isArray(note.tags) ? note.tags : []));
  libraryTags = Array.from(new Set(rawTags.map((tag) => normalizeTag(tag)).filter(Boolean)));
  pruneRecentTagsByLibrary();
  renderTagChips();
}

window.electronAPI.onLibraryUpdated(() => {
  loadLibrary();
});

window.addEventListener('beforeunload', () => {
  persistDraftNow();
});

restoreDraft();
loadLibrary();
window.electronAPI.getTheme().then((theme) => {
  applyTheme(theme);
});
