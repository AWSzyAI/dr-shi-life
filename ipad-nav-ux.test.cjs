'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const mapCanvas = require('./map-canvas.js');
const mindmapMod = require('./mindmap.js');

const settle = () => new Promise(resolve => setImmediate(resolve));

class MockNode {
  constructor(tag = 'div', doc = null) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc || { createElement: t => new MockNode(t, this.ownerDocument), createElementNS: (_ns, t) => new MockNode(t, this.ownerDocument) };
    this.children = [];
    this.events = {};
    this.captureEvents = {};
    this.attrs = {};
    this.dataset = {};
    this.className = '';
    this._text = '';
    this._value = '';
    this.disabled = false;
    this.isConnected = true;
    this.clientWidth = 800;
    this.clientHeight = 600;
    this.offsetWidth = 600;
    this.offsetHeight = 400;
    this.rect = { left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600 };
    this.style = { setProperty(k, v) { this[k] = v; }, getPropertyValue(k) { return this[k] || ''; } };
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
  appendChild(node) { return this.insertBefore(node, null); }
  removeChild(node) { node.remove(); return node; }
  append(node) { return this.insertBefore(node, null); }
  prepend(node) { return this.insertBefore(node, this.children[0] || null); }
  insertBefore(node, ref) {
    if (node === ref) return node;
    node.remove();
    node.parentElement = this;
    node.isConnected = this.isConnected;
    const idx = ref === null ? this.children.length : this.children.indexOf(ref);
    this.children.splice(idx < 0 ? this.children.length : idx, 0, node);
    return node;
  }
  remove() {
    if (this.parentElement) {
      const idx = this.parentElement.children.indexOf(this);
      if (idx >= 0) this.parentElement.children.splice(idx, 1);
    }
    this.parentElement = null;
    this.isConnected = false;
  }
  empty() { for (const c of this.children) c.parentElement = null; this.children = []; this._text = ''; }
  get textContent() { return this._text + this.children.map(c => c.textContent).join(''); }
  set textContent(v) { this.empty(); this._text = String(v); }
  get value() { return this._value; }
  set value(v) { this._value = String(v); }
  set innerHTML(v) { if (v === '') this.empty(); }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'class') this.className = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  getBoundingClientRect() { return { ...this.rect }; }
  setPointerCapture() {}
  focus() { this.ownerDocument.activeElement = this; }
  addEventListener(type, fn, opts) {
    const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
    const bag = capture ? this.captureEvents : this.events;
    (bag[type] ||= []).push(fn);
  }
  removeEventListener(type, fn, opts) {
    const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
    const bag = capture ? this.captureEvents : this.events;
    if (bag[type]) bag[type] = bag[type].filter(x => x !== fn);
  }
  all() { return this.children.flatMap(c => [c, ...c.all()]); }
  matches(selector) {
    if (!selector) return false;
    if (selector.includes(',')) return selector.split(',').some(s => this.matches(s.trim()));
    if (selector.startsWith('.')) return this.classList.contains(selector.slice(1));
    const attr = selector.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
    if (attr) return attr[1].startsWith('data-') ? (attr[1].slice(5) in this.dataset) : (attr[1] in this.attrs);
    return this.tagName === selector.toUpperCase();
  }
  closest(selector) {
    if (!selector) return null;
    return this.matches(selector) ? this : (this.parentElement?.closest(selector) || null);
  }
  querySelector(selector) { return this.all().find(n => n.matches(selector)) || null; }
  querySelectorAll(selector) { return this.all().filter(n => n.matches(selector)); }
  contains(node) { return this === node || this.all().includes(node); }
  dispatch(type, props = {}) {
    const event = {
      type,
      target: this,
      defaultPrevented: false,
      stopped: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.stopped = true; },
      ...props
    };
    const pathNodes = [];
    for (let n = this; n; n = n.parentElement) pathNodes.push(n);
    // Capture phase
    for (let i = pathNodes.length - 1; i >= 0; i--) {
      event.currentTarget = pathNodes[i];
      for (const fn of pathNodes[i].captureEvents[type] || []) fn(event);
      if (event.stopped) return event;
    }
    // Bubble phase
    for (let i = 0; i < pathNodes.length; i++) {
      event.currentTarget = pathNodes[i];
      for (const fn of pathNodes[i].events[type] || []) fn(event);
      if (event.stopped) return event;
    }
    return event;
  }
}

