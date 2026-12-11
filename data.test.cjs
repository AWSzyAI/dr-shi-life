'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { LifeData, plainTitle, parseEntry } = require('./data.js');

function mockVault(initial = {}) {
  const files = new Map();
  const contents = new Map();
  const reads = [];
  const processes = [];
  function add(path, content, mtime = 1) {
    const file = { path, basename: path.split('/').pop().replace(/\.md$/, ''), extension: 'md', stat: { mtime } };
    files.set(path, file);
    contents.set(path, content);
    return file;
  }
  for (const directory of ['core/Blogs', 'Blogs', '4-Resources/经验贴', '4-Resources/手册', '读书笔记']) files.set(directory, { path: directory, children: [] });
  for (const [path, content] of Object.entries(initial)) add(path, content);
  const vault = {
    getAbstractFileByPath: path => files.get(path) || null,
    getMarkdownFiles: () => [...files.values()].filter(file => file.extension === 'md'),
    read: async file => { reads.push(file.path); return contents.get(file.path); },
    process: async (file, update) => { processes.push(file.path); const result = update(contents.get(file.path)); contents.set(file.path, result); return result; },
    create: async (path, content) => { if (files.has(path)) throw new Error('exists'); return add(path, content); },
    createFolder: async path => { if (files.has(path)) throw new Error('exists'); const folder = { path, children: [] }; files.set(path, folder); return folder; }
  };
  return { data: new LifeData({ vault }), vault, files, contents, reads, processes, add };
}

test('plainTitle renders wiki aliases, filenames, anchors and Markdown link text', () => {
  assert.equal(plainTitle('[[Agent/课程/方法|M&L：第二次作业]]，查看 [[目录/笔记.md#细节]] 与 [实验说明](https://example.test/a_(b))'), 'M&L：第二次作业，查看 笔记#细节 与 实验说明');
  assert.equal(plainTitle('9/27 23:59 截止；Ye data（追加要求）'), '9/27 23:59 截止；Ye data（追加要求）');
});

test('snapshot restricts roots and sensitive paths, excludes homes and future journals, reads no bodies', async () => {
  const { data, add, reads } = mockVault();
  const entries = [
    ['日志/2026/2000-01-02 Tue.md', 1], ['日志/2026/2000-01-01.md', 5], ['日志/2099/2099-12-31.md', 10],
    ['日志/2000-02-31.md', 1], ['日志/日记主页.md', 1], ['日志/Weekly/2000-W01.md', 1],
    ['core/Blogs/Blog主页.md', 1], ['Blogs/旧文章.md', 2], ['core/Blogs/新文章.md', 8],
    ['core/Blogs/.hidden/private.md', 99], ['core/Blogs/密钥/private.md', 99], ['core/Blogs/credentials/private.md', 99],
    ['4-Resources/经验贴/经验主页.md', 1], ['4-Resources/经验贴/经验.md', 1],
    ['4-Resources/手册/手册主页.md', 1], ['4-Resources/手册/手册.md', 1],
    ['课程/课程主页.md', 1], ['课程/课一.md', 1], ['2-Areas/学业/课程/课二.md', 2], ['M&L.md', 3],
    ['2026-01-12 Blux Inc/一.md', 1], ['1-Projects/2026-01-12 Blux Inc/二.md', 2],
    ['其他/笔记.md', 99], ['Blogs-private/笔记.md', 99]
  ];
  for (const [path, time] of entries) add(path, 'must never be read', time);
  const snapshot = await data.snapshot();
  assert.deepEqual(snapshot.collections.journal.map(f => f.name), ['2000-01-02 Tue', '2000-01-01']);
  assert.deepEqual(snapshot.collections.blog.map(f => f.name), ['新文章', '旧文章']);
  assert.deepEqual(snapshot.counts, { journal: 2, blog: 2, experience: 1, handbook: 1, reading: 0, courses: 3, blux: 2 });
  assert.deepEqual(reads, []);
});

