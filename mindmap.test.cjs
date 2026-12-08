'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const mm = require('./mindmap.js');

function makeDom() {
  class El {
    constructor(tag = 'div', doc) {
      this.tagName = tag.toUpperCase();
      this.ownerDocument = doc;
      this.children = [];
      this.events = {};
      this.attrs = {};
      this.dataset = {};
      this.className = '';
      this._text = '';
      this._value = '';
      this.hidden = false;
      this.isConnected = true;
      this.clientWidth = 900;
      this.clientHeight = 560;
      this.offsetWidth = 700;
      this.offsetHeight = 420;
      this.style = {
        _props: {},
        setProperty(k, v) { this._props[k] = String(v); this[k] = String(v); },
        getPropertyValue(k) { return this._props[k] || ''; }
      };
      const classes = () => this.className.split(/\s+/).filter(Boolean);
      this.classList = {
        contains: n => classes().includes(n),
        add: (...ns) => { this.className = [...new Set([...classes(), ...ns])].join(' '); },
        remove: (...ns) => { this.className = classes().filter(n => !ns.includes(n)).join(' '); },
        toggle: (n, force) => { const on = force === undefined ? !this.classList.contains(n) : !!force; this.classList[on ? 'add' : 'remove'](n); return on; }
      };
    }
    get parentNode() { return this.parentElement; }
    get firstChild() { return this.children[0] || null; }
    get textContent() { return this._text + this.children.map(c => c.textContent).join(''); }
    set textContent(v) { this.children = []; this._text = String(v); }
    set innerHTML(v) { if (v === '') { for (const c of this.children) c.parentElement = null; this.children = []; this._text = ''; } }
    get value() { return this._value; }
    set value(v) { this._value = String(v); }
    appendChild(node) { return this.insertBefore(node, null); }
    removeChild(node) { node.remove(); return node; }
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
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'class') this.className = String(v); }
    getAttribute(k) { return this.attrs[k] ?? null; }
    getBoundingClientRect() { return { left: 10, top: 10, right: 110, bottom: 40, width: 100, height: 30 }; }
    addEventListener(type, fn) { (this.events[type] ||= []).push(fn); }
    focus() { this.ownerDocument.activeElement = this; }
    select() {}
    all() { return this.children.flatMap(c => [c, ...c.all()]); }
    matches(sel) {
      if (sel.includes(',')) return sel.split(',').some(s => this.matches(s.trim()));
      const parts = sel.match(/\[[^\]]*\]|\.[^.\[]+|[^.\[]+/g) || [];
      return parts.every(p => {
        const attr = p.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
        if (attr) {
          if (attr[1].startsWith('data-')) {
            const prop = attr[1].slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
            return attr[2] === undefined ? prop in this.dataset : this.dataset[prop] === attr[2];
          }
          return attr[2] === undefined ? attr[1] in this.attrs : this.attrs[attr[1]] === attr[2];
        }
        if (p.startsWith('.')) return this.classList.contains(p.slice(1));
        return this.tagName === p.toUpperCase();
      });
    }
    closest(sel) { return this.matches(sel) ? this : (this.parentElement?.closest(sel) || null); }
    querySelectorAll(sel) {
      const selectors = sel.split(',').map(s => s.trim());
      return this.all().filter(node => selectors.some(part => {
        if (part.startsWith(':scope > ')) return node.parentElement === this && node.matches(part.slice(9));
        const chain = part.split(/\s+/).filter(Boolean);
        if (chain.length === 1) return node.matches(chain[0]);
        if (chain.includes('>')) {
          const segs = part.split(/\s*>\s*/);
          let cur = node;
          for (let i = segs.length - 1; i >= 0; i--) {
            if (!cur || !cur.matches(segs[i])) return false;
            cur = cur.parentElement;
          }
          return true;
        }
        if (!node.matches(chain[chain.length - 1])) return false;
        let cur = node.parentElement;
        for (let i = chain.length - 2; i >= 0; i--) {
          while (cur && cur !== this && !cur.matches(chain[i])) cur = cur.parentElement;
          if (!cur || cur === this) return false;
          cur = cur.parentElement;
        }
        return true;
      }));
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    async fire(type, extra = {}) {
      const event = {
        target: this, key: '', defaultPrevented: false, stopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.stopped = true; },
        ...extra
      };
      for (let n = this; n; n = n.parentElement) {
        event.currentTarget = n;
        for (const fn of n.events[type] || []) await fn(event);
        if (event.stopped) break;
      }
      return event;
    }
  }
  const doc = {
    createElement: tag => new El(tag, doc),
    createElementNS: (_ns, tag) => new El(tag, doc),
    body: null
  };
  doc.body = new El('body', doc);
  return { doc, El };
}

