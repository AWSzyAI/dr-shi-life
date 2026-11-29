'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const path = require('node:path');
const url = require('node:url');
const { readUiBundle } = require('./build.cjs');

const settle = () => new Promise(resolve => setImmediate(resolve));

class MockNode {
  constructor(tag = 'div', doc = null) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    this.children = [];
    this.attrs = {};
    this.dataset = {};
    this.className = '';
    this.parentElement = null;
    this.events = {};
    this.captureEvents = {};
    const classes = () => this.className.split(/\s+/).filter(Boolean);
    this.classList = {
      contains: name => classes().includes(name),
      add: (...names) => { this.className = [...new Set([...classes(), ...names])].join(' '); },
      remove: (...names) => { this.className = classes().filter(name => !names.includes(name)).join(' '); }
    };
  }
  appendChild(node) { node.parentElement = this; this.children.push(node); return node; }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'class') this.className = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  all() { return this.children.flatMap(c => [c, ...c.all()]); }
  matches(selector) {
    if (!selector) return false;
    if (selector.includes(',')) return selector.split(',').some(s => this.matches(s.trim()));
    const m = selector.match(/^([a-z]+)?(?:\.([\w-]+))?(?:\[([^=\]]+)\])?$/i);
    if (!m) return false;
    if (m[1] && this.tagName !== m[1].toUpperCase()) return false;
    if (m[2] && !this.classList.contains(m[2])) return false;
    if (m[3] && !(m[3] in this.attrs)) return false;
    return true;
  }
  closest(selector) { return this.matches(selector) ? this : (this.parentElement?.closest(selector) || null); }
  querySelectorAll(selector) { return this.all().filter(n => n.matches(selector)); }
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
  dispatch(type, props = {}) {
    const event = {
      type, target: this, button: 0,
      defaultPrevented: false, stopped: false, immediateStopped: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.stopped = true; },
      stopImmediatePropagation() { this.stopped = true; this.immediateStopped = true; },
      ...props
    };
    const chain = [];
    for (let n = this; n; n = n.parentElement) chain.push(n);
    for (let i = chain.length - 1; i >= 0; i--) {
      for (const fn of chain[i].captureEvents[type] || []) {
        fn(event);
        if (event.immediateStopped) return event;
      }
      if (event.stopped) return event;
    }
    for (let i = 0; i < chain.length; i++) {
      for (const fn of chain[i].events[type] || []) {
        fn(event);
        if (event.immediateStopped) return event;
      }
      if (event.stopped) return event;
    }
    return event;
  }
}

function loadLocalHtmlEnv({ files = new Set(), basePath = 'C:\\Users\\szy\\iCloudDrive\\iCloud~md~obsidian\\Dr.Shi', electronShell = null } = {}) {
  const notices = [];
  const doc = new MockNode('#document');
  const postProcessors = [];
  const domCleanups = [];
  const origOpenCalls = [];
  const defaultAppCalls = [];

  class Plugin {
    constructor(app) { this.app = app; }
    registerMarkdownPostProcessor(fn) { postProcessors.push(fn); }
    registerDomEvent(el, type, fn, opts) {
      el.addEventListener(type, fn, opts);
      domCleanups.push(() => el.removeEventListener(type, fn, opts));
    }
  }
  class Shell {}
  class Notice { constructor(msg) { notices.push(msg); } }

  const app = {
    vault: {
      adapter: {
        basePath,
        exists: async p => files.has(p),
        getFullPath: p => basePath.includes('\\')
          ? basePath.replace(/[\\/]+$/, '') + '\\' + p.split('/').join('\\')
          : basePath.replace(/[\\/]+$/, '') + '/' + p
      }
    },
    workspace: {
      activeFile: { path: 'Now.md' },
      getActiveFile() { return this.activeFile; },
      getLeavesOfType: () => [],
      detachLeavesOfType: () => {},
      openLinkText(linktext, sourcePath, newLeaf) {
        origOpenCalls.push({ linktext, sourcePath, newLeaf });
        return Promise.resolve('orig');
      }
    },
    openWithDefaultApp(vaultPath) { defaultAppCalls.push(vaultPath); }
  };

  const ctx = {
    module: { exports: {} }, exports: {}, console, setTimeout, clearTimeout,
    document: doc,
    window: {},
    require: id => {
      if (id === 'obsidian') {
        return { Plugin, ItemView: Shell, Modal: Shell, Menu: Shell, Notice, Component: Shell, MarkdownRenderer: {}, setIcon() {}, PluginSettingTab: Shell, Setting: Shell };
      }
      if (id === 'electron') {
        if (!electronShell) throw new Error('no electron');
        return { shell: electronShell };
      }
      if (id === 'path') return path;
      if (id === 'url') return url;
      throw new Error('unexpected require: ' + id);
    },
    __lifeData: { LifeData: Shell, plainTitle: s => s },
    __todoData: { TodoData: Shell, TODO_SCOPE_LIST: [] },
    __resourceData: { ResourceData: Shell },
    __ideaData: { IdeaData: Shell },
    __kgraphData: { KnowledgeGraphData: Shell },
    __mindmap: {},
    __collectionData: { CollectionData: Shell },
    __imageData: { ImageData: Shell, isImagePath: () => false },
    __imageOrganizer: { ImageOrganizer: Shell },
    __journalData: { JournalData: Shell, JOURNALS: { journal: {}, phd: {}, love: {} }, journalText: s => s, journalExcerpt: s => s }
  };
  vm.runInNewContext(
    readUiBundle() + '\nmodule.exports.parseLocalHtmlLink = parseLocalHtmlLink;\nmodule.exports.resolveExistingLocalHtml = resolveExistingLocalHtml;\nmodule.exports.openLocalHtmlInBrowser = openLocalHtmlInBrowser;',
    ctx
  );

  const DrShiLife = ctx.module.exports;
  const plugin = new DrShiLife(app);
  plugin.saveState = async () => {};
  plugin.installLocalHtmlLinks();
  return {
    plugin, app, doc, notices, postProcessors, origOpenCalls, defaultAppCalls,
    parseLocalHtmlLink: DrShiLife.parseLocalHtmlLink,
    resolveExistingLocalHtml: DrShiLife.resolveExistingLocalHtml,
    cleanup() {
      plugin.onunload();
      for (const fn of domCleanups) fn();
    }
  };
}

