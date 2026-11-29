'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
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
  setAttribute(key, value) { this.attrs[key] = String(value); }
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
    return node => parts.some(part => {
      if (part.startsWith(':scope > ')) return node.parentElement === this && part.slice(9).split(/(?=\.)/).every(p => node.matches(p));
      if (part.startsWith('[')) return node.matches(part);
      return part.split(/(?=\.)/).every(p => node.matches(p));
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
      if (event.stopped || !['click', 'keydown', 'input', 'contextmenu', 'dragstart', 'dragend', 'dragover', 'drop', 'paste'].includes(type)) break;
    }
    await Promise.all(pending); await settle(); return event;
  }
}

function makeEnv(initialFiles = {}, initialMap = null) {
  const files = new Map();
  const folders = new Set();
  for (const [p, content] of Object.entries(initialFiles)) {
    files.set(p, { path: p, basename: p.split('/').pop().replace(/\.md$/i, ''), extension: p.split('.').pop(), stat: { mtime: 1000 }, content });
    const parts = p.split('/').slice(0, -1);
    let cur = '';
    for (const seg of parts) { cur += (cur ? '/' : '') + seg; folders.add(cur); }
  }
  const vault = {
    getAbstractFileByPath(p) { return files.get(p) || (folders.has(p) ? { path: p, children: [] } : null); },
    getMarkdownFiles() { return [...files.values()].filter(f => f.extension === 'md'); },
    async read(file) { return files.get(file.path).content; },
    async modify(file, content) { files.get(file.path).content = content; },
    async createFolder(p) { folders.add(p); },
    async create(p, content) { const f = { path: p, basename: p.split('/').pop().replace(/\.md$/i, ''), extension: p.split('.').pop(), stat: { mtime: Date.now() }, content }; files.set(p, f); return f; }
  };

  const root = new Node(), openedModals = [], menus = [], notices = [], openedFiles = [], errors = [];
  const shell = class {};
  class Component { load() {} unload() {} }
  class Modal {
    constructor(app) { this.app = app; this.contentEl = new Node('div', root.ownerDocument); this.modalEl = new Node('div', root.ownerDocument); }
    open() { openedModals.push(this); this.onOpen(); return this; }
    close() { this.closed = true; this.onClose?.(); }
  }
  class Menu {
    constructor() { this.items = []; }
    addItem(fn) {
      const item = { title: '', icon: '', cb: null, setTitle(t) { this.title = t; return this; }, setIcon(i) { this.icon = i; return this; }, onClick(cb) { this.cb = cb; return this; } };
      fn(item); this.items.push(item); return this;
    }
    addSeparator() { return this; }
    showAtMouseEvent() { menus.push(this); }
    showAtPosition() { menus.push(this); }
  }

  const module = { exports: {} };
  vm.runInNewContext(require('./build.cjs').readUiBundle() + '\nmodule.exports={LifeView,ResourceManualPickerModal};', {
    module,
    require: () => ({
      Plugin: shell, ItemView: shell, Modal, Menu, Component, PluginSettingTab: shell,
      Notice: class { constructor(v) { notices.push(v); } },
      setIcon() {},
      MarkdownRenderer: { async render() {} }
    }),
    __lifeData: require('./data.js'),
    __todoData: todoService,
    __resourceData: resourceMod,
    __imageOrganizer: {}, __imageData: {}, __collectionData: {}, __journalData: {},
    document: { createElementNS: () => new Node('svg', root.ownerDocument) },
    getComputedStyle: () => ({ display: 'block', getPropertyValue: () => '#4e8f73', fontSize: '14px', fontWeight: '500' }),
    requestAnimationFrame: fn => { fn(); return 1; },
    console: { error: (...a) => errors.push(a) },
    setTimeout, clearTimeout,
    window: { confirm: () => true }
  });

  const app = { vault, workspace: { getLeavesOfType: () => [], getLeaf: () => ({ async openFile(f, opt) { openedFiles.push({ path: f.path, opt }); } }) } };
  const resources = new resourceMod.ResourceData(app);
  const plugin = {
    resources,
    todos: { list: async () => [], categories: () => [], loadNotes: async () => [] },
    data: { snapshot: async () => ({ collections: { handbook: [{ path: '4-Resources/手册/Magpie.md', name: 'Magpie', mtime: 1000 }] } }) },
    private: { displayName: '', bluxBoardUrl: '', legacyPhdPath: '' },
    getDraft: () => null, setDraft() {}, saveState: async () => {}
  };
  const view = Object.create(module.exports.LifeView.prototype);
  Object.assign(view, {
    app, plugin, contentEl: root, route: 'handbook', handbookView: 'map',
    resourceFilter: 'all', resourceQuery: '', resourceCollapsed: new Set(), resourceSel: null,
    snapshot: { collections: { handbook: [{ path: '4-Resources/手册/Magpie.md', name: 'Magpie', mtime: 1000 }] } },
    todos: [], todoNotes: [], query: '', limit: 40,
    resourceMap: initialMap || resourceMod.cleanResourceMap({
      root: '资源 OS',
      groups: [
        { id: 'device', name: '算力', color: '#4e8f73' },
        { id: 'toolkit', name: '硬件', color: '#3f88c5' }
      ],
      nodes: [
        { id: 'r1', text: 'Ye-5070Ti', parent: { kind: 'group', key: 'device' }, manual: 'Agent/3-协作/Ye/README.md' },
        { id: 'r2', text: 'Apple Watch', parent: { kind: 'group', key: 'toolkit' } },
        { id: 'r3', text: 'Broken-Node', parent: { kind: 'group', key: 'device' }, manual: '4-Resources/手册/已删除.md' }
      ],
      order: {}
    }),
    async refresh() { this.resourceMap = await resources.load(); this.render(); }
  });
  return { view, root, files, resources, openedModals, menus, notices, openedFiles, errors };
}

