const { contextBridge, ipcRenderer } = require('electron');

const ALLOWED_EVENTS = new Set([
  'panel-show',
  'panel-focus-input',
  'panel-hide',
  'theme-updated',
  'library-updated'
]);

contextBridge.exposeInMainWorld('electronAPI', {
  capturePanelScreen: () => ipcRenderer.invoke('capture-panel-screen'),
  getPanelShortcut: () => ipcRenderer.invoke('get-panel-shortcut'),
  edgeExclusions: (action, file) => ipcRenderer.invoke('edge-exclusions', action, file),
  setPanelShortcut: key => ipcRenderer.invoke('set-panel-shortcut', key),
  getTutorialState: () => ipcRenderer.invoke('get-tutorial-state'),
  completeTutorial: () => ipcRenderer.invoke('complete-tutorial'),
  onTutorialUpdated: (cb) => ipcRenderer.on('tutorial-updated', (_, state) => cb(state)),
  // Panel
  hidePanel: () => ipcRenderer.invoke('hide-panel'),
  openManager: () => ipcRenderer.invoke('open-manager'),

  // Notes
  addItem: (item) => ipcRenderer.invoke('add-item', item),
  appendNote: (payload) => ipcRenderer.invoke('append-note', payload),
  createNote: (payload) => ipcRenderer.invoke('create-note', payload),
  updateNote: (payload) => ipcRenderer.invoke('update-note', payload),
  deleteNote: (payload) => ipcRenderer.invoke('delete-note', payload),
  deleteNotes: (payload) => ipcRenderer.invoke('delete-notes', payload),
  getLibrary: () => ipcRenderer.invoke('get-library'),
  removeTags: (payload) => ipcRenderer.invoke('remove-tags', payload),
  updateNotesLock: (payload) => ipcRenderer.invoke('update-notes-lock', payload),

  // Theme
  getTheme: () => ipcRenderer.invoke('get-theme'),
  setTheme: (payload) => ipcRenderer.invoke('set-theme', payload),

  // Export
  exportNote: (payload) => ipcRenderer.invoke('export-note', payload),
  exportNotesByTag: () => ipcRenderer.invoke('export-notes-by-tag'),

  // Image — Buffer変換はpreload側(Node.js環境)で行う
  saveImage: (arrayBuffer, mime) => {
    const buffer = Buffer.from(arrayBuffer);
    return ipcRenderer.invoke('save-image', { buffer, mime });
  },

  // Manager window controls
  managerMinimize: () => ipcRenderer.invoke('manager-minimize'),
  onManagerMaximized: cb => ipcRenderer.on('manager-maximized', (_, maximized) => cb(maximized)),
  managerToggleMaximize: () => ipcRenderer.invoke('manager-toggle-maximize'),
  managerHide: () => ipcRenderer.invoke('manager-hide'),

  // 自動起動
  getAutoStart: () => ipcRenderer.invoke('get-auto-start'),
  setAutoStart: (enabled) => ipcRenderer.invoke('set-auto-start', enabled),

  // 自動書き出しフォルダ・形式
  getExportDir: () => ipcRenderer.invoke('get-export-dir'),
  getExportStatus: () => ipcRenderer.invoke('export-status'),
  onExportStatus: cb => ipcRenderer.on('export-status', (_, status) => cb(status)),
  retryExport: () => ipcRenderer.invoke('retry-export'),
  openExportDir: () => ipcRenderer.invoke('open-export-dir'),
  setExportMode: (mode, name) => ipcRenderer.invoke('set-export-mode',mode,name),
  selectExportDir: () => ipcRenderer.invoke('select-export-dir'),
  clearExportDir: () => ipcRenderer.invoke('clear-export-dir'),
  getExportFormat: () => ipcRenderer.invoke('get-export-format'),
  setExportFormat: (format) => ipcRenderer.invoke('set-export-format', format),
  getDailyNoteMode: () => ipcRenderer.invoke('get-daily-note-mode'),
  setDailyNoteMode: (enabled) => ipcRenderer.invoke('set-daily-note-mode', enabled),

  // Main→Renderer イベント (許可リストで絞り込み)
  onPanelShow: (cb) => ipcRenderer.on('panel-show', () => cb()),
  onPanelFocusInput: (cb) => ipcRenderer.on('panel-focus-input', () => cb()),
  onPanelHide: (cb) => ipcRenderer.on('panel-hide', () => cb()),
  onThemeUpdated: (cb) => ipcRenderer.on('theme-updated', (_, payload) => cb(payload)),
  onLibraryUpdated: (cb) => ipcRenderer.on('library-updated', () => cb())
});
