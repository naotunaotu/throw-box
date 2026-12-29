const { app, BrowserWindow, ipcMain, screen } = require('electron');
const { dialog, Tray, Menu, nativeImage, systemPreferences, globalShortcut } = require('electron');
const { uIOhook } = require('uiohook-napi');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { desktopCapturer } = require('electron');
const appIcon = path.join(__dirname, 'assets', 'icon.png');
const foregroundApp = require('./foreground-app');

let panelWindow;
let managerWindow;
const { loadDataFile, writeDataFile } = require('./note-storage');
let recoveredFromBackup = false;
let activeShortcut = '';
const shortcutPattern = /^(?=.*(?:Ctrl|Alt|Super)\+)(?:Ctrl\+)?(?:Alt\+)?(?:Shift\+)?(?:Super\+)?(?:[A-Z0-9]|F(?:[1-9]|1[0-9]|2[0-4])|Space)$/;
function registerPanelShortcut(key) {
  if (!shortcutPattern.test(key)) return false;
  try {
    return globalShortcut.register(key, () => {
      showPanel(screen.getDisplayNearestPoint(screen.getCursorScreenPoint()));
      panelWindow?.focus();
      panelWindow?.webContents.send('panel-focus-input');
    });
  } catch { return false; }
}
let tray = null;
let panelVisible = false;
let capturingScreen = false;
let panelDisplayId;
let isQuitting = false;
let panelPointerInside = false;
let tutorialPanelOpened = false;
const panelWidth = 360;
const panelMargin = 8;
const panelSafeMarginX = 72;
const panelSafeMarginY = 32;
const DEFAULT_THEME = 'dark';
const managerMinWidth = 640;
const managerMinHeight = 460;
const dataPath = path.join(app.getPath('userData'), 'brain-anchor.json');
let appData = {
  edgePauseUntil: 0,
  edgeExclusions: [],
  inbox: [],
  libraryLocked: false,
  theme: DEFAULT_THEME,
  managerBounds: null,
  autoExportDir: null,
  exportFormat: 'auto',
  dailyNoteMode: false,
  tutorialCompleted: false
};
const imageDir = path.join(app.getPath('userData'), 'images');

function normalizeTheme(theme) {
  if (theme === 'dark' || theme === 'light') return theme;
  return DEFAULT_THEME;
}

function normalizeData() {
  const now = Date.now();
  appData.inbox = appData.inbox.map((item) => {
    const createdAt = item.createdAt ?? now;
    return {
      ...item,
      createdAt,
      updatedAt: item.updatedAt ?? createdAt,
      tags: Array.isArray(item.tags)
        ? item.tags.filter((tag) => typeof tag === 'string').map((tag) => tag.trim()).filter(Boolean)
        : [],
      pinned: item.pinned ?? false,
      locked: item.locked ?? false
    };
  });
  appData.libraryLocked = !!appData.libraryLocked;
  appData.theme = normalizeTheme(appData.theme);
  if (!appData.managerBounds || typeof appData.managerBounds !== 'object') {
    appData.managerBounds = null;
  }
  if (typeof appData.autoExportDir !== 'string') {
    appData.autoExportDir = null;
  }
  if (!['auto', 'md', 'txt'].includes(appData.exportFormat)) {
    appData.exportFormat = 'auto';
  }
  appData.dailyNoteMode = !!appData.dailyNoteMode;
  appData.tutorialCompleted = !!appData.tutorialCompleted;
}

function getTutorialState() {
  return {
    step: appData.tutorialCompleted ? 'done' : tutorialPanelOpened ? 'write' : 'open',
    modifier: process.platform === 'darwin' ? 'Option（⌥）' : 'Alt'
  };
}

function notifyTutorialUpdate() {
  for (const window of [panelWindow, managerWindow]) {
    if (window && !window.isDestroyed()) {
      window.webContents.send('tutorial-updated', getTutorialState());
    }
  }
}

function saveData() {
  const saved = writeDataFile(dataPath, appData, recoveredFromBackup);
  if (saved) recoveredFromBackup = false;
  return saved;
}

const stripHtml = html => String(html || '')
  .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
  .split(/(<[^>]*>)/g).reduce((text, part) => {
    if (!part.startsWith('<') || !part.endsWith('>')) return text + part;
    if (/^<br\b/i.test(part)) return text + '\n';
    if (/^<\/?(?:div|p|li|h[1-6])\b/i.test(part) && text && !text.endsWith('\n')) return text + '\n';
    return text;
  }, '')
  .replace(/&(?:amp|lt|gt|quot|apos|nbsp);|&#(?:x[0-9a-f]+|[0-9]+);/gi, entity => {
    const names = { '&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'",'&nbsp;':' ' };
    if (names[entity.toLowerCase()]) return names[entity.toLowerCase()];
    const number = entity[2].toLowerCase() === 'x' ? parseInt(entity.slice(3,-1),16) : parseInt(entity.slice(2,-1),10);
    return number > 0 && number <= 0x10ffff ? String.fromCodePoint(number) : '';
  }).replace(/\r\n/g,'\n').replace(/[ \t]*\n[ \t]*/g,'\n').replace(/\n{3,}/g,'\n\n').trim();

