const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const digest = b => createHash('sha256').update(b).digest('hex');

function findVault(dir) {
  for (let current = dir; current; current = path.dirname(current)) {
    try {
      if (fs.statSync(path.join(current, '.obsidian')).isDirectory()) return current;
    } catch { /* No readable marker at this level. */ }
    if (current === path.dirname(current)) break;
  }
  return null;
}

function markdownName(value) {
  if (typeof value !== 'string') return null;
  const stem = value.trim().replace(/\.md$/i, '').trim();
  if (!stem || stem.length > 120 || /[<>:"/\\|?*#\[\]^\x00-\x1f]/.test(stem)
      || /^[.]|[.]$/.test(stem) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(stem)) return null;
  return stem + '.md';
}

function tagLine(tags) {
  return [...new Set(tags.map(tag => tag.trim().replace(/^#+/, '').replace(/\s+/g, '_')).filter(Boolean))]
    .map(tag => '#' + tag).join(' ');
}

async function statFile(file) {
  try {
    const info = await fs.promises.lstat(file);
    if (!info.isFile()) throw new Error('Not a regular file');
    return info;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

// Pending jobs are saved together with the local note. Only one writer runs,
// so two quick captures cannot claim the same filename or swap append order.
function createExporter(data, {save, notify, markdown, plain, frontmatter, filename, images}) {
  data.pendingExports ||= [];
  data.singleNoteName = markdownName(data.singleNoteName) || 'Inbox.md';
  let running = false;
  let timer;
  let failed = data.pendingExports.length > 0;
  const mode = () => data.dailyNoteMode ? 'daily' : data.singleNoteMode ? 'single' : 'individual';
  const pending = () => data.pendingExports.filter(j => j.dir === data.autoExportDir);
  function state() {
    const dir = data.autoExportDir;
    const vault = findVault(dir);
    const format = data.exportFormat;
    const resolved = mode() === 'individual' ? (format === 'auto' ? (vault ? 'md' : 'txt') : format) : 'md';
    let available = false;
    if (dir) {
      try { fs.accessSync(dir,fs.constants.W_OK); available = fs.statSync(dir).isDirectory(); } catch {}
    }
    return {dir,vault,format,resolved,available,mode:mode(),name:data.singleNoteName,
      failed:failed ? pending().length : 0, paused:data.pendingExports.length - pending().length};
  }

  function enqueue(note, kind, html = note.text, tags = note.tags) {
    if (!data.autoExportDir || !html) return;
    const dir = data.autoExportDir;
    const selected = mode();
    // Library autosaves must not append the entire note on every keystroke.
    if (kind === 'edit' && (selected !== 'individual' || note.exportDir !== dir ||
        !note.exportFilename?.endsWith('.txt') || !note.exportHash)) return;
    const job = {dir, mode:selected, format:data.exportFormat, name:data.singleNoteName,
      id:note.id, kind, html, tags:[...tags], at:Date.now(), createdAt:note.createdAt};
    data.pendingExports.push(job);
    return job;
  }

  function persist() {
    if (!save()) throw new Error('Cannot save export progress');
  }

  async function write(job, note) {
    const dir = job.dir;
    await fs.promises.access(dir, fs.constants.W_OK);
    const shared = job.mode !== 'individual';
    const md = shared || job.format === 'md' || (job.format === 'auto' && !!findVault(dir));
    const ext = md ? '.md' : '.txt';
    const date = new Date(job.at);
    const day = date.toLocaleDateString('sv-SE');
    const time = date.toTimeString().slice(0,5);
    const body = md ? markdown(await images(job.html,dir,true)) : plain(job.html);
    const tags = md ? tagLine(job.tags) : '';
    if (!body && !tags) {
      if (job.html.includes('<img')) throw new Error('Images need Markdown');
      return;
    }

    let target = job.mode === 'daily' ? day + '.md' : job.mode === 'single' ? markdownName(job.name) : null;
    if (job.mode === 'single' && !target) throw new Error('Invalid note name');
    if (!shared && job.kind !== 'new' && note.exportDir === dir && note.exportFilename?.endsWith(ext)
        && path.basename(note.exportFilename) === note.exportFilename) target = note.exportFilename;
    if (job.kind === 'edit' && (!target || md)) return;
    const append = shared || (job.kind === 'append' && target);
    let content;
    if (append) {
      const heading = shared ? '## ' + (job.mode === 'daily' ? time : day + ' ' + time) : '---';
      content = '\n\n' + heading + '\n\n' + [body,tags].filter(Boolean).join('\n\n') + '\n';
    } else {
      content = (md ? frontmatter({text:job.html,tags:job.tags,createdAt:job.createdAt,updatedAt:job.at}) : '') + body;
    }
    const bytes = Buffer.from(content);
    if (!job.plan) {
      if (!target) {
        const title = body.split('\n')[0].replace(/^#+\s*/, '').trim();
        let base = filename(!title || title.startsWith('![') ? 'メモ ' + day + ' ' + time.replace(':','-') : title);
        if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(base)) base = '_' + base;
        const reserved = new Set(data.inbox.filter(n=>n.exportDir===dir && n.exportFilename)
          .map(n=>n.exportFilename.toLowerCase()));
        let suffix = 1;
        do {
          target = base + (suffix === 1 ? '' : ' (' + suffix + ')') + ext;
          suffix++;
        } while (reserved.has(target.toLowerCase()) || fs.existsSync(path.join(dir,target)));
      }
      const existing = await statFile(path.join(dir,target));
      job.plan = {target, offset:append ? (existing?.size || 0) : 0, hash:digest(bytes), append:!!append};
      persist();
    }
    const plan = job.plan;
    if (path.basename(plan.target) !== plan.target || plan.hash !== digest(bytes)) throw new Error('Export changed');
    const file = path.join(dir,plan.target);
    const info = await statFile(file);
    if (!data.pendingExports.includes(job) || dir !== data.autoExportDir) return;
    // Recognize a completed write after a crash, without storing markers in user files.
    let done = false;
    if (info && info.size >= plan.offset + bytes.length) {
      const handle = await fs.promises.open(file,'r');
      try {
        const part = Buffer.alloc(bytes.length);
        await handle.read(part,0,part.length,plan.offset);
        done = part.equals(bytes) && (plan.append || info.size === bytes.length);
      } finally { await handle.close(); }
    }
    if (!data.pendingExports.includes(job) || dir !== data.autoExportDir) return;
    if (!done) {
      if (job.kind === 'edit') {
        if (info && digest(await fs.promises.readFile(file)) !== note.exportHash) return;
        await fs.promises.writeFile(file,bytes,{flag:info?'w':'wx'});
      } else if (plan.append) {
        if ((info?.size || 0) !== plan.offset) throw new Error('Append target changed');
        await fs.promises.appendFile(file,bytes);
      } else {
        await fs.promises.writeFile(file,bytes,{flag:'wx'});
      }
    }
    if (!shared) {
      note.exportDir = dir;
      note.exportFilename = plan.target;
      // An append can include edits by another app. Don't mark that file as safe to replace.
      note.exportHash = md || plan.append ? null : plan.hash;
    }
  }

  async function run() {
    if (running) return;
    clearTimeout(timer);
    running = true;
    const blocked = new Set();
    try {
      for (;;) {
        const job = data.pendingExports.find(j => j.dir === data.autoExportDir && !blocked.has(j.id));
        if (!job) break;
        const note = data.inbox.find(n=>n.id===job.id);
        try {
          if (note) await write(job,note);
          if (job.dir !== data.autoExportDir) continue;
          const index = data.pendingExports.indexOf(job);
          if (index >= 0) {
            data.pendingExports.splice(index,1);
            if (!save()) {
              data.pendingExports.splice(index,0,job);
              throw new Error('Cannot save export state');
            }
          }
        } catch {
          blocked.add(job.id);
          if (!fs.existsSync(job.dir)) break;
        }
      }
    } finally {
      running = false;
      failed = pending().length > 0;
      if (failed) timer = setTimeout(run,30000);
      notify(state());
    }
  }
  return {state,enqueue,run};
}
module.exports = {createExporter,findVault,markdownName};
