const tagList = document.getElementById('tag-list');
const noteList = document.getElementById('note-list');
const editor = document.getElementById('editor');
const selectedTagChips = document.getElementById('selected-tag-chips');
const suggestedTagChips = document.getElementById('suggested-tag-chips');
const noteTitle = document.getElementById('note-title');
const searchInput = document.getElementById('search');
const newNoteButton = document.getElementById('new-note');
const exportTagsButton = document.getElementById('export-tags');
const deleteNoteButton = document.getElementById('delete-note');
const exportTxtButton = document.getElementById('export-txt');
const toggleSelectButton = document.getElementById('toggle-select');
const bulkLockButton = document.getElementById('bulk-lock');
const bulkDeleteButton = document.getElementById('bulk-delete');
const sortOrderSelect = document.getElementById('sort-order');
const themeSelectManager = document.getElementById('theme-select-manager');
const settingsToggle = document.getElementById('settings-toggle');
const settingsPopover = document.getElementById('settings-popover');
const tagFilterPopover = document.getElementById('tag-filter-popover');
const tagChipSearchInput = document.getElementById('tag-chip-search');
const tagDeleteToggle = document.getElementById('tag-delete-toggle');
const tagDeleteApply = document.getElementById('tag-delete-apply');
const noteLockButton = document.getElementById('note-lock');
const winMinimizeButton = document.getElementById('win-minimize');
const winMaximizeButton = document.getElementById('win-maximize');
const winCloseButton = document.getElementById('win-close');
const imageViewer = document.getElementById('image-viewer');
const imageViewerImg = document.getElementById('image-viewer-img');
const selectionTagHint = document.getElementById('selection-tag-hint');
const readView = document.getElementById('read-view');
const toggleReadModeButton = document.getElementById('toggle-read-mode');
let readMode = false;
let virtualReadView = null;
let readViewFilter = null;
const autoStartCheckbox = document.getElementById('auto-start-checkbox');
const selectExportDirButton = document.getElementById('select-export-dir');
const clearExportDirButton = document.getElementById('clear-export-dir');
const exportDirPath = document.getElementById('export-dir-path');
const exportFormatSelect = document.getElementById('export-format-select');

let notes = [];
let tags = [];
let activeTag = 'all';
let activeNoteId = null;
let activeNoteUpdatedAt = null;
let saveTimer = null;
let selectionMode = false;
const selectedNoteIds = new Set();
let sortOrder = 'updated-desc';
let manualTags = [];
let tagDeleteMode = false;
const selectedTagIds = new Set();
let tagUsageCounts = new Map();
const deferredUnusedTags = new Set();

const THEMES = new Set(['dark', 'light']);
const SORT_LABELS_FULL = {
  'updated-desc': '更新日 (新しい順)',
  'created-desc': '作成日 (新しい順)',
  'created-asc': '作成日 (古い順)'
};
const SORT_LABELS_COMPACT = {
  'updated-desc': '更新↓',
  'created-desc': '作成↓',
  'created-asc': '作成↑'
};

function normalizeTheme(theme) {
  return THEMES.has(theme) ? theme : 'dark';
}

function applyTheme(theme) {
  document.body.dataset.theme = normalizeTheme(theme);
}

function applySelectLabels(selectEl, labels) {
  if (!selectEl) return;
  Array.from(selectEl.options).forEach((option) => {
    const next = labels[option.value];
    if (next) option.textContent = next;
  });
}

function updateCompactSelectLabels() {
  const compact = window.innerWidth <= 980;
  applySelectLabels(sortOrderSelect, compact ? SORT_LABELS_COMPACT : SORT_LABELS_FULL);
}

