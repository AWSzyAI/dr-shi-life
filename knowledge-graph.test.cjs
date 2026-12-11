'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const kgMod = require('./knowledge-graph.js');
const ideaMod = require('./ideas.js');
const mindmapMod = require('./mindmap.js');
const resourceMod = require('./resources.js');
const todoService = require('./todos.js');

const settle = () => new Promise(resolve => setImmediate(resolve));

class Node {
  constructor(tag = 'div', doc) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc || { createElement: t => new Node(t, this.ownerDocument) };
    this.children = []; this.events = {}; this.attrs = {}; this.dataset = {};
    this.className = ''; this._text = ''; this._value = ''; this.disabled = false;
    this.isConnected = true; this.style = { setProperty(k, v) { this[k] = v; } };
    const classes = () => this.className.split(/\s+/).filter(Boolean);
    this.classList = {
      contains: name => classes().includes(name),
      add: (...names) => { this.className = [...new Set([...classes(), ...names])].join(' '); },
      remove: (...names) => { this.className = classes().filter(name => !names.includes(name)).join(' '); },
      toggle: (name, force) => { const on = force === undefined ? !this.classList.contains(name) : !!force; this.classList[on ? 'add' : 'remove'](name); return on; }
    };
  }
  get parentNode() { return this.parentElement; }
  get firstChild() { return this.children[0] || null; }
  get lastElementChild() { return this.children[this.children.length - 1] || null; }
  get nextElementSibling() { const c = this.parentElement?.children || []; return c[c.indexOf(this) + 1] || null; }
  appendChild(node) { return this.insertBefore(node, null); }
  removeChild(node) { node.remove(); return node; }
  get textContent() { return this._text + this.children.map(c => c.textContent).join(''); }
  set textContent(value) { this.empty(); this._text = String(value); }
  get value() { return this._value; }
  set value(value) { this._value = String(value); }
  append(node) { this.insertBefore(node, null); }
  prepend(node) { this.insertBefore(node, this.children[0] || null); }
  insertBefore(node, reference) {
    if (node === reference) return node;
    node.remove(); node.parentElement = this; node.isConnected = this.isConnected;
    this.children.splice(reference === null ? this.children.length : this.children.indexOf(reference), 0, node);
    return node;
  }
  remove() { if (this.parentElement) this.parentElement.children.splice(this.parentElement.children.indexOf(this), 1); this.parentElement = null; this.isConnected = false; }
  getBoundingClientRect() { return { left: 0, top: 0, right: 800, bottom: 560, width: 800, height: 560 }; }
  empty() { for (const c of this.children) c.parentElement = null; this.children = []; this._text = ''; }
  setAttribute(key, value) { this.attrs[key] = String(value); if (key === 'class') this.className = String(value); }
  getAttribute(key) { return this.attrs[key] ?? null; }
  addEventListener(type, fn) { (this.events[type] ||= []).push(fn); }
  getContext() { return null; }
  all() { return this.children.flatMap(c => [c, ...c.all()]); }
  matches(selector) {
    if (selector.includes(',')) return selector.split(',').some(s => this.matches(s.trim()));
    if (selector.startsWith('.')) return this.className.split(/\s+/).includes(selector.slice(1));
    return this.tagName === selector.toUpperCase();
  }
  closest(selector) { return selector.split(',').some(s => this.matches(s.trim())) ? this : this.parentElement?.closest(selector); }
  querySelector(selector) { return this.all().find(n => n.matches(selector)); }
  querySelectorAll(selector) { return this.all().filter(n => n.matches(selector)); }
  async fire(type, options = {}) {
    const event = { target: this, preventDefault() {}, stopPropagation() {}, ...options };
    for (const fn of this.events[type] || []) await fn(event);
    await settle();
  }
}

test('computeCiStatus flags direct challenges and propagates downstream dependency risk', () => {
  const nodes = [
    { id: 'A', title: 'Experiment', kind: 'evidence', mastery: 'understood', ci: { status: 'pass' } },
    { id: 'B', title: 'Theory', kind: 'theory', mastery: 'unread', ci: { status: 'pass' } },
    { id: 'C', title: 'Downstream Model', kind: 'evidence', mastery: 'unread', ci: { status: 'pass' } },
    { id: 'D', title: 'Open Frontier', kind: 'frontier', mastery: 'unread', ci: { status: 'open' } }
  ];
  const edges = [
    { from: 'A', to: 'B', type: 'challenges', label: 'contradicts' },
    { from: 'B', to: 'C', type: 'supports', label: 'derived from' },
    { from: 'C', to: 'D', type: 'opens', label: 'open q' }
  ];
  const ci = kgMod.computeCiStatus(nodes, edges);
  assert.equal(ci.B.status, 'challenged');
  assert.equal(ci.C.status, 'downstream-risk');
  assert.deepEqual(ci.C.downstreamPaths, [['B', 'C']]);
  assert.equal(ci.D.status, 'open');
});