test('parseMindmapMarkdown and serializeMindmapTree support title-first xmind syntax, bullet-root syntax, and real 2026-11-23 group meeting card', () => {
  // User's exact title-first syntax:
  const userSyntax = [
    'title',
    '- A',
    '   - B',
    '- A'
  ].join('\n');
  const t0 = mm.parseMindmapMarkdown(userSyntax);
  assert.equal(t0.text, 'title');
  assert.equal(t0.children.length, 2);
  assert.equal(t0.children[0].text, 'A');
  assert.equal(t0.children[0].children[0].text, 'B');
  assert.equal(t0.children[1].text, 'A');
  assert.equal(mm.serializeMindmapTree(t0), 'title\n- A\n  - B\n- A');

  // Bullet-root syntax round-trip
  const src = [
    '- 2026-11-23 组会',
    '  - 嘉明',
    '    - 纹状体在REM的波动',
    '      - Tonic',
    '      - Phasic',
    '  - zyh',
    '    - Mapping the efforts of DBS on Arousal in 🐒'
  ].join('\n');
  const tree = mm.parseMindmapMarkdown(src);
  assert.equal(tree.text, '2026-11-23 组会');
  assert.equal(mm.countDescendants(tree), 6);
  assert.equal(mm.findNodeByPath(tree, '0.0.0.1').text, 'Phasic');
  assert.equal(mm.serializeMindmapTree(tree), src);

  // Multi-root markdown wraps cleanly under fallbackRoot
  const multi = mm.parseMindmapMarkdown('- A\n  - A1\n- B', '默认根');
  assert.equal(multi.text, '默认根');
  assert.equal(multi.children.length, 2);

  // Fullpage detection vs embedded local block
  const fullNote = '---\ntype: todo\n---\n\n# 标题\n\n```xmind\ntitle\n- A\n```\n';
  const proseNote = '# 文章\n\n第一段文字\n\n第二段文字\n\n第三段文字\n\n第四段文字\n\n```xmind\ntitle\n- A\n```\n';
  assert.equal(mm.isFullpageMindmapNote(fullNote), true);
  assert.equal(mm.isFullpageMindmapNote(proseNote), false);

  // Real vaulted meeting card check
  const cardPath = path.join(__dirname, '../../../SnC/待办/学习与交流/2026-11-23 组会.md');
  if (fs.existsSync(cardPath)) {
    const cardRaw = fs.readFileSync(cardPath, 'utf8');
    const m = cardRaw.match(/```xmind\n([\s\S]*?)\n```/);
    assert.ok(m, '2026-11-23 组会.md must contain an ```xmind fenced block');
    const parsed = mm.parseMindmapMarkdown(m[1]);
    assert.equal(parsed.text, '2026-11-23 组会');
    assert.equal(parsed.children.length, 20);
    assert.equal(mm.countDescendants(parsed), 113);
    assert.equal(mm.isFullpageMindmapNote(cardRaw), true);
  }
});

