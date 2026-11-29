'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ideaMod = require('./ideas.js');
const mindmapMod = require('./mindmap.js');
const resourceMod = require('./resources.js');
const collectionMod = require('./collection.js');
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
  after(node) { if (this.parentElement) this.parentElement.insertBefore(node, this.nextElementSibling); }
  insertBefore(node, reference) {
    if (node === reference) return node;
    node.remove(); node.parentElement = this; node.isConnected = this.isConnected;
    this.children.splice(reference === null ? this.children.length : this.children.indexOf(reference), 0, node);
    return node;
  }
  remove() { if (this.parentElement) this.parentElement.children.splice(this.parentElement.children.indexOf(this), 1); this.parentElement = null; this.isConnected = false; }
  getBoundingClientRect() { return { left: 0, top: 0, right: 120, bottom: 32, width: 120, height: 32, ...this.rect }; }
  empty() { for (const c of this.children) c.parentElement = null; this.children = []; this._text = ''; }
  setAttribute(key, value) { this.attrs[key] = String(value); if (key === 'class') this.className = String(value); }
  getAttribute(key) { return this.attrs[key] ?? null; }
  addEventListener(type, fn) { (this.events[type] ||= []).push(fn); }
  all() { return this.children.flatMap(c => [c, ...c.all()]); }
  matches(selector) {
    if (selector.includes(',')) return selector.split(',').some(s => this.matches(s.trim()));
    const attr = selector.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
    if (attr) {
      if (attr[1].startsWith('data-')) {
        const prop = attr[1].slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        return attr[2] === undefined ? prop in this.dataset : this.dataset[prop] === attr[2];
      }
      return attr[2] === undefined ? attr[1] in this.attrs : this.attrs[attr[1]] === attr[2];
    }
    if (selector.startsWith('.')) return this.className.split(/\s+/).includes(selector.slice(1));
    return this.tagName === selector.toUpperCase();
  }
  closest(selector) { return selector.split(',').some(s => this.matches(s.trim())) ? this : this.parentElement?.closest(selector); }
  scoped(selector) {
    const parts = selector.split(',').map(x => x.trim());
    const matchSimple = (node, expr) => expr.split(/(?=[.\[])/).filter(Boolean).every(p => node.matches(p));
    return node => parts.some(part => {
      if (part.startsWith(':scope > ')) return node.parentElement === this && matchSimple(node, part.slice(9));
      const chain = part.split(/\s+/).filter(Boolean);
      if (chain.length === 1) return matchSimple(node, chain[0]);
      if (!matchSimple(node, chain[chain.length - 1])) return false;
      let cur = node.parentElement;
      for (let i = chain.length - 2; i >= 0; i--) {
        while (cur && cur !== this && !matchSimple(cur, chain[i])) cur = cur.parentElement;
        if (!cur || cur === this) return false;
        cur = cur.parentElement;
      }
      return true;
    });
  }
  querySelector(selector) { return this.all().find(this.scoped(selector)); }
  querySelectorAll(selector) { return this.all().filter(this.scoped(selector)); }
  contains(node) { return this === node || this.all().includes(node); }
  focus() { this.ownerDocument.activeElement = this; }
  select() {}
  async fire(type, options = {}) {
    if (type === 'click' && this.closest('button')?.disabled) return;
    const event = {
      target: this, key: '', defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.stopped = true; },
      ...options
    };
    const pending = [];
    for (let n = this; n; n = n.parentElement) {
      event.currentTarget = n;
      for (const fn of n.events[type] || []) pending.push(fn(event));
      if (event.stopped || !['click', 'keydown', 'input', 'submit', 'contextmenu', 'dragstart', 'dragend', 'dragover', 'drop', 'paste'].includes(type)) break;
    }
    await Promise.all(pending); await settle(); return event;
  }
}