function makeCanvasFixture() {
  const doc = {
    activeElement: null,
    createElement: t => new MockNode(t, doc),
    createElementNS: (_ns, t) => new MockNode(t, doc),
    addEventListener() {},
    removeEventListener() {}
  };
  const workspace = new MockNode('div', doc);
  const map = new MockNode('div', doc);
  map.className = 'jv-task-tree';
  const stage = new MockNode('div', doc);
  stage.className = 'jv-map-stage';
  const card = new MockNode('div', doc);
  card.className = 'jv-card';
  stage.appendChild(card);
  map.appendChild(stage);
  workspace.appendChild(map);

  const prevDoc = global.document;
  const prevGcs = global.getComputedStyle;
  const prevRaf = global.requestAnimationFrame;
  let canvasActive = true;
  global.document = doc;
  global.getComputedStyle = () => ({ display: canvasActive ? 'block' : 'none', getPropertyValue: () => '' });
  global.requestAnimationFrame = fn => { fn(); return 1; };

  const el = (p, tag, cls, txt) => {
    const n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (txt !== undefined) n.textContent = txt;
    p.appendChild(n);
    return n;
  };
  const btn = (p, label, onClick, cls) => {
    const b = el(p, 'button', cls);
    el(b, 'span', '', label);
    b.addEventListener('click', onClick);
    return b;
  };
  const view = { x: 0, y: 0, k: 1, touched: true };
  const handle = mapCanvas.installTreeCanvas({
    host: {},
    map,
    viewState: view,
    panIgnoreSelector: 'button,a,input,.jv-card,.jv-map-zoom',
    el,
    btn
  });
  return {
    workspace, map, stage, card, view, handle,
    setActive(v) { canvasActive = v; handle.refreshActive(); },
    cleanup() { global.document = prevDoc; global.getComputedStyle = prevGcs; global.requestAnimationFrame = prevRaf; }
  };
}

test('mindmap canvas supports iPad two-finger touch pinch-to-zoom and pan even starting on a card', () => {
  const f = makeCanvasFixture();
  try {
    const s = f.card.dispatch('touchstart', {
      touches: [{ clientX: 100, clientY: 200 }, { clientX: 300, clientY: 200 }]
    });
    assert.equal(s.defaultPrevented, true);
    assert.equal(s.stopped, true);

    // Double finger distance (200 -> 400) while shifting midpoint right by +40px
    const m = f.card.dispatch('touchmove', {
      touches: [{ clientX: 40, clientY: 200 }, { clientX: 440, clientY: 200 }]
    });
    assert.equal(m.defaultPrevented, true);
    assert.equal(m.stopped, true);
    assert.ok(Math.abs(f.view.k - 2) < 1e-6, `expected scale 2, got ${f.view.k}`);
    // Initial midpoint (200, 200) maps to stage (200, 200); at new midpoint (240, 200) and k=2, view.x = 240 - 200*2 = -160
    assert.ok(Math.abs(f.view.x - (-160)) < 1e-6, `expected x -160, got ${f.view.x}`);
    assert.ok(Math.abs(f.view.y - (-200)) < 1e-6, `expected y -200, got ${f.view.y}`);

    // While touchPinch is active, simultaneous WebKit gesturechange must NOT double-zoom
    const g = f.map.dispatch('gesturechange', { scale: 1.5, clientX: 240, clientY: 200 });
    assert.equal(g.defaultPrevented, true);
    assert.ok(Math.abs(f.view.k - 2) < 1e-6, 'gesturechange must not double-zoom during active touch pinch');

    f.card.dispatch('touchend', { touches: [] });
  } finally {
    f.cleanup();
  }
});