function normalizeTag(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  return text.replace(/^[#＃]+/, '').trim();
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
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
  const plain = toPlainText(html);
  const parsed = [];
  for (const match of plain.matchAll(/(?:^|[\s\u3000])([#＃])([^\s#＃.,!?;:()[\]{}"'<>。、]+)/g)) {
    const [, hash, rawTag] = match;
    if (!isInlineTagCandidate(rawTag, hash)) continue;
    parsed.push(normalizeTag(rawTag));
  }
  return Array.from(new Set(parsed));
}

function mergeTags(...groups) {
  const merged = [];
  for (const group of groups) {
    if (!Array.isArray(group)) continue;
    for (const tag of group) {
      const norm = normalizeTag(tag);
      if (!norm || merged.includes(norm)) continue;
      merged.push(norm);
    }
  }
  return merged;
}

function getEditorBodyHtml() {
  return editor.innerHTML;
}

function stripInlineTagsFromHtml(html) {
  return String(html || '')
    .replace(/&nbsp;/gi, '\u00a0')
    .replace(/(^|[\s\u3000>])([#＃])([^\s#＃.,!?;:()[\]{}"'<>。、]+)/g, (match, lead, hash, rawTag) => (
      isInlineTagCandidate(rawTag, hash) ? lead : match
    ))
    .replace(/[ \t]{2,}/g, ' ');
}

const editorInlineTags = document.getElementById('editor-inline-tags');

function renderEditorContentWithTags(bodyHtml, currentTags) {
  const safeBody = String(bodyHtml || '')
    .replace(/<div class="inline-tag-line"[\s\S]*?<\/div>/gi, '')
    .trim();
  editor.innerHTML = safeBody;
  if (!editorInlineTags) return;
  const hasTags = Array.isArray(currentTags) && currentTags.length > 0 && !!safeBody;
  editorInlineTags.textContent = hasTags ? currentTags.map((tag) => `#${tag}`).join(' ') : '';
  editorInlineTags.classList.toggle('hidden', !hasTags);
}

function formatTime(timestamp) {
  if (!timestamp) return '';
  return new Date(timestamp).toLocaleString();
}

function toPlainText(html) {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(div|p|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n+/g, '\n')
    .trim();
}

function truncateText(text, maxLength) {
  const value = String(text ?? '');
  if (value.length <= maxLength) return value;
  return `${value.slice(0, maxLength)}…`;
}

function extractTitle(text) {
  const line = String(text ?? '').split('\n')[0];
  const trimmed = line.trim() || '無題';
  return truncateText(trimmed, 24);
}


function tagLabel(note) {
  if (!Array.isArray(note.tags) || note.tags.length === 0) return '未タグ';
  return note.tags.slice(0, 3).map((tag) => `#${tag}`).join(' ');
}

function buildTagIndex() {
  const set = new Set();
  const usage = new Map();
  for (const note of notes) {
    if (!Array.isArray(note.tags)) continue;
    for (const tag of note.tags) {
      const norm = normalizeTag(tag);
      if (!norm) continue;
      set.add(norm);
      usage.set(norm, (usage.get(norm) || 0) + 1);
    }
  }
  deferredUnusedTags.forEach((tag) => set.add(tag));
  tags = Array.from(set).sort((a, b) => a.localeCompare(b, 'ja'));
  tagUsageCounts = usage;
}

function deferRemovedTags(previousTags, nextTags) {
  const prev = (Array.isArray(previousTags) ? previousTags : [])
    .map((tag) => normalizeTag(tag))
    .filter(Boolean);
  const next = (Array.isArray(nextTags) ? nextTags : [])
    .map((tag) => normalizeTag(tag))
    .filter(Boolean);
  const nextSet = new Set(next);
  prev.forEach((tag) => {
    if (!nextSet.has(tag)) deferredUnusedTags.add(tag);
  });
  next.forEach((tag) => {
    if (deferredUnusedTags.has(tag)) deferredUnusedTags.delete(tag);
  });
}

function autoSelectTopNote() {
  if (selectionMode) return;
  if (matchMedia('(max-width: 820px)').matches) {
    document.body.classList.remove('compact-detail');
    return;
  }
  const first = noteList.querySelector('.note-card');
  if (!first) return;
  first.click();
}

function applyTagFromSearchInput() {
  if (!tagChipSearchInput) return;
  const q = normalizeTag(tagChipSearchInput.value).toLowerCase();
  if (!q) return;
  const exact = tags.find((tag) => tag.toLowerCase() === q);
  const partial = tags.find((tag) => tag.toLowerCase().includes(q));
  const target = exact || partial;
  if (!target) return;
  activeTag = target;
  renderTags();
  renderNotes();
  updateTitle();
  autoSelectTopNote();
}

function getEffectiveTags() {
  return mergeTags(manualTags, extractInlineTagsFromHtml(getEditorBodyHtml()));
}


async function commitInlineTags() {
  const noteId = activeNoteId;
  if (!noteId || isActiveNoteLocked()) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  const current = getActiveNote();
  const bodyHtml = getEditorBodyHtml();
  const mergedTags = getEffectiveTags();
  deferRemovedTags(current?.tags, mergedTags);
  const normalizedBody = stripInlineTagsFromHtml(bodyHtml).trim();
  manualTags = [...mergedTags];
  renderEditorContentWithTags(normalizedBody, mergedTags);
  notes = await window.electronAPI.updateNote({
    id: noteId,
    text: normalizedBody,
    tags: mergedTags
  });
  if (activeNoteId !== noteId) return;
  buildTagIndex();
  renderTags();
  renderEditorTagChips();
  renderNotes();
}

function renderEditorTagChips() {
  const inlineTags = extractInlineTagsFromHtml(getEditorBodyHtml());
  const effectiveTags = mergeTags(manualTags, inlineTags);
  const selectedSet = new Set(manualTags);
  const suggestionCandidates = mergeTags(tags, inlineTags);
  const unselectedSuggestions = suggestionCandidates.filter((tag) => !selectedSet.has(tag)).slice(0, 5);
  const container = selectedTagChips?.parentElement;
  if (container) {
    container.classList.toggle('hidden', effectiveTags.length === 0 && unselectedSuggestions.length === 0);
  }

  selectedTagChips.innerHTML = '';
  effectiveTags.slice(0, 5).forEach((tag) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'tag-chip';
    if (selectedSet.has(tag)) chip.classList.add('active');
    chip.textContent = `#${tag}`;
    chip.title = selectedSet.has(tag) ? 'クリックで外す' : '本文由来タグ';
    chip.addEventListener('click', async () => {
      if (isActiveNoteLocked()) return;
      manualTags = manualTags.filter((value) => value !== tag);
      renderEditorTagChips();
      await saveTags();
      focusEditorAtEnd();
    });
    selectedTagChips.appendChild(chip);
  });

  suggestedTagChips.innerHTML = '';
  unselectedSuggestions.forEach((tag) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'tag-chip';
    chip.textContent = `+ #${tag}`;
    chip.addEventListener('click', async () => {
      if (isActiveNoteLocked()) return;
      manualTags = mergeTags(manualTags, [tag]);
      renderEditorTagChips();
      await saveTags();
      focusEditorAtEnd();
    });
    suggestedTagChips.appendChild(chip);
  });
}

function applyFilter(list) {
  const query = searchInput.value.trim().toLowerCase();
  return list.filter((note) => {
    const noteTags = Array.isArray(note.tags) ? note.tags : [];
    if (activeTag === 'untagged' && noteTags.length > 0) return false;
    if (activeTag !== 'all' && activeTag !== 'untagged' && !noteTags.includes(activeTag)) return false;
    if (!query) return true;
    const haystack = `${toPlainText(note.text)} ${noteTags.join(' ')}`.toLowerCase();
    return haystack.includes(query);
  });
}

function renderTags() {
  tagList.innerHTML = '';
  const chipQuery = String(tagChipSearchInput?.value || '').trim().toLowerCase();
  if (tagFilterPopover) {
    tagFilterPopover.classList.toggle('hidden', tags.length === 0 && !tagDeleteMode && activeTag === 'all' && !chipQuery);
  }
  if (tagChipSearchInput) {
    tagChipSearchInput.classList.toggle('hidden', tags.length <= 8 && !chipQuery);
  }
  const rankedTags = [...tags].sort((a, b) => {
    const diff = (tagUsageCounts.get(b) || 0) - (tagUsageCounts.get(a) || 0);
    if (diff !== 0) return diff;
    return a.localeCompare(b, 'ja');
  });
  const baseTags = (!tagDeleteMode && !chipQuery)
    ? rankedTags.slice(0, 10)
    : tags;
  const items = [
    { id: 'all', name: 'すべて' },
    { id: 'untagged', name: '未タグ' },
    ...baseTags.map((tag) => ({ id: tag, name: `#${tag}` }))
  ].filter((item) => {
    if (!chipQuery) return true;
    return String(item.name).toLowerCase().includes(chipQuery);
  });

  items.forEach((item) => {
    const row = document.createElement('div');
    row.className = 'tag-item';
    if (item.id === activeTag) row.classList.add('active');
    let check = null;

    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = item.name;
    row.appendChild(name);

    if (tagDeleteMode && item.id !== 'all' && item.id !== 'untagged') {
      check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = selectedTagIds.has(item.id);
      check.title = `#${item.id} を削除対象にする`;
      check.addEventListener('click', (event) => {
        event.stopPropagation();
      });
      check.addEventListener('change', () => {
        if (check.checked) selectedTagIds.add(item.id);
        else selectedTagIds.delete(item.id);
        if (tagDeleteApply) {
          tagDeleteApply.disabled = selectedTagIds.size === 0;
        }
      });
      row.appendChild(check);
    }

    row.addEventListener('click', () => {
      if (tagDeleteMode) {
        if (item.id === 'all' || item.id === 'untagged') return;
        if (!check) return;
        check.checked = !check.checked;
        if (check.checked) selectedTagIds.add(item.id);
        else selectedTagIds.delete(item.id);
        if (tagDeleteApply) tagDeleteApply.disabled = selectedTagIds.size === 0;
        return;
      }
      activeTag = item.id;
      renderTags();
      renderNotes();
      updateTitle();
      if (readMode) renderReadView();
      else autoSelectTopNote();
    });

    row.addEventListener('dblclick', () => {
      if (!selectionMode) return;
      const targets = notes.filter((note) => {
        const noteTags = Array.isArray(note.tags) ? note.tags : [];
        if (item.id === 'all') return true;
        if (item.id === 'untagged') return noteTags.length === 0;
        return noteTags.includes(item.id);
      });
      const allSelected = targets.length > 0 && targets.every((note) => selectedNoteIds.has(note.id));
      targets.forEach((note) => {
        if (allSelected) selectedNoteIds.delete(note.id);
        else selectedNoteIds.add(note.id);
      });
      renderNotes();
      updateSelectionUI();
    });

    tagList.appendChild(row);
  });
}

const pinNote = document.getElementById('pin-note');
const pinTag = document.getElementById('pin-tag');

function paintPinButton(button, kind, key) {
  const pinned = PanelPins.has(kind, key);
  button.setAttribute('aria-pressed', String(pinned));
  button.textContent = kind === 'tag' ? (pinned ? 'タグ固定を解除' : 'タグを右に固定') : (pinned ? '固定を解除' : '右に固定');
  button.title = (kind === 'tag' ? '#' + key : 'このメモ') + (pinned ? 'の固定を解除' : 'を右パネルに固定');
}

function refreshPinButtons() {
  pinNote.disabled = !getActiveNote();
  paintPinButton(pinNote, 'note', activeNoteId);
  pinTag.hidden = activeTag === 'all' || activeTag === 'untagged' || !tags.includes(activeTag);
  paintPinButton(pinTag, 'tag', activeTag);
  document.querySelectorAll('[data-note-pin]').forEach(button => paintPinButton(button, 'note', button.dataset.notePin));
}

pinNote.onclick = () => PanelPins.toggle('note', activeNoteId);
pinTag.onclick = () => PanelPins.toggle('tag', activeTag);
PanelPins.onChange(refreshPinButtons);

function updateTitle() {
  refreshPinButtons();
  if (activeTag === 'all') {
    noteTitle.textContent = 'すべてのメモ';
    return;
  }
  if (activeTag === 'untagged') {
    noteTitle.textContent = '未タグ';
    return;
  }
  noteTitle.textContent = `#${activeTag}`;
}

function getSortedFilteredNotes() {
  const filtered = applyFilter(notes);
  return filtered.sort((a, b) => {
    if (a.pinned && !b.pinned) return -1;
    if (!a.pinned && b.pinned) return 1;
    if (sortOrder === 'created-asc') return (a.createdAt ?? 0) - (b.createdAt ?? 0);
    if (sortOrder === 'created-desc') return (b.createdAt ?? 0) - (a.createdAt ?? 0);
    return (b.updatedAt ?? 0) - (a.updatedAt ?? 0);
  });
}

function renderNotes() {
  noteList.innerHTML = '';
  const filtered = getSortedFilteredNotes();

  filtered.forEach((note) => {
    const card = document.createElement('div');
    card.className = 'note-card';
    if (note.id === activeNoteId) card.classList.add('active');
    if (selectedNoteIds.has(note.id)) card.classList.add('selected');
    if (note.locked) card.classList.add('locked-note');
    card.draggable = false;

    if (selectionMode) {
      const row = document.createElement('div');
      row.className = 'row';
      const selectBox = document.createElement('div');
      selectBox.className = 'select-box';
      selectBox.textContent = selectedNoteIds.has(note.id) ? '✓' : '';
      row.appendChild(selectBox);
      card.appendChild(row);
    }

    const title = document.createElement('div');
    title.className = 'title';
    title.textContent = extractTitle(toPlainText(note.text));

    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.textContent = `${formatTime(note.updatedAt || note.createdAt)} · ${tagLabel(note)}`;

    if (note.locked) {
      const lock = document.createElement('div');
      lock.className = 'lock-indicator';
      lock.textContent = 'ロック中';
      card.appendChild(lock);
    }

    if (selectionMode) {
      const row = card.querySelector('.row');
      row.appendChild(title);
      row.appendChild(meta);
    } else {
      card.appendChild(title);
      card.appendChild(meta);
    }

    card.addEventListener('click', () => {
      if (selectionMode) {
        if (selectedNoteIds.has(note.id)) selectedNoteIds.delete(note.id);
        else selectedNoteIds.add(note.id);
        renderNotes();
        updateSelectionUI();
        return;
      }
      activateNote(note);
    });

    noteList.appendChild(card);
  });
}


function updateEditorVisibility() {
  document.body.classList.toggle('no-editor', !activeNoteId);
  if (!activeNoteId) document.body.classList.remove('compact-detail');
}

function focusEditorAtEnd() {
  editor.focus();
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(editor);
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
}

function getActiveNote() {
  return notes.find((n) => n.id === activeNoteId) || null;
}

function isActiveNoteLocked() {
  return !!getActiveNote()?.locked;
}

function updateActiveNoteLockUI() {
  refreshPinButtons();
  const hasActive = !!getActiveNote();
  const locked = isActiveNoteLocked();
  document.body.classList.toggle('active-note-locked', hasActive && locked);
  const editable = hasActive && !locked;
  editor.setAttribute('contenteditable', editable ? 'true' : 'false');
  editor.setAttribute('aria-readonly', editable ? 'false' : 'true');
  if (deleteNoteButton) deleteNoteButton.disabled = !hasActive || locked;
  if (noteLockButton) {
    noteLockButton.disabled = !hasActive;
    noteLockButton.classList.toggle('ghost', !locked);
    noteLockButton.textContent = locked ? 'ロック解除' : 'ロック';
  }
}

let listReturnTop = 0;
document.getElementById('back-to-notes').addEventListener('click', () => {
  if (saveTimer) saveEditorNow();
  document.body.classList.remove('compact-detail');
  noteList.scrollTop = listReturnTop;
});

function activateNote(note) {
  if (!note) return;
  if (noteList.clientHeight) listReturnTop = noteList.scrollTop;
  document.body.classList.add('compact-detail');
  if (saveTimer) {
    if (note.id === activeNoteId) return;
    saveEditorNow();
  }
  if (activeNoteId && note.id !== activeNoteId && deferredUnusedTags.size > 0) {
    deferredUnusedTags.clear();
    buildTagIndex();
    renderTags();
  }
  activeNoteId = note.id;
  activeNoteUpdatedAt = note.updatedAt ?? null;
  manualTags = Array.isArray(note.tags) ? [...note.tags] : [];
  renderEditorContentWithTags(note.text || '', note.tags || []);
  renderEditorTagChips();

  updateEditorVisibility();
  updateActiveNoteLockUI();
  renderNotes();
  requestAnimationFrame(() => { focusEditorAtEnd(); });
}

async function loadLibrary() {
  const data = await window.electronAPI.getLibrary();
  notes = data.notes ?? [];
  buildTagIndex();
  renderTags();
  renderNotes();
  updateTitle();

  if (activeNoteId) {
    const note = notes.find((n) => n.id === activeNoteId);
    if (!note) {
      activeNoteId = null;
      activeNoteUpdatedAt = null;
      manualTags = [];
      renderEditorContentWithTags('', []);
      renderEditorTagChips();
    
    } else if (note.updatedAt !== activeNoteUpdatedAt && !saveTimer) {
      // 外部（パネルからの追記など）でノートが更新された
      activeNoteUpdatedAt = note.updatedAt ?? null;
      manualTags = Array.isArray(note.tags) ? [...note.tags] : [];
      renderEditorContentWithTags(note.text || '', manualTags);
      renderEditorTagChips();
    
    }
  }
  updateEditorVisibility();
  updateActiveNoteLockUI();
  if (readMode) renderReadView();
}

function renderReadView() {
  if (!readView) return;
  if (!virtualReadView) virtualReadView = new window.VirtualReadView(readView, createReadCard);
  const filter = JSON.stringify([activeTag, sortOrder, searchInput.value.trim().toLowerCase()]);
  virtualReadView.setItems(getSortedFilteredNotes(), { resetScroll: filter !== readViewFilter });
  readViewFilter = filter;
  virtualReadView.setActive(true);
}

function createReadCard(note) {
  const card = document.createElement('div');
  card.className = 'read-note';

  const meta = document.createElement('div');
  meta.className = 'read-note-meta';
  meta.textContent = `${formatTime(note.updatedAt || note.createdAt)}  ${tagLabel(note)}`;

  const body = document.createElement('div');
  body.className = 'read-note-body';
  body.innerHTML = note.text || '';
  body.querySelectorAll('img').forEach((image) => {
    image.decoding = 'async';
  });

  const pin = document.createElement('button');
  pin.type = 'button';
  pin.className = 'pin-control';
  pin.dataset.notePin = note.id;
  paintPinButton(pin, 'note', note.id);
  pin.addEventListener('click', () => PanelPins.toggle('note', note.id));
  pin.addEventListener('dblclick', event => event.stopPropagation());
  meta.prepend(pin);
  card.appendChild(meta);
  card.appendChild(body);

  card.addEventListener('dblclick', () => {
    exitReadMode();
    activateNote(notes.find((current) => current.id === note.id));
  });

  return card;
}

const readManagement = document.getElementById('read-management');
const readManagementToggle = document.getElementById('read-management-toggle');
const tagDeleteHome = tagDeleteToggle.parentElement;
readManagement.addEventListener('click', event => {
  if (event.target.closest('button')) readManagement.hidePopover();
});

function enterReadMode() {
  readMode = true;
  document.body.classList.add('read-mode');
  if (toggleReadModeButton) toggleReadModeButton.classList.add('active');
  renderReadView();
}

function exitReadMode() {
  readMode = false;
  readManagement.hidePopover();
  virtualReadView?.setActive(false);
  document.body.classList.remove('read-mode');
  if (toggleReadModeButton) toggleReadModeButton.classList.remove('active');
}

function scheduleSave() {
  if (!activeNoteId || isActiveNoteLocked()) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(saveEditorNow, 300);
}

async function saveEditorNow() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!activeNoteId || isActiveNoteLocked()) return;
  const noteId = activeNoteId;
  const bodyHtml = getEditorBodyHtml();
  notes = await window.electronAPI.updateNote({
    id: noteId,
    text: bodyHtml,
    tags: manualTags
  });
  if (activeNoteId === noteId) {
    const saved = notes.find((n) => n.id === noteId);
    if (saved) activeNoteUpdatedAt = saved.updatedAt ?? null;
  }
  buildTagIndex();
  renderTags();
  renderEditorTagChips();
  renderNotes();
}

async function saveTags() {
  if (!activeNoteId || isActiveNoteLocked()) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  const current = getActiveNote();
  const effective = getEffectiveTags();
  deferRemovedTags(current?.tags, effective);
  const bodyHtml = stripInlineTagsFromHtml(getEditorBodyHtml()).trim();
  manualTags = [...effective];
  renderEditorContentWithTags(bodyHtml, effective);
  notes = await window.electronAPI.updateNote({
    id: activeNoteId,
    text: bodyHtml,
    tags: effective
  });
  buildTagIndex();
  renderTags();
  renderNotes();
  renderEditorTagChips();
  updateActiveNoteLockUI();
  requestAnimationFrame(() => {
    focusEditorAtEnd();
  });
}

function insertHtmlAtCursor(html) {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) {
    editor.innerHTML += html;
    return;
  }
  const range = selection.getRangeAt(0);
  range.deleteContents();
  const temp = document.createElement('div');
  temp.innerHTML = html;
  const fragment = document.createDocumentFragment();
  let node;
  while ((node = temp.firstChild)) {
    fragment.appendChild(node);
  }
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
    return;
  }
  const text = event.clipboardData.getData('text/plain');
  if (text) {
    event.preventDefault();
    document.execCommand('insertText', false, text);
  }
}