function makeEnv(initialFiles = {}) {
  const files = new Map();
  const folders = new Set();
  const addFile = (p, content) => {
    const ext = p.includes('.') ? p.split('.').pop() : '';
    files.set(p, { path: p, basename: p.split('/').pop().replace(/\.md$/i, ''), extension: ext, stat: { mtime: 1000 }, content });
    let cur = '';
    for (const seg of p.split('/').slice(0, -1)) { cur += (cur ? '/' : '') + seg; folders.add(cur); }
  };
  for (const [p, c] of Object.entries(initialFiles)) addFile(p, c);
  const vault = {
    getAbstractFileByPath(p) { return files.get(p) || (folders.has(p) ? { path: p, children: [] } : null); },
    getMarkdownFiles() { return [...files.values()].filter(f => f.extension === 'md'); },
    async read(file) { return files.get(file.path).content; },
    async cachedRead(file) { return files.get(file.path).content; },
    async modify(file, content) { files.get(file.path).content = content; },
    async process(file, fn) { const next = fn(files.get(file.path).content); files.get(file.path).content = next; return next; },
    async createFolder(p) { folders.add(p); },
    async create(p, content) { addFile(p, content); return files.get(p); }
  };

  const root = new Node(), openedModals = [], openedMenus = [], notices = [], errors = [];
  const shell = class {};
  class Component { load() {} unload() {} }
  class Modal {
    constructor(app) { this.app = app; this.contentEl = new Node('div', root.ownerDocument); this.modalEl = new Node('div', root.ownerDocument); }
    open() { openedModals.push(this); this.onOpen(); return this; }
    close() { this.closed = true; this.onClose?.(); }
  }
  class Menu {
    constructor() { this.items = []; openedMenus.push(this); }
    addItem(fn) { const item = { setTitle(t) { this.title = t; return this; }, setIcon() { return this; }, onClick(cb) { this.cb = cb; return this; } }; fn(item); this.items.push(item); return this; }
    addSeparator() { return this; }
    showAtMouseEvent() {}
    showAtPosition() {}
  }
  const app = {
    vault,
    workspace: { getLeaf: () => ({ openFile: async () => {} }), openLinkText: async () => {} }
  };
  const obsidian = {
    Plugin: shell, ItemView: class { constructor(leaf) { this.leaf = leaf; this.app = app; this.contentEl = root; } registerEvent() {} registerDomEvent() {} },
    Modal, Menu, Notice: class { constructor(m) { notices.push(m); } },
    MarkdownRenderer: { async render(_a, md, el) { el.textContent = md; } },
    Component, setIcon(el, name) { el.dataset.icon = name; }, PluginSettingTab: shell, Setting: shell
  };
  const doc = {
    createElement: t => new Node(t, doc),
    createElementNS: (_ns, t) => new Node(t, doc),
    activeElement: null,
    addEventListener() {},
    removeEventListener() {}
  };
  root.ownerDocument = doc;
  const ctx = {
    module: { exports: {} }, exports: {}, console: { error: (...a) => errors.push(a.join(' ')) },
    setTimeout, clearTimeout,
    requestAnimationFrame: fn => { fn(); return 1; },
    cancelAnimationFrame: () => {},
    getComputedStyle: () => ({ display: 'block', fontSize: '14px', fontWeight: '400', getPropertyValue: () => '#4e8f73' }),
    document: doc,
    window: { confirm: () => true },
    require: id => { if (id === 'obsidian') return obsidian; throw new Error(id); },
    __lifeData: { LifeData: shell, plainTitle: s => s },
    __todoData: todoService,
    __resourceData: resourceMod,
    __ideaData: ideaMod,
    __mindmap: mindmapMod,
    __collectionData: { CollectionData: shell, normalizeCollectionURL: collectionMod.normalizeCollectionURL, parseLinkInput: collectionMod.parseLinkInput },
    __imageData: { ImageData: shell, isImagePath: () => false },
    __imageOrganizer: { ImageOrganizer: shell },
    __journalData: { JournalData: shell, journalText: s => s, journalExcerpt: s => s }
  };
  vm.runInNewContext(require('./build.cjs').readUiBundle() + '\nmodule.exports.LifeView = LifeView;', ctx);
  const ideas = new ideaMod.IdeaData(app);
  const resources = new resourceMod.ResourceData(app);
  const settings = { todoCollapsed: [], resourceCollapsed: [], ideaCollapsed: [], sidebarCollapsed: false };
  const plugin = {
    app, settings, ideas, resources, private: {},
    getDraft: () => '', setDraft: () => {},
    data: { async snapshot() { return { counts: {}, notes: {} }; } },
    todos: { async list() { return [
      { path: '待办/课程/作业.md', title: '神经生物学作业', category: '课程', domain: 'academic', status: 'doing', due: '2026-12-01', importance: 75, summary: '' },
      { path: '待办/PhD-开题与选题/选题.md', title: '定导讨论', category: 'PhD-开题与选题', domain: 'research', status: 'todo', due: '', importance: 85, summary: '' },
      { path: '待办/PhD-轮转-1-Ye/旋转波分析.md', title: '旋转波机制检验', category: 'PhD-轮转-1-Ye', domain: 'research', status: 'doing', due: '', importance: 88, summary: '' },
      { path: '待办/PhD-轮转-3-Zeng/第三轮轮转卡.md', title: '第三轮轮转卡', category: 'PhD-轮转-3-Zeng', domain: 'research', status: 'waiting', due: '2027-01-11', importance: 84, summary: '' },
      { path: 'SnC/待办/课题与任务/猴子标定.md', title: '三视角猴子标定', category: 'SnC/课题与任务', domain: 'research', status: 'doing', due: '', importance: 90, summary: '' },
      { path: 'SnC/待办/学习与交流/意识的level.md', title: '意识的level', category: 'SnC/学习与交流', domain: 'research', status: 'todo', due: '', importance: 75, summary: '' },
      { path: '待办/Blux/公司与战略/发票.md', title: '发票提交确认', category: 'Blux/公司与战略', domain: 'blux', status: 'todo', due: '', importance: 60, summary: '' },
      { path: 'bluxob:项目/Witness-Engine/任务/重建/重建.md', title: '6-Cam 重建', category: 'BluxOb/Witness-Engine', domain: 'blux', external: 'bluxob', status: 'doing', due: '', importance: 80, summary: '' }
    ]; }, async loadNotes() { return []; }, async saveNotes() {} },
    saveState: async () => {},
    scheduleSaveState: () => {}
  };
  const view = new ctx.module.exports.LifeView({}, plugin);
  return { view, plugin, root, files, openedModals, openedMenus, notices, errors, doc, LifeView: ctx.module.exports.LifeView };
}

const DEFAULT_FILES = {
  'Now.md': '---\nupdated: 2026-11-23\n---\n\n## 2026-11-21 当前状态\n\n- 推进第二轮轮转收尾与汇报\n- 推进 Blux 架构收敛\n- 梳理博士大方向选题\n- 准备 12 月课程汇报与美签\n',
  '4-Resources/箴言/2026-11-22.md': '---\ntype: maxim\n---\n真正属于自己的心智不会被掌声或侮辱左右。\n',
  '4-Resources/箴言/2026-11-20.md': '---\ntype: maxim\n---\n想到就立刻去做。\n',
  [resourceMod.RESOURCE_MAP_PATH]: JSON.stringify({
    root: '资源 OS',
    groups: [{ id: 'g1', name: '算力与设备', color: '#4e8f73' }],
    nodes: [{ id: 'r1', text: 'Ye 工位', parent: { kind: 'group', key: 'g1' }, manual: 'Agent/3-协作/Ye/README.md' }]
  }),
  [ideaMod.IDEA_NODES_PATH]: JSON.stringify({
    version: 1, author: 'user',
    nodes: [
      { id: 'K0', parent: '', title: '经验、生命与智能', question: '', model: '', gap: '' },
      { id: 'K1', parent: 'K0', title: '神经与认知', question: '', model: '', gap: '' },
      { id: 'K11', parent: 'K1', title: '振荡与信息', question: '', model: '', gap: '' },
      { id: 'K2', parent: 'K0', title: '智能与模型', question: '', model: '', gap: '' }
    ]
  }),
  [`${ideaMod.IDEA_CARDS_DIR}/ID-01.md`]: '---\ntype: "idea"\nid: "ID-01"\ntitle: "旋转波与信息整合"\nstage: "prototype"\nactivity: "active"\nuser_priority: "unset"\nsuggested_priority: "P1"\nprimary_branch: "K11"\nnext_step: "检验跨脑区延迟"\n---\n\n# 旋转波与信息整合\n\n## 问题与价值\n\n慢波如何组织计算。\n',
  [`${ideaMod.IDEA_CARDS_DIR}/ID-02.md`]: '---\ntype: "idea"\nid: "ID-02"\ntitle: "小样本记忆索引"\nstage: "seed"\nactivity: "candidate"\nuser_priority: "P0"\nsuggested_priority: "P2"\nprimary_branch: "K2"\n---\n\n# 小样本记忆索引\n',
  [`${ideaMod.IDEA_CARDS_DIR}/ID-03.md`]: '---\ntype: "idea"\nid: "ID-03"\ntitle: "未归类火花"\nstage: "seed"\nactivity: "candidate"\nuser_priority: "unset"\nsuggested_priority: "unset"\nprimary_branch: "K0"\n---\n\n# 未归类火花\n'
};