function htmlToMarkdown(html) {
  let s = String(html || '');

  s = s.replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, n, inner) =>
    '\n' + '#'.repeat(+n) + ' ' + inner.replace(/<[^>]*>/g, '').trim() + '\n'
  );
  s = s.replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, '**$2**');
  s = s.replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, '*$2*');
  s = s.replace(/<a[^>]+href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href, text) =>
    `[${text.replace(/<[^>]*>/g, '')}](${href})`
  );
  s = s.replace(/<img[^>]+src="([^"]*)"(?:[^>]*alt="([^"]*)")?[^>]*\/?>/gi, (_, src, alt) =>
    `![${alt || ''}](${src})`
  );
  s = s.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, inner) =>
    '- ' + inner.replace(/<[^>]*>/g, '').trim() + '\n'
  );
  s = s.replace(/<\/?(ul|ol)[^>]*>/gi, '\n');
  s = s.replace(/<div[^>]*class="append-marker"[^>]*>[\s\S]*?<\/div>/gi, '\n---\n');
  return stripHtml(s);
}

function sanitizeFilename(value) {
  return String(value || 'note')
    .replace(/[<>:"/\\|?*#\[\]^\x00-\x1F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || 'note';
}

function truncateText(text, maxLength) {
  const value = String(text ?? '');
  if (value.length <= maxLength) return value;
  return `${value.slice(0, maxLength)}…`;
}

const {createExporter, findVault, markdownName} = require('./vault-export');
let exporter;

function resolveExportFormat() {
  if (appData.exportFormat === 'md') return 'md';
  if (appData.exportFormat === 'txt') return 'txt';
  if (findVault(appData.autoExportDir)) return 'md';
  return 'txt';
}

function fileUrlToPath(fileUrl) {
  try {
    const normalized = fileUrl.replace(/^file:\/\/\/+/, 'file:///');
    const url = new URL(normalized);
    let p = decodeURIComponent(url.pathname);
    // Windows: pathname is /C:/... → strip leading slash
    if (process.platform === 'win32' && /^\/[A-Za-z]:/.test(p)) p = p.slice(1);
    return p;
  } catch {
    return null;
  }
}

async function copyImagesToDir(html, destDir, strict = false) {
  const matches = [...String(html).matchAll(/src="(file:\/\/[^"]+)"/gi)];
  if (matches.length === 0) return html;

  const attachmentsDir = path.join(destDir, 'attachments');
  let result = html;

  for (const match of matches) {
    const fileUrl = match[1];
    const filePath = fileUrlToPath(fileUrl);
    if (!filePath) {
      if (strict) throw new Error('Invalid attachment path');
      continue;
    }
    try {
      await fs.promises.access(filePath);
    } catch (error) {
      if (strict) throw error;
      continue;
    }
    if (!fs.existsSync(attachmentsDir)) {
      fs.mkdirSync(attachmentsDir);
    }
    const filename = path.basename(filePath);
    const destPath = path.join(attachmentsDir, filename);
    if (!fs.existsSync(destPath)) {
      await fs.promises.copyFile(filePath, destPath, fs.constants.COPYFILE_EXCL);
    }
    result = result.replaceAll(fileUrl, `attachments/${encodeURIComponent(filename)}`);
  }

  return result;
}

function isInlineTagCandidate(rawTag, hash = '#') {
  const value = String(rawTag || '').trim().replace(/^[#＃]+/, '').trim();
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
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ');
  const tags = [];
  for (const match of plain.matchAll(/(?:^|[\s\u3000])([#＃])([^\s#＃.,!?;:()[\]{}"'<>。、]+)/g)) {
    const [, hash, rawTag] = match;
    if (!isInlineTagCandidate(rawTag, hash)) continue;
    tags.push(String(rawTag).trim().replace(/^[#＃]+/, '').trim());
  }
  return tags;
}

function buildFrontmatter(note) {
  // 本文に #tag として書かれているものはObsidianがそのまま認識するので frontmatter には入れない
  // タグ欄にのみ存在するタグだけを frontmatter に書き出す
  const bodyTagSet = new Set(extractInlineTagsFromHtml(note.text ?? ''));
  const frontmatterTags = (Array.isArray(note.tags) ? note.tags : [])
    .filter((tag) => !bodyTagSet.has(tag));

  const lines = ['---'];
  if (frontmatterTags.length > 0) {
    lines.push('tags:');
    for (const tag of frontmatterTags) {
      // Obsidianのタグは空白不可 → _ に置換してタグが途中で切れるのを防ぐ
      lines.push('  - ' + JSON.stringify(String(tag).replace(/\s+/g, '_')));
    }
  }
  lines.push(`created: ${new Date(note.createdAt ?? Date.now()).toISOString()}`);
  lines.push(`updated: ${new Date(note.updatedAt ?? note.createdAt ?? Date.now()).toISOString()}`);
  lines.push('---');
  lines.push('');
  return lines.join('\n');
}

function exportChanged(state) {
  for (const win of [panelWindow, managerWindow]) {
    if (win && !win.isDestroyed()) win.webContents.send('export-status', state);
  }
}

function saveWithExport(note, kind, html, tags) {
  const job = exporter.enqueue(note,kind,html,tags);
  if (!saveData()) {
    if (job) appData.pendingExports.pop();
    return false;
  }
  if (job) void exporter.run();
  return true;
}

function changeExportSettings(changes) {
  const previous = {...appData};
  Object.assign(appData, changes);
  if (!saveData()) {
    Object.assign(appData, previous);
    throw new Error('設定を保存できませんでした');
  }
  void exporter.run();
  return exporter.state();
}


function notifyLibraryUpdate() {
  if (panelWindow) {
    panelWindow.webContents.send('library-updated');
  }
  if (managerWindow) {
    managerWindow.webContents.send('library-updated');
  }
}

function notifyThemeUpdate() {
  if (panelWindow) {
    panelWindow.webContents.send('theme-updated', { theme: appData.theme });
  }
  if (managerWindow) {
    managerWindow.webContents.send('theme-updated', { theme: appData.theme });
  }
}

function createTrayImage(paused = false) {
  const icon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray.png'));
  if (!paused) return icon;
  const pixels = icon.toBitmap();
  for (let i = 0; i < pixels.length; i += 4) {
    const gray = Math.round((pixels[i] + pixels[i+1] + pixels[i+2]) / 3);
    pixels[i] = pixels[i+1] = pixels[i+2] = gray;
  }
  return nativeImage.createFromBitmap(pixels, icon.getSize());
}

function showManagerWindow() {
  createManagerWindow();
  if (!managerWindow) return;
  managerWindow.show();
  managerWindow.focus();
}

function createTray() {
  if (tray) return;
  tray = new Tray(createTrayImage());
  tray.on(process.platform === 'darwin' ? 'click' : 'double-click', showManagerWindow);
  require('electron').powerMonitor.on('resume', refreshTray);
  refreshTray();
}

let pauseTimer;
function edgePaused() {
  return appData.edgePauseUntil === -1 || appData.edgePauseUntil > Date.now();
}

function setEdgePause(minutes) {
  const previous = appData.edgePauseUntil;
  appData.edgePauseUntil = minutes > 0 ? Date.now() + minutes * 60000 : minutes;
  if (!saveData()) {
    appData.edgePauseUntil = previous;
    dialog.showErrorBox('Throw box', '一時停止の設定を保存できませんでした。');
  }
  refreshTray();
}

function refreshTray() {
  clearTimeout(pauseTimer);
  const paused = edgePaused();
  const gesture = process.platform === 'darwin' ? 'Option＋右端' : 'Alt＋右端';
  let status = gesture + 'を一時停止中';
  if (paused && appData.edgePauseUntil > 0) {
    status += '（' + new Date(appData.edgePauseUntil).toLocaleTimeString('ja-JP', {hour:'2-digit', minute:'2-digit'}) + 'まで）';
    pauseTimer = setTimeout(refreshTray, Math.min(2147483647, Math.max(1, appData.edgePauseUntil - Date.now())));
  }
  tray.setImage(createTrayImage(paused));
  tray.setToolTip(paused ? 'Throw box — ' + status : 'Throw box');

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'ライブラリを開く',
      click: () => showManagerWindow()
    },
    {
      label: 'メモパネルを表示',
      click: () => {
        const point = screen.getCursorScreenPoint();
        const display = screen.getDisplayNearestPoint(point);
        showPanel(display);
      }
    },
    {
      label: 'メモパネルを隠す',
      click: () => hidePanel()
    },
    { type: 'separator' },
    ...(paused ? [
      { label: status, enabled: false },
      { label: gesture + 'を再開', click: () => setEdgePause(0) }
    ] : [{
      label: gesture + 'を一時停止',
      submenu: [['15分間', 15], ['1時間', 60], ['3時間', 180], ['再開するまで', -1]]
        .map(([label, minutes]) => ({ label, click: () => setEdgePause(minutes) }))
    }]),
    { type: 'separator' },
    {
      label: '終了',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);

  tray.setContextMenu(contextMenu);
}

function createPanelWindow() {
  const display = screen.getPrimaryDisplay();
  const bounds = display.workArea;

  panelWindow = new BrowserWindow({
    icon: appIcon,
    width: panelWidth,
    height: bounds.height,
    x: bounds.x + bounds.width - panelWidth,
    y: bounds.y,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    transparent: false,
    backgroundColor: '#212223',
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  panelWindow.loadFile(path.join(__dirname, 'renderer.html'));

  panelWindow.once('ready-to-show', () => {
    // Keep the panel above ordinary application windows.  "floating" is
    // intentionally used instead of the screen-saver level so exclusive/
    // full-screen apps are not forcibly covered.
    panelWindow.setAlwaysOnTop(true, 'floating');
    panelWindow.showInactive();
    panelWindow.setSkipTaskbar(true);
    panelWindow.setOpacity(0);
    panelWindow.setIgnoreMouseEvents(true);
    panelWindow.webContents.send('theme-updated', { theme: appData.theme });
  });
}

function createManagerWindow() {
  if (managerWindow) {
    managerWindow.show();
    managerWindow.focus();
    return;
  }

  const fallbackBounds = {
    width: 1000,
    height: 700
  };
  const saved = appData.managerBounds;
  const width = Math.max(managerMinWidth, Math.round(saved?.width || fallbackBounds.width));
  const height = Math.max(managerMinHeight, Math.round(saved?.height || fallbackBounds.height));

  let x;
  let y;
  if (typeof saved?.x === 'number' && typeof saved?.y === 'number') {
    const display = screen.getDisplayNearestPoint({ x: saved.x, y: saved.y });
    const work = display.workArea;
    x = Math.min(Math.max(Math.round(saved.x), work.x), work.x + work.width - width);
    y = Math.min(Math.max(Math.round(saved.y), work.y), work.y + work.height - height);
  }

  managerWindow = new BrowserWindow({
    icon: appIcon,
    width,
    height,
    x,
    y,
    minWidth: managerMinWidth,
    minHeight: managerMinHeight,
    frame: false,
    backgroundColor: '#212223',
    title: 'Throw box - Library',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  managerWindow.loadFile(path.join(__dirname, 'manager.html'));
  const notifyMaximized = () => managerWindow.webContents.send('manager-maximized', managerWindow.isMaximized());
  managerWindow.on('maximize', notifyMaximized);
  managerWindow.on('unmaximize', notifyMaximized);
  managerWindow.webContents.on('did-finish-load', () => {
    notifyMaximized();
    managerWindow?.webContents.send('theme-updated', { theme: appData.theme });
  });

  managerWindow.on('close', (event) => {
    if (isQuitting) return;
    event.preventDefault();
    managerWindow.hide();
  });

  managerWindow.on('move', () => {
    if (!managerWindow || managerWindow.isMaximized()) return;
    appData.managerBounds = managerWindow.getBounds();
    saveData();
  });

  managerWindow.on('resize', () => {
    if (!managerWindow || managerWindow.isMaximized()) return;
    appData.managerBounds = managerWindow.getBounds();
    saveData();
  });

  managerWindow.on('closed', () => {
    if (managerWindow && !managerWindow.isDestroyed() && !managerWindow.isMaximized()) {
      appData.managerBounds = managerWindow.getBounds();
      saveData();
    }
    managerWindow = null;
  });
}

function movePanelToDisplay(display) {
  if (!panelWindow || panelWindow.isDestroyed()) return;
  panelDisplayId = display.id;
  const bounds = display.workArea;
  panelWindow.setBounds({
    x: bounds.x + bounds.width - panelWidth,
    y: bounds.y,
    width: panelWidth,
    height: bounds.height
  });
}

function showPanel(display) {
  if (capturingScreen) return;
  if (!panelWindow || panelWindow.isDestroyed()) {
    createPanelWindow();
    setTimeout(() => {
      if (!panelWindow || panelWindow.isDestroyed()) return;
      showPanel(display);
    }, 60);
    return;
  }
  movePanelToDisplay(display);
  if (!panelVisible) {
    panelWindow.setSkipTaskbar(true);
    panelWindow.setIgnoreMouseEvents(false);
    panelWindow.setOpacity(1);
    panelWindow.setFocusable(true);
    panelWindow.show();
    // `alwaysOnTop` only controls the window level.  Move it to the front of
    // that level every time Alt + right-edge opens it, including after another
    // always-on-top window had been active.
    panelWindow.moveTop();
    panelWindow.focus();
    panelWindow.webContents.focus();
    panelWindow.webContents.send('panel-show');
    setTimeout(() => {
      if (panelWindow && !panelWindow.isDestroyed() && panelVisible) {
        panelWindow.focus();
        panelWindow.webContents.focus();
        panelWindow.webContents.send('panel-focus-input');
      }
    }, 40);
    panelVisible = true;
    panelPointerInside = false;
  }
}

function hidePanel() {
  if (!panelWindow || panelWindow.isDestroyed() || !panelVisible) return;
  panelWindow.webContents.send('panel-hide');
  panelWindow.setSkipTaskbar(true);
  panelWindow.setOpacity(0);
  panelWindow.setIgnoreMouseEvents(true);
  panelWindow.blur();
  panelVisible = false;
  panelPointerInside = false;
}

function isPointInPanelSafeZone(point) {
  if (!panelWindow || panelWindow.isDestroyed()) return false;
  const bounds = panelWindow.getBounds();
  return (
    point.x >= bounds.x - panelSafeMarginX &&
    point.x <= bounds.x + bounds.width + panelSafeMarginX &&
    point.y >= bounds.y - panelSafeMarginY &&
    point.y <= bounds.y + bounds.height + panelSafeMarginY
  );
}

function edgeAllowed() {
  if (edgePaused()) return false;
  if (process.platform !== 'win32' || !appData.edgeExclusions.length) return true;
  try {
    const active = foregroundApp.current().toLowerCase();
    return !appData.edgeExclusions.some(file => file.toLowerCase() === active);
  } catch (error) {
    console.warn('Foreground app unavailable:', error.message);
    return true;
  }
}

function setupHooks() {
  if (process.platform === 'darwin') {
    const trusted = systemPreferences.isTrustedAccessibilityClient(false);
    if (!trusted) {
      dialog.showMessageBox({
        type: 'warning',
        title: 'アクセシビリティ権限が必要',
        message: 'マウスイベントの検知にアクセシビリティ権限が必要です。\n\nシステム設定 → プライバシーとセキュリティ → アクセシビリティ で Throw box を許可してから再起動してください。',
        buttons: ['設定を開く', 'あとで'],
      }).then(({ response }) => {
        if (response === 0) systemPreferences.isTrustedAccessibilityClient(true);
      });
      return;
    }
  }

  let previousDisplay;
  uIOhook.on('mousemove', (e) => {
    const point = screen.getCursorScreenPoint();
    const display = screen.getDisplayNearestPoint(point);
    const rightEdge = display.bounds.x + display.bounds.width;
    const nearRightEdge = point.x >= rightEdge - 2 && point.x <= rightEdge;

    const crossed = previousDisplay && previousDisplay.id !== display.id &&
      previousDisplay.bounds.x + previousDisplay.bounds.width === display.bounds.x &&
      point.y >= previousDisplay.bounds.y && point.y < previousDisplay.bounds.y + previousDisplay.bounds.height;
    const target = nearRightEdge ? display : crossed ? previousDisplay : null;
    previousDisplay = display;
    if (capturingScreen) return;
    if (e.altKey && target && edgeAllowed()) {
      showPanel(target);
      if (!appData.tutorialCompleted && !tutorialPanelOpened) {
        tutorialPanelOpened = true;
        notifyTutorialUpdate();
      }
      return;
    }

    if (!panelVisible) return;
    if (isPointInPanelSafeZone(point)) {
      panelPointerInside = true;
      return;
    }
    if (panelPointerInside) {
      hidePanel();
    }
  });

  uIOhook.start();
}

function extractTitle(text) {
  const line = String(text ?? '').split('\n')[0];
  return line.trim() || 'Untitled';
}

function createNoteRecord(payload, now) {
  return {
    id: payload.id ?? `note-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    text: typeof payload.text === 'string' ? payload.text : '',
    createdAt: payload.createdAt ?? now,
    updatedAt: payload.updatedAt ?? payload.createdAt ?? now,
    tags: Array.isArray(payload.tags)
      ? payload.tags.filter((tag) => typeof tag === 'string').map((tag) => tag.trim()).filter(Boolean)
      : [],
    pinned: payload.pinned ?? false,
    locked: payload.locked ?? false
  };
}

app.whenReady().then(() => {
  if (process.platform === 'darwin') app.dock.hide();
  try {
    const { data, recovered } = loadDataFile(dataPath);
    if (data) appData = data;
    recoveredFromBackup = recovered;
  } catch {
    dialog.showErrorBox('Throw box', 'メモとバックアップを読み込めませんでした。保存データを保護するため、終了します。');
    app.quit();
    return;
  }
  normalizeData();
  for (const note of appData.inbox) {
    if (note.exportFilename && note.exportDir === undefined) note.exportDir = appData.autoExportDir;
  }
  exporter = createExporter(appData, {
    save: saveData, notify: exportChanged, markdown: htmlToMarkdown, plain: stripHtml,
    frontmatter: buildFrontmatter, filename: sanitizeFilename, images: copyImagesToDir
  });
  appData.panelShortcut ||= '';
  if (appData.panelShortcut && registerPanelShortcut(appData.panelShortcut)) activeShortcut = appData.panelShortcut;
  saveData();
  createPanelWindow();
  createManagerWindow();
  createTray();
  setupHooks();
  void exporter.run();
  screen.on('display-removed', (_, removed) => {
    if (removed.id === panelDisplayId) movePanelToDisplay(screen.getDisplayNearestPoint(screen.getCursorScreenPoint()));
  });
  screen.on('display-metrics-changed', (_, display) => {
    if (display.id === panelDisplayId) movePanelToDisplay(display);
  });

  ipcMain.handle('capture-panel-screen', async event => {
    if (event.sender !== panelWindow?.webContents || !panelVisible || capturingScreen) return null;
    const display = screen.getDisplayMatching(panelWindow.getBounds());
    capturingScreen = true;
    try {
      panelWindow.hide();
      await new Promise(resolve => setTimeout(resolve, 150));
      const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: {
        width: Math.round(display.size.width * display.scaleFactor),
        height: Math.round(display.size.height * display.scaleFactor)
      } });
      const source = sources.find(s => s.display_id === String(display.id)) ??
        (sources.length === 1 && screen.getAllDisplays().length === 1 ? sources[0] : null);
      if (!source || source.thumbnail.isEmpty()) return null;
      const file = path.join(imageDir, 'screen-' + require('crypto').randomUUID() + '.png');
      await fs.promises.mkdir(imageDir, { recursive: true });
      await fs.promises.writeFile(file, source.thumbnail.toPNG());
      return pathToFileURL(file).href;
    } finally {
      capturingScreen = false;
      if (panelVisible && panelWindow && !panelWindow.isDestroyed()) {
        panelWindow.setOpacity(1);
        panelWindow.show();
        panelWindow.focus();
      }
    }
  });

  function shortcutState(error = '') {
    return { key: appData.panelShortcut, error: error || (appData.panelShortcut && !activeShortcut
      ? 'このキーは現在使えません。別の組み合わせを選んでください。' : '') };
  }
  ipcMain.handle('edge-exclusions', async (event, action, file) => {
    if (process.platform !== 'win32' || event.sender !== managerWindow?.webContents) return null;
    if (action === 'add') {
      const selection = await dialog.showOpenDialog(managerWindow, {
        title: 'Alt＋右端を無効にするアプリを選択',
        properties: ['openFile', 'multiSelections'],
        filters: [{ name: 'アプリケーション', extensions: ['exe'] }]
      });
      if (!selection.canceled) {
        const next = [...appData.edgeExclusions];
        for (const exe of selection.filePaths) {
          if (/\.exe$/i.test(exe) && !next.some(item => item.toLowerCase() === exe.toLowerCase())) next.push(exe);
        }
        return saveExclusions(next);
      }
    } else if (action === 'remove') {
      return saveExclusions(appData.edgeExclusions.filter(item => item !== file));
    }
    return appData.edgeExclusions;
  });
  function saveExclusions(next) {
    const previous = appData.edgeExclusions;
    appData.edgeExclusions = next;
    if (!saveData()) {
      appData.edgeExclusions = previous;
      throw new Error('Cannot save exclusions');
    }
    return next;
  }
  ipcMain.handle('get-panel-shortcut', () => shortcutState());
  ipcMain.handle('set-panel-shortcut', (_, key) => {
    if (typeof key !== 'string' || (key && !shortcutPattern.test(key))) return shortcutState('キーの組み合わせを確認してください。');
    if (key && key !== activeShortcut && !registerPanelShortcut(key)) return shortcutState('この組み合わせは使用中か、OSで予約されています。');
    const previous = appData.panelShortcut;
    appData.panelShortcut = key;
    if (!saveData()) {
      appData.panelShortcut = previous;
      if (key && key !== activeShortcut) globalShortcut.unregister(key);
      return shortcutState('設定を保存できませんでした。');
    }
    if (activeShortcut && key !== activeShortcut) globalShortcut.unregister(activeShortcut);
    activeShortcut = key;
    return shortcutState();
  });

  ipcMain.handle('get-tutorial-state', () => getTutorialState());
  ipcMain.handle('complete-tutorial', () => {
    appData.tutorialCompleted = true;
    saveData();
    notifyTutorialUpdate();
    return getTutorialState();
  });

  ipcMain.handle('add-item', (event, item) => {
    const now = Date.now();
    const payload = item && typeof item === 'object' ? item : {};
    const record = createNoteRecord(payload, now);
    const previous = appData.inbox;
    appData.inbox = [record, ...previous];
    if (!saveWithExport(record, 'new')) {
      appData.inbox = previous;
      throw new Error('Note could not be saved');
    }
    notifyLibraryUpdate();
    return appData.inbox;
  });

  ipcMain.handle('get-theme', () => {
    return appData.theme;
  });

  ipcMain.handle('set-theme', (event, payload) => {
    const nextTheme = normalizeTheme(payload?.theme);
    appData.theme = nextTheme;
    saveData();
    notifyThemeUpdate();
    return appData.theme;
  });

  ipcMain.handle('hide-panel', () => {
    hidePanel();
  });

  ipcMain.handle('open-manager', () => {
    createManagerWindow();
  });

  ipcMain.handle('manager-minimize', () => {
    if (!managerWindow) return false;
    managerWindow.minimize();
    return true;
  });

  ipcMain.handle('manager-toggle-maximize', () => {
    if (!managerWindow) return false;
    if (managerWindow.isMaximized()) managerWindow.unmaximize();
    else managerWindow.maximize();
    return true;
  });

  ipcMain.handle('manager-hide', () => {
    if (!managerWindow) return false;
    managerWindow.hide();
    return true;
  });

  ipcMain.handle('get-library', () => {
    const tagSet = new Set();
    for (const note of appData.inbox) {
      if (!Array.isArray(note.tags)) continue;
      for (const tag of note.tags) {
        if (typeof tag === 'string' && tag.trim()) tagSet.add(tag.trim());
      }
    }
    return {
      libraryLocked: appData.libraryLocked,
      notes: appData.inbox,
      tags: Array.from(tagSet).sort((a, b) => a.localeCompare(b, 'ja'))
    };
  });

  ipcMain.handle('get-library-lock', () => {
    return !!appData.libraryLocked;
  });

  ipcMain.handle('set-library-lock', (event, payload) => {
    appData.libraryLocked = !!payload?.locked;
    saveData();
    notifyLibraryUpdate();
    return appData.libraryLocked;
  });

  ipcMain.handle('save-image', async (event, payload) => {
    if (!payload || !payload.buffer) return null;
    const mime = String(payload.mime || '').toLowerCase();
    let ext = 'png';
    if (mime.includes('jpeg') || mime.includes('jpg')) ext = 'jpg';
    else if (mime.includes('gif')) ext = 'gif';
    else if (mime.includes('webp')) ext = 'webp';
    if (!fs.existsSync(imageDir)) {
      fs.mkdirSync(imageDir, { recursive: true });
    }
    const filename = `img-${Date.now()}-${Math.floor(Math.random() * 1000)}.${ext}`;
    const filePath = path.join(imageDir, filename);
    await fs.promises.writeFile(filePath, Buffer.from(payload.buffer));
    return { path: filePath };
  });

  ipcMain.handle('create-note', (event, payload) => {
    if (appData.libraryLocked) return appData.inbox;
    const now = Date.now();
    const record = createNoteRecord(payload || {}, now);
    const previous = appData.inbox;
    appData.inbox = [record, ...previous];
    if (!saveData()) {
      appData.inbox = previous;
      throw new Error('Note could not be saved');
    }
    notifyLibraryUpdate();
    return appData.inbox;
  });

  ipcMain.handle('update-note', (event, payload) => {
    if (typeof payload?.expectedText === 'string') {
      const current = appData.inbox.find(n => n.id === payload.id);
      if (!current || appData.libraryLocked || current.locked ||
          (current.text || '') !== payload.expectedText) return null;
    }
    if (appData.libraryLocked) return appData.inbox;
    if (!payload || typeof payload.id !== 'string') return appData.inbox;
    const note = appData.inbox.find((n) => n.id === payload.id);
    if (!note) return appData.inbox;
    if (note.locked && ('text' in payload || 'tags' in payload)) return appData.inbox;
    const previous = {...note};
    let textUpdated = false;
    if (typeof payload.text === 'string') {
      note.text = payload.text;
      note.updatedAt = Date.now();
      textUpdated = true;
    }
    if ('tags' in payload) {
      note.tags = Array.isArray(payload.tags)
        ? payload.tags.filter((tag) => typeof tag === 'string').map((tag) => tag.trim()).filter(Boolean)
        : [];
      note.updatedAt = Date.now();
    }
    if (typeof payload.pinned === 'boolean') {
      note.pinned = payload.pinned;
      note.updatedAt = Date.now();
    }
    if (typeof payload.locked === 'boolean') {
      note.locked = payload.locked;
      note.updatedAt = Date.now();
    }
    if (!(textUpdated ? saveWithExport(note, 'edit') : saveData())) {
      Object.assign(note, previous);
      throw new Error('Note could not be saved');
    }
    notifyLibraryUpdate();
    return appData.inbox;
  });

  ipcMain.handle('append-note', (event, payload) => {
    if (appData.libraryLocked || typeof payload?.id !== 'string') throw new Error('Append unavailable');
    const note = appData.inbox.find((n) => n.id === payload.id);
    if (!note || note.locked) throw new Error('Append unavailable');
    const appendHtml = typeof payload.html === 'string' ? payload.html.trim() : '';
    if (!appendHtml) throw new Error('Empty append');
    const previous = { ...note };
    const appendBlock = `<div class="append-marker">&gt;</div>${appendHtml}`;
    note.text = note.text && note.text.trim()
      ? `${note.text}<div><br></div>${appendBlock}`
      : appendBlock;
    if (Array.isArray(payload.tags) && payload.tags.length > 0) {
      const existing = new Set(note.tags || []);
      for (const tag of payload.tags) {
        const t = String(tag).trim();
        if (t) existing.add(t);
      }
      note.tags = Array.from(existing);
    }
    note.updatedAt = Date.now();
    if (!saveWithExport(note, 'append', appendHtml, note.tags.filter(t => !previous.tags.includes(t)))) {
      Object.assign(note, previous);
      throw new Error('Note could not be saved');
    }
    notifyLibraryUpdate();
    return appData.inbox;
  });

  ipcMain.handle('remove-tags', (event, payload) => {
    if (appData.libraryLocked) return appData.inbox;
    const rawTags = Array.isArray(payload?.tags) ? payload.tags : [];
    const targets = rawTags
      .map((tag) => String(tag || '').trim())
      .filter(Boolean);
    if (targets.length === 0) return appData.inbox;
    const targetSet = new Set(targets);
    const now = Date.now();
    for (const note of appData.inbox) {
      if (!Array.isArray(note.tags) || note.tags.length === 0) continue;
      const nextTags = note.tags.filter((tag) => !targetSet.has(String(tag).trim()));
      if (nextTags.length === note.tags.length) continue;
      note.tags = nextTags;
      note.updatedAt = now;
    }
    saveData();
    notifyLibraryUpdate();
    return appData.inbox;
  });

  ipcMain.handle('export-note', async (event, payload) => {
    if (!payload || typeof payload.id !== 'string') return { saved: false };
    const note = appData.inbox.find((n) => n.id === payload.id);
    if (!note) return { saved: false };
    const titleLine = stripHtml(note.text ?? '').split('\n')[0].trim() || 'note';
    const fmt = resolveExportFormat();
    const defaultExt = fmt === 'txt' ? 'txt' : 'md';
    const filename = `${sanitizeFilename(titleLine)}.${defaultExt}`;
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: 'メモを書き出し',
      defaultPath: path.join(app.getPath('documents'), filename),
      filters: [
        { name: 'Markdown', extensions: ['md'] },
        { name: 'Text', extensions: ['txt'] }
      ]
    });
    if (canceled || !filePath) return { saved: false };
    let content;
    if (filePath.endsWith('.txt')) {
      content = stripHtml(note.text ?? '');
    } else {
      const processedHtml = await copyImagesToDir(note.text ?? '', path.dirname(filePath));
      content = buildFrontmatter(note) + htmlToMarkdown(processedHtml);
    }
    await fs.promises.writeFile(filePath, content, 'utf8');
    return { saved: true, path: filePath };
  });

  ipcMain.handle('export-notes-by-tag', async () => {
    const buckets = new Map();
    for (const note of appData.inbox) {
      const noteTags = Array.isArray(note.tags) ? note.tags : [];
      if (noteTags.length === 0) {
        if (!buckets.has('未タグ')) buckets.set('未タグ', []);
        buckets.get('未タグ').push(note);
        continue;
      }
      for (const rawTag of noteTags) {
        const tag = String(rawTag || '').trim();
        if (!tag) continue;
        if (!buckets.has(tag)) buckets.set(tag, []);
        buckets.get(tag).push(note);
      }
    }

    if (buckets.size === 0) return { saved: false };

    const fmt = resolveExportFormat();
    const isMd = fmt === 'md';
    const ext = isMd ? 'md' : 'txt';

    const picked = await dialog.showOpenDialog({
      title: `タグ別${isMd ? 'Markdown' : 'TXT'}の保存先を選択`,
      defaultPath: app.getPath('documents'),
      properties: ['openDirectory', 'createDirectory']
    });
    if (picked.canceled || !picked.filePaths?.[0]) return { saved: false };

    const dirPath = picked.filePaths[0];
    const usedNames = new Set();
    let count = 0;

    for (const [tag, notes] of buckets.entries()) {
      const base = sanitizeFilename(`tag_${tag}`);
      let filename = `${base}.${ext}`;
      let suffix = 2;
      while (usedNames.has(filename)) {
        filename = `${base}_${suffix}.${ext}`;
        suffix += 1;
      }
      usedNames.add(filename);

      const lines = [];
      if (isMd) {
        const sanitizedTag = tag.replace(/\s+/g, '_').replace(/"/g, '\\"');
        lines.push('---');
        lines.push(`tags:\n  - "${sanitizedTag}"`);
        lines.push('---');
        lines.push('');
      }
      lines.push(`# ${tag}`, '');

      for (const note of notes) {
        const body = isMd ? htmlToMarkdown(await copyImagesToDir(note.text ?? '',dirPath)) : stripHtml(note.text ?? '');
        const title = body.split('\n')[0].replace(/^#+\s*/, '').trim() || '無題';
        lines.push(`## ${title}`);
        lines.push(`作成: ${new Date(note.createdAt ?? 0).toLocaleString('ja-JP')}`);
        lines.push(`更新: ${new Date(note.updatedAt ?? note.createdAt ?? 0).toLocaleString('ja-JP')}`);
        lines.push('');
        lines.push(body || '(本文なし)');
        lines.push('');
        lines.push('---');
        lines.push('');
      }

      await fs.promises.writeFile(path.join(dirPath, filename), lines.join('\n'), 'utf8');
      count += 1;
    }

    return { saved: true, count, dirPath };
  });

  ipcMain.handle('get-auto-start', () => {
    return app.getLoginItemSettings().openAtLogin;
  });

  ipcMain.handle('set-auto-start', (event, enabled) => {
    if (app.isPackaged) {
      app.setLoginItemSettings({ openAtLogin: !!enabled });
    }
    return app.getLoginItemSettings().openAtLogin;
  });

  ipcMain.handle('export-status', () => exporter.state());
  ipcMain.handle('retry-export', async () => {
    await exporter.run();
    return exporter.state();
  });
  ipcMain.handle('open-export-dir', async () => {
    const dir = appData.autoExportDir;
    if (!dir || !fs.statSync(dir).isDirectory()) return false;
    return !(await require('electron').shell.openPath(dir));
  });
  ipcMain.handle('set-export-mode', (_, mode, name) => {
    if (!['individual','daily','single'].includes(mode)) throw new Error('Invalid mode');
    const singleNoteName = markdownName(name ?? appData.singleNoteName);
    if (!singleNoteName) return {...exporter.state(), invalidName:true};
    return changeExportSettings({dailyNoteMode:mode==='daily',singleNoteMode:mode==='single',singleNoteName});
  });
  ipcMain.handle('get-export-dir', () => {
    return appData.autoExportDir;
  });

  ipcMain.handle('get-export-format', () => {
    return appData.exportFormat ?? 'auto';
  });

  ipcMain.handle('set-export-format', (event, format) => {
    if (!['auto', 'md', 'txt'].includes(format)) return appData.exportFormat;
    changeExportSettings({exportFormat:format});
    return appData.exportFormat;
  });

  ipcMain.handle('get-daily-note-mode', () => {
    return !!appData.dailyNoteMode;
  });

  ipcMain.handle('set-daily-note-mode', (event, enabled) => {
    changeExportSettings({dailyNoteMode:!!enabled,singleNoteMode:false});
    return appData.dailyNoteMode;
  });

  ipcMain.handle('select-export-dir', async () => {
    const result = await dialog.showOpenDialog({
      title: '自動書き出しフォルダを選択',
      defaultPath: appData.autoExportDir || app.getPath('documents'),
      properties: ['openDirectory', 'createDirectory']
    });
    if (result.canceled || !result.filePaths?.[0]) return appData.autoExportDir;
    changeExportSettings({autoExportDir:result.filePaths[0]});
    return appData.autoExportDir;
  });

  ipcMain.handle('clear-export-dir', () => {
    changeExportSettings({autoExportDir:null});
    return null;
  });

  ipcMain.handle('delete-note', (event, payload) => {
    if (appData.libraryLocked) return appData.inbox;
    if (!payload || typeof payload.id !== 'string') return appData.inbox;
    appData.inbox = appData.inbox.filter((n) => n.locked || n.id !== payload.id);
    appData.pendingExports = appData.pendingExports.filter(j => appData.inbox.some(n => n.id === j.id));
    saveData();
    void exporter.run();
    notifyLibraryUpdate();
    return appData.inbox;
  });

  ipcMain.handle('delete-notes', (event, payload) => {
    if (appData.libraryLocked) return appData.inbox;
    if (!payload || !Array.isArray(payload.ids)) return appData.inbox;
    const ids = payload.ids.filter((id) => typeof id === 'string');
    if (ids.length === 0) return appData.inbox;
    if (appData.inbox.some(n => n.locked && ids.includes(n.id))) return appData.inbox;
    appData.inbox = appData.inbox.filter((n) => !ids.includes(n.id));
    appData.pendingExports = appData.pendingExports.filter(j => !ids.includes(j.id));
    saveData();
    void exporter.run();
    notifyLibraryUpdate();
    return appData.inbox;
  });

  ipcMain.handle('update-notes-lock', (event, payload) => {
    if (appData.libraryLocked) return appData.inbox;
    if (!payload || !Array.isArray(payload.ids)) return appData.inbox;
    if (typeof payload.locked !== 'boolean') return appData.inbox;
    const ids = payload.ids.filter((id) => typeof id === 'string');
    if (ids.length === 0) return appData.inbox;
    const idSet = new Set(ids);
    const now = Date.now();
    for (const note of appData.inbox) {
      if (!idSet.has(note.id)) continue;
      note.locked = payload.locked;
      note.updatedAt = now;
    }
    saveData();
    notifyLibraryUpdate();
    return appData.inbox;
  });
});

app.on('window-all-closed', () => {
  // keep running in tray
});

app.on('before-quit', () => {
  clearTimeout(pauseTimer);
  if (activeShortcut) globalShortcut.unregister(activeShortcut);
  isQuitting = true;
  try {
    uIOhook.stop();
  } catch {
    // ignore shutdown errors
  }
});
