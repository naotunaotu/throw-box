const fs = require('fs');

function parseDataFile(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed?.inbox) || parsed.inbox.some(note => !note || typeof note !== 'object')) throw new Error('invalid');
  return {
    inbox: parsed.inbox,
    libraryLocked: !!parsed.libraryLocked,
    theme: parsed.theme,
    edgePauseUntil: Number.isSafeInteger(parsed.edgePauseUntil) ? parsed.edgePauseUntil : 0,
    edgeExclusions: Array.isArray(parsed.edgeExclusions)
      ? parsed.edgeExclusions.filter(file => typeof file === 'string' && /\.exe$/i.test(file)) : [],
    panelShortcut: typeof parsed.panelShortcut === 'string' ? parsed.panelShortcut : '',
    managerBounds: parsed.managerBounds && typeof parsed.managerBounds === 'object'
      ? parsed.managerBounds
      : null,
    autoExportDir: typeof parsed.autoExportDir === 'string' ? parsed.autoExportDir : null,
    exportFormat: ['auto', 'md', 'txt'].includes(parsed.exportFormat) ? parsed.exportFormat : 'auto',
    dailyNoteMode: !!parsed.dailyNoteMode,
    singleNoteMode: !!parsed.singleNoteMode,
    singleNoteName: parsed.singleNoteName,
    pendingExports: Array.isArray(parsed.pendingExports) ? parsed.pendingExports.filter(j =>
      j && typeof j.id === 'string' && typeof j.dir === 'string' && typeof j.html === 'string' && Array.isArray(j.tags)) : [],
    tutorialCompleted: !!parsed.tutorialCompleted
  };
}

function loadDataFile(dataPath) {
  let primaryMissing;
  try {
    return { data: parseDataFile(dataPath), recovered: false };
  } catch (error) {
    primaryMissing = error.code === 'ENOENT';
  }

  try {
    return { data: parseDataFile(dataPath + '.bak'), recovered: true };
  } catch (error) {
    if (primaryMissing && error.code === 'ENOENT') return { data: null, recovered: false };
    throw error;
  }
}

function writeDataFile(dataPath, appData, preserveBackup) {
  const tmp = dataPath + '.tmp';
  try {
    fs.writeFileSync(tmp, JSON.stringify(appData, null, 2), 'utf8');
    if (!preserveBackup && fs.existsSync(dataPath)) {
      fs.copyFileSync(dataPath, dataPath + '.bak');
    }
    fs.renameSync(tmp, dataPath);
    return true;
  } catch {
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
    return false;
  }
}

module.exports = { loadDataFile, writeDataFile };
