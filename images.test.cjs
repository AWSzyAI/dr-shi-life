'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { ImageData, isImagePath } = require('./images.js');

function setup(initial = {}, metadataCache = {}, options = {}) {
  const files = new Map(), contents = new Map(), reads = [];
  function add(path, raw = '') {
    const name = path.split('/').pop(), extension = name.split('.').pop();
    const file = { path, name, basename: name.slice(0, -extension.length - 1), extension, stat: { mtime: 1, size: raw.length } };
    files.set(path, file); contents.set(path, raw); return file;
  }
  Object.entries(initial).forEach(([path, raw]) => add(path, raw));
  const vault = { getFiles: () => [...files.values()], read: async file => { reads.push(file.path); return contents.get(file.path); } };
  const app = { vault, metadataCache };
  return { data: new ImageData(app, options), app, files, contents, reads, add };
}
function states(result) { return Object.fromEntries(result.images.map(image => [image.path, image.state])); }

test('wiki aliases, dimensions and headings; relative, encoded and angle Markdown; HTML and CSS', async () => {
  const s = setup({
    'attachments/猫 图.png': '', 'attachments/wiki.jpg': '', 'attachments/html.webp': '', 'attachments/style.svg': '', 'attachments/a#b.png': '',
    'Notes/test.md': '![[attachments/wiki.jpg#section|300]]\n[相片](../attachments/%E7%8C%AB%20%E5%9B%BE.png)\n![](<../attachments/猫 图.png>)\n[x](../attachments/a%23b.png)',
    'page.html': '<img src="attachments/html.webp">', 'styles.css': '.x { background: url("attachments/style.svg"); }'
  });
  const result = await s.data.scan();
  assert.equal(result.complete, true);
  assert.ok(Object.values(states(result)).every(state => state === 'referenced'));
  assert.deepEqual(result.images.find(image => image.name === '猫 图.png').refs, [{ path: 'Notes/test.md', name: 'test' }]);
  assert.equal(result.scanned, 3);
});

test('Canvas file nodes, .base literal paths, Excalidraw file blocks and reference definitions', async () => {
  const s = setup({
    'art/canvas.avif': '', 'art/base.heic': '', 'art/draw.png': '', 'art/definition.tiff': '',
    'board.canvas': JSON.stringify({ nodes: [{ type: 'file', file: 'art/canvas.avif' }] }),
    'index.base': 'filters:\n  and:\n    - file.path == "art/base.heic"',
    'drawing.excalidraw.md': '%%\n# Embedded files\nid: [[art/draw.png]]\n```compressed-json\nabc\n```\n%%',
    'readme.md': '[pic]: <art/definition.tiff> "caption"\n![x][pic]'
  });
  const result = await s.data.scan();
  assert.equal(result.complete, true);
  assert.ok(Object.values(states(result)).every(state => state === 'referenced'));
});

test('ambiguous basenames are uncertain, exact paths and metadata establish positive references', async () => {
  const s = setup({ 'one/same.png': '', 'two/same.png': '', 'notes/use.md': '![[same.png]]' });
  let result = await s.data.scan();
  assert.deepEqual(states(result), { 'one/same.png': 'uncertain', 'two/same.png': 'uncertain' });
  assert.equal(result.images[0].refs[0].path, 'notes/use.md');
  s.contents.set('notes/use.md', 'ordinary prose contains one/same.png as a saved path'); s.data.invalidate('notes/use.md');
  result = await s.data.scan();
  assert.equal(states(result)['one/same.png'], 'referenced');
  assert.equal(states(result)['two/same.png'], 'uncertain');
});

test('first-link destination handles Obsidian attachment resolution and preserves multiple source links', async () => {
  const calls = [];
  const s = setup({ 'assets/a.png': '', 'one.md': '![[alias]]', 'two.md': '' }, {
    getFirstLinkpathDest: (link, source) => { calls.push([link, source]); return link === 'alias' ? { path: 'assets/a.png' } : null; },
    getFileCache: file => file.path === 'two.md' ? { embeds: [{ link: 'alias' }] } : null,
    resolvedLinks: { 'one.md': { 'assets/a.png': 1 } }
  });
  const result = await s.data.scan();
  assert.equal(result.images[0].state, 'referenced');
  assert.deepEqual(result.images[0].refs.map(ref => ref.path), ['one.md', 'two.md']);
  assert.ok(calls.some(([link, source]) => link === 'alias' && source === 'one.md'));
});

test('unreadable sources make unmatched images uncertain; metadata still supplies positive refs; errors retry', async () => {
  const s = setup({ 'known.png': '', 'unknown.png': '', 'broken.md': '' }, { resolvedLinks: { 'broken.md': { 'known.png': 1 } } });
  let reads = 0;
  s.app.vault.read = async () => { reads++; throw Error('sensitive raw content must not appear'); };
  let result = await s.data.scan();
  assert.equal(result.complete, false);
  assert.deepEqual(states(result), { 'known.png': 'referenced', 'unknown.png': 'uncertain' });
  assert.equal(JSON.stringify(result).includes('sensitive'), false);
  await s.data.scan(); assert.equal(reads, 2);
  s.app.vault.read = async () => '';
  result = await s.data.scan();
  assert.equal(result.complete, true); assert.equal(states(result)['unknown.png'], 'orphan');
});