test('parseLocalHtmlLink resolves vault-relative and note-relative HTML paths and rejects unsafe inputs', () => {
  const env = loadLocalHtmlEnv();
  const clone = v => (v === null ? null : JSON.parse(JSON.stringify(v)));
  try {
    assert.deepEqual(
      clone(env.parseLocalHtmlLink('2-Areas/钱/支出/硬指标结构图.html', 'Now.md')),
      { candidates: ['2-Areas/钱/支出/硬指标结构图.html'], suffix: '' }
    );
    assert.deepEqual(
      clone(env.parseLocalHtmlLink('./支出/硬指标结构图.html', '2-Areas/钱/现金流系统.md')),
      { candidates: ['2-Areas/钱/支出/硬指标结构图.html'], suffix: '' }
    );
    assert.deepEqual(
      clone(env.parseLocalHtmlLink('支出/硬指标结构图.html', '2-Areas/钱/现金流系统.md')),
      { candidates: ['2-Areas/钱/支出/硬指标结构图.html', '支出/硬指标结构图.html'], suffix: '' }
    );
    assert.deepEqual(
      clone(env.parseLocalHtmlLink('../支出/消费分析看板.html?tab=1#top', '2-Areas/钱/子目录/note.md')),
      { candidates: ['2-Areas/钱/支出/消费分析看板.html'], suffix: '?tab=1#top' }
    );
    assert.deepEqual(
      clone(env.parseLocalHtmlLink('2-Areas/%E9%92%B1/%E6%94%AF%E5%87%BA/%E5%AD%98%E6%AC%BE%E6%9B%B2%E7%BA%BF.html', 'Now.md')),
      { candidates: ['2-Areas/钱/支出/存款曲线.html'], suffix: '' }
    );

    // Reject schemes, absolute paths, drive paths, vault escapes, and non-HTML files
    for (const bad of [
      'file:///Users/szy/Library/Mobile%20Documents/iCloud~md~obsidian/Documents/Dr.Shi/2-Areas/钱/支出/硬指标结构图.html',
      'https://awszyai.github.io/device/index.html',
      'obsidian://dr-shi-life?vault=Dr.Shi',
      'C:/Users/szy/test.html',
      'C:\\Users\\szy\\test.html',
      '/etc/passwd.html',
      '//example.com/a.html',
      '../../../outside.html',
      '%2e%2e/%2e%2e/%2e%2e/outside.html',
      '2-Areas/钱/现金流系统.md',
      '2-Areas/钱/现金流系统',
      '#heading',
      ''
    ]) {
      assert.equal(env.parseLocalHtmlLink(bad, '2-Areas/钱/现金流系统.md'), null, `should reject: ${bad}`);
    }
  } finally {
    env.cleanup();
  }
});

