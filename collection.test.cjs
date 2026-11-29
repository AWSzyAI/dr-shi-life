'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { CollectionData, normalizeCollectionURL, parseLinkInput } = require('./collection.js');
const ROOT = '0-Inbox/信息收集';
function setup(initial = {}) {
  const files = new Map(), contents = new Map(), reads = [], processes = [];
  function add(path, raw) {
    const file = { path, basename: path.split('/').pop().replace(/\.md$/i, ''), extension: 'md' };
    files.set(path, file); contents.set(path, raw); return file;
  }
  Object.entries(initial).forEach(([path, raw]) => add(path, raw));
  const vault = {
    getMarkdownFiles: () => [...files.values()].filter(file => file.extension === 'md'),
    getAbstractFileByPath: path => files.get(path),
    read: async file => { reads.push(file.path); return contents.get(file.path); },
    createFolder: async path => { if (files.has(path)) throw Error('exists'); files.set(path, { path, children: [] }); },
    create: async (path, raw) => { if (files.has(path)) throw Error('exists'); return add(path, raw); },
    process: async (file, callback) => { processes.push(file.path); const raw = callback(contents.get(file.path)); contents.set(file.path, raw); return raw; }
  };
  return { data: new CollectionData({ vault }), vault, files, contents, reads, processes, add };
}
function record(date = '2026-09-20T12:00:00.000Z', body = 'notes') {
  return '---\ntype: collection\nstatus: active\ntitle: "标题"\nurl: "https://example.com/"\ntags: ["test"]\ncreated: ' + date + '\nupdated: ' + date + '\n---\n' + body;
}