test('unparseable Canvas and binary sources cannot silently imply orphan', async () => {
  for (const [path, raw] of [['bad.canvas', '{'], ['bad.md', 'nul\0value']]) {
    const s = setup({ 'a.png': '', [path]: raw });
    const result = await s.data.scan();
    assert.equal(result.complete, false); assert.equal(result.images[0].state, 'uncertain');
    await s.data.scan(); assert.equal(s.reads.length, 2);
  }
});

test('remote URLs do not count as local references, while arbitrary archives are excluded', async () => {
  const s = setup({ 'remote.png': '', 'archive.png': '', 'note.md': '![](https://example.com/remote.png)\n<img src="//cdn.test/remote.png">', 'dump.json': 'archive.png' });
  const result = await s.data.scan();
  assert.deepEqual(states(result), { 'archive.png': 'orphan', 'remote.png': 'orphan' });
  assert.deepEqual(s.reads, ['note.md']);
});

test('hidden/system files are excluded while ordinary Agent and Now attachments remain visible', async () => {
  const initial = { 'Agent/image.PNG': '', 'Now/photo.bmp': '', 'Now.md': '![[Agent/image.PNG]]', 'Now/use.md': '![[photo.bmp]]' };
  for (const root of ['.obsidian', '.git', 'x/.hidden', 'node_modules', 'fonts', 'Obsidian/plugins', 'x/font']) { initial[root + '/x.png'] = ''; initial[root + '/source.md'] = ''; }
  const s = setup(initial), result = await s.data.scan();
  assert.equal(result.images.length, 2); assert.equal(result.total, 2);
  assert.ok(result.images.every(image => image.state === 'referenced'));
  for (const ext of ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'tif', 'tiff', 'avif', 'heic']) assert.equal(isImagePath('附件/a.' + ext), true);
  assert.equal(isImagePath('a.pdf'), false); assert.equal(isImagePath('.hidden/a.png'), false);
});

test('per-source cache respects stat updates, explicit invalidation, removed sources and new image paths', async () => {
  const s = setup({ 'a.png': '', 'n.md': 'a.png', 'm.md': '' });
  await s.data.scan(); await s.data.scan(); assert.equal(s.reads.length, 2);
  s.contents.set('m.md', 'b.png'); s.files.get('m.md').stat.mtime++;
  s.add('b.png'); let result = await s.data.scan();
  assert.equal(s.reads.length, 3); assert.equal(states(result)['b.png'], 'referenced');
  s.data.invalidate('m.md'); await s.data.scan(); assert.equal(s.reads.length, 4);
  s.files.delete('n.md'); result = await s.data.scan();
  assert.equal(s.data.cache.has('n.md'), false); assert.equal(states(result)['a.png'], 'orphan');
  s.data.invalidate(); await s.data.scan(); assert.equal(s.reads.length, 5);
});

test('changes during a read invalidate results and are not cached', async () => {
  const s = setup({ 'a.png': '', 'n.md': '' });
  s.app.vault.read = async file => { file.stat.mtime++; return ''; };
  let result = await s.data.scan();
  assert.equal(result.complete, false); assert.equal(result.images[0].state, 'uncertain'); assert.equal(s.data.cache.size, 0);
  s.app.vault.read = async () => { s.data.invalidate('n.md'); return ''; };
  result = await s.data.scan(); assert.equal(result.complete, false); assert.equal(s.data.cache.size, 0);
});

test('new sources arriving during scan invalidate completeness', async () => {
  const s = setup({ 'a.png': '', 'n.md': '' });
  s.app.vault.read = async () => { s.add('arrived.md', '![[a.png]]'); return ''; };
  const result = await s.data.scan();
  assert.equal(result.complete, false); assert.equal(result.images[0].state, 'uncertain');
  assert.ok(result.errors.some(error => error.path === 'arrived.md'));
});

test('read concurrency is capped at eight and worker progress uses actual counts', async () => {
  const s = setup({ 'a.png': '' });
  for (let i = 0; i < 19; i++) s.add('note-' + i + '.md');
  let active = 0, peak = 0;
  s.app.vault.read = async () => { active++; peak = Math.max(peak, active); await new Promise(resolve => setTimeout(resolve, 4)); active--; return ''; };
  const progress = [], result = await s.data.scan({ onscan: value => progress.push(value) });
  assert.equal(peak, 8); assert.equal(result.scanned, 19);
  assert.deepEqual([...new Set(progress.map(value => value.done))], Array.from({ length: 20 }, (_, index) => index));
  assert.equal(progress.at(-1).percent, 100);
  assert.ok(progress.every(value => value.total === 19 && value.elapsedMs >= 0));
});

test('one-second activity updates continue during a slow individual read, then stop', async () => {
  const s = setup({ 'a.png': '', 'slow.md': '' }), progress = [];
  s.app.vault.read = async () => { await new Promise(resolve => setTimeout(resolve, 1100)); return ''; };
  await s.data.scan({ onscan: value => progress.push(value) });
  assert.ok(progress.some(value => value.done === 0 && value.elapsedMs >= 900));
  assert.equal(progress.at(-1).done, 1);
});

