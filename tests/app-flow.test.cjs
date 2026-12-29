const { app, BrowserWindow, dialog } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { uIOhook } = require('uiohook-napi');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'throw-box-flow-'));
const exportsDir = path.join(dir, 'exports');
fs.mkdirSync(exportsDir);
app.setPath('userData', dir);
app.disableHardwareAcceleration();
// Exercise the actual IPC and renderer code without capturing system-wide input.
uIOhook.start = uIOhook.stop = () => {};
dialog.showOpenDialog = async () => ({ filePaths: [exportsDir], canceled: false });
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check) {
  for (let i = 0; i < 150; i++) {
    if (await check()) return;
    await delay(30);
  }
  throw new Error('Timed out waiting for ' + check);
}
const { Menu } = require('electron');
const originalBuild = Menu.buildFromTemplate;
let trayItems;
Menu.buildFromTemplate = function(template) {
  if (template.some(item => item.label === 'メモパネルを表示')) trayItems = template;
  return originalBuild.call(this, template);
};
require('../main');
app.whenReady().then(async () => {
  try {
    await until(() => BrowserWindow.getAllWindows().length === 2 &&
      BrowserWindow.getAllWindows().every(w => !w.webContents.isLoading() && w.webContents.getURL()));
    const run = name => {
      const win = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith(name));
      return code => win.webContents.executeJavaScript(code);
    };
    const panel = run('renderer.html'), manager = run('manager.html');
    await until(() => manager('document.querySelector("#tutorial-dialog").open'));
    await manager('document.querySelector("#tutorial-skip").click()');
    await until(() => manager('!document.querySelector("#tutorial-dialog").open'));
    const { desktopCapturer, nativeImage, screen } = require('electron');
    const inbox = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('renderer.html'));
    await until(() => inbox.getOpacity() === 0);
    const display = screen.getPrimaryDisplay();
    const originalCursor = screen.getCursorScreenPoint;
    screen.getCursorScreenPoint = () => ({ x: display.bounds.x + display.bounds.width - 1, y: display.bounds.y + 100 });
    const edge = () => uIOhook.emit('mousemove', { altKey: true });
    const stored = () => require('../note-storage').loadDataFile(path.join(dir, 'brain-anchor.json')).data;
    const pause = () => trayItems.find(item => item.submenu).submenu;
    const resume = () => trayItems.find(item => item.label?.endsWith('を再開')).click();
    pause()[0].click();
    assert.ok(stored().edgePauseUntil > Date.now());
    edge();
    assert.equal(inbox.getOpacity(), 0);
    resume();
    pause()[3].click();
    assert.equal(stored().edgePauseUntil, -1);
    edge();
    assert.equal(inbox.getOpacity(), 0);
    resume();
    assert.equal(stored().edgePauseUntil, 0);
    if (process.platform === 'win32') {
      const foreground = require('../foreground-app');
      const current = foreground.current;
      assert.equal(typeof current(), 'string');
      const picker = dialog.showOpenDialog;
      const exe = 'C:\\Example\\Test.exe';
      dialog.showOpenDialog = async () => ({ filePaths: [exe, exe.toUpperCase()], canceled: false });
      foreground.current = () => exe.toLowerCase();
      await manager("document.querySelector('#edge-add').click()");
      await until(() => manager("document.querySelectorAll('#edge-list button').length === 1"));
      assert.deepEqual(stored().edgeExclusions, [exe]);
      assert.equal(await manager("document.getElementById('edge-count').textContent"), '1件');
      edge();
      assert.equal(inbox.getOpacity(), 0);
      await manager("document.querySelector('#edge-list button').click()");
      await until(() => manager("!document.querySelector('#edge-list button')"));
      assert.deepEqual(stored().edgeExclusions, []);
      dialog.showOpenDialog = picker;
      foreground.current = current;
    }
    console.log('PASS: tray pause, resume, foreground exclusions and persistence');
    uIOhook.emit('mousemove', { altKey: true });
    screen.getCursorScreenPoint = originalCursor;
    assert.equal(inbox.getOpacity(), 1);
    const thumbnail = nativeImage.createFromBitmap(Buffer.alloc(16, 255), { width: 2, height: 2 });
    const originalSources = desktopCapturer.getSources;
    let hiddenDuringCapture = false;
    desktopCapturer.getSources = async () => {
      hiddenDuringCapture = !inbox.isVisible();
      return [{ display_id: 'other', thumbnail: nativeImage.createEmpty() }, { display_id: String(display.id), thumbnail }];
    };
    await panel("document.querySelector('#capture-screen').click()");
    await until(() => panel("!!input.querySelector('img') && !captureButton.disabled"));
    assert.ok(hiddenDuringCapture && inbox.isVisible());
    assert.equal(inbox.getOpacity(), 1);
    assert.ok(await panel("JSON.parse(localStorage.getItem(DRAFT_STORAGE_KEY)).html.includes('screen-')"));
    desktopCapturer.getSources = originalSources;
    await panel("document.querySelector('#clear-draft').click()");
    await panel(`libraryTags = ['前仕事','仕事','仕事用'];
      input.focus();
      document.execCommand('insertText',false,'本文 ＃仕')`);
    await until(() => panel("tagCompletion.open"));
    assert.equal(await panel("document.querySelector('#input-tag-list [role=option]').textContent"), '#仕事');
    await panel(`input.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown'}));
      input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true}))`);
    assert.equal(await panel("input.textContent"), '本文 ＃仕');
    await panel("input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}))");
    assert.deepEqual(await panel("getMergedTags()"), ['仕事']);
    assert.equal(await panel("toPlainText(buildItem().text).trim()"), '本文');
    await panel(`input.textContent='本文 #仕 続き';
      window.getSelection().collapse(input.firstChild,5);
      input.dispatchEvent(new Event('input'));
      document.querySelector('#input-tag-list [role=option]').click()`);
    assert.equal(await panel("input.textContent"), '本文 #仕事 続き');
    await panel("input.textContent='Issue #123 ＃１２ 色 #fff #ffffff #212223 #--- #add #cafe #2026-04 #仕事'");
    assert.deepEqual(await panel("getMergedTags()"), ['add', 'cafe', '2026-04', '仕事']);
    assert.equal(await panel("toPlainText(buildItem().text).trim()"), 'Issue #123 ＃１２ 色 #fff #ffffff #212223 #---');
    await panel(`input.focus();
      input.textContent='下書き #仕';
      window.getSelection().collapse(input.firstChild, input.firstChild.length);
      input.dispatchEvent(new Event('input'))`);
    await until(() => panel("tagCompletion.open"));
    await panel("input.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))");
    assert.equal(await panel("tagCompletion.open"), false);
    assert.equal(inbox.getOpacity(), 1);
    await panel("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',isComposing:true,cancelable:true}))");
    assert.equal(inbox.getOpacity(), 1);
    await panel("document.getElementById('pin-picker').showPopover()");
    await panel("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',cancelable:true}))");
    assert.equal(inbox.getOpacity(), 1);
    await panel("document.getElementById('pin-picker').hidePopover()");
    await panel("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',cancelable:true}))");
    await until(() => inbox.getOpacity() === 0);
    assert.ok(await panel("JSON.parse(localStorage.getItem(DRAFT_STORAGE_KEY))?.html.includes('下書き')"));
    await panel("resetComposerForNewNote();clearDraft();libraryTags=[]");
    assert.deepEqual(await manager('electronAPI.getPanelShortcut()'), { key: '', error: '' });
    const library = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('manager.html'));
    await manager("document.getElementById('win-maximize').click()");
    await until(() => library.isMaximized() && manager("document.getElementById('win-maximize').title === '元に戻す'"));
    await manager("document.getElementById('win-maximize').click()");
    await until(() => !library.isMaximized() && manager("document.getElementById('win-maximize').title === '最大化'"));
    await manager("document.getElementById('win-minimize').click()");
    await until(() => library.isMinimized());
    library.restore();
    await until(() => !library.isMinimized());
    await manager("document.getElementById('win-close').click()");
    await until(() => !library.isVisible());
    await panel('electronAPI.openManager()');
    await until(() => library.isVisible());
    await manager("document.querySelector('#settings-toggle').click()");
    assert.equal(await manager("settingsPopover.querySelectorAll('details[open]').length"), 0);
    await manager("document.querySelector('#export-settings summary').click()");
    assert.ok(await manager("document.getElementById('export-settings').open && clearExportDirButton.hidden"));
    if (process.platform === 'win32') {
      await manager("document.querySelector('#edge-settings summary').click()");
      assert.ok(await manager("document.getElementById('edge-settings').open && !document.getElementById('export-settings').open"));
    }
    await manager("document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'}))");
    assert.ok(await manager("settingsPopover.classList.contains('hidden') && !settingsPopover.querySelector('details[open]')"));
    await manager("settingsToggle.click()");
    for (const [width, height] of [[1000, 700], [640, 460]]) {
      library.setContentSize(width, height);
      await until(() => manager(`innerWidth === ${width} && (() => {
        const box = settingsPopover.getBoundingClientRect();
        const check = document.querySelector('#auto-start-checkbox').getBoundingClientRect();
        return box.left >= 0 && box.bottom <= innerHeight && box.right <= innerWidth &&
          settingsPopover.scrollWidth === settingsPopover.clientWidth && check.width === 16;
      })()`));
    }
    await manager("document.querySelector('#settings-toggle').click()");
    await manager(`document.querySelector('#settings-toggle').click();
      const shortcut = document.querySelector('#panel-shortcut');
      shortcut.click();
      shortcut.dispatchEvent(new KeyboardEvent('keydown', { code: 'F11', ctrlKey: true, shiftKey: true }));`);
    await until(() => manager("document.querySelector('#panel-shortcut').textContent === 'Ctrl+Shift+F11'"));
    assert.ok(require('electron').globalShortcut.isRegistered('Ctrl+Shift+F11'));
    assert.equal(require('../note-storage').loadDataFile(path.join(dir, 'brain-anchor.json')).data.panelShortcut, 'Ctrl+Shift+F11');
    const invalid = await manager("electronAPI.setPanelShortcut('A')");
    assert.ok(invalid.error);
    assert.equal(invalid.key, 'Ctrl+Shift+F11');
    await manager("document.querySelector('#clear-panel-shortcut').click()");
    await until(() => manager("document.querySelector('#panel-shortcut').textContent === '未設定'"));
    assert.equal(require('electron').globalShortcut.isRegistered('Ctrl+Shift+F11'), false);
    await manager("electronAPI.setTheme({theme:'light'})");
    await until(() => panel("document.body.dataset.theme === 'light'"));
    await manager('electronAPI.selectExportDir()');
    await manager("electronAPI.setExportFormat('txt')");
    await panel("input.innerHTML='title<div>first &amp; second</div>';composerTagsInput.value='#sample'");
    BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('renderer.html'))
      .webContents.send('panel-hide');
    await until(() => panel("JSON.parse(localStorage.getItem(DRAFT_STORAGE_KEY))?.tags.includes('sample')"));
    await panel('addItem()');
    const firstExport = path.join(exportsDir, 'title.txt');
    await until(() => fs.existsSync(firstExport) &&
      fs.readFileSync(firstExport, 'utf8') === 'title\nfirst & second');
    await panel("input.innerHTML='title<div>another</div>';addItem()");
    await until(() => fs.existsSync(path.join(exportsDir, 'title (2).txt')));
    await until(() => manager('notes.length === 2'));
    await manager("activateNote(notes[1]);editor.innerHTML='edited';editor.dispatchEvent(new Event('input'));activateNote(notes[0])");
    await until(() => manager("electronAPI.getLibrary().then(d => d.notes[1].text === 'edited')"));
    assert.equal(await manager("electronAPI.getLibrary().then(d => d.notes[0].text)"), 'title<div>another</div>');
    assert.equal(await panel("getNotePreview({ text: '1行だけ' })"), '1行だけ');
    assert.equal(
      await panel("getNotePreview({ text: 'A &amp; B<div><br></div><div class=\"append-marker\">&gt;</div>追記1 &gt; 2' })"),
      'A & B\n> 追記1 > 2'
    );
    await manager('electronAPI.updateNote({id:notes[0].id,locked:true})');
    await until(() => panel("document.querySelector('.recent-note-chip')?.disabled === true"));
    await panel("(async()=>{setAppendTarget((await electronAPI.getLibrary()).notes[0]);input.innerHTML='draft';await addItem()})()");
    assert.equal(await panel('input.innerHTML'), 'draft');
    assert.equal(await panel("getComputedStyle(document.querySelector('.save-row')).display !== 'none'"), true);
    assert.equal(await panel("saveStatus.classList.contains('error') && saveStatus.textContent.includes('追記できません')"), true);
    await manager('electronAPI.deleteNotes({ids:notes.map(n=>n.id)})');
    assert.equal(await manager('electronAPI.getLibrary().then(d=>d.notes.length)'), 2);
    await manager('electronAPI.updateNote({id:notes[0].id,locked:false})');
    await panel('addItem()');
    await until(() => manager("electronAPI.getLibrary().then(d=>d.notes[0].text.endsWith('draft'))"));
    await until(() => panel("appendPreviewBody.textContent === 'title\\nanother\\n> draft' && saveStatus.textContent === '追記済み'"));
    await manager("electronAPI.setExportFormat('md')");
    await manager('electronAPI.setDailyNoteMode(true)');
    await panel("setAppendTarget(null);input.innerHTML='daily text';addItem()");
    await until(() => fs.readdirSync(exportsDir).some(name => /^\d{4}-.*\.md$/.test(name) &&
      fs.readFileSync(path.join(exportsDir, name), 'utf8').includes('daily text')));
    const result = await manager('electronAPI.exportNotesByTag()');
    assert.equal(result.saved, true);
    assert.ok(fs.existsSync(path.join(exportsDir, 'tag_sample.md')));
    const { data } = require('../note-storage').loadDataFile(path.join(dir, 'brain-anchor.json'));
    assert.equal(data.inbox.length, 3);
    assert.equal(data.theme, 'light');
    assert.equal(data.tutorialCompleted, true);
    assert.equal(data.dailyNoteMode, true);
    // A directory at the atomic-write temp path forces a real disk write failure.
    fs.mkdirSync(path.join(dir, 'brain-anchor.json.tmp'));
    await panel("input.innerHTML='retry me';addItem()");
    assert.equal(await panel('input.textContent'), 'retry me');
    assert.equal(await panel('electronAPI.getLibrary().then(d=>d.notes.length)'), 3);
    fs.rmdirSync(path.join(dir, 'brain-anchor.json.tmp'));
    await panel('addItem()');
    assert.equal(await panel('electronAPI.getLibrary().then(d=>d.notes.length)'), 4);
    await until(() => manager("notes.length === 4 && tags.includes('sample')"));
    await manager(`activateNote(notes.find(n => n.text === 'retry me'));
      editor.focus();
      editor.textContent = '確認 #123 #ffffff #sam';
      window.getSelection().collapse(editor.firstChild, editor.textContent.length);
      editor.dispatchEvent(new Event('input'));`);
    assert.equal(await manager("document.querySelector('#editor-tag-list [role=option]').textContent"), '#sample');
    await manager(`editor.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab'}));
      editor.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}));
      editor.blur()`);
    await until(() => manager("electronAPI.getLibrary().then(d=>d.notes.some(n=>n.text==='確認 #123 #ffffff' && n.tags.includes('sample') && !n.tags.includes('123') && !n.tags.includes('ffffff')))"));
    console.log('PASS: first launch, theme, tagged draft, capture, rapid edit/switch, locks, append, TXT/Markdown exports and persistence');
    app.exit(0);
  } catch (error) {
    console.error(error);
    app.exit(1);
  }
});
