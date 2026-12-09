'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const safety = require('./safety.js');
const { TodoData } = require('./todos.js');
const { ResourceData, RESOURCE_MAP_PATH } = require('./resources.js');
const { IdeaData, IDEA_NODES_PATH, IDEA_MAP_PATH } = require('./ideas.js');
const { KnowledgeGraphData, KGRAPH_PATH } = require('./knowledge-graph.js');

function makeTempVault() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drshi-safety-vault-'));
  const snapDir = fs.mkdtempSync(path.join(os.tmpdir(), 'drshi-safety-snaps-'));
  const extDir = fs.mkdtempSync(path.join(os.tmpdir(), 'drshi-safety-ext-'));

  const writeRel = (rel, content) => {
    const full = path.join(dir, ...rel.split('/'));
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf8');
  };
  const readRel = rel => fs.readFileSync(path.join(dir, ...rel.split('/')), 'utf8');
  const existsRel = rel => fs.existsSync(path.join(dir, ...rel.split('/')));

  const adapter = {
    basePath: dir,
    async exists(p) { return existsRel(p); },
    async read(p) { return readRel(p); },
    async write(p, body) { writeRel(p, body); },
    async rename(a, b) { fs.renameSync(path.join(dir, ...a.split('/')), path.join(dir, ...b.split('/'))); },
    async remove(p) { const f = path.join(dir, ...p.split('/')); if (fs.existsSync(f)) fs.unlinkSync(f); }
  };

  const vault = {
    configDir: '.obsidian',
    adapter,
    getAbstractFileByPath(p) {
      if (!existsRel(p)) return null;
      const full = path.join(dir, ...p.split('/'));
      const stat = fs.statSync(full);
      if (stat.isDirectory()) return { path: p, children: [] };
      const ext = p.includes('.') ? p.split('.').pop() : '';
      return { path: p, extension: ext, basename: path.basename(p, ext ? '.' + ext : ''), stat: { mtime: stat.mtimeMs, size: stat.size } };
    },
    getMarkdownFiles() { return []; },
    async read(file) { return readRel(file.path); },
    async modify(file, content) { writeRel(file.path, content); },
    async create(p, content) { writeRel(p, content); return vault.getAbstractFileByPath(p); },
    async createFolder(p) { fs.mkdirSync(path.join(dir, ...p.split('/')), { recursive: true }); }
  };

  const cleanup = () => {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(snapDir, { recursive: true, force: true });
    fs.rmSync(extDir, { recursive: true, force: true });
  };

  return { app: { vault }, dir, snapDir, extDir, writeRel, readRel, existsRel, cleanup };
}

test('1. missing or corrupt JSON never returns empty defaults and blocks writes across all 4 stores', async () => {
  const env = makeTempVault();
  try {
    const todos = new TodoData(env.app, { includeBlux: false });
    assert.equal(await todos.loadNotes(), null, 'missing 导图节点.json must return null, not []');
    await assert.rejects(() => todos.saveNotes([], { snapshotDir: env.snapDir }), /上次读取失败/);

    const resources = new ResourceData(env.app);
    await assert.rejects(() => resources.load(), /找不到资源导图文件/);
    await assert.rejects(() => resources.save({ nodes: [] }, { snapshotDir: env.snapDir }), /上次读取失败/);

    const ideas = new IdeaData(env.app);
    await assert.rejects(() => ideas.load(), /找不到选题库知识节点文件/);
    await assert.rejects(() => ideas.saveKnowledgeNodes({ nodes: [] }, { snapshotDir: env.snapDir }), /上次读取失败/);

    env.writeRel(IDEA_NODES_PATH, JSON.stringify({ version: '1', nodes: [{ id: 'K0', parent: null, title: '根' }] }));
    await assert.rejects(() => ideas.load(), /找不到选题库导图节点文件/);
    await assert.rejects(() => ideas.saveMapMeta({ notes: [] }, { snapshotDir: env.snapDir }), /上次读取失败/);

    env.writeRel(IDEA_MAP_PATH, '{broken');
    await assert.rejects(() => ideas.load(), /选题库导图节点 JSON 格式损坏/);

    const kg = new KnowledgeGraphData(env.app);
    await assert.rejects(() => kg.load(), /找不到知识图谱文件/);
    await assert.rejects(() => kg.save({ domains: [], nodes: [], edges: [] }, { snapshotDir: env.snapDir }), /上次读取失败/);
  } finally {
    env.cleanup();
  }
});

