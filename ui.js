'use strict';

const VIEW = 'dr-shi-life-home';
// 个人信息（名字、公司看板地址、旧日记文件名）放在插件目录的 private.json，不进仓库也不进 main.js。
const PRIVATE_DEFAULTS = { displayName: '', bluxBoardUrl: '', legacyPhdPath: '', bluxVaultPath: '' };
const NAV_SECTIONS = [
  { label: '日常', items: [
    ['home', '首页', 'home'],
    ['matrix', '待办四象限', 'crosshair', true],
    ['todo', '待办看板', 'layout-grid', true],
    ['handbook', '手册', 'library', true],
    ['ideas', '选题库', 'orbit', true],
    ['kgraph', '知识图谱', 'network', true],
    ['now', 'Now', 'compass', true],
    ['scratch', '随手记', 'notebook-pen']
  ]},
  { label: '记录与表达', items: [
    ['collect', '信息收集', 'bookmark'],
    ['maxim', '箴言', 'quote'],
    ['blog', 'Blog', 'feather'],
    ['experience', '经验帖', 'lightbulb']
  ]},
  { label: '日记', items: [
    ['journal', '日记', 'book-open'],
    ['phd', '读博日记', 'graduation-cap'],
    ['love', '恋爱日记', 'heart'],
    ['reading', '读书日记', 'book-marked']
  ]},
  { label: '工作空间', items: [
    ['album', '相册', 'images'],
    ['system', '系统与插件', 'settings-2']
  ]}
];
const NAV = NAV_SECTIONS.flatMap(s => s.items);
const ALL_REFRESH_SCOPES = ['snap', 'todos', 'todoNotes', 'resources', 'ideas', 'kgraph'];

function normalizeVaultSegments(baseDir, relPath) {
  const segs = baseDir ? baseDir.split('/').filter(Boolean) : [];
  for (const seg of String(relPath || '').split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (!segs.length) return null;
      segs.pop();
    } else {
      segs.push(seg);
    }
  }
  return segs.length ? segs.join('/') : null;
}