function openImageViewer(src) {
  if (!src) return;
  imageViewerImg.src = src;
  imageViewer.classList.remove('hidden');
  imageViewer.setAttribute('aria-hidden', 'false');
}

function updateSelectionUI() {
  const selectedNotes = notes.filter((note) => selectedNoteIds.has(note.id));
  const hasSelection = selectedNotes.length > 0;
  const allSelectedLocked = hasSelection && selectedNotes.every((note) => !!note.locked);
  bulkDeleteButton.classList.toggle('hidden', !selectionMode);
  if (bulkLockButton) bulkLockButton.classList.toggle('hidden', !selectionMode);
  if (toggleSelectButton) toggleSelectButton.classList.toggle('active', selectionMode);
  const count = selectedNoteIds.size;
  bulkDeleteButton.textContent = count > 0 ? `一括削除 (${count})` : '一括削除';
  if (bulkLockButton) {
    bulkLockButton.textContent = allSelectedLocked ? `一括ロック解除 (${count})` : `一括ロック (${count})`;
    bulkLockButton.disabled = !hasSelection;
  }
  bulkDeleteButton.disabled = !hasSelection;
  if (selectionTagHint) selectionTagHint.classList.toggle('hidden', !selectionMode);
}


function applySortOrder(mode) {
  sortOrder = ['updated-desc', 'created-desc', 'created-asc'].includes(mode) ? mode : 'updated-desc';
  sortOrderSelect.value = sortOrder;
  localStorage.setItem('library-sort-order', sortOrder);
  renderNotes();
  if (readMode) renderReadView();
}