test('mindmap canvas supports iPad Magic Keyboard trackpad pinch-to-zoom via WebKit gesture events without double-zooming ctrl+wheel', () => {
  const f = makeCanvasFixture();
  try {
    // Move pointer to (300, 150) first (in case iPadOS GestureEvent reports clientX=0, clientY=0)
    f.map.dispatch('pointermove', { clientX: 300, clientY: 150, pointerType: 'mouse' });

    const gs = f.map.dispatch('gesturestart', { scale: 1, clientX: 0, clientY: 0 });
    assert.equal(gs.defaultPrevented, true);
    assert.equal(gs.stopped, true);

    const gc = f.map.dispatch('gesturechange', { scale: 1.5, clientX: 0, clientY: 0 });
    assert.equal(gc.defaultPrevented, true);
    assert.equal(gc.stopped, true);
    assert.ok(Math.abs(f.view.k - 1.5) < 1e-6, `expected scale 1.5, got ${f.view.k}`);
    // Zoomed around last pointer (300, 150): view.x = 300 - 300 * 1.5 = -150
    assert.ok(Math.abs(f.view.x - (-150)) < 1e-6, `expected x -150, got ${f.view.x}`);
    assert.ok(Math.abs(f.view.y - (-75)) < 1e-6, `expected y -75, got ${f.view.y}`);

    // A simultaneous ctrl+wheel during an active gesture must be ignored to avoid double-zoom
    const w = f.map.dispatch('wheel', { ctrlKey: true, deltaY: -50, deltaMode: 0, clientX: 300, clientY: 150 });
    assert.equal(w.defaultPrevented, true);
    assert.equal(w.stopped, true);
    assert.ok(Math.abs(f.view.k - 1.5) < 1e-6, 'ctrl+wheel must not double-zoom during active gesture');

    const ge = f.map.dispatch('gestureend', { scale: 1.5 });
    assert.equal(ge.defaultPrevented, true);
    assert.equal(ge.stopped, true);
  } finally {
    f.cleanup();
  }
});

test('swiping left/right on active mindmap stops touch propagation so Obsidian mobile sidebars do not open', () => {
  const f = makeCanvasFixture();
  try {
    const workspaceTouches = [];
    for (const t of ['touchstart', 'touchmove', 'touchend']) {
      f.workspace.addEventListener(t, e => workspaceTouches.push(e.type));
    }

    // 1. Stationary tap: stops propagation to workspace, does NOT preventDefault on touchstart so clicks work
    const ts = f.card.dispatch('touchstart', { touches: [{ clientX: 200, clientY: 200 }] });
    assert.equal(ts.stopped, true);
    assert.equal(ts.defaultPrevented, false);

    // 2. Horizontal swipe >= 4px: stops propagation AND prevents native scroll/swipe
    const tm = f.card.dispatch('touchmove', { touches: [{ clientX: 260, clientY: 202 }] });
    assert.equal(tm.stopped, true);
    assert.equal(tm.defaultPrevented, true);

    const te = f.card.dispatch('touchend', { touches: [] });
    assert.equal(te.stopped, true);
    assert.deepEqual(workspaceTouches, [], 'workspace sidebar swipe listener must never receive mindmap touches');

    // 3. Single-finger touch drag starting on a card pans canvas smoothly
    const startX = f.view.x;
    f.card.dispatch('pointerdown', { button: 0, pointerId: 7, pointerType: 'touch', clientX: 200, clientY: 200 });
    f.card.dispatch('pointermove', { pointerId: 7, pointerType: 'touch', clientX: 280, clientY: 200 });
    assert.ok(f.view.x > startX, 'touch drag over card should pan the canvas');
    f.card.dispatch('pointerup', { pointerId: 7, pointerType: 'touch', clientX: 280, clientY: 200 });

    // 4. When canvas mode is inactive (narrow list layout), touches bubble normally
    f.setActive(false);
    f.card.dispatch('touchstart', { touches: [{ clientX: 100, clientY: 100 }] });
    assert.deepEqual(workspaceTouches, ['touchstart']);
  } finally {
    f.cleanup();
  }
});

