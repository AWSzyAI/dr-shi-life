'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  IdeaData,
  IDEA_NODES_PATH,
  IDEA_CARDS_DIR,
  IDEA_MAP_PATH,
  parseIdea,
  setIdeaFields,
  isIdeaLive
} = require('./ideas.js');

function makeApp(initial = {}) {
  const files = new Map();
  const folders = new Set();
  const addFile = (p, content) => {
    const ext = p.includes('.') ? p.split('.').pop() : '';
    const base = p.split('/').pop().replace(/\.md$/i, '');
    files.set(p, { path: p, basename: base, extension: ext, content });
    let cur = '';
    for (const part of p.split('/').slice(0, -1)) {
      cur += (cur ? '/' : '') + part;
      folders.add(cur);
    }
  };
  for (const [p, c] of Object.entries(initial)) addFile(p, c);
  return {
    files,
    vault: {
      getAbstractFileByPath(p) { return files.get(p) || (folders.has(p) ? { path: p, children: [] } : null); },
      getMarkdownFiles() { return [...files.values()].filter(f => f.extension === 'md'); },
      async read(file) { return files.get(file.path).content; },
      async modify(file, content) { files.get(file.path).content = content; },
      async process(file, fn) { const next = fn(files.get(file.path).content); files.get(file.path).content = next; return next; },
      async createFolder(p) { folders.add(p); },
      async create(p, content) { addFile(p, content); return files.get(p); }
    }
  };
}

const SAMPLE_NODES = JSON.stringify({
  version: 1,
  author: 'user',
  nodes: [
    { id: 'K0', parent: '', title: '经验、生命与智能', question: '', model: '', gap: '' },
    { id: 'K1', parent: 'K0', title: '神经与认知', question: '', model: '', gap: '' },
    { id: 'K11', parent: 'K1', title: '振荡与信息', question: '', model: '', gap: '' },
    { id: 'K2', parent: 'K0', title: '智能与模型', question: '', model: '', gap: '' }
  ]
}, null, 2);

const SAMPLE_CARD = [
  '---',
  'type: "idea"',
  'id: "ID-2026-001"',
  'title: "皮层旋转波相干编码"',
  'stage: "prototype"',
  'activity: "active"',
  'user_priority: "unset"',
  'suggested_priority: "P1"',
  'primary_branch: "K11"',
  'next_step: "验证三脑区相位梯度"',
  '---',
  '',
  '# 皮层旋转波相干编码',
  '',
  '## 问题与价值',
  '',
  '跨脑区慢波相位是否承载时间整合窗口？',
  '',
  '## 进展记录',
  '',
  '- 2026-11-20：完成初步模拟。',
  ''
].join('\n');

test('parseIdea extracts flat YAML, keeps suggested and user priorities separate, and reads summary', () => {
  const card = parseIdea(`${IDEA_CARDS_DIR}/ID-2026-001.md`, SAMPLE_CARD);
  assert.equal(card.id, 'ID-2026-001');
  assert.equal(card.title, '皮层旋转波相干编码');
  assert.equal(card.stage, 'prototype');
  assert.equal(card.activity, 'active');
  assert.equal(card.userPriority, 'unset');
  assert.equal(card.suggestedPriority, 'P1');
  assert.equal(card.effectivePriority, 'P1');
  assert.equal(card.primaryBranch, 'K11');
  assert.equal(card.nextStep, '验证三脑区相位梯度');
  assert.equal(card.summary, '跨脑区慢波相位是否承载时间整合窗口？');
  assert.equal(isIdeaLive(card), true);

  const overridden = parseIdea(`${IDEA_CARDS_DIR}/ID-2026-001.md`, setIdeaFields(SAMPLE_CARD, { user_priority: 'P0' }));
  assert.equal(overridden.userPriority, 'P0');
  assert.equal(overridden.suggestedPriority, 'P1');
  assert.equal(overridden.effectivePriority, 'P0');
});

test('IdeaData loads knowledge tree, cards and map metadata, and surfaces corrupt JSON', async () => {
  const app = makeApp({
    [IDEA_NODES_PATH]: SAMPLE_NODES,
    [`${IDEA_CARDS_DIR}/ID-2026-001.md`]: SAMPLE_CARD,
    [`${IDEA_CARDS_DIR}/ID-2026-002.md`]: setIdeaFields('# 候选探索\n\n细节。\n', {
      type: 'idea', id: 'ID-2026-002', title: '候选探索', stage: 'seed', activity: 'candidate',
      user_priority: 'P0', suggested_priority: 'P2', primary_branch: 'K2'
    }),
    [IDEA_MAP_PATH]: JSON.stringify({
      nodes: [{ id: 'in1', text: '临时火花', parent: { kind: 'branch', key: 'K2' } }],
      order: { 'branch:K2': ['idea:ID-2026-002', 'note:in1'] },
      colors: { K1: '#4e8f73', bad: 'not-a-color' }
    })
  });
  const data = new IdeaData(app);
  const state = await data.load();
  assert.equal(state.rootId, 'K0');
  assert.equal(state.nodes.length, 4);
  assert.equal(state.cards.length, 2);
  assert.equal(state.cards[0].id, 'ID-2026-001'); // active ranks before candidate
  assert.equal(state.notes.length, 1);
  assert.deepEqual(state.colors, { K1: '#4e8f73' });

  const broken = makeApp({ [IDEA_NODES_PATH]: '{not json' });
  await assert.rejects(() => new IdeaData(broken).load(), /知识节点 JSON 格式损坏/);
});