test('handbook route defaults to resource mindmap, toggles to list, and distinguishes bound/unbound/missing nodes', async () => {
  const { view, root, openedFiles } = makeEnv({
    'Agent/3-协作/Ye/README.md': '# Ye 手册',
    '4-Resources/手册/Magpie.md': '# Magpie'
  });
  view.render();

  assert.ok(root.querySelector('.jv-resource-tree'));
  const ye = root.querySelectorAll('.jv-res-node-head').find(n => n.dataset.resId === 'r1');
  const watch = root.querySelectorAll('.jv-res-node-head').find(n => n.dataset.resId === 'r2');
  const broken = root.querySelectorAll('.jv-res-node-head').find(n => n.dataset.resId === 'r3');
  assert.ok(ye.classList.contains('is-bound'));
  assert.ok(!ye.classList.contains('is-missing'));
  assert.ok(watch.classList.contains('is-unbound'));
  assert.ok(broken.classList.contains('is-missing'));

  await ye.querySelector('.jv-res-manual-btn').fire('click');
  assert.deepEqual(openedFiles.map(x => x.path), ['Agent/3-协作/Ye/README.md']);

  const listTab = root.querySelectorAll('[role="tab"]').find(b => b.textContent.includes('列表'));
  await listTab.fire('click');
  assert.equal(view.handbookView, 'list');
  assert.equal(root.querySelector('.jv-resource-tree'), undefined);
  assert.ok(root.textContent.includes('Magpie'));

  const mapTab = root.querySelectorAll('[role="tab"]').find(b => b.textContent.includes('导图'));
  await mapTab.fire('click');
  assert.equal(view.handbookView, 'map');
  assert.ok(root.querySelector('.jv-resource-tree'));
});

