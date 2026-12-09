'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  ResourceData,
  RESOURCE_MAP_PATH,
  RESOURCE_MANUAL_DIR,
  DEFAULT_GROUPS,
  safeVaultPath,
  sanitizeManualName,
  cleanResourceMap
} = require('./resources.js');

function makeVault(initial = {}) {
  const files = new Map();
  const folders = new Set();
  for (const [p, content] of Object.entries(initial)) {
    files.set(p, { path: p, basename: p.split('/').pop().replace(/\.md$/i, ''), extension: p.split('.').pop(), stat: { mtime: 1000 }, content });
    const parts = p.split('/').slice(0, -1);
    let cur = '';
    for (const seg of parts) { cur += (cur ? '/' : '') + seg; folders.add(cur); }
  }
  const vault = {
    getAbstractFileByPath(p) {
      if (files.has(p)) return files.get(p);
      if (folders.has(p)) return { path: p, children: [] };
      return null;
    },
    getMarkdownFiles() {
      return [...files.values()].filter(f => f.extension === 'md');
    },
    async read(file) { return files.get(file.path).content; },
    async modify(file, content) { files.get(file.path).content = content; },
    async createFolder(p) { folders.add(p); },
    async create(p, content) {
      const f = { path: p, basename: p.split('/').pop().replace(/\.md$/i, ''), extension: p.split('.').pop(), stat: { mtime: Date.now() }, content };
      files.set(p, f);
      return f;
    }
  };
  return { app: { vault }, files, folders };
}

test('load rejects missing or corrupt map file and reads valid map cleanly', async () => {
  const { app, files } = makeVault();
  const data = new ResourceData(app);
  await assert.rejects(() => data.load(), /找不到资源导图文件/);

  await data.save({ root: '资源 OS', groups: DEFAULT_GROUPS, nodes: [], order: {}, collapsed: [] }, { force: true });
  assert.ok(files.has(RESOURCE_MAP_PATH));
  const initial = await data.load();
  assert.equal(initial.root, '资源 OS');
  assert.ok(initial.groups.length >= 4);
  assert.deepEqual(initial.nodes, []);

  files.get(RESOURCE_MAP_PATH).content = '{broken json';
  await assert.rejects(() => data.load(), /JSON 格式损坏/);
});

test('safeVaultPath and cleanResourceMap reject secrets, traversal, cycles and dangling parents', () => {
  assert.equal(safeVaultPath('Agent/3-协作/Ye/README.md'), true);
  assert.equal(safeVaultPath('密钥/token.md'), false);
  assert.equal(safeVaultPath('../escape.md'), false);
  assert.equal(safeVaultPath('.obsidian/config.md'), false);
  assert.equal(safeVaultPath('notes/plain.txt'), false);

  const cleaned = cleanResourceMap({
    root: '  我的资源  ',
    groups: [
      { id: 'device', name: '算力', color: '#4e8f73' },
      { id: 'bad id!', name: '非法', color: '#111111' }
    ],
    nodes: [
      { id: 'n1', text: 'Ye-5070Ti', parent: { kind: 'group', key: 'device' }, manual: 'Agent/3-协作/Ye/README.md' },
      { id: 'n2', text: '泄露尝试', parent: { kind: 'group', key: 'device' }, manual: '密钥/secret.md' },
      { id: 'cycA', text: '环A', parent: { kind: 'node', key: 'cycB' } },
      { id: 'cycB', text: '环B', parent: { kind: 'node', key: 'cycA' } },
      { id: 'orphan', text: '孤儿', parent: { kind: 'group', key: 'missing' } }
    ],
    order: { 'group:device': ['node:n2', 'node:n1', 'node:orphan'] }
  });

  assert.equal(cleaned.root, '我的资源');
  assert.equal(cleaned.groups.length, 1);
  assert.deepEqual(cleaned.nodes.map(n => n.id), ['n1', 'n2']);
  assert.equal(cleaned.nodes[0].manual, 'Agent/3-协作/Ye/README.md');
  assert.equal(cleaned.nodes[1].manual, undefined);
  assert.deepEqual(cleaned.order['group:device'], ['node:n2', 'node:n1']);
});