test('sidebar matches exact requested grouping, sub-items under 首页, 读书日记 label, and drops 推进中的事', async () => {
  const env = makeEnv(DEFAULT_FILES);
  await env.view.refresh();
  const labels = env.root.querySelectorAll('.life-nav-label').map(n => n.textContent);
  assert.deepEqual(labels, ['日常', '记录与表达', '日记', '工作空间']);
  assert.equal(labels.includes('推进中的事'), false);

  const navItems = env.root.querySelectorAll('.life-nav-item').filter(n => n.dataset.route).map(n => ({
    route: n.dataset.route,
    sub: n.classList.contains('is-sub'),
    text: n.querySelectorAll('span').find(s => !s.classList.contains('life-icon') && !s.classList.contains('life-nav-count'))?.textContent
  }));
  assert.deepEqual(navItems, [
    { route: 'home', sub: false, text: '首页' },
    { route: 'matrix', sub: true, text: '待办四象限' },
    { route: 'todo', sub: true, text: '待办看板' },
    { route: 'handbook', sub: true, text: '手册' },
    { route: 'ideas', sub: true, text: '选题库' },
    { route: 'kgraph', sub: true, text: '知识图谱' },
    { route: 'now', sub: true, text: 'Now' },
    { route: 'scratch', sub: false, text: '随手记' },
    { route: 'collect', sub: false, text: '信息收集' },
    { route: 'maxim', sub: false, text: '箴言' },
    { route: 'blog', sub: false, text: 'Blog' },
    { route: 'experience', sub: false, text: '经验帖' },
    { route: 'journal', sub: false, text: '日记' },
    { route: 'phd', sub: false, text: '读博日记' },
    { route: 'love', sub: false, text: '恋爱日记' },
    { route: 'reading', sub: false, text: '读书日记' },
    { route: 'album', sub: false, text: '相册' },
    { route: 'system', sub: false, text: '系统与插件' }
  ]);
});

test('home renders Fleet-style composer + maxim + unbound 8-card SVG gallery preserving 6-card relative positions, and SnC/Blux/YeLab/ZengLab open dedicated two-sided mindmaps', async () => {
  const env = makeEnv(DEFAULT_FILES);
  const createdEntries = [];
  env.plugin.data.createEntry = async (kind, body) => { createdEntries.push({ kind, body }); };
  await env.view.refresh();
  await settle();

  // Fleet brand + serif greeting + real maxim quote loaded and cyclable
  assert.ok(env.root.querySelector('.jv-home-hero .jv-fleet-brand'));
  assert.ok(env.root.querySelector('.jv-home-hero .jv-fleet-greet'));
  const quoteBtn = env.root.querySelector('.jv-home-quote');
  assert.ok(quoteBtn);
  const firstQuote = quoteBtn.textContent;
  assert.match(firstQuote, /真正属于自己的心智|想到就立刻去做/);
  await quoteBtn.fire('click');
  assert.notEqual(quoteBtn.textContent, firstQuote);

  // Unbound direct children of .jv-hub-bento (no .jv-hub-col wrappers) in 4x2 order preserving the 6 cards' relative positions + YeLab & ZengLab
  const bento = env.root.querySelector('.jv-hub-bento');
  assert.ok(bento);
  assert.equal(env.root.querySelectorAll('.jv-hub-col').length, 0);
  const cards = bento.children.filter(c => c.classList.contains('jv-hub-card'));
  assert.deepEqual(
    cards.map(c => c.dataset.route),
    ['matrix', 'todo-snc', 'handbook', 'todo-yelab', 'todo', 'todo-blux', 'ideas', 'todo-zenglab']
  );
  assert.equal(env.root.querySelectorAll('.jv-hub-card').some(c => c.dataset.route === 'now'), false);
  assert.equal(cards[0].querySelectorAll('.jv-thumb-dot').length, 8);
  assert.ok(cards[1].querySelector('.jv-mini-tree'));
  assert.ok(cards[3].querySelector('.jv-mini-tree'));
  assert.ok(cards[7].querySelector('.jv-mini-tree'));

  // Fleet composer: default scratch mode submits on form submit, and switching pill to 箴言 submits to maxim
  const composer = env.root.querySelector('.jv-fleet-composer');
  const input = composer.querySelector('.jv-fleet-input');
  input.value = '一个刚想到的好点子';
  await composer.fire('submit');
  assert.deepEqual(createdEntries, [{ kind: 'scratch', body: '一个刚想到的好点子' }]);
  assert.equal(input.value, '');

  const maximPill = composer.querySelectorAll('.jv-fleet-pill').find(b => b.textContent.includes('箴言'));
  await maximPill.fire('click');
  input.value = '慢就是稳，稳就是快。';
  await composer.fire('submit');
  assert.deepEqual(createdEntries[1], { kind: 'maxim', body: '慢就是稳，稳就是快。' });

  // Regression: 待办 pill creates directly under Default category (待办/Default + Agent/2-Agent生成/Default) instead of Agent系统/个人网站与数据
  const createdTodos = [];
  env.plugin.todos.categories = () => ['Agent系统/个人网站与数据', 'BluxOb/Witness-Engine', '生活/住', '课程'];
  env.plugin.todos.create = async payload => { createdTodos.push(payload); };
  const todoPill = composer.querySelectorAll('.jv-fleet-pill').find(b => b.textContent.includes('待办'));
  await todoPill.fire('click');
  input.value = 'ARAS相关的意识状态level的paper';
  await composer.fire('submit');
  await settle();
  assert.equal(createdTodos.length, 1);
  assert.equal(createdTodos[0].title, 'ARAS相关的意识状态level的paper');
  assert.equal(createdTodos[0].category, 'Default');
  assert.deepEqual(env.errors, []);

  // 链接 pill: parses URL in any position and saves via collections.create
  const savedLinks = [];
  env.plugin.collections = { create: async payload => { savedLinks.push(payload); return { ...payload, title: payload.title || payload.url }; } };
  const linkPill = composer.querySelectorAll('.jv-fleet-pill').find(b => b.textContent.includes('链接'));
  assert.ok(linkPill, 'home composer must render 链接 pill');
  await linkPill.fire('click');
  input.value = '神经波综述\n第一行说明\n第二行说明\nhttps://example.com/review';
  await composer.fire('submit');
  await settle();
  assert.deepEqual(savedLinks, [{ url: 'https://example.com/review', title: '神经波综述', notes: '第一行说明\n第二行说明', tags: [] }]);
  assert.equal(input.value, '');
  // Missing URL keeps draft intact and reports error
  input.value = '忘记贴链接的标题\n内容';
  await composer.fire('submit');
  await settle();
  assert.equal(input.value, '忘记贴链接的标题\n内容');
  assert.equal(savedLinks.length, 1);
  assert.ok(env.notices.some(n => String(n).includes('未检测到有效链接')));
  input.value = '';

  // Re-query gallery after refresh triggered by todo creation
  const cardsAfter = env.root.querySelectorAll('.jv-hub-bento .jv-hub-card');

  // Click SnC card -> dedicated SnC two-sided mindmap with only SnC tasks
  await cardsAfter.find(c => c.dataset.route === 'todo-snc').fire('click');
  assert.equal(env.view.route, 'todo-snc');
  const sncStage = env.root.querySelector('.jv-scoped-tree .jv-map-stage');
  const sncRoot = sncStage.querySelector(':scope > .jv-tree-root');
  assert.ok(sncRoot && sncRoot.textContent.includes('SnC'));
  assert.ok(sncStage.querySelector(':scope > .jv-tree-branches'));
  assert.equal(env.root.querySelectorAll('.jv-scoped-tree .jv-card').length, 2);
  assert.deepEqual(
    env.root.querySelectorAll('.jv-scoped-cat').map(n => n.dataset.category).sort(),
    ['SnC/学习与交流', 'SnC/课题与任务']
  );
  // Folding a SnC category persists to todoCollapsed
  await env.root.querySelector('.jv-scoped-cat[data-category="SnC/课题与任务"] .jv-map-fold').fire('click');
  assert.ok(env.plugin.settings.todoCollapsed.includes('SnC/课题与任务'));

  // Switch via header scope tab to Blux -> dedicated Blux two-sided mindmap with both Blux & BluxOb cards
  const bluxTab = env.root.querySelectorAll('.jv-view-tab').find(b => b.textContent === 'Blux');
  await bluxTab.fire('click');
  assert.equal(env.view.route, 'todo-blux');
  assert.ok(env.root.querySelector('.jv-scoped-tree .jv-tree-root').textContent.includes('Blux'));
  assert.equal(env.root.querySelectorAll('.jv-scoped-tree .jv-card').length, 2);
  assert.deepEqual(
    env.root.querySelectorAll('.jv-scoped-cat').map(n => n.dataset.category).sort(),
    ['Blux/公司与战略', 'BluxOb/Witness-Engine']
  );

  // Switch via header scope tab to YeLab -> dedicated YeLab mindmap with PhD-轮转-1-Ye cards (isolated from research notes)
  const yelabTab = env.root.querySelectorAll('.jv-view-tab').find(b => b.textContent === 'YeLab');
  await yelabTab.fire('click');
  assert.equal(env.view.route, 'todo-yelab');
  const yelabRoot = env.root.querySelector('.jv-scoped-tree .jv-tree-root');
  assert.ok(yelabRoot && yelabRoot.textContent.includes('YeLab'));
  assert.equal(yelabRoot.dataset.scopeDomain, 'yelab');
  assert.equal(env.root.querySelectorAll('.jv-scoped-tree .jv-card').length, 1);
  assert.deepEqual(env.root.querySelectorAll('.jv-scoped-cat').map(n => n.dataset.category), ['PhD-轮转-1-Ye']);

  // Switch via header scope tab to ZengLab -> dedicated ZengLab mindmap with PhD-轮转-3-Zeng cards
  const zengTab = env.root.querySelectorAll('.jv-view-tab').find(b => b.textContent === 'ZengLab');
  await zengTab.fire('click');
  assert.equal(env.view.route, 'todo-zenglab');
  const zengRoot = env.root.querySelector('.jv-scoped-tree .jv-tree-root');
  assert.ok(zengRoot && zengRoot.textContent.includes('ZengLab'));
  assert.equal(zengRoot.dataset.scopeDomain, 'zenglab');
  assert.equal(env.root.querySelectorAll('.jv-scoped-tree .jv-card').length, 1);
  assert.deepEqual(env.root.querySelectorAll('.jv-scoped-cat').map(n => n.dataset.category), ['PhD-轮转-3-Zeng']);

  // Navigate back to home and click YeLab / ZengLab cards directly
  env.view.navigate('home');
  await env.root.querySelectorAll('.jv-hub-bento .jv-hub-card').find(c => c.dataset.route === 'todo-yelab').fire('click');
  assert.equal(env.view.route, 'todo-yelab');
  env.view.navigate('home');
  await env.root.querySelectorAll('.jv-hub-bento .jv-hub-card').find(c => c.dataset.route === 'todo-zenglab').fire('click');
  assert.equal(env.view.route, 'todo-zenglab');
});