test('create uses the selected template, replaces first visible H1 and adds lifecycle metadata', async () => {
  const { data, contents, reads } = mockVault({ 'Obsidian/模板/经验帖模板.md': '# 我解决了什么问题\r\n\r\n## 尝试\r\n# 保留第二个标题\r\n' });
  const file = await data.createNote('experience', '安装经验');
  assert.equal(file.path, '4-Resources/经验贴/安装经验.md');
  const result = contents.get(file.path);
  assert.match(result, /^---\r\ntype: experience\r\nstatus: draft\r\ncreated: \d{4}-\d{2}-\d{2}\r\nupdated: \d{4}-\d{2}-\d{2}\r\n---\r\n\r\n# 安装经验\r\n/);
  assert.match(result, /# 保留第二个标题/);
  assert.deepEqual(reads, ['Obsidian/模板/经验帖模板.md']);
});

test('create retains unrelated template frontmatter and replaces lifecycle keys once', async () => {
  const { data, contents } = mockVault({ 'Obsidian/模板/Blog模板.md': '---\ntype: old\nstatus: old\ncreated: old\nupdated: old\ntags: [writing]\n---\n# Placeholder\n' });
  const file = await data.createNote('blog', '标题.md');
  assert.equal(file.path, 'core/Blogs/标题.md');
  const result = contents.get(file.path);
  assert.match(result, /tags: \[writing\]/);
  assert.equal((result.match(/^type:/gm) || []).length, 1);
  assert.match(result, /# 标题\n$/);
});

test('create rejects unsafe names, traversal, newline injection and unsupported kinds', async () => {
  const { data } = mockVault();
  for (const title of ['../escape', '..\\escape', 'a/b', 'a:b', 'a\nb', 'a\rb', 'nul', 'COM1.txt', 'bad.', '?', '..', '']) {
    await assert.rejects(data.createNote('blog', title));
  }
  await assert.rejects(data.createNote('journal', '2000-01-01'), /不支持/);
  await assert.rejects(data.createNote('__proto__', 'title'), /不支持/);
});

test('create rejects exact and case-insensitive collisions without reading or overwriting', async () => {
  const { data, contents, reads } = mockVault({ 'core/Blogs/Existing.md': 'original' });
  await assert.rejects(data.createNote('blog', 'Existing'), /已存在/);
  await assert.rejects(data.createNote('blog', 'existing'), /已存在/);
  assert.equal(contents.get('core/Blogs/Existing.md'), 'original');
  assert.deepEqual(reads, []);
});

test('simultaneous create collision propagates without modifying winner', async () => {
  const { data, vault, add, contents } = mockVault({ 'Obsidian/模板/手册模板.md': '# 模板' });
  const create = vault.create;
  vault.create = async (path, content) => { add(path, 'concurrent winner'); return create(path, content); };
  await assert.rejects(data.createNote('handbook', '并发笔记'), /exists/);
  assert.equal(contents.get('4-Resources/手册/并发笔记.md'), 'concurrent winner');
});

test('missing target directory or template fails without creating an empty note', async () => {
  const { data, files } = mockVault();
  await assert.rejects(data.createNote('handbook', 'title'), /模板/);
  files.delete('4-Resources/手册');
  await assert.rejects(data.createNote('handbook', 'title'), /目录/);
  assert.equal(files.has('4-Resources/手册/title.md'), false);
});

const entryRaw = (body, created = '2026-09-23T10:00:00.123Z', updated = created) => `---\ntype: scratch\ncreated: ${created}\nupdated: ${updated}\n---\n${body}`;

test('entry preserves complete multiline Markdown, leading/trailing spaces and blank lines', async () => {
  const { data, contents, files } = mockVault();
  const body = '\n[[笔记|链接]] 与 **粗体**  \n\n> 引用\n\n```js\nconst x = 1;\n```\n尾行  \n';
  const entry = await data.createEntry('scratch', body);
  assert.equal(entry.body, body);
  assert.equal(contents.get(entry.path), entry.raw);
  assert.equal(entry.created, entry.updated);
  assert.match(entry.created, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.equal(files.get('0-Inbox').children.length, 0);
  assert.ok(files.has('0-Inbox/随手记'));
  assert.equal((await data.listEntries('scratch'))[0].body, body);
});

test('same-millisecond concurrent entries never overwrite each other', async () => {
  const { data, contents } = mockVault();
  const RealDate = global.Date;
  global.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : ['2026-09-24T01:02:03.456Z'])); } };
  try {
    const entries = await Promise.all(Array.from({ length: 12 }, (_, i) => data.createEntry('maxim', `body ${i}`)));
    assert.equal(new Set(entries.map(e => e.path)).size, 12);
    assert.equal(new Set(entries.map(e => e.created)).size, 1);
    for (const e of entries) assert.equal(parseEntry(e.path, contents.get(e.path)).body, e.body);
  } finally { global.Date = RealDate; }
});