test('KnowledgeGraphData loads, filters boundaries, updates mastery and saves resume state', async () => {
  const sample = {
    version: 1,
    updated: '2026-11-25',
    resume: { nodeId: 'N1', lastSection: 'S1', scrollRatio: 0.4, updatedAt: '2026-11-25' },
    domains: [{ id: 'consciousness', label: '意识', color: '#8ab6e8' }],
    nodes: [
      { id: 'N1', title: '导论', domain: 'consciousness', kind: 'foundation', mastery: 'reading', progress: 40, lastSection: 'S1', notePath: '知识库/n1.md', x: 0, y: 0 },
      { id: 'N2', title: '前沿问题', domain: 'consciousness', kind: 'frontier', mastery: 'unread', progress: 0, notePath: '知识库/n2.md', x: 120, y: 0 }
    ],
    edges: [{ from: 'N1', to: 'N2', type: 'opens', label: 'next' }]
  };
  const files = new Map([[kgMod.KGRAPH_PATH, JSON.stringify(sample)]]);
  const vault = {
    getAbstractFileByPath: p => files.has(p) ? { path: p, extension: 'json' } : null,
    read: async f => files.get(f.path),
    modify: async (f, txt) => { files.set(f.path, txt); },
    create: async (p, txt) => { files.set(p, txt); return { path: p, extension: 'json' }; },
    createFolder: async () => {}
  };
  const kg = new kgMod.KnowledgeGraphData({ vault });
  let state = await kg.load();
  assert.equal(state.nodes.length, 2);
  assert.equal(state.recommendations[0].node.id, 'N1');

  const frontierOnly = kgMod.filterGraphState(state, { scope: 'frontier' });
  assert.deepEqual(frontierOnly.nodes.map(n => n.id), ['N2']);

  state = await kg.updateNode(state, 'N1', { mastery: 'understood', lastSection: 'Done' });
  assert.equal(state.nodes[0].progress, 100);
  state = await kg.setResume(state, { nodeId: 'N2', lastSection: 'Intro', scrollRatio: 0.25 });
  assert.equal(state.resume.nodeId, 'N2');
  assert.equal(state.nodes[1].mastery, 'reading');
});

function resolveVaultGraphPath() {
  const candidates = [
    path.resolve(__dirname, '../../../知识库/图谱/graph.json'),
    process.env.DRSHI_VAULT_DIR ? path.join(process.env.DRSHI_VAULT_DIR, kgMod.KGRAPH_PATH) : ''
  ].filter(Boolean);
  return candidates.find(p => fs.existsSync(p)) || null;
}

