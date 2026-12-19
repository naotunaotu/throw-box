const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');

if (!process.versions.electron) {
  const {spawnSync} = require('node:child_process');
  const test = require('node:test');
  test('retry after app restart and avoid duplicate appends after interrupted bookkeeping', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'tb-restart-'));
    const vault = path.join(root,'Vault');
    fs.mkdirSync(path.join(vault,'.obsidian'),{recursive:true});
    const file = path.join(vault,'Inbox.md');
    const data = path.join(root,'brain-anchor.json');
    fs.writeFileSync(file,'# Before\n');
    fs.writeFileSync(data,JSON.stringify({
      inbox:[], tutorialCompleted:true, autoExportDir:vault, singleNoteMode:true
    }));
    const env = {...process.env};
    delete env.ELECTRON_RUN_AS_NODE;
    function launch(step) {
      const r = spawnSync(require('electron'),[__filename,root,step],{env,timeout:20000,encoding:'utf8'});
      assert.equal(r.status,0,r.stderr || r.stdout);
    }
    fs.renameSync(vault,vault+'-offline');
    launch('capture');
    assert.equal(JSON.parse(fs.readFileSync(data)).pendingExports.length,1);
    fs.renameSync(vault+'-offline',vault);
    launch('recover');
    const after = fs.readFileSync(file,'utf8');
    assert.ok(after.startsWith('# Before\n'));
    assert.equal(after.split('再起動テスト').length,2);
    // The last backup contains the durable write plan from before the append.
    const interrupted = JSON.parse(fs.readFileSync(data+'.bak'));
    assert.equal(interrupted.pendingExports[0].plan.target,'Inbox.md');
    fs.writeFileSync(data,JSON.stringify(interrupted));
    fs.appendFileSync(file,'\n外部編集\n');
    launch('recover');
    assert.equal(fs.readFileSync(file,'utf8'),after+'\n外部編集\n');
    assert.equal(JSON.parse(fs.readFileSync(data)).pendingExports.length,0);
  });
} else {
  const {app,BrowserWindow} = require('electron');
  const [root,step] = process.argv.slice(-2);
  const pkg = process.env.THROW_TEST_PACKAGE || path.resolve(__dirname,'..');
  app.setPath('userData',root);
  app.disableHardwareAcceleration();
  const hook = require(path.join(pkg,'node_modules/uiohook-napi')).uIOhook;
  hook.start = hook.stop = () => {};
  require(path.join(pkg,'main.js'));
  app.whenReady().then(async()=>{
    const wait=()=>new Promise(resolve=>setTimeout(resolve,50));
    let panel;
    while (!panel) {
      await wait();
      panel=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('renderer.html')&&!w.webContents.isLoading());
    }
    if (step==='capture') {
      await panel.webContents.executeJavaScript("electronAPI.addItem({text:'再起動テスト'})");
      while (!(await panel.webContents.executeJavaScript('electronAPI.getExportStatus()')).failed) await wait();
    } else {
      while (JSON.parse(fs.readFileSync(path.join(root,'brain-anchor.json'))).pendingExports.length) await wait();
    }
    app.exit(0);
  }).catch(e=>{console.error(e);app.exit(1);});
}