test('unbound resource node can bind existing manual via picker or convert to new calling manual via context menu', async () => {
  const { view, root, files, openedModals, menus, openedFiles, resources } = makeEnv({
    'Agent/3-协作/Ye/README.md': '# Ye 手册',
    '4-Resources/手册/AppleWatch参考.md': '# 参考'
  });
  await resources.save(view.resourceMap);
  view.render();

  const watch = root.querySelectorAll('.jv-res-node-head').find(n => n.dataset.resId === 'r2');
  await watch.fire('contextmenu', { clientX: 10, clientY: 10 });
  assert.equal(menus.length, 1);
  const titles = menus[0].items.map(i => i.title);
  assert.ok(titles.includes('关联已有手册…'));
  assert.ok(titles.includes('转为调用手册'));

  // Bind existing manual through picker modal.
  menus[0].items.find(i => i.title === '关联已有手册…').cb();
  await settle();
  assert.equal(openedModals.length, 1);
  const pickerRow = openedModals[0].contentEl.querySelectorAll('.life-manual-picker-item').find(r => r.dataset.path === '4-Resources/手册/AppleWatch参考.md');
  assert.ok(pickerRow);
  await pickerRow.fire('click');
  assert.equal(view.resourceMap.nodes.find(n => n.id === 'r2').manual, '4-Resources/手册/AppleWatch参考.md');

  // Unbind via right-click menu, then convert to a brand-new calling manual.
  const watchBound = root.querySelectorAll('.jv-res-node-head').find(n => n.dataset.resId === 'r2');
  assert.ok(watchBound.classList.contains('is-bound'));
  await watchBound.fire('contextmenu', { clientX: 10, clientY: 10 });
  assert.ok(menus[1].items.some(i => i.title === '取消关联'));
  await menus[1].items.find(i => i.title === '取消关联').cb();
  await settle();
  assert.equal(view.resourceMap.nodes.find(n => n.id === 'r2').manual, undefined);
  assert.ok(files.has('4-Resources/手册/AppleWatch参考.md'));

  const watchUnbound = root.querySelectorAll('.jv-res-node-head').find(n => n.dataset.resId === 'r2');
  await watchUnbound.fire('contextmenu', { clientX: 10, clientY: 10 });
  await menus[2].items.find(i => i.title === '转为调用手册').cb();
  await settle();
  const createdPath = '4-Resources/手册/资源/Apple Watch.md';
  assert.ok(files.has(createdPath));
  assert.equal(view.resourceMap.nodes.find(n => n.id === 'r2').manual, createdPath);
  assert.equal(openedFiles.at(-1).path, createdPath);
});

test('resource mindmap filters by status, pastes nested outline, and reparents via drag and drop', async () => {
  const { view, root, resources } = makeEnv({ 'Agent/3-协作/Ye/README.md': '# Ye 手册' });
  await resources.save(view.resourceMap);
  view.render();

  const unboundBtn = root.querySelector('.jv-filters').querySelectorAll('button').find(b => b.textContent.includes('待建手册'));
  await unboundBtn.fire('click');
  const shown = root.querySelectorAll('.jv-res-node-head').map(n => n.dataset.resId);
  assert.deepEqual(shown, ['r2']);

  const allBtn = root.querySelector('.jv-filters').querySelectorAll('button').find(b => b.textContent.includes('全部'));
  await allBtn.fire('click');

  // Paste nested nodes onto toolkit group.
  const toolkitHead = root.querySelectorAll('.jv-mind-domain-head').find(h => h.dataset.resGroup === 'toolkit');
  view.resSelect(toolkitHead, { reveal: false });
  await view.pasteResourceNodes(toolkitHead, '- 相机\n  - GR3\n  - insta360Go3');
  const cam = view.resourceMap.nodes.find(n => n.text === '相机');
  const gr3 = view.resourceMap.nodes.find(n => n.text === 'GR3');
  assert.ok(cam && gr3);
  assert.deepEqual(gr3.parent, { kind: 'node', key: cam.id });

  // Drag Apple Watch under device group.
  const watchHead = root.querySelectorAll('.jv-res-node-head').find(n => n.dataset.resId === 'r2');
  const deviceHead = root.querySelectorAll('.jv-mind-domain-head').find(h => h.dataset.resGroup === 'device');
  await watchHead.fire('dragstart', { dataTransfer: { setData() {} } });
  await deviceHead.fire('dragover', { clientY: 16, dataTransfer: {} });
  await deviceHead.fire('drop', { clientY: 16 });
  assert.deepEqual(view.resourceMap.nodes.find(n => n.id === 'r2').parent, { kind: 'group', key: 'device' });
});