test('2. pre-write gate rejects 0-node overwrite and >50% node drop with Notice, and protects data.json <40%', async () => {
  const env = makeTempVault();
  try {
    const notices = [];
    const notify = msg => notices.push(msg);
    const makeNodes = n => Array.from({ length: n }, (_, i) => ({
      id: `n${i + 1}`, text: `节点 ${i + 1}`, parent: { kind: 'domain', key: 'blux' }
    }));

    env.writeRel('待办/导图节点.json', JSON.stringify({ nodes: makeNodes(20) }));
    const todos = new TodoData(env.app, { includeBlux: false });
    const loaded = await todos.loadNotes();
    assert.equal(loaded.length, 20);

    // Reject dropping to 0
    await assert.rejects(
      () => todos.saveNotes([], { notify, snapshotDir: env.snapDir }),
      err => err.code === 'SAFETY_GATE_REJECTED'
    );
    assert.equal(JSON.parse(env.readRel('待办/导图节点.json')).nodes.length, 20);
    assert.ok(notices.some(m => m.includes('写保护拦截') && m.includes('20')));

    // Reject dropping below 50% (9 < 10)
    await assert.rejects(
      () => todos.saveNotes(makeNodes(9), { notify, snapshotDir: env.snapDir }),
      err => err.code === 'SAFETY_GATE_REJECTED'
    );
    assert.equal(JSON.parse(env.readRel('待办/导图节点.json')).nodes.length, 20);

    // Allow >= 50% (12 >= 10) and verify snapshot captured the 20-node file
    await todos.saveNotes(makeNodes(12), { notify, snapshotDir: env.snapDir });
    assert.equal(JSON.parse(env.readRel('待办/导图节点.json')).nodes.length, 12);
    const snaps = safety.listSnapshots('todo-map', { snapshotDir: env.snapDir, externalDir: env.extDir });
    assert.equal(snaps.length, 1);
    assert.equal(snaps[0].count, 20);

    // data.json <40% gate
    const bigData = { openOnStartup: true, drafts: { a: 'x'.repeat(2000) }, todoCollapsed: ['domain:blux'] };
    env.writeRel('.obsidian/plugins/dr-shi-life/data.json', JSON.stringify(bigData, null, 2));
    const plugin = { app: env.app, manifest: { dir: '.obsidian/plugins/dr-shi-life' } };
    await assert.rejects(
      () => safety.safeSavePluginData({ plugin, data: { openOnStartup: true }, notify, snapshotDir: env.snapDir }),
      err => err.code === 'SAFETY_DATA_GATE_REJECTED'
    );
    assert.ok(notices.some(m => m.includes('data.json') && m.includes('40%')));
    assert.equal(JSON.parse(env.readRel('.obsidian/plugins/dr-shi-life/data.json')).drafts.a.length, 2000);
  } finally {
    env.cleanup();
  }
});

test('3. pre-write snapshot deduplicates identical writes and caps retention at 200 copies', () => {
  const snapDir = fs.mkdtempSync(path.join(os.tmpdir(), 'drshi-safety-cap-'));
  try {
    const first = safety.writeSnapshot('todo-map', JSON.stringify({ nodes: [{ id: '1' }] }), { snapshotDir: snapDir, maxKeep: 5 });
    const dup = safety.writeSnapshot('todo-map', JSON.stringify({ nodes: [{ id: '1' }] }), { snapshotDir: snapDir, maxKeep: 5 });
    assert.equal(dup, first, 'identical consecutive snapshot is skipped');
    for (let i = 2; i <= 8; i++) {
      safety.writeSnapshot('todo-map', JSON.stringify({ nodes: Array.from({ length: i }, (_, k) => ({ id: String(k) })) }), {
        snapshotDir: snapDir,
        maxKeep: 5,
        now: new Date(2026, 11, 9, 15, 0, i, 0)
      });
    }
    const files = fs.readdirSync(path.join(snapDir, 'todo-map')).filter(f => f.endsWith('.json'));
    assert.equal(files.length, 5);
    assert.equal(safety.MAX_SNAPSHOTS, 200);
  } finally {
    fs.rmSync(snapDir, { recursive: true, force: true });
  }
});