function parseLocalHtmlLink(raw, sourcePath = '') {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || /[\x00-\x1f]/.test(trimmed)) return null;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) || /^(?:\/|\\|#|\?)/.test(trimmed)) return null;
  const qIdx = trimmed.indexOf('?'), hIdx = trimmed.indexOf('#');
  const cut = qIdx >= 0 && hIdx >= 0 ? Math.min(qIdx, hIdx) : Math.max(qIdx, hIdx);
  const pathPart = cut >= 0 ? trimmed.slice(0, cut) : trimmed;
  const suffix = cut >= 0 ? trimmed.slice(cut) : '';
  let decoded = pathPart;
  try { decoded = decodeURIComponent(pathPart); } catch {}
  if (!decoded || /[\x00-\x1f]/.test(decoded) || /^[a-zA-Z]:/.test(decoded) || /^(?:\/|\\)/.test(decoded)) return null;
  const normalized = decoded.replace(/\\/g, '/');
  if (!/\.html?$/i.test(normalized)) return null;
  const src = String(sourcePath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  const slash = src.lastIndexOf('/');
  const sourceDir = slash >= 0 ? src.slice(0, slash) : '';
  const explicitRel = /^\.\.?(?:\/|$)/.test(normalized);
  const candidates = [];
  const relCandidate = normalizeVaultSegments(sourceDir, normalized);
  if (relCandidate) candidates.push(relCandidate);
  if (!explicitRel && sourceDir) {
    const rootCandidate = normalizeVaultSegments('', normalized);
    if (rootCandidate && !candidates.includes(rootCandidate)) candidates.push(rootCandidate);
  }
  return candidates.length ? { candidates, suffix } : null;
}

async function resolveExistingLocalHtml(app, raw, sourcePath = '') {
  const parsed = parseLocalHtmlLink(raw, sourcePath);
  if (!parsed) return null;
  const adapter = app?.vault?.adapter;
  if (typeof adapter?.exists !== 'function') return null;
  for (const path of parsed.candidates) {
    try {
      if (await adapter.exists(path)) return { path, suffix: parsed.suffix };
    } catch {}
  }
  return null;
}

async function openLocalHtmlInBrowser(app, vaultPath, suffix = '') {
  const adapter = app?.vault?.adapter;
  let fullPath = '';
  if (typeof adapter?.getFullPath === 'function') {
    fullPath = adapter.getFullPath(vaultPath);
  } else {
    const base = typeof adapter?.getBasePath === 'function' ? adapter.getBasePath() : (adapter?.basePath || '');
    if (base) {
      try { fullPath = require('path').join(base, ...vaultPath.split('/')); }
      catch { fullPath = base.replace(/[\\/]+$/, '') + '/' + vaultPath; }
    }
  }
  if (fullPath) {
    try {
      const shell = require('electron')?.shell;
      if (shell) {
        const toFileUrl = () => {
          try { return require('url').pathToFileURL(fullPath).href; } catch { return ''; }
        };
        if (suffix && typeof shell.openExternal === 'function') {
          const fileUrl = toFileUrl();
          if (fileUrl) { await shell.openExternal(fileUrl + suffix); return true; }
        }
        if (typeof shell.openPath === 'function') {
          const errMsg = await shell.openPath(fullPath);
          if (!errMsg) return true;
        }
        if (typeof shell.openExternal === 'function') {
          const fileUrl = toFileUrl();
          if (fileUrl) { await shell.openExternal(fileUrl + suffix); return true; }
        }
      }
    } catch {}
  }
  if (typeof app?.openWithDefaultApp === 'function') {
    app.openWithDefaultApp(vaultPath);
    return true;
  }
  if (typeof Notice === 'function') new Notice('当前设备暂不支持直接打开本地 HTML，请改用桌面端或线上看板。');
  return false;
}

class LifeView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.navigation = true;
    this._hasInitialState = false;
    this.route = 'home';
    this.query = '';
    this.taskFilter = 'open';
    this.todoDomain = 'all';
    this.limit = 40;
    this.previewPath = null;
    this.generation = 0;
    this.busy = false;
    this.captureDraft = '';
    this.feedSaving = {};
    this.historyOpen = {};
    this.feedGeneration = 0;
    this.todoQuery = '';
    this.journalShowEmpty = false;
    this.journalLimit = 12;
    this.dayDate = localDay();
    this.imageFilter = 'album';
    this.imageLimit = 40;
    this.handbookView = 'map';
    this.resourceFilter = 'all';
    this.resourceQuery = '';
    this.ideasView = 'map';
    this.ideaFilter = 'live';
    this.ideaPriority = 'all';
    this.ideaQuery = '';
    this.todoCollapsed = new Set(Array.isArray(plugin?.settings?.todoCollapsed) ? plugin.settings.todoCollapsed.filter(v => typeof v === 'string' && v) : []);
    this.resourceCollapsed = new Set(Array.isArray(plugin?.settings?.resourceCollapsed) ? plugin.settings.resourceCollapsed.filter(v => typeof v === 'string' && v) : []);
    this.ideaCollapsed = new Set(Array.isArray(plugin?.settings?.ideaCollapsed) ? plugin.settings.ideaCollapsed.filter(v => typeof v === 'string' && v) : []);
    this.resourceSel = null;
    this.ideaSel = null;
    this.sidebarCollapsed = Boolean(plugin?.settings?.sidebarCollapsed);
    this._inflightScopes = new Set();
    this._scheduledScopes = new Set();
    this._scheduledAll = false;
  }

  ensureCollapsedState() {
    if (!this.todoCollapsed) {
      const fromVault = this.plugin?.todos?.mapHasCollapsed && Array.isArray(this.plugin?.todos?.mapMeta?.collapsed) ? this.plugin.todos.mapMeta.collapsed : null;
      const src = fromVault ?? (Array.isArray(this.plugin?.settings?.todoCollapsed) ? this.plugin.settings.todoCollapsed : []);
      this.todoCollapsed = new Set(src.filter(v => typeof v === 'string' && v));
    }
    if (!this.resourceCollapsed) {
      const fromVault = this.plugin?.resources?.hasCollapsed && Array.isArray(this.resourceMap?.collapsed) ? this.resourceMap.collapsed : null;
      const src = fromVault ?? (Array.isArray(this.plugin?.settings?.resourceCollapsed) ? this.plugin.settings.resourceCollapsed : []);
      this.resourceCollapsed = new Set(src.filter(v => typeof v === 'string' && v));
    }
    if (!this.ideaCollapsed) {
      const fromVault = this.plugin?.ideas?.hasCollapsed && Array.isArray(this.ideaState?.collapsed) ? this.ideaState.collapsed : null;
      const src = fromVault ?? (Array.isArray(this.plugin?.settings?.ideaCollapsed) ? this.plugin.settings.ideaCollapsed : []);
      this.ideaCollapsed = new Set(src.filter(v => typeof v === 'string' && v));
    }
  }

  trackMapObserver(obs) {
    if (!obs) return;
    if (!this._mapObservers) this._mapObservers = new Set();
    this._mapObservers.add(obs);
  }

  disconnectMapObservers() {
    if (!this._mapObservers?.size) return;
    for (const obs of this._mapObservers) {
      try { obs.disconnect(); } catch (_) {}
    }
    this._mapObservers.clear();
  }

  ignoreModifyPath(path, ms = 1500) {
    if (!path) return;
    if (!this.ignoredModifyPaths) this.ignoredModifyPaths = new Map();
    this.ignoredModifyPaths.set(path, Date.now() + ms);
  }

  isIgnoredModifyPath(path) {
    if (!path) return false;
    if (this.ignoredModifyPaths?.has(path)) {
      const until = this.ignoredModifyPaths.get(path);
      this.ignoredModifyPaths.delete(path);
      if (Date.now() <= until) return true;
    }
    if (path === this.ignoredTodoModifyPath) { this.ignoredTodoModifyPath = null; clearTimeout(this.todoModifyIgnoreTimer); return true; }
    if (path === this.ignoredResourceModifyPath) { this.ignoredResourceModifyPath = null; clearTimeout(this.resourceModifyIgnoreTimer); return true; }
    if (path === this.ignoredIdeaModifyPath) { this.ignoredIdeaModifyPath = null; clearTimeout(this.ideaModifyIgnoreTimer); return true; }
    return false;
  }

  markStale(routeKey) {
    if (!routeKey) return;
    if (!this.staleRoutes) this.staleRoutes = new Set();
    this.staleRoutes.add(routeKey);
  }

  classifyVaultPath(path) {
    if (typeof path !== 'string' || !path) return [];
    if (path === '待办/导图节点.json') return ['todoNotes'];
    if (path.startsWith('待办/') || path.startsWith('SnC/待办/')) return ['todos'];
    if (RESOURCE_MAP_PATH && path === RESOURCE_MAP_PATH) return ['resources'];
    if (path.startsWith('4-Resources/手册/') || path.startsWith('2-Areas/设备与算力/')) return ['resources', 'snap'];
    if (IDEA_ROOT && (path === IDEA_MAP_PATH || path.startsWith(IDEA_ROOT + '/'))) return ['ideas'];
    return ['snap'];
  }

  persistCollapsed(kind) {
    const settings = this.plugin?.settings;
    if (kind === 'todo' && this.todoCollapsed) {
      const arr = [...this.todoCollapsed];
      if (settings) settings.todoCollapsed = arr;
      if (this.plugin?.todos) this.mapMeta().collapsed = arr;
      this.scheduleVaultMapSave('todo');
      return;
    }
    if (kind === 'resource' && this.resourceCollapsed) {
      const arr = [...this.resourceCollapsed];
      if (settings) settings.resourceCollapsed = arr;
      if (this.resourceMap && !this.resourceMap._error) this.resourceMap.collapsed = arr;
      this.scheduleVaultMapSave('resource');
      return;
    }
    if (kind === 'idea' && this.ideaCollapsed) {
      const arr = [...this.ideaCollapsed];
      if (settings) settings.ideaCollapsed = arr;
      if (this.ideaState && !this.ideaState._error) this.ideaState.collapsed = arr;
      this.scheduleVaultMapSave('idea');
      return;
    }
    if (kind === 'sidebar' && settings) {
      settings.sidebarCollapsed = Boolean(this.sidebarCollapsed);
      if (typeof this.plugin.scheduleSaveState === 'function') this.plugin.scheduleSaveState();
      else this.plugin.saveState?.().catch?.(report);
    }
  }

  scheduleVaultMapSave(kind, delay = 220) {
    const canWrite = (kind === 'todo' && Array.isArray(this.todoNotes) && typeof this.plugin?.todos?.saveNotes === 'function')
      || (kind === 'resource' && this.resourceMap && !this.resourceMap._error && typeof this.plugin?.resources?.save === 'function')
      || (kind === 'idea' && this.ideaState && !this.ideaState._error && typeof this.plugin?.ideas?.saveMapMeta === 'function');
    if (!canWrite) {
      if (typeof this.plugin?.scheduleSaveState === 'function') this.plugin.scheduleSaveState();
      else this.plugin?.saveState?.().catch?.(report);
      return;
    }
    if (!this.collapsedSaveTimers) this.collapsedSaveTimers = new Map();
    clearTimeout(this.collapsedSaveTimers.get(kind));
    const timer = setTimeout(() => {
      this.collapsedSaveTimers.delete(kind);
      this.writeVaultMapKind(kind).catch(err => console.error('[dr-shi-life] 导图状态写入失败', kind, err));
    }, delay);
    timer?.unref?.();
    this.collapsedSaveTimers.set(kind, timer);
  }

  async writeVaultMapKind(kind) {
    if (kind === 'todo') {
      if (!Array.isArray(this.todoNotes) || typeof this.plugin?.todos?.saveNotes !== 'function') return;
      if (this.todoCollapsed) this.mapMeta().collapsed = [...this.todoCollapsed];
      this.mapMeta().doneRetention = this.serializeDoneRetention();
      await this.saveMapNotes();
    } else if (kind === 'resource') {
      if (!this.resourceMap || this.resourceMap._error || typeof this.plugin?.resources?.save !== 'function') return;
      if (this.resourceCollapsed) this.resourceMap.collapsed = [...this.resourceCollapsed];
      await this.saveResourceMap();
    } else if (kind === 'idea') {
      if (!this.ideaState || this.ideaState._error || typeof this.plugin?.ideas?.saveMapMeta !== 'function') return;
      if (this.ideaCollapsed) this.ideaState.collapsed = [...this.ideaCollapsed];
      await this.saveIdeaMapMeta();
    }
  }

  flushVaultMapSaves() {
    if (!this.collapsedSaveTimers?.size) return Promise.resolve();
    const kinds = [...this.collapsedSaveTimers.keys()];
    for (const k of kinds) { clearTimeout(this.collapsedSaveTimers.get(k)); this.collapsedSaveTimers.delete(k); }
    return Promise.all(kinds.map(k => this.writeVaultMapKind(k).catch(err => console.error('[dr-shi-life] 导图状态刷盘失败', k, err))));
  }

  syncVaultViewState() {
    this.ensureCollapsedState();
    const settings = this.plugin?.settings;
    if (Array.isArray(this.todoNotes) && this.plugin?.todos) {
      const meta = this.mapMeta();
      let migrateTodo = false;
      if (this.collapsedSaveTimers?.has('todo')) {
        meta.collapsed = [...this.todoCollapsed];
        meta.doneRetention = this.serializeDoneRetention();
      } else {
        if (this.plugin.todos.mapHasCollapsed) {
          this.todoCollapsed = new Set(Array.isArray(meta.collapsed) ? meta.collapsed : []);
          if (settings) settings.todoCollapsed = [...this.todoCollapsed];
        } else if (this.todoCollapsed.size > 0) {
          meta.collapsed = [...this.todoCollapsed];
          migrateTodo = true;
        }
        if (this.plugin.todos.mapHasDoneRetention) {
          this.applyVaultDoneRetention(meta.doneRetention);
        } else {
          const curRet = this.serializeDoneRetention();
          if (Object.keys(curRet.scopes).length || Object.keys(curRet.doneAt).length) {
            meta.doneRetention = curRet;
            migrateTodo = true;
          }
        }
      }
      if (migrateTodo) this.scheduleVaultMapSave('todo', 300);
    }
    if (this.resourceMap && !this.resourceMap._error) {
      if (this.collapsedSaveTimers?.has('resource')) {
        this.resourceMap.collapsed = [...this.resourceCollapsed];
      } else if (this.plugin?.resources?.hasCollapsed) {
        this.resourceCollapsed = new Set(Array.isArray(this.resourceMap.collapsed) ? this.resourceMap.collapsed : []);
        if (settings) settings.resourceCollapsed = [...this.resourceCollapsed];
      } else if (this.resourceCollapsed.size > 0 && typeof this.plugin?.resources?.save === 'function') {
        this.resourceMap.collapsed = [...this.resourceCollapsed];
        this.scheduleVaultMapSave('resource', 300);
      }
    }
    if (this.ideaState && !this.ideaState._error) {
      if (this.collapsedSaveTimers?.has('idea')) {
        this.ideaState.collapsed = [...this.ideaCollapsed];
      } else if (this.plugin?.ideas?.hasCollapsed) {
        this.ideaCollapsed = new Set(Array.isArray(this.ideaState.collapsed) ? this.ideaState.collapsed : []);
        if (settings) settings.ideaCollapsed = [...this.ideaCollapsed];
      } else if (this.ideaCollapsed.size > 0 && typeof this.plugin?.ideas?.saveMapMeta === 'function') {
        this.ideaState.collapsed = [...this.ideaCollapsed];
        this.scheduleVaultMapSave('idea', 300);
      }
    }
  }

  getViewType() { return VIEW; }
  getDisplayText() { return 'Dr.Shi · Life'; }
  getIcon() { return 'compass'; }

  getState() {
    const base = typeof super.getState === 'function' ? (super.getState() || {}) : {};
    const state = { ...base, route: this.route || 'home' };
    if (this.route === 'reader' && this.previewPath) {
      state.previewPath = this.previewPath;
      if (this.previousRoute) state.previousRoute = this.previousRoute;
    }
    if (this.route === 'day' && this.dayDate) {
      state.dayDate = this.dayDate;
    }
    return state;
  }

  async setState(state, result) {
    const nextRoute = typeof state?.route === 'string' && state.route ? state.route : null;
    const nextPreview = nextRoute === 'reader' && typeof state?.previewPath === 'string' ? state.previewPath : null;
    const nextPrevRoute = nextRoute === 'reader' && typeof state?.previousRoute === 'string' ? state.previousRoute : this.previousRoute;
    const nextDay = nextRoute === 'day' && typeof state?.dayDate === 'string' && validDay(state.dayDate) ? state.dayDate : null;
    if (nextRoute) {
      const changed = this.route !== nextRoute
        || (nextRoute === 'reader' && this.previewPath !== nextPreview)
        || (nextRoute === 'day' && nextDay && this.dayDate !== nextDay);
      const recordHistory = this._hasInitialState && changed;
      this._hasInitialState = true;
      this.applyNavigationState({ route: nextRoute, previewPath: nextPreview, previousRoute: nextPrevRoute, dayDate: nextDay });
      if (recordHistory && result) result.history = true;
    } else {
      this._hasInitialState = true;
    }
    if (typeof super.setState === 'function') await super.setState(state, result);
  }

  async onOpen() {
    this.contentEl.classList.add('dr-life');
    this.contentEl.empty();
    this.registerDomEvent(this.contentEl, 'focusout', () => { if (this.pendingRefresh) this.scheduleRefresh(); });
    for (const type of ['pointerdown', 'wheel', 'dragstart', 'keydown']) {
      this.registerDomEvent(this.contentEl, type, () => { this.lastInteraction = Date.now(); }, { passive: true });
    }
    const doc = this.contentEl.ownerDocument;
    if (doc?.addEventListener) {
      this.registerDomEvent(doc, 'keydown', event => this.onMapDocumentKeydown(event));
      this.registerDomEvent(doc, 'visibilitychange', () => {
        if (doc.visibilityState !== 'visible') return;
        const now = Date.now();
        if (this.lastVisibilitySync && now - this.lastVisibilitySync < 4000) return;
        if (this.collapsedSaveTimers?.size || this.todoMutating || this.todoMoving || this.draggedTodo) return;
        this.lastVisibilitySync = now;
        if (['home', 'todo', 'timeline', 'matrix'].includes(this.route) || todoScopeForRoute(this.route)) this.scheduleRefresh(['todos', 'todoNotes']);
        else if (this.route === 'handbook') this.scheduleRefresh(['resources', 'snap']);
        else if (this.route === 'ideas') this.scheduleRefresh(['ideas']);
        else if (this.route === 'kgraph') this.scheduleRefresh(['kgraph']);
      });
    }
    const ignoreTodoEvent = f => this.isIgnoredModifyPath(f?.path);
    const todoRoute = () => ['todo', 'timeline', 'matrix'].includes(this.route) || Boolean(todoScopeForRoute(this.route));
    const inTodo = p => typeof p === 'string' && (p.startsWith('待办/') || p.startsWith('SnC/待办/'));
    const inRes = p => typeof p === 'string' && (p === RESOURCE_MAP_PATH || p.startsWith('4-Resources/手册/') || p.startsWith('2-Areas/设备与算力/'));
    const inIdea = p => typeof p === 'string' && IDEA_ROOT && (p === IDEA_MAP_PATH || p.startsWith(IDEA_ROOT + '/'));
    const inKGraph = p => typeof p === 'string' && KGRAPH_PATH && (p === KGRAPH_PATH || p.startsWith('知识库/'));
    const invalidatePath = p => {
      if (!p) return;
      this.plugin?.todos?.invalidate?.(p);
      this.plugin?.ideas?.invalidate?.(p);
    };
    this.registerEvent(this.app.vault.on('modify', f => {
      invalidatePath(f?.path);
      if (ignoreTodoEvent(f)) return;
      const scopes = this.classifyVaultPath(f?.path);
      if (todoRoute()) {
        if (inTodo(f?.path)) { this.scheduleRefresh(scopes); return; }
        if (inRes(f?.path)) this.markStale('handbook');
        if (inIdea(f?.path)) this.markStale('ideas');
        return;
      }
      if (this.route === 'handbook') {
        if (inRes(f?.path)) { this.scheduleRefresh(scopes); return; }
        if (inTodo(f?.path)) this.markStale('todo');
        if (inIdea(f?.path)) this.markStale('ideas');
        return;
      }
      if (this.route === 'ideas') {
        if (inIdea(f?.path)) { this.scheduleRefresh(scopes); return; }
        if (inTodo(f?.path)) this.markStale('todo');
        if (inRes(f?.path)) this.markStale('handbook');
        return;
      }
      if (this.route === 'kgraph') {
        if (inKGraph(f?.path)) { this.scheduleRefresh(['kgraph']); return; }
        return;
      }
      if (inRes(f?.path)) this.markStale('handbook');
      if (inKGraph(f?.path)) this.markStale('kgraph');
      if (this.route === 'album' || inTodo(f?.path) || inIdea(f?.path) || f?.path === this.previewPath || f?.path === 'Now.md' || f?.path?.startsWith('0-Inbox/随手记/') || f?.path?.startsWith('0-Inbox/信息收集/') || f?.path?.startsWith('4-Resources/箴言/') || f?.path?.startsWith('日志/') || f?.path?.startsWith('2-Areas/学业/读博日记/') || f?.path?.startsWith('2-Areas/生活系统/恋爱日记/') || (!!this.plugin.private?.legacyPhdPath && f?.path === this.plugin.private.legacyPhdPath)) {
        this.scheduleRefresh(scopes);
      }
    }));
    for (const event of ['create', 'delete', 'rename']) {
      this.registerEvent(this.app.vault.on(event, (f, oldPath) => {
        invalidatePath(f?.path);
        invalidatePath(oldPath);
        if (ignoreTodoEvent(f)) return;
        const merged = [...new Set([...this.classifyVaultPath(f?.path), ...this.classifyVaultPath(oldPath)])];
        if (todoRoute() && !inTodo(f?.path) && !inTodo(oldPath)) {
          if (inRes(f?.path) || inRes(oldPath)) this.markStale('handbook');
          if (inIdea(f?.path) || inIdea(oldPath)) this.markStale('ideas');
          return;
        }
        if (this.route === 'handbook' && !inRes(f?.path) && !inRes(oldPath)) {
          if (inTodo(f?.path) || inTodo(oldPath)) this.markStale('todo');
          if (inIdea(f?.path) || inIdea(oldPath)) this.markStale('ideas');
          return;
        }
        if (this.route === 'ideas' && !inIdea(f?.path) && !inIdea(oldPath)) {
          if (inTodo(f?.path) || inTodo(oldPath)) this.markStale('todo');
          if (inRes(f?.path) || inRes(oldPath)) this.markStale('handbook');
          return;
        }
        this.scheduleRefresh(merged.length ? merged : 'all');
      }));
    }
    await this.refresh();
  }

  onMapDocumentKeydown(event) {
    if (!event || event.__drShiMapHandled || event.defaultPrevented || !this.contentEl?.isConnected) return;
    const doc = this.contentEl.ownerDocument || document;
    const leaf = this.leaf, activeLeaf = this.app?.workspace?.activeLeaf;
    if (activeLeaf && leaf && activeLeaf !== leaf) return;
    if (leaf?.containerEl?.classList && !leaf.containerEl.classList.contains('mod-active') && !this.contentEl.contains(doc?.activeElement)) return;
    if (doc?.querySelector?.('.modal-container,.prompt')) return;
    const t = event.target;
    if (t?.closest?.('input,textarea,select,[contenteditable="true"],.jv-map-input')) return;
    if (['todo', 'todo-snc', 'todo-blux'].includes(this.route) && this.todoMap?.map?.isConnected) {
      if (t?.closest?.('button,a') && !this.todoMap.map.contains?.(t)) return;
      this.handleTodoMapKeydown(event);
    } else if (this.route === 'handbook' && this.handbookView !== 'list' && this.resMap?.map?.isConnected) {
      if (t?.closest?.('button,a') && !this.resMap.map.contains?.(t)) return;
      this.handleResMapKeydown(event);
    } else if (this.route === 'ideas' && this.ideasView !== 'list' && this.ideaMap?.map?.isConnected) {
      if (t?.closest?.('button,a') && !this.ideaMap.map.contains?.(t)) return;
      this.handleIdeaMapKeydown(event);
    }
  }

  async onClose() {
    this.flushVaultMapSaves?.();
    this.disconnectMapObservers();
    this.generation++;
    clearTimeout(this.refreshTimer);
    clearTimeout(this.todoModifyIgnoreTimer);
    clearTimeout(this.resourceModifyIgnoreTimer);
    clearTimeout(this.ideaModifyIgnoreTimer);
    if (this.renderComponent) this.renderComponent.unload();
    this.contentEl.empty();
    this.contentEl.classList.remove('dr-life', 'is-jarvis');
  }

  async manualRefresh() {
    if (this.refreshState === 'spinning') return;
    const paint = () => {
      const b = this.contentEl.querySelector('.life-refresh-btn');
      if (!b) return;
      b.classList.toggle('is-spinning', this.refreshState === 'spinning');
      b.classList.toggle('is-done', this.refreshState === 'done');
      b.setAttribute('aria-busy', String(this.refreshState === 'spinning'));
      const label = [...b.querySelectorAll('span')].pop();
      if (label) label.textContent = this.refreshState === 'done' ? '已刷新' : '刷新';
    };
    this.refreshState = 'spinning';
    paint();
    const started = Date.now();
    try {
      this.plugin.todos?.invalidate?.();
      this.plugin.ideas?.invalidate?.();
      this.plugin.journals?.invalidate?.();
      if (this.route === 'home') { this.homeQuoteIndex = null; await this.loadHomeQuotes().catch(() => {}); }
      await this.refresh('all');
    } finally {
      const wait = Math.max(0, 600 - (Date.now() - started));
      await new Promise(r => setTimeout(r, wait));
      this.refreshState = 'done';
      paint();
      clearTimeout(this.refreshDoneTimer);
      this.refreshDoneTimer = setTimeout(() => { this.refreshState = null; paint(); }, 1200);
      this.refreshDoneTimer?.unref?.();
    }
  }

  scheduleRefresh(scopes) {
    if (this.route === 'album' && this.plugin.imageOrganizing) { this.updateImageOrganizationStatus(); return; }
    if (!this._scheduledScopes) this._scheduledScopes = new Set();
    if (scopes === 'all' || (Array.isArray(scopes) && scopes.includes('all'))) {
      this._scheduledAll = true;
    } else if (Array.isArray(scopes) && scopes.length) {
      for (const s of scopes) if (s) this._scheduledScopes.add(s);
    } else if (typeof scopes === 'string' && scopes) {
      this._scheduledScopes.add(scopes);
    } else if (!this.pendingRefresh || (!this._scheduledAll && !this._scheduledScopes.size)) {
      this._scheduledAll = true;
    }
    if (this.todoMutating) { this.pendingRefresh = true; return; }
    clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => {
      if (this.draggedTodo || this.todoMoving) { this.pendingRefresh = true; return; }
      const active = this.contentEl.ownerDocument?.activeElement;
      if (active && this.contentEl.contains(active) && ['INPUT', 'TEXTAREA'].includes(active.tagName)) { this.pendingRefresh = true; return; }
      this.pendingRefresh = false;
      const next = this._scheduledAll || !this._scheduledScopes.size ? 'all' : [...this._scheduledScopes];
      this._scheduledAll = false;
      this._scheduledScopes.clear();
      this.refresh(next).catch(report);
    }, 350);
  }

  async refresh(scopes) {
    const g = ++this.generation;
    if (!this._inflightScopes) this._inflightScopes = new Set();
    const full = !this.snapshot || !scopes || scopes === 'all' || (Array.isArray(scopes) && (!scopes.length || scopes.includes('all')));
    if (full) {
      for (const s of ALL_REFRESH_SCOPES) this._inflightScopes.add(s);
    } else {
      const list = Array.isArray(scopes) ? scopes : [scopes];
      for (const s of list) if (s) this._inflightScopes.add(s);
    }
    const active = new Set(this._inflightScopes);
    if (!this.snapshot) {
      this.contentEl.classList.add('is-jarvis');
      this.contentEl.empty();
      const loading = el(this.contentEl, 'div', 'jv-loading');
      loading.setAttribute('role', 'status');
      el(loading, 'p', 'jv-muted', '正在读取待办…');
      for (let i = 0; i < 3; i++) el(loading, 'div', 'jv-skeleton').setAttribute('aria-hidden', 'true');
    }
    try {
      const [snap, todos, notes, resMap, ideaState, kgraphState] = await Promise.all([
        active.has('snap') ? this.plugin.data.snapshot() : Promise.resolve(this.snapshot),
        active.has('todos') ? this.plugin.todos.list() : Promise.resolve(this.todos),
        active.has('todoNotes') ? (this.plugin.todos.loadNotes?.().catch(() => null) ?? Promise.resolve(null)) : Promise.resolve(this.todoNotes),
        active.has('resources') ? (this.plugin.resources?.load?.().catch(err => ({ _error: err?.message || String(err) })) || Promise.resolve(null)) : Promise.resolve(this.resourceMap),
        active.has('ideas') ? (this.plugin.ideas?.load?.().catch(err => ({ _error: err?.message || String(err) })) || Promise.resolve(null)) : Promise.resolve(this.ideaState),
        active.has('kgraph') ? (this.plugin.kgraph?.load?.().catch(err => ({ _error: err?.message || String(err) })) || Promise.resolve(null)) : Promise.resolve(this.kgraphState)
      ]);
      if (g !== this.generation) return;
      this._inflightScopes.clear();
      this.snapshot = snap;
      this.todos = todos;
      this.todoNotes = notes === undefined ? [] : notes;
      this.resourceMap = resMap;
      this.ideaState = ideaState;
      this.kgraphState = kgraphState;
      if (full) this.staleRoutes?.clear?.();
      else {
        if (active.has('todos') && active.has('todoNotes')) this.staleRoutes?.delete?.('todo');
        if (active.has('resources')) this.staleRoutes?.delete?.('handbook');
        if (active.has('ideas')) this.staleRoutes?.delete?.('ideas');
        if (active.has('kgraph')) this.staleRoutes?.delete?.('kgraph');
      }
      if (active.has('todos') || active.has('todoNotes')) this.applyCustomDomains();
      this.syncVaultViewState();
      this._hasInitialState = true;
      this.render();
    } catch (e) {
      if (g !== this.generation) return;
      this._inflightScopes.clear();
      this.contentEl.empty();
      el(this.contentEl, 'p', 'life-error', e.message);
      btn(this.contentEl, '重新加载', () => this.refresh('all'));
    }
  }

  applyNavigationState({ route = 'home', previewPath = null, previousRoute = null, dayDate = null } = {}) {
    this.pendingHideKeys?.clear?.();
    if (route === 'home') this.homeQuoteIndex = null;
    this.route = route;
    this.query = '';
    this.limit = 40;
    this.journalLimit = 12;
    this.imageLimit = 40;
    this.previewPath = route === 'reader' ? previewPath : null;
    if (route === 'reader' && previousRoute) this.previousRoute = previousRoute;
    if (route === 'day' && dayDate && validDay(dayDate)) this.dayDate = dayDate;
    const staleKey = ['todo', 'timeline', 'matrix'].includes(route) || Boolean(todoScopeForRoute(route))
      ? 'todo'
      : route === 'handbook'
        ? 'handbook'
        : route === 'ideas'
          ? 'ideas'
          : route === 'kgraph'
            ? 'kgraph'
            : null;
    if (staleKey && this.staleRoutes?.has(staleKey)) {
      this.staleRoutes.delete(staleKey);
      this.render();
      const scopes = staleKey === 'todo' ? ['todos', 'todoNotes'] : staleKey === 'handbook' ? ['resources', 'snap'] : staleKey === 'kgraph' ? ['kgraph'] : ['ideas'];
      this.refresh(scopes).catch(report);
      return;
    }
    this.render();
  }

  commitNavigationState(nextState) {
    const targetRoute = nextState?.route || 'home';
    const sameState = (this.route || 'home') === targetRoute
      && (targetRoute !== 'reader' || this.previewPath === (nextState.previewPath || null))
      && (targetRoute !== 'day' || !nextState.dayDate || this.dayDate === nextState.dayDate);
    if (!sameState && typeof this.leaf?.setViewState === 'function') {
      this._hasInitialState = true;
      const state = { route: targetRoute };
      if (targetRoute === 'reader' && nextState.previewPath) {
        state.previewPath = nextState.previewPath;
        if (nextState.previousRoute) state.previousRoute = nextState.previousRoute;
      }
      if (targetRoute === 'day' && nextState.dayDate) state.dayDate = nextState.dayDate;
      const promise = this.leaf.setViewState({ type: VIEW, active: true, state });
      if (promise && typeof promise.catch === 'function') promise.catch(report);
      return promise;
    }
    this._hasInitialState = true;
    this.applyNavigationState(nextState);
    return undefined;
  }

  navigate(route, extra = {}) {
    if (route === 'cloud') { this.openBluxBoard().catch(report); return; }
    return this.commitNavigationState({ ...extra, route });
  }

  async openFile(path, editing = false) {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!file || !('extension' in file)) throw new Error(`没有找到笔记：${path}`);
    const existing = (this.app.workspace.getLeavesOfType?.('markdown') || []).find(l => l.view?.file?.path === file.path);
    if (existing) {
      if (editing && typeof existing.setViewState === 'function') await existing.setViewState({ type: 'markdown', active: true, state: { file: file.path, mode: 'source' } });
      await this.app.workspace.revealLeaf?.(existing);
      return;
    }
    await this.app.workspace.getLeaf('tab').openFile(file, editing ? { state: { mode: 'source' } } : undefined);
  }

  isExcalidrawEnabled() {
    const plugins = this.app?.plugins;
    return Boolean(plugins?.plugins?.['obsidian-excalidraw-plugin'] || plugins?.enabledPlugins?.has?.('obsidian-excalidraw-plugin'));
  }

  assertExcalidrawEnabled() {
    if (!this.isExcalidrawEnabled()) {
      throw new Error('请先在 Obsidian「设置 → 第三方插件」启用 Excalidraw（obsidian-excalidraw-plugin）插件后再打开画布。');
    }
  }

  async openExcalidrawFile(path, { split = false } = {}) {
    this.assertExcalidrawEnabled();
    const clean = typeof validCanvasPath === 'function' ? validCanvasPath(path) : '';
    if (!clean) throw new Error(`画布路径无效（须位于 Excalidraw/ 目录下且为 .excalidraw.md 文件）：${path}`);
    const file = this.app.vault.getAbstractFileByPath(clean);
    if (!file || !('extension' in file)) throw new Error(`找不到画布文件：${clean}`);
    const ws = this.app.workspace;
    const existing = [
      ...(ws.getLeavesOfType?.('excalidraw') || []),
      ...(ws.getLeavesOfType?.('markdown') || [])
    ].find(l => l.view?.file?.path === file.path);
    if (existing && !split) {
      await ws.revealLeaf?.(existing);
      return existing;
    }
    const leaf = ws.getLeaf?.(split ? 'split' : 'tab') || ws.getLeaf?.();
    await leaf.openFile(file);
    await ws.revealLeaf?.(leaf);
    return leaf;
  }

  async openTodoCanvas(todo, { split = false } = {}) {
    this.assertExcalidrawEnabled();
    if (!todo?.path) throw new Error('待办卡片无效。');
    if (typeof this.plugin?.todos?.ensureCanvas !== 'function') throw new Error('待办画布服务尚未就绪。');
    this.todoMutating = true;
    this.ignoredTodoModifyPath = todo.path;
    clearTimeout(this.todoModifyIgnoreTimer);
    this.pendingRefresh = false;
    clearTimeout(this.refreshTimer);
    const position = this.captureTodoPosition?.(todo);
    try {
      const res = await this.plugin.todos.ensureCanvas(todo);
      if (res?.path) todo.canvas = res.path;
      await this.openExcalidrawFile(res.path, { split });
      if (res?.created) new Notice('已创建思考画布：' + res.path);
      if (res?.updatedCard && typeof this.render === 'function') {
        this.render();
        this.restoreTodoPosition?.(position);
      }
      return res;
    } finally {
      this.todoMutating = false;
      this.pendingRefresh = false;
      this.todoModifyIgnoreTimer = setTimeout(() => { if (this.ignoredTodoModifyPath === todo.path) this.ignoredTodoModifyPath = null; }, 1500);
      this.todoModifyIgnoreTimer?.unref?.();
    }
  }

  async openKGraphCanvas({ split = false, nodeId = '' } = {}) {
    this.assertExcalidrawEnabled();
    if (typeof this.plugin?.kgraph?.ensureCanvas !== 'function') throw new Error('知识图谱画布服务尚未就绪。');
    this.ignoreModifyPath?.(KGRAPH_PATH, 1500);
    const res = await this.plugin.kgraph.ensureCanvas(this.kgraphState, { nodeId });
    await this.openExcalidrawFile(res.path, { split });
    if (res?.created) new Notice('已创建知识图谱画布：' + res.path);
    return res;
  }

  async readFile(path, back = this.route) {
    await this.commitNavigationState({ route: 'reader', previewPath: path, previousRoute: back });
  }

  async daily() {
    if (!this.plugin.runCommand('daily-notes')) throw new Error('请在核心插件中启用日记。');
  }

  async calendar() {
    const ws = this.app.workspace, leaf = ws.getLeavesOfType('calendar')[0];
    if (leaf) {
      const root = leaf.getRoot?.(), isSide = !!root && (root === ws.rightSplit || root === ws.leftSplit);
      const parent = leaf.parent, isActiveTab = parent && Array.isArray(parent.children) && typeof parent.currentTab === 'number' ? parent.children[parent.currentTab] === leaf : null;
      const elVisible = leaf.view?.containerEl ? leaf.view.containerEl.offsetParent !== null : null;
      const visible = isSide ? (!root.collapsed && (isActiveTab !== null ? isActiveTab : elVisible !== false)) : (elVisible !== false);
      if (visible) {
        if (isSide && typeof root.collapse === 'function') { root.collapse(); return; }
        if (typeof leaf.detach === 'function') { leaf.detach(); return; }
      }
      await ws.revealLeaf(leaf);
      return;
    }
    if (!this.plugin.runCommand('calendar:show-calendar-view')) await this.openFile('Calendar.md');
  }

  async create(kind) {
    const scopes = kind === 'handbook' ? ['resources', 'snap'] : ['snap'];
    new CreateNoteModal(this.plugin, kind, async f => {
      await this.refresh(scopes);
      await this.openFile(f.path, kind === 'blux');
    }).open();
  }

  render() {
    if (!this.snapshot) return;
    this.disconnectMapObservers();
    this.todoMap = null;
    this.resMap = null;
    this.ideaMap = null;
    const isJarvis = ['home', 'todo', 'timeline', 'matrix'].includes(this.route)
      || Boolean(todoScopeForRoute(this.route))
      || (this.route === 'handbook' && this.handbookView !== 'list')
      || (this.route === 'ideas' && this.ideasView !== 'list')
      || (this.route === 'kgraph' && (this.kgraphView || 'graph') !== 'list');
    this.contentEl.classList.toggle('is-jarvis', isJarvis);
    this.feedGeneration++;
    if (this.renderComponent) this.renderComponent.unload();
    this.renderComponent = new Component();
    this.renderComponent.load();
    this.contentEl.empty();

    const shell = el(this.contentEl, 'div', 'life-shell' + (this.sidebarCollapsed ? ' is-sidebar-collapsed' : ''));
    this.sidebar(el(shell, 'aside', 'life-sidebar'));
    const main = el(shell, 'main', 'life-main');
    const top = el(main, 'header', 'life-topbar');
    const topLeft = el(top, 'div', 'life-top-left');
    const toggleSide = btn(topLeft, '', () => {
      this.sidebarCollapsed = !this.sidebarCollapsed;
      this.persistCollapsed('sidebar');
      this.render();
    }, 'life-btn is-quiet is-small life-sidebar-toggle', this.sidebarCollapsed ? 'panel-left-open' : 'panel-left-close');
    toggleSide.setAttribute('aria-label', this.sidebarCollapsed ? '展开侧边栏' : '收起侧边栏');
    toggleSide.title = this.sidebarCollapsed ? '展开侧边栏' : '收起侧边栏';
    toggleSide.setAttribute('aria-pressed', String(!!this.sidebarCollapsed));

    const scopedRoute = todoScopeForRoute(this.route);
    const routeLabel = this.route === 'reader' ? '阅读'
      : this.route === 'day' ? '当天记录'
      : this.route === 'timeline' ? '时间轴'
      : scopedRoute ? scopedRoute.boardTitle
      : NAV.find(n => n[0] === this.route)?.[1] || '首页';
    const crumb = el(topLeft, 'div', 'life-breadcrumb');
    const homeCrumb = el(crumb, 'button', 'life-breadcrumb-home', 'Dr.Shi');
    homeCrumb.type = 'button';
    homeCrumb.setAttribute('aria-label', '回到首页');
    homeCrumb.title = '回到首页';
    homeCrumb.addEventListener('click', () => this.navigate('home'));
    el(crumb, 'span', '', `　/　${routeLabel}`);

    const actions = el(top, 'div', 'life-top-actions');
    btn(actions, '日历', () => this.calendar(), 'life-btn is-quiet is-small', 'calendar-days');
    const refreshBtn = btn(actions, this.refreshState === 'done' ? '已刷新' : '刷新', () => this.manualRefresh(), 'life-btn is-quiet is-small life-refresh-btn' + (this.refreshState === 'spinning' ? ' is-spinning' : this.refreshState === 'done' ? ' is-done' : ''), 'refresh-cw');
    refreshBtn.setAttribute('aria-busy', String(this.refreshState === 'spinning'));

    const body = el(main, 'div', 'life-body');
    this.body = body;
    if (this.route === 'home') this.home(body);
    else if (this.route === 'todo') this.todo(body);
    else if (scopedRoute) this.todoScopedBoard(body, scopedRoute.scope);
    else if (this.route === 'timeline') this.timeline(body);
    else if (this.route === 'matrix') this.matrix(body);
    else if (this.route === 'ideas') this.ideas(body);
    else if (this.route === 'kgraph') this.kgraph(body);
    else if (this.route === 'collect') this.collectionFeed(body);
    else if (FEEDS[this.route]) this.feed(body, this.route);
    else if (JOURNALS[this.route]) this.journalFeed(body, this.route);
    else if (this.route === 'day') this.dayOverview(body);
    else if (this.route === 'now') this.now(body);
    else if (this.route === 'album') this.album(body);
    else if (this.route === 'system') this.system(body);
    else if (this.route === 'reader') this.reader(body);
    else if (COLLECTIONS[this.route]) this.collection(body, this.route);
    else this.home(body);
  }

  renderBrandMark(parent, size = 38) {
    const NS = 'http://www.w3.org/2000/svg', doc = parent.ownerDocument || document;
    const make = (p, tag, attrs = {}) => {
      const n = doc.createElementNS ? doc.createElementNS(NS, tag) : doc.createElement(tag);
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
      p.appendChild(n);
      return n;
    };
    const svg = make(parent, 'svg', { class: 'life-brand-svg', width: size, height: size, viewBox: '0 0 36 36', fill: 'none', 'aria-hidden': 'true' });
    make(svg, 'path', { d: 'M25.5 6.5 L12.2 6.5 C8.8 6.5 7 9.8 9.2 12.2 L16.8 20 L27.5 11.2 C29.1 9.8 28 6.5 25.5 6.5 Z', class: 'life-mark-top' });
    make(svg, 'path', { d: 'M10.5 29.5 L23.8 29.5 C27.2 29.5 29 26.2 26.8 23.8 L19.2 16 L8.5 24.8 C6.9 26.2 8 29.5 10.5 29.5 Z', class: 'life-mark-bot' });
    return svg;
  }

  sidebar(side) {
    const brand = el(side, 'button', 'life-brand');
    brand.type = 'button';
    brand.setAttribute('aria-label', '回到首页');
    brand.title = '回到首页';
    brand.addEventListener('click', () => this.navigate('home'));
    this.renderBrandMark(el(brand, 'span', 'life-logo'), 24);
    const word = el(brand, 'span', 'life-brand-word');
    el(word, 'strong', 'life-brand-name', 'Dr.Shi');
    el(word, 'em', 'life-brand-sub', 'Life');
    const nav = el(side, 'nav', 'life-nav');
    nav.setAttribute('aria-label', '主导航');
    const openCount = (this.todos || []).filter(t => ['todo', 'doing', 'waiting'].includes(t.status)).length;
    const ideaCount = this.ideaState?.cards ? (this.ideaState.cards || []).filter(isIdeaLive || (() => true)).length : 0;
    for (const section of NAV_SECTIONS) {
      el(nav, 'div', 'life-nav-label', section.label);
      let subWrap = null;
      for (const [key, label, symbol, isSub] of section.items) {
        const parent = isSub ? (subWrap || (subWrap = el(nav, 'div', 'life-nav-sub'))) : (subWrap = null, nav);
        const active = this.route === key || (key === 'todo' && (this.route === 'timeline' || Boolean(todoScopeForRoute(this.route))));
        const item = btn(parent, label, () => this.navigate(key), 'life-nav-item' + (isSub ? ' is-sub' : '') + (active ? ' is-active' : ''), symbol);
        item.dataset.route = key;
        if (active) item.setAttribute('aria-current', 'page');
        if (key === 'todo') el(item, 'span', 'life-nav-count', String(openCount));
        else if (key === 'ideas' && ideaCount > 0) el(item, 'span', 'life-nav-count', String(ideaCount));
      }
    }
    const foot = el(side, 'div', 'life-sidebar-footer');
    btn(foot, 'Agent 协作', () => {
      const target = this.app.vault.getAbstractFileByPath('AGENTS.md') ? 'AGENTS.md' : 'Agent/Agent入口.md';
      return this.openFile(target);
    }, 'life-nav-item', 'sparkles');
  }

  heading(body, title, sub) {
    const h = el(body, 'div', 'life-page-heading');
    el(h, 'h1', '', title);
    if (sub) el(h, 'p', '', sub);
    return h;
  }

  section(body, title, action, label = '查看全部') {
    const h = el(body, 'div', 'life-section-heading');
    el(h, 'h2', '', title);
    if (action) btn(h, label, action, 'life-link-btn', 'arrow-up-right');
    return h;
  }

  panel(parent, title, action, label = '查看全部') {
    const p = el(parent, 'section', 'life-panel');
    const h = el(p, 'div', 'life-panel-header');
    el(h, 'h2', '', title);
    if (action) btn(h, label, action, 'life-link-btn', 'arrow-up-right');
    return el(p, 'div', 'life-panel-body');
  }

  home(body) {
    body.classList.add('is-home-page');
    const todos = this.todos || [], open = todos.filter(isOpen), d = new Date();
    const overdue = open.filter(t => daysUntil(t.due) !== null && daysUntil(t.due) < 0);
    const soon = open.filter(t => { const x = daysUntil(t.due); return x !== null && x >= 0 && x <= 7; });
    const mode = this.homeMode || 'scratch';
    const modeMeta = {
      scratch: { label: '随手记', icon: 'notebook-pen', placeholder: '记录念头、链接或草稿…' },
      maxim: { label: '箴言', icon: 'quote', placeholder: '记录句子、作者或出处…' },
      todo: { label: '待办', icon: 'square-check', placeholder: '输入待办标题（换行可写说明），回车建卡…' },
      idea: { label: '选题', icon: 'orbit', placeholder: '输入研究问题或选题标题，回车建卡…' },
      link: { label: '链接', icon: 'link', placeholder: '粘贴链接与标题（支持任意行序，其余首行为标题、后续为内容），回车收藏…' }
    };

    const hero = el(body, 'section', 'jv-home-hero');
    const brand = el(hero, 'div', 'jv-fleet-brand');
    this.renderBrandMark(el(brand, 'span', 'jv-fleet-mark'), 42);
    const wm = el(brand, 'span', 'jv-fleet-wordmark');
    el(wm, 'strong', '', 'Dr.Shi');
    el(wm, 'em', '', 'Life');
    const hour = d.getHours();
    const name = this.plugin.private?.displayName || '';
    el(hero, 'h1', 'jv-fleet-greet', (hour < 6 ? '夜深了' : hour < 12 ? '早上好' : hour < 18 ? '下午好' : '晚上好') + (name ? '，' + name : ''));
    const liveIdeasCount = (this.ideaState?.cards || []).filter(isIdeaLive || (() => true)).length;
    const dateBits = [d.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' }), `${open.length} 项待办`];
    if (liveIdeasCount) dateBits.push(`${liveIdeasCount} 个选题`);
    el(hero, 'div', 'jv-fleet-subline', dateBits.join('　·　'));

    const composer = el(hero, 'form', 'jv-fleet-composer');
    const tagUI = installTagComposer(composer, 'jv-fleet-input', this.app, {
      onInput: () => this.plugin.setDraft?.('home-scratch', input.value),
      onKeydown: e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); composer.requestSubmit?.() || submitComposer(); } }
    });
    const input = tagUI.input;
    input.rows = 3;
    input.placeholder = (modeMeta[mode] || modeMeta.scratch).placeholder;
    input.setAttribute('aria-label', '快速记录');
    input.value = this.plugin.getDraft?.('home-scratch') || '';
    tagUI.sync();

    const bar = el(composer, 'div', 'jv-fleet-bar');
    const leftPills = el(bar, 'div', 'jv-fleet-pills');
    const modeBtns = {};
    for (const key of ['scratch', 'maxim', 'todo', 'idea', 'link']) {
      const info = modeMeta[key];
      const b = btn(leftPills, info.label, () => {
        this.homeMode = key;
        input.placeholder = info.placeholder;
        for (const [k, node] of Object.entries(modeBtns)) {
          node.classList.toggle('is-active', k === key);
          node.setAttribute('aria-pressed', String(k === key));
        }
        input.focus();
      }, 'jv-fleet-pill' + (mode === key ? ' is-active' : ''), info.icon);
      b.setAttribute('aria-pressed', String(mode === key));
      modeBtns[key] = b;
    }
    btn(leftPills, '今日日记', () => this.daily(), 'jv-fleet-pill is-action', 'pen-line');

    const rightBar = el(bar, 'div', 'jv-fleet-right');
    if (overdue.length) {
      btn(rightBar, `${overdue.length} 逾期`, () => this.navigate('matrix'), 'jv-fleet-status is-overdue');
    } else if (soon.length) {
      btn(rightBar, `${soon.length} 临近`, () => this.navigate('timeline'), 'jv-fleet-status is-soon');
    } else {
      el(rightBar, 'span', 'jv-fleet-date', d.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric', weekday: 'short' }));
    }
    const sendBtn = el(rightBar, 'button', 'jv-fleet-send');
    sendBtn.type = 'submit';
    sendBtn.setAttribute('aria-label', '保存');
    sendBtn.title = '保存（Enter 发送，Shift+Enter 换行）';
    icon(sendBtn, 'arrow-up');

    const submitComposer = async () => {
      const raw = input.value.trim();
      const cur = this.homeMode || 'scratch';
      if (!raw) {
        if (cur === 'todo') { new TodoCreateModal(this).open(); return; }
        if (cur === 'idea' && this.ideaState && !this.ideaState._error) {
          new IdeaCreateModal(this, { primaryBranch: this.ideaState.nodes?.find(n => n.parent === this.ideaState.rootId)?.id || this.ideaState.rootId }).open();
          return;
        }
        input.focus();
        return;
      }
      if (sendBtn.disabled) return;
      sendBtn.disabled = true;
      try {
        if (cur === 'scratch' || cur === 'maxim') {
          await this.plugin.data.createEntry(cur, raw);
          input.value = ''; tagUI.sync(); this.plugin.setDraft?.('home-scratch', null);
          new Notice(cur === 'maxim' ? '已存入箴言' : '已存入随手记');
          if (cur === 'maxim') { this.homeQuoteIndex = 0; await this.loadHomeQuotes(); if (quoteBtn.isConnected) paintQuote(); }
        } else if (cur === 'todo') {
          const lines = raw.split(/\r?\n/), title = lines[0].trim(), detail = lines.slice(1).join('\n').trim();
          const cat = 'Default';
          await this.plugin.todos.create({ title, category: cat, detail });
          input.value = ''; tagUI.sync(); this.plugin.setDraft?.('home-scratch', null);
          new Notice(`已建待办（${cat}）：${title}`);
          await this.refresh(['todos']);
        } else if (cur === 'idea') {
          if (!this.plugin.ideas) throw new Error('选题库尚未就绪。');
          const lines = raw.split(/\r?\n/), title = lines[0].trim(), question = lines.slice(1).join('\n').trim();
          const branch = this.ideaState?.nodes?.find(n => n.parent === this.ideaState.rootId)?.id || this.ideaState?.rootId || 'K0';
          await this.plugin.ideas.createIdea({ title, primaryBranch: branch, question });
          input.value = ''; tagUI.sync(); this.plugin.setDraft?.('home-scratch', null);
          new Notice('已收入选题库：' + title);
          await this.refresh(['ideas']);
        } else if (cur === 'link') {
          if (!this.plugin.collections?.create) throw new Error('信息收集尚未就绪。');
          const parsed = parseLinkInput(raw);
          const created = await this.plugin.collections.create(parsed);
          input.value = ''; tagUI.sync(); this.plugin.setDraft?.('home-scratch', null);
          new Notice('已收藏链接：' + (created?.title || parsed.title || parsed.url));
        }
      } catch (err) { report(err); }
      finally { sendBtn.disabled = false; }
    };
    composer.addEventListener('submit', e => { e.preventDefault(); submitComposer(); });

    const fallbackQuote = '在生活中发现问题，在行动中找到答案。';
    const quoteBtn = el(hero, 'button', 'jv-home-quote');
    quoteBtn.type = 'button';
    quoteBtn.title = '点击切换箴言';
    const pickRandomIndex = (len, exclude = -1) => {
      if (len <= 1) return 0;
      let next = Math.floor(Math.random() * len);
      if (next === exclude) next = (next + 1 + Math.floor(Math.random() * (len - 1))) % len;
      return next;
    };
    const paintQuote = () => {
      const list = this.homeQuotes?.length ? this.homeQuotes : [fallbackQuote];
      if (this.homeQuoteIndex == null || this.homeQuoteIndex < 0 || this.homeQuoteIndex >= list.length) {
        const prevIdx = this.lastHomeQuote ? list.indexOf(this.lastHomeQuote) : -1;
        this.homeQuoteIndex = pickRandomIndex(list.length, prevIdx);
      }
      this.lastHomeQuote = list[this.homeQuoteIndex];
      quoteBtn.textContent = this.lastHomeQuote;
    };
    paintQuote();
    quoteBtn.addEventListener('click', () => {
      const list = this.homeQuotes?.length ? this.homeQuotes : [fallbackQuote];
      if (list.length > 1) { this.homeQuoteIndex = pickRandomIndex(list.length, this.homeQuoteIndex); paintQuote(); }
      else this.navigate('maxim');
    });
    this.loadHomeQuotes().then(loaded => {
      if (!quoteBtn.isConnected) return;
      if (loaded) {
        const list = this.homeQuotes || [];
        if (this.homeQuoteIndex == null || this.homeQuoteIndex < 0 || this.homeQuoteIndex >= list.length || this.lastHomeQuote === fallbackQuote) {
          const prevIdx = this.lastHomeQuote && this.lastHomeQuote !== fallbackQuote ? list.indexOf(this.lastHomeQuote) : -1;
          this.homeQuoteIndex = pickRandomIndex(list.length, prevIdx);
        }
      }
      paintQuote();
    }).catch(() => {});

    this.homeHubCards(body, open, overdue);
  }

  async loadHomeQuotes() {
    const files = (this.app?.vault?.getMarkdownFiles?.() || []).filter(f => f.path.startsWith('4-Resources/箴言/') && !/\/README\.md$/i.test(f.path)).sort((a, b) => (b.stat?.mtime || 0) - (a.stat?.mtime || 0));
    if (!files.length || !this.app?.vault?.cachedRead) return false;
    const quotes = [], seen = new Set();
    for (const f of files) {
      try {
        const raw = await this.app.vault.cachedRead(f);
        const body = String(raw || '').replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, '').trim();
        const clean = plainTitle(body.replace(/^[-*+>#\s]+/gm, '')).replace(/\s+/g, ' ').trim();
        if (clean) {
          const item = clean.slice(0, 120);
          if (!seen.has(item)) { seen.add(item); quotes.push(item); }
        }
      } catch (_) {}
    }
    if (quotes.length) { this.homeQuotes = quotes; return true; }
    return false;
  }

  isSncTodo(t) {
    return this.matchesTodoScope ? this.matchesTodoScope('snc', t) : TODO_SCOPES.snc.matchTodo(t, this.scopedDomainObj?.('snc'));
  }

  isBluxTodo(t) {
    return this.matchesTodoScope ? this.matchesTodoScope('blux', t) : TODO_SCOPES.blux.matchTodo(t, this.scopedDomainObj?.('blux'));
  }

  isYelabTodo(t) {
    return this.matchesTodoScope ? this.matchesTodoScope('yelab', t) : TODO_SCOPES.yelab.matchTodo(t, this.scopedDomainObj?.('yelab'));
  }

  isZenglabTodo(t) {
    return this.matchesTodoScope ? this.matchesTodoScope('zenglab', t) : TODO_SCOPES.zenglab.matchTodo(t, this.scopedDomainObj?.('zenglab'));
  }

  isScopedTodo(scope, t) {
    if (scope === 'snc') return this.isSncTodo(t);
    if (scope === 'blux') return this.isBluxTodo(t);
    if (scope === 'yelab') return this.isYelabTodo(t);
    if (scope === 'zenglab') return this.isZenglabTodo(t);
    return false;
  }

  scopedCategoryLabel(scope, cat) {
    const c = String(cat || '');
    const cfg = TODO_SCOPES[scope];
    if (!cfg) return c;
    if (cfg.exactLabels?.[c]) return cfg.exactLabels[c];
    return cfg.stripPrefix ? (c.replace(cfg.stripPrefix, '') || c) : c;
  }

  homeHubCards(body, open, overdue) {
    const hub = el(body, 'section', 'jv-hub-bento');
    hub.setAttribute('aria-label', '核心工作台入口');
    const NS = 'http://www.w3.org/2000/svg';
    const svgEl = (parent, tag, attrs = {}) => {
      const doc = parent.ownerDocument || document;
      const node = doc.createElementNS ? doc.createElementNS(NS, tag) : doc.createElement(tag);
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
      parent.appendChild(node);
      return node;
    };
    const makeCard = (route, title, symbol, metric, subtitle, buildPreview) => {
      const card = el(hub, 'button', 'jv-hub-card');
      card.type = 'button';
      card.dataset.route = route;
      card.addEventListener('click', () => this.navigate(route));
      const stage = el(card, 'div', 'jv-hub-preview');
      stage.setAttribute('aria-hidden', 'true');
      buildPreview(stage);
      const foot = el(card, 'div', 'jv-hub-foot');
      const top = el(foot, 'div', 'jv-hub-row-head');
      const left = el(top, 'span', 'jv-hub-title');
      icon(left, symbol);
      el(left, 'span', '', title);
      if (metric) el(top, 'span', 'jv-hub-meta', metric);
      if (subtitle) el(foot, 'div', 'jv-hub-sub', subtitle);
      return card;
    };
    const renderMiniMatrix = (stage, list) => {
      const svg = svgEl(stage, 'svg', { class: 'jv-mini-svg jv-mini-matrix', viewBox: '0 0 240 78', preserveAspectRatio: 'xMidYMid meet' });
      svgEl(svg, 'rect', { x: 1, y: 1, width: 238, height: 76, rx: 8, class: 'jv-mm-frame' });
      svgEl(svg, 'rect', { x: 120, y: 2, width: 118, height: 37, rx: 4, class: 'jv-mm-hot' });
      svgEl(svg, 'line', { x1: 120, y1: 6, x2: 120, y2: 72, class: 'jv-mm-axis' });
      svgEl(svg, 'line', { x1: 6, y1: 39, x2: 234, y2: 39, class: 'jv-mm-axis' });
      const day = todayISO();
      for (const t of list.slice(0, 48)) {
        const cx = Math.round(14 + urgencyOf(t, day) * 212);
        const cy = Math.round(69 - (importanceOf(t) / 100) * 58);
        const lbl = this.mapLabel?.(t);
        const tone = dueTone(t.due);
        svgEl(svg, 'circle', {
          cx, cy, r: tone === 'is-overdue' ? 3.5 : 2.8,
          class: 'jv-thumb-dot ' + tone,
          fill: lbl?.color || 'var(--life-olive)'
        });
      }
    };
    const renderMiniTree = (stage, branches) => {
      const svg = svgEl(stage, 'svg', { class: 'jv-mini-svg jv-mini-tree', viewBox: '0 0 240 78', preserveAspectRatio: 'xMidYMid meet' });
      const list = branches.slice(0, 6);
      const left = [], right = [];
      list.forEach((b, i) => (i % 2 === 0 ? right : left).push(b));
      const drawSide = (items, dir) => {
        const n = items.length;
        if (!n) return;
        const span = n === 1 ? 0 : n === 2 ? 30 : 44;
        items.forEach((b, i) => {
          const y = n === 1 ? 39 : (39 - span / 2 + (span / (n - 1)) * i);
          const c = b.color || '#8ccfb0';
          const x0 = 120 + dir * 14, x1 = 120 + dir * 44, cx1 = 120 + dir * 28, cx2 = 120 + dir * 30;
          svgEl(svg, 'path', { d: `M${x0} 39 C${cx1} 39 ${cx2} ${y.toFixed(1)} ${x1} ${y.toFixed(1)}`, stroke: c, 'stroke-width': 1.5, 'stroke-opacity': 0.75, fill: 'none', 'stroke-linecap': 'round' });
          const px = dir > 0 ? x1 : x1 - 34;
          svgEl(svg, 'rect', { x: px, y: (y - 5).toFixed(1), width: 34, height: 10, rx: 4.5, fill: c, 'fill-opacity': 0.88 });
          const twigs = Math.max(n === 1 ? 2 : 1, Math.min(3, Math.ceil((b.count || 1) / 2)));
          const tSpan = twigs === 1 ? 0 : twigs === 2 ? 10 : 14;
          for (let j = 0; j < twigs; j++) {
            const ty = twigs === 1 ? y : (y - tSpan / 2 + (tSpan / (twigs - 1)) * j);
            const tx0 = dir > 0 ? px + 34 : px;
            const len = 18 + ((i + j) % 2) * 10;
            const tx1 = tx0 + dir * len;
            svgEl(svg, 'path', { d: `M${tx0} ${y.toFixed(1)} C${tx0 + dir * 7} ${y.toFixed(1)} ${tx0 + dir * 7} ${ty.toFixed(1)} ${tx1} ${ty.toFixed(1)}`, stroke: c, 'stroke-width': 1.3, 'stroke-opacity': 0.52, fill: 'none', 'stroke-linecap': 'round' });
          }
        });
      };
      drawSide(left, -1);
      drawSide(right, 1);
      svgEl(svg, 'rect', { x: 106, y: 31, width: 28, height: 16, rx: 5.5, class: 'jv-mt-root' });
      svgEl(svg, 'circle', { cx: 120, cy: 39, r: 2.3, class: 'jv-mt-dot' });
    };
    const scopedBranches = (scope, items, palette) => {
      const counts = new Map();
      for (const t of items) counts.set(t.category, (counts.get(t.category) || 0) + 1);
      const list = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN')).map(([cat, count]) => ({
        name: this.mapAlias('category:' + cat, this.scopedCategoryLabel(scope, cat)),
        count
      }));
      const domId = this.scopedDomainObj(scope)?.id || TODO_SCOPES[scope]?.fallbackDomainId;
      if (domId) {
        for (const n of this.mapNotesUnder('domain', domId)) {
          list.push({ name: n.text, count: this.mapNotesUnder('note', n.id).length + 1 });
        }
      }
      return list.map((b, i) => ({ ...b, color: palette[i % palette.length] }));
    };
    const subNames = list => list.slice(0, 3).map(b => b.name).join(' · ');
    const makeScopedCard = scope => {
      const cfg = TODO_SCOPES[scope];
      const scopedOpen = open.filter(t => this.isScopedTodo(scope, t));
      const branches = scopedBranches(scope, scopedOpen, cfg.cardPalette);
      makeCard(cfg.route, cfg.title, cfg.icon, String(scopedOpen.length), subNames(branches) || cfg.subtitle, stage => renderMiniTree(stage, branches));
    };

    const dueSub = overdue.length ? `${overdue.length} 逾期 · 紧要优先` : '按重要性与紧迫度分布';
    const domainColors = { academic: '#f5a46c', research: '#8ccfb0', blux: '#f07774', life: '#79c6c9', systems: '#b7a3e0' };
    const todoBranches = this.allDomains().map(d => ({
      name: this.mapAlias('domain:' + d.id, d.name),
      color: d.color || domainColors[d.id] || '#9fc08a',
      count: open.filter(t => t.domain === d.id).length
    })).filter(b => b.count > 0 || this.allDomains().length <= 5);
    const resGroups = this.resourceMap?.groups || [];
    const resNodes = this.resourceMap?.nodes || [];
    const boundCount = resNodes.filter(n => !!n.manual).length;
    const resBranches = resGroups.map((g, i) => ({
      name: g.name,
      color: g.color || (RESOURCE_PALETTE || [])[i % 8] || '#8ccfb0',
      count: resNodes.filter(n => n.parent?.kind === 'group' && n.parent.key === g.id).length || 1
    }));
    const ideaNodes = this.ideaState?.nodes || [], ideaRoot = this.ideaState?.rootId || 'K0', ideaCards = this.ideaState?.cards || [];
    const liveIdeas = ideaCards.filter(isIdeaLive || (() => true));
    const l1 = ideaNodes.filter(n => n.parent === ideaRoot);
    const subOf = id => {
      const out = new Set([id]);
      let g = true;
      while (g) { g = false; for (const n of ideaNodes) if (out.has(n.parent) && !out.has(n.id)) { out.add(n.id); g = true; } }
      return out;
    };
    const ideaBranches = l1.map((b, i) => {
      const set = subOf(b.id);
      return { name: b.title, color: this.ideaState?.colors?.[b.id] || (IDEA_PALETTE || [])[i % 8] || '#8ccfb0', count: liveIdeas.filter(c => set.has(c.primaryBranch)).length || 1 };
    });

    // 4×2 独立卡片网格（无配对包裹容器），保持原有 6 张卡片相对位置：第一行 [四象限, SnC, 手册, YeLab]，第二行 [待办看板, Blux, 选题库, ZengLab]
    makeCard('matrix', '待办四象限', 'crosshair', String(open.length), dueSub, stage => renderMiniMatrix(stage, open));
    makeScopedCard('snc');
    makeCard('handbook', '手册', 'library', resNodes.length ? `${boundCount}/${resNodes.length}` : '', subNames(resBranches) || '资源与调用手册', stage => renderMiniTree(stage, resBranches));
    makeScopedCard('yelab');
    makeCard('todo', '待办看板', 'layout-grid', String(open.length), subNames(todoBranches) || '全部领域', stage => renderMiniTree(stage, todoBranches));
    makeScopedCard('blux');
    makeCard('ideas', '选题库', 'orbit', liveIdeas.length ? String(liveIdeas.length) : '', subNames(ideaBranches) || '研究问题与想法', stage => renderMiniTree(stage, ideaBranches));
    makeScopedCard('zenglab');
  }
}

