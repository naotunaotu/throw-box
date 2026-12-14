const { contextBridge } = require('electron');
let onUpdate = () => {};
let notes = Array.from({ length: 5000 }, (_, index) => ({
  id: `note-${index}`,
  text: `<div>Memo ${index}${index === 4999 ? ' unique-last-note' : ''}</div>` +
    (index % 19 === 0 ? '<div>長いメモを読み返すテストです。画面幅に合わせて文章が折り返されます。</div>'.repeat(65) :
      index % 7 === 0 ? '<div>行数の異なる文章のテストです。</div>'.repeat(12) : '') +
    (index % 11 === 0 ? '<img width="120" height="90" src="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22120%22 height=%2290%22%3E%3Crect width=%22120%22 height=%2290%22 fill=%22%2356cfff%22/%3E%3C/svg%3E">' : ''),
  createdAt: 1800000000000 - index * 1000,
  updatedAt: 1800000000000 - index * 1000,
  tags: [index % 2 ? 'odd' : 'even'],
  locked: false
}));
contextBridge.exposeInMainWorld('electronAPI', {
  getLibrary: async () => ({ notes, tags: ['odd', 'even'] }),
  onLibraryUpdated: (cb) => { onUpdate = cb; },
  onThemeUpdated: () => {},
  getTheme: async () => 'dark',
  getExportDir: async () => null,
  getExportFormat: async () => 'auto',
  getAutoStart: async () => false,
  getDailyNoteMode: async () => false,
  getTutorialState: async () => ({ step: 'done', modifier: 'Alt' }),
  onTutorialUpdated: () => {}
});
contextBridge.exposeInMainWorld('testAPI', {
  update: (id, text) => {
    notes = notes.map((note) => note.id === id ? { ...note, text, updatedAt: note.updatedAt + 1 } : note);
    onUpdate();
  },
  prepend: () => {
    notes = [{ id: 'new-note', text: '<div>New memo</div>', tags: [], createdAt: 1900000000000, updatedAt: 1900000000000 }, ...notes];
    onUpdate();
  },
  clear: () => { notes = []; onUpdate(); }
});