test('bindManual and unbindManual update bindings safely without touching manual files', async () => {
  const { app, files } = makeVault({
    [RESOURCE_MAP_PATH]: JSON.stringify({ root: '资源 OS', groups: DEFAULT_GROUPS, nodes: [] }),
    'Agent/3-协作/Ye/README.md': '# Ye 手册',
    '密钥/api.md': 'secret'
  });
  const data = new ResourceData(app);
  const state = await data.load();
  const node = { id: 'r1', text: 'Ye-5070Ti', parent: { kind: 'group', key: 'device' } };
  state.nodes.push(node);
  await data.save(state);

  await assert.rejects(() => data.bindManual(node, '密钥/api.md', state), /受保护目录/);
  await assert.rejects(() => data.bindManual(node, '4-Resources/手册/不存在.md', state), /未找到/);

  await data.bindManual(node, 'Agent/3-协作/Ye/README.md', state);
  const reloaded = await data.load();
  assert.equal(reloaded.nodes[0].manual, 'Agent/3-协作/Ye/README.md');

  await data.unbindManual(reloaded.nodes[0], reloaded);
  const afterUnbind = await data.load();
  assert.equal(afterUnbind.nodes[0].manual, undefined);
  assert.equal(files.get('Agent/3-协作/Ye/README.md').content, '# Ye 手册');
});

test('createManual builds sanitized non-colliding calling manual and binds node', async () => {
  const { app, files } = makeVault({
    [RESOURCE_MAP_PATH]: JSON.stringify({ root: '资源 OS', groups: DEFAULT_GROUPS, nodes: [] }),
    [RESOURCE_MANUAL_DIR + '/Model 3.md']: '# 已有旧手册'
  });
  const data = new ResourceData(app);
  const state = await data.load();
  const n1 = { id: 'r1', text: 'Model 3', parent: { kind: 'group', key: 'toolkit' } };
  const n2 = { id: 'r2', text: 'GPU: A/B*Test', parent: { kind: 'group', key: 'device' } };
  state.nodes.push(n1, n2);
  await data.save(state);

  const res1 = await data.createManual(n1, state, { date: '2026-11-22' });
  assert.equal(res1.path, RESOURCE_MANUAL_DIR + '/Model 3-2.md');
  assert.equal(files.get(RESOURCE_MANUAL_DIR + '/Model 3.md').content, '# 已有旧手册');
  assert.match(files.get(res1.path).content, /## 怎么调用 \/ 入口/);
  assert.equal(n1.manual, res1.path);

  const res2 = await data.createManual(n2, state, { date: '2026-11-22' });
  assert.equal(sanitizeManualName('GPU: A/B*Test'), 'GPU- A-B-Test');
  assert.equal(res2.path, RESOURCE_MANUAL_DIR + '/GPU- A-B-Test.md');
});

test('candidateManuals prioritizes manuals and technical docs and excludes secrets', () => {
  const { app } = makeVault({
    '日志/2026/11/2026-11-22.md': '',
    '4-Resources/手册/Magpie.md': '',
    'Agent/3-协作/Ye/README.md': '',
    '密钥/tokens.md': ''
  });
  const data = new ResourceData(app);
  const list = data.candidateManuals();
  assert.equal(list.some(item => item.path.startsWith('密钥/')), false);
  assert.equal(list[0].path, '4-Resources/手册/Magpie.md');
  assert.equal(list[1].path, 'Agent/3-协作/Ye/README.md');
});

test('ResourceData persists valid collapsed keys in 资源导图.json and drops stale ones', async () => {
  const { app } = makeVault({
    [RESOURCE_MAP_PATH]: JSON.stringify({ root: '资源 OS', groups: DEFAULT_GROUPS, nodes: [] })
  });
  const data = new ResourceData(app);
  const initial = await data.load();
  assert.equal(data.hasCollapsed, false);
  initial.nodes.push({ id: 'n1', text: 'Ye', parent: { kind: 'group', key: 'device' } });
  initial.collapsed = ['group:device', 'node:n1', 'node:deleted', 'group:missing', 'node:n1'];
  await data.save(initial);
  assert.equal(data.hasCollapsed, true);

  const device2 = new ResourceData(app);
  const reloaded = await device2.load();
  assert.equal(device2.hasCollapsed, true);
  assert.deepEqual(reloaded.collapsed, ['group:device', 'node:n1']);
});