Object.assign(LifeView.prototype, __todoViewMethods, __knowledgeViewMethods, ...(typeof __kgraphViewMethods !== 'undefined' ? [__kgraphViewMethods] : []), __feedViewMethods);

class LifeSettings extends PluginSettingTab {
  constructor(app, plugin) { super(app, plugin); this.plugin = plugin; }
  display() {
    const c = this.containerEl;
    c.empty();
    el(c, 'h2', '', 'Dr.Shi Life');
    new Setting(c)
      .setName('启动时打开首页')
      .setDesc('启动 Obsidian 后自动打开 Life 工作台。')
      .addToggle(t => t.setValue(this.plugin.settings.openOnStartup).onChange(async v => {
        this.plugin.settings.openOnStartup = v;
        await this.plugin.saveState();
      }));
    new Setting(c)
      .setName('日历点击展示当天三类记录')
      .setDesc('关闭后恢复 Calendar 原有点击行为。')
      .addToggle(t => t.setValue(this.plugin.settings.calendarDayOverview).onChange(async value => {
        this.plugin.settings.calendarDayOverview = value;
        await this.plugin.saveState();
        this.plugin.bindCalendar();
      }));
    new Setting(c)
      .setName('自动整理图片到相册文件夹')
      .setDesc('无引用图片移入相册，被引用后移回附件目录。')
      .addToggle(t => t.setValue(!!this.plugin.settings.physicalAlbums).onChange(async value => {
        this.plugin.settings.physicalAlbums = value;
        await this.plugin.saveState();
        if (value) this.plugin.queueImageOrganization();
        else clearTimeout(this.plugin.imageOrganizationTimer);
      }));
    new Setting(c)
      .setName('打开人生管理首页')
      .addButton(b => b.setButtonText('打开').onClick(() => this.plugin.activate()));
  }
}