test('editing preserves created and unrelated YAML; sorting remains by created rather than updated', async () => {
  const older = '0-Inbox/随手记/older.md';
  const newer = '0-Inbox/随手记/newer.md';
  const raw = '---\r\ntype: scratch\r\ncreated: "2020-01-01T00:00:00+08:00" # original date\r\nupdated: 2020-01-01T00:00:00+08:00\r\ntags:\r\n  - 原文\r\ncustom: value\r\n---\r\nold';
  const { data, add, contents } = mockVault({ [older]: raw, [newer]: entryRaw('newer', '2021-01-01T00:00:00Z') });
  const before = await data.listEntries('scratch');
  assert.deepEqual(before.map(e => e.path), [newer, older]);
  const changed = await data.updateEntry(before[1], '新内容\n\n[[link]]  ');
  assert.equal(changed.created, '2020-01-01T00:00:00+08:00');
  assert.equal(changed.body, '新内容\n\n[[link]]  ');
  assert.match(changed.raw, /created: "2020-01-01T00:00:00\+08:00" # original date\r\n/);
  assert.match(changed.raw, /tags:\r\n  - 原文\r\ncustom: value\r\n/);
  assert.notEqual(changed.updated, before[1].updated);
  assert.equal(changed.raw, contents.get(older));
  assert.deepEqual((await data.listEntries('scratch')).map(e => e.path), [newer, older]);
});

test('entry edits reject stale raw and preserve concurrent winner', async () => {
  const path = '4-Resources/箴言/entry.md';
  const { data, contents } = mockVault({ [path]: entryRaw('initial') });
  const entry = (await data.listEntries('maxim'))[0];
  contents.set(path, entryRaw('concurrent winner'));
  await assert.rejects(data.updateEntry(entry, 'overwrite'), /已被修改/);
  assert.equal(contents.get(path), entryRaw('concurrent winner'));
});

test('entry paths strictly reject traversal, nested folders, hidden paths, README and other vault areas', async () => {
  const { data, processes } = mockVault();
  for (const path of ['ToDo.md', '日志/2026-09-24.md', '0-Inbox/随手记/../evil.md', '0-Inbox/随手记/nested/a.md', '0-Inbox/随手记\\evil.md', '0-Inbox/随手记/.secret.md', '0-Inbox/随手记/README.md', '0-Inbox/随手记X/a.md']) {
    await assert.rejects(data.updateEntry({ path, raw: 'old' }, 'new'), /路径无效/);
  }
  assert.equal(processes.length, 0);
});

test('invalid timestamps remain null and sort last without invented dates', async () => {
  const { data, add } = mockVault();
  add('0-Inbox/随手记/good.md', entryRaw('good'));
  add('0-Inbox/随手记/bad-date.md', entryRaw('bad', '2026-02-30T00:00:00Z'));
  add('0-Inbox/随手记/no-timezone.md', entryRaw('bad', '2026-09-24T00:00:00'));
  add('0-Inbox/随手记/missing.md', 'plain manual body');
  add('0-Inbox/随手记/bad-update.md', entryRaw('bad', '2026-09-24T00:00:00Z', 'oops'));
  const entries = await data.listEntries('scratch');
  assert.equal(entries[0].path, '0-Inbox/随手记/good.md');
  assert.ok(entries.slice(1).every(e => e.invalidTimestamp));
  assert.equal(entries.find(e => e.path.endsWith('/bad-date.md')).created, null);
  const missing = entries.find(e => e.path.endsWith('/missing.md'));
  assert.equal(missing.created, null);
  assert.equal(missing.body, 'plain manual body');
  const updated = await data.updateEntry(missing, 'manual edited');
  assert.equal(updated.created, null);
  assert.equal(updated.invalidTimestamp, true);
  assert.equal(updated.body, 'manual edited');
});

test('entry timestamps accept explicit zones and compare actual instants', async () => {
  const { data } = mockVault({
    '4-Resources/箴言/one.md': entryRaw('one', '2026-09-24T08:00:00+08:00'),
    '4-Resources/箴言/two.md': entryRaw('two', '2026-09-24T01:00:00Z')
  });
  assert.deepEqual((await data.listEntries('maxim')).map(e => e.body), ['two', 'one']);
});

test('full feed has no truncation, reads only selected directory, limits concurrency to eight and reports real progress', async () => {
  const { data, add, vault, reads } = mockVault();
  for (let i = 0; i < 101; i++) add(`0-Inbox/随手记/${i}.md`, entryRaw(`entry ${i}`));
  for (const path of ['0-Inbox/随手记/README.md', '0-Inbox/随手记/sub/hidden.md', '0-Inbox/随手记/.hidden.md', '4-Resources/箴言/other.md', '日志/private.md']) add(path, 'not read');
  const read = vault.read;
  let concurrent = 0, maxConcurrent = 0;
  vault.read = async file => { concurrent++; maxConcurrent = Math.max(maxConcurrent, concurrent); await new Promise(resolve => setImmediate(resolve)); const raw = await read(file); concurrent--; return raw; };
  const progress = [];
  const entries = await data.listEntries('scratch', { onscan: state => progress.push(state) });
  assert.equal(entries.length, 101);
  assert.equal(reads.length, 101);
  assert.ok(maxConcurrent <= 8);
  assert.equal(progress[0].done, 0);
  assert.equal(progress.at(-1).done, 101);
  assert.equal(progress.at(-1).total, 101);
  assert.equal(progress.at(-1).percent, 100);
  assert.ok(progress.every((p, i) => i === 0 || p.done >= progress[i - 1].done));
});

test('entry rejects empty body and NUL while accepting body-only Markdown without a title', async () => {
  const { data } = mockVault();
  for (const body of ['', '\n \t', 'a\0b']) await assert.rejects(data.createEntry('scratch', body), /正文/);
  await assert.rejects(data.createEntry('journal', 'body'), /类型/);
  const entry = await data.createEntry('maxim', '无标题的一行');
  assert.equal(entry.body, '无标题的一行');
  await assert.rejects(data.updateEntry(entry, ' \n '), /正文/);
});

test('entry rejects missing files and a parent occupied by a file', async () => {
  const { data, add } = mockVault();
  await assert.rejects(data.updateEntry({ path: '0-Inbox/随手记/missing.md', raw: 'old' }, 'new'), /不存在/);
  add('0-Inbox', 'occupied');
  await assert.rejects(data.createEntry('scratch', 'body'), /占用/);
});

test('snapshot never reads short-entry bodies', async () => {
  const { data, add, reads } = mockVault();
  add('0-Inbox/随手记/one.md', entryRaw('private body'));
  add('4-Resources/箴言/two.md', entryRaw('private body'));
  const result = await data.snapshot();
  assert.deepEqual(reads, []);
  assert.equal(result.collections.scratch, undefined);
});

test('reading uses directory or book-title metadata, takes precedence over expression categories and allows project context', async () => {
  const { data, add, reads } = mockVault();
  const readingPaths = [
    '读书笔记/没有书名号的读书笔记.md',
    '读书笔记/专题/深度阅读.md',
    'core/Blogs/《思考，快与慢》.md',
    '4-Resources/经验贴/《深度工作》实践.md',
    '4-Resources/手册/《学习之道》.md',
    '2-Areas/技术栈/Python《流畅的Python》.md',
    'Python《编程入门》.md',
    '课程/《生物学》.md',
    '1-Projects/2026-01-12 Blux Inc/《脑机接口》.md',
    '其他原始笔记/《一本书》.md'
  ];
  readingPaths.forEach((path, index) => add(path, 'never read this body', index + 1));
  add('core/Blogs/普通随笔.md', '正文提及《一本书》，不应依据正文分到读书');
  const { collections, counts } = await data.snapshot();
  assert.deepEqual(collections.reading.map(f => f.path), [...readingPaths].reverse());
  assert.deepEqual(collections.blog.map(f => f.path), ['core/Blogs/普通随笔.md']);
  assert.equal(collections.experience.length, 0);
  assert.equal(collections.handbook.length, 0);
  assert.deepEqual(collections.courses.map(f => f.path), ['课程/《生物学》.md']);
  assert.deepEqual(collections.blux.map(f => f.path), ['1-Projects/2026-01-12 Blux Inc/《脑机接口》.md']);
  assert.equal(counts.reading, readingPaths.length);
  assert.deepEqual(reads, []);
});

test('reading excludes system, journal, feeds, hidden/sensitive files, navigation and booklists', async () => {
  const { data, add, reads } = mockVault();
  const excluded = [
    'Agent/《书》.md', 'Obsidian/《书》.md', '日志/2026-01-01《书》.md',
    '0-Inbox/随手记/《书》.md', '4-Resources/箴言/《书》.md',
    'a/《书》.md', 'Excalidraw/《书》.md', 'attachments/《书》.md',
    '读书笔记/.hidden/《书》.md', '读书笔记/密钥/《书》.md', '读书笔记/credentials/《书》.md',
    '读书笔记/README.md', '读书笔记/读书主页.md', '读书笔记/阅读导航.md', '读书笔记/分类索引.md',
    '读书笔记/书单.md', '读书笔记/我的书单/《书》.md', '读书笔记/《书》的书单.md',
    '普通/《》.md', '普通/半个《书.md'
  ];
  excluded.forEach(path => add(path, 'never read'));
  const result = await data.snapshot();
  assert.deepEqual(result.collections.reading, []);
  assert.deepEqual(reads, []);
});

test('handbook includes technical roots and bounded standalone legacy prefixes without stealing experience', async () => {
  const { data, add } = mockVault();
  const handbookPaths = [
    '4-Resources/手册/常规手册.md', '2-Areas/技术栈/命令行.md', '2-Areas/设备与算力/显卡.md',
    'Python.md', 'Python 环境.md', 'Python教程.md', 'Conda：环境管理.md', 'MacBook Air.md',
    '4-Resources/Conda-env.md', '4-Resources/MacBook Air 配置.md'
  ];
  handbookPaths.forEach(path => add(path, 'not read'));
  const excluded = ['Pythonista.md', 'Python3rd.md', 'Python_tools.md', 'CondaForge.md', 'MacBook AirPods.md', '我的Python.md', '4-Resources/其他/Python.md', '其他/Python.md'];
  excluded.forEach(path => add(path, 'not read'));
  const experience = '4-Resources/经验贴/2026-01-02-MacBook安装经验.md';
  add(experience, 'not read');
  const result = await data.snapshot();
  assert.deepEqual(new Set(result.collections.handbook.map(f => f.path)), new Set(handbookPaths));
  assert.deepEqual(result.collections.experience.map(f => f.path), [experience]);
});

test('reading create uses its own template and accepts book-title punctuation without altering originals', async () => {
  const { data, reads, contents } = mockVault({ 'Obsidian/模板/读书笔记模板.md': '# 原模板标题\n\n## 我的理解\n\n## 摘录\n' });
  const file = await data.createNote('reading', '《思考，快与慢》读书笔记');
  assert.equal(file.path, '读书笔记/《思考，快与慢》读书笔记.md');
  assert.match(contents.get(file.path), /^---\ntype: reading\nstatus: draft\n/);
  assert.match(contents.get(file.path), /# 《思考，快与慢》读书笔记\n\n## 我的理解/);
  assert.deepEqual(reads, ['Obsidian/模板/读书笔记模板.md']);
  assert.equal(contents.get('Obsidian/模板/读书笔记模板.md'), '# 原模板标题\n\n## 我的理解\n\n## 摘录\n');
  await assert.rejects(data.createNote('reading', '《思考，快与慢》读书笔记'), /已存在/);
});


test('scratch deletion uses recoverable local trash and preserves unrelated notes', async()=>{
 const path='0-Inbox/随手记/one.md',s=mockVault({[path]:'original','日志/keep.md':'keep'}),calls=[];
 s.vault.trash=async(file,system)=>{calls.push([file.path,system]);s.files.delete(file.path);};
 await s.data.deleteScratch(parseEntry(path,'original'));
 assert.deepEqual(calls,[[path,false]]);assert.ok(s.files.has('日志/keep.md'));assert.equal(s.contents.get(path),'original');
});
test('scratch deletion rejects outside paths, stale text, changed identity, and read failure', async()=>{
 const path='0-Inbox/随手记/one.md',s=mockVault({[path]:'original'});let calls=0;s.vault.trash=async()=>{calls++;};
 for(const invalid of ['日志/a.md','4-Resources/箴言/a.md','0-Inbox/随手记/../a.md','0-Inbox/随手记/README.md'])await assert.rejects(s.data.deleteScratch({path:invalid,raw:'original'}));
 await assert.rejects(s.data.deleteScratch(parseEntry(path,'stale')),/修改/);
 s.vault.read=async file=>{s.add(path,'original');return 'original';};await assert.rejects(s.data.deleteScratch(parseEntry(path,'original')),/修改或移动/);
 s.vault.read=async()=>{throw Error('read failed');};await assert.rejects(s.data.deleteScratch(parseEntry(path,'original')),/read failed/);assert.equal(calls,0);
});
test('failed trash does not rewrite a scratch note or mask the error', async()=>{
 const path='0-Inbox/随手记/one.md',s=mockVault({[path]:'original'});s.vault.trash=async()=>{throw Error('trash failed');};
 await assert.rejects(s.data.deleteScratch(parseEntry(path,'original')),/trash failed/);assert.equal(s.contents.get(path),'original');assert.ok(s.files.has(path));assert.equal(s.processes.length,0);
});


test('Blux work document uses its template, appears in the project and rejects duplicates', async () => {
  const fs = require('node:fs');
  const tplPath = __dirname + '/../../../Obsidian/模板/Blux工作文档模板.md';
  const template = fs.existsSync(tplPath)
    ? fs.readFileSync(tplPath, 'utf8')
    : '# 工作文档标题\n\n## 正文\n\n\n## 相关资料\n';
  const {data, vault, contents} = mockVault({'Obsidian/模板/Blux工作文档模板.md': template});
  await vault.createFolder('1-Projects/2026-01-12 Blux Inc');
  const file = await data.createNote('blux', '产品方案');
  assert.equal(file.path, '1-Projects/2026-01-12 Blux Inc/产品方案.md');
  const saved = contents.get(file.path);
  assert.ok(saved.includes('# 产品方案'));assert.ok(saved.includes('type: blux'));assert.ok(saved.includes('## 正文'));
  assert.ok((await data.snapshot()).collections.blux.some(note => note.path === file.path));
  await assert.rejects(data.createNote('blux', '产品方案'), /已存在/);
  await assert.rejects(data.createNote('blux', '../越界'), /非法/);
  assert.equal(contents.get(file.path), saved);
});