test('pilot 知识库/图谱/graph.json validates cleanly and LifeView renders kgraph & reader strip', async () => {
  const graphPath = resolveVaultGraphPath();
  const realGraph = graphPath
    ? fs.readFileSync(graphPath, 'utf8')
    : JSON.stringify({
        version: 1,
        domains: [{ id: 'consciousness', label: '意识理论', color: '#5b9bd5' }],
        nodes: [
          { id: 'N1', title: 'COGITATE 与 AI 意识判据边界', domain: 'consciousness', kind: 'frontier', mastery: 'reading', progress: 40, notePath: '知识库/专题/COGITATE与AI意识判据边界.md', ciPath: '知识库/证据单元/CI-COGITATE-2025.md', x: 100, y: 120 },
          { id: 'N2', title: '全局工作空间理论', domain: 'consciousness', kind: 'foundation', mastery: 'understood', progress: 100, notePath: '知识库/专题/COGITATE与AI意识判据边界.md', x: 260, y: 120 }
        ],
        edges: [{ from: 'N2', to: 'N1', type: 'supports', label: '支撑' }],
        resume: { nodeId: 'N1', lastSection: '边界', scrollRatio: 0.25 }
      });
  const parsed = kgMod.normalizeGraph(JSON.parse(realGraph));
  assert.ok(parsed.nodes.length >= (graphPath ? 25 : 2));

  const files = new Map([
    [kgMod.KGRAPH_PATH, realGraph],
    ['知识库/专题/COGITATE与AI意识判据边界.md', '# Title\n\nBody text'],
    ['知识库/证据单元/CI-COGITATE-2025.md', '# CI Card\n\nAudit text']
  ]);
  const root = new Node();
  const doc = { createElement: t => new Node(t, doc), createElementNS: (_ns, t) => new Node(t, doc), addEventListener() {}, removeEventListener() {} };
  root.ownerDocument = doc;
  const vault = {
    getAbstractFileByPath: p => files.has(p) ? { path: p, basename: p.split('/').pop().replace(/\.md$/, ''), extension: p.split('.').pop() } : null,
    getMarkdownFiles: () => [],
    read: async f => files.get(f.path),
    cachedRead: async f => files.get(f.path),
    modify: async (f, c) => { files.set(f.path, c); },
    create: async (p, c) => { files.set(p, c); return { path: p }; },
    createFolder: async () => {}
  };
  const app = { vault, workspace: { getLeaf: () => ({ openFile: async () => {} }), openLinkText: async () => {} } };
  const shell = class {};
  const obsidian = {
    Plugin: shell,
    ItemView: class { constructor(leaf) { this.leaf = leaf; this.app = app; this.contentEl = root; } registerEvent() {} registerDomEvent() {} },
    Modal: class { constructor(a) { this.app = a; this.contentEl = new Node('div', doc); this.modalEl = new Node('div', doc); } },
    Menu: class { addItem() { return this; } addSeparator() { return this; } showAtMouseEvent() {} },
    Notice: class {}, MarkdownRenderer: { async render(_a, md, el) { el.textContent = md; } },
    Component: class { load() {} unload() {} }, setIcon() {}, PluginSettingTab: shell, Setting: shell
  };
  const ctx = {
    module: { exports: {} }, exports: {}, console, setTimeout, clearTimeout,
    requestAnimationFrame: fn => { fn(); return 1; }, cancelAnimationFrame: () => {},
    getComputedStyle: () => ({ display: 'block' }), document: doc, window: { confirm: () => true },
    require: id => { if (id === 'obsidian') return obsidian; throw new Error(id); },
    __lifeData: { LifeData: shell, plainTitle: s => s }, __todoData: todoService,
    __resourceData: resourceMod, __ideaData: ideaMod, __kgraphData: kgMod,
    __mindmap: mindmapMod, __collectionData: { CollectionData: shell, normalizeCollectionURL: s => s },
    __imageData: { ImageData: shell, isImagePath: () => false }, __imageOrganizer: { ImageOrganizer: shell },
    __journalData: { JournalData: shell, journalText: s => s, journalExcerpt: s => s }
  };
  vm.runInNewContext(require('./build.cjs').readUiBundle() + '\nmodule.exports.LifeView = LifeView;', ctx);
  const plugin = {
    app, settings: { todoCollapsed: [], resourceCollapsed: [], ideaCollapsed: [], sidebarCollapsed: false },
    ideas: new ideaMod.IdeaData(app), resources: new resourceMod.ResourceData(app), kgraph: new kgMod.KnowledgeGraphData(app),
    private: {}, getDraft: () => '', setDraft: () => {},
    data: { async snapshot() { return { counts: {}, notes: {} }; } },
    todos: { async list() { return []; }, async loadNotes() { return []; } },
    saveState: async () => {}, scheduleSaveState: () => {}
  };
  const view = new ctx.module.exports.LifeView({}, plugin);
  await view.refresh();
  view.navigate('kgraph');
  const resumeTitle = root.querySelector('.jv-kg-resume-title');
  const expectedNode = view.kgraphState.nodes.find(n => n.id === view.kgraphState.resume.nodeId);
  assert.ok(expectedNode);
  assert.equal(resumeTitle.textContent, expectedNode.title);
  assert.ok(root.querySelectorAll('button').some(b => b.textContent.includes('自动排布')));

  const resumeActions = root.querySelector('.jv-kg-resume-actions');
  assert.ok(resumeActions);
  const resumeBtn = resumeActions.querySelectorAll('button').find(b => b.textContent.includes('接着上次读'));
  assert.ok(resumeBtn);
  await resumeBtn.fire('click');
  assert.equal(view.route, 'reader');
  assert.ok(root.querySelector('.jv-kg-reader-strip'));
  const copyBtn = root.querySelectorAll('button').find(b => b.textContent.includes('复制 Agent 提示词'));
  assert.ok(copyBtn, 'reader header should include 复制 Agent 提示词 button');
  await copyBtn.fire('click');
  assert.ok(view.lastCopiedAgentPrompt.includes(expectedNode.notePath));
  assert.ok(view.lastCopiedAgentPrompt.includes(expectedNode.id));
});