test('ideas mindmap and list render branches/cards, persist collapsed state, edit priority without touching suggested_priority, and support drag & Tab notes', async () => {
  const env = makeEnv(DEFAULT_FILES);
  env.view.route = 'ideas';
  await env.view.refresh();

  assert.equal(env.root.querySelector('.jv-tree-root').textContent.includes('经验、生命与智能'), true);
  // Regression check: root and .jv-tree-branches must be direct children of .jv-map-stage so CSS 3-column left|center|right grid applies
  const stage = env.root.querySelector('.jv-idea-tree .jv-map-stage');
  const rootEl = stage.querySelector(':scope > .jv-tree-root');
  assert.ok(rootEl);
  assert.ok(rootEl.querySelector('.jv-tree-count'));
  assert.ok(stage.querySelector(':scope > .jv-tree-branches'));
  assert.equal(env.root.querySelectorAll('.jv-idea-card').length, 3);
  assert.ok(env.root.querySelector('[data-idea-branch="__unassigned"]'));

  // Fold K1 branch and verify persistence across reload
  const k1Fold = env.root.querySelector('[data-idea-branch="K1"] .jv-map-fold');
  await k1Fold.fire('click');
  assert.ok(env.plugin.settings.ideaCollapsed.includes('branch:K1'));

  const view2 = new env.LifeView({}, env.plugin);
  view2.route = 'ideas';
  await view2.refresh();
  assert.equal(view2.contentEl.querySelector('.jv-idea-branch[data-idea-branch="K1"]').classList.contains('is-collapsed'), true);

  // Switch back to first view, unfold K1, open IdeaDetailModal and set userPriority = P0
  await k1Fold.fire('click');
  assert.equal(env.plugin.settings.ideaCollapsed.includes('branch:K1'), false);
  const detailBtn = env.root.querySelector('[data-idea-id="ID-01"] .jv-card-detail');
  await detailBtn.fire('click');
  const modal = env.openedModals.at(-1);
  assert.ok(modal);
  const p0Btn = modal.contentEl.querySelectorAll('button').find(b => b.textContent === 'P0');
  await p0Btn.fire('click');
  const rawAfter = env.files.get(`${ideaMod.IDEA_CARDS_DIR}/ID-01.md`).content;
  assert.match(rawAfter, /user_priority: "P0"/);
  assert.match(rawAfter, /suggested_priority: "P1"/);

  // Drag ID-01 onto K2 branch -> moves primary_branch on disk
  const cardEl = env.root.querySelector('[data-idea-id="ID-01"]');
  const k2Head = env.root.querySelector('.jv-idea-branch[data-idea-branch="K2"] .jv-mind-domain-head');
  await cardEl.fire('dragstart');
  await k2Head.fire('dragover');
  await k2Head.fire('drop');
  assert.match(env.files.get(`${ideaMod.IDEA_CARDS_DIR}/ID-01.md`).content, /primary_branch: "K2"/);

  // Keyboard Tab on K2 branch creates a brainstorm note saved to 导图节点.json
  const k2HeadFresh = env.root.querySelector('.jv-idea-branch[data-idea-branch="K2"] .jv-mind-domain-head');
  env.view.ideaSelect(k2HeadFresh, { reveal: false });
  await env.root.querySelector('.jv-idea-tree').fire('keydown', { key: 'Tab' });
  const input = env.root.querySelector('.jv-map-input');
  assert.ok(input);
  input.value = '新的脑暴分支';
  await input.fire('keydown', { key: 'Enter' });
  assert.match(env.files.get(ideaMod.IDEA_MAP_PATH).content, /新的脑暴分支/);

  // Switch to list view and verify priority filtering
  const listTab = env.root.querySelectorAll('.jv-view-tab').find(b => b.textContent === '列表');
  await listTab.fire('click');
  assert.ok(env.root.querySelector('.jv-idea-list'));
  assert.equal(env.root.querySelectorAll('.jv-idea-list-row').length, 3);
  const p0Filter = env.root.querySelectorAll('.jv-idea-filters button').find(b => b.textContent === 'P0');
  await p0Filter.fire('click');
  assert.equal(env.root.querySelectorAll('.jv-idea-list-row').length, 2); // ID-01 (now P0) and ID-02 (P0)
  assert.deepEqual(env.errors, []);
});