searchInput.addEventListener('input', () => {
  document.body.classList.remove('compact-detail');
  renderNotes();
  if (readMode) renderReadView();
});

if (toggleReadModeButton) {
  toggleReadModeButton.addEventListener('click', () => {
    if (readMode) exitReadMode();
    else enterReadMode();
  });
}

if (exportTagsButton) {
  exportTagsButton.addEventListener('click', async () => {
    const result = await window.electronAPI.exportNotesByTag();
    if (result?.saved) {
      alert(`タグ別に書き出しました (${result.count}件)`);
    }
  });
}

if (tagDeleteToggle) {
  tagDeleteToggle.addEventListener('click', () => {
    tagDeleteMode = !tagDeleteMode;
    selectedTagIds.clear();
    tagDeleteToggle.classList.toggle('active', tagDeleteMode);
    readManagementToggle?.classList.toggle('active', tagDeleteMode);
    if (tagDeleteApply) {
      tagDeleteApply.classList.toggle('hidden', !tagDeleteMode);
      tagDeleteApply.disabled = true;
    }
    renderTags();
  });
}

if (tagDeleteApply) {
  tagDeleteApply.addEventListener('click', async () => {
    const targets = Array.from(selectedTagIds);
    if (targets.length === 0) return;
    if (!confirm(`${targets.length}件のタグをすべてのメモから削除しますか？`)) return;
    notes = await window.electronAPI.removeTags({ tags: targets });
    const removedSet = new Set(targets);
    if (activeTag !== 'all' && activeTag !== 'untagged' && removedSet.has(activeTag)) {
      activeTag = 'all';
    }
    manualTags = manualTags.filter((value) => !removedSet.has(value));
    selectedTagIds.clear();
    buildTagIndex();
    renderTags();
    renderNotes();
    renderEditorTagChips();
    updateTitle();
    tagDeleteMode = false;
    tagDeleteToggle.classList.remove('active');
    readManagementToggle?.classList.remove('active');
    tagDeleteApply.classList.add('hidden');
    tagDeleteApply.disabled = true;
  });
}
if (tagChipSearchInput && tagFilterPopover) {
  tagChipSearchInput.addEventListener('input', () => {
    renderTags();
  });

  tagChipSearchInput.addEventListener('change', () => {
    applyTagFromSearchInput();
  });

  tagChipSearchInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      applyTagFromSearchInput();
      return;
    }
    if (event.key !== 'Escape') return;
    tagChipSearchInput.value = '';
    renderTags();
  });
}