test('create/list/update roundtrip preserves Unicode and exact multiline body, normalizes tags and URL', async () => {
  const s = setup();
  const notes = '\n  中文 😀\r\n- [ ] 保留\r\n---\n末尾  \n\n';
  const entry = await s.data.create({ url: 'www.Example.com/中文?q=1#part', title: '引号 " 和\n换行 😀', notes, tags: [' #论文 ', '论文', '#code', ''] });
  assert.equal(entry.url, 'https://www.example.com/%E4%B8%AD%E6%96%87?q=1#part');
  assert.equal(entry.title, '引号 " 和\n换行 😀');
  assert.equal(entry.notes, notes);
  assert.deepEqual(entry.tags, ['论文', 'code']);
  assert.match(entry.path, /^0-Inbox\/信息收集\/\d{4}-\d{2}-\d{2}T[\w-]+\.md$/);
  assert.equal(s.contents.get(entry.path), entry.raw);
  assert.deepEqual(await s.data.list(), [entry]);
  const edited = await s.data.update(entry, { notes: '\r\n新的笔记\n', tags: [] });
  assert.equal(edited.created, entry.created);
  assert.equal(edited.notes, '\r\n新的笔记\n');
  assert.equal(edited.title, entry.title);
  assert.deepEqual(edited.tags, []);
});
test('empty title derives readable hostname and path, does not fetch network metadata', async () => {
  const s = setup();
  const entry = await s.data.create({ url: 'https://example.com/%E8%AE%BA%E6%96%87' });
  assert.equal(entry.title, 'example.com/论文');
  assert.equal(entry.notes, '');
  assert.deepEqual(entry.tags, []);
  assert.deepEqual(s.reads, []);
});
test('URL validation rejects dangerous schemes, credentials, controls, malformed and relative paths', () => {
  for (const url of ['javascript:alert(1)', 'data:text/html,x', 'file:///tmp/a', 'obsidian://open', '//example.com', '/path', '', 'https://', 'https://user:pass@example.com', 'https://user@example.com', 'https://@example.com', 'https://example.com\\@evil.test', 'https://exa mple.com', 'https://example.com/\nfoo', '\thttps://example.com', 'https://example.com/\u007f']) {
    assert.throws(() => normalizeCollectionURL(url), undefined, url);
  }
  assert.equal(normalizeCollectionURL(' HTTPS://Example.COM:443/x '), 'https://example.com/x');
  assert.equal(normalizeCollectionURL('http://localhost:8080'), 'http://localhost:8080/');
  assert.throws(() => normalizeCollectionURL(null));
});
test('invalid data causes no folder or file mutation', async () => {
  const s = setup();
  for (const input of [{ url: 'file://x' }, { url: 'https://x.com', notes: '\0' }, { url: 'https://x.com', title: '\0' }, { url: 'https://x.com', tags: 'tag' }, { url: 'https://x.com', tags: [3] }]) await assert.rejects(s.data.create(input));
  assert.equal(s.files.size, 0);
});
test('racing folder creation and filename collisions never overwrite concurrent records', async () => {
  const s = setup();
  const originalFolder = s.vault.createFolder, originalCreate = s.vault.create;
  s.vault.createFolder = async path => { await new Promise(resolve => setImmediate(resolve)); return originalFolder(path); };
  let injectCollision = true;
  s.vault.create = async (path, raw) => {
    await new Promise(resolve => setImmediate(resolve));
    if (injectCollision) { injectCollision = false; s.add(path, 'other writer'); throw Error('exists'); }
    return originalCreate(path, raw);
  };
  const result = await Promise.all(Array.from({ length: 20 }, (_, i) => s.data.create({ url: 'https://example.com/' + i, notes: String(i) })));
  assert.equal(new Set(result.map(entry => entry.path)).size, 20);
  assert.equal([...s.contents.values()].filter(raw => raw === 'other writer').length, 1);
  for (const entry of result) assert.equal(s.contents.get(entry.path), entry.raw);
  assert.ok(s.files.get(ROOT).children);
});
test('occupied folder and actual creation failures surface without fallback writes', async () => {
  const s = setup({ '0-Inbox': 'occupied' });
  await assert.rejects(s.data.create({ url: 'https://example.com' }), /同名文件/);
  const other = setup(); other.vault.create = async () => { throw Error('disk denied'); };
  await assert.rejects(other.data.create({ url: 'https://example.com' }), /disk denied/);
  assert.equal(other.contents.size, 0);
});
test('stale edits and excluded paths cannot overwrite source or arbitrary notes', async () => {
  const s = setup();
  const entry = await s.data.create({ url: 'https://example.com' });
  s.contents.set(entry.path, entry.raw + 'changed elsewhere');
  await assert.rejects(s.data.update(entry, { notes: 'overwrite' }), /刷新/);
  assert.equal(s.contents.get(entry.path), entry.raw + 'changed elsewhere');
  for (const path of ['Other/file.md', ROOT + '/README.md', ROOT + '/../secret.md', ROOT + '/nested/file.md', ROOT + '/a\\..\\b.md', ROOT + '/.hidden.md']) {
    await assert.rejects(s.data.update({ ...entry, path }, { notes: 'overwrite' }), /无效/);
  }
});
test('update preserves created, status and unrelated frontmatter bytes including multiline fields and comments', async () => {
  const original = record().replace('status: active', 'status: archived\n来源: "原文"\ncustom: |\n  keep exact\n  next line\n# user comment').replace('tags: ["test"]', "tags:\n  - '#论文'\n  - code\n  # keep tag comment").replace(/\n/g, '\r\n');
  const path = ROOT + '/manual.md', s = setup({ [path]: original });
  const entry = (await s.data.list())[0];
  assert.equal(entry.error, undefined);
  assert.deepEqual(entry.tags, ['论文', 'code']);
  const updated = await s.data.update(entry, { title: '新标题', tags: ['new'] });
  assert.match(updated.raw, /status: archived\r\n来源: "原文"\r\ncustom: \|\r\n  keep exact\r\n  next line\r\n# user comment\r\n/);
  assert.ok(updated.raw.includes('created: 2026-09-20T12:00:00.000Z\r\n'));
  assert.ok(updated.raw.includes('  # keep tag comment\r\n'));
  assert.equal(updated.created, entry.created);
  assert.equal(updated.notes, entry.notes);
  assert.deepEqual(updated.tags, ['new']);
  assert.equal((updated.raw.match(/^tags:/gm) || []).length, 1);
});
test('native YAML plain/single-quoted fields and block/flow tags parse', async () => {
  const plain = record().replace('title: "标题"', "title: 'Bob''s title' # comment").replace('url: "https://example.com/"', 'url: https://example.com/#part').replace('tags: ["test"]', 'tags:\n- one\n- "中文"\n- \'#two\'');
  const s = setup({ [ROOT + '/a.md']: plain, [ROOT + '/b.md']: record().replace('tags: ["test"]', 'tags: [one, two]') });
  const entries = await s.data.list();
  assert.equal(entries[0].title, "Bob's title");
  assert.equal(entries[0].url, 'https://example.com/#part');
  assert.deepEqual(entries[0].tags, ['one', '中文', 'two']);
  assert.deepEqual(entries[1].tags, ['one', 'two']);
});
test('list sorts newest created first, excludes nested/navigation and surfaces corrupt/read errors separately', async () => {
  const s = setup({
    [ROOT + '/old.md']: record('2025-01-01T00:00:00.000Z'),
    [ROOT + '/new.md']: record('2026-01-01T00:00:00.000Z'),
    [ROOT + '/bad.md']: record().replace('tags: ["test"]', 'tags: malformed'),
    [ROOT + '/read-failure.md']: record(),
    [ROOT + '/README.md']: 'ignored', [ROOT + '/nested/a.md']: 'ignored', ['Other/file.md']: 'ignored'
  });
  const read = s.vault.read; s.vault.read = async file => { if (file.path.includes('read-failure')) throw Error('offline'); return read(file); };
  const events = [], entries = await s.data.list({ onscan: value => events.push(value) });
  assert.deepEqual(entries.slice(0, 2).map(entry => entry.path), [ROOT + '/new.md', ROOT + '/old.md']);
  assert.equal(entries.length, 4);
  assert.match(entries[2].error, /tags/);
  assert.match(entries[3].error, /offline/);
  assert.ok(!s.reads.some(path => path.includes('README') || path.includes('nested') || path.includes('Other')));
  assert.equal(events[0].done, 0);
  assert.deepEqual({ ...events.at(-1), elapsedMs: 0 }, { done: 4, total: 4, percent: 100, elapsedMs: 0 });
});
test('corrupt required/duplicate fields surface explicit errors and cannot be edited', async () => {
  for (const raw of ['body', record().replace('---\nnotes', 'notes'), record().replace('type: collection', 'type: other'), record().replace('title: "标题"', 'title: "unclosed'), record().replace('url: "https://example.com/"', 'url: javascript:alert(1)'), record().replace('created: 2026-09-20', 'created: 2026-02-30'), record().replace('tags: ["test"]', 'tags: [2]'), record().replace('title: "标题"', 'title: "标题"\ntitle: duplicate')]) {
    const s = setup({ [ROOT + '/broken.md']: raw }), entry = (await s.data.list())[0];
    assert.ok(entry.error, raw);
    assert.equal(entry.raw, raw);
    await assert.rejects(s.data.update(entry, { notes: 'bad' }));
    assert.equal(s.processes.length, 0);
  }
});
test('scan reads at most eight at once and reports batches plus timed progress during a stalled read', async () => {
  const s = setup();
  for (let i = 0; i < 19; i++) s.add(ROOT + '/' + i + '.md', record());
  let active = 0, peak = 0;
  const read = s.vault.read;
  s.vault.read = async file => { active++; peak = Math.max(peak, active); await new Promise(resolve => setTimeout(resolve, file.path.endsWith('/0.md') ? 1100 : 1)); const raw = await read(file); active--; return raw; };
  const events = [], entries = await s.data.list({ onscan: value => events.push(value) });
  assert.equal(entries.length, 19);
  assert.equal(peak, 8);
  assert.ok(events.some(value => value.elapsedMs >= 900 && value.done < 8));
  assert.equal(events.at(-1).done, 19);
  assert.ok(events.some(value => value.done === 8));
  assert.ok(events.some(value => value.done === 16));
});
test('empty scan reports complete, duplicate lookup normalizes and excludes current record without dropping saves', async () => {
  const s = setup(), events = [];
  assert.deepEqual(await s.data.list({ onscan: value => events.push(value) }), []);
  assert.equal(events[0].percent, 100);
  const one = await s.data.create({ url: 'HTTPS://Example.com:443' });
  assert.equal((await s.data.findDuplicate('https://example.com/')).path, one.path);
  assert.equal(await s.data.findDuplicate('https://example.com', one.path), null);
  const two = await s.data.create({ url: 'https://example.com/' });
  assert.notEqual(one.path, two.path);
  assert.equal((await s.data.list()).length, 2);
});


test('quoted owned property keys are recognized and unindented tags with colons remain list values', async () => {
  const raw = record().replace('title: "标题"', '"title": "quoted"').replace('tags: ["test"]', 'tags:\n- "topic:sub"\n- another:tag');
  const s = setup({ [ROOT + '/manual.md']: raw }), entry = (await s.data.list())[0];
  assert.equal(entry.error, undefined);
  assert.equal(entry.title, 'quoted');
  assert.deepEqual(entry.tags, ['topic:sub', 'another:tag']);
  const updated = await s.data.update(entry, { title: 'edited' });
  assert.equal(updated.title, 'edited');
  assert.equal(updated.raw.includes('"title":'), false);
  s.contents.set(entry.path, record().replace('title: "标题"', 'title: "标题"\n"title": duplicate'));
  assert.match((await s.data.list())[0].error, /重复/);
});

test('parseLinkInput extracts URL from any line and treats first remaining line as title and rest as content', () => {
  // 1) title -> url -> context
  assert.deepEqual(parseLinkInput('论文标题\nhttps://example.com/paper\n第一段\n第二段'), {
    url: 'https://example.com/paper',
    title: '论文标题',
    notes: '第一段\n第二段',
    tags: []
  });
  // 2) url -> title -> context
  assert.deepEqual(parseLinkInput('https://example.com/paper\n论文标题\n第一段\n第二段'), {
    url: 'https://example.com/paper',
    title: '论文标题',
    notes: '第一段\n第二段',
    tags: []
  });
  // 3) title -> context -> url
  assert.deepEqual(parseLinkInput('论文标题\n第一段\n第二段\nhttps://example.com/paper'), {
    url: 'https://example.com/paper',
    title: '论文标题',
    notes: '第一段\n第二段',
    tags: []
  });
  // URL-only, parentheses in URL, blank lines, and #tags (without matching URL fragments)
  assert.deepEqual(parseLinkInput('\nhttps://en.wikipedia.org/wiki/Foo_(bar)#sec\n'), {
    url: 'https://en.wikipedia.org/wiki/Foo_(bar)#sec',
    title: '',
    notes: '',
    tags: []
  });
  assert.deepEqual(parseLinkInput('www.example.com/a\n\n标题 #科研\n\n正文一\n\n正文二 #方法'), {
    url: 'https://www.example.com/a',
    title: '标题 #科研',
    notes: '正文一\n\n正文二 #方法',
    tags: ['科研', '方法']
  });
  assert.throws(() => parseLinkInput('只有标题没有网址\n第二行内容'), /未检测到有效链接/);
});