test('calendar button toggles sidebar open and closed, and collapsed sidebar uses single-column grid', async () => {
  const env = makeEnv(DEFAULT_FILES);
  const rightSplit = { collapsed: true, collapse() { this.collapsed = true; } };
  const otherLeaf = { id: 'other' };
  const calLeaf = { id: 'cal', getRoot: () => rightSplit, parent: { children: [otherLeaf, null], currentTab: 1 } };
  calLeaf.parent.children[1] = calLeaf;
  let reveals = 0;
  env.plugin.app.workspace.rightSplit = rightSplit;
  env.plugin.app.workspace.getLeavesOfType = type => (type === 'calendar' ? [calLeaf] : []);
  env.plugin.app.workspace.revealLeaf = async leaf => { if (leaf === calLeaf) { reveals++; rightSplit.collapsed = false; calLeaf.parent.currentTab = 1; } };

  // 1) Collapsed -> opens calendar
  await env.view.calendar();
  assert.equal(reveals, 1);
  assert.equal(rightSplit.collapsed, false);

  // 2) Visible & active -> collapses right sidebar
  await env.view.calendar();
  assert.equal(rightSplit.collapsed, true);

  // 3) Sidebar expanded on another tab -> reveals calendar instead of collapsing
  rightSplit.collapsed = false;
  calLeaf.parent.currentTab = 0;
  await env.view.calendar();
  assert.equal(reveals, 2);
  assert.equal(rightSplit.collapsed, false);
  assert.equal(calLeaf.parent.currentTab, 1);

  // CSS regression: collapsed sidebar with display:none must not put .life-main into a 0px column
  const css = fs.readFileSync(__dirname + '/styles.css', 'utf8');
  assert.doesNotMatch(css, /\.life-shell\.is-sidebar-collapsed\s*\{\s*grid-template-columns:\s*0\b/);
  assert.match(css, /\.life-shell\.is-sidebar-collapsed\s*\{\s*grid-template-columns:\s*minmax\(0,\s*1fr\)/);
});

test('SnC and Blux scoped mindmaps support Enter to create first-level sibling nodes, Tab for children, and sync with domain notes', async () => {
  const env = makeEnv(DEFAULT_FILES);
  const savedSnapshots = [];
  env.plugin.todos.mapMeta = {
    placements: {}, aliases: {}, labels: [], categoryDomains: {},
    domains: [{ id: 'dmwncu0zl2iv', name: 'SnC', prefixes: ['SnC'], color: '#2a9d8f', proposed: false }],
    order: { 'domain:dmwncu0zl2iv': ['category:SnC/学习与交流', 'category:SnC/课题与任务'] },
    removedCategories: [], removedDomains: []
  };
  env.plugin.todos.saveNotes = async nodes => { savedSnapshots.push(JSON.parse(JSON.stringify(nodes))); };

  env.view.route = 'todo-snc';
  await env.view.refresh();

  // 1) Select first-level SnC category `学习与交流` -> sibling + button is visible -> Enter creates first-level sibling node
  const learnHead = env.root.querySelector('.jv-scoped-cat[data-category="SnC/学习与交流"] .jv-mind-domain-head');
  assert.ok(learnHead);
  env.view.mapSelect(learnHead, { reveal: false });
  assert.equal(env.view.todoMap.addSib.hidden, false);
  assert.equal(env.view.todoMap.addChild.hidden, false);

  await env.root.querySelector('.jv-scoped-tree').fire('keydown', { key: 'Enter' });
  const input1 = env.root.querySelector('.jv-map-input');
  assert.ok(input1, 'Enter on SnC first-level branch must open inline editor');
  input1.value = '实验记录';
  await input1.fire('keydown', { key: 'Enter' });
  await settle();

  const note1 = env.view.todoNotes.find(n => n.text === '实验记录');
  assert.ok(note1);
  assert.deepEqual({ ...note1.parent }, { kind: 'domain', key: 'dmwncu0zl2iv' });
  assert.equal(savedSnapshots.length, 1);
  assert.ok(env.plugin.todos.mapMeta.order['domain:dmwncu0zl2iv'].includes('note:' + note1.id));
  const scopedNote1 = env.root.querySelector(`.jv-scoped-note[data-note-id="${note1.id}"]`);
  assert.ok(scopedNote1, 'new first-level SnC note renders as .jv-scoped-note branch');
  assert.deepEqual({ ...env.view.todoSel }, { kind: 'note', key: note1.id });
  assert.equal(env.view.mapNoteCategory(note1), 'SnC/课题与任务');

  // 2) With the new first-level SnC note selected, Tab creates a child note under it
  await env.root.querySelector('.jv-scoped-tree').fire('keydown', { key: 'Tab' });
  const input2 = env.root.querySelector('.jv-map-input');
  assert.ok(input2, 'Tab on first-level .jv-scoped-note must open child inline editor');
  input2.value = '双光子成像';
  await input2.fire('keydown', { key: 'Enter' });
  await settle();

  const childNote = env.view.todoNotes.find(n => n.text === '双光子成像');
  assert.ok(childNote);
  assert.deepEqual({ ...childNote.parent }, { kind: 'note', key: note1.id });
  assert.ok(env.root.querySelector(`.jv-scoped-note[data-note-id="${note1.id}"] .jv-note[data-note-id="${childNote.id}"]`));

  // 3) Select the first-level .jv-scoped-note again and press Enter -> creates another sibling first-level note under SnC
  const scopedHead1 = env.root.querySelector(`.jv-scoped-note[data-note-id="${note1.id}"] .jv-mind-domain-head`);
  env.view.mapSelect(scopedHead1, { reveal: false });
  await env.root.querySelector('.jv-scoped-tree').fire('keydown', { key: 'Enter' });
  const input3 = env.root.querySelector('.jv-map-input');
  assert.ok(input3, 'Enter on first-level .jv-scoped-note must create another sibling');
  input3.value = '组会汇报';
  await input3.fire('keydown', { key: 'Enter' });
  await settle();

  const note2 = env.view.todoNotes.find(n => n.text === '组会汇报');
  assert.ok(note2);
  assert.deepEqual({ ...note2.parent }, { kind: 'domain', key: 'dmwncu0zl2iv' });
  assert.equal(env.root.querySelectorAll('.jv-scoped-note').length, 2);

  // 4) Deleting a first-level scoped note selects SnC root
  await env.view.deleteMapNote(note2);
  assert.deepEqual({ ...env.view.todoSel }, { kind: 'root', key: 'root' });
  assert.equal(env.root.querySelectorAll('.jv-scoped-note').length, 1);

  // 5) Pressing Enter on SnC root also creates a first-level branch node
  await env.root.querySelector('.jv-scoped-tree').fire('keydown', { key: 'Enter' });
  const inputRoot = env.root.querySelector('.jv-map-input');
  assert.ok(inputRoot);
  inputRoot.value = '轮转总结';
  await inputRoot.fire('keydown', { key: 'Enter' });
  await settle();
  assert.ok(env.view.todoNotes.some(n => n.text === '轮转总结' && n.parent.key === 'dmwncu0zl2iv'));

  // 6) Blux scoped mindmap: Enter on first-level Blux branch creates sibling under domain:blux
  env.view.navigate('todo-blux');
  const bluxHead = env.root.querySelector('.jv-scoped-cat .jv-mind-domain-head');
  env.view.mapSelect(bluxHead, { reveal: false });
  await env.root.querySelector('.jv-scoped-tree').fire('keydown', { key: 'Enter' });
  const inputBlux = env.root.querySelector('.jv-map-input');
  assert.ok(inputBlux);
  inputBlux.value = 'Q4 产品路线';
  await inputBlux.fire('keydown', { key: 'Enter' });
  await settle();

  const bluxNote = env.view.todoNotes.find(n => n.text === 'Q4 产品路线');
  assert.ok(bluxNote);
  assert.deepEqual({ ...bluxNote.parent }, { kind: 'domain', key: 'blux' });
  assert.equal(env.view.mapNoteCategory(bluxNote), 'Blux');
  assert.deepEqual(env.errors, []);
});

test('completed todos stay visible with strikethrough by configurable window/cutoff, reset independently per board, and support right-click single hide', async () => {
  const env = makeEnv(DEFAULT_FILES);
  const fmtOffset = deltaDays => {
    const d = new Date();
    const t = new Date(d.getFullYear(), d.getMonth(), d.getDate() + deltaDays);
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  };
  const d2 = fmtOffset(-2), d9 = fmtOffset(-9), d20 = fmtOffset(-20);
  const list = [
    { path: 'SnC/待办/课题与任务/进行中.md', title: '进行中任务', category: 'SnC/课题与任务', domain: 'research', status: 'doing', due: '', importance: 80, summary: '', updated: d2 },
    { path: 'SnC/待办/课题与任务/本周完成.md', title: '本周完成项', category: 'SnC/课题与任务', domain: 'research', status: 'done', due: '', importance: 70, summary: '', updated: d2 },
    { path: 'SnC/待办/学习与交流/九天前完成.md', title: '九天前完成项', category: 'SnC/学习与交流', domain: 'research', status: 'done', due: '', importance: 60, summary: '', updated: d9 },
    { path: 'SnC/待办/行政/二十天前完成.md', title: '二十天前完成项', category: 'SnC/行政', domain: 'research', status: 'done', due: '', importance: 50, summary: '', updated: d20 },
    { path: '待办/Blux/公司与战略/周三汇报项.md', title: 'Blux周三汇报项', category: 'Blux/公司与战略', domain: 'blux', status: 'done', due: '', importance: 80, summary: '', updated: d2 },
    { path: '待办/Blux/公司与战略/Blux待办.md', title: 'Blux进行中', category: 'Blux/公司与战略', domain: 'blux', status: 'todo', due: '', importance: 75, summary: '', updated: d2 }
  ];
  env.plugin.todos.list = async () => list;
  env.plugin.todos.setStatus = async () => {};

  // 1) Default 7-day window on SnC: shows open + 2-day done (strikethrough), hides 9-day & 20-day done
  env.view.route = 'todo-snc';
  await env.view.refresh();
  const sncTitles = () => env.root.querySelectorAll('.jv-scoped-tree .jv-card-open').map(n => n.textContent);
  const cardByPath = p => env.root.querySelectorAll('.jv-scoped-tree .jv-card').find(n => n.dataset.todoPath === p);
  assert.deepEqual(sncTitles().sort(), ['本周完成项', '进行中任务']);
  assert.ok(cardByPath('SnC/待办/课题与任务/本周完成.md').classList.contains('is-done'));
  assert.ok(cardByPath('SnC/待办/课题与任务/本周完成.md').querySelector('.jv-check.is-checked'));
  assert.ok(env.root.querySelector('.jv-done-reset').textContent.includes('已汇报 · 1'));

  // 2) Switch SnC to 10-day window -> 9-day done card appears, 20-day still hidden
  await env.root.querySelector('.jv-done-trigger').fire('click');
  const opt10 = env.root.querySelectorAll('.jv-done-opt').find(b => b.textContent === '近 10 天');
  await opt10.fire('click');
  assert.deepEqual(sncTitles().sort(), ['九天前完成项', '本周完成项', '进行中任务']);
  assert.ok(env.root.querySelector('.jv-done-reset').textContent.includes('已汇报 · 2'));

  // 3) Right-click on single completed card -> 隐藏此已完成项 hides ONLY that card
  const nineDayCard = cardByPath('SnC/待办/学习与交流/九天前完成.md');
  await nineDayCard.fire('contextmenu');
  const menu = env.openedMenus.at(-1);
  const hideItem = menu.items.find(i => i.title === '隐藏此已完成项');
  assert.ok(hideItem, 'right-click menu on retained done card must offer 隐藏此已完成项');
  hideItem.cb();
  assert.deepEqual(sncTitles().sort(), ['本周完成项', '进行中任务']);

  // 4) Custom cutoff date picker: open popover and set cutoff to 20 days ago -> shows 20-day done item too
  await env.root.querySelector('.jv-done-trigger').fire('click');
  const dateInput = env.root.querySelector('.jv-done-date');
  dateInput.value = d20;
  await dateInput.fire('change');
  assert.deepEqual(sncTitles().sort(), ['二十天前完成项', '本周完成项', '进行中任务']);

  // 5) Monday report reset on SnC: hides ALL currently shown completed items on SnC, WITHOUT affecting Blux!
  await env.root.querySelector('.jv-done-reset').fire('click');
  assert.deepEqual(sncTitles(), ['进行中任务']);
  assert.equal(env.root.querySelector('.jv-done-reset'), undefined);

  // Switch to Blux (Wednesday report): Blux completed card is STILL retained independently!
  env.view.navigate('todo-blux');
  const bluxTitles = () => env.root.querySelectorAll('.jv-scoped-tree .jv-card-open').map(n => n.textContent);
  assert.deepEqual(bluxTitles().sort(), ['Blux周三汇报项', 'Blux进行中']);

  // 6) Back on SnC: checking a new task AFTER reset keeps the newly completed task visible with strikethrough!
  env.view.navigate('todo-snc');
  const openCheck = cardByPath('SnC/待办/课题与任务/进行中.md').querySelector('.jv-check');
  await openCheck.fire('click');
  assert.deepEqual(sncTitles(), ['进行中任务']);
  assert.ok(cardByPath('SnC/待办/课题与任务/进行中.md').classList.contains('is-done'));
  assert.ok(env.root.querySelector('.jv-done-reset').textContent.includes('已汇报 · 1'));

  // 7) Clicking checked circle un-completes back to todo
  await cardByPath('SnC/待办/课题与任务/进行中.md').querySelector('.jv-check.is-checked').fire('click');
  assert.equal(env.view.todos.find(t => t.path === 'SnC/待办/课题与任务/进行中.md').status, 'todo');
  assert.deepEqual(env.errors, []);
});

test('home loads all maxims without 20-item cap and picks randomly on visit and click', async () => {
  const manyFiles = { ...DEFAULT_FILES };
  for (let i = 1; i <= 25; i++) {
    manyFiles[`4-Resources/箴言/m-${String(i).padStart(2, '0')}.md`] = `---\ntype: maxim\n---\n第 ${i} 条箴言。\n`;
  }
  const env = makeEnv(manyFiles);
  await env.view.refresh();
  await settle();
  assert.equal(env.view.homeQuotes.length, 27); // 2 default + 25 extra, none truncated
  const btnEl = env.root.querySelector('.jv-home-quote');
  const seen = new Set([btnEl.textContent]);
  for (let k = 0; k < 6; k++) {
    const before = btnEl.textContent;
    await btnEl.fire('click');
    assert.notEqual(btnEl.textContent, before, 'clicking quote must switch to a different maxim');
    seen.add(btnEl.textContent);
  }
  assert.ok(seen.size >= 3);
  // Navigating away and back to home picks a different maxim
  const beforeNav = btnEl.textContent;
  env.view.navigate('todo');
  env.view.navigate('home');
  await settle();
  const afterNav = env.root.querySelector('.jv-home-quote').textContent;
  assert.notEqual(afterNav, beforeNav);
  // Clicking the top-right 刷新 button on home also picks a fresh maxim
  await env.view.manualRefresh();
  await settle();
  assert.notEqual(env.root.querySelector('.jv-home-quote').textContent, afterNav, 'manualRefresh on home must pick a fresh maxim');
});

test('todo mindmap text nodes render clickable [[wikilinks]] and URLs while preserving raw syntax on inline edit', async () => {
  const env = makeEnv(DEFAULT_FILES);
  const openedLinks = [];
  env.plugin.app.workspace.openLinkText = async (target, src, mode) => { openedLinks.push({ target, src, mode }); };
  env.plugin.todos.loadNotes = async () => [
    { id: 'n_wish', text: '[[心愿单]]', parent: { kind: 'category', key: 'SnC/学习与交流' } }
  ];
  env.view.route = 'todo-snc';
  await env.view.refresh();

  const noteHead = env.root.querySelectorAll('.jv-note-head').find(n => n.dataset.noteId === 'n_wish');
  assert.ok(noteHead);
  const link = noteHead.querySelector('a.jv-inline-link.is-wiki');
  assert.ok(link, '[[心愿单]] must render as clickable .jv-inline-link');
  assert.equal(link.textContent, '心愿单');
  await link.fire('click');
  assert.deepEqual(openedLinks, [{ target: '心愿单', src: 'SnC/SnC.md', mode: 'tab' }]);

  // Right-click menu exposes 打开链接：心愿单
  await noteHead.fire('contextmenu');
  const menu = env.openedMenus.at(-1);
  assert.ok(menu.items.some(i => i.title === '打开链接：心愿单'));

  // Inline edit (F2) preserves raw [[心愿单]] text
  env.view.mapSelect(noteHead, { reveal: false });
  await env.root.querySelector('.jv-scoped-tree').fire('keydown', { key: 'F2' });
  const editInput = env.root.querySelector('.jv-map-input');
  assert.ok(editInput);
  assert.equal(editInput.value, '[[心愿单]]');
});

test('mindmap collapsed state and doneRetention sync across Mac and iPad via vault JSON files', async () => {
  // Shared iCloud vault storage between Mac and iPad instances
  const shared = {
    ...DEFAULT_FILES,
    '待办/导图节点.json': JSON.stringify({ nodes: [], placements: {}, aliases: {} })
  };
  const envMac = makeEnv(shared);
  // Wire real TodoData adapter backed by envMac.files
  const wireSharedAdapter = (env, sharedFiles) => {
    const adapter = {
      async exists(p) { return sharedFiles.has(p); },
      async read(p) { return sharedFiles.get(p).content; },
      async write(p, content) {
        if (sharedFiles.has(p)) sharedFiles.get(p).content = content;
        else sharedFiles.set(p, { path: p, basename: p.split('/').pop(), extension: 'json', stat: { mtime: Date.now() }, content });
      }
    };
    env.plugin.app.vault.adapter = adapter;
    const realTodos = new todoService.TodoData(env.plugin.app, { includeBlux: false });
    const listStub = env.plugin.todos.list;
    realTodos.list = listStub;
    env.plugin.todos = realTodos;
  };
  wireSharedAdapter(envMac, envMac.files);

  // 1. Mac folds todo domain, resource group, and idea branch + resets SnC doneRetention
  envMac.view.route = 'todo';
  await envMac.view.refresh();
  const acadDomain = envMac.root.querySelectorAll('.jv-mind-domain').find(d => d.dataset.domain === 'academic');
  await acadDomain.querySelector('.jv-map-fold').fire('click');
  envMac.view.resetReportedDone('snc');

  envMac.view.navigate('handbook');
  const resGroup = envMac.root.querySelectorAll('.jv-res-group').find(g => g.dataset.resGroup === 'g1');
  await resGroup.querySelector('.jv-map-fold').fire('click');

  envMac.view.navigate('ideas');
  const ideaBranch = envMac.root.querySelectorAll('.jv-idea-branch').find(b => b.dataset.ideaBranch === 'K1');
  await ideaBranch.querySelector('.jv-map-fold').fire('click');

  await envMac.view.flushVaultMapSaves();

  // 2. Simulate iPad (completely fresh settings with empty *Collapsed arrays!) reading the synced vault files
  const syncedSnapshot = Object.fromEntries([...envMac.files.entries()].map(([k, v]) => [k, v.content]));
  const envIpad = makeEnv(syncedSnapshot);
  wireSharedAdapter(envIpad, envIpad.files);
  assert.deepEqual(envIpad.plugin.settings.todoCollapsed, []);
  assert.deepEqual(envIpad.plugin.settings.resourceCollapsed, []);
  assert.deepEqual(envIpad.plugin.settings.ideaCollapsed, []);

  envIpad.view.route = 'todo';
  await envIpad.view.refresh();
  assert.equal(envIpad.root.querySelectorAll('.jv-mind-domain').find(d => d.dataset.domain === 'academic').classList.contains('is-collapsed'), true, 'iPad todo mindmap syncs folded domain');
  assert.ok(envIpad.view.doneRule('snc').resetAt > 0, 'iPad syncs SnC reported resetAt');

  envIpad.view.navigate('handbook');
  assert.equal(envIpad.root.querySelectorAll('.jv-res-group').find(g => g.dataset.resGroup === 'g1').classList.contains('is-collapsed'), true, 'iPad handbook mindmap syncs folded group');

  envIpad.view.navigate('ideas');
  assert.equal(envIpad.root.querySelectorAll('.jv-idea-branch').find(b => b.dataset.ideaBranch === 'K1').classList.contains('is-collapsed'), true, 'iPad ideas mindmap syncs folded branch');

  // 3. Mac unfolds domain:academic (collapsed becomes []) -> iPad syncs and unfolds it live
  envMac.view.navigate('todo');
  await envMac.root.querySelectorAll('.jv-mind-domain').find(d => d.dataset.domain === 'academic').querySelector('.jv-map-fold').fire('click');
  await envMac.view.flushVaultMapSaves();
  envIpad.files.get('待办/导图节点.json').content = envMac.files.get('待办/导图节点.json').content;
  envIpad.view.route = 'todo';
  await envIpad.view.refresh();
  assert.equal(envIpad.root.querySelectorAll('.jv-mind-domain').find(d => d.dataset.domain === 'academic').classList.contains('is-collapsed'), false, 'iPad reflects Mac unfold');

  // 4. Legacy migration: Mac has old data.json todoCollapsed while vault JSON has no collapsed field yet
  const envLegacy = makeEnv({ ...DEFAULT_FILES, '待办/导图节点.json': JSON.stringify({ nodes: [] }) });
  wireSharedAdapter(envLegacy, envLegacy.files);
  envLegacy.plugin.settings.todoCollapsed = ['domain:blux'];
  envLegacy.view.todoCollapsed = new Set(['domain:blux']);
  await envLegacy.view.refresh();
  await envLegacy.view.flushVaultMapSaves();
  const migrated = JSON.parse(envLegacy.files.get('待办/导图节点.json').content);
  assert.deepEqual(migrated.collapsed, ['domain:blux'], 'legacy non-empty data.json folds migrate once into vault JSON');
});

test('home composer highlights #tags live, ignores pure numbers/URLs, supports # autocomplete, and clears highlight on submit', async () => {
  const env = makeEnv(DEFAULT_FILES);
  const created = [];
  env.plugin.data.createEntry = async (kind, body) => { created.push({ kind, body }); };
  env.plugin.app.metadataCache = {
    getTags: () => ({ '#毕业去向': 4, '#毕业论文': 2, '#PhD/科研': 5 })
  };
  await env.view.refresh();

  const input = env.root.querySelector('.jv-fleet-input');
  const backdrop = env.root.querySelector('.jv-tag-backdrop');
  const suggest = env.root.querySelector('.jv-tag-suggest');
  assert.ok(input && backdrop && suggest);

  // Typing #毕业 triggers tag highlight AND autocomplete suggestions
  input.value = '#毕业';
  input.selectionStart = input.selectionEnd = input.value.length;
  await input.fire('input');
  assert.equal(input.classList.contains('has-tag-hl'), true);
  assert.deepEqual(backdrop.querySelectorAll('mark.jv-tag-hl').map(m => m.textContent), ['#毕业']);
  assert.equal(suggest.hidden, false);
  assert.deepEqual(suggest.querySelectorAll('.jv-tag-opt-name').map(n => n.textContent), ['#毕业去向', '#毕业论文']);

  // Pressing Enter while autocomplete is open selects #毕业去向 instead of submitting the form
  await input.fire('keydown', { key: 'Enter' });
  assert.equal(input.value, '#毕业去向 ');
  assert.equal(created.length, 0, 'Enter with tag menu open must accept tag, not submit');
  assert.equal(suggest.hidden, true);
  assert.deepEqual(backdrop.querySelectorAll('mark.jv-tag-hl').map(m => m.textContent), ['#毕业去向']);

  // Pure numbers (#2026) and URL fragments are NOT highlighted as tags, while real tags are
  input.value = '#毕业去向 浙江钱塘高等研究院 曹颖 #2026 https://a.com/#sec';
  input.selectionStart = input.selectionEnd = input.value.length;
  await input.fire('input');
  assert.deepEqual(backdrop.querySelectorAll('mark.jv-tag-hl').map(m => m.textContent), ['#毕业去向']);

  // Submitting clears both input and tag backdrop highlight
  await input.fire('keydown', { key: 'Enter' });
  assert.equal(created.length, 1);
  assert.equal(created[0].body, '#毕业去向 浙江钱塘高等研究院 曹颖 #2026 https://a.com/#sec');
  assert.equal(input.value, '');
  assert.equal(input.classList.contains('has-tag-hl'), false);
  assert.equal(backdrop.querySelectorAll('mark.jv-tag-hl').length, 0);
});