test('replaceMindmapBlock updates exact xmind or mindmap fence via sectionInfo or modal full-file fallback while preserving CRLF and guarding stale edits', () => {
  const file = '---\r\ntype: todo\r\n---\r\n\r\n# 组会\r\n\r\n```xmind\r\n组会\r\n- 旧节点\r\n```\r\n\r\n底部说明\r\n';
  const updated1 = mm.replaceMindmapBlock(file, { lineStart: 6, lineEnd: 9 }, '组会\n- 旧节点', '组会\n- 新节点');
  assert.ok(updated1.includes('\r\n组会\r\n- 新节点\r\n```\r\n\r\n底部说明\r\n'));

  // Without sectionInfo (as inside TodoDetailModal where lineStart is relative to detail)
  const updated2 = mm.replaceMindmapBlock(file, null, '组会\n- 旧节点', '组会\n- 弹窗新增');
  assert.ok(updated2.includes('- 弹窗新增'));

  // Rejects mismatch cleanly without corrupting file
  assert.throws(() => mm.replaceMindmapBlock(file, null, '不存在', '新内容'), /未找到对应的 xmind/);
});

test('renderInlineMindmap renders two-sided map, edits/adds/deletes nodes with file write-back, shields CM6 propagation, and toggles fullscreen', async () => {
  const { doc } = makeDom();
  const host = doc.createElement('div');
  doc.body.appendChild(host);
  const filePath = 'SnC/待办/学习与交流/2026-11-23 组会.md';
  let diskContent = [
    '---',
    'type: todo',
    '---',
    '',
    '```xmind',
    '组会',
    '- 嘉明',
    '  - Tonic',
    '- 炳煜',
    '```',
    ''
  ].join('\n');

  const fakeFile = { path: filePath };
  const app = {
    vault: {
      getAbstractFileByPath: p => (p === filePath ? fakeFile : null),
      async process(_file, fn) { diskContent = fn(diskContent); return diskContent; }
    }
  };
  const plugin = {};
  const ctx = { sourcePath: filePath, getSectionInfo: () => ({ lineStart: 4, lineEnd: 9, text: diskContent }) };
  const source = '组会\n- 嘉明\n  - Tonic\n- 炳煜';
  const prevRaf = global.requestAnimationFrame;
  global.requestAnimationFrame = fn => { fn(); return 1; };

  try {
    const handle = mm.renderInlineMindmap({ plugin, app, source, container: host, ctx, setIcon: () => {}, Notice: class {} });
    assert.equal(handle.map.classList.contains('is-fullpage'), true);
    assert.equal(handle.map.querySelector('.jv-md-root strong').textContent, '组会');
    assert.equal(handle.map.querySelectorAll('.jv-md-branch').length, 2);

    // Click shields propagation from reaching host (Obsidian Live Preview CM6)
    let leakedToHost = false;
    host.addEventListener('mousedown', () => { leakedToHost = true; });
    const jiamingNode = handle.map.querySelector('[data-md-path="0.0"]');
    await jiamingNode.fire('mousedown');
    assert.equal(leakedToHost, false);

    // Select 嘉明 -> Enter adds sibling right after 嘉明 -> saves to markdown file in title-first style
    await jiamingNode.fire('click');
    assert.equal(jiamingNode.classList.contains('is-selected'), true);
    await handle.map.fire('keydown', { key: 'Enter' });
    const input1 = handle.map.querySelector('.jv-md-input');
    assert.ok(input1);
    input1.value = '林轩';
    await input1.fire('keydown', { key: 'Enter' });
    assert.match(diskContent, /组会\n- 嘉明\n  - Tonic\n- 林轩\n- 炳煜/);

    // With 林轩 selected, Tab adds a child under 林轩 -> saves to markdown file
    await handle.map.fire('keydown', { key: 'Tab' });
    const input2 = handle.map.querySelector('.jv-md-input');
    assert.ok(input2);
    input2.value = 'DLC';
    await input2.fire('keydown', { key: 'Enter' });
    assert.match(diskContent, /- 林轩\n  - DLC/);

    // Delete DLC -> writes back to markdown file
    await handle.map.fire('keydown', { key: 'Delete' });
    assert.doesNotMatch(diskContent, /DLC/);

    // Fullscreen toggle mounts onto doc.body and cleanup restores cleanly
    const fullBtn = handle.map.querySelector('[aria-label="全屏查看"]');
    await fullBtn.fire('click');
    assert.ok(doc.body.querySelector('.jv-md-fullscreen-host'));
    assert.equal(handle.map.classList.contains('is-fullscreen'), true);
    handle.cleanup();
    assert.equal(doc.body.querySelector('.jv-md-fullscreen-host'), null);
    assert.equal(handle.map.classList.contains('is-fullscreen'), false);
  } finally {
    global.requestAnimationFrame = prevRaf;
  }
});