test('inline mindmap codeblocks also support iPad touch pinch, Magic Keyboard gesture zoom, and sidebar-swipe shielding', () => {
  const doc = {
    activeElement: null,
    createElement: t => new MockNode(t, doc),
    createElementNS: (_ns, t) => new MockNode(t, doc),
    addEventListener() {},
    removeEventListener() {}
  };
  const workspace = new MockNode('div', doc);
  const container = new MockNode('div', doc);
  workspace.appendChild(container);
  const prevDoc = global.document;
  const prevRaf = global.requestAnimationFrame;
  const rafQueue = [];
  const flushRaf = () => { while (rafQueue.length) rafQueue.shift()(); };
  global.document = doc;
  global.requestAnimationFrame = fn => { rafQueue.push(fn); return rafQueue.length; };
  try {
    const workspaceTouches = [];
    workspace.addEventListener('touchstart', () => workspaceTouches.push('start'));
    workspace.addEventListener('touchmove', () => workspaceTouches.push('move'));

    const handle = mindmapMod.renderInlineMindmap({
      source: '# 根主题\n- 分支一\n- 分支二',
      container
    });
    flushRaf();
    const map = container.querySelector('.jv-md-map');
    const stage = container.querySelector('.jv-md-stage');
    assert.ok(map && stage);

    // Gesture zoom (Magic Keyboard trackpad on iPad)
    map.dispatch('gesturestart', { scale: 1, clientX: 400, clientY: 300 });
    map.dispatch('gesturechange', { scale: 1.4, clientX: 400, clientY: 300 });
    flushRaf();
    const kAfterGesture = Number(stage.style.transform.match(/scale\(([^)]+)\)/)?.[1]);
    assert.ok(kAfterGesture > 1.2, `expected inline mindmap zoom > 1.2 after gesturechange, got ${kAfterGesture}`);
    map.dispatch('gestureend', { scale: 1.4 });

    // Touch pinch + sidebar-swipe shielding
    map.dispatch('touchstart', { touches: [{ clientX: 200, clientY: 200 }, { clientX: 400, clientY: 200 }] });
    map.dispatch('touchmove', { touches: [{ clientX: 150, clientY: 200 }, { clientX: 450, clientY: 200 }] });
    flushRaf();
    const kAfterPinch = Number(stage.style.transform.match(/scale\(([^)]+)\)/)?.[1]);
    assert.ok(kAfterPinch > kAfterGesture, `expected inline mindmap zoom to increase after touch pinch (${kAfterPinch} > ${kAfterGesture})`);
    map.dispatch('touchend', { touches: [] });
    assert.deepEqual(workspaceTouches, [], 'inline mindmap must shield touch events from Obsidian mobile sidebar');

    handle.cleanup();
  } finally {
    global.document = prevDoc;
    global.requestAnimationFrame = prevRaf;
  }
});

test('styles.css locks four-quadrant dots to a 14x14 circle with high specificity against Obsidian mobile button rules', () => {
  const css = fs.readFileSync(path.join(__dirname, 'styles.css'), 'utf8');
  const rule = css.match(/\.dr-life\s+\.life-matrix-frame\s+\.life-matrix\s+button\.life-matrix-dot\s*\{([^}]+)\}/);
  assert.ok(rule, 'expected high-specificity button.life-matrix-dot rule in styles.css');
  const body = rule[1];
  for (const prop of ['width: 14px', 'height: 14px', 'min-width: 14px', 'max-width: 14px', 'min-height: 14px', 'max-height: 14px', 'padding: 0', 'border-radius: 50%', 'box-sizing: border-box']) {
    assert.ok(body.includes(prop), `expected "${prop}" in four-quadrant dot rule`);
  }
});

