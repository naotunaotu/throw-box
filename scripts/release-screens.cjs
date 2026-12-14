const {app, BrowserWindow, screen} = require('electron');
const {uIOhook} = require('uiohook-napi');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'throw-box-preview-'));
app.setPath('userData', temp);
app.disableHardwareAcceleration();
uIOhook.start = uIOhook.stop = () => {};
const out = path.resolve(__dirname, '../output/launch-0.3.0/github/screens');
fs.mkdirSync(out, {recursive:true});
const inbox = [
  ['写真を撮る前に<br>露出を固定してから構図を変える。<br>逆光のときは顔の明るさを先に確認する。','写真'],
  ['次に読む本<br>図書館で写真集の棚を見てみる。','読書'],
  ['週末の散歩<br>川沿いの遊歩道から駅まで歩く。','予定'],
  ['展示の準備<br>試し刷りはマット紙と光沢紙を1枚ずつ。','写真'],
  ['コーヒーの分量<br>豆15g、お湯240ml。次は少し細かく挽く。','暮らし']
].map(([text,tag],i)=>({text,tags:[tag],id:'sample-'+i,createdAt:Date.now()-i*3600000}));
fs.writeFileSync(path.join(temp,'brain-anchor.json'), JSON.stringify({inbox,theme:'light',tutorialCompleted:true}));
const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
require('../main');
app.whenReady().then(async()=>{
  const find = name=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith(name));
  for(let i=0;i<100 && (!find('manager.html') || !find('renderer.html') || BrowserWindow.getAllWindows().some(w=>w.webContents.isLoading()));i++) await wait(50);
  const library=find('manager.html'), panel=find('renderer.html');
  const save=async (win,file)=>{
    await wait(500);
    const image = await win.webContents.capturePage(undefined, {stayAwake:true});
    if (image.isEmpty()) throw new Error('Empty screenshot: '+file);
    fs.writeFileSync(path.join(out,file+'.png'),image.toPNG());
  };
  library.setContentSize(1000,610);
  library.show();
  library.focus();
  await wait(400);
  await library.webContents.executeJavaScript("document.querySelector('.note-card').click()");
  await save(library,'library');
  const display=screen.getPrimaryDisplay();
  screen.getCursorScreenPoint=()=>({x:display.bounds.x+display.bounds.width-1,y:display.bounds.y+200});
  uIOhook.emit('mousemove',{altKey:true});
  panel.setContentSize(360,610);
  await wait(300);
  await panel.webContents.executeJavaScript("input.focus();document.execCommand('insertText',false,'夕方の撮影は、日没の30分前に着くと光の変化を追いやすい。');composerTagsInput.value='#写真';composerTagsInput.dispatchEvent(new Event('input'));input.focus()");
  await save(panel,'panel');
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