test('tokenizeInlineLinks and renderInlineMindmap support wikilinks, markdown links, bare URLs, and reject unsafe schemes', async () => {
  const toks = mm.tokenizeInlineLinks('看 [[心愿单]]、[[SnC/人物/丹扬|丹扬老师]]、[OpenAI](https://openai.com) 和 https://example.com/a. 还有 [bad](javascript:alert(1))');
  const links = toks.filter(t => t.type !== 'text');
  assert.deepEqual(links, [
    { type: 'wiki', target: '心愿单', label: '心愿单' },
    { type: 'wiki', target: 'SnC/人物/丹扬', label: '丹扬老师' },
    { type: 'url', target: 'https://openai.com', label: 'OpenAI' },
    { type: 'url', target: 'https://example.com/a', label: 'example.com/a' }
  ]);

  const { doc } = makeDom();
  const host = doc.createElement('div');
  doc.body.appendChild(host);
  const openedLinks = [];
  const app = {
    vault: { getAbstractFileByPath: () => null },
    workspace: { openLinkText: async (target, src, mode) => { openedLinks.push({ target, src, mode }); } }
  };
  const prevRaf = global.requestAnimationFrame;
  global.requestAnimationFrame = fn => { fn(); return 1; };
  try {
    const handle = mm.renderInlineMindmap({
      plugin: {}, app,
      source: '组会\n- [[心愿单]]\n- [文档](https://obsidian.md)',
      container: host, ctx: { sourcePath: 'SnC/笔记.md' }, setIcon: () => {}, Notice: class {}
    });
    const wikiA = handle.map.querySelector('a.jv-inline-link.is-wiki');
    assert.ok(wikiA);
    assert.equal(wikiA.textContent, '心愿单');
    await wikiA.fire('click');
    assert.deepEqual(openedLinks, [{ target: '心愿单', src: 'SnC/笔记.md', mode: 'tab' }]);
    handle.cleanup();
  } finally {
    global.requestAnimationFrame = prevRaf;
  }
});

