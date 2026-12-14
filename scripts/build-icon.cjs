// Render the Windows icon at each native size so the tray stays legible.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const output = path.resolve(__dirname, '../assets');
fs.mkdirSync(output, {recursive:true});
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: {offscreen:true} });
  await win.loadURL('about:blank');
  const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  const icons = [];
  for (const n of sizes) {
    const data = await win.webContents.executeJavaScript(`(() => {
      const c = document.createElement('canvas');
      c.width=c.height=${n}*4;
      const g = c.getContext('2d');
      g.scale(${n}/16, ${n}/16);
      function rect(x,y,w,h,r,color) {
        g.beginPath(); g.roundRect(x,y,w,h,r); g.fillStyle=color; g.fill();
      }
      const ink='#21354a';
      rect(1,12,62,50,11,ink);
      g.save(); g.translate(30,25); g.rotate(-0.20);
      rect(-17,-22,35,42,4,ink);
      rect(-14,-19,29,39,2,'#fffdf6');
      rect(-9,-12,18,3,1.5,ink);
      if (${n}>=24) rect(-9,-5,12,3,1.5,ink);
      g.restore();
      rect(3,31,58,25,5,ink);
      g.fillStyle='#9fc9ef';
      g.fill(new Path2D('M6 35 H20 L24 42 Q25 44 28 44 H36 Q39 44 40 42 L44 35 H58 V50 Q58 57 51 57 H13 Q6 57 6 50 Z'));
      const out=document.createElement('canvas');
      out.width=out.height=${n};
      const ctx=out.getContext('2d');
      ctx.imageSmoothingQuality='high';
      ctx.drawImage(c,0,0,${n},${n});
      return out.toDataURL();
    })()`);
    const png = Buffer.from(data.split(',')[1], 'base64');
    const i = 6 + icons.length * 16;
    header[i] = header[i+1] = n % 256;
    header.writeUInt16LE(1, i+4);
    header.writeUInt16LE(32, i+6);
    header.writeUInt32LE(png.length,i+8);
    header.writeUInt32LE(offset,i+12);
    icons.push(png);
    offset += png.length;
    if (n===256 || n===16) fs.writeFileSync(path.join(output, n===16?'tray.png':'icon.png'),png);
  }
  fs.writeFileSync(path.join(output,'throw-box.ico'), Buffer.concat([header,...icons]));
  app.quit();
}).catch(error => {console.error(error);app.exit(1);});