test('clicking logo returns to home, and Obsidian Back/Forward history restores home after entering a card', async () => {
  const doc = {
    activeElement: null,
    createElement: t => new MockNode(t, doc),
    createElementNS: (_ns, t) => new MockNode(t, doc),
    addEventListener() {},
    removeEventListener() {}
  };
  const root = new MockNode('div', doc);
  const shell = class {};
  class Component { load() {} unload() {} }
  class ItemView {
    constructor(leaf) { this.leaf = leaf; this.contentEl = root; this.app = leaf?.app; }
    getState() { return {}; }
    async setState() {}
    registerDomEvent() {}
    registerEvent() {}
  }

  // Simulated Obsidian WorkspaceLeaf with native Back/Forward history stack
  const leaf = {
    backHistory: [],
    forwardHistory: [],
    navigatingHistory: false,
    view: null,
    getHistoryState() {
      return { state: { type: this.view.getViewType(), state: JSON.parse(JSON.stringify(this.view.getState())) } };
    },
    async setViewState(viewState) {
      const oldEntry = this.view?.navigation ? this.getHistoryState() : null;
      const result = {};
      await this.view.setState(viewState.state || {}, result);
      if (result.history && oldEntry && !this.navigatingHistory) {
        this.backHistory.push(oldEntry);
        this.forwardHistory = [];
      }
    },
    async goBack() {
      const prev = this.backHistory.pop();
      if (!prev) return false;
      this.forwardHistory.push(this.getHistoryState());
      this.navigatingHistory = true;
      try { await this.setViewState(prev.state); }
      finally { this.navigatingHistory = false; }
      return true;
    },
    async goForward() {
      const next = this.forwardHistory.pop();
      if (!next) return false;
      this.backHistory.push(this.getHistoryState());
      this.navigatingHistory = true;
      try { await this.setViewState(next.state); }
      finally { this.navigatingHistory = false; }
      return true;
    }
  };

  const app = {
    vault: {
      getMarkdownFiles: () => [],
      getAbstractFileByPath: p => p === 'note.md' ? { path: 'note.md', basename: 'note', extension: 'md' } : null,
      cachedRead: async () => '# Note'
    },
    workspace: { getLeavesOfType: () => [], activeLeaf: leaf }
  };
  leaf.app = app;

  const ctx = {
    module: { exports: {} }, exports: {}, console,
    setTimeout, clearTimeout,
    requestAnimationFrame: fn => { fn(); return 1; },
    cancelAnimationFrame: () => {},
    getComputedStyle: () => ({ display: 'block', fontSize: '14px', fontWeight: '400', getPropertyValue: () => '' }),
    document: doc,
    window: { confirm: () => true },
    require: id => {
      if (id !== 'obsidian') throw new Error(id);
      return {
        Plugin: shell, ItemView, Modal: shell, Menu: shell, Notice: shell, Component,
        MarkdownRenderer: { async render(_a, md, el) { el.textContent = md; } },
        setIcon() {}, PluginSettingTab: shell, Setting: shell
      };
    },
    __lifeData: { LifeData: shell, plainTitle: s => s },
    __todoData: require('./todos.js'),
    __resourceData: require('./resources.js'),
    __ideaData: require('./ideas.js'),
    __mindmap: mindmapMod,
    __collectionData: require('./collection.js'),
    __imageData: { ImageData: shell, isImagePath: () => false },
    __imageOrganizer: { ImageOrganizer: shell },
    __journalData: { JournalData: shell, journalText: s => s, journalExcerpt: s => s }
  };
  vm.runInNewContext(require('./build.cjs').readUiBundle() + '\nmodule.exports.LifeView = LifeView;', ctx);

  const plugin = {
    app,
    settings: { todoCollapsed: [], resourceCollapsed: [], ideaCollapsed: [], sidebarCollapsed: false },
    private: {},
    getDraft: () => '',
    setDraft: () => {},
    data: { async snapshot() { return { counts: {}, notes: {} }; } },
    todos: { async list() { return []; }, async loadNotes() { return []; }, async saveNotes() {} },
    resources: { async load() { return { root: '资源', groups: [], nodes: [] }; } },
    ideas: { async load() { return { rootId: 'K0', nodes: [{ id: 'K0', parent: '', title: '根' }], cards: [] }; } },
    saveState: async () => {},
    scheduleSaveState: () => {}
  };

  const view = new ctx.module.exports.LifeView(leaf, plugin);
  leaf.view = view;
  assert.equal(view.navigation, true, 'LifeView must opt into Obsidian leaf navigation history');

  // Initial load on home should NOT create spurious history
  await view.refresh();
  await leaf.setViewState({ type: view.getViewType(), state: { route: 'home' } });
  assert.equal(view.route, 'home');
  assert.equal(leaf.backHistory.length, 0);

  // Enter a hub card from home (e.g., 待办四象限)
  const matrixCard = root.querySelectorAll('.jv-hub-card').find(n => n.dataset.route === 'matrix');
  assert.ok(matrixCard, 'home page should render matrix hub card');
  matrixCard.dispatch('click');
  await settle();
  assert.equal(view.route, 'matrix');
  assert.equal(leaf.backHistory.length, 1);
  assert.deepEqual(leaf.backHistory[0].state.state, { route: 'home' });

  // Navigate to a second page, then navigate back via Obsidian Back button / mouse Back shortcut
  await view.navigate('todo-snc');
  assert.equal(view.route, 'todo-snc');
  assert.equal(leaf.backHistory.length, 2);

  // Back -> matrix
  assert.equal(await leaf.goBack(), true);
  assert.equal(view.route, 'matrix');

  // Back -> home!
  assert.equal(await leaf.goBack(), true);
  assert.equal(view.route, 'home');

  // Forward -> matrix -> todo-snc
  assert.equal(await leaf.goForward(), true);
  assert.equal(view.route, 'matrix');
  assert.equal(await leaf.goForward(), true);
  assert.equal(view.route, 'todo-snc');

  // Clicking sidebar logo returns to home (and records history so Back works again!)
  const brandBtn = root.querySelector('.life-brand');
  assert.ok(brandBtn && brandBtn.tagName === 'BUTTON', 'sidebar logo must be a clickable button');
  brandBtn.dispatch('click');
  await settle();
  assert.equal(view.route, 'home');

  // Clicking Back after logo click returns to todo-snc
  assert.equal(await leaf.goBack(), true);
  assert.equal(view.route, 'todo-snc');

  // Clicking topbar breadcrumb "Dr.Shi" also returns to home
  const homeCrumb = root.querySelector('.life-breadcrumb-home');
  assert.ok(homeCrumb && homeCrumb.tagName === 'BUTTON');
  homeCrumb.dispatch('click');
  await settle();
  assert.equal(view.route, 'home');

  // Navigating to reader and going Back returns to home
  await view.readFile('note.md', 'home');
  assert.equal(view.route, 'reader');
  assert.equal(view.previewPath, 'note.md');
  assert.equal(await leaf.goBack(), true);
  assert.equal(view.route, 'home');
  assert.equal(view.previewPath, null);
});