test('inline xmind fold state syncs across devices via Obsidian/思维导图折叠状态.json and live modify events', async () => {
  const prevRaf = global.requestAnimationFrame;
  global.requestAnimationFrame = fn => { fn(); return 0; };
  try {
    const storeFiles = new Map();
    const modifyListeners = [];
    const makeDeviceApp = () => ({
      vault: {
        getAbstractFileByPath(p) {
          if (p === 'SnC/组会.md') return { path: p, extension: 'md' };
          if (storeFiles.has(p)) return { path: p, extension: 'json' };
          return null;
        },
        async read(f) { return storeFiles.get(f.path) || ''; },
        async create(p, content) { storeFiles.set(p, content); },
        async modify(f, content) { storeFiles.set(f.path, content); },
        async createFolder() {},
        adapter: {
          async exists(p) { return storeFiles.has(p); },
          async read(p) { return storeFiles.get(p) || ''; },
          async write(p, content) { storeFiles.set(p, content); }
        },
        on(ev, fn) { if (ev === 'modify') modifyListeners.push(fn); return { ev, fn }; }
      },
      workspace: {}
    });

    const source = '组会\n- 一级A\n  - 子A1\n- 一级B\n  - 子B1';

    // Device 1 (Mac): fold 一级A and flush to vault JSON
    const { doc } = makeDom();
    const macPlugin = {};
    const macApp = makeDeviceApp();
    const macHost = doc.createElement('div');
    doc.body.appendChild(macHost);
    const macHandle = mm.renderInlineMindmap({
      plugin: macPlugin, app: macApp, source, container: macHost,
      ctx: { sourcePath: 'SnC/组会.md' }, setIcon: () => {}, Notice: class {}
    });
    const branchA = macHandle.map.querySelectorAll('.jv-md-branch').find(b => b.dataset.mdWrap === '0.0');
    assert.ok(branchA);
    assert.equal(branchA.classList.contains('is-collapsed'), false);
    await branchA.querySelector('.jv-md-fold').fire('click');
    assert.equal(branchA.classList.contains('is-collapsed'), true);
    await macPlugin.inlineMindmapFoldStore.flush();
    assert.ok(storeFiles.has(mm.INLINE_FOLD_STATE_PATH));
    const saved = JSON.parse(storeFiles.get(mm.INLINE_FOLD_STATE_PATH));
    assert.deepEqual(saved.maps['SnC/组会.md::组会'], ['0.0']);

    // Device 2 (iPad): fresh plugin opens the same note and automatically loads 0.0 folded
    const ipadPlugin = {};
    const ipadApp = makeDeviceApp();
    const ipadHost = doc.createElement('div');
    doc.body.appendChild(ipadHost);
    const ipadHandle = mm.renderInlineMindmap({
      plugin: ipadPlugin, app: ipadApp, source, container: ipadHost,
      ctx: { sourcePath: 'SnC/组会.md' }, setIcon: () => {}, Notice: class {}
    });
    await ipadPlugin.inlineMindmapFoldStore.load();
    await new Promise(r => setTimeout(r, 0));
    const ipadBranchA = ipadHandle.map.querySelectorAll('.jv-md-branch').find(b => b.dataset.mdWrap === '0.0');
    assert.equal(ipadBranchA.classList.contains('is-collapsed'), true, 'iPad must see Mac folded branch');

    // External iCloud sync: Mac unfolds 0.0 and folds 0.1 -> iPad receives modify event live
    storeFiles.set(mm.INLINE_FOLD_STATE_PATH, JSON.stringify({ maps: { 'SnC/组会.md::组会': ['0.1'] } }));
    ipadPlugin.inlineMindmapFoldStore.ignoreUntil = 0;
    for (const fn of modifyListeners) fn({ path: mm.INLINE_FOLD_STATE_PATH });
    await new Promise(r => setTimeout(r, 10));
    assert.equal(ipadHandle.map.querySelectorAll('.jv-md-branch').find(b => b.dataset.mdWrap === '0.0').classList.contains('is-collapsed'), false);
    assert.equal(ipadHandle.map.querySelectorAll('.jv-md-branch').find(b => b.dataset.mdWrap === '0.1').classList.contains('is-collapsed'), true);

    macHandle.cleanup();
    ipadHandle.cleanup();
  } finally {
    global.requestAnimationFrame = prevRaf;
  }
});