if (newNoteButton) {
  newNoteButton.addEventListener('click', async () => {
    const initialTags = activeTag === 'all' || activeTag === 'untagged' ? [] : [activeTag];
    notes = await window.electronAPI.createNote({ text: '', tags: initialTags });
    buildTagIndex();
    renderTags();
    renderNotes();
    const created = notes[0] || notes.find((n) => n && n.id);
    if (created) {
      activateNote(created);
    } else {
      const fallback = noteList.querySelector('.note-card');
      if (fallback) fallback.click();
    }
  });
}

toggleSelectButton.addEventListener('click', () => {
  document.body.classList.remove('compact-detail');
  selectionMode = !selectionMode;
  if (!selectionMode) selectedNoteIds.clear();
  renderNotes();
  updateSelectionUI();
});

bulkDeleteButton.addEventListener('click', async () => {
  if (selectedNoteIds.size === 0) return;
  const lockedCount = notes.filter((note) => selectedNoteIds.has(note.id) && note.locked).length;
  if (lockedCount > 0) {
    alert(`ロック中のメモが${lockedCount}件あるため削除できません。先にロック解除してください。`);
    return;
  }
  if (!confirm(`${selectedNoteIds.size}件のメモを削除しますか？`)) return;
  notes = await window.electronAPI.deleteNotes({ ids: Array.from(selectedNoteIds) });
  if (activeNoteId && !notes.find((n) => n.id === activeNoteId)) {
    activeNoteId = null;
    manualTags = [];
    renderEditorContentWithTags('', []);
    renderEditorTagChips();
  
  }
  selectedNoteIds.clear();
  buildTagIndex();
  renderTags();
  renderNotes();
  updateSelectionUI();
  if (!selectionMode) {
    const fallback = noteList.querySelector('.note-card');
    if (fallback) {
      fallback.click();
      return;
    }
  }
  updateEditorVisibility();
  updateActiveNoteLockUI();
});