test('mindmap canvas pans horizontally on Windows Shift+wheel whether delta stays in deltaY or swaps to deltaX', () => {
  const f = makeCanvasFixture();
  try {
    const startX = f.view.x;
    const startY = f.view.y;

    // Case 1: Windows mouse driver reports vertical deltaY with shiftKey=true and deltaX=0
    const w1 = f.map.dispatch('wheel', { shiftKey: true, deltaX: 0, deltaY: 120, deltaMode: 0 });
    assert.equal(w1.defaultPrevented, true);
    assert.equal(w1.stopped, true);
    assert.equal(f.view.x, startX - 120);
    assert.equal(f.view.y, startY);

    // Case 2: Browser already swapped deltaY into deltaX with shiftKey=true
    f.map.dispatch('wheel', { shiftKey: true, deltaX: -60, deltaY: 0, deltaMode: 0 });
    assert.equal(f.view.x, startX - 60);
    assert.equal(f.view.y, startY);

    // Case 3: Trackpad minor deltaX + large deltaY while Shift held pans horizontally without vertical drift
    f.map.dispatch('wheel', { shiftKey: true, deltaX: 2, deltaY: 80, deltaMode: 0 });
    assert.equal(f.view.x, startX - 140);
    assert.equal(f.view.y, startY);

    // Case 4: Line deltaMode=1 scales Shift+wheel delta by 16
    f.map.dispatch('wheel', { shiftKey: true, deltaX: 0, deltaY: 3, deltaMode: 1 });
    assert.equal(f.view.x, startX - 188);
    assert.equal(f.view.y, startY);

    // Case 5: Normal wheel without Shift still pans vertically
    f.map.dispatch('wheel', { shiftKey: false, deltaX: 0, deltaY: 50, deltaMode: 0 });
    assert.equal(f.view.x, startX - 188);
    assert.equal(f.view.y, startY - 50);
  } finally {
    f.cleanup();
  }
});

