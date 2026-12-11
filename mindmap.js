'use strict';

const MINDMAP_PALETTE = ['#8ccfb0', '#79c6c9', '#8ab6e8', '#b7a3e0', '#e6c26e', '#f5a46c'];

function assignPaths(node, path = '0', depth = 0) {
  node.path = path;
  node.depth = depth;
  node.children = Array.isArray(node.children) ? node.children : [];
  for (let i = 0; i < node.children.length; i++) {
    assignPaths(node.children[i], `${path}.${i}`, depth + 1);
  }
  return node;
}

const BULLET_RE = /^(?:[-*+•]\s+|\d+[.)]\s+)/;
const FENCE_OPEN_RE = /^([ \t]*)(`{3,})\s*(?:xmind|mindmap)(?:\s.*)?$/i;
const SAFE_URL_RE = /^(?:https?|obsidian|mailto):/i;
const INLINE_LINK_RE = /\[\[([^\]\r\n]+)\]\]|\[([^\]\r\n]+)\]\(([^)\s\r\n]+)\)|(https?:\/\/[^\s<>()[\]"'，。；！？、]+)/g;

function tokenizeInlineLinks(text) {
  const str = String(text ?? '');
  if (!str) return [{ type: 'text', text: '' }];
  const tokens = [];
  let last = 0;
  INLINE_LINK_RE.lastIndex = 0;
  let m;
  while ((m = INLINE_LINK_RE.exec(str)) !== null) {
    if (m.index > last) tokens.push({ type: 'text', text: str.slice(last, m.index) });
    if (m[1] !== undefined) {
      const inner = m[1].trim();
      const bar = inner.indexOf('|');
      const target = (bar >= 0 ? inner.slice(0, bar) : inner).trim();
      const alias = bar >= 0 ? inner.slice(bar + 1).trim() : '';
      if (target) {
        const defaultLabel = target.includes('/') ? target.split('/').pop() : target;
        tokens.push({ type: 'wiki', target, label: alias || defaultLabel });
      } else {
        tokens.push({ type: 'text', text: m[0] });
      }
    } else if (m[2] !== undefined && m[3] !== undefined) {
      const label = m[2].trim();
      const rawTarget = m[3].trim();
      if (SAFE_URL_RE.test(rawTarget)) {
        tokens.push({ type: 'url', target: rawTarget, label: label || rawTarget });
      } else if (!/^[a-z][a-z0-9+.-]*:/i.test(rawTarget) && !rawTarget.startsWith('//')) {
        let decoded = rawTarget;
        try { decoded = decodeURIComponent(rawTarget); } catch (_) {}
        const wikiTarget = decoded.replace(/\.md$/i, '').replace(/^\.\//, '');
        tokens.push({ type: 'wiki', target: wikiTarget, label: label || wikiTarget.split('/').pop() });
      } else {
        tokens.push({ type: 'text', text: m[0] });
      }
    } else if (m[4] !== undefined) {
      let url = m[4], tail = '';
      while (/[.,;:!?]$/.test(url)) { tail = url.slice(-1) + tail; url = url.slice(0, -1); }
      const shortLabel = url.replace(/^https?:\/\//i, '').replace(/\/$/, '');
      tokens.push({ type: 'url', target: url, label: shortLabel.length > 48 ? shortLabel.slice(0, 46) + '…' : shortLabel });
      if (tail) tokens.push({ type: 'text', text: tail });
    }
    last = INLINE_LINK_RE.lastIndex;
  }
  if (last < str.length) tokens.push({ type: 'text', text: str.slice(last) });
  return tokens.length ? tokens : [{ type: 'text', text: str }];
}

function openInlineLink(app, link, sourcePath = '') {
  if (!link || !link.target) return;
  if (link.type === 'wiki') {
    if (typeof app?.workspace?.openLinkText === 'function') {
      return Promise.resolve(app.workspace.openLinkText(link.target, sourcePath || '', 'tab'));
    }
    return;
  }
  if (link.type === 'url' && SAFE_URL_RE.test(link.target)) {
    if (typeof window !== 'undefined' && typeof window.open === 'function') {
      window.open(link.target, '_blank', 'noopener');
    }
  }
}

function renderInlineLinks(targetEl, text, onOpen) {
  const str = String(text ?? '');
  const tokens = tokenizeInlineLinks(str);
  const hasLink = tokens.some(t => t.type !== 'text');
  if (!hasLink) {
    targetEl.textContent = str;
    return false;
  }
  if (typeof targetEl.empty === 'function') targetEl.empty();
  else targetEl.textContent = '';
  const doc = targetEl.ownerDocument;
  for (const tok of tokens) {
    if (tok.type === 'text') {
      if (doc.createTextNode) targetEl.appendChild(doc.createTextNode(tok.text));
      else mkEl(targetEl, 'span', '', tok.text);
      continue;
    }
    const a = mkEl(targetEl, 'a', 'jv-inline-link ' + (tok.type === 'wiki' ? 'is-wiki' : 'is-url'), tok.label);
    a.setAttribute('href', tok.type === 'url' ? tok.target : '#');
    a.dataset.linkKind = tok.type;
    a.dataset.linkTarget = tok.target;
    a.draggable = false;
    a.title = tok.type === 'wiki' ? `打开笔记：${tok.target}` : tok.target;
    a.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      Promise.resolve(onOpen?.(tok)).catch(() => {});
    });
    a.addEventListener('dblclick', e => { e.stopPropagation(); });
    a.addEventListener('pointerdown', e => { e.stopPropagation(); });
    a.addEventListener('mousedown', e => { e.stopPropagation(); });
  }
  return true;
}

function parseMindmapMarkdown(source, fallbackRoot = '思维导图') {
  const nonEmpty = String(source || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter(l => l.trim().length > 0);

  if (!nonEmpty.length) {
    const emptyRoot = { text: String(fallbackRoot || '思维导图'), children: [], _format: 'title' };
    return assignPaths(emptyRoot);
  }

  const firstExpanded = nonEmpty[0].replace(/\t/g, '  ');
  const firstIndent = firstExpanded.match(/^ */)[0].length;
  const firstTrimmed = firstExpanded.trim();
  const firstIsBullet = BULLET_RE.test(firstTrimmed);

  // Title-first syntax:
  // title
  // - A
  //    - B
  // - C
  if (firstIndent === 0 && !firstIsBullet) {
    const titleText = firstTrimmed.replace(/^#+\s+/, '').trim() || String(fallbackRoot || '思维导图');
    const root = { text: titleText, children: [], _format: 'title' };
    const stack = [];
    for (let i = 1; i < nonEmpty.length; i++) {
      const expanded = nonEmpty[i].replace(/\t/g, '  ');
      const indent = expanded.match(/^ */)[0].length;
      const text = expanded.trim().replace(BULLET_RE, '').trim();
      if (!text) continue;
      const node = { text, children: [] };
      while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
      if (stack.length) stack[stack.length - 1].node.children.push(node);
      else root.children.push(node);
      stack.push({ indent, node });
    }
    return assignPaths(root);
  }

  const roots = [];
  const stack = [];
  for (const raw of nonEmpty) {
    const expanded = raw.replace(/\t/g, '  ');
    const indent = expanded.match(/^ */)[0].length;
    const text = expanded.trim().replace(BULLET_RE, '').trim();
    if (!text) continue;
    const node = { text, children: [] };
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    if (stack.length) stack[stack.length - 1].node.children.push(node);
    else roots.push(node);
    stack.push({ indent, node });
  }
  let root;
  if (roots.length === 1) {
    root = roots[0];
    root._format = 'bullet';
  } else if (roots.length > 1) {
    root = { text: String(fallbackRoot || '思维导图'), children: roots, _format: 'title' };
  } else {
    root = { text: String(fallbackRoot || '思维导图'), children: [], _format: 'title' };
  }
  return assignPaths(root);
}

function serializeMindmapTree(root) {
  const out = [];
  const titleStyle = root?._format !== 'bullet';
  const cleanText = v => String(v || '').replace(/[\r\n]+/g, ' ').trim() || '未命名';
  if (titleStyle) {
    out.push(cleanText(root.text));
    const walk = (node, depth) => {
      out.push(`${'  '.repeat(depth)}- ${cleanText(node.text)}`);
      for (const child of node.children || []) walk(child, depth + 1);
    };
    for (const child of root.children || []) walk(child, 0);
  } else {
    const walk = (node, depth) => {
      out.push(`${'  '.repeat(depth)}- ${cleanText(node.text)}`);
      for (const child of node.children || []) walk(child, depth + 1);
    };
    walk(root, 0);
  }
  return out.join('\n');
}

function countDescendants(node) {
  let n = 0;
  for (const c of node?.children || []) n += 1 + countDescendants(c);
  return n;
}

function subtreeWeight(node) {
  let w = 1;
  for (const c of node?.children || []) w += subtreeWeight(c);
  return w;
}

function findNodeByPath(root, path) {
  if (!root || typeof path !== 'string') return null;
  if (path === '0') return root;
  if (!path.startsWith('0.')) return null;
  let cur = root;
  for (const seg of path.slice(2).split('.')) {
    const idx = Number(seg);
    if (!Number.isInteger(idx) || idx < 0 || !cur.children?.[idx]) return null;
    cur = cur.children[idx];
  }
  return cur;
}

function findParentAndIndex(root, path) {
  if (!root || typeof path !== 'string' || path === '0' || !path.startsWith('0.')) return null;
  const parts = path.split('.');
  const idx = Number(parts.pop());
  const parent = findNodeByPath(root, parts.join('.'));
  if (!parent || !Number.isInteger(idx) || idx < 0 || idx >= parent.children.length) return null;
  return { parent, index: idx };
}

function replaceMindmapBlock(fileText, sectionInfo, oldSource, newSource) {
  const eol = /\r\n/.test(fileText) ? '\r\n' : '\n';
  const lines = String(fileText).split(/\r?\n/);
  const norm = s => String(s || '').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  const oldNorm = norm(oldSource);
  const newLines = norm(newSource).split('\n');

  const trySpan = (start, end) => {
    if (start < 0 || end <= start || end >= lines.length) return null;
    const openMatch = lines[start].match(FENCE_OPEN_RE);
    if (!openMatch) return null;
    const fenceIndent = openMatch[1];
    const fenceTicks = openMatch[2].length;
    const closeMatch = lines[end].match(/^([ \t]*)(`{3,})[ \t]*$/);
    if (!closeMatch || closeMatch[2].length < fenceTicks) return null;
    const bodyLines = lines.slice(start + 1, end).map(l => (fenceIndent && l.startsWith(fenceIndent) ? l.slice(fenceIndent.length) : l));
    if (norm(bodyLines.join('\n')) !== oldNorm) return null;
    const replacement = newLines.map(l => fenceIndent + l);
    const updated = [...lines.slice(0, start + 1), ...replacement, ...lines.slice(end)];
    return updated.join(eol);
  };

  if (sectionInfo && Number.isInteger(sectionInfo.lineStart) && Number.isInteger(sectionInfo.lineEnd)) {
    const direct = trySpan(sectionInfo.lineStart, sectionInfo.lineEnd);
    if (direct !== null) return direct;
  }

  for (let i = 0; i < lines.length; i++) {
    const openMatch = lines[i].match(FENCE_OPEN_RE);
    if (!openMatch) continue;
    const ticks = openMatch[2].length;
    for (let j = i + 1; j < lines.length; j++) {
      const closeMatch = lines[j].match(/^[ \t]*(`{3,})[ \t]*$/);
      if (closeMatch && closeMatch[1].length >= ticks) {
        const res = trySpan(i, j);
        if (res !== null) return res;
        i = j;
        break;
      }
    }
  }
  throw new Error('未找到对应的 xmind / mindmap 代码块，可能已被外部修改。');
}

function isFullpageMindmapNote(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) return false;
  const noFm = rawText.replace(/^\uFEFF/, '').replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, '');
  const lines = noFm.split(/\r?\n/);
  let mapBlocks = 0;
  let otherProseLines = 0;
  for (let i = 0; i < lines.length; i++) {
    const openMatch = lines[i].match(FENCE_OPEN_RE);
    if (openMatch) {
      mapBlocks++;
      const ticks = openMatch[2].length;
      while (++i < lines.length) {
        const closeMatch = lines[i].match(/^[ \t]*(`{3,})[ \t]*$/);
        if (closeMatch && closeMatch[1].length >= ticks) break;
      }
      continue;
    }
    const t = lines[i].trim();
    if (!t || /^#+\s/.test(t)) continue;
    otherProseLines++;
  }
  return mapBlocks === 1 && otherProseLines <= 3;
}