sortOrderSelect.addEventListener('change', () => {
  applySortOrder(sortOrderSelect.value);
});

if (themeSelectManager) {
  themeSelectManager.addEventListener('change', async () => {
    const saved = await window.electronAPI.setTheme({ theme: normalizeTheme(themeSelectManager.value) });
    const nextTheme = normalizeTheme(saved);
    applyTheme(nextTheme);
    themeSelectManager.value = nextTheme;
  });
}

if (settingsToggle && settingsPopover) {
  function positionSettings() {
    if (settingsPopover.classList.contains('hidden')) return;
    const anchor = settingsToggle.getBoundingClientRect();
    const right = Math.min(innerWidth - 8, Math.max(settingsPopover.offsetWidth + 8, anchor.right));
    settingsPopover.style.setProperty('--settings-offset', (anchor.right - right) + 'px');
    settingsPopover.style.setProperty('--settings-height', (innerHeight - anchor.bottom - 14) + 'px');
  }
  function showSettings(open) {
    settingsPopover.classList.toggle('hidden', !open);
    settingsToggle.setAttribute('aria-expanded', String(open));
    if (open) {
      positionSettings();
      settingsPopover.scrollTop = 0;
    } else {
      settingsPopover.querySelectorAll('details[open]').forEach(item => item.open = false);
    }
  }
  settingsToggle.addEventListener('click', (event) => {
    event.stopPropagation();
    showSettings(settingsPopover.classList.contains('hidden'));
  });
  settingsPopover.addEventListener('click', (event) => {
    event.stopPropagation();
  });
  settingsPopover.addEventListener('toggle', event => {
    if (event.target.open) event.target.scrollIntoView({ block: 'nearest', container: 'nearest' });
  }, true);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !settingsPopover.classList.contains('hidden')) {
      showSettings(false);
      settingsToggle.focus();
    }
  });
  document.addEventListener('click', () => {
    if (!settingsPopover.classList.contains('hidden')) showSettings(false);
  });
  window.addEventListener('resize', positionSettings);
}

async function refreshExport() {
  if (window.electronAPI.getExportStatus) renderExport(await window.electronAPI.getExportStatus());
}