module.exports = class DrShiLife extends Plugin {
  async onload() {
    this.imageDisposed = false;
    this.settings = Object.assign({
      openOnStartup: true,
      drafts: {},
      calendarDayOverview: true,
      physicalAlbums: false,
      imageNotes: {},
      todoCollapsed: [],
      resourceCollapsed: [],
      ideaCollapsed: [],
      sidebarCollapsed: false,
      doneRetention: { scopes: {}, doneAt: {} }
    }, await this.loadData());
    this.settings.drafts = this.settings.drafts || {};
    this.settings.imageNotes = this.settings.imageNotes || {};
    this.settings.todoCollapsed = Array.isArray(this.settings.todoCollapsed) ? this.settings.todoCollapsed.filter(v => typeof v === 'string' && v) : [];
    this.settings.resourceCollapsed = Array.isArray(this.settings.resourceCollapsed) ? this.settings.resourceCollapsed.filter(v => typeof v === 'string' && v) : [];
    this.settings.ideaCollapsed = Array.isArray(this.settings.ideaCollapsed) ? this.settings.ideaCollapsed.filter(v => typeof v === 'string' && v) : [];
    this.settings.sidebarCollapsed = Boolean(this.settings.sidebarCollapsed);

    this.private = { ...PRIVATE_DEFAULTS };
    try {
      const raw = await this.app.vault.adapter.read((this.manifest?.dir || this.app.vault.configDir + '/plugins/dr-shi-life') + '/private.json');
      Object.assign(this.private, JSON.parse(raw));
    } catch (_) {}

    this.data = new LifeData(this.app);
    this.todos = new TodoData(this.app, { includeBlux: true, bluxRoot: this.private.bluxVaultPath || undefined });
    this.resources = ResourceData ? new ResourceData(this.app) : null;
    this.ideas = IdeaData ? new IdeaData(this.app) : null;
    this.kgraph = KnowledgeGraphData ? new KnowledgeGraphData(this.app) : null;
    this.collections = new CollectionData(this.app);
    this.images = new ImageData(this.app);
    this.settings.imageMoveLedger = this.settings.imageMoveLedger || [];
    this.organizer = new ImageOrganizer(this.app, { ledger: this.settings.imageMoveLedger, saveLedger: () => this.saveState(), attachmentRoot: 'a' });
    this.journals = new JournalData(this.app, {
      legacyPhd: this.private.legacyPhdPath,
      getDailySettings: () => this.app.internalPlugins?.plugins?.['daily-notes']?.instance?.options || { folder: '日志', format: 'YYYY/MM/YYYY-MM-DD', template: 'Obsidian/日记模板' },
      formatDate: (date, format) => window.moment(date, 'YYYY-MM-DD', true).format(format)
    });
    this.calendarBindings = new Map();
    this.diaryBridges = new Map();

    this.registerView(VIEW, leaf => new LifeView(leaf, this));
    this.addCommand({ id: 'open', name: '打开人生管理首页', callback: () => this.activate() });
    this.addCommand({ id: 'matrix', name: '打开待办四象限', callback: () => this.activate('matrix') });
    this.addCommand({ id: 'todo', name: '打开待办看板', callback: () => this.activate('todo') });
    for (const sc of TODO_SCOPE_LIST) this.addCommand({ id: sc.route, name: `打开 ${sc.title} 待办导图`, callback: () => this.activate(sc.route) });
    this.addCommand({ id: 'handbook', name: '打开手册', callback: () => this.activate('handbook') });
    this.addCommand({ id: 'ideas', name: '打开选题库', callback: () => this.activate('ideas') });
    this.addCommand({ id: 'kgraph', name: '打开知识图谱', callback: () => this.activate('kgraph') });
    this.addCommand({ id: 'scratch', name: '随手记：随便记点什么', callback: () => this.activate('scratch') });
    this.addCommand({ id: 'collect', name: '信息收集：保存文章与网页', callback: () => this.activate('collect') });
    this.addCommand({ id: 'maxim', name: '箴言：记下一句话', callback: () => this.activate('maxim') });
    this.addCommand({ id: 'organize-images', name: '整理图片到相册文件夹', callback: () => this.organizeImages(true).catch(report) });
    this.addCommand({ id: 'restore-snapshot', name: '从快照恢复导图节点', callback: () => new SnapshotRestoreModal(this, 'todo-map').open() });
    this.addCommand({ id: 'album', name: '打开相册与图片附件', callback: () => this.activate('album') });
    this.addCommand({ id: 'reading', name: '打开读书日记', callback: () => this.activate('reading') });
    for (const kind of ['journal', 'phd', 'love']) this.addCommand({ id: kind, name: '打开' + JOURNALS[kind].title, callback: () => this.activate(kind) });
    this.addCommand({ id: 'day', name: '查看今天的三类记录', callback: () => this.activateDay(localDay()) });
    this.addRibbonIcon('compass', 'Dr.Shi · Life', () => this.activate());
    this.addSettingTab(new LifeSettings(this.app, this));

    this.registerObsidianProtocolHandler('dr-shi-life', params => {
      if (params.section === 'day') {
        this.activateDay(validDay(params.date) ? params.date : localDay()).catch(report);
      } else {
        this.activate(NAV.some(n => n[0] === params.section) || todoScopeForRoute(params.section) || params.section === 'timeline' ? params.section : 'home').catch(report);
      }
    });

    this.registerMarkdownCodeBlockProcessor('dr-shi-life', (_source, element) => {
      const box = el(element, 'div', 'life-modal');
      el(box, 'h2', '', 'Dr.Shi · Life');
      btn(box, '打开首页', () => this.activate(), 'life-btn is-primary', 'compass');
    });

    if (renderInlineMindmap) {
      for (const lang of ['xmind', 'mindmap']) {
        this.registerMarkdownCodeBlockProcessor(lang, (source, element, ctx) => {
          const handle = renderInlineMindmap({ plugin: this, app: this.app, source, container: element, ctx, setIcon, Notice });
          if (ctx?.addChild && handle?.cleanup) {
            const Base = MarkdownRenderChild || Component;
            if (Base) {
              const child = new Base(element);
              child.onunload = () => handle.cleanup();
              ctx.addChild(child);
            }
          }
        });
      }
    }

    this.installJournalIntegration();
    this.installLocalHtmlLinks();
    this.registerEvent(this.app.metadataCache.on('resolved', () => {
      this.queueImageOrganization();
      for (const leaf of this.app.workspace.getLeavesOfType(VIEW)) {
        if (leaf.view?.route === 'album') leaf.view.scheduleRefresh(['snap']);
      }
    }));
    this.app.workspace.onLayoutReady(() => {
      this.queueJournalIntegration();
      this.queueImageOrganization();
      this.checkConflictCopies().catch(() => {});
      if (this.settings.openOnStartup) this.activate().catch(report);
    });
  }

  async checkConflictCopies() {
    const safety = typeof __safety !== 'undefined' ? __safety : null;
    if (!safety?.warnConflictCopies) return [];
    this._warnedConflicts = this._warnedConflicts || new Set();
    const pluginDir = this.manifest?.dir || (this.app.vault.configDir + '/plugins/dr-shi-life');
    return safety.warnConflictCopies(this.app, {
      pluginDir,
      notify: (m, t) => new Notice(m, t),
      seenSet: this._warnedConflicts
    });
  }

  queueImageOrganization(delay = 35000) {
    if (!this.settings?.physicalAlbums || this.imageDisposed || this.imageOrganizing) return;
    clearTimeout(this.imageOrganizationTimer);
    this.imageOrganizationTimer = setTimeout(() => {
      const busy = this.app.workspace.getLeavesOfType(VIEW).some(l => (['todo', 'timeline', 'matrix'].includes(l.view?.route) || Boolean(todoScopeForRoute(l.view?.route)) || (l.view?.route === 'handbook' && l.view?.handbookView !== 'list') || (l.view?.route === 'ideas' && l.view?.ideasView !== 'list')) && Date.now() - (l.view?.lastInteraction || 0) < 60000);
      if (busy) return this.queueImageOrganization(60000);
      this.organizeImages(false).catch(report);
    }, delay);
  }

  saveImageProgress() {
    if (this.imageProgressSave) return this.imageProgressSave;
    this.imageProgressSave = this.saveState().catch(report).finally(() => { this.imageProgressSave = null; });
    return this.imageProgressSave;
  }

  paintImageOrganization() {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW)) leaf.view?.updateImageOrganizationStatus?.();
  }

  async organizeImages(explicit = false) {
    if (this.imageOrganizing) return this.imageOrganizing;
    if (!explicit && !this.settings.physicalAlbums) return;
    clearTimeout(this.imageOrganizationTimer);
    const previous = this.settings.imageOrganizeStatus || {};
    this.imageOrganizing = (async () => {
      if (explicit) { this.settings.physicalAlbums = true; await this.saveState(); }
      const start = Date.now();
      this.settings.imageOrganizeStatus = { phase: 'scanning', done: 0, total: 0, updated: new Date().toISOString(), lastMovedCount: previous.lastMovedCount, lastMovedAt: previous.lastMovedAt };
      this.paintImageOrganization();
      try {
        const config = JSON.parse(await this.app.vault.adapter.read(this.app.vault.configDir + '/app.json'));
        if (config.alwaysUpdateLinks !== true) throw Error('需要先在 Obsidian 设置中开启“自动更新内部链接”，才能移动图片。');
        await this.organizer.reconcile();
        const scan = await this.scanImages(p => {
          if (this.imageDisposed) return;
          Object.assign(this.settings.imageOrganizeStatus, p, { phase: 'scanning' });
          this.paintImageOrganization();
        });
        if (this.imageDisposed) throw Error('应用正在重新加载，尚未开始的移动已取消。');
        for (const dir of ['相册', '相册/待核对']) {
          if (!this.app.vault.getAbstractFileByPath(dir)) {
            try { await this.app.vault.createFolder(dir); }
            catch (err) { if (!this.app.vault.getAbstractFileByPath(dir)) throw err; }
          }
        }
        let lastSave = 0;
        const result = await this.organizer.organize(scan, {
          includeRecent: explicit,
          shouldStop: () => this.imageDisposed,
          onprogress: p => {
            Object.assign(this.settings.imageOrganizeStatus, p, { phase: 'moving', updated: new Date().toISOString() });
            if (Date.now() - lastSave > 10000 || p.done === p.total) { lastSave = Date.now(); this.saveImageProgress(); }
            this.paintImageOrganization();
          }
        });
        const warnings = result.moved.filter(item => item.warning).map(item => ({ path: item.to, message: '图片已移动，但链接更新返回异常，请核对引用。' }));
        this.settings.imageOrganizeStatus = {
          phase: result.errors.length || warnings.length ? 'partial' : 'complete',
          warnings, warningCount: warnings.length,
          done: result.moved.length + result.skipped.length + result.errors.length,
          total: result.moved.length + result.skipped.length + result.errors.length,
          movedCount: result.moved.length, errorCount: result.errors.length,
          errors: capList(result.errors), skipped: capList(result.skipped), skippedTotal: result.skipped.length,
          elapsedMs: Date.now() - start, updated: new Date().toISOString(),
          lastMovedCount: result.moved.length || previous.lastMovedCount,
          lastMovedAt: result.moved.length ? new Date().toISOString() : previous.lastMovedAt
        };
        await this.saveState();
        if (explicit || result.moved.length || result.errors.length) new Notice('图片整理：已移动 ' + result.moved.length + ' 张' + (result.errors.length ? '，' + result.errors.length + ' 项待处理' : ''));
        return result;
      } catch (err) {
        this.settings.imageOrganizeStatus = { phase: 'failed', message: err.message, updated: new Date().toISOString(), lastMovedCount: previous.lastMovedCount, lastMovedAt: previous.lastMovedAt };
        await this.saveState();
        throw err;
      }
    })();
    try { return await this.imageOrganizing; }
    finally {
      this.imageOrganizing = null;
      this.paintImageOrganization();
      for (const leaf of this.app.workspace.getLeavesOfType(VIEW)) if (leaf.view?.route === 'album') leaf.view.scheduleRefresh(['snap']);
    }
  }

  async scanImages(listener) {
    this.imageListeners = this.imageListeners || new Set();
    if (listener) this.imageListeners.add(listener);
    if (!this.imageScanPromise) {
      let lastSaved = 0;
      this.imageScanPromise = this.images.scan({
        onscan: p => {
          if (this.imageDisposed) return;
          this.imageScanProgress = p;
          for (const fn of this.imageListeners) { try { fn(p); } catch {} }
          if (Date.now() - lastSaved > 10000 || p.done === p.total) {
            lastSaved = Date.now();
            this.settings.imageScanStatus = { phase: 'checking', ...p, updated: new Date().toISOString() };
            this.saveImageProgress();
          }
        }
      }).then(result => {
        if (this.imageDisposed) return result;
        this.settings.imageScanStatus = { phase: result.complete ? 'complete' : 'partial', done: result.scanned, total: result.total, images: result.images.length, errors: capList(result.errors), errorTotal: result.errors.length, updated: new Date().toISOString() };
        this.saveState().catch(report);
        return result;
      }).catch(err => {
        if (this.imageDisposed) throw err;
        this.settings.imageScanStatus = { phase: 'failed', message: err.message, updated: new Date().toISOString() };
        this.saveState().catch(report);
        throw err;
      }).finally(() => { this.imageScanPromise = null; });
    }
    if (listener && this.imageScanProgress) listener(this.imageScanProgress);
    try { return await this.imageScanPromise; }
    finally { if (listener) this.imageListeners.delete(listener); }
  }

  async activateDay(date) {
    if (!validDay(date)) throw Error('无效日期。');
    await this.activate('day', { dayDate: date });
  }

  installJournalIntegration() {
    this.registerEvent(this.app.workspace.on('layout-change', () => this.queueJournalIntegration()));
    this.registerEvent(this.app.workspace.on('file-open', () => this.queueJournalIntegration()));
    this.registerEvent(this.app.workspace.on('calendar:open', () => this.queueJournalIntegration()));
    for (const event of ['create', 'modify', 'delete', 'rename']) {
      this.registerEvent(this.app.vault.on(event, (file, oldPath) => {
        this.todos?.invalidate?.(file?.path);
        this.ideas?.invalidate?.(file?.path);
        this.journals.invalidate(file?.path);
        this.images.invalidate(file?.path);
        if (oldPath) {
          this.todos?.invalidate?.(oldPath);
          this.ideas?.invalidate?.(oldPath);
          this.images.invalidate(oldPath);
          this.journals.invalidate(oldPath);
        }
        if (event === 'rename' && this.todos?.syncExternalRename) {
          this.todos.syncExternalRename(file, oldPath).then(changed => {
            if (changed) for (const leaf of this.app.workspace.getLeavesOfType(VIEW)) leaf.view?.scheduleRefresh?.(['todos', 'todoNotes']);
          }).catch(report);
        }
        const changed = file?.path || oldPath || '', ownTodo = /^(?:待办|SnC\/待办)\//.test(changed);
        if (!ownTodo && /\.(?:md|canvas|base|html?|css|png|jpe?g|gif|webp|svg|bmp|tiff?|avif|heic)$/i.test(changed)) this.queueImageOrganization();
        this.queueJournalIntegration();
      }));
    }
  }

  queueJournalIntegration() {
    clearTimeout(this.journalIntegrationTimer);
    this.journalIntegrationTimer = setTimeout(() => { this.bindCalendar(); this.refreshDiaryBridges(); }, 100);
  }

  bindCalendar() {
    const leaves = this.app.workspace.getLeavesOfType('calendar');
    const live = new Set(leaves.map(l => l.view));
    for (const view of this.calendarBindings.keys()) if (!live.has(view)) this.calendarBindings.delete(view);
    for (const leaf of leaves) {
      const view = leaf.view, cal = view.calendar;
      if (!cal?.$set || typeof view.openOrCreateDailyNote !== 'function') continue;
      const existing = this.calendarBindings.get(view);
      if (existing?.calendar === cal) {
        if (!this.settings.calendarDayOverview) { cal.$set({ onClickDay: existing.original }); this.calendarBindings.delete(view); }
        continue;
      }
      if (!this.settings.calendarDayOverview) continue;
      const original = view.openOrCreateDailyNote;
      const handler = (date, inNewSplit) => {
        if (inNewSplit) return original.call(view, date, inNewSplit);
        const day = date?.format?.('YYYY-MM-DD');
        if (validDay(day)) this.activateDay(day).catch(report);
        else original.call(view, date, inNewSplit);
      };
      cal.$set({ onClickDay: handler });
      this.calendarBindings.set(view, { calendar: cal, original });
    }
  }

  refreshDiaryBridges() {
    const leaves = this.app.workspace.getLeavesOfType('markdown');
    const live = new Set(leaves.map(l => l.view));
    for (const [view, node] of this.diaryBridges) {
      if (!live.has(view)) { node.remove(); this.diaryBridges.delete(view); }
    }
    for (const leaf of leaves) {
      const view = leaf.view, file = view.file;
      const date = file?.path.startsWith('日志/') ? journalDateFromFile(file) : null;
      let node = this.diaryBridges.get(view);
      if (!date) { if (node) { node.remove(); this.diaryBridges.delete(view); } continue; }
      if (node?.dataset.path === file.path && node.isConnected) continue;
      if (node) node.remove();
      node = el(view.contentEl, 'div', 'life-journal-bridge');
      node.dataset.path = file.path;
      node.setAttribute('aria-label', '同一天的日记快捷入口');
      el(node, 'span', '', date);
      btn(node, '当天三类记录', () => this.activateDay(date), 'life-btn is-quiet is-small', 'calendar-days');
      btn(node, '读博日记', () => this.activate('phd'), 'life-btn is-quiet is-small', 'graduation-cap');
      btn(node, '恋爱日记', () => this.activate('love'), 'life-btn is-quiet is-small', 'heart');
      view.contentEl.prepend(node);
      this.diaryBridges.set(view, node);
    }
  }

  runCommand(id) {
    const command = this.app.commands?.commands?.[id];
    if (!command) return false;
    return this.app.commands.executeCommandById(id);
  }

  getDraft(key) { return this.settings.drafts[key]; }

  scheduleSaveState(delay = 250) {
    clearTimeout(this.draftTimer);
    this.draftTimer = setTimeout(() => this.saveState().catch(report), delay);
    this.draftTimer?.unref?.();
  }

  setDraft(key, value) {
    if (value === null || value === '') delete this.settings.drafts[key];
    else this.settings.drafts[key] = value;
    this.scheduleSaveState(300);
  }

  saveState() {
    clearTimeout(this.draftTimer);
    this.saveQueue = (this.saveQueue || Promise.resolve()).catch(() => {}).then(async () => {
      const safety = typeof __safety !== 'undefined' ? __safety : null;
      if (safety?.safeSavePluginData) {
        return safety.safeSavePluginData({
          plugin: this,
          data: this.settings,
          notify: (m, t) => new Notice(m, t),
          rawSave: d => this.saveData(d)
        });
      }
      return this.saveData(this.settings);
    });
    return this.saveQueue;
  }

  async activate(route = 'home', extraState = {}) {
    if (this.opening) return this.opening;
    this.opening = (async () => {
      let leaf = this.app.workspace.getLeavesOfType(VIEW)[0];
      const state = { ...extraState, route };
      if (!leaf) {
        leaf = this.app.workspace.getLeaf('tab');
        await leaf.setViewState({ type: VIEW, active: true, state });
      }
      await this.app.workspace.revealLeaf(leaf);
      if (leaf.view instanceof LifeView && leaf.view.snapshot) leaf.view.navigate(route, extraState);
    })();
    try { await this.opening; }
    finally { this.opening = null; }
  }

  installLocalHtmlLinks() {
    if (typeof this.registerMarkdownPostProcessor === 'function') {
      this.registerMarkdownPostProcessor((element, ctx) => {
        const sourcePath = ctx?.sourcePath || '';
        const links = element?.querySelectorAll?.('a[href], a[data-href]') || [];
        for (const a of links) {
          const raw = a.getAttribute('data-href') || a.getAttribute('href') || '';
          if (!parseLocalHtmlLink(raw, sourcePath)) continue;
          if (sourcePath) a.dataset.drShiSourcePath = sourcePath;
          resolveExistingLocalHtml(this.app, raw, sourcePath).then(hit => {
            if (!hit) return;
            a.classList?.remove?.('is-unresolved');
            a.dataset.drShiLocalHtml = hit.path;
            if (hit.suffix) a.dataset.drShiLocalHtmlSuffix = hit.suffix;
            if (!a.getAttribute('title')) a.setAttribute('title', hit.path);
          }).catch(() => {});
        }
      });
    }

    if (typeof this.registerDomEvent === 'function' && typeof document !== 'undefined') {
      this.registerDomEvent(document, 'click', evt => {
        if (typeof evt.button === 'number' && evt.button !== 0) return;
        const a = evt.target?.closest?.('a[href], a[data-href]');
        if (!a) return;
        if (a.dataset?.drShiLocalHtml) {
          evt.preventDefault();
          evt.stopPropagation();
          evt.stopImmediatePropagation?.();
          openLocalHtmlInBrowser(this.app, a.dataset.drShiLocalHtml, a.dataset.drShiLocalHtmlSuffix || '').catch(report);
          return;
        }
        const inMarkdown = a.classList?.contains?.('internal-link') || Boolean(a.closest?.('.markdown-rendered, .markdown-preview-view'));
        if (!inMarkdown) return;
        const raw = a.getAttribute('data-href') || a.getAttribute('href') || '';
        const sourcePath = a.dataset?.drShiSourcePath || this.app.workspace?.getActiveFile?.()?.path || '';
        if (!parseLocalHtmlLink(raw, sourcePath)) return;
        evt.preventDefault();
        evt.stopPropagation();
        evt.stopImmediatePropagation?.();
        resolveExistingLocalHtml(this.app, raw, sourcePath).then(hit => {
          if (hit) return openLocalHtmlInBrowser(this.app, hit.path, hit.suffix);
          if (typeof Notice === 'function') new Notice('找不到本地 HTML 文件：' + raw);
        }).catch(report);
      }, true);
    }

    const ws = this.app?.workspace;
    if (ws && typeof ws.openLinkText === 'function' && !this._origOpenLinkText) {
      const orig = ws.openLinkText;
      const plugin = this;
      const wrapped = function (linktext, sourcePath, newLeaf, openViewState) {
        if (typeof linktext === 'string' && parseLocalHtmlLink(linktext, sourcePath || '')) {
          return resolveExistingLocalHtml(plugin.app, linktext, sourcePath || '').then(hit => {
            if (hit) return openLocalHtmlInBrowser(plugin.app, hit.path, hit.suffix);
            return orig.call(this, linktext, sourcePath, newLeaf, openViewState);
          });
        }
        return orig.call(this, linktext, sourcePath, newLeaf, openViewState);
      };
      this._origOpenLinkText = orig;
      this._wrappedOpenLinkText = wrapped;
      ws.openLinkText = wrapped;
    }
  }

  onunload() {
    this.imageDisposed = true;
    clearTimeout(this.imageOrganizationTimer);
    clearTimeout(this.journalIntegrationTimer);
    if (this._origOpenLinkText && this.app?.workspace?.openLinkText === this._wrappedOpenLinkText) {
      this.app.workspace.openLinkText = this._origOpenLinkText;
    }
    this._origOpenLinkText = null;
    this._wrappedOpenLinkText = null;
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW)) leaf.view?.flushVaultMapSaves?.();
    this.inlineMindmapFoldStore?.flush?.();
    for (const [view, b] of this.calendarBindings || []) {
      try { if (view.calendar === b.calendar) b.calendar.$set({ onClickDay: b.original }); } catch {}
    }
    for (const node of this.diaryBridges?.values() || []) node.remove();
    this.todos?.invalidate?.();
    this.ideas?.invalidate?.();
    this.journals?.invalidate();
    this.images?.invalidate();
    clearTimeout(this.draftTimer);
    this.saveState().catch(report);
    this.app.workspace.detachLeavesOfType(VIEW);
  }
};