function mkEl(parent, tag, cls, text) {
  const e = parent.ownerDocument.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = String(text);
  parent.appendChild(e);
  return e;
}

function mkBtn(parent, label, onClick, cls, symbol, setIcon) {
  const b = mkEl(parent, 'button', cls);
  b.type = 'button';
  if (symbol && setIcon) {
    const ic = mkEl(b, 'span', 'jv-md-icon');
    setIcon(ic, symbol);
    ic.setAttribute('aria-hidden', 'true');
  }
  if (label !== undefined && label !== '') mkEl(b, 'span', '', label);
  b.addEventListener('click', e => {
    e.stopPropagation();
    e.preventDefault();
    onClick(e);
  });
  return b;
}

const INLINE_FOLD_STATE_PATH = 'Obsidian/思维导图折叠状态.json';
const INLINE_FOLD_ABOUT = '笔记内嵌 xmind / mindmap 代码块的折叠状态（跨设备同步）。键为「笔记路径::根节点标题」，值为折叠节点路径列表。';

function cleanFoldPaths(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set(), out = [];
  for (const p of list) {
    if (typeof p !== 'string' || !/^\d+(?:\.\d+)*$/.test(p) || seen.has(p)) continue;
    seen.add(p);
    out.push(p);
    if (out.length >= 2000) break;
  }
  return out;
}

function cleanInlineFoldMaps(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw.maps && typeof raw.maps === 'object' && !Array.isArray(raw.maps) ? raw.maps : raw) : {};
  const out = {};
  let count = 0;
  for (const [k, v] of Object.entries(src)) {
    if (k === 'about' || typeof k !== 'string' || !k || k.length > 400 || /[\x00-\x1f\u2028\u2029]/.test(k)) continue;
    const paths = cleanFoldPaths(v);
    if (!paths.length) continue;
    out[k] = paths;
    if (++count >= 500) break;
  }
  return out;
}

class InlineMindmapFoldStore {
  constructor(app, plugin) {
    this.app = app;
    this.plugin = plugin;
    this.path = INLINE_FOLD_STATE_PATH;
    this.maps = null;
    this.loadedFromDisk = false;
    this.loading = null;
    this.dirtyKeys = new Set();
    this.listeners = new Set();
    this.saveTimer = null;
    this.ignoreUntil = 0;
    this.writeQueue = Promise.resolve();
    const vault = app?.vault;
    if (typeof vault?.on === 'function') {
      const handler = file => {
        if (file?.path !== this.path) return;
        if (Date.now() < this.ignoreUntil) return;
        this.reloadFromDisk().catch(() => {});
      };
      if (typeof plugin?.registerEvent === 'function') plugin.registerEvent(vault.on('modify', handler));
      else vault.on('modify', handler);
    }
  }