function renderExport(s) {
  const el = id => document.getElementById(id);
  const active = !!s.dir;
  const shared = s.mode !== 'individual';
  const md = s.resolved === 'md';
  const problem = s.failed || (active && !s.available);
  el('export-state').textContent = problem ? '要確認' : !active ? 'オフ' : s.vault && md ? 'Vault' : md ? 'Markdown' : 'TXT';
  el('export-state').classList.toggle('warning', !!problem);
  el('export-info').textContent = !active ? 'ObsidianのVaultまたはその中のフォルダを選ぶと、標準でMarkdownに書き出します。'
    : (s.vault ? 'Vault を検出 · ' + s.vault.split(/[\\/]/).pop() : '通常のフォルダ') + ' ／ ' + (md ? 'Markdown' : 'テキスト');
  exportDirPath.textContent = s.dir || '';
  exportDirPath.title = s.dir || '';
  clearExportDirButton.hidden = el('open-export-dir').hidden = el('export-options').hidden = !active;
  selectExportDirButton.textContent = active ? 'フォルダを変更' : 'フォルダを選ぶ';
  el('export-mode').value = s.mode;
  exportFormatSelect.value = s.format;
  el('export-format-row').hidden = shared;
  el('single-note-row').hidden = s.mode !== 'single';
  const name = el('single-note-name');
  if (name.dataset.saved !== s.name || s.invalidName) {
    name.value = name.dataset.saved = s.name;
  }
  if (s.invalidName) el('export-error').textContent = 'フォルダを含めず、有効なファイル名を入力してください。';
  const help = s.mode === 'daily' ? '日付ごとのファイル（YYYY-MM-DD.md）に時刻付きで追記します。'
    : s.mode === 'single' ? s.name + ' の末尾に追記します。ファイルがなければ作成します。'
    : md ? 'メモごとに .md を作成し、追記は末尾に追加します。' : 'メモごとに .txt を作成します。画像の保存にはMarkdownを選んでください。';
  el('export-hint').textContent = help + (md ? ' ライブラリでの通常編集は反映されません。' : '');
  const warnings = [];
  if (active && !s.available) warnings.push('保存先に書き込めません。フォルダを確認してください。');
  if (s.failed) warnings.push('未書き出し ' + s.failed + ' 件。30秒ごとに再試行します。');
  if (s.paused) warnings.push('以前の保存先に未書き出し ' + s.paused + ' 件。元のフォルダを選ぶと再開します。');
  el('export-warning').textContent = warnings.join(' ');
  el('retry-export').hidden = !s.failed;
}

if (window.electronAPI.edgeExclusions) {
  const section = document.getElementById('edge-settings');
  const add = document.getElementById('edge-add');
  const list = document.getElementById('edge-list');
  const message = document.getElementById('edge-message');
  async function updateExclusions(action, file) {
    if (add.disabled) return;
    add.disabled = true;
    message.textContent = '';
    try {
      const files = await window.electronAPI.edgeExclusions(action, file);
      if (!files) return;
      section.hidden = false;
      document.getElementById('edge-count').textContent = files.length ? files.length + '件' : 'なし';
      list.replaceChildren(...files.map(exe => {
        const row = document.createElement('div');
        row.className = 'setting-actions';
        const name = document.createElement('span');
        name.textContent = exe.split(/[\\/]/).pop();
        name.title = exe;
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'ghost';
        remove.textContent = '解除';
        remove.setAttribute('aria-label', name.textContent + ' の除外を解除');
        remove.onclick = () => updateExclusions('remove', exe);
        row.append(name, remove);
        return row;
      }));
    } catch {
      section.hidden = false;
      message.textContent = '除外設定を更新できませんでした。';
    } finally {
      add.disabled = false;
    }
  }
  add.onclick = () => updateExclusions('add');
  updateExclusions('get');
}

if (window.electronAPI.getPanelShortcut) {
  const button = document.getElementById('panel-shortcut');
  const clear = document.getElementById('clear-panel-shortcut');
  const feedback = document.getElementById('shortcut-feedback');
  let recording = false;
  let state = { key: '', error: '' };
  function renderShortcut(next = state) {
    state = next;
    recording = false;
    button.textContent = next.key.replace('Super', navigator.platform.includes('Mac') ? '⌘' : 'Win') || '未設定';
    button.disabled = false;
    clear.hidden = !next.key;
    clear.disabled = false;
    feedback.textContent = next.error;
  }
  async function saveShortcut(key) {
    recording = false;
    button.disabled = clear.disabled = true;
    try { renderShortcut(await window.electronAPI.setPanelShortcut(key)); }
    catch { renderShortcut({ ...state, error: '保存できませんでした。' }); }
  }
  window.electronAPI.getPanelShortcut().then(renderShortcut);
  button.addEventListener('click', () => {
    recording = true;
    button.textContent = 'キーを入力…';
    feedback.textContent = 'Ctrl・Alt・⌘/Winのいずれかと、英数字・Fキー・Spaceを押してください。Escでキャンセル。';
  });
  button.addEventListener('blur', () => { if (recording) renderShortcut(); });
  button.addEventListener('keydown', event => {
    if (!recording || event.key === 'Tab') return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') return renderShortcut();
    if (event.repeat || event.isComposing || !(event.ctrlKey || event.altKey || event.metaKey)) return;
    const match = /^(?:Key([A-Z])|Digit([0-9])|(F(?:[1-9]|1[0-9]|2[0-4])|Space))$/.exec(event.code);
    if (!match) return;
    const keys = [];
    if (event.ctrlKey) keys.push('Ctrl');
    if (event.altKey) keys.push('Alt');
    if (event.shiftKey) keys.push('Shift');
    if (event.metaKey) keys.push('Super');
    keys.push(match[1] || match[2] || match[3]);
    saveShortcut(keys.join('+'));
  });
  clear.addEventListener('click', () => saveShortcut(''));
}

if (autoStartCheckbox) {
  autoStartCheckbox.addEventListener('change', async () => {
    autoStartCheckbox.checked = await window.electronAPI.setAutoStart(autoStartCheckbox.checked);
  });
}

