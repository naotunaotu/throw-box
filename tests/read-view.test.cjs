const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const assert = require('assert/strict');
const root = path.resolve(__dirname, '..');
const artifacts = fs.mkdtempSync(path.join(require('os').tmpdir(), 'throw-box-read-test-'));
app.setPath('userData', path.join(artifacts, 'user-data'));
app.disableHardwareAcceleration();
const errors = []; setTimeout(() => { console.error("QA deadline"); app.exit(1); }, 30000).unref();
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function run() {
  await app.whenReady();
  const window = new BrowserWindow({ width: 1000, height: 700, show: false,
    webPreferences: { preload: path.join(__dirname, 'read-view-preload.cjs'), contextIsolation: true, backgroundThrottling: false, offscreen: true }
  });
  window.webContents.on('console-message', (_e, level, message) => { if (level === 3) errors.push(message); });
  let html = fs.readFileSync(path.join(root, 'manager.html'), 'utf8');
  html = html.replace(/(src|href)="([^":]+\.(?:js|css))"/g, (_, attr, file) => {
    const target = path.join(root, file);
    return `${attr}="${pathToFileURL(target)}"`;
  });
  const fixture = path.join(artifacts, 'fixture.html');
  fs.writeFileSync(fixture, html);
  await window.loadFile(fixture);
  const js = async (code) => { try { return await window.webContents.executeJavaScript(code); } catch (error) { console.error("JS failed: " + code); console.error(errors); throw error; } };
  const settle = async () => { await delay(150); };
  await settle();
  await js('document.fonts.ready');
  await js('applySortOrder("updated-desc")');
  const elapsed = await js('(() => { const t=performance.now(); enterReadMode(); return performance.now()-t; })()');
  await settle();
  const count = await js('document.querySelectorAll(".read-note").length');
  console.log(JSON.stringify({ mode: 'virtual', notes: 5000, synchronousEnterMs: elapsed, mountedCards: count }));
  assert(count > 0 && count < 50, 'Only nearby cards should be mounted');
  await js(`window.readTest = {
    visible() {
      const viewport = readView.getBoundingClientRect();
      const cards = [...readView.querySelectorAll('.read-note')];
      const card = cards.find(c => c.getBoundingClientRect().bottom > viewport.top + 24);
      return card ? { id: card.dataset.noteId, y: card.getBoundingClientRect().top - viewport.top } : null;
    },
    covered() {
      const view = readView.getBoundingClientRect();
      const cards = [...readView.querySelectorAll('.read-note')];
      if (!cards.length) return false;
      const first = cards[0].getBoundingClientRect(), last = cards.at(-1).getBoundingClientRect();
      return first.top <= view.top + 25 && last.bottom >= Math.min(view.bottom - 25, view.top + readView.scrollHeight - readView.scrollTop - 24);
    }
  }; void 0;`);
  assert.equal(await js('readTest.covered()'), true, 'Viewport should be filled');
  // Scrolling across unmeasured notes must not create gaps or grow the DOM.
  for (const fraction of [0.1, 0.5, 0.9, 0.35, 0.02]) {
    await js(`readView.scrollTop=readView.scrollHeight*${fraction}; readView.dispatchEvent(new Event('scroll'));`);
    await settle();
    assert.equal(await js('readTest.covered()'), true, `Viewport gap at ${fraction}`);
    assert(await js('readView.querySelectorAll(".read-note").length') < 50);
  }
  // A growing card above the viewport should not move the note being read.
  await js("readView.scrollTop=virtualReadView.index.offset(130)+24+15; readView.dispatchEvent(new Event('scroll'))"); await settle();
  await js(`window.beforeGrowth = readTest.visible();
    window.above = [...readView.querySelectorAll('.read-note')].find(c => c.getBoundingClientRect().bottom < readView.getBoundingClientRect().top);
    if (!above) throw new Error('Expected an overscan card above the viewport');
    above.querySelector('.read-note-body').insertAdjacentHTML('beforeend', '<div style="height:350px">Delayed image / content growth</div>');`);
  await settle();
  assert.equal(await js('readTest.visible().id === beforeGrowth.id && Math.abs(readTest.visible().y - beforeGrowth.y) < 2'), true, 'Height changes must preserve reading position');
  // Removing the temporary DOM edit restores the height and must preserve the anchor too.
  await js('above.querySelector(".read-note-body").lastElementChild.remove()');
  await settle();
  assert.equal(await js('readTest.visible().id === beforeGrowth.id && Math.abs(readTest.visible().y - beforeGrowth.y) < 2'), true);
  // A new note before the viewport preserves the current note and its offset.
  await js('window.beforeUpdate=readTest.visible(); window.testAPI.prepend()');
  await settle();
  assert.equal(await js('readTest.visible().id === beforeUpdate.id && Math.abs(readTest.visible().y - beforeUpdate.y) < 2'), true, 'Insertion should preserve position');
  const oldId = await js('readTest.visible().id');
  window.setSize(680, 700);
  await settle();
  assert.equal(await js('readTest.visible().id'), oldId, 'Width changes should preserve the visible note');
  assert.equal(await js('readTest.covered()'), true);
  // Toggling modes should preserve position.
  await js('window.beforeToggle=readTest.visible(); exitReadMode();');
  await settle();
  await js('enterReadMode()');
  await settle();
  assert.equal(await js('readTest.visible().id === beforeToggle.id && Math.abs(readTest.visible().y - beforeToggle.y) < 2'), true, 'Reopening should preserve position');
  // The final note remains reachable despite estimates changing along the way.
  await js('readView.scrollTop=readView.scrollHeight; readView.dispatchEvent(new Event("scroll"))');
  await settle();
  assert.equal(await js('!!readView.querySelector("[data-note-id=note-4999]")'), true, 'Last note should be reachable');
  // Full-text filtering includes unmounted notes and resets to the first result.
  await js('searchInput.value="unique-last-note"; searchInput.dispatchEvent(new Event("input"))');
  await settle();
  assert.equal(await js('readView.querySelectorAll(".read-note").length'), 1);
  assert.equal(await js('readView.querySelector(".read-note").dataset.noteId'), 'note-4999');
  assert.equal(await js('readView.scrollTop'), 0);
  await js('readView.querySelector(".read-note").dispatchEvent(new MouseEvent("dblclick", {bubbles:true}))');
  await settle();
  assert.equal(await js('readMode'), false);
  assert.equal(await js('activeNoteId'), 'note-4999');
  assert.ok(await js('editor.clientWidth > 0 && noteList.clientWidth === 0'));
  await js('document.querySelector("#back-to-notes").click(); searchInput.value=""; searchInput.dispatchEvent(new Event("input")); noteList.scrollTop=3800; window.listOffset=noteList.scrollTop; noteList.children[50].click()');
  await settle();
  await js('document.querySelector("#back-to-notes").click()');
  assert.ok(await js('listOffset > 0 && noteList.scrollTop === listOffset'));
  await js('enterReadMode(); readManagementToggle.click()');
  assert.ok(await js('readManagement.matches(":popover-open") && readManagement.contains(tagDeleteToggle) && readManagement.contains(exportTagsButton)'));
  assert.ok(await js('readManagement.getBoundingClientRect().right <= innerWidth'));
  await js('tagDeleteToggle.click()');
  assert.ok(await js('tagDeleteMode && !readManagement.matches(":popover-open")'));
  await js('readManagementToggle.click(); tagDeleteToggle.click(); exitReadMode()');
  assert.ok(await js('!tagDeleteMode && tagDeleteToggle.parentElement === tagDeleteHome'));
  // No matches, tag filters, sort direction, and empty library.
  await js('enterReadMode(); searchInput.value="no-such-note"; searchInput.dispatchEvent(new Event("input"))');
  await settle();
  assert.equal(await js('readView.querySelectorAll(".read-note").length'), 0);
  await js('searchInput.value=""; activeTag="odd"; renderReadView();');
  await settle();
  assert.equal(await js('[...readView.querySelectorAll(".read-note")].every(c => Number(c.dataset.noteId.split("-")[1]) % 2 === 1)'), true);
  await js('activeTag="all"; applySortOrder("created-asc")');
  await settle();
  assert.equal(await js('readView.querySelector(".read-note").dataset.noteId'), 'note-4999');
  await fs.promises.writeFile(path.join(artifacts, 'virtual-read.png'), (await window.webContents.capturePage()).toPNG());
  await js('window.testAPI.clear()');
  await settle();
  assert.equal(await js('readView.querySelectorAll(".read-note").length'), 0);
  assert.deepEqual(errors, []);
  console.log('PASS: bounded DOM, deep scroll, variable heights, insertion anchor, resize, mode toggle, last note, full-text search, double-click editing, filters, sorting, empty results');
  console.log('Screenshot: ' + path.join(artifacts, 'virtual-read.png'));
  app.quit();
}
run().catch((error) => { console.error(error); app.exit(1); });