test('mindmap canvas Windows Ctrl+wheel zooms smoothly in bounded steps from 75% without jumping to 250%', () => {
  const f = makeCanvasFixture();
  try {
    // Start at 75% (typical initial fit for Blux / dense mindmap)
    f.view.k = 0.75;
    f.view.x = 0;
    f.view.y = 0;

    // 1. Windows Chromium mouse wheel 1 notch up (deltaY = -100, deltaMode = 0)
    f.map.dispatch('wheel', { ctrlKey: true, deltaY: -100, deltaMode: 0, clientX: 400, clientY: 300 });
    assert.ok(f.view.k > 0.84 && f.view.k < 0.94, `expected ~88% after -100 notch from 75%, got ${(f.view.k * 100).toFixed(1)}%`);

    // Reverse notch (+100) restores exact 75%
    f.map.dispatch('wheel', { ctrlKey: true, deltaY: 100, deltaMode: 0, clientX: 400, clientY: 300 });
    assert.ok(Math.abs(f.view.k - 0.75) < 1e-6, `expected exact 75% after reversible +100 notch, got ${f.view.k}`);

    // 2. Windows 120px mouse driver notch (-120 / +120)
    f.map.dispatch('wheel', { ctrlKey: true, deltaY: -120, deltaMode: 0, clientX: 400, clientY: 300 });
    assert.ok(f.view.k > 0.85 && f.view.k < 0.95, `expected ~89% after -120 notch from 75%, got ${(f.view.k * 100).toFixed(1)}%`);
    f.map.dispatch('wheel', { ctrlKey: true, deltaY: 120, deltaMode: 0, clientX: 400, clientY: 300 });
    assert.ok(Math.abs(f.view.k - 0.75) < 1e-6, `expected exact 75% after +120 notch, got ${f.view.k}`);

    // 3. Line mode (deltaMode = 1, Windows 3 lines per notch)
    f.map.dispatch('wheel', { ctrlKey: true, deltaY: -3, deltaMode: 1, clientX: 400, clientY: 300 });
    assert.ok(f.view.k > 0.84 && f.view.k < 0.94, `expected smooth zoom for deltaMode=1 (-3 lines), got ${(f.view.k * 100).toFixed(1)}%`);
    f.map.dispatch('wheel', { ctrlKey: true, deltaY: 3, deltaMode: 1, clientX: 400, clientY: 300 });
    assert.ok(Math.abs(f.view.k - 0.75) < 1e-6, `expected exact 75% after +3 lines, got ${f.view.k}`);

    // 4. Page mode (deltaMode = 2, Windows "one screen at a time", deltaY = -1) must NOT multiply by clientHeight
    f.map.dispatch('wheel', { ctrlKey: true, deltaY: -1, deltaMode: 2, clientX: 400, clientY: 300 });
    assert.ok(f.view.k > 0.84 && f.view.k < 0.94, `expected smooth zoom for deltaMode=2 (-1 page), got ${(f.view.k * 100).toFixed(1)}%`);
    f.map.dispatch('wheel', { ctrlKey: true, deltaY: 1, deltaMode: 2, clientX: 400, clientY: 300 });
    assert.ok(Math.abs(f.view.k - 0.75) < 1e-6, `expected exact 75% after +1 page, got ${f.view.k}`);

    // 5. Trackpad pinch (small/fractional ctrl+wheel deltas) stays smooth and responsive
    f.map.dispatch('wheel', { ctrlKey: true, deltaY: -5, deltaMode: 0, clientX: 400, clientY: 300 });
    assert.ok(f.view.k > 0.77 && f.view.k < 0.81, `expected gentle pinch step for deltaY=-5, got ${(f.view.k * 100).toFixed(1)}%`);

    // 6. Extreme deltaY is still bounded per event (never jumps straight to 250%)
    f.view.k = 0.75;
    f.map.dispatch('wheel', { ctrlKey: true, deltaY: -1200, deltaMode: 0, clientX: 400, clientY: 300 });
    assert.ok(f.view.k < 0.95, `expected bounded step even on deltaY=-1200, got ${(f.view.k * 100).toFixed(1)}%`);

    // 7. macOS Cmd+wheel (metaKey) including page mode stays bounded and smooth
    f.view.k = 0.75;
    f.map.dispatch('wheel', { metaKey: true, ctrlKey: false, deltaY: -100, deltaMode: 0, clientX: 400, clientY: 300 });
    assert.ok(f.view.k > 0.85 && f.view.k < 0.95, `expected smooth Cmd+wheel zoom, got ${(f.view.k * 100).toFixed(1)}%`);
    f.view.k = 0.75;
    f.map.dispatch('wheel', { metaKey: true, ctrlKey: false, deltaY: -1, deltaMode: 2, clientX: 400, clientY: 300 });
    assert.ok(f.view.k > 0.85 && f.view.k < 0.95, `expected smooth Cmd+wheel page zoom, got ${(f.view.k * 100).toFixed(1)}%`);

    // 8. Zero / non-finite deltaY is a no-op
    f.view.k = 0.75;
    assert.equal(mapCanvas.wheelZoomFactor({ ctrlKey: true, deltaY: 0, deltaMode: 0 }), 1);
    assert.equal(mapCanvas.wheelZoomFactor({ ctrlKey: true, deltaY: Number.NaN, deltaMode: 0 }), 1);
    f.map.dispatch('wheel', { ctrlKey: true, deltaY: 0, deltaMode: 0, clientX: 400, clientY: 300 });
    assert.equal(f.view.k, 0.75);
  } finally {
    f.cleanup();
  }
});