test('IdeaData createIdea and updateIdea preserve suggested_priority and card markdown body', async () => {
  const app = makeApp({
    [IDEA_NODES_PATH]: SAMPLE_NODES,
    [IDEA_MAP_PATH]: JSON.stringify({ nodes: [], order: {}, colors: {} }),
    [`${IDEA_CARDS_DIR}/ID-2026-001.md`]: SAMPLE_CARD
  });
  const data = new IdeaData(app);
  const created = await data.createIdea({
    title: '多模态脑机接口压缩表征',
    primaryBranch: 'K2',
    stage: 'problem',
    activity: 'candidate',
    userPriority: 'P1',
    question: '如何在低比特下保留语义结构？',
    nextStep: '写 1 页实验方案'
  });
  assert.ok(created.path.startsWith(IDEA_CARDS_DIR + '/ID-'));
  const createdRaw = app.files.get(created.path).content;
  assert.match(createdRaw, /user_priority: "P1"/);
  assert.match(createdRaw, /suggested_priority: "unset"/);
  assert.match(createdRaw, /# 多模态脑机接口压缩表征/);
  assert.match(createdRaw, /如何在低比特下保留语义结构？/);

  const state = await data.load();
  const card = state.cards.find(c => c.id === 'ID-2026-001');
  await data.updateIdea(card, {
    title: '皮层旋转波相干编码 v2',
    userPriority: 'P0',
    primaryBranch: 'K2',
    stage: 'validated',
    nextStep: '整理论文草稿'
  });
  const updatedRaw = app.files.get(card.path).content;
  assert.match(updatedRaw, /title: "皮层旋转波相干编码 v2"/);
  assert.match(updatedRaw, /^# 皮层旋转波相干编码 v2$/m);
  assert.match(updatedRaw, /user_priority: "P0"/);
  assert.match(updatedRaw, /suggested_priority: "P1"/);
  assert.match(updatedRaw, /primary_branch: "K2"/);
  assert.match(updatedRaw, /stage: "validated"/);
  assert.match(updatedRaw, /跨脑区慢波相位是否承载时间整合窗口？/);
  assert.match(updatedRaw, /- 2026-11-20：完成初步模拟。/);
});

test('IdeaData branch operations add, rename, and delete with safe reparenting', async () => {
  const app = makeApp({
    [IDEA_NODES_PATH]: SAMPLE_NODES,
    [IDEA_MAP_PATH]: JSON.stringify({ nodes: [], order: {}, colors: {} }),
    [`${IDEA_CARDS_DIR}/ID-2026-001.md`]: SAMPLE_CARD
  });
  const data = new IdeaData(app);
  let state = await data.load();

  const added = await data.addBranch(state, { parentId: 'K11', title: '跨频率耦合' });
  assert.equal(added.parent, 'K11');
  state = await data.load();
  assert.ok(state.nodes.some(n => n.id === added.id && n.title === '跨频率耦合'));

  await data.renameBranch(state, added.id, '跨频耦合机制');
  state = await data.load();
  assert.equal(state.nodes.find(n => n.id === added.id).title, '跨频耦合机制');

  const fallback = await data.deleteBranch(state, 'K11');
  assert.equal(fallback, 'K1');
  state = await data.load();
  assert.equal(state.nodes.some(n => n.id === 'K11'), false);
  assert.equal(state.nodes.find(n => n.id === added.id).parent, 'K1');
  assert.equal(state.cards.find(c => c.id === 'ID-2026-001').primaryBranch, 'K1');
  assert.match(app.files.get(`${IDEA_CARDS_DIR}/ID-2026-001.md`).content, /primary_branch: "K1"/);

  await assert.rejects(() => data.deleteBranch(state, 'K0'), /不能删除根节点/);
});

test('IdeaData saveMapMeta persists notes, order and valid hex colors', async () => {
  const app = makeApp({ [IDEA_NODES_PATH]: SAMPLE_NODES });
  const data = new IdeaData(app);
  await data.saveMapMeta({
    notes: [
      { id: 'in1', text: '灵感 A', parent: { kind: 'branch', key: 'K1' } },
      { id: 'in2', text: '', parent: { kind: 'branch', key: 'K1' } }
    ],
    order: { 'branch:K1': ['note:in1'] },
    colors: { K1: '#4E8F73', invalid: 'red' }
  });
  const state = await data.load();
  assert.equal(state.notes.length, 1);
  assert.equal(state.notes[0].text, '灵感 A');
  assert.deepEqual(state.order, { 'branch:K1': ['note:in1'] });
  assert.deepEqual(state.colors, { K1: '#4e8f73' });
});

test('IdeaData saveMapMeta persists collapsed keys in 导图节点.json across devices', async () => {
  const app = makeApp({
    [IDEA_NODES_PATH]: SAMPLE_NODES,
    [IDEA_MAP_PATH]: JSON.stringify({ nodes: [], order: {}, colors: {} })
  });
  const dev1 = new IdeaData(app);
  const before = await dev1.load();
  assert.equal(dev1.hasCollapsed, false);
  assert.deepEqual(before.collapsed, []);

  await dev1.saveMapMeta({
    notes: [],
    order: {},
    colors: {},
    collapsed: ['branch:K1', 'idea:ID-2026-001', 'branch:K1', '']
  });
  assert.equal(dev1.hasCollapsed, true);

  const dev2 = new IdeaData(app);
  const reloaded = await dev2.load();
  assert.equal(dev2.hasCollapsed, true);
  assert.deepEqual(reloaded.collapsed, ['branch:K1', 'idea:ID-2026-001']);
});
