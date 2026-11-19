'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { ImageOrganizer } = require('./image-mover.js');

function setup(paths = ['a/photo.png'], options = {}) {
  const files = new Map(), calls = [], saved = [];
  const add = (path, folder = false) => {
    const parts = path.split('/'); parts.pop();
    if (parts.length && !files.has(parts.join('/'))) add(parts.join('/'), true);
    const file = folder ? { path, children: [] } : { path, name: path.split('/').pop(), stat: { size: 42, mtime: 1 } };
    files.set(path, file); return file;
  };
  paths.forEach(path => add(path));
  const app = {
    metadataCache: { resolvedLinks: {} },
    vault: {
      getFiles: () => [...files.values()].filter(file => file.stat),
      getAllLoadedFiles: () => [...files.values()],
      getAbstractFileByPath: path => files.get(path),
      createFolder: async path => { if (files.has(path)) throw Error('exists'); add(path, true); }
    },
    fileManager: { renameFile: async (file, to) => {
      calls.push([file.path, to]); assert.ok(!files.has(to));
      files.delete(file.path); file.path = to; file.name = to.split('/').pop(); files.set(to, file);
    } }
  };
  const organizer = new ImageOrganizer(app, { saveLedger: async ledger => saved.push(JSON.parse(JSON.stringify(ledger))), ...options });
  const scan = (overrides = {}) => ({ complete: true, images: app.vault.getFiles().map(file => ({ path: file.path, name: file.name,
    ...file.stat, refs: [], state: 'orphan', ...(overrides[file.path] || {}) })) });
  return { app, files, add, calls, saved, organizer, scan };
}

test('plans groups, protects possible references and keeps existing album photos in place', () => {
  const s = setup(['a/orphan.png', 'a/uncertain.jpg', 'a/possible.svg', 'outside/used.gif', '相册/stay.png', '相册/used.webp']);
  const plan = s.organizer.plan(s.scan({ 'a/uncertain.jpg': { state: 'uncertain' }, 'a/possible.svg': { state: 'uncertain', refs: ['note.md'] },
    'outside/used.gif': { state: 'referenced', refs: ['note.md'] }, '相册/used.webp': { state: 'referenced', refs: ['note.md'] } }));
  assert.deepEqual(plan.map(a => a.to), ['相册/orphan.png', '相册/待核对/uncertain.jpg', 'a/used.webp']);
  assert.equal(s.calls.length, 0); assert.equal(s.organizer.ledger.length, 0);
});

test('rejects unsafe paths, mismatched names, nonimages, invalid stats and unknown state', () => {
  const s = setup([]);
  const paths = ['../x.png', '/x.png', 'a//x.png', 'a/./x.png', 'a/../x.png', 'a\\x.png', '.obsidian/x.png', 'fonts/x.png',
    'plugin/x.png', 'node_modules/x.png', 'a/.x.png', 'C:/x.png', 'a/x.md', 'a/x.png:stream', 'a/x.png ', 'a/CON.png'];
  const rows = paths.map(path => ({ path, name: path.split('/').pop(), refs: [], state: 'orphan', size: 1, mtime: 1 }));
  rows.push({ path: 'a/x.png', name: 'y.png', refs: [], state: 'orphan', size: 1, mtime: 1 });
  assert.deepEqual(s.organizer.plan(rows), []);
  assert.throws(() => new ImageOrganizer(s.app, { attachmentRoot: '../other' }));
});

test('collisions use stable subfolders, preserve filenames and compare case insensitively', () => {
  const s = setup(['a/Cat.png', 'b/Cat.png', '相册/cat.PNG']);
  const first = s.organizer.plan(s.scan()), second = s.organizer.plan(s.scan());
  assert.deepEqual(first, second); assert.equal(first.length, 2);
  assert.ok(first.every(a => /^相册\/[0-9a-f]{8}\/Cat.png$/.test(a.to)));
  assert.notEqual(first[0].to, first[1].to);
  s.add(first[0].to);
  assert.match(s.organizer.plan(s.scan())[0].to, /-1\/Cat.png$/);
});