test('4. atomic write + read-back verification restores previous content on mismatch', async () => {
  const store = new Map();
  store.set('待办/导图节点.json', JSON.stringify({ nodes: [{ id: 'a', text: 'A', parent: { kind: 'domain', key: 'blux' } }, { id: 'b', text: 'B', parent: { kind: 'domain', key: 'blux' } }] }));
  let corruptOnce = true;
  const mockApp = {
    vault: {
      adapter: {
        async exists(p) { return store.has(p); },
        async read(p) { return store.get(p); },
        async write(p, body) {
          if (corruptOnce && p.includes('.tmp.')) {
            corruptOnce = false;
            store.set(p, JSON.stringify({ nodes: [{ id: 'a', text: 'A', parent: { kind: 'domain', key: 'blux' } }] }));
          } else {
            store.set(p, body);
          }
        },
        async rename(a, b) { store.set(b, store.get(a)); store.delete(a); },
        async remove(p) { store.delete(p); }
      }
    }
  };
  const notices = [];
  const nextPayload = JSON.stringify({
    nodes: [
      { id: 'a', text: 'A', parent: { kind: 'domain', key: 'blux' } },
      { id: 'b', text: 'B', parent: { kind: 'domain', key: 'blux' } },
      { id: 'c', text: 'C', parent: { kind: 'domain', key: 'blux' } }
    ]
  });
  await assert.rejects(
    () => safety.safeWriteJson({
      app: mockApp,
      storeId: 'todo-map',
      vaultPath: '待办/导图节点.json',
      payload: nextPayload,
      countFn: safety.countTodoNodes,
      notify: m => notices.push(m),
      snapshotDir: null
    }),
    err => err.code === 'SAFETY_VERIFY_FAILED'
  );
  assert.equal(JSON.parse(store.get('待办/导图节点.json')).nodes.length, 2, 'previous 2-node file restored');
  assert.ok(notices.some(m => m.includes('回读校验失败')));
});

test('5. conflict copy detection warns on iCloud duplicate JSON files', async () => {
  const env = makeTempVault();
  try {
    env.writeRel('待办/导图节点.json', '{"nodes":[]}');
    env.writeRel('待办/导图节点 2.json', '{"nodes":[]}');
    env.writeRel('.obsidian/plugins/dr-shi-life/data 98.json', '{}');

    const notices = [];
    const seen = new Set();
    const findings = await safety.warnConflictCopies(env.app, {
      pluginDir: '.obsidian/plugins/dr-shi-life',
      notify: m => notices.push(m),
      seenSet: seen
    });
    assert.equal(findings.length, 2);
    assert.equal(notices.length, 1);
    assert.ok(notices[0].includes('导图节点 2.json'));
    assert.ok(notices[0].includes('data 98.json'));

    // Second check with same files does not spam duplicate Notice
    await safety.warnConflictCopies(env.app, {
      pluginDir: '.obsidian/plugins/dr-shi-life',
      notify: m => notices.push(m),
      seenSet: seen
    });
    assert.equal(notices.length, 1);
  } finally {
    env.cleanup();
  }
});

test('6. listSnapshots merges plugin and external backups (top 20) and restoreSnapshot recovers cleanly', async () => {
  const env = makeTempVault();
  try {
    env.writeRel('待办/导图节点.json', JSON.stringify({ nodes: [{ id: 'cur', text: '当前', parent: { kind: 'domain', key: 'blux' } }] }));
    // Seed 15 plugin snapshots + 10 external snapshots -> listSnapshots returns top 20 sorted newest first
    for (let i = 1; i <= 15; i++) {
      safety.writeSnapshot('todo-map', JSON.stringify({
        nodes: Array.from({ length: i + 10 }, (_, k) => ({ id: `p${k}`, text: `P${k}`, parent: { kind: 'domain', key: 'blux' } }))
      }), { snapshotDir: env.snapDir, now: new Date(2026, 11, 9, 14, i, 0, 0) });
    }
    const extTodo = path.join(env.extDir, 'todo-map');
    fs.mkdirSync(extTodo, { recursive: true });
    for (let i = 1; i <= 10; i++) {
      fs.writeFileSync(
        path.join(extTodo, `20261209-13${String(i).padStart(2, '0')}00.json`),
        JSON.stringify({ nodes: Array.from({ length: 210 }, (_, k) => ({ id: `e${k}`, text: `E${k}`, parent: { kind: 'domain', key: 'blux' } })) }),
        'utf8'
      );
    }

    const list = safety.listSnapshots('todo-map', { limit: 20, snapshotDir: env.snapDir, externalDir: env.extDir });
    assert.equal(list.length, 20);
    assert.ok(list[0].timestamp >= list[19].timestamp);
    const extPick = list.find(x => x.source === '定时备份');
    assert.ok(extPick && extPick.count === 210);

    const notices = [];
    const res = await safety.restoreSnapshot({
      app: env.app,
      storeId: 'todo-map',
      filePath: extPick.filePath,
      notify: m => notices.push(m),
      snapshotDir: env.snapDir
    });
    assert.equal(res.count, 210);
    assert.equal(JSON.parse(env.readRel('待办/导图节点.json')).nodes.length, 210);
    assert.ok(notices.some(m => m.includes('210')));
  } finally {
    env.cleanup();
  }
});