  async readDisk() {
    const vault = this.app?.vault;
    if (!vault) return {};
    try {
      const file = vault.getAbstractFileByPath?.(this.path);
      let raw = null;
      if (file && 'extension' in file && typeof vault.read === 'function') {
        raw = await vault.read(file);
      } else if (vault.adapter?.exists && vault.adapter?.read && await vault.adapter.exists(this.path)) {
        raw = await vault.adapter.read(this.path);
      }
      if (!raw) return {};
      return cleanInlineFoldMaps(JSON.parse(raw));
    } catch (_) {
      return {};
    }
  }

  async load() {
    if (this.loadedFromDisk && this.maps !== null) return this.maps;
    if (this.loading) return this.loading;
    this.loading = this.readDisk().then(disk => {
      const merged = { ...disk };
      if (this.maps) {
        for (const key of this.dirtyKeys) {
          if (Array.isArray(this.maps[key]) && this.maps[key].length) merged[key] = this.maps[key];
          else delete merged[key];
        }
      }
      this.maps = merged;
      this.loadedFromDisk = true;
      return this.maps;
    }).finally(() => {
      this.loading = null;
    });
    return this.loading;
  }

  async reloadFromDisk() {
    const disk = await this.readDisk();
    const merged = { ...disk };
    if (this.maps) {
      for (const key of this.dirtyKeys) {
        if (Array.isArray(this.maps[key]) && this.maps[key].length) merged[key] = this.maps[key];
        else delete merged[key];
      }
    }
    this.maps = merged;
    this.loadedFromDisk = true;
    for (const fn of [...this.listeners]) {
      try { fn(this.maps); } catch (_) {}
    }
    return this.maps;
  }

  get(key) {
    if (!key || !this.maps) return null;
    return Array.isArray(this.maps[key]) ? this.maps[key] : [];
  }

  set(key, paths) {
    if (!key) return;
    const clean = cleanFoldPaths(paths);
    if (!this.maps) this.maps = {};
    if (clean.length) this.maps[key] = clean;
    else delete this.maps[key];
    this.dirtyKeys.add(key);
    this.scheduleSave();
  }

  renameKey(oldKey, newKey) {
    if (!oldKey || !newKey || oldKey === newKey || !this.maps) return;
    if (Array.isArray(this.maps[oldKey]) && this.maps[oldKey].length) {
      this.maps[newKey] = this.maps[oldKey];
      delete this.maps[oldKey];
      this.dirtyKeys.add(oldKey);
      this.dirtyKeys.add(newKey);
      this.scheduleSave();
    }
  }

  scheduleSave(delay = 250) {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.write().catch(() => {});
    }, delay);
    this.saveTimer?.unref?.();
  }

  flush() {
    if (!this.saveTimer && !this.dirtyKeys.size) return Promise.resolve();
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    return this.write().catch(() => {});
  }

  async ensureFolder(folderPath) {
    const vault = this.app?.vault;
    if (!vault || !folderPath) return;
    let cur = '';
    for (const part of folderPath.split('/').filter(Boolean)) {
      cur += (cur ? '/' : '') + part;
      const existing = vault.getAbstractFileByPath?.(cur);
      if (!existing && typeof vault.createFolder === 'function') {
        try { await vault.createFolder(cur); }
        catch (_) {}
      }
    }
  }

  write() {
    this.writeQueue = this.writeQueue.catch(() => {}).then(async () => {
      if (!this.dirtyKeys.size) return;
      const vault = this.app?.vault;
      if (!vault) return;
      if (!this.loadedFromDisk) await this.load();
      const cleaned = cleanInlineFoldMaps({ maps: this.maps || {} });
      this.maps = cleaned;
      const payload = JSON.stringify({ about: INLINE_FOLD_ABOUT, maps: cleaned }, null, 1) + '\n';
      this.dirtyKeys.clear();
      this.ignoreUntil = Date.now() + 1500;
      const existing = vault.getAbstractFileByPath?.(this.path);
      if (existing && 'extension' in existing && typeof vault.modify === 'function') {
        await vault.modify(existing, payload);
      } else if (typeof vault.create === 'function') {
        const dir = this.path.split('/').slice(0, -1).join('/');
        if (dir) await this.ensureFolder(dir);
        try {
          await vault.create(this.path, payload);
        } catch (err) {
          const again = vault.getAbstractFileByPath?.(this.path);
          if (again && 'extension' in again && typeof vault.modify === 'function') await vault.modify(again, payload);
          else if (typeof vault.adapter?.write === 'function') await vault.adapter.write(this.path, payload);
          else throw err;
        }
      } else if (typeof vault.adapter?.write === 'function') {
        await vault.adapter.write(this.path, payload);
      }
    });
    return this.writeQueue;
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}

function getInlineFoldStore(plugin, app) {
  if (!app?.vault) return null;
  if (plugin) {
    if (!plugin.inlineMindmapFoldStore) plugin.inlineMindmapFoldStore = new InlineMindmapFoldStore(app, plugin);
    return plugin.inlineMindmapFoldStore;
  }
  return new InlineMindmapFoldStore(app, null);
}

const MAX_INLINE_WHEEL_ZOOM_EXP = 0.2;

function wheelZoomFactor(event) {
  const rawY = Number(event?.deltaY);
  if (!Number.isFinite(rawY) || rawY === 0) return 1;
  const mode = event?.deltaMode || 0;
  const px = mode === 1 ? rawY * 32 : mode === 2 ? rawY * 100 : rawY;
  const abs = Math.abs(px);
  const sign = -Math.sign(px);
  const exp = event?.ctrlKey
    ? sign * MAX_INLINE_WHEEL_ZOOM_EXP * (abs / (abs + 22))
    : Math.max(-MAX_INLINE_WHEEL_ZOOM_EXP, Math.min(MAX_INLINE_WHEEL_ZOOM_EXP, -px * 0.0018));
  return Math.exp(exp);
}