test('buildAgentPrompt formats path, graph neighbors, boundaries and wiki references', () => {
  const state = kgMod.normalizeGraph({
    version: 1,
    domains: [{ id: 'optical_bci', label: '光学读写与 BCI', color: '#9b82cf' }],
    nodes: [
      { id: 'A', title: '显微镜基础', domain: 'optical_bci', kind: 'foundation', mastery: 'reading', progress: 30, lastSection: '1. 先记住三个公式', notePath: '课程/a.md', ciPath: '知识库/证据单元/CI-A.md', summary: '光学分辨率边界', boundary: { established: 'Rayleigh', open: '深层散射', myGap: '算采样率' }, ci: { status: 'warning', weakestLink: '欠采样' }, x: 0, y: 0 },
      { id: 'B', title: '光学脑机接口', domain: 'optical_bci', kind: 'program', mastery: 'unread', notePath: '项目/b.md', x: 100, y: 0 }
    ],
    edges: [{ from: 'A', to: 'B', type: 'supports', label: '因果支撑' }]
  });
  const txt = kgMod.buildAgentPrompt({
    vaultPath: '/Users/szy/Dr.Shi',
    notePath: '课程/a.md',
    title: '显微镜基础',
    state,
    node: state.nodes[0],
    linkedPaths: ['课程/ImageJ.md', 'PhD/report.pdf']
  });
  assert.match(txt, /\/Users\/szy\/Dr\.Shi\/课程\/a\.md/);
  assert.match(txt, /CI-A\.md/);
  assert.match(txt, /项目\/b\.md/);
  assert.match(txt, /课程\/ImageJ\.md/);
  assert.match(txt, /PhD\/report\.pdf/);
  assert.match(txt, /欠采样/);
});

test('expanded vault graph.json loads with >=80 nodes across 6 domains and auto-layout control', async () => {
  const graphPath = resolveVaultGraphPath();
  if (graphPath) {
    const raw = JSON.parse(fs.readFileSync(graphPath, 'utf8'));
    const norm = kgMod.normalizeGraph(raw);
    assert.ok(norm.nodes.length >= 80, `expected >= 80 nodes, got ${norm.nodes.length}`);
    assert.equal(norm.domains.length, 6);
    const idSet = new Set(norm.nodes.map(n => n.id));
    for (const e of norm.edges) {
      assert.ok(idSet.has(e.from), `missing edge.from ${e.from}`);
      assert.ok(idSet.has(e.to), `missing edge.to ${e.to}`);
    }
  }
  const css = fs.readFileSync(path.join(__dirname, 'styles.css'), 'utf8');
  assert.ok(!/\.dr-life\s*\*[^}]*font-family:[^;}]*!important/i.test(css), 'wildcard font-family !important breaks MathJax');
  assert.ok(!/mjx-container\s*\*[^}]*(font-family:\s*revert|line-height:\s*normal)/i.test(css), 'do not override MathJax internal font-family or line-height:0');
  assert.ok(css.includes('mjx-container'), 'styles.css preserves MathJax container layout');
  assert.ok(css.includes('.callout-title-inner'), 'styles.css resets callout-title-inner list/paragraph margins');
});