test('pressing Enter after typing a resource node keeps map focus for immediate Enter (sibling) and Tab (child), including during async save', async () => {
  const { view, root, resources } = makeEnv({ 'Agent/3-协作/Ye/README.md': '# Ye 手册' });
  await resources.save(view.resourceMap);
  view.render();

  // Select Apple Watch and press Enter to add a sibling.
  let map = root.querySelector('.jv-resource-tree');
  const watch = root.querySelectorAll('.jv-res-node-head').find(n => n.dataset.resId === 'r2');
  view.resSelect(watch, { reveal: false });
  map.focus();
  await map.fire('keydown', { key: 'Enter' });

  let input = root.querySelector('.jv-map-input');
  assert.ok(input, 'Enter on selected node opens draft input');
  assert.equal(root.ownerDocument.activeElement, input);
  input.value = 'shiziyan@smart.org.cn';
  await input.fire('keydown', { key: 'Enter' });

  // After render replaces the map DOM element, the new map must hold focus on the newly created node.
  map = root.querySelector('.jv-resource-tree');
  assert.equal(root.ownerDocument.activeElement, map);
  const created = view.resourceMap.nodes.find(n => n.text === 'shiziyan@smart.org.cn');
  assert.ok(created);
  assert.equal(view.resourceSel?.key, created.id);

  // Immediately press Tab to add a child under the newly created node.
  await map.fire('keydown', { key: 'Tab' });
  input = root.querySelector('.jv-map-input');
  assert.ok(input, 'Immediate Tab after Enter opens child input');
  assert.equal(root.ownerDocument.activeElement, input);

  // Simulate a slow async save: user presses Enter to commit, then immediately presses Enter again before save resolves.
  const origSave = resources.save.bind(resources);
  let releaseSave;
  resources.save = data => new Promise(resolve => { releaseSave = () => resolve(origSave(data)); });
  input.value = 'https://mail.smart.org.cn';
  const commitPromise = input.fire('keydown', { key: 'Enter' });
  await settle();
  // Fire Enter on map while save is still in flight.
  await map.fire('keydown', { key: 'Enter' });
  releaseSave();
  await commitPromise;
  await settle();

  const child = view.resourceMap.nodes.find(n => n.text === 'https://mail.smart.org.cn');
  assert.ok(child);
  assert.deepEqual(child.parent, { kind: 'node', key: created.id });
  const queuedInput = root.querySelector('.jv-map-input');
  assert.ok(queuedInput, 'Queued Enter pressed during async save opens next sibling input automatically');
  assert.equal(root.ownerDocument.activeElement, queuedInput);
});

