'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { TodoData, parseTodo, setFields, sortTodos, sortByPriority, urgencyOf, importanceOf, domainOf } = require('./todos.js');

function mockVault(initial = {}, initialFolders = []) {
  const files = new Map(), contents = new Map(), folders = new Set(initialFolders), renames = [], trashed = [];
  const add = (path, content) => { const f = { path, extension: 'md', basename: path.split('/').pop().replace(/\.md$/, '') }; files.set(path, f); contents.set(path, content); return f; };
  for (const [p, c] of Object.entries(initial)) add(p, c);
  const vault = {
    getMarkdownFiles: () => [...files.values()],
    getAbstractFileByPath: p => files.get(p) || (folders.has(p) ? { path: p, children: [] } : null),
    getAllLoadedFiles: () => [...folders].map(p => ({ path: p, children: [] })),
    read: async f => contents.get(f.path),
    process: async (f, fn) => { const r = fn(contents.get(f.path)); contents.set(f.path, r); return r; },
    create: async (p, c) => { await Promise.resolve(); if (files.has(p) || folders.has(p)) throw new Error('exists'); return add(p, c); },
    createFolder: async p => { if (folders.has(p)) throw new Error('exists'); folders.add(p); },
    trash: async file => {files.delete(file.path); contents.delete(file.path); trashed.push(file.path);}
  };
  const fileManager = {
    renameFile: async (file, path) => {
      if (files.has(path) || folders.has(path)) throw new Error('exists');
      const oldPath = file.path;
      const content = contents.get(oldPath);
      files.delete(oldPath);
      contents.delete(oldPath);
      file.path = path;
      file.basename = path.split('/').pop().replace(/\.md$/, '');
      files.set(path, file);
      contents.set(path, content);
      renames.push([oldPath, path]);
    }
  };
  const app = { vault, fileManager };
  return { data: new TodoData(app), app, contents, folders, renames, trashed };
}

const CARD = '---\r\ntype: todo\r\nstatus: todo\r\ncategory: "课程/2-生物安全导论"\r\nsummary: "独立写完，不得用 AI"\r\ndue: 2026-11-20\r\nnote: keep me\r\n---\r\n\r\n# 撰写 Essay\r\n\r\n原文第一行\r\n第二行\r\n';

test('parseTodo reads frontmatter, H1 title, domain and default output', () => {
  const t = parseTodo('待办/课程/2-生物安全导论/撰写 Essay.md', CARD);
  assert.equal(t.title, '撰写 Essay');
  assert.equal(t.status, 'todo');
  assert.equal(t.due, '2026-11-20');
  assert.equal(t.domain, 'academic');
  assert.equal(t.summary, '独立写完，不得用 AI');
  assert.equal(t.output, 'Agent/2-Agent生成/课程/2-生物安全导论/撰写 Essay');
  assert.match(t.detail, /原文第一行\r?\n第二行/);
});

test('parseTodo falls back: unknown status → todo, category from path, summary from body, bad due dropped', () => {
  const t = parseTodo('待办/Blux/R21/舵机.md', '---\nstatus: maybe\ndue: 11/20\n---\n\n正文第一句\n');
  assert.equal(t.status, 'todo');
  assert.equal(t.category, 'Blux/R21');
  assert.equal(t.domain, 'blux');
  assert.equal(t.summary, '正文第一句');
  assert.equal(t.due, '');
  assert.equal(t.title, '舵机');
});

test('domainOf routes PhD/meeting/expert to research and unknown to systems', () => {
  assert.deepEqual(['PhD-轮转-1-Ye', '学术会议', '我是这个领域的专家/AI', '生活/车', 'Agent系统', '新东西'].map(domainOf),
    ['research', 'research', 'research', 'life', 'systems', 'systems']);
});