test('Reading View post-processor and click handler open local HTML via Electron on Windows and macOS', async () => {
  const openedPaths = [];
  const openedUrls = [];
  const electronShell = {
    openPath: async p => { openedPaths.push(p); return ''; },
    openExternal: async u => { openedUrls.push(u); }
  };
  const files = new Set(['2-Areas/钱/支出/硬指标结构图.html', '2-Areas/钱/支出/存款曲线.html']);

  const env = loadLocalHtmlEnv({
    files,
    basePath: 'C:\\Users\\szy\\iCloudDrive\\iCloud~md~obsidian\\Dr.Shi',
    electronShell
  });
  try {
    const view = new MockNode('div', env.doc);
    view.className = 'markdown-preview-view';
    env.doc.appendChild(view);

    const link = new MockNode('a', env.doc);
    link.className = 'internal-link is-unresolved';
    link.setAttribute('data-href', '2-Areas/钱/支出/硬指标结构图.html');
    link.setAttribute('href', '2-Areas/钱/支出/硬指标结构图.html');
    view.appendChild(link);

    const hashLink = new MockNode('a', env.doc);
    hashLink.className = 'internal-link is-unresolved';
    hashLink.setAttribute('href', './支出/存款曲线.html#month');
    view.appendChild(hashLink);

    const missingLink = new MockNode('a', env.doc);
    missingLink.className = 'internal-link is-unresolved';
    missingLink.setAttribute('href', '2-Areas/钱/支出/不存在.html');
    view.appendChild(missingLink);

    // Run post-processor as Now.md and 2-Areas/钱/现金流系统.md
    env.postProcessors[0](view, { sourcePath: 'Now.md' });
    await settle();
    assert.equal(link.classList.contains('is-unresolved'), false, 'existing HTML link must clear is-unresolved');
    assert.equal(link.dataset.drShiLocalHtml, '2-Areas/钱/支出/硬指标结构图.html');
    assert.equal(missingLink.classList.contains('is-unresolved'), true, 'missing HTML link stays unresolved');

    // Re-run on nested note for ./支出/存款曲线.html#month
    const nestedView = new MockNode('div', env.doc);
    nestedView.className = 'markdown-preview-view';
    env.doc.appendChild(nestedView);
    nestedView.appendChild(hashLink);
    env.postProcessors[0](nestedView, { sourcePath: '2-Areas/钱/现金流系统.md' });
    await settle();
    assert.equal(hashLink.dataset.drShiLocalHtml, '2-Areas/钱/支出/存款曲线.html');
    assert.equal(hashLink.dataset.drShiLocalHtmlSuffix, '#month');

    // Click plain link -> opens native OS path via shell.openPath
    const evt1 = link.dispatch('click');
    await settle();
    assert.equal(evt1.defaultPrevented, true);
    assert.equal(evt1.stopped, true);
    assert.deepEqual(openedPaths, ['C:\\Users\\szy\\iCloudDrive\\iCloud~md~obsidian\\Dr.Shi\\2-Areas\\钱\\支出\\硬指标结构图.html']);

    // Click link with #hash -> opens file:// URL + suffix via shell.openExternal
    const evt2 = hashLink.dispatch('click');
    await settle();
    assert.equal(evt2.defaultPrevented, true);
    assert.equal(openedUrls.length, 1);
    assert.ok(openedUrls[0].startsWith('file:///') && openedUrls[0].endsWith('#month'), `unexpected url: ${openedUrls[0]}`);
  } finally {
    env.cleanup();
  }
});

test('openLinkText intercepts existing relative HTML links (Live Preview) and passes normal notes through, restoring on onunload', async () => {
  const openedPaths = [];
  const electronShell = { openPath: async p => { openedPaths.push(p); return ''; } };
  const files = new Set(['2-Areas/钱/支出/消费分析看板.html']);

  const env = loadLocalHtmlEnv({
    files,
    basePath: '/Users/szy/Library/Mobile Documents/iCloud~md~obsidian/Documents/Dr.Shi',
    electronShell
  });
  try {
    // Existing relative HTML link from nested note -> intercepted
    await env.app.workspace.openLinkText('./支出/消费分析看板.html', '2-Areas/钱/现金流系统.md', 'tab');
    assert.deepEqual(openedPaths, ['/Users/szy/Library/Mobile Documents/iCloud~md~obsidian/Documents/Dr.Shi/2-Areas/钱/支出/消费分析看板.html']);
    assert.equal(env.origOpenCalls.length, 0);

    // Normal markdown link -> passed straight to original openLinkText
    const res = await env.app.workspace.openLinkText('2-Areas/钱/现金流系统', 'Now.md', false);
    assert.equal(res, 'orig');
    assert.equal(env.origOpenCalls.length, 1);
    assert.equal(env.origOpenCalls[0].linktext, '2-Areas/钱/现金流系统');

    // Missing HTML file -> falls back to original openLinkText
    await env.app.workspace.openLinkText('./支出/missing.html', '2-Areas/钱/现金流系统.md', false);
    assert.equal(env.origOpenCalls.length, 2);
  } finally {
    env.cleanup();
  }

  // After onunload, openLinkText is restored to original
  await env.app.workspace.openLinkText('./支出/消费分析看板.html', '2-Areas/钱/现金流系统.md', false);
  assert.equal(env.origOpenCalls.length, 3);
});

test('falls back to app.openWithDefaultApp when Electron is unavailable (mobile)', async () => {
  const files = new Set(['2-Areas/钱/支出/每日余额柱状图.html']);
  const env = loadLocalHtmlEnv({ files, electronShell: null });
  try {
    await env.app.workspace.openLinkText('2-Areas/钱/支出/每日余额柱状图.html', 'Now.md');
    assert.deepEqual(env.defaultAppCalls, ['2-Areas/钱/支出/每日余额柱状图.html']);
  } finally {
    env.cleanup();
  }
});