test('one stalled worker parks while seven workers finish the rest within the timeout', async () => {
  const s = setup({ 'a.png': '', 'stall.md': '' }, {}, { readTimeoutMs: 25 });
  for (let index = 0; index < 24; index++) s.add('ok-' + index + '.md');
  let active = 0, peak = 0, calls = 0;
  s.app.vault.read = async file => {
    calls++; active++; peak = Math.max(peak, active);
    if (file.path === 'stall.md') return new Promise(() => {});
    await new Promise(resolve => setTimeout(resolve, 1)); active--; return '';
  };
  const result = await s.data.scan();
  assert.equal(result.complete, false); assert.equal(result.scanned, 25); assert.equal(result.total, 25);
  assert.equal(calls, 25); assert.ok(peak <= 8); assert.equal(s.data.pendingReads.size, 1);
  assert.equal(result.errors.length, 1); assert.match(result.errors[0].message, /超时/);
  assert.equal(result.images[0].state, 'uncertain');
});

test('eight stalled workers return a partial result with one aggregate skip error and all metadata hints', async () => {
  const s = setup({ 'known.png': '', 'unknown.png': '' }, {
    resolvedLinks: { 'note-25.md': { 'known.png': 1 } }
  }, { readTimeoutMs: 20 });
  for (let index = 0; index < 30; index++) s.add('note-' + index + '.md');
  const reads = [], progress = [];
  s.app.vault.read = file => { reads.push(file.path); return new Promise(() => {}); };
  const result = await s.data.scan({ onscan: value => progress.push(value) });
  assert.equal(result.complete, false); assert.equal(result.scanned, 8); assert.equal(result.total, 30);
  assert.equal(reads.length, 8); assert.equal(s.data.pendingReads.size, 8);
  assert.equal(result.errors.length, 9); assert.equal(result.errors.filter(error => error.path === '').length, 1);
  assert.match(result.errors.find(error => error.path === '').message, /22/);
  assert.deepEqual(states(result), { 'known.png': 'referenced', 'unknown.png': 'uncertain' });
  assert.equal(progress.at(-1).done, 8); assert.equal(progress.at(-1).percent, 27);
  s.data.invalidate();
  const second = await s.data.scan();
  assert.equal(reads.length, 8); assert.equal(second.scanned, 0); assert.equal(second.total, 30);
  assert.equal(second.errors.length, 9); assert.equal(second.errors.filter(error=>error.path).length,8); assert.match(second.errors.find(error=>!error.path).message, /30/);
  assert.equal(states(second)['known.png'], 'referenced');
});

test('repeated and overlapping scans never allocate more than eight unresolved physical reads', async () => {
  const s = setup({}, {}, { readTimeoutMs: 25 });
  for (let index = 0; index < 20; index++) s.add('n-' + index + '.md');
  let calls = 0;
  s.app.vault.read = () => { calls++; return new Promise(() => {}); };
  const firstScan = s.data.scan();
  const second = await s.data.scan();
  const first = await firstScan;
  assert.equal(calls, 8); assert.equal(first.scanned, 8); assert.equal(second.scanned, 0);
  assert.equal(first.complete, false); assert.equal(second.complete, false);
  await s.data.scan(); assert.equal(calls, 8);
});

test('late success or rejection releases slots but cannot mutate a completed result or populate cache', async () => {
  const s = setup({ 'a.png': '', 'late.md': '', 'reject.md': '' }, {}, { readTimeoutMs: 15 });
  const deferred = new Map();
  s.app.vault.read = file => new Promise((resolve, reject) => deferred.set(file.path, { resolve, reject }));
  const result = await s.data.scan(), frozen = JSON.stringify(result);
  assert.equal(result.scanned, 2); assert.equal(s.data.pendingReads.size, 2);
  deferred.get('late.md').resolve('![[a.png]]'); deferred.get('reject.md').reject(Error('late failure'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(s.data.pendingReads.size, 0); assert.equal(s.data.cache.size, 0); assert.equal(JSON.stringify(result), frozen);
  s.app.vault.read = async () => '![[a.png]]';
  const retry = await s.data.scan();
  assert.equal(retry.complete, true); assert.equal(retry.images[0].state, 'referenced');
});


test('bulk cloud research stalls cannot starve personal note references', async () => {
  const s = setup({ 'a.png': '' }, {}, { readTimeoutMs: 15 });
  for (let index = 0; index < 12; index++) s.add('Agent/_deepseek_run/chunks/raw-' + index + '.md');
  s.add('日志/today.md');
  const reads = [];
  s.app.vault.read = file => { reads.push(file.path); return file.path.startsWith('Agent/') ? new Promise(() => {}) : Promise.resolve('![[a.png]]'); };
  const result = await s.data.scan();
  assert.equal(reads[0], '日志/today.md');
  assert.equal(result.images[0].state, 'referenced');
  assert.equal(result.complete, false);
  assert.equal(s.data.pendingReads.size, 8);
});