test('referenced album image restores safe original attachment path', () => {
  const s = setup(['相册/photo.png'], { ledger: [{ from: 'attachments/deep/photo.png', to: '相册/photo.png', status: 'moved' }] });
  const plan = s.organizer.plan(s.scan({ '相册/photo.png': { state: 'referenced', refs: ['note'] } }));
  assert.equal(plan[0].to, 'attachments/deep/photo.png');
});

test('confirmed orphans leave pending-review only on complete scan, no reverse churn', () => {
  const s = setup(['相册/待核对/photo.png']); const scan = s.scan();
  assert.equal(s.organizer.plan(scan)[0].to, '相册/photo.png');
  assert.deepEqual(s.organizer.plan({ ...scan, complete: false }), []);
  assert.deepEqual(s.organizer.plan(s.scan({ '相册/待核对/photo.png': { state: 'uncertain' } })), []);
});

test('young images need explicit includeRecent and duplicate input is deduplicated', () => {
  const s = setup(); s.files.get('a/photo.png').stat.mtime = Date.now();
  const scan = s.scan(); scan.images.push(scan.images[0]);
  assert.equal(s.organizer.plan(scan).length, 0);
  assert.equal(s.organizer.plan(scan, { includeRecent: true }).length, 1);
});

test('organizes via renameFile with planned ledger durable first and final progress', async () => {
  const s = setup(); const updates = []; const rename = s.app.fileManager.renameFile;
  s.app.fileManager.renameFile = async (...args) => { assert.equal(s.saved[0][0].status, 'planned'); return rename(...args); };
  const result = await s.organizer.organize(s.scan(), { onprogress: progress => updates.push(progress) });
  assert.equal(result.moved.length, 1); assert.deepEqual(result.errors, []);
  assert.equal(s.saved.at(-1)[0].status, 'moved'); assert.equal(s.organizer.running, false);
  assert.equal(updates.at(-1).percent, 100); assert.equal(updates.at(-1).phase, 'finished');
});

test('stale stats and live references protect images before rename', async () => {
  const s = setup(['a/stale.png', 'a/ref.png']); const scan = s.scan();
  s.files.get('a/stale.png').stat.size++;
  s.app.metadataCache.resolvedLinks = { 'note.md': { 'A/REF.PNG': 1 } };
  const result = await s.organizer.organize(scan);
  assert.equal(result.skipped.length, 2); assert.equal(s.calls.length, 0);
});

test('reference or destination appearing during async preparation is rechecked', async () => {
  for (const variant of ['reference', 'collision', 'stat']) {
    const s = setup();
    s.organizer.saveLedger = async () => {
      if (variant === 'reference') s.app.metadataCache.resolvedLinks = { note: { 'a/photo.png': 1 } };
      if (variant === 'collision') s.add('相册/photo.png');
      if (variant === 'stat') s.files.get('a/photo.png').stat.mtime++;
    };
    const result = await s.organizer.organize(s.scan());
    assert.equal(s.calls.length, 0); assert.equal(result.skipped.length, 1); assert.equal(result.errors.length, 0);
  }
});

test('ledger save failure before rename aborts batch without moving', async () => {
  const s = setup(['a/photo.png', 'a/second.jpg'], { saveLedger: async () => { throw Error('disk'); } });
  const result = await s.organizer.organize(s.scan());
  assert.equal(s.calls.length, 0); assert.equal(result.errors.length, 1); assert.equal(s.organizer.ledger[0].status, 'failed');
});

test('ledger save failure after rename retains recovery information and stops batch', async () => {
  let saves = 0;
  const s = setup(['a/photo.png', 'a/second.jpg'], { saveLedger: async () => { if (++saves > 1) throw Error('disk'); } });
  const result = await s.organizer.organize(s.scan());
  assert.equal(s.calls.length, 1); assert.equal(result.moved.length, 1); assert.equal(result.errors.length, 1);
  assert.equal(s.organizer.ledger[0].status, 'moved'); assert.ok(s.organizer.ledger[0].persistenceError);
});