test('installTreeCanvas and installCanvasGestures guard against duplicate listener binding on the same element', () => {
  const f = makeCanvasFixture();
  try {
    const el = (p, tag, cls, txt) => {
      const n = p.ownerDocument.createElement(tag);
      if (cls) n.className = cls;
      if (txt !== undefined) n.textContent = txt;
      p.appendChild(n);
      return n;
    };
    const btn = (p, label, onClick, cls) => {
      const b = el(p, 'button', cls);
      el(b, 'span', '', label);
      b.addEventListener('click', onClick);
      return b;
    };

    const wheelListenersBefore = (f.map.events.wheel || []).length;
    const zoomBarsBefore = f.map.querySelectorAll('.jv-map-zoom').length;
    const svgsBefore = f.map.querySelectorAll('.jv-map-links').length;
    let setupCalls = 0;

    // Re-installing on the same map must return the existing handle and NOT add duplicate listeners or DOM chrome
    const secondHandle = mapCanvas.installTreeCanvas({
      host: {},
      map: f.map,
      viewState: f.view,
      onSetupEditing: () => { setupCalls += 1; },
      el,
      btn
    });
    assert.equal(secondHandle, f.handle);
    assert.equal(setupCalls, 0);
    assert.equal((f.map.events.wheel || []).length, wheelListenersBefore);
    assert.equal(f.map.querySelectorAll('.jv-map-zoom').length, zoomBarsBefore);
    assert.equal(f.map.querySelectorAll('.jv-map-links').length, svgsBefore);

    // Single wheel tick must apply zoom factor exactly once (not squared)
    f.view.k = 0.75;
    const expected = 0.75 * mapCanvas.wheelZoomFactor({ ctrlKey: true, deltaY: -120, deltaMode: 0 });
    f.map.dispatch('wheel', { ctrlKey: true, deltaY: -120, deltaMode: 0, clientX: 400, clientY: 300 });
    assert.ok(Math.abs(f.view.k - expected) < 1e-6, `expected single-step ${expected}, got ${f.view.k}`);

    // Re-installing canvas gestures on the same element returns the existing gesture controller without duplicating listeners
    const touchListenersBefore = (f.map.events.touchstart || []).length;
    const g1 = mapCanvas.installCanvasGestures({ element: f.map, getView: () => f.view, setView: () => {}, clamp: k => k });
    const g2 = mapCanvas.installCanvasGestures({ element: f.map, getView: () => f.view, setView: () => {}, clamp: k => k });
    assert.equal(g1, g2);
    assert.equal((f.map.events.touchstart || []).length, touchListenersBefore);
  } finally {
    f.cleanup();
  }
});
