const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { loadDataFile, writeDataFile } = require('../note-storage');

test('first launch, backup recovery and unreadable libraries', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'throw-box-storage-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'library.json');
  assert.equal(loadDataFile(file).data, null);
  const backup = JSON.stringify({ inbox: [{ id: 'saved' }] });
  fs.writeFileSync(file + '.bak', backup);
  fs.writeFileSync(file, '{}');
  const { data, recovered } = loadDataFile(file);
  assert.equal(recovered, true);
  assert.equal(data.inbox[0].id, 'saved');
  assert.equal(writeDataFile(file, data, recovered), true);
  assert.equal(fs.readFileSync(file + '.bak', 'utf8'), backup);
  assert.equal(loadDataFile(file).recovered, false);
  fs.writeFileSync(file, '{');
  fs.writeFileSync(file + '.bak', '{}');
  assert.throws(() => loadDataFile(file));
  assert.equal(fs.readFileSync(file, 'utf8'), '{');
});