test('rename rejection after physical move is recognized and never repeated', async () => {
  const s = setup(); const rename = s.app.fileManager.renameFile;
  s.app.fileManager.renameFile = async (...args) => { await rename(...args); throw Error('metadata failed'); };
  const result = await s.organizer.organize(s.scan());
  assert.equal(result.moved.length, 1); assert.ok(result.moved[0].warning); assert.equal(s.organizer.ledger[0].status, 'moved');
  assert.equal((await s.organizer.organize(s.scan())).moved.length, 0); assert.equal(s.calls.length, 1);
});

test('rename failure without move is persisted as failed', async () => {
  const s = setup(); s.app.fileManager.renameFile = async () => { throw Error('offline'); };
  const result = await s.organizer.organize(s.scan());
  assert.equal(result.errors.length, 1); assert.equal(result.moved.length, 0); assert.equal(s.saved.at(-1)[0].status, 'failed');
});

test('pending rename holds lock and emits elapsed progress; no parallel moves', async () => {
  const s = setup(['a/photo.png', 'a/second.jpg']); let release;
  const rename = s.app.fileManager.renameFile; const updates = [];
  s.app.fileManager.renameFile = async (...args) => { await new Promise(resolve => { release = resolve; }); await rename(...args); };
  const task = s.organizer.organize(s.scan(), { onprogress: p => updates.push(p) });
  await new Promise(resolve => setTimeout(resolve, 1100));
  assert.equal(s.calls.length, 0); assert.equal(s.organizer.running, true);
  await assert.rejects(s.organizer.organize(s.scan()), /already running/);
  assert.ok(updates.some(p => p.phase === 'moving' && p.elapsedMs >= 900));
  s.app.fileManager.renameFile = rename; release();
  assert.equal((await task).moved.length, 2);
});

test('reconciliation never moves and only resolves matching planned destinations', async () => {
  const ledger = [{ from: 'a/photo.png', to: '相册/photo.png', size: 42, status: 'planned' },
    { from: 'a/other.png', to: '相册/photo.png', size: 999, status: 'planned' }];
  const s = setup(['相册/photo.png'], { ledger });
  assert.equal((await s.organizer.reconcile()).length, 1); assert.equal(ledger[0].status, 'moved');
  assert.equal(ledger[1].status, 'planned'); assert.equal(s.calls.length, 0);
});

test('stop finishes the pending rename and skips remaining moves', async () => {
  const s = setup(['a/photo.png', 'a/second.jpg']); let stop = false;
  const rename = s.app.fileManager.renameFile;
  s.app.fileManager.renameFile = async (...args) => { stop = true; return rename(...args); };
  const result = await s.organizer.organize(s.scan(), { shouldStop: () => stop });
  assert.equal(result.moved.length, 1); assert.deepEqual(result.skipped, [{ path: 'a/second.jpg', reason: 'cancelled' }]);
  assert.equal(s.saved.at(-1)[0].status, 'moved'); assert.equal(s.organizer.progress.percent, 100);
});

test('stop during ledger preparation starts no rename', async () => {
  const s = setup(); let stop = false;
  s.organizer.saveLedger = async () => { stop = true; };
  const result = await s.organizer.organize(s.scan(), { shouldStop: () => stop });
  assert.equal(s.calls.length, 0); assert.equal(result.skipped[0].reason, 'cancelled');
});

test('rename success without matching destination is not reported as a move', async () => {
  const s = setup(); s.app.fileManager.renameFile = async () => {};
  const result = await s.organizer.organize(s.scan());
  assert.equal(result.moved.length, 0); assert.equal(result.errors.length, 1); assert.equal(s.saved.at(-1)[0].status, 'failed');
});