test('setStatus only rewrites status/updated and keeps CRLF, other keys and body', async () => {
  const { data, contents } = mockVault({ '待办/课程/2-生物安全导论/撰写 Essay.md': CARD });
  const [t] = await data.list();
  await data.setStatus(t, 'done');
  const after = contents.get(t.path);
  assert.match(after, /^---\r\ntype: todo\r\nstatus: done\r\n/);
  assert.match(after, /note: keep me\r\nupdated: \d{4}-\d{2}-\d{2}\r\n---\r\n\r\n# 撰写 Essay\r\n\r\n原文第一行\r\n第二行\r\n$/);
  await assert.rejects(data.setStatus(t, 'nope'), /状态无效/);
});
test('setDue edits or clears the deadline without changing the Markdown body', async () => {
  const { data, contents } = mockVault({ '待办/课程/2-生物安全导论/撰写 Essay.md': CARD });
  const [t] = await data.list();
  await data.setDue(t, '2027-01-02');
  assert.equal(parseTodo(t.path, contents.get(t.path)).due, '2027-01-02');
  assert.match(contents.get(t.path), /due: 2027-01-02\r\n/);assert.match(contents.get(t.path), /updated: \d{4}-\d{2}-\d{2}\r\n---\r\n\r\n# 撰写 Essay/);assert.match(contents.get(t.path), /note: keep me\r\n/);
  await data.setDue(t, '');
  assert.equal(parseTodo(t.path, contents.get(t.path)).due, '');
  await assert.rejects(data.setDue(t, '2027-02-30'), /日期/);
});
test('delete moves a todo card to the local vault trash', async () => {
  const path = '待办/生活/稍后.md', {data, contents, trashed} = mockVault({[path]: '# 稍后\n'});
  const [todo] = await data.list(); await data.delete(todo);
  assert.deepEqual(trashed, [path]); assert.equal(contents.has(path), false);
});

test('setFields adds frontmatter when missing and quotes non-plain values', () => {
  assert.equal(setFields('# x\n', { status: 'todo', summary: '有 空格: 冒号' }), '---\nstatus: todo\nsummary: "有 空格: 冒号"\n---\n# x\n');
});

test('create sanitises title, builds folders, avoids collisions, sets output', async () => {
  const { data, contents, folders } = mockVault({ '待办/生活/车/停车/包月.md': '# 停车/包月' });
  const f1 = await data.create({ title: ' 停车/包月 ', category: '生活/车', summary: '确认', due: '2026-12-01' });
  assert.equal(f1.path, '待办/生活/车/停车 包月.md');
  const f2 = await data.create({ title: '停车 包月', category: '生活/车' });
  assert.equal(f2.path, '待办/生活/车/停车 包月 2.md');
  assert.ok(folders.has('待办/生活/车'));
  const t = parseTodo(f1.path, contents.get(f1.path));
  assert.deepEqual([t.title, t.status, t.due, t.summary, t.output], ['停车 包月', 'todo', '2026-12-01', '确认', 'Agent/2-Agent生成/生活/车/停车 包月']);
});

test('create rejects empty/multiline titles, escaping categories and bad dates without writing', async () => {
  const { data, contents } = mockVault();
  for (const title of ['', '  ', 'a\nb', '///']) await assert.rejects(data.create({ title, category: '生活/车' }), /标题/);
  for (const category of ['', '../外面', '生活/../..']) await assert.rejects(data.create({ title: 'x', category }), /分类/);
  await assert.rejects(data.create({ title: 'x', category: '生活/车', due: '明天' }), /日期/);
  assert.equal(contents.size, 0);
});

test('categories lists leaf folders only', () => {
  const { data, folders } = mockVault();
  for (const f of ['待办/Blux', '待办/Blux/R21', '待办/生活/车', '待办/生活']) folders.add(f);
  assert.deepEqual(data.categories([{ category: 'PhD-定导' }]), ['Blux/R21', 'PhD-定导', '生活/车']);
});

test('dates must exist on the calendar, including leap years', async () => {
  const { data, contents } = mockVault();
  for (const due of ['2026-02-29', '2026-04-31', '2026-00-01', '2026-13-01', '2026-01-00', '0000-01-01', '1900-02-29']) {
    assert.equal(parseTodo('待办/生活/x.md', `---\ndue: ${due}\n---\n# x`).due, '');
    await assert.rejects(data.create({ title: 'x', category: '生活', due }), /日期/);
  }
  const f = await data.create({ title: 'x', category: '生活', due: '2028-02-29' });
  assert.equal(parseTodo(f.path, contents.get(f.path)).due, '2028-02-29');
});

test('parallel creates keep both cards and preserve the full Markdown description', async () => {
  const { data, contents } = mockVault();
  const detail = '    indented code\n\n最后一行  \n';
  const files = await Promise.all([1, 2, 3].map(() => data.create({ title: '同名', category: 'Blux/R21', detail })));
  assert.equal(new Set(files.map(f => f.path)).size, 3);
  for (const f of files) {
    assert.ok(contents.get(f.path).endsWith('\n\n' + detail));
    assert.ok(parseTodo(f.path, contents.get(f.path)).detail.includes(detail));
  }
});

test('status updates repair duplicate target fields without changing other fields or body', async () => {
  const path = '待办/生活/x.md';
  const body = '\n# x\n\n正文  \n    code\n';
  const { data, contents } = mockVault({ [path]: '\uFEFF---\nstatus: todo\nstatus: waiting\ncustom: keep\n---\n' + body });
  await data.setStatus({ path }, 'done');
  assert.equal(parseTodo(path, contents.get(path)).status, 'done');
  assert.ok(contents.get(path).startsWith('\uFEFF---\n'));
  assert.match(contents.get(path), /custom: keep\nupdated: \d{4}-\d{2}-\d{2}\n---\n/);
  assert.ok(contents.get(path).endsWith(body));
});

test('output and card paths reject traversal before writes', async () => {
  const { data, folders, contents } = mockVault();
  for (const output of ['Agent/2-Agent生成/../外面', 'Agent/2-Agent生成/a/../../外面', 'Agent/2-Agent生成/a\\b', 'Agent/2-Agent生成//a', 'Agent/2-Agent生成/./a', '外面/产出']) {
    await assert.rejects(data.ensureOutput({ output }), /产出路径/);
  }
  await assert.rejects(data.setStatus({ path: '待办/../日记/x.md' }, 'done'), /找不到/);
  assert.equal(folders.size, 0);
  assert.equal(contents.size, 0);
});

test('an existing file cannot be treated as an output directory', async () => {
  const { data } = mockVault({ 'Agent/2-Agent生成/生活': 'occupied' });
  await assert.rejects(data.ensureOutput({ output: 'Agent/2-Agent生成/生活/x' }), /文件占用/);
});

test('createOutput writes dated notes to the card category with source link and no overwrite', async () => {
  const path = '待办/课程/2-生物安全导论/撰写 Essay.md';
  const { data, contents } = mockVault({ [path]: CARD });
  const todo = parseTodo(path, CARD);
  const detail = '    原样保留缩进\n换行  \n';
  const outputs = await Promise.all([1, 2].map(() => data.createOutput(todo, { title: '资料/清单', detail })));
  assert.equal(new Set(outputs.map(f => f.path)).size, 2);
  for (const f of outputs) {
    assert.ok(f.path.startsWith(todo.output + '/'));
    assert.match(f.path, /\d{4}-\d{2}-\d{2}-资料 清单(?: 2)?\.md$/);
    assert.ok(contents.get(f.path).includes('来源待办：[[待办/课程/2-生物安全导论/撰写 Essay]]'));
    assert.ok(contents.get(f.path).endsWith(detail));
  }
  assert.equal(contents.get(path), CARD);
});

test('createOutput rejects invalid input before creating folders', async () => {
  const path = '待办/生活/x.md';
  const { data, folders } = mockVault({ [path]: '# x\n' });
  const todo = parseTodo(path, '# x\n');
  await assert.rejects(data.createOutput(todo, { title: 'a\nb' }), /标题/);
  await assert.rejects(data.createOutput({ ...todo, output: 'Agent/2-Agent生成/../外面' }, { title: 'x' }), /产出路径/);
  await assert.rejects(data.createOutput({ ...todo, path: '待办/生活/missing.md' }, { title: 'x' }), /找不到/);
  assert.equal(folders.size, 0);
});

test('parseTodo only accepts nonnegative safe integer order values', () => {
  for (const [value, expected] of [['0', 0], ['12', 12], ['"2"', 2], ['-1', null], ['1.5', null], ['NaN', null], ['Infinity', null], ['9007199254740992', null], ['', null]]) {
    assert.equal(parseTodo('待办/生活/x.md', `---\norder: ${value}\n---\n# x`).order, expected);
  }
  assert.equal(parseTodo('待办/生活/x.md', '# x').order, null);
});

test('sortTodos respects manual order within a category and keeps legacy unsorted rules', () => {
  const card = (title, fields = '') => parseTodo(`待办/生活/${title}.md`, `---\n${fields}\n---\n# ${title}`);
  const doing = card('进行中', 'status: doing'), priority = card('优先', 'priority: high'), due = card('到期', 'due: 2026-11-20');
  assert.deepEqual([due, priority, doing].sort(sortTodos).map(t => t.title), ['进行中', '优先', '到期']);
  const manual = card('手动置顶', 'status: done\norder: 0');
  const second = card('手动第二', 'order: 1');
  assert.deepEqual([doing, second, manual].sort(sortTodos).map(t => t.title), ['手动置顶', '手动第二', '进行中']);
});

test('list orders each column by quadrant priority even when other categories interleave', async () => {
  const { data } = mockVault({
    '待办/生活/A.md': '---\norder: 1\nstatus: todo\nimportance: 90\n---\n# A',
    '待办/Blux/B.md': '---\nstatus: todo\n---\n# B',
    '待办/生活/C.md': '---\norder: 0\nstatus: todo\nimportance: 10\n---\n# C'
  });
  assert.deepEqual((await data.list()).filter(t => t.category === '生活').map(t => t.title), ['A', 'C']);
});

test('move reorders a complete existing column without renaming or changing body', async () => {
  const initial = {
    '待办/生活/A.md': '---\nstatus: doing\noutput: Agent/2-Agent生成/固定/A\n---\n# A\n\n正文 A  \n',
    '待办/生活/B.md': '# B\n\n    code\n',
    '待办/生活/C.md': '# C\n\n正文 C\n'
  };
  const { data, contents, renames } = mockVault(initial, ['待办/生活']);
  const orderedPaths = ['待办/生活/C.md', '待办/生活/A.md', '待办/生活/B.md'];
  const moved = await data.move({ path: orderedPaths[0] }, { category: '生活', orderedPaths });
  assert.equal(moved.path, orderedPaths[0]);
  for (const [order, path] of orderedPaths.entries()) {
    assert.equal(contents.get(path), setFields(initial[path], { order: String(order) }));
  }
  assert.deepEqual(renames, []);
});

test('move across categories uses renameFile and preserves explicit output, title, status, due and CRLF body', async () => {
  const oldPath = '待办/课程/2-生物安全导论/撰写 Essay.md';
  const newPath = '待办/生活/撰写 Essay.md';
  const raw = setFields(CARD, { output: 'Agent/2-Agent生成/固定位置/Essay', status: 'waiting' });
  const peer = '待办/生活/先办.md';
  const { data, contents, renames } = mockVault({ [oldPath]: raw, [peer]: '# 先办\n' }, ['待办/生活']);
  const moved = await data.move({ path: oldPath }, { category: '生活', orderedPaths: [peer, oldPath] });
  assert.deepEqual(renames, [[oldPath, newPath]]);
  assert.equal(contents.has(oldPath), false);
  assert.equal(contents.get(newPath), setFields(raw, { order: '1', category: '生活' }));
  assert.deepEqual([moved.path, moved.title, moved.status, moved.due, moved.output, moved.category, moved.domain, moved.order],
    [newPath, '撰写 Essay', 'waiting', '2026-11-20', 'Agent/2-Agent生成/固定位置/Essay', '生活', 'life', 1]);
  assert.ok(contents.get(newPath).endsWith('\r\n# 撰写 Essay\r\n\r\n原文第一行\r\n第二行\r\n'));
});

test('move accepts the new path in order and fixes an implicit output to its original location', async () => {
  const oldPath = '待办/Blux/R21/A.md', newPath = '待办/生活/A.md';
  const { data, contents } = mockVault({ [oldPath]: '# A\n\n正文\n' }, ['待办/生活']);
  const moved = await data.move({ path: oldPath }, { category: '生活', orderedPaths: [newPath] });
  assert.equal(moved.output, 'Agent/2-Agent生成/Blux/R21/A');
  assert.equal(parseTodo(newPath, contents.get(newPath)).output, moved.output);
});

test('move preserves link updates made by the Obsidian file manager', async () => {
  const source = '待办/Blux/A.md', destination = '待办/生活/A.md', peer = '待办/生活/B.md';
  const oldLink = '[[待办/Blux/A]]', newLink = '[[待办/生活/A]]';
  const { data, app, contents } = mockVault({ [source]: `# A\n\n${oldLink}\n`, [peer]: `# B\n\n${oldLink}\n` }, ['待办/生活']);
  const rename = app.fileManager.renameFile;
  app.fileManager.renameFile = async (...args) => {
    await rename(...args);
    for (const [path, raw] of contents) contents.set(path, raw.replaceAll(oldLink, newLink));
  };
  const moved = await data.move({ path: source }, { category: '生活', orderedPaths: [source, peer] });
  assert.ok(moved.detail.includes(newLink));
  assert.ok(contents.get(destination).includes(newLink));
  assert.ok(contents.get(peer).includes(newLink));
});

test('move refuses an existing destination name without changing either card', async () => {
  const initial = { '待办/Blux/A.md': '# 原卡\n', '待办/生活/A.md': '# 同名卡\n' };
  const { data, contents, renames } = mockVault(initial, ['待办/生活']);
  await assert.rejects(data.move({ path: '待办/Blux/A.md' }, { category: '生活', orderedPaths: Object.keys(initial) }), /同名/);
  assert.deepEqual(Object.fromEntries(contents), initial);
  assert.deepEqual(renames, []);
});

test('move validates complete, unique target membership and existing category before writing', async () => {
  const source = '待办/Blux/A.md', peer = '待办/生活/B.md', foreign = '待办/课程/C.md';
  const initial = { [source]: '# A\n', [peer]: '# B\n', [foreign]: '# C\n' };
  const { data, contents, renames } = mockVault(initial, ['待办/生活']);
  for (const options of [
    { category: '不存在', orderedPaths: [source] },
    { category: '../外面', orderedPaths: [source] },
    { category: '生活', orderedPaths: [] },
    { category: '生活', orderedPaths: [source] },
    { category: '生活', orderedPaths: [peer] },
    { category: '生活', orderedPaths: [source, source, peer] },
    { category: '生活', orderedPaths: [source, '待办/生活/A.md', peer] },
    { category: '生活', orderedPaths: [source, foreign] },
    { category: '生活', orderedPaths: [source, '待办/生活/missing.md'] }
  ]) {
    await assert.rejects(data.move({ path: source }, options));
    assert.deepEqual(Object.fromEntries(contents), initial);
    assert.deepEqual(renames, []);
  }
});

test('move rejects frontmatter and directory category disagreement before writing', async () => {
  const source = '待办/Blux/A.md', peer = '待办/生活/B.md';
  const initial = { [source]: '# A\n', [peer]: '---\ncategory: 课程\n---\n# B\n' };
  const { data, contents } = mockVault(initial, ['待办/生活']);
  await assert.rejects(data.move({ path: source }, { category: '生活', orderedPaths: [source, peer] }), /分类与所在目录/);
  assert.deepEqual(Object.fromEntries(contents), initial);
});

test('move restores completed writes if a later write fails and unlocks for a retry', async () => {
  const source = '待办/Blux/A.md', peer = '待办/生活/B.md';
  const initial = { [source]: '# A\n\n原文\n', [peer]: '# B\n' };
  const { data, app, contents, renames } = mockVault(initial, ['待办/生活']);
  const process = app.vault.process;
  let count = 0;
  app.vault.process = async (file, fn) => {
    if (++count === 2) throw new Error('write failed');
    return process(file, fn);
  };
  const options = { category: '生活', orderedPaths: [source, peer] };
  await assert.rejects(data.move({ path: source }, options), /write failed/);
  assert.deepEqual(Object.fromEntries(contents), initial);
  assert.deepEqual(renames, []);
  app.vault.process = process;
  assert.equal((await data.move({ path: source }, options)).path, '待办/生活/A.md');
});

test('move recovers both path and content when rename throws after moving the file', async () => {
  const source = '待办/Blux/A.md', destination = '待办/生活/A.md', peer = '待办/生活/B.md';
  const initial = { [source]: '# A\n\n原文\n', [peer]: '# B\n' };
  const { data, app, contents, renames } = mockVault(initial, ['待办/生活']);
  const rename = app.fileManager.renameFile;
  let count = 0;
  app.fileManager.renameFile = async (...args) => {
    await rename(...args);
    if (++count === 1) throw new Error('rename failed');
  };
  await assert.rejects(data.move({ path: source }, { category: '生活', orderedPaths: [source, peer] }), /rename failed/);
  assert.deepEqual(Object.fromEntries(contents), initial);
  assert.deepEqual(renames, [[source, destination], [destination, source]]);
});

test('move never overwrites concurrent edits during recovery and reports incomplete recovery', async () => {
  const source = '待办/Blux/A.md', peer = '待办/生活/B.md';
  const initial = { [source]: '# A\n', [peer]: '# B\n' };
  const { data, app, contents } = mockVault(initial, ['待办/生活']);
  const process = app.vault.process;
  let count = 0;
  app.vault.process = async (file, fn) => {
    if (++count === 2) {
      contents.set(source, contents.get(source) + '\n用户刚写的新内容\n');
      throw new Error('write failed');
    }
    return process(file, fn);
  };
  await assert.rejects(data.move({ path: source }, { category: '生活', orderedPaths: [source, peer] }), /部分改动未能恢复/);
  assert.ok(contents.get(source).endsWith('\n用户刚写的新内容\n'));
  assert.equal(contents.get(peer), initial[peer]);
});

test('bucket and importance parse from frontmatter with safe defaults', () => {
  const t = parseTodo('待办/生活/a.md', '---\nbucket: fun\nimportance: 64\n---\n# A\n');
  assert.equal(t.bucket, 'fun'); assert.equal(t.importance, 64); assert.equal(importanceOf(t), 64);
  const bad = parseTodo('待办/生活/b.md', '---\nbucket: nope\nimportance: 300\n---\n# B\n');
  assert.equal(bad.bucket, ''); assert.equal(bad.importance, null); assert.equal(importanceOf(bad), 50);
  assert.equal(importanceOf({ bucket: 'must', importance: null }), 75);
});

test('urgency follows the deadline and puts undated and far tasks on the left', () => {
  const day = '2026-11-19';
  assert.equal(urgencyOf({ due: '' }, day), 0);
  assert.equal(urgencyOf({ due: '2026-11-10' }, day), 1);
  assert.equal(urgencyOf({ due: '2026-11-19' }, day), 1);
  assert.equal(urgencyOf({ due: '2026-12-03' }, day), 0.5);
  assert.equal(urgencyOf({ due: '2027-06-01' }, day), 0.05);
});

test('priority order puts tasks nearest the top-right first and finished ones last', () => {
  const day = '2026-11-19', mk = (title, o) => ({ title, status: 'todo', due: '', bucket: '', importance: null, ...o });
  const list = [mk('玩', { bucket: 'fun' }), mk('完成了', { status: 'done', importance: 100, due: day }), mk('明天重要', { due: '2026-11-20', importance: 90 }), mk('重要无期', { bucket: 'must' })];
  assert.deepEqual(sortByPriority(list, day).map(t => t.title), ['明天重要', '重要无期', '玩', '完成了']);
});

test('setBucket and setImportance write frontmatter and reject bad values', async () => {
  const m = mockVault({ '待办/生活/a.md': '---\nstatus: todo\n---\n# A\n' });
  const t = { path: '待办/生活/a.md' };
  await m.data.setBucket(t, 'pending'); await m.data.setImportance(t, 61.4);
  const parsed = parseTodo(t.path, m.contents.get(t.path));
  assert.equal(parsed.bucket, 'pending'); assert.equal(parsed.importance, 61);
  await m.data.setBucket(t, ''); assert.equal(parseTodo(t.path, m.contents.get(t.path)).bucket, '');
  await assert.rejects(m.data.setBucket(t, 'x')); await assert.rejects(m.data.setImportance(t, 101));
});

test('map notes file keeps placements and aliases, dropping unsafe entries', async () => {
  const m = mockVault();
  let stored = JSON.stringify({ nodes: [], placements: { '待办/生活/a.md': 'n1', '../x.md': 'n2' }, aliases: { root: '  总表 ', 'domain:blux': 'B', bad: 'x' } });
  m.app.vault.adapter = { exists: async () => true, read: async () => stored, write: async (p, body) => { stored = body; } };
  assert.deepEqual(await m.data.loadNotes(), []);
  assert.equal(m.data.mapHasCollapsed, false);
  assert.equal(m.data.mapHasDoneRetention, false);
  assert.deepEqual(m.data.mapMeta, { placements: { '待办/生活/a.md': 'n1' }, aliases: { root: '总表', 'domain:blux': 'B' }, labels: [], domains: [], categoryDomains: {}, order: {}, removedCategories: [], removedDomains: [], collapsed: [], doneRetention: { scopes: {}, doneAt: {} } });
  m.data.mapMeta.aliases['category:生活/签证'] = '签证';
  m.data.mapMeta.aliases['root:yelab'] = 'YeLab';
  m.data.mapMeta.collapsed = ['domain:blux', 'note:n1', 'domain:blux', ''];
  m.data.mapMeta.doneRetention = { scopes: { snc: { mode: 'manual', days: 7, cutoff: '', resetAt: 1700000000000, hidden: ['SnC/待办/a.md'] }, yelab: { mode: 'days', days: 14, cutoff: '', resetAt: 0, hidden: [] }, zenglab: { mode: 'manual', days: 7, cutoff: '', resetAt: 1700000000500, hidden: [] } }, doneAt: { 'SnC/待办/a.md': 1700000001000 } };
  await m.data.saveNotes([]);
  assert.equal(m.data.mapHasCollapsed, true);
  assert.equal(m.data.mapHasDoneRetention, true);
  assert.deepEqual(JSON.parse(stored).aliases, { root: '总表', 'domain:blux': 'B', 'category:生活/签证': '签证', 'root:yelab': 'YeLab' });
  assert.deepEqual(JSON.parse(stored).placements, { '待办/生活/a.md': 'n1' });
  assert.deepEqual(JSON.parse(stored).collapsed, ['domain:blux', 'note:n1']);
  assert.deepEqual(JSON.parse(stored).doneRetention.scopes.snc, { mode: 'manual', days: 7, cutoff: '', resetAt: 1700000000000, hidden: ['SnC/待办/a.md'] });
  assert.deepEqual(JSON.parse(stored).doneRetention.scopes.yelab, { mode: 'days', days: 14, cutoff: '', resetAt: 0, hidden: [] });
  assert.deepEqual(JSON.parse(stored).doneRetention.scopes.zenglab, { mode: 'manual', days: 7, cutoff: '', resetAt: 1700000000500, hidden: [] });
  // Second independent TodoData (simulating iPad) reloads the same vault JSON
  const m2 = mockVault();
  m2.app.vault.adapter = { exists: async () => true, read: async () => stored, write: async () => {} };
  await m2.data.loadNotes();
  assert.equal(m2.data.mapHasCollapsed, true);
  assert.equal(m2.data.mapHasDoneRetention, true);
  assert.deepEqual(m2.data.mapMeta.collapsed, ['domain:blux', 'note:n1']);
  assert.equal(m2.data.mapMeta.doneRetention.scopes.snc.resetAt, 1700000000000);
});

test('deleteCategory only trashes an empty folder', async () => {
  const m = mockVault({}, ['待办/空']);
  await m.data.deleteCategory('空');
  assert.equal(m.trashed.length, 1);
  m.app.vault.getAbstractFileByPath = () => ({ path: '待办/满', children: [{}] });
  await assert.rejects(m.data.deleteCategory('满'), /还有文件/);
});

test('manual urgency overrides the deadline position and can be cleared without touching due', async () => {
  assert.equal(urgencyOf({ due: '', urgency: 70 }, '2026-11-19'), 0.7);
  const m = mockVault({ '待办/生活/a.md': '---\ndue: 2026-12-30\n---\n# A\n' }); const t = { path: '待办/生活/a.md' };
  await m.data.setMatrix(t, { importance: 40, urgency: 66 });
  let p = parseTodo(t.path, m.contents.get(t.path)); assert.equal(p.urgency, 66); assert.equal(p.importance, 40); assert.equal(p.due, '2026-12-30');
  await m.data.setMatrix(t, { urgency: '' }); p = parseTodo(t.path, m.contents.get(t.path));
  assert.equal(p.urgency, null); assert.equal(p.importance, 40);
  await assert.rejects(m.data.setMatrix(t, { urgency: 120 }));
});

test('color labels are validated in the map file and cards store a label id', async () => {
  const m = mockVault({ '待办/生活/a.md': '---\nstatus: todo\n---\n# A\n' });
  let stored = JSON.stringify({ nodes: [], labels: [{ id: 'l1', name: ' 论文 ', color: '#D9534F' }, { id: 'l1', name: 'dup', color: '#000000' }, { id: 'bad id', name: 'x', color: '#111111' }, { id: 'l2', name: '颜色坏', color: 'red' }] });
  m.app.vault.adapter = { exists: async () => true, read: async () => stored, write: async (p, body) => { stored = body; } };
  await m.data.loadNotes();
  assert.deepEqual(m.data.mapMeta.labels, [{ id: 'l1', name: '论文', color: '#d9534f' }]);
  await m.data.setLabel({ path: '待办/生活/a.md' }, 'l1');
  assert.equal(parseTodo('待办/生活/a.md', m.contents.get('待办/生活/a.md')).label, 'l1');
  await assert.rejects(m.data.setLabel({ path: '待办/生活/a.md' }, 'no spaces'));
});

test('custom domains claim categories by prefix before built-in rules and reject clashes', async () => {
  const custom = [{ id: 'health', prefixes: ['生活/健康'] }];
  assert.equal(domainOf('生活/健康', custom), 'health');
  assert.equal(domainOf('生活/健康/体检', custom), 'health');
  assert.equal(domainOf('生活/健康饮食', custom), 'life');
  assert.equal(domainOf('生活/签证', custom), 'life');
  const m = mockVault(); let stored = JSON.stringify({ nodes: [], domains: [{ id: 'health', name: ' 健康 ', prefixes: ['生活/健康', '../x'], proposed: true }, { id: 'blux', name: '撞名' }, { id: 'Bad', name: 'x' }] });
  m.app.vault.adapter = { exists: async () => true, read: async () => stored, write: async (p, b) => { stored = b; } };
  await m.data.loadNotes();
  assert.deepEqual(m.data.mapMeta.domains, [{ id: 'health', name: '健康', prefixes: ['生活/健康'], color: '', proposed: true }]);
});

test('SnC cards load as SnC/<分类> under research, keep bare categories on disk, and stay inside SnC', async () => {
  const card = '---\ntype: todo\nstatus: doing\ncategory: "课题与任务"\noutput: "产出/课题与任务/猴"\n---\n# 猴\n';
  const m = mockVault({ 'SnC/待办/课题与任务/猴.md': card, 'SnC/待办/行政/删掉.md': '---\nstatus: delete\ncategory: 行政\n---\n# 删掉\n', '待办/生活/a.md': '# a\n', 'SnC/SnC.md': '# not a card\n' }, ['SnC/待办/课题与任务', 'SnC/待办/行政', '待办/生活']);
  const list = await m.data.list();
  assert.deepEqual(list.map(t => t.path).sort(), ['SnC/待办/行政/删掉.md', 'SnC/待办/课题与任务/猴.md', '待办/生活/a.md']);
  const monkey = list.find(t => t.title === '猴');
  assert.equal(monkey.category, 'SnC/课题与任务'); assert.equal(monkey.domain, 'research'); assert.equal(monkey.output, 'SnC/产出/课题与任务/猴');
  assert.equal(list.find(t => t.title === '删掉').status, 'archived');
  assert.ok(m.data.categories(list).includes('SnC/行政'));
  await m.data.setImportance(monkey, 70);
  assert.match(m.contents.get('SnC/待办/课题与任务/猴.md'), /importance: 70/);
  const moved = await m.data.move(monkey, { category: 'SnC/行政', orderedPaths: ['SnC/待办/行政/删掉.md', monkey.path] });
  assert.equal(moved.path, 'SnC/待办/行政/猴.md');
  assert.match(m.contents.get('SnC/待办/行政/猴.md'), /category: "?行政"?\n/);
  await assert.rejects(m.data.move(moved, { category: '生活', orderedPaths: ['待办/生活/a.md', moved.path] }), /SnC/);
  const created = await m.data.create({ title: '新卡', category: 'SnC/行政' });
  assert.equal(created.path, 'SnC/待办/行政/新卡.md');
  const fresh = m.contents.get('SnC/待办/行政/新卡.md');
  assert.match(fresh, /category: "?行政"?\n/); assert.match(fresh, /output: "?产出\/行政\/新卡"?/);
});

test('timeline milestones interleave ordered undated stages without faking due dates', async () => {
  const { buildTimelineEntries, parseTodo } = require('./todos.js');
  const m = mockVault({
    '待办/PhD-开题与选题/开题.md': '---\ntype: todo\nstatus: todo\nwindow: "2027-11 ~ 2028-02"\nstage_order: 30\n---\n# 博士开题\n',
    '待办/PhD-开题与选题/中期.md': '---\ntype: todo\nstatus: todo\nwindow: "开题后 · 日期待定"\nstage_order: 40\n---\n# 中期考核\n',
    '待办/PhD毕业后/毕业.md': '---\ntype: todo\nstatus: todo\nwindow: "2031-06"\nstage_order: 60\n---\n# 博士毕业\n',
    '待办/PhD-轮转-3-Zeng/卡.md': '---\ntype: todo\nstatus: waiting\ndue: 2027-01-11\n---\n# 第三轮轮转卡\n',
    '待办/生活/杂项.md': '---\ntype: todo\nstatus: todo\nbucket: fun\n---\n# 随缘杂项\n'
  }, ['待办/PhD-开题与选题', '待办/PhD毕业后', '待办/PhD-轮转-3-Zeng', '待办/生活']);
  const list = await m.data.list();
  const { entries, datedCount, milestoneCount, undated } = buildTimelineEntries(list);
  assert.equal(datedCount, 1);
  assert.equal(milestoneCount, 3);
  assert.deepEqual(entries.map(e => e.todo.title), ['第三轮轮转卡', '博士开题', '中期考核', '博士毕业']);
  assert.equal(entries[1].todo.due, '');
  assert.equal(entries[2].isSequence, true);
  assert.deepEqual(undated.map(t => t.title), ['随缘杂项']);

  const parsed = parseTodo('待办/PhD-开题与选题/开题.md', m.contents.get('待办/PhD-开题与选题/开题.md'));
  await m.data.setTimeline(parsed, { window: '2027-12', stageOrder: 35 });
  const updated = parseTodo('待办/PhD-开题与选题/开题.md', m.contents.get('待办/PhD-开题与选题/开题.md'));
  assert.equal(updated.window, '2027-12');
  assert.equal(updated.stageOrder, 35);
  assert.equal(updated.due, '');
});

test('BluxOb cards load as first-class todos, support full frontmatter & H1 write-back, create canonical tasks, and reject symlinks or deletes', async () => {
  const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'bluxob-fixture-'));
  const { TodoData, bluxVaultFromRegistry, bluxHref, readBluxTasks } = require('./todos.js');
  try {
    const relA = '项目/Witness Engine/任务/机械鼠 - Deck 745/机械鼠 - Deck 745.md';
    const folderA = path.join(root, '项目/Witness Engine/任务/机械鼠 - Deck 745');
    await fs.mkdir(path.join(folderA, '产出'), { recursive: true });
    await fs.writeFile(path.join(root, relA), '# 机械鼠关键点\n\n卡片：本地任务\n\n## 当前进度\n正文必须完整保留。\n');
    await fs.writeFile(path.join(folderA, '产出', 'notes.md'), '# 无关产出\n');
    await fs.symlink(folderA, path.join(root, '项目/Witness Engine/任务/Symlink'), process.platform === 'win32' ? 'junction' : undefined);

    const relB = '项目/待归类/任务/Stanford 演示准备/Stanford 演示准备.md';
    await fs.mkdir(path.join(root, '项目/待归类/任务/Stanford 演示准备'), { recursive: true });
    await fs.writeFile(path.join(root, relB), '---\ntype: todo\nstatus: todo\ncategory: "待归类"\nsummary: "计时演练"\ndue: 2026-11-16\ncode: "B11"\n---\n# Stanford 演示准备\n\n原始正文。\n');

    // Read check: ignores 产出/ and symlinks, parses full metadata and body.
    const rawRead = await readBluxTasks(root, fs, path);
    assert.equal(rawRead.available, true);
    assert.equal(rawRead.tasks.length, 2);
    const taskA = rawRead.tasks.find(t => t.bluxRel === relA);
    const taskB = rawRead.tasks.find(t => t.bluxRel === relB);
    assert.equal(taskA.title, '机械鼠关键点');
    assert.equal(taskA.category, 'BluxOb/Witness Engine');
    assert.equal(taskA.domain, 'blux');
    assert.equal(taskA.href, bluxHref(relA));
    assert.ok(taskA.detail.includes('正文必须完整保留'));
    assert.equal(taskB.due, '2026-11-16');
    assert.equal(taskB.code, 'B11');
    assert.equal(taskB.summary, '计时演练');
    assert.throws(() => bluxHref('../bad.md'));
    const registryRoot = path.join(root, 'BluxOb');
    assert.equal(bluxVaultFromRegistry({ vaults: { root: { path: registryRoot } } }, path), registryRoot);

    // Unified TodoData with bluxRoot merges local + BluxOb and writes back safely.
    const m = mockVault({
      '待办/课程/本地卡.md': '---\ntype: todo\nstatus: todo\n---\n# 本地卡\n'
    }, ['待办/课程']);
    const data = new TodoData(m.app, { bluxRoot: root });
    const all = await data.list();
    assert.equal(all.length, 3);
    const cardA = all.find(t => t.path === 'bluxob:' + relA);

    await data.setMatrix(cardA, { importance: 88, urgency: 72 });
    await data.setLabel(cardA, 'red');
    await data.setDue(cardA, '2026-12-01');
    await data.setBucket(cardA, 'must');
    await data.setTimeline(cardA, { window: '2026-12', stageOrder: 15 });
    await data.setStatus(cardA, 'doing');
    const renamedPath = await data.rename(cardA, '机械鼠关键点 v2');
    assert.equal(renamedPath, cardA.path, 'BluxOb rename keeps filename and Deck binding intact');

    // Re-read from disk to confirm every edit persisted without losing body.
    const reloaded = (await data.list()).find(t => t.path === cardA.path);
    assert.equal(reloaded.title, '机械鼠关键点 v2');
    assert.equal(reloaded.status, 'doing');
    assert.equal(reloaded.due, '2026-12-01');
    assert.equal(reloaded.window, '2026-12');
    assert.equal(reloaded.stageOrder, 15);
    assert.equal(reloaded.bucket, 'must');
    assert.equal(reloaded.importance, 88);
    assert.equal(reloaded.urgency, 72);
    assert.equal(reloaded.label, 'red');
    assert.ok(reloaded.detail.includes('正文必须完整保留'));

    // Map placements preserve bluxob: paths in 导图节点.json.
    let storedNotes = '';
    m.app.vault.adapter = { exists: async () => Boolean(storedNotes), read: async () => storedNotes, write: async (_p, body) => { storedNotes = body; } };
    data.mapMeta = { placements: { [cardA.path]: 'n1' }, aliases: {}, labels: [], domains: [], categoryDomains: { 'BluxOb/Witness Engine': 'research' }, order: {}, removedCategories: [], removedDomains: [] };
    await data.saveNotes([{ id: 'n1', text: '挂点', parent: { kind: 'domain', key: 'blux' } }]);
    await data.loadNotes();
    assert.equal(data.mapMeta.placements[cardA.path], 'n1');
    assert.equal(data.mapMeta.categoryDomains['BluxOb/Witness Engine'], 'research');

    // Creating under BluxOb/<项目> writes canonical project task folder in BluxOb, never Dr.Shi.
    const created = await data.create({ title: '新采集脚本', category: 'BluxOb/Witness Engine', summary: '实测采集', due: '2026-12-10', detail: '详细步骤' });
    assert.equal(created.path, 'bluxob:项目/Witness Engine/任务/新采集脚本/新采集脚本.md');
    const createdRaw = await fs.readFile(path.join(root, '项目/Witness Engine/任务/新采集脚本/新采集脚本.md'), 'utf8');
    assert.ok(createdRaw.includes('# 新采集脚本'));
    assert.ok(createdRaw.includes('due: 2026-12-10'));
    assert.ok(!m.contents.has('待办/BluxOb/Witness Engine/新采集脚本.md'));

    // Guardrails: no file delete, no cross-vault move, no symlink write.
    await assert.rejects(data.delete(cardA), /归档/);
    await assert.rejects(data.move(cardA, { category: '课程', orderedPaths: [cardA.path] }), /BluxOb/);
    await assert.rejects(data.setStatus({ path: 'bluxob:项目/Witness Engine/任务/Symlink/机械鼠 - Deck 745.md' }, 'done'), /软链接/);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('syncExternalRename updates H1 heading and migrates 导图节点.json paths when note is renamed in Obsidian', async () => {
  const oldPath = '待办/wqy/硬卧12-01 14 11到深圳站.md';
  const newPath = '待办/wqy/12-01 14_11深圳站.md';
  const childPath = '待办/wqy/顺路买水.md';
  const m = mockVault({
    [newPath]: '---\ntype: todo\nstatus: todo\ncategory: "wqy"\nupdated: 2026-11-22\n---\n# 硬卧12-01 14 11到深圳站\n\n接人详情\n'
  });
  let mapRaw = JSON.stringify({
    nodes: [{ id: 'n1', text: '提醒买水', parent: { kind: 'task', key: oldPath } }],
    placements: { [oldPath]: 'domain:life', [childPath]: 'task:' + oldPath },
    order: { 'category:wqy': ['task:' + oldPath], ['task:' + oldPath]: ['note:n1'] },
    collapsed: ['task:' + oldPath],
    doneRetention: { scopes: { all: { mode: 'days', days: 7, cutoff: '', resetAt: 0, hidden: [oldPath] } }, doneAt: { [oldPath]: 1700000000000 } }
  });
  m.app.vault.adapter = { exists: async () => true, read: async () => mapRaw, write: async (_p, body) => { mapRaw = body; } };

  const file = m.app.vault.getAbstractFileByPath(newPath);
  const changed = await m.data.syncExternalRename(file, oldPath);
  assert.equal(changed, true);

  // H1 synced to new filename while body is preserved
  const parsed = parseTodo(newPath, m.contents.get(newPath));
  assert.equal(parsed.title, '12-01 14_11深圳站');
  assert.ok(parsed.detail.includes('接人详情'));

  // All 导图节点.json references migrated to newPath
  const savedMap = JSON.parse(mapRaw);
  assert.equal(savedMap.placements[newPath], 'domain:life');
  assert.equal(savedMap.placements[oldPath], undefined);
  assert.equal(savedMap.placements[childPath], 'task:' + newPath);
  assert.equal(savedMap.nodes[0].parent.key, newPath);
  assert.deepEqual(savedMap.order['category:wqy'], ['task:' + newPath]);
  assert.deepEqual(savedMap.order['task:' + newPath], ['note:n1']);
  assert.deepEqual(savedMap.collapsed, ['task:' + newPath]);
  assert.equal(savedMap.doneRetention.doneAt[newPath], 1700000000000);
  assert.deepEqual(savedMap.doneRetention.scopes.all.hidden, [newPath]);

  // Moving between folders with the SAME basename preserves custom H1 spacing
  const movedPath = '待办/生活/12-01 14_11深圳站.md';
  m.contents.set(movedPath, '---\ntype: todo\n---\n# 12-01 14_11 深圳站\n');
  const movedFile = { path: movedPath, basename: '12-01 14_11深圳站', extension: 'md' };
  await m.data.syncExternalRename(movedFile, newPath);
  assert.equal(parseTodo(movedPath, m.contents.get(movedPath)).title, '12-01 14_11 深圳站');

  // Even without rename event (e.g., renamed on iPad/Finder/before plugin reload), parseTodo detects stale H1 matching original output and uses renamed filename
  const stale = parseTodo(
    '待办/Default/成立“畴明(宁波)科技有限公司”.md',
    '---\ntype: todo\noutput: "Agent/2-Agent生成/Default/成立WFOE(外商独资企业)Blux全资子公司“宁波畴明科技有限公司”"\n---\n# 成立WFOE(外商独资企业)Blux全资子公司“宁波畴明科技有限公司”\n\n正文\n'
  );
  assert.equal(stale.title, '成立“畴明(宁波)科技有限公司”');
  // Punctuation/space H1 variants with the same skeleton still preserve the richer H1 display
  const spaced = parseTodo('待办/PhD/在皮层flatmap上重画轴突.md', '---\ntype: todo\noutput: "Agent/2-Agent生成/PhD/在皮层flatmap上重画轴突"\n---\n# 在皮层 flatmap 上重画轴突\n');
  assert.equal(spaced.title, '在皮层 flatmap 上重画轴突');
});

test('saveNotes and loadNotes preserve done: true on checked mindmap text nodes while omitting false/unset done', async () => {
  const m = mockVault({});
  let raw = '';
  m.app.vault.adapter = { exists: async () => Boolean(raw), read: async () => raw, write: async (_p, body) => { raw = body; } };
  await m.data.saveNotes([
    { id: 'n1', text: '架构确认', parent: { kind: 'category', key: 'Blux' }, done: true },
    { id: 'n2', text: '未完成节点', parent: { kind: 'note', key: 'n1' }, done: false }
  ]);
  const parsedJson = JSON.parse(raw);
  assert.equal(parsedJson.nodes[0].done, true);
  assert.equal('done' in parsedJson.nodes[1], false);
  const loaded = await m.data.loadNotes();
  assert.equal(loaded[0].done, true);
  assert.equal('done' in loaded[1], false);
});

test('loadNotes does not clobber newer saveNotes mapMeta during concurrent read or corrupt JSON', async () => {
  const m = mockVault({});
  let disk = JSON.stringify({
    nodes: [{ id: 'nWeekly', text: '周会', parent: { kind: 'domain', key: 'blux' } }],
    placements: {}
  });
  let releaseRead;
  let blockNextRead = false;
  m.app.vault.adapter = {
    exists: async () => true,
    read: async () => {
      if (blockNextRead) {
        blockNextRead = false;
        const snapshot = disk;
        await new Promise(resolve => { releaseRead = resolve; });
        return snapshot;
      }
      return disk;
    },
    write: async (_p, body) => { disk = body; }
  };

  await m.data.loadNotes();
  blockNextRead = true;
  const staleLoad = m.data.loadNotes();
  await new Promise(resolve => setImmediate(resolve));

  // While staleLoad is mid-read, saveNotes writes a new placement.
  m.data.mapMeta.placements['待办/Blux/2026-12-09 Blux周会汇报.md'] = 'nWeekly';
  await m.data.saveNotes([{ id: 'nWeekly', text: '周会', parent: { kind: 'domain', key: 'blux' } }]);

  // Stale read completes after saveNotes: it must not overwrite the newer placement.
  releaseRead();
  await staleLoad;
  assert.equal(m.data.mapMeta.placements['待办/Blux/2026-12-09 Blux周会汇报.md'], 'nWeekly');

  // Corrupt JSON read returns null without wiping existing in-memory mapMeta.
  disk = '{corrupt';
  assert.equal(await m.data.loadNotes(), null);
  assert.equal(m.data.mapMeta.placements['待办/Blux/2026-12-09 Blux周会汇报.md'], 'nWeekly');
});

test('validCanvasPath, setCanvas, and ensureCanvas manage Excalidraw/待办 templates and POSIX frontmatter bindings', async () => {
  const { validCanvasPath, EXCALIDRAW_TODO_ROOT, BLANK_EXCALIDRAW_TEMPLATE } = require('./todos.js');
  assert.equal(validCanvasPath('Excalidraw/待办/任务一.excalidraw.md'), 'Excalidraw/待办/任务一.excalidraw.md');
  assert.equal(validCanvasPath('待办/生活/误放.excalidraw.md'), '');
  assert.equal(validCanvasPath('C:\\Users\\szy\\Excalidraw\\a.excalidraw.md'), '');
  assert.equal(validCanvasPath('/Users/szy/Excalidraw/a.excalidraw.md'), '');
  assert.equal(validCanvasPath('Excalidraw/../待办/a.excalidraw.md'), '');
  assert.equal(validCanvasPath('Excalidraw/待办/普通笔记.md'), '');

  const cardPath = '待办/PhD/思考实验设计.md';
  const card2Path = '待办/生活/思考实验设计.md';
  const m = mockVault({
    [cardPath]: '---\ntype: todo\nstatus: todo\ncategory: "PhD"\n---\n# 思考实验设计\n\n实验细节必须保留。\n',
    [card2Path]: '---\ntype: todo\nstatus: todo\ncategory: "生活"\n---\n# 思考实验设计\n\n另一张同名卡。\n'
  });

  const list = await m.data.list();
  const card1 = list.find(t => t.path === cardPath);
  const card2 = list.find(t => t.path === card2Path);
  assert.equal(card1.canvas, '');

  // First ensureCanvas creates blank .excalidraw.md under Excalidraw/待办/ and writes frontmatter.
  const first = await m.data.ensureCanvas(card1);
  assert.equal(first.created, true);
  assert.equal(first.updatedCard, true);
  assert.equal(first.path, `${EXCALIDRAW_TODO_ROOT}/思考实验设计.excalidraw.md`);
  assert.equal(m.contents.get(first.path), BLANK_EXCALIDRAW_TEMPLATE);
  assert.ok(m.contents.get(first.path).includes('excalidraw-plugin: parsed'));
  assert.ok(m.contents.get(first.path).includes('## Drawing'));
  const reloaded1 = parseTodo(cardPath, m.contents.get(cardPath));
  assert.equal(reloaded1.canvas, first.path);
  assert.ok(reloaded1.detail.includes('实验细节必须保留。'));

  // Second call on already-bound existing canvas does not overwrite custom drawing content.
  m.contents.set(first.path, m.contents.get(first.path) + '\n# custom');
  const second = await m.data.ensureCanvas(reloaded1);
  assert.equal(second.created, false);
  assert.equal(second.updatedCard, false);
  assert.ok(m.contents.get(first.path).endsWith('# custom'));

  // Different card with same title gets a non-colliding filename.
  const third = await m.data.ensureCanvas(card2);
  assert.equal(third.created, true);
  assert.equal(third.path, `${EXCALIDRAW_TODO_ROOT}/思考实验设计 2.excalidraw.md`);

  // Deleting canvas file on disk and calling ensureCanvas recreates at bound path.
  await m.app.vault.trash({ path: first.path });
  const recreated = await m.data.ensureCanvas(reloaded1);
  assert.equal(recreated.created, true);
  assert.equal(recreated.updatedCard, false);
  assert.equal(recreated.path, first.path);

  await assert.rejects(m.data.setCanvas(card1, '待办/PhD/illegal.excalidraw.md'), /Excalidraw/);
});