if (window.electronAPI.getExportStatus) {
  const api = window.electronAPI;
  const el = id => document.getElementById(id);
  const mode = el('export-mode');
  const name = el('single-note-name');
  function action(task) {
    return async () => {
      el('export-error').textContent = '';
      try {
        await task();
        await refreshExport();
      } catch {
        el('export-error').textContent = '操作できませんでした。保存先と設定を確認してください。';
      }
    };
  }
  api.onExportStatus(renderExport);
  selectExportDirButton.onclick = action(() => api.selectExportDir());
  clearExportDirButton.onclick = action(() => api.clearExportDir());
  el('open-export-dir').onclick = action(async () => {
    if (!await api.openExportDir()) throw new Error('Cannot open folder');
  });
  el('retry-export').onclick = action(() => api.retryExport());
  exportFormatSelect.onchange = action(() => api.setExportFormat(exportFormatSelect.value));
  mode.onchange = action(() => api.setExportMode(mode.value));
  el('apply-note-name').onclick = action(async () => {
    renderExport(await api.setExportMode('single', name.value));
  });
  name.onkeydown = event => {
    if (event.key === 'Enter' && !event.isComposing) el('apply-note-name').click();
  };
  el('export-settings').addEventListener('toggle', event => {
    if (event.target.open) refreshExport();
  });
  refreshExport();
}

if (winMinimizeButton) {
  winMinimizeButton.addEventListener('click', async () => {
    await window.electronAPI.managerMinimize();
  });
}

if (winMaximizeButton) {
  window.electronAPI.onManagerMaximized?.(maximized => {
    const label = maximized ? '元に戻す' : '最大化';
    winMaximizeButton.title = label;
    winMaximizeButton.setAttribute('aria-label', label);
    winMaximizeButton.classList.toggle('is-maximized', maximized);
  });
  winMaximizeButton.addEventListener('click', async () => {
    await window.electronAPI.managerToggleMaximize();
  });
}

if (winCloseButton) {
  winCloseButton.addEventListener('click', async () => {
    await window.electronAPI.managerHide();
  });
}


if (bulkLockButton) {
  bulkLockButton.addEventListener('click', async () => {
    const ids = Array.from(selectedNoteIds);
    if (ids.length === 0) return;
    const selectedNotes = notes.filter((note) => selectedNoteIds.has(note.id));
    const allLocked = selectedNotes.length > 0 && selectedNotes.every((note) => !!note.locked);
    notes = await window.electronAPI.updateNotesLock({ ids, locked: !allLocked });
    buildTagIndex();
    renderTags();
    renderNotes();
    updateSelectionUI();
    if (activeNoteId) {
      const active = notes.find((n) => n.id === activeNoteId);
      if (active) updateActiveNoteLockUI();
    }
  });
}

attachTagCompletion(editor, () => tags);

editor.addEventListener('input', () => {
  renderEditorTagChips();
  scheduleSave();
});

editor.addEventListener('blur', () => {
  if (!activeNoteId || isActiveNoteLocked()) return;
  if (extractInlineTagsFromHtml(getEditorBodyHtml()).length) commitInlineTags();
  else if (saveTimer) saveEditorNow();
});
editor.addEventListener('paste', handlePaste);
editor.addEventListener('click', (event) => {
  const target = event.target;
  if (target && target.tagName === 'IMG') {
    openImageViewer(target.src);
  }
});


deleteNoteButton.addEventListener('click', async () => {
  if (!activeNoteId) return;
  if (isActiveNoteLocked()) {
    alert('ロック中のメモは削除できません。先にロック解除してください。');
    return;
  }
  if (!confirm('このメモを削除しますか？')) return;
  notes = await window.electronAPI.deleteNote({ id: activeNoteId });
  activeNoteId = null;
  manualTags = [];
  renderEditorContentWithTags('', []);
  renderEditorTagChips();
  buildTagIndex();
  renderTags();
  renderNotes();
  if (!selectionMode) {
    const fallback = noteList.querySelector('.note-card');
    if (fallback) {
      fallback.click();
      return;
    }
  }

  updateEditorVisibility();
  updateActiveNoteLockUI();
});

if (noteLockButton) {
  noteLockButton.addEventListener('click', async () => {
    const note = getActiveNote();
    if (!note) return;
    notes = await window.electronAPI.updateNote({
      id: note.id,
      locked: !note.locked
    });
    const updated = notes.find((n) => n.id === note.id) || { ...note, locked: !note.locked };
    updateActiveNoteLockUI();
    renderNotes();
    updateSelectionUI();
  });
}

exportTxtButton.addEventListener('click', async () => {
  if (!activeNoteId) return;
  const result = await window.electronAPI.exportNote({ id: activeNoteId });
  if (result?.saved) {
    alert('書き出しました');
  }
});


window.electronAPI.onLibraryUpdated(() => {
  loadLibrary();
});

window.electronAPI.onThemeUpdated((payload) => {
  const nextTheme = normalizeTheme(payload?.theme);
  applyTheme(nextTheme);
  if (themeSelectManager) themeSelectManager.value = nextTheme;
});

imageViewer.addEventListener('click', () => {
  imageViewer.classList.add('hidden');
  imageViewer.setAttribute('aria-hidden', 'true');
  imageViewerImg.src = '';
});


applySortOrder(localStorage.getItem('library-sort-order'));
updateSelectionUI();
renderEditorTagChips();
loadLibrary();
window.electronAPI.getAutoStart().then((enabled) => {
  if (autoStartCheckbox) autoStartCheckbox.checked = enabled;
});
window.electronAPI.getTheme().then((theme) => {
  const nextTheme = normalizeTheme(theme);
  applyTheme(nextTheme);
  if (themeSelectManager) themeSelectManager.value = nextTheme;
});
updateCompactSelectLabels();
window.addEventListener('resize', updateCompactSelectLabels);