test('document-level keydown fallback still creates sibling/child nodes with Enter/Tab when focus slips off the resource map', async () => {
  const { view, root, resources } = makeEnv({ 'Agent/3-协作/Ye/README.md': '# Ye 手册' });
  await resources.save(view.resourceMap);
  view.render();

  const watch = root.querySelectorAll('.jv-res-node-head').find(n => n.dataset.resId === 'r2');
  view.resSelect(watch, { reveal: false });

  // Simulate Electron/Obsidian focus slipping to document.body after editing/render.
  const fakeBody = new Node('body', root.ownerDocument);
  root.ownerDocument.body = fakeBody;
  root.ownerDocument.activeElement = fakeBody;
  let prevented = false;
  view.onMapDocumentKeydown({
    key: 'Enter',
    target: fakeBody,
    defaultPrevented: false,
    preventDefault() { prevented = true; },
    stopPropagation() {}
  });
  await settle();
  assert.equal(prevented, true);
  let input = root.querySelector('.jv-map-input');
  assert.ok(input, 'Enter on body while resource node is selected opens sibling input');
  input.value = '新同级节点';
  await input.fire('keydown', { key: 'Enter' });

  // Simulate focus slipping again and press Tab to add a child.
  root.ownerDocument.activeElement = fakeBody;
  prevented = false;
  view.onMapDocumentKeydown({
    key: 'Tab',
    target: fakeBody,
    defaultPrevented: false,
    preventDefault() { prevented = true; },
    stopPropagation() {}
  });
  await settle();
  assert.equal(prevented, true);
  input = root.querySelector('.jv-map-input');
  assert.ok(input, 'Tab on body while resource node is selected opens child input');
  input.value = '新子节点';
  await input.fire('keydown', { key: 'Enter' });

  const parent = view.resourceMap.nodes.find(n => n.text === '新同级节点');
  const child = view.resourceMap.nodes.find(n => n.text === '新子节点');
  assert.ok(parent && child);
  assert.deepEqual(child.parent, { kind: 'node', key: parent.id });

  // Must not hijack keys when another Obsidian leaf is active.
  view.leaf = { id: 'life' };
  view.app.workspace = { activeLeaf: { id: 'other' } };
  root.ownerDocument.activeElement = fakeBody;
  prevented = false;
  view.onMapDocumentKeydown({
    key: 'Enter',
    target: fakeBody,
    defaultPrevented: false,
    preventDefault() { prevented = true; },
    stopPropagation() {}
  });
  await settle();
  assert.equal(prevented, false);
  assert.ok(!root.querySelector('.jv-map-input'));
});

test('resource mindmap remembers collapsed groups and nodes across view reloads', async () => {
  const { root, view } = makeEnv({}, resourceMod.cleanResourceMap({
    root: '资源 OS',
    groups: [{ id: 'device', name: '算力', color: '#4e8f73' }],
    nodes: [
      { id: 'r1', text: 'Macbook', parent: { kind: 'group', key: 'device' } },
      { id: 'r2', text: '日历', parent: { kind: 'node', key: 'r1' } }
    ],
    order: {}
  }));
  let saves = 0;
  view.plugin.settings = { todoCollapsed: [], resourceCollapsed: [], sidebarCollapsed: false };
  view.plugin.scheduleSaveState = () => { saves++; };
  view.resourceCollapsed = null;
  view.render();

  const group = root.querySelectorAll('.jv-res-group').find(g => g.dataset.resGroup === 'device');
  await group.querySelector('.jv-map-fold').fire('click');
  const node = root.querySelectorAll('.jv-res-node').find(n => n.dataset.resId === 'r1');
  await node.querySelector('.jv-node-fold').fire('click');

  await view.flushVaultMapSaves();
  assert.equal(saves, 0, 'vault JSON save avoids hammering data.json');
  assert.deepEqual([...view.plugin.settings.resourceCollapsed].sort(), ['group:device', 'node:r1']);
  assert.deepEqual([...view.resourceMap.collapsed].sort(), ['group:device', 'node:r1']);

  // Simulate reopening LifeView on another device: empty local settings, restored from 资源导图.json.
  view.plugin.settings.resourceCollapsed = [];
  view.resourceCollapsed = null;
  view.render();
  assert.ok(root.querySelectorAll('.jv-res-group').find(g => g.dataset.resGroup === 'device').classList.contains('is-collapsed'));
  assert.ok(root.querySelectorAll('.jv-res-node').find(n => n.dataset.resId === 'r1').classList.contains('is-collapsed'));
});