test('knowledge graph schema, top-level 总画布 toolbar button, node canvas, and disabled Excalidraw guard', async () => {
  const normDefault = kgMod.normalizeGraph({ domains: [], nodes: [{ id: 'N1', title: 'Node 1' }], edges: [] });
  assert.equal(normDefault.canvas, kgMod.KGRAPH_CANVAS_DEFAULT);
  assert.equal(normDefault.nodes[0].canvas, '');

  const normCustom = kgMod.normalizeGraph({
    canvas: 'Excalidraw/自定义总画布.excalidraw.md',
    domains: [{ id: 'd1', label: 'D1', color: '#5b9bd5' }],
    nodes: [
      { id: 'N1', title: 'Good', canvas: 'Excalidraw/节点/N1.excalidraw.md' },
      { id: 'N2', title: 'Bad', canvas: '待办/非法.excalidraw.md' }
    ],
    edges: []
  });
  assert.equal(normCustom.canvas, 'Excalidraw/自定义总画布.excalidraw.md');
  assert.equal(normCustom.nodes[0].canvas, 'Excalidraw/节点/N1.excalidraw.md');
  assert.equal(normCustom.nodes[1].canvas, '');
  const ser = JSON.parse(kgMod.serializeGraph(normCustom));
  assert.equal(ser.canvas, 'Excalidraw/自定义总画布.excalidraw.md');
  assert.equal(ser.nodes[0].canvas, 'Excalidraw/节点/N1.excalidraw.md');
  assert.equal('canvas' in ser.nodes[1], false);

  const files = new Map([[kgMod.KGRAPH_PATH, JSON.stringify({
    version: 1,
    domains: [{ id: 'd1', label: 'D1', color: '#5b9bd5' }],
    nodes: [{ id: 'N1', title: '节点一', domain: 'd1', kind: 'foundation', mastery: 'unread', canvas: 'Excalidraw/节点/N1.excalidraw.md', x: 0, y: 0 }],
    edges: []
  })]]);
  const openedLeaves = [];
  const notices = [];
  const root = new Node();
  const doc = { createElement: t => new Node(t, doc), createElementNS: (_ns, t) => new Node(t, doc), addEventListener() {}, removeEventListener() {} };
  root.ownerDocument = doc;
  const vault = {
    getAbstractFileByPath: p => files.has(p) ? { path: p, basename: p.split('/').pop().replace(/\.md$/, ''), extension: p.split('.').pop() } : null,
    getMarkdownFiles: () => [],
    read: async f => files.get(f.path),
    cachedRead: async f => files.get(f.path),
    modify: async (f, c) => { files.set(f.path, c); },
    create: async (p, c) => { files.set(p, c); return { path: p, extension: 'md' }; },
    createFolder: async () => {}
  };
  const app = {
    vault,
    plugins: { plugins: { 'obsidian-excalidraw-plugin': {} } },
    workspace: {
      getLeavesOfType: () => [],
      getLeaf: mode => ({ openFile: async f => { openedLeaves.push({ mode, path: f.path }); } }),
      revealLeaf: async () => {},
      openLinkText: async () => {}
    }
  };
  const shell = class {};
  const obsidian = {
    Plugin: shell,
    ItemView: class { constructor(leaf) { this.leaf = leaf; this.app = app; this.contentEl = root; } registerEvent() {} registerDomEvent() {} },
    Modal: class { constructor(a) { this.app = a; this.contentEl = new Node('div', doc); this.modalEl = new Node('div', doc); } },
    Menu: class { addItem() { return this; } addSeparator() { return this; } showAtMouseEvent() {} },
    Notice: class { constructor(msg) { notices.push(msg); } },
    MarkdownRenderer: { async render(_a, md, el) { el.textContent = md; } },
    Component: class { load() {} unload() {} }, setIcon() {}, PluginSettingTab: shell, Setting: shell
  };
  const ctx = {
    module: { exports: {} }, exports: {}, console, setTimeout, clearTimeout,
    requestAnimationFrame: fn => { fn(); return 1; }, cancelAnimationFrame: () => {},
    getComputedStyle: () => ({ display: 'block' }), document: doc, window: { confirm: () => true },
    require: id => { if (id === 'obsidian') return obsidian; throw new Error(id); },
    __lifeData: { LifeData: shell, plainTitle: s => s }, __todoData: todoService,
    __resourceData: resourceMod, __ideaData: ideaMod, __kgraphData: kgMod,
    __mindmap: mindmapMod, __collectionData: { CollectionData: shell, normalizeCollectionURL: s => s },
    __imageData: { ImageData: shell, isImagePath: () => false }, __imageOrganizer: { ImageOrganizer: shell },
    __journalData: { JournalData: shell, journalText: s => s, journalExcerpt: s => s }
  };
  vm.runInNewContext(require('./build.cjs').readUiBundle() + '\nmodule.exports.LifeView = LifeView;', ctx);
  const plugin = {
    app, settings: { todoCollapsed: [], resourceCollapsed: [], ideaCollapsed: [], sidebarCollapsed: false },
    ideas: new ideaMod.IdeaData(app), resources: new resourceMod.ResourceData(app), kgraph: new kgMod.KnowledgeGraphData(app),
    private: {}, getDraft: () => '', setDraft: () => {},
    data: { async snapshot() { return { counts: {}, notes: {} }; } },
    todos: { async list() { return []; }, async loadNotes() { return []; } },
    saveState: async () => {}, scheduleSaveState: () => {}
  };
  const view = new ctx.module.exports.LifeView({}, plugin);
  await view.refresh();
  view.navigate('kgraph');

  const topCanvasBtn = root.querySelectorAll('button').find(b => b.textContent === '总画布');
  assert.ok(topCanvasBtn, 'kgraph top toolbar should include 总画布 button');
  await topCanvasBtn.fire('click');
  assert.ok(files.has(kgMod.KGRAPH_CANVAS_DEFAULT), 'first click creates default Excalidraw canvas');
  assert.ok(files.get(kgMod.KGRAPH_CANVAS_DEFAULT).includes('excalidraw-plugin: parsed'));
  assert.deepEqual(openedLeaves.at(-1), { mode: 'tab', path: kgMod.KGRAPH_CANVAS_DEFAULT });
  assert.equal(JSON.parse(files.get(kgMod.KGRAPH_PATH)).canvas, kgMod.KGRAPH_CANVAS_DEFAULT);

  // Subsequent click opens existing file without overwriting custom edits.
  files.set(kgMod.KGRAPH_CANVAS_DEFAULT, files.get(kgMod.KGRAPH_CANVAS_DEFAULT) + '\n# edited');
  const splitCanvasBtn = root.querySelectorAll('button').find(b => b.getAttribute('aria-label') === '在分屏打开知识图谱总画布');
  assert.ok(splitCanvasBtn);
  await splitCanvasBtn.fire('click');
  assert.ok(files.get(kgMod.KGRAPH_CANVAS_DEFAULT).endsWith('# edited'));
  assert.deepEqual(openedLeaves.at(-1), { mode: 'split', path: kgMod.KGRAPH_CANVAS_DEFAULT });

  // Node inspector shows 节点画布 button when node.canvas is set.
  view.kgraphSelectedId = 'N1';
  view.render();
  const nodeCanvasBtn = root.querySelectorAll('button').find(b => b.textContent === '节点画布');
  assert.ok(nodeCanvasBtn);
  await nodeCanvasBtn.fire('click');
  assert.ok(files.has('Excalidraw/节点/N1.excalidraw.md'));
  assert.deepEqual(openedLeaves.at(-1), { mode: 'tab', path: 'Excalidraw/节点/N1.excalidraw.md' });

  // Disabled obsidian-excalidraw-plugin gives explicit Notice without crashing.
  app.plugins = { plugins: {} };
  await topCanvasBtn.fire('click');
  assert.ok(notices.some(msg => String(msg).includes('Excalidraw')));

  // Knowledge Graph Ctrl+wheel uses bounded wheelZoomFactor (no 75% -> 240% jump on Windows ±120 notch)
  const canvas = root.querySelector('canvas');
  assert.ok(canvas, 'kgraph canvas should exist');
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600 });
  view.kgraphCam.k = 0.75;
  view.kgraphCam.x = 0;
  view.kgraphCam.y = 0;
  view.kgraphCam.initialized = true;
  await canvas.fire('wheel', { ctrlKey: true, deltaY: -120, deltaMode: 0, clientX: 400, clientY: 300 });
  assert.ok(view.kgraphCam.k > 0.85 && view.kgraphCam.k < 0.95, `expected bounded kgraph Ctrl+wheel zoom from 75%, got ${(view.kgraphCam.k * 100).toFixed(1)}%`);
  await canvas.fire('wheel', { ctrlKey: true, deltaY: 120, deltaMode: 0, clientX: 400, clientY: 300 });
  assert.ok(Math.abs(view.kgraphCam.k - 0.75) < 1e-6, `expected reversible kgraph Ctrl+wheel zoom back to 75%, got ${view.kgraphCam.k}`);
  await canvas.fire('wheel', { ctrlKey: true, deltaY: -1, deltaMode: 2, clientX: 400, clientY: 300 });
  assert.ok(view.kgraphCam.k > 0.84 && view.kgraphCam.k < 0.94, `expected bounded kgraph page-mode zoom, got ${(view.kgraphCam.k * 100).toFixed(1)}%`);
  // Zero deltaY must be a no-op
  const kBeforeZero = view.kgraphCam.k;
  await canvas.fire('wheel', { ctrlKey: false, deltaY: 0, deltaMode: 0, clientX: 400, clientY: 300 });
  assert.equal(view.kgraphCam.k, kBeforeZero);
});