test('inline xmind canvas pans horizontally on Shift+wheel when deltaY is non-zero', async () => {
  const prevRaf = global.requestAnimationFrame;
  global.requestAnimationFrame = fn => { fn(); return 0; };
  try {
    const { doc } = makeDom();
    const host = doc.createElement('div');
    doc.body.appendChild(host);
    const handle = mm.renderInlineMindmap({
      plugin: {}, app: { vault: { getAbstractFileByPath: () => null }, workspace: {} },
      source: '主题\n- 分支1\n- 分支2', container: host, ctx: { sourcePath: 'note.md' }, setIcon: () => {}, Notice: class {}
    });
    const stage = handle.map.querySelector('.jv-md-stage');
    const parseTx = () => {
      const m = String(stage.style.transform || '').match(/translate\(([-\d.]+)px,\s*([-\d.]+)px\)/);
      return m ? { x: Number(m[1]), y: Number(m[2]) } : { x: 0, y: 0 };
    };
    const t0 = parseTx();
    await handle.map.fire('wheel', { shiftKey: true, deltaX: 0, deltaY: 100, deltaMode: 0 });
    const t1 = parseTx();
    assert.equal(t1.x, t0.x - 100);
    assert.equal(t1.y, t0.y);

    await handle.map.fire('wheel', { shiftKey: true, deltaX: -40, deltaY: 0, deltaMode: 0 });
    const t2 = parseTx();
    assert.equal(t2.x, t0.x - 60);
    assert.equal(t2.y, t0.y);

    handle.cleanup();
  } finally {
    global.requestAnimationFrame = prevRaf;
  }
});

test('inline xmind canvas Windows Ctrl+wheel zooms smoothly across pixel, line, and page deltaMode without jumping to 250%', async () => {
  const prevRaf = global.requestAnimationFrame;
  global.requestAnimationFrame = fn => { fn(); return 0; };
  try {
    const { doc } = makeDom();
    const host = doc.createElement('div');
    doc.body.appendChild(host);
    const handle = mm.renderInlineMindmap({
      plugin: {}, app: { vault: { getAbstractFileByPath: () => null }, workspace: {} },
      source: '主题\n- 分支1\n- 分支2', container: host, ctx: { sourcePath: 'note.md' }, setIcon: () => {}, Notice: class {}
    });
    const stage = handle.map.querySelector('.jv-md-stage');
    const parseScale = () => Number(String(stage.style.transform || '').match(/scale\(([-\d.]+)\)/)?.[1]);
    const k0 = parseScale();
    assert.ok(Number.isFinite(k0) && k0 > 0);

    // One Windows Ctrl+wheel notch up (deltaY = -120) must zoom by ~18%, never jumping to 2.5
    await handle.map.fire('wheel', { ctrlKey: true, deltaY: -120, deltaMode: 0, clientX: 200, clientY: 150 });
    const k1 = parseScale();
    assert.ok(k1 > k0 * 1.12 && k1 < k0 * 1.25, `expected bounded single-notch zoom from ${k0}, got ${k1}`);

    // Reverse notch (+120) returns to original scale
    await handle.map.fire('wheel', { ctrlKey: true, deltaY: 120, deltaMode: 0, clientX: 200, clientY: 150 });
    const k2 = parseScale();
    assert.ok(Math.abs(k2 - k0) < 1e-4, `expected reversible zoom back to ${k0}, got ${k2}`);

    // Page mode (deltaMode = 2, deltaY = -1) stays bounded
    await handle.map.fire('wheel', { ctrlKey: true, deltaY: -1, deltaMode: 2, clientX: 200, clientY: 150 });
    const k3 = parseScale();
    assert.ok(k3 > k0 * 1.12 && k3 < k0 * 1.25, `expected bounded page-mode zoom from ${k0}, got ${k3}`);

    // Line mode (deltaMode = 1, deltaY = -3) stays bounded
    await handle.map.fire('wheel', { ctrlKey: true, deltaY: 1, deltaMode: 2, clientX: 200, clientY: 150 });
    await handle.map.fire('wheel', { ctrlKey: true, deltaY: -3, deltaMode: 1, clientX: 200, clientY: 150 });
    const k4 = parseScale();
    assert.ok(k4 > k0 * 1.12 && k4 < k0 * 1.25, `expected bounded line-mode zoom from ${k0}, got ${k4}`);

    handle.cleanup();
  } finally {
    global.requestAnimationFrame = prevRaf;
  }
});