function renderInlineMindmap({ plugin, app, source, container, ctx, setIcon, Notice }) {
  const doc = container.ownerDocument;
  const sourcePath = ctx?.sourcePath || '';
  const fallbackRoot = sourcePath ? sourcePath.split('/').pop().replace(/\.md$/i, '') : '思维导图';
  let currentSource = String(source || '');
  let tree = parseMindmapMarkdown(currentSource, fallbackRoot);
  const writable = Boolean(sourcePath && app?.vault?.getAbstractFileByPath?.(sourcePath));

  const sectionInfo = ctx?.getSectionInfo?.(container) || null;
  if (plugin && !plugin.inlineMindmapState) plugin.inlineMindmapState = new Map();
  const stateKey = `${sourcePath || '__anon'}::${sectionInfo ? 'line:' + sectionInfo.lineStart : 'root:' + tree.text}`;
  const existedInMem = Boolean(plugin?.inlineMindmapState?.has(stateKey));
  let persistKey = sourcePath ? `${sourcePath}::${tree.text}` : '';
  const foldStore = persistKey && (app?.vault?.adapter || app?.vault?.read || app?.vault?.create) ? getInlineFoldStore(plugin, app) : null;
  const initialFold = (!existedInMem && foldStore?.loadedFromDisk) ? (foldStore.get(persistKey) || []) : [];
  const state = plugin?.inlineMindmapState?.get(stateKey) || {
    view: { x: 0, y: 0, k: 1, touched: false },
    collapsed: new Set(initialFold),
    selPath: null,
    refocus: false
  };
  if (plugin?.inlineMindmapState) plugin.inlineMindmapState.set(stateKey, state);
  let localFoldTouched = existedInMem && state.collapsed.size > 0;
  const persistFold = () => {
    localFoldTouched = true;
    if (foldStore && persistKey) foldStore.set(persistKey, [...state.collapsed]);
  };

  container.innerHTML = '';
  const map = mkEl(container, 'div', 'jv-md-map');
  map.tabIndex = 0;
  map.setAttribute('role', 'region');
  map.setAttribute('aria-label', `${tree.text} 思维导图`);

  if (sectionInfo?.text && isFullpageMindmapNote(sectionInfo.text)) {
    map.classList.add('is-fullpage');
  } else if (writable && !sectionInfo?.text && typeof app?.vault?.cachedRead === 'function') {
    const f = app.vault.getAbstractFileByPath(sourcePath);
    if (f) {
      Promise.resolve(app.vault.cachedRead(f)).then(raw => {
        if (map.isConnected && isFullpageMindmapNote(raw)) {
          map.classList.add('is-fullpage');
          if (!state.view.touched) fit();
        }
      }).catch(() => {});
    }
  }

  // Shield Obsidian Live Preview (CM6) from collapsing the widget on clicks, drags, or keys.
  const shield = e => { e.stopPropagation(); };
  for (const type of ['mousedown', 'pointerdown', 'click', 'dblclick', 'dragstart']) {
    map.addEventListener(type, shield);
  }

  const stage = mkEl(map, 'div', 'jv-md-stage');
  const NS = 'http://www.w3.org/2000/svg';
  const svg = doc.createElementNS ? doc.createElementNS(NS, 'svg') : mkEl(stage, 'svg');
  svg.setAttribute('class', 'jv-md-links');
  svg.setAttribute('aria-hidden', 'true');
  stage.appendChild(svg);

  const rootSlot = mkEl(stage, 'div', 'jv-md-root');
  const sideLeft = mkEl(stage, 'div', 'jv-md-side is-left');
  const sideRight = mkEl(stage, 'div', 'jv-md-side is-right');
  const overlay = mkEl(stage, 'div', 'jv-md-overlay');
  const addSib = mkBtn(overlay, '', () => addNode('sibling'), 'jv-md-add is-sibling', 'plus', setIcon);
  addSib.setAttribute('aria-label', '新建同级节点（Enter）');
  addSib.title = '新建同级节点（Enter）';
  const addChild = mkBtn(overlay, '', () => addNode('child'), 'jv-md-add is-child', 'plus', setIcon);
  addChild.setAttribute('aria-label', '新建子节点（Tab）');
  addChild.title = '新建子节点（Tab）';
  addSib.hidden = true;
  addChild.hidden = true;

  // Bottom-right floating toolbar: zoom, fit, fold-all, fullscreen
  const zoomBar = mkEl(map, 'div', 'jv-md-zoom');
  const clamp = k => Math.min(2.5, Math.max(0.15, k));
  let shownZoom = '';
  let zoomFrame = 0;
  let linkFrame = 0;
  let fullscreenHost = null;
  let placeholder = null;
  let saving = false;

  const zoomOutBtn = mkBtn(zoomBar, '', () => zoomBy(1 / 1.2), 'jv-md-zoom-btn', 'minus', setIcon);
  zoomOutBtn.setAttribute('aria-label', '缩小');
  const zoomLabel = mkBtn(zoomBar, '100%', () => { state.view.touched = false; fit(); }, 'jv-md-zoom-label', null, setIcon);
  zoomLabel.title = '适应窗口';
  const zoomInBtn = mkBtn(zoomBar, '', () => zoomBy(1.2), 'jv-md-zoom-btn', 'plus', setIcon);
  zoomInBtn.setAttribute('aria-label', '放大');
  const fitBtn = mkBtn(zoomBar, '', () => { state.view.touched = false; fit(); }, 'jv-md-zoom-btn', 'scan', setIcon);
  fitBtn.setAttribute('aria-label', '适应窗口');
  fitBtn.title = '适应窗口';
  const foldAllBtn = mkBtn(zoomBar, '', () => toggleFoldAll(), 'jv-md-zoom-btn', 'fold-vertical', setIcon);
  foldAllBtn.setAttribute('aria-label', '折叠或展开全部分支');
  foldAllBtn.title = '折叠 / 展开一级分支';
  const fullBtn = mkBtn(zoomBar, '', () => toggleFullscreen(), 'jv-md-zoom-btn', 'maximize-2', setIcon);
  fullBtn.setAttribute('aria-label', '全屏查看');
  fullBtn.title = '全屏查看（Esc 退出）';

  const applyNow = () => {
    stage.style.transform = `translate(${state.view.x}px,${state.view.y}px) scale(${state.view.k})`;
    const z = Math.round(state.view.k * 100) + '%';
    const sp = zoomLabel.querySelector('span');
    if (sp && z !== shownZoom) { shownZoom = z; sp.textContent = z; }
  };
  const apply = () => {
    if (typeof requestAnimationFrame !== 'function') return applyNow();
    if (!zoomFrame) zoomFrame = requestAnimationFrame(() => { zoomFrame = 0; applyNow(); placeOverlay(); });
  };
  const fit = () => {
    const W = map.clientWidth, H = map.clientHeight, w = stage.offsetWidth, h = stage.offsetHeight;
    if (!W || !H || !w || !h) return apply();
    state.view.k = clamp(Math.min(1.12, (W - 32) / w, (H - 32) / h));
    state.view.x = (W - w * state.view.k) / 2;
    state.view.y = (H - h * state.view.k) / 2;
    apply();
  };
  const zoomAt = (k, cx, cy) => {
    k = clamp(k);
    state.view.x = cx - (cx - state.view.x) * k / state.view.k;
    state.view.y = cy - (cy - state.view.y) * k / state.view.k;
    state.view.k = k;
    state.view.touched = true;
    apply();
  };
  const zoomBy = f => zoomAt(state.view.k * f, (map.clientWidth || 600) / 2, (map.clientHeight || 400) / 2);

  const stageBox = node => {
    const base = stage.getBoundingClientRect();
    const k = (base.width / (stage.offsetWidth || 1)) || 1;
    const r = node.getBoundingClientRect();
    return {
      l: (r.left - base.left) / k, r: (r.right - base.left) / k,
      t: (r.top - base.top) / k, b: (r.bottom - base.top) / k,
      w: r.width / k, h: r.height / k,
      y: ((r.top + r.bottom) / 2 - base.top) / k
    };
  };

  const findElByPath = path => (path ? stage.querySelector(`[data-md-path="${path}"]`) : null);
  const sideOf = el => (el?.closest?.('.jv-md-side')?.classList.contains('is-left') ? -1 : 1);

  const placeOverlay = () => {
    if (!writable || !state.selPath) {
      addSib.hidden = true;
      addChild.hidden = true;
      return;
    }
    const el = findElByPath(state.selPath);
    if (!el || !el.isConnected) {
      addSib.hidden = true;
      addChild.hidden = true;
      return;
    }
    const isRoot = state.selPath === '0';
    addSib.hidden = isRoot;
    addChild.hidden = false;
    const B = stageBox(el);
    const s = isRoot ? 1 : sideOf(el);
    const node = findNodeByPath(tree, state.selPath);
    const hasFold = !isRoot && (node?.children?.length > 0);
    if (!isRoot) {
      addSib.style.left = (B.l + B.w / 2 - 9) + 'px';
      addSib.style.top = (B.b - 5) + 'px';
    }
    const off = hasFold ? 28 : 10;
    addChild.style.left = (s > 0 ? B.r + off : B.l - off - 22) + 'px';
    addChild.style.top = (B.t + B.h / 2 - 11) + 'px';
  };

  const reveal = el => {
    if (!el || !map.getBoundingClientRect) return;
    const m = map.getBoundingClientRect(), r = el.getBoundingClientRect(), pad = 36;
    let dx = 0, dy = 0;
    if (r.left < m.left + pad) dx = m.left + pad - r.left;
    else if (r.right > m.right - pad) dx = Math.max(m.right - pad - r.right, m.left + pad - r.left);
    if (r.top < m.top + pad) dy = m.top + pad - r.top;
    else if (r.bottom > m.bottom - pad - 44) dy = m.bottom - pad - 44 - r.bottom;
    if (dx || dy) { state.view.x += dx; state.view.y += dy; state.view.touched = true; apply(); }
  };

  const select = (path, { shouldReveal = true } = {}) => {
    for (const old of stage.querySelectorAll('.is-selected')) old.classList.remove('is-selected');
    state.selPath = path || null;
    const el = findElByPath(state.selPath);
    if (el) {
      el.classList.add('is-selected');
      if (shouldReveal) reveal(el);
    }
    placeOverlay();
  };

  const drawLinks = () => {
    if (!map.isConnected || !svg.setAttribute || !doc.createElementNS) return;
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    const W = stage.offsetWidth || 0, H = stage.offsetHeight || 0;
    if (!W || !H) return;
    svg.setAttribute('width', String(W));
    svg.setAttribute('height', String(H));
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);

    const addPath = (d, color, width) => {
      const p = doc.createElementNS(NS, 'path');
      p.setAttribute('d', d);
      p.setAttribute('stroke', color);
      p.setAttribute('stroke-width', String(width));
      p.setAttribute('fill', 'none');
      p.setAttribute('stroke-linecap', 'round');
      svg.appendChild(p);
    };
    const elbow = (x0, y0, x1, y1, s) => {
      const xm = x0 + s * Math.min(22, Math.abs(x1 - x0) / 2), dy = y1 - y0;
      if (Math.abs(dy) < 1.5) return `M${x0} ${y0} H${x1}`;
      const r = Math.min(8, Math.abs(dy) / 2, Math.abs(xm - x0)), v = Math.sign(dy);
      return `M${x0} ${y0} H${xm - s * r} Q${xm} ${y0} ${xm} ${y0 + v * r} V${y1 - v * r} Q${xm} ${y1} ${xm + s * r} ${y1} H${x1}`;
    };

    const R = stageBox(rootSlot);
    const linkKids = (parentBox, parentWrap, s, color, depth) => {
      if (parentWrap.classList.contains('is-collapsed')) return;
      const box = parentWrap.querySelector(':scope > .jv-md-children');
      if (!box) return;
      for (const childWrap of [...box.children]) {
        const head = childWrap.querySelector(':scope > .jv-md-node');
        if (!head) continue;
        const A = stageBox(head);
        addPath(elbow(s > 0 ? parentBox.r : parentBox.l, parentBox.y, s > 0 ? A.l : A.r, A.y, s), color, depth <= 1 ? 1.8 : 1.4);
        linkKids(A, childWrap, s, color, depth + 1);
      }
    };

    for (const branch of stage.querySelectorAll('.jv-md-branch')) {
      const s = branch.closest('.jv-md-side')?.classList.contains('is-left') ? -1 : 1;
      const color = branch.style.getPropertyValue('--md-color') || '#8ccfb0';
      const head = branch.querySelector(':scope > .jv-md-node');
      if (!head) continue;
      const D = stageBox(head);
      const x0 = s > 0 ? R.r + 6 : R.l - 6, x1 = s > 0 ? D.l : D.r;
      const y0 = R.y + Math.max(-14, Math.min(14, (D.y - R.y) * 0.12));
      addPath(`M${x0} ${y0} C${x0 + s * Math.abs(x1 - x0) * 0.55} ${y0}, ${x1 - s * Math.abs(x1 - x0) * 0.45} ${D.y}, ${x1} ${D.y}`, color, 2.3);
      linkKids(D, branch, s, color, 1);
    }
    placeOverlay();
  };

  const scheduleLinks = () => {
    if (typeof requestAnimationFrame !== 'function') return drawLinks();
    if (!linkFrame) linkFrame = requestAnimationFrame(() => { linkFrame = 0; drawLinks(); });
  };

  const persistTree = async () => {
    if (!writable) return;
    const nextSource = serializeMindmapTree(tree);
    if (nextSource === currentSource) return;
    const prevSource = currentSource;
    const file = app.vault.getAbstractFileByPath(sourcePath);
    if (!file) throw new Error(`未找到笔记：${sourcePath}`);
    saving = true;
    try {
      const info = ctx?.getSectionInfo?.(container) || sectionInfo;
      if (typeof app.vault.process === 'function') {
        await app.vault.process(file, raw => replaceMindmapBlock(raw, info, prevSource, nextSource));
      } else {
        const raw = await app.vault.read(file);
        await app.vault.modify(file, replaceMindmapBlock(raw, info, prevSource, nextSource));
      }
      currentSource = nextSource;
    } catch (err) {
      if (Notice) new Notice(err?.message || String(err));
      throw err;
    } finally {
      saving = false;
    }
  };

  const buildBranchNode = (parentEl, node, depth) => {
    const isBranch = depth === 1;
    const wrap = mkEl(parentEl, 'div', isBranch ? 'jv-md-branch' : 'jv-md-item');
    wrap.dataset.mdWrap = node.path;
    const hasKids = node.children.length > 0;
    const collapsed = hasKids && state.collapsed.has(node.path);
    if (collapsed) wrap.classList.add('is-collapsed');

    const head = mkEl(wrap, 'div', `jv-md-node ${depth === 1 ? 'is-l1' : depth === 2 ? 'is-l2' : 'is-deep'}`);
    head.dataset.mdPath = node.path;
    const textEl = mkEl(head, 'span', 'jv-md-text');
    renderInlineLinks(textEl, node.text, link => openInlineLink(app, link, sourcePath));

    if (hasKids) {
      const desc = countDescendants(node);
      const fold = mkBtn(head, '', () => {
        if (state.collapsed.has(node.path)) state.collapsed.delete(node.path);
        else state.collapsed.add(node.path);
        const nowCollapsed = state.collapsed.has(node.path);
        wrap.classList.toggle('is-collapsed', nowCollapsed);
        fold.setAttribute('aria-label', nowCollapsed ? '展开' : '折叠');
        persistFold();
        scheduleLinks();
      }, 'jv-md-fold', null, setIcon);
      fold.dataset.count = String(desc);
      fold.setAttribute('aria-label', collapsed ? '展开' : '折叠');
    }

    if (hasKids) {
      const kidsBox = mkEl(wrap, 'div', 'jv-md-children');
      for (const child of node.children) buildBranchNode(kidsBox, child, depth + 1);
    }
    return wrap;
  };

  const renderTree = () => {
    assignPaths(tree);
    rootSlot.innerHTML = '';
    rootSlot.dataset.mdPath = '0';
    const rootTextEl = mkEl(rootSlot, 'strong', 'jv-md-text');
    renderInlineLinks(rootTextEl, tree.text, link => openInlineLink(app, link, sourcePath));
    mkEl(rootSlot, 'span', 'jv-md-count', `${countDescendants(tree)} 项`);

    sideLeft.innerHTML = '';
    sideRight.innerHTML = '';
    const weight = { right: 0, left: 0 };
    tree.children.forEach((branch, i) => {
      const w = subtreeWeight(branch);
      const side = weight.right <= weight.left ? 'right' : 'left';
      weight[side] += w;
      const wrap = buildBranchNode(side === 'right' ? sideRight : sideLeft, branch, 1);
      wrap.style.setProperty('--md-color', MINDMAP_PALETTE[i % MINDMAP_PALETTE.length]);
    });

    // Update fold-all icon state
    const l1WithKids = tree.children.filter(c => c.children.length > 0);
    const allFolded = l1WithKids.length > 0 && l1WithKids.every(c => state.collapsed.has(c.path));
    const fi = foldAllBtn.querySelector('.jv-md-icon');
    if (fi && setIcon) setIcon(fi, allFolded ? 'unfold-vertical' : 'fold-vertical');

    if (state.selPath && findNodeByPath(tree, state.selPath)) {
      select(state.selPath, { shouldReveal: false });
    } else {
      select(null, { shouldReveal: false });
    }
    scheduleLinks();
  };

  const toggleFoldAll = () => {
    const l1WithKids = tree.children.filter(c => c.children.length > 0);
    if (!l1WithKids.length) return;
    const allFolded = l1WithKids.every(c => state.collapsed.has(c.path));
    if (allFolded) {
      for (const c of l1WithKids) state.collapsed.delete(c.path);
    } else {
      for (const c of l1WithKids) state.collapsed.add(c.path);
    }
    persistFold();
    renderTree();
    state.view.touched = false;
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => { drawLinks(); fit(); });
    else { drawLinks(); fit(); }
  };

  const openInlineEditor = (path, { isNew = false, onCancelNew = null } = {}) => {
    if (!writable) return;
    const node = findNodeByPath(tree, path);
    const el = findElByPath(path);
    const label = el?.querySelector?.('.jv-md-text');
    if (!node || !label) return;
    const B = stageBox(label);
    const style = typeof getComputedStyle === 'function' ? getComputedStyle(label) : { fontSize: '14px', fontWeight: '500' };
    const input = mkEl(stage, 'input', 'jv-md-input');
    input.type = 'text';
    input.value = isNew ? '' : node.text;
    input.placeholder = '输入节点内容…';
    Object.assign(input.style, {
      left: (B.l - 6) + 'px',
      top: (B.t + B.h / 2) + 'px',
      minWidth: Math.max(B.w + 24, 130) + 'px',
      fontSize: style.fontSize || '14px',
      fontWeight: style.fontWeight || '500'
    });
    label.style.visibility = 'hidden';
    let done = false;
    const finish = async (ok, refocus = false) => {
      if (done) return;
      done = true;
      const text = input.value.replace(/\s+/g, ' ').trim();
      input.remove();
      label.style.visibility = '';
      if (refocus) { state.refocus = true; map.focus?.({ preventScroll: true }); }
      if (ok && text) {
        const prev = node.text;
        if (text !== prev || isNew) {
          node.text = text;
          state.selPath = node.path;
          renderTree();
          try {
            await persistTree();
            if (node.path === '0' && text !== prev && sourcePath) {
              const nextKey = `${sourcePath}::${text}`;
              foldStore?.renameKey(persistKey, nextKey);
              persistKey = nextKey;
            }
          }
          catch (_) {
            if (isNew && onCancelNew) onCancelNew();
            else { node.text = prev; renderTree(); }
          }
        }
      } else if (isNew && onCancelNew) {
        onCancelNew();
      }
      if (refocus) map.focus?.({ preventScroll: true });
    };
    input.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); finish(true, true); }
      else if (e.key === 'Escape') { e.preventDefault(); finish(false, true); }
    });
    input.addEventListener('blur', () => finish(true, false));
    input.addEventListener('pointerdown', e => e.stopPropagation());
    input.addEventListener('mousedown', e => e.stopPropagation());
    input.focus?.({ preventScroll: true });
    input.select?.();
  };

  const shiftCollapsed = (parentPath, fromIdx, delta) => {
    const prefix = parentPath + '.';
    const next = new Set();
    for (const p of state.collapsed) {
      if (!p.startsWith(prefix)) { next.add(p); continue; }
      const rest = p.slice(prefix.length).split('.');
      const idx = Number(rest[0]);
      if (delta < 0 && idx === fromIdx) continue;
      if (idx >= fromIdx) rest[0] = String(idx + delta);
      next.add(prefix + rest.join('.'));
    }
    state.collapsed = next;
  };

  const addNode = mode => {
    if (!writable || !state.selPath) return;
    const sel = findNodeByPath(tree, state.selPath);
    if (!sel) return;
    let targetParent, insertIdx;
    if (mode === 'child' || state.selPath === '0') {
      state.collapsed.delete(sel.path);
      targetParent = sel;
      insertIdx = sel.children.length;
    } else {
      const info = findParentAndIndex(tree, state.selPath);
      if (!info) return;
      targetParent = info.parent;
      insertIdx = info.index + 1;
    }
    const prevCollapsed = new Set(state.collapsed);
    shiftCollapsed(targetParent.path, insertIdx, 1);
    if (prevCollapsed.size !== state.collapsed.size || [...prevCollapsed].some(p => !state.collapsed.has(p))) persistFold();
    const created = { text: '新节点', children: [] };
    targetParent.children.splice(insertIdx, 0, created);
    assignPaths(tree);
    state.selPath = created.path;
    renderTree();
    const rollback = () => {
      const idx = targetParent.children.indexOf(created);
      if (idx >= 0) targetParent.children.splice(idx, 1);
      state.collapsed = prevCollapsed;
      if (foldStore && persistKey) persistFold();
      assignPaths(tree);
      state.selPath = sel.path;
      renderTree();
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => openInlineEditor(created.path, { isNew: true, onCancelNew: rollback }));
    } else {
      openInlineEditor(created.path, { isNew: true, onCancelNew: rollback });
    }
  };

  const deleteSelected = async () => {
    if (!writable || !state.selPath) return;
    if (state.selPath === '0') {
      if (Notice) new Notice('根节点不能删除。');
      return;
    }
    const info = findParentAndIndex(tree, state.selPath);
    if (!info) return;
    const target = info.parent.children[info.index];
    const desc = countDescendants(target);
    if (desc > 0 && typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(`删除「${target.text}」和它下面的 ${desc} 个节点？`)) {
      return;
    }
    const prevCollapsed = new Set(state.collapsed);
    info.parent.children.splice(info.index, 1);
    shiftCollapsed(info.parent.path, info.index, -1);
    const foldChanged = prevCollapsed.size !== state.collapsed.size || [...prevCollapsed].some(p => !state.collapsed.has(p));
    assignPaths(tree);
    state.selPath = info.parent.path;
    renderTree();
    try {
      await persistTree();
      if (foldChanged) persistFold();
    }
    catch (_) {
      info.parent.children.splice(info.index, 0, target);
      state.collapsed = prevCollapsed;
      assignPaths(tree);
      state.selPath = target.path;
      renderTree();
    }
  };

  const moveSel = key => {
    if (!state.selPath) return;
    const curEl = findElByPath(state.selPath);
    if (!curEl) return;
    if (state.selPath === '0') {
      if (key === 'ArrowRight' || key === 'ArrowLeft') {
        const sideEl = key === 'ArrowRight' ? sideRight : sideLeft;
        const first = sideEl.querySelector('.jv-md-branch > .jv-md-node');
        if (first) select(first.dataset.mdPath);
      }
      return;
    }
    const s = sideOf(curEl);
    const outward = (key === 'ArrowRight' && s > 0) || (key === 'ArrowLeft' && s < 0);
    const inward = (key === 'ArrowLeft' && s > 0) || (key === 'ArrowRight' && s < 0);
    const node = findNodeByPath(tree, state.selPath);
    if (!node) return;
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      const wrap = curEl.parentElement;
      const peers = [...(wrap?.parentElement?.children || [])].map(c => c.querySelector(':scope > .jv-md-node')).filter(Boolean);
      const next = peers[peers.indexOf(curEl) + (key === 'ArrowUp' ? -1 : 1)];
      if (next) select(next.dataset.mdPath);
    } else if (outward) {
      if (!state.collapsed.has(node.path) && node.children.length) select(node.children[0].path);
    } else if (inward) {
      const info = findParentAndIndex(tree, state.selPath);
      select(info ? info.parent.path : '0');
    }
  };

  const exitFullscreen = () => {
    if (!fullscreenHost) return;
    map.classList.remove('is-fullscreen');
    if (placeholder && placeholder.parentNode) {
      placeholder.parentNode.insertBefore(map, placeholder);
      placeholder.remove();
    }
    fullscreenHost.remove();
    fullscreenHost = null;
    placeholder = null;
    const ic = fullBtn.querySelector('.jv-md-icon');
    if (ic && setIcon) setIcon(ic, 'maximize-2');
    fullBtn.setAttribute('aria-label', '全屏查看');
    state.view.touched = false;
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => { drawLinks(); fit(); });
    else { drawLinks(); fit(); }
  };

  const toggleFullscreen = () => {
    if (fullscreenHost) return exitFullscreen();
    if (!doc.body) return;
    placeholder = doc.createElement('div');
    placeholder.className = 'jv-md-placeholder';
    map.parentNode?.insertBefore(placeholder, map);
    fullscreenHost = doc.createElement('div');
    fullscreenHost.className = 'jv-md-fullscreen-host';
    doc.body.appendChild(fullscreenHost);
    fullscreenHost.appendChild(map);
    map.classList.add('is-fullscreen');
    const ic = fullBtn.querySelector('.jv-md-icon');
    if (ic && setIcon) setIcon(ic, 'minimize-2');
    fullBtn.setAttribute('aria-label', '退出全屏');
    state.view.touched = false;
    map.focus?.({ preventScroll: true });
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => { drawLinks(); fit(); });
    else { drawLinks(); fit(); }
  };

  // Mouse, trackpad & touch pan/zoom (including iPad touchscreen pinch, Magic Keyboard trackpad pinch, and Obsidian mobile sidebar-swipe shielding)
  let drag = null;
  let touchPinch = null;
  let pointerPinch = null;
  let gesturePinch = null;
  let waitTouchLift = false;
  let touchStart = null;
  let seenTouchEvent = false;
  let lastPointer = null;
  let lastGestureZoomAt = 0;
  let suppressClickUntil = 0;
  const touchPointers = new Map();
  const pinchIgnoreSelector = '.jv-md-zoom,input,textarea,select';

  const endPan = () => {
    if (drag?.moving && drag.isTouch) suppressClickUntil = Date.now() + 300;
    drag = null;
    map.classList.remove('is-panning');
  };
  const isPinching = () => Boolean(touchPinch || pointerPinch || waitTouchLift || touchPointers.size >= 2);
  const recordPointer = e => {
    if (typeof e?.clientX === 'number' && typeof e?.clientY === 'number') {
      lastPointer = { x: e.clientX, y: e.clientY };
    }
  };
  const anchorPair = (p0, p1) => {
    const r = map.getBoundingClientRect();
    const d0 = Math.max(10, Math.hypot(p1.clientX - p0.clientX, p1.clientY - p0.clientY));
    const mx = (p0.clientX + p1.clientX) / 2 - r.left;
    const my = (p0.clientY + p1.clientY) / 2 - r.top;
    return { d0, k0: state.view.k, sx: (mx - state.view.x) / state.view.k, sy: (my - state.view.y) / state.view.k };
  };
  const applyPair = (anchor, p0, p1) => {
    const r = map.getBoundingClientRect();
    const d = Math.max(10, Math.hypot(p1.clientX - p0.clientX, p1.clientY - p0.clientY));
    const mx = (p0.clientX + p1.clientX) / 2 - r.left;
    const my = (p0.clientY + p1.clientY) / 2 - r.top;
    const nextK = clamp(anchor.k0 * (d / anchor.d0));
    state.view.k = nextK;
    state.view.x = mx - anchor.sx * nextK;
    state.view.y = my - anchor.sy * nextK;
    state.view.touched = true;
    apply();
  };
  const gestureCenter = e => {
    const r = map.getBoundingClientRect();
    if (typeof e?.clientX === 'number' && typeof e?.clientY === 'number' && Number.isFinite(e.clientX) && Number.isFinite(e.clientY) && (e.clientX !== 0 || e.clientY !== 0)) {
      return { cx: e.clientX - r.left, cy: e.clientY - r.top };
    }
    if (lastPointer) return { cx: lastPointer.x - r.left, cy: lastPointer.y - r.top };
    return { cx: (map.clientWidth || r.width || 600) / 2, cy: (map.clientHeight || r.height || 400) / 2 };
  };

  map.addEventListener('pointermove', recordPointer, { passive: true });
  map.addEventListener('mousemove', recordPointer, { passive: true });

  map.addEventListener('touchstart', e => {
    seenTouchEvent = true;
    e.stopPropagation?.();
    const touches = e.touches;
    if (!touches || !touches.length) return;
    if (touches.length >= 2) {
      if (e.target?.closest?.(pinchIgnoreSelector)) return;
      e.preventDefault?.();
      drag = null;
      map.classList.remove('is-panning');
      touchPinch = anchorPair(touches[0], touches[1]);
      waitTouchLift = false;
      suppressClickUntil = Date.now() + 300;
    } else if (touches.length === 1) {
      touchStart = { x: touches[0].clientX, y: touches[0].clientY };
    }
  }, { passive: false });

  map.addEventListener('touchmove', e => {
    e.stopPropagation?.();
    const touches = e.touches;
    if (!touches || !touches.length) return;
    if (touches.length >= 2) {
      if (e.target?.closest?.(pinchIgnoreSelector) && !touchPinch) return;
      e.preventDefault?.();
      if (!touchPinch) {
        drag = null;
        map.classList.remove('is-panning');
        touchPinch = anchorPair(touches[0], touches[1]);
      } else {
        applyPair(touchPinch, touches[0], touches[1]);
      }
      suppressClickUntil = Date.now() + 300;
      return;
    }
    if (touches.length === 1 && !e.target?.closest?.('input,textarea,select')) {
      if (touchPinch || waitTouchLift) {
        e.preventDefault?.();
        return;
      }
      if (touchStart && Math.hypot(touches[0].clientX - touchStart.x, touches[0].clientY - touchStart.y) >= 4) {
        e.preventDefault?.();
      }
    }
  }, { passive: false });

  const onTouchEnd = e => {
    e.stopPropagation?.();
    const touches = e.touches;
    if (touchPinch) {
      if (touches && touches.length >= 2) {
        touchPinch = anchorPair(touches[0], touches[1]);
      } else {
        touchPinch = null;
        if (touches && touches.length > 0) waitTouchLift = true;
        suppressClickUntil = Date.now() + 300;
      }
    }
    if (!touches || touches.length === 0) {
      waitTouchLift = false;
      touchStart = null;
    }
  };
  map.addEventListener('touchend', onTouchEnd, { passive: false });
  map.addEventListener('touchcancel', onTouchEnd, { passive: false });

  map.addEventListener('gesturestart', e => {
    e.preventDefault?.();
    e.stopPropagation?.();
    if (touchPinch || pointerPinch || touchPointers.size >= 2) return;
    drag = null;
    map.classList.remove('is-panning');
    const { cx, cy } = gestureCenter(e);
    gesturePinch = { k0: state.view.k, cx, cy, sx: (cx - state.view.x) / state.view.k, sy: (cy - state.view.y) / state.view.k };
    lastGestureZoomAt = Date.now();
  }, { passive: false });

  map.addEventListener('gesturechange', e => {
    e.preventDefault?.();
    e.stopPropagation?.();
    if (touchPinch || pointerPinch || touchPointers.size >= 2) return;
    if (!gesturePinch) {
      const { cx, cy } = gestureCenter(e);
      gesturePinch = { k0: state.view.k, cx, cy, sx: (cx - state.view.x) / state.view.k, sy: (cy - state.view.y) / state.view.k };
    }
    const scale = Number(e.scale);
    if (Number.isFinite(scale) && scale > 0) {
      const { cx, cy } = gestureCenter(e);
      const nextK = clamp(gesturePinch.k0 * scale);
      state.view.k = nextK;
      state.view.x = cx - gesturePinch.sx * nextK;
      state.view.y = cy - gesturePinch.sy * nextK;
      state.view.touched = true;
      apply();
    }
    lastGestureZoomAt = Date.now();
  }, { passive: false });

  map.addEventListener('gestureend', e => {
    e.preventDefault?.();
    e.stopPropagation?.();
    gesturePinch = null;
    lastGestureZoomAt = Date.now();
  }, { passive: false });

  map.addEventListener('wheel', e => {
    e.preventDefault();
    e.stopPropagation();
    const r = map.getBoundingClientRect();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? (map.clientHeight || 400) : 1;
    if (e.ctrlKey || e.metaKey) {
      if (e.ctrlKey && (gesturePinch || Date.now() - lastGestureZoomAt < 80)) return;
      const factor = wheelZoomFactor(e);
      if (factor !== 1) zoomAt(state.view.k * factor, e.clientX - r.left, e.clientY - r.top);
    } else {
      const rawX = Number(e.deltaX) || 0;
      const rawY = Number(e.deltaY) || 0;
      const dx = (e.shiftKey && Math.abs(rawY) > Math.abs(rawX) ? rawY : rawX) * unit;
      const dy = (e.shiftKey ? 0 : rawY) * unit;
      state.view.x -= dx;
      state.view.y -= dy;
      state.view.touched = true;
      apply();
    }
  }, { passive: false });

  map.addEventListener('pointerdown', e => {
    if (e.pointerType === 'touch') {
      touchPointers.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
      if (!seenTouchEvent && !touchPinch && touchPointers.size >= 2 && !e.target?.closest?.(pinchIgnoreSelector)) {
        drag = null;
        map.classList.remove('is-panning');
        const [p0, p1] = [...touchPointers.values()];
        pointerPinch = anchorPair(p0, p1);
        suppressClickUntil = Date.now() + 300;
        return;
      }
    }
    if (e.button !== 0 || isPinching()) return;
    const isTouch = e.pointerType === 'touch';
    const ignore = isTouch ? 'input,textarea,select,.jv-md-zoom' : 'button,input,[data-md-path],.jv-md-zoom';
    if (e.target?.closest?.(ignore)) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, moving: false, isTouch };
  });
  map.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch' && touchPointers.has(e.pointerId)) {
      touchPointers.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
      if (!seenTouchEvent && !touchPinch && pointerPinch && touchPointers.size >= 2) {
        const [p0, p1] = [...touchPointers.values()];
        applyPair(pointerPinch, p0, p1);
        suppressClickUntil = Date.now() + 300;
        return;
      }
    }
    if (!drag || e.pointerId !== drag.id || isPinching()) return;
    if (!drag.moving) {
      if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < (drag.isTouch ? 6 : 4)) return;
      drag.moving = true;
      map.setPointerCapture?.(e.pointerId);
      map.classList.add('is-panning');
    }
    e.stopPropagation?.();
    state.view.x += e.clientX - drag.x;
    state.view.y += e.clientY - drag.y;
    drag.x = e.clientX;
    drag.y = e.clientY;
    state.view.touched = true;
    apply();
  });
  const onPointerEnd = e => {
    if (e.pointerType === 'touch') {
      touchPointers.delete(e.pointerId);
      if (pointerPinch) {
        if (touchPointers.size >= 2) {
          const [p0, p1] = [...touchPointers.values()];
          pointerPinch = anchorPair(p0, p1);
        } else {
          pointerPinch = null;
          if (touchPointers.size > 0) waitTouchLift = true;
          suppressClickUntil = Date.now() + 300;
        }
      }
      if (touchPointers.size === 0 && !touchPinch) waitTouchLift = false;
    }
    if (drag && e.pointerId === drag.id) endPan();
  };
  map.addEventListener('pointerup', onPointerEnd);
  map.addEventListener('pointercancel', onPointerEnd);

  map.addEventListener('click', e => {
    if (Date.now() < suppressClickUntil) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);

  map.addEventListener('click', e => {
    if (e.target?.closest?.('button,input,a.jv-inline-link,.jv-md-zoom')) return;
    const hit = e.target?.closest?.('[data-md-path]');
    select(hit ? hit.dataset.mdPath : null, { shouldReveal: false });
    map.focus?.({ preventScroll: true });
  });
  map.addEventListener('dblclick', e => {
    if (e.target?.closest?.('button,input,a.jv-inline-link,.jv-md-zoom')) return;
    const hit = e.target?.closest?.('[data-md-path]');
    if (!hit) return;
    select(hit.dataset.mdPath, { shouldReveal: false });
    openInlineEditor(hit.dataset.mdPath);
  });

  map.addEventListener('keydown', e => {
    if (e.isComposing || e.target?.closest?.('.jv-md-input')) return;
    const k = e.key, mod = e.metaKey || e.ctrlKey || e.altKey;
    if (k === 'Escape' && !mod) {
      e.preventDefault(); e.stopPropagation();
      if (state.selPath) select(null, { shouldReveal: false });
      else if (fullscreenHost) exitFullscreen();
      return;
    }
    if (!state.selPath) {
      if (k === '+' || k === '=') { e.preventDefault(); e.stopPropagation(); zoomBy(1.2); }
      else if (k === '-') { e.preventDefault(); e.stopPropagation(); zoomBy(1 / 1.2); }
      else if (k === '0') { e.preventDefault(); e.stopPropagation(); state.view.touched = false; fit(); }
      return;
    }
    if (saving) return;
    if ((k === ' ' || k === 'F2') && !mod) { e.preventDefault(); e.stopPropagation(); openInlineEditor(state.selPath); }
    else if (k === 'Enter' && !mod) { e.preventDefault(); e.stopPropagation(); addNode('sibling'); }
    else if (k === 'Tab' && !mod && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); addNode('child'); }
    else if ((k === 'Delete' || k === 'Backspace') && !mod) { e.preventDefault(); e.stopPropagation(); deleteSelected().catch(() => {}); }
    else if (k.startsWith('Arrow') && !mod) { e.preventDefault(); e.stopPropagation(); moveSel(k); }
  });

  renderTree();
  const settleView = () => { drawLinks(); if (state.view.touched) applyNow(); else fit(); if (state.refocus) { state.refocus = false; map.focus?.({ preventScroll: true }); } };
  let unsubscribeFold = null;
  if (foldStore && persistKey) {
    const applyStoredFold = (fromRemote = false) => {
      if (!map.isConnected || !persistKey) return;
      if (!fromRemote && localFoldTouched) return;
      const saved = foldStore.get(persistKey) || [];
      const cur = [...state.collapsed];
      if (saved.length === cur.length && saved.every((v, i) => v === cur[i])) return;
      state.collapsed = new Set(saved);
      renderTree();
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(settleView);
      else settleView();
    };
    unsubscribeFold = foldStore.subscribe(() => applyStoredFold(true));
    if (!foldStore.loadedFromDisk) {
      foldStore.load().then(() => applyStoredFold(false)).catch(() => {});
    }
  }
  let ro = null;
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(() => {
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(settleView);
      else settleView();
    });
    ro.observe(map);
    ro.observe(stage);
  }
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(settleView);
  else settleView();
  const settleTimer = setTimeout(() => { if (map.isConnected) settleView(); }, 90);
  settleTimer?.unref?.();

  const cleanup = () => {
    clearTimeout(settleTimer);
    unsubscribeFold?.();
    ro?.disconnect?.();
    exitFullscreen();
  };
  return { map, stage, getTree: () => tree, cleanup };
}

module.exports = {
  MINDMAP_PALETTE,
  INLINE_FOLD_STATE_PATH,
  InlineMindmapFoldStore,
  tokenizeInlineLinks,
  openInlineLink,
  renderInlineLinks,
  parseMindmapMarkdown,
  serializeMindmapTree,
  countDescendants,
  findNodeByPath,
  findParentAndIndex,
  replaceMindmapBlock,
  isFullpageMindmapNote,
  wheelZoomFactor,
  renderInlineMindmap
};
