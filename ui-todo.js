'use strict';

const TODO_SCOPES = {
  snc: {
    scope: 'snc',
    route: 'todo-snc',
    title: 'SnC',
    boardTitle: 'SnC 待办',
    icon: 'microscope',
    subtitle: '丹扬组轮转待办',
    defaultCategory: 'SnC/课题与任务',
    fallbackDomainId: 'research',
    palette: ['#8ccfb0', '#79c6c9', '#8ab6e8', '#b7a3e0', '#e6c26e', '#f5a46c'],
    cardPalette: ['#8ccfb0', '#79c6c9', '#8ab6e8', '#b7a3e0', '#e6c26e'],
    linkSourcePath: 'SnC/SnC.md',
    matchCategory: cat => String(cat || '').startsWith('SnC/'),
    stripPrefix: /^SnC\//,
    matchTodo: t => Boolean(t && (String(t.category || '').startsWith('SnC/') || String(t.path || '').startsWith('SnC/待办/')))
  },
  blux: {
    scope: 'blux',
    route: 'todo-blux',
    title: 'Blux',
    boardTitle: 'Blux 待办',
    icon: 'box',
    subtitle: '公司与项目待办',
    defaultCategory: 'Blux',
    fallbackDomainId: 'blux',
    showBluxCloud: true,
    palette: ['#f09a97', '#f5a46c', '#8ab6e8', '#b7a3e0', '#8ccfb0', '#e6c26e'],
    cardPalette: ['#f09a97', '#f5a46c', '#8ab6e8', '#b7a3e0', '#8ccfb0'],
    matchCategory: cat => String(cat || '').startsWith('Blux'),
    stripPrefix: /^(?:BluxOb|Blux)\//,
    exactLabels: { Blux: 'Blux 通用' },
    matchTodo: t => Boolean(t && (t.domain === 'blux' || String(t.category || '').startsWith('Blux') || t.external === 'bluxob' || isBluxPath?.(t.path)))
  },
  yelab: {
    scope: 'yelab',
    route: 'todo-yelab',
    title: 'YeLab',
    boardTitle: 'YeLab 待办',
    icon: 'brain',
    subtitle: '叶组轮转待办',
    defaultCategory: 'PhD-轮转-1-Ye',
    fallbackDomainId: 'yelab',
    palette: ['#6ec39a', '#8ccfb0', '#79c6c9', '#8ab6e8', '#b7a3e0', '#e6c26e'],
    cardPalette: ['#6ec39a', '#8ccfb0', '#79c6c9', '#8ab6e8', '#b7a3e0'],
    matchCategory: cat => /^(?:PhD-轮转-1-Ye|YeLab)(?:\/|$)/.test(String(cat || '')),
    stripPrefix: /^(?:PhD-轮转-1-Ye|YeLab)\//,
    matchTodo: (t, dom) => Boolean(t && ((dom && dom.id !== 'research' && t.domain === dom.id) || /^(?:PhD-轮转-1-Ye|YeLab)(?:\/|$)/.test(String(t.category || '')) || /^待办\/(?:PhD-轮转-1-Ye|YeLab)\//.test(String(t.path || ''))))
  },
  zenglab: {
    scope: 'zenglab',
    route: 'todo-zenglab',
    title: 'ZengLab',
    boardTitle: 'ZengLab 待办',
    icon: 'flask-conical',
    subtitle: '曾组轮转待办',
    defaultCategory: 'PhD-轮转-3-Zeng',
    fallbackDomainId: 'zenglab',
    palette: ['#8ab6e8', '#b7a3e0', '#79c6c9', '#8ccfb0', '#e6c26e', '#f5a46c'],
    cardPalette: ['#8ab6e8', '#b7a3e0', '#79c6c9', '#8ccfb0', '#e6c26e'],
    matchCategory: cat => /^(?:PhD-轮转-3-Zeng|ZengLab)(?:\/|$)/.test(String(cat || '')),
    stripPrefix: /^(?:PhD-轮转-3-Zeng|ZengLab)\//,
    matchTodo: (t, dom) => Boolean(t && ((dom && dom.id !== 'research' && t.domain === dom.id) || /^(?:PhD-轮转-3-Zeng|ZengLab)(?:\/|$)/.test(String(t.category || '')) || /^待办\/(?:PhD-轮转-3-Zeng|ZengLab)\//.test(String(t.path || ''))))
  }
};
const TODO_SCOPE_LIST = Object.values(TODO_SCOPES);
const DONE_SCOPES = ['all', ...Object.keys(TODO_SCOPES)];
function todoScopeForRoute(route) {
  return TODO_SCOPE_LIST.find(s => s.route === route) || null;
}

const __todoViewMethods = {
  todoCard(parent, t, compact = false) {
    const scope = this.currentDoneScope();
    const doneCls = this.doneToneClass(t, scope);
    const card = el(parent, 'article', 'jv-card ' + (compact ? 'is-mindmap ' : '') + 'is-' + t.status + (doneCls ? ' ' + doneCls : '') + ' ' + dueTone(t.due));
    card.tabIndex = -1;
    if (!compact) card.setAttribute('aria-label', t.title);
    card.dataset.todoPath = t.path;
    const open = () => new TodoDetailModal(this, t).open();
    card.addEventListener('click', e => { if (!this.draggedTodo && !e.target.closest('button')) open(); });
    card.addEventListener('mouseenter', () => { this._hoveredTodoEl = card; });
    card.addEventListener('mouseleave', () => {
      if (this._hoveredTodoEl === card) this._hoveredTodoEl = null;
      if (this.pendingHideKeys?.has(t.path)) this.flushPendingHides({forceKey: t.path});
    });
    card.addEventListener('blur', () => {
      if (!compact && this.pendingHideKeys?.has(t.path)) this.flushPendingHides({forceKey: t.path});
    });
    card.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'e' || e.key === 'E')) {
        e.__drShiMapHandled = true;
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation?.();
        this.toggleDoneHidden({todo: t, element: card, scope});
        return;
      }
      if (e.key === 'Enter' && e.target === card) open();
    });
    if (compact) {
      card.dataset.kind = 'task';
      const row = el(card, 'div', 'jv-card-row'), heading = el(row, 'h3', 'jv-card-title');
      btn(heading, t.title, open, 'jv-card-open');
      this.appendTodoCanvasButton(row, t);
      if (t.due) el(row, 'span', 'jv-card-due', dueLabel(t.due));
      btn(row, '', open, 'jv-card-detail', 'panel-right-open').setAttribute('aria-label', '打开详情：' + t.title);
      if (isOpen(t)) {
        const done = btn(row, '', async () => { done.disabled = true; try { await this.changeTodoStatus(t, 'done'); } catch (e) { done.disabled = false; report(e); } }, 'jv-check', 'check');
        done.setAttribute('aria-label', '完成：' + t.title);
        done.title = '标为完成';
      } else if (t.status === 'done') {
        const reopen = btn(row, '', async () => { reopen.disabled = true; try { await this.changeTodoStatus(t, 'todo'); } catch (e) { reopen.disabled = false; report(e); } }, 'jv-check is-checked', 'check');
        reopen.setAttribute('aria-label', '取消完成：' + t.title);
        reopen.title = '恢复为未完成';
      }
      this.mapNoteChildren(card, row, 'task', t.path, 'jv-node-children');
      return card;
    }
    const top = el(card, 'div', 'jv-card-top');
    el(top, 'span', 'jv-card-cat', t.category.split('/').pop());
    if (t.due) el(top, 'span', 'jv-card-due', dueLabel(t.due));
    const heading = el(card, 'h3', 'jv-card-title');
    btn(heading, t.title, open, 'jv-card-open');
    if (t.summary) {
      const summary = plainTitle(String(t.summary)).replace(/\s+/g, ' ').trim();
      el(card, 'p', 'jv-card-sum', summary.length > 120 ? summary.slice(0, 119) + '…' : summary);
    }
    const timing = timeBar(t), time = el(card, 'div', 'jv-card-time ' + timing.kind);
    const timeHead = el(time, 'div', 'jv-card-time-head');
    el(timeHead, 'span', 'jv-card-time-label', timing.label);
    if (timing.detail) el(timeHead, 'span', 'jv-card-time-detail', timing.detail);
    const track = el(time, 'div', 'jv-time-track');
    track.setAttribute('role', 'progressbar');
    track.setAttribute('aria-label', t.title + '：' + timing.label);
    if (timing.percent === null) {
      track.classList.add('is-undated');
      track.setAttribute('aria-valuetext', '未定');
    } else {
      track.setAttribute('aria-valuemin', '0');
      track.setAttribute('aria-valuemax', '100');
      track.setAttribute('aria-valuenow', String(timing.percent));
      const fill = el(track, 'span', '');
      fill.style.width = timing.percent + '%';
    }
    const foot = el(card, 'div', 'jv-card-foot');
    el(foot, 'span', 'jv-pill is-' + t.status, STATUS_LABEL[t.status]);
    if (t.code) el(foot, 'span', 'jv-card-code', t.code);
    this.appendTodoCanvasButton(foot, t);
    if (isOpen(t)) {
      const done = btn(foot, '', async () => { done.disabled = true; try { await this.changeTodoStatus(t, 'done'); } catch (e) { done.disabled = false; report(e); } }, 'jv-check', 'check');
      done.setAttribute('aria-label', '完成：' + t.title);
      done.title = '标为完成';
    }
    return card;
  },

  appendTodoCanvasButton(parent, t) {
    if (!t?.canvas) return null;
    const canvasBtn = btn(parent, '', e => {
      e?.stopPropagation?.();
      this.openTodoCanvas(t, { split: Boolean(e?.ctrlKey || e?.metaKey || e?.altKey) }).catch(report);
    }, 'jv-card-canvas', 'pen-tool');
    canvasBtn.setAttribute('aria-label', '打开思考画布：' + t.title);
    canvasBtn.title = '思考画布：' + t.canvas;
    return canvasBtn;
  },

  openTimelineTodo(event, todo) {
    if (event?.target?.closest?.('.jv-canvas-dot')) {
      event.preventDefault();
      event.stopPropagation();
      this.openTodoCanvas(todo, { split: event.ctrlKey || event.metaKey || event.altKey }).catch(report);
      return;
    }
    new TodoDetailModal(this, todo).open();
  },

  addTimelineCanvasBadge(item, todo) {
    if (!todo?.canvas) return;
    const badge = el(item, 'span', 'jv-canvas-dot');
    badge.title = '打开思考画布：' + todo.canvas;
    badge.setAttribute('aria-label', '打开思考画布：' + todo.title);
    icon(badge, 'pen-tool');
  },

  openBluxTask(t) {
    if (!t?.href) return;
    try { const shell = require('electron')?.shell; if (shell?.openExternal) { Promise.resolve(shell.openExternal(t.href)).catch(report); return; } } catch {}
    window.open(t.href, '_blank');
  },

  async openBluxBoard() {
    if (!this.app.internalPlugins?.getEnabledPluginById?.('webviewer')) throw new Error('请先在 Obsidian「设置 → 核心插件」启用「网页浏览器」，再打开 Blux 云看板。');
    const url = this.plugin.private?.bluxBoardUrl;
    if (!url) throw new Error('还没设置 Blux 云看板地址：在插件目录的 private.json 里填 bluxBoardUrl。');
    const existing = this.app.workspace.getLeavesOfType('webviewer').find(leaf => leaf.view?.getState?.().url === url);
    const leaf = existing || this.app.workspace.getLeaf('tab');
    if (!existing) await leaf.setViewState({type: 'webviewer', active: true, state: {url, title: 'Blux 云看板', navigate: true}});
    await this.app.workspace.revealLeaf(leaf);
  },

  ensureDoneRetention() {
    const s = this.plugin.settings || (this.plugin.settings = {});
    if (!s.doneRetention || typeof s.doneRetention !== 'object') s.doneRetention = {scopes: {}, doneAt: {}};
    const ret = s.doneRetention;
    if (!ret.scopes || typeof ret.scopes !== 'object') ret.scopes = {};
    if (!ret.doneAt || typeof ret.doneAt !== 'object') ret.doneAt = {};
    for (const key of DONE_SCOPES) {
      const cur = ret.scopes[key];
      const norm = {mode: 'days', days: 7, cutoff: '', resetAt: 0, hidden: []};
      if (cur && typeof cur === 'object') {
        if (['all', 'days', 'manual', 'cutoff', 'none'].includes(cur.mode)) norm.mode = cur.mode;
        if (Number.isFinite(Number(cur.days)) && Number(cur.days) >= 1) norm.days = Math.min(365, Math.round(Number(cur.days)));
        if (typeof cur.cutoff === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(cur.cutoff)) norm.cutoff = cur.cutoff;
        if (Number.isFinite(Number(cur.resetAt)) && Number(cur.resetAt) > 0) norm.resetAt = Number(cur.resetAt);
        if (Array.isArray(cur.hidden)) norm.hidden = [...new Set(cur.hidden.filter(v => typeof v === 'string' && v))];
      }
      ret.scopes[key] = norm;
    }
    return ret;
  },
  currentDoneScope() { return todoScopeForRoute(this.route)?.scope || 'all'; },
  doneRule(scope = this.currentDoneScope()) { return this.ensureDoneRetention().scopes[scope] || this.ensureDoneRetention().scopes.all; },
  serializeDoneRetention() {
    const ret = this.ensureDoneRetention(), scopes = {}, doneAt = {};
    for (const key of DONE_SCOPES) {
      const cur = ret.scopes[key]; if (!cur) continue;
      const isDefault = cur.mode === 'days' && cur.days === 7 && !cur.cutoff && !cur.resetAt && (!cur.hidden || !cur.hidden.length);
      if (!isDefault) scopes[key] = {mode: cur.mode, days: cur.days, cutoff: cur.cutoff || '', resetAt: cur.resetAt || 0, hidden: [...(cur.hidden || [])]};
    }
    for (const [k, v] of Object.entries(ret.doneAt || {})) if (typeof k === 'string' && k && typeof v === 'number' && Number.isFinite(v) && v > 0) doneAt[k] = Math.floor(v);
    return {scopes, doneAt};
  },
  applyVaultDoneRetention(raw) {
    const s = this.plugin.settings || (this.plugin.settings = {});
    const scopes = {};
    for (const [k, v] of Object.entries(raw?.scopes || {})) if (v && typeof v === 'object') scopes[k] = {...v, hidden: Array.isArray(v.hidden) ? [...v.hidden] : []};
    const doneAt = {};
    for (const [k, v] of Object.entries(raw?.doneAt || {})) if (typeof v === 'number' && Number.isFinite(v) && v > 0) doneAt[k] = v;
    s.doneRetention = {scopes, doneAt};
    this.ensureDoneRetention();
  },
  persistDoneRetention() {
    if (this.plugin?.todos) this.mapMeta().doneRetention = this.serializeDoneRetention();
    this.scheduleVaultMapSave('todo');
  },
  doneTimestampOf(todo) {
    const recorded = this.ensureDoneRetention().doneAt?.[todo.path];
    if (typeof recorded === 'number' && Number.isFinite(recorded) && recorded > 0) return recorded;
    const day = todo.updated || todo.created || '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return 0;
    const [y, m, d] = day.split('-').map(Number);
    return new Date(y, m - 1, d, 12, 0, 0).getTime();
  },
  doneDayOf(todo) {
    const recorded = this.ensureDoneRetention().doneAt?.[todo.path];
    if (typeof recorded === 'number' && Number.isFinite(recorded) && recorded > 0) {
      const dt = new Date(recorded);
      return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    }
    const day = todo.updated || todo.created || '';
    return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : '';
  },
  doneItemKey(item) {
    if (!item) return '';
    if (typeof item === 'string') return item;
    return item.path ? item.path : (item.id ? 'note:' + item.id : '');
  },
  isDoneHidden(itemOrKey, scope = this.currentDoneScope()) {
    const key = this.doneItemKey(itemOrKey);
    if (!key) return false;
    const rule = this.doneRule(scope);
    return Array.isArray(rule.hidden) && rule.hidden.includes(key);
  },
  doneVisualState(item, scope = this.currentDoneScope()) {
    if (!item) return 'open';
    const isTask = typeof item.path === 'string' && item.path.length > 0;
    const isDone = isTask ? item.status === 'done' : Boolean(item.done);
    if (!isDone) return 'open';
    const key = isTask ? item.path : 'note:' + item.id;
    const rule = this.doneRule(scope);
    if (Array.isArray(rule.hidden) && rule.hidden.includes(key)) return 'hidden';
    const ms = isTask ? this.doneTimestampOf(item) : (this.ensureDoneRetention().doneAt?.[key] || 0);
    if (rule.resetAt > 0 && (!ms || ms <= rule.resetAt)) return 'prior';
    return 'week';
  },
  doneToneClass(item, scope = this.currentDoneScope()) {
    const state = this.doneVisualState(item, scope);
    if (state === 'week') return 'is-done-week';
    if (state === 'prior') return 'is-done-prior';
    if (state === 'hidden') {
      const key = this.doneItemKey(item);
      return this.pendingHideKeys?.has(key) ? 'is-hide-pending' : 'is-done-hidden';
    }
    return '';
  },
  isRetainedDone(todo, scope = this.currentDoneScope()) {
    if (!todo || todo.status !== 'done') return false;
    if (this.isDoneHidden(todo.path, scope)) {
      return Boolean(this.pendingHideKeys?.has(todo.path) || this.showHiddenDone);
    }
    return true;
  },
  isRetainedDoneNote(note, scope = this.currentDoneScope()) {
    if (!note || !note.done) return false;
    const key = 'note:' + note.id;
    if (this.isDoneHidden(key, scope)) {
      return Boolean(this.pendingHideKeys?.has(key) || this.showHiddenDone);
    }
    return true;
  },
  isVisibleMapNote(note, scope = this.currentDoneScope()) {
    if (!note) return false;
    if (this.taskFilter === 'open') return !note.done || this.isRetainedDoneNote(note, scope);
    return true;
  },
  applyDoneClassesToElement(element, item, scope = this.currentDoneScope()) {
    if (!element) return;
    element.classList.remove('is-done-week', 'is-done-prior', 'is-hide-pending', 'is-done-hidden');
    const cls = this.doneToneClass(item, scope);
    if (cls) element.classList.add(cls);
  },
  refreshDoneControlsInPlace(scope = this.currentDoneScope()) {
    const slot = this.contentEl?.querySelector?.('.jv-done-slot');
    if (!slot) return;
    const list = this.mapVisible || this.filteredTodos();
    const weekTasks = list.filter(t => this.doneVisualState(t, scope) === 'week').length;
    const weekNotes = this.countWeekDoneNotes(scope);
    this.renderDoneRetentionControls(slot, scope, weekTasks + weekNotes);
  },
  toggleDoneHidden({todo = null, note = null, element = null, scope = this.currentDoneScope(), immediate = false} = {}) {
    const item = todo || note;
    if (!item) return false;
    const isTask = Boolean(todo);
    const isDone = isTask ? todo.status === 'done' : Boolean(note.done);
    if (!isDone) {
      new Notice('只有已勾选完成的待办才能切换隐藏（Ctrl+E）');
      return false;
    }
    const key = isTask ? todo.path : 'note:' + note.id;
    const rule = this.doneRule(scope);
    this.pendingHideKeys = this.pendingHideKeys || new Set();
    const wasHidden = rule.hidden.includes(key);
    if (wasHidden) {
      rule.hidden = rule.hidden.filter(p => p !== key);
      this.pendingHideKeys.delete(key);
      this.persistDoneRetention();
      if (element && element.isConnected) {
        this.applyDoneClassesToElement(element, item, scope);
        this.refreshDoneControlsInPlace(scope);
      } else {
        this.render();
      }
      return true;
    }
    rule.hidden.push(key);
    this.persistDoneRetention();
    if (immediate) {
      this.pendingHideKeys.delete(key);
      this.render();
      return true;
    }
    if (this.showHiddenDone) {
      this.pendingHideKeys.delete(key);
      if (element && element.isConnected) {
        this.applyDoneClassesToElement(element, item, scope);
        this.refreshDoneControlsInPlace(scope);
      } else {
        this.render();
      }
      return true;
    }
    this.pendingHideKeys.add(key);
    if (element && element.isConnected) {
      this.applyDoneClassesToElement(element, item, scope);
      this.refreshDoneControlsInPlace(scope);
    } else {
      this.render();
    }
    return true;
  },
  flushPendingHides({keepKey = null, forceKey = null} = {}) {
    if (!this.pendingHideKeys?.size) return false;
    let flushed = false;
    if (forceKey) {
      if (this.pendingHideKeys.has(forceKey)) {
        this.pendingHideKeys.delete(forceKey);
        flushed = true;
      }
    } else {
      for (const k of [...this.pendingHideKeys]) {
        if (k !== keepKey) {
          this.pendingHideKeys.delete(k);
          flushed = true;
        }
      }
    }
    if (!flushed) return false;
    const selKey = this.todoSel
      ? (this.todoSel.kind === 'task' ? this.todoSel.key : this.todoSel.kind === 'note' ? 'note:' + this.todoSel.key : null)
      : null;
    if (selKey && !this.pendingHideKeys.has(selKey) && this.isDoneHidden(selKey) && !this.showHiddenDone) {
      this.todoSel = null;
    }
    this.render();
    return true;
  },
  hideDoneCard(todo, scope = this.currentDoneScope(), {immediate = true} = {}) {
    if (!todo?.path) return;
    this.toggleDoneHidden({todo, scope, immediate});
    new Notice(`已隐藏「${todo.title}」（可在顶部「显示已隐藏」中查看或按 Ctrl+E 恢复）`);
  },
  hideDoneNote(note, scope = this.currentDoneScope(), {immediate = true} = {}) {
    if (!note?.id) return;
    this.toggleDoneHidden({note, scope, immediate});
    new Notice(`已隐藏「${note.text}」（可在顶部「显示已隐藏」中查看或按 Ctrl+E 恢复）`);
  },
  countRetainedDoneNotes(scope, roots = null) {
    if (this.taskFilter !== 'open') return 0;
    const allNotes = this.todoNotes || [];
    if (!roots) return allNotes.filter(n => n.done && this.isRetainedDoneNote(n, scope)).length;
    const visibleIds = new Set();
    let count = 0;
    const visit = (kind, key) => {
      for (const n of allNotes) {
        if (n.parent?.kind !== kind || n.parent?.key !== key || visibleIds.has(n.id)) continue;
        if (!this.isVisibleMapNote(n, scope)) continue;
        visibleIds.add(n.id);
        if (n.done) count++;
        visit('note', n.id);
      }
    };
    for (const [kind, key] of roots) visit(kind, key);
    return count;
  },
  countWeekDoneNotes(scope, roots = null) {
    if (this.taskFilter !== 'open') return 0;
    const allNotes = this.todoNotes || [];
    if (!roots) return allNotes.filter(n => this.doneVisualState(n, scope) === 'week').length;
    const visibleIds = new Set();
    let count = 0;
    const visit = (kind, key) => {
      for (const n of allNotes) {
        if (n.parent?.kind !== kind || n.parent?.key !== key || visibleIds.has(n.id)) continue;
        if (!this.isVisibleMapNote(n, scope)) continue;
        visibleIds.add(n.id);
        if (this.doneVisualState(n, scope) === 'week') count++;
        visit('note', n.id);
      }
    };
    for (const [kind, key] of roots) visit(kind, key);
    return count;
  },
  resetReportedDone(scope = this.currentDoneScope()) {
    const rule = this.doneRule(scope);
    rule.mode = 'manual';
    rule.resetAt = Date.now();
    this.persistDoneRetention();
    const scopeName = TODO_SCOPES[scope]?.title || '待办看板';
    new Notice(`${scopeName} 已完成组会汇报，开启新的一周：此前已完成项已变为灰字灰删除线，后续新勾选为黑字黑删除线`);
    this.render();
  },
  restoreHiddenDone(scope = this.currentDoneScope()) {
    const rule = this.doneRule(scope);
    rule.hidden = [];
    this.pendingHideKeys?.clear?.();
    this.showHiddenDone = false;
    this.persistDoneRetention();
    new Notice('已恢复全部手动隐藏的已完成项');
    this.render();
  },
  doneRuleLabel(rule) {
    return rule.hidden?.length ? `已隐藏 ${rule.hidden.length}` : '已完成';
  },
  renderDoneRetentionControls(slot, scope, weekDoneCount) {
    slot.empty();
    if (this.taskFilter !== 'open') return;
    const rule = this.doneRule(scope);
    const wrap = el(slot, 'div', 'jv-done-ctrl');
    const resetLabel = weekDoneCount > 0 ? `已完成组会汇报 · ${weekDoneCount}` : '已完成组会汇报';
    const resetBtn = btn(wrap, resetLabel, () => this.resetReportedDone(scope), 'jv-done-reset' + (weekDoneCount > 0 ? '' : ' is-idle'), 'check-check');
    resetBtn.title = '开启新的一周：此前已完成项从黑字变灰字，之后新勾选的为黑字删除线';

    const hiddenCount = Array.isArray(rule.hidden) ? rule.hidden.length : 0;
    if (hiddenCount > 0 || this.showHiddenDone) {
      const toggleLabel = this.showHiddenDone ? `收起已隐藏（${hiddenCount}）` : `显示已隐藏（${hiddenCount}）`;
      const toggleBtn = btn(wrap, toggleLabel, () => {
        this.showHiddenDone = !this.showHiddenDone;
        this.pendingHideKeys?.clear?.();
        this.render();
      }, 'jv-done-trigger' + (this.showHiddenDone ? ' is-active' : ''), this.showHiddenDone ? 'eye' : 'eye-off');
      toggleBtn.setAttribute('aria-pressed', String(Boolean(this.showHiddenDone)));
      toggleBtn.title = '查看或用 Ctrl+E 取消隐藏';
      if (this.showHiddenDone && hiddenCount > 0) {
        const restoreBtn = btn(wrap, '全部取消隐藏', () => this.restoreHiddenDone(scope), 'jv-done-restore-inline', 'rotate-ccw');
        restoreBtn.title = '取消所有手动隐藏';
      }
    }
  },

  filteredTodos() {
    const q = this.todoQuery.trim().toLowerCase();
    const keepDone = this.route === 'todo' && this.taskFilter === 'open';
    return (this.todos || []).filter(t =>
      (this.todoDomain === 'all' || t.domain === this.todoDomain) &&
      (this.taskFilter === 'open' ? (isOpen(t) || (keepDone && this.isRetainedDone(t, 'all'))) : t.status === this.taskFilter) &&
      (!q || [t.title, t.summary, t.detail, t.category, t.code].join(' ').toLowerCase().includes(q))
    );
  },

  captureTodoPosition(todo) {
    const cols = this.contentEl.querySelector('.jv-columns'), main = this.contentEl.querySelector('.life-main');
    const cards = cols ? [...cols.querySelectorAll('.jv-card')] : [];
    const index = cards.findIndex(card => card.dataset.todoPath === todo.path);
    const next = cards[index + 1] || cards[index - 1];
    if (!cols && !main) return null;
    const cardScrolls = cols ? [...cols.querySelectorAll('.jv-column')].map(column => ({category: column.dataset.category, top: column.querySelector('.jv-cards')?.scrollTop || 0})) : [];
    return {boardLeft: cols?.scrollLeft || 0, boardTop: cols?.scrollTop || 0, mainTop: main?.scrollTop || 0, cardScrolls, focusPath: next?.dataset.todoPath || null};
  },
  restoreTodoPosition(position) {
    if (!position) return;
    const cols = this.contentEl.querySelector('.jv-columns'), main = this.contentEl.querySelector('.life-main');
    if (main) main.scrollTop = position.mainTop;
    if (!cols) return;
    cols.scrollLeft = position.boardLeft; cols.scrollTop = position.boardTop;
    for (const saved of position.cardScrolls || []) {
      const column = [...cols.querySelectorAll('.jv-column')].find(node => node.dataset.category === saved.category);
      const cards = column?.querySelector('.jv-cards');
      if (cards) cards.scrollTop = saved.top;
    }
    const target = [...cols.querySelectorAll('.jv-card')].find(card => card.dataset.todoPath === position.focusPath);
    (target?.querySelector('.jv-card-open') || cols).focus?.({preventScroll: true});
  },
  async changeTodoStatus(todo, status) {
    const position = this.captureTodoPosition(todo);
    this.todoMutating = true; this.ignoredTodoModifyPath = todo.path; clearTimeout(this.todoModifyIgnoreTimer); this.pendingRefresh = false; clearTimeout(this.refreshTimer);
    try {
      await this.plugin.todos.setStatus(todo, status);
      todo.status = status; todo.updated = todayISO();
      const ret = this.ensureDoneRetention();
      if (status === 'done') {
        ret.doneAt[todo.path] = Date.now();
        for (const sc of Object.values(ret.scopes)) sc.hidden = sc.hidden.filter(p => p !== todo.path);
        this.pendingHideKeys?.delete?.(todo.path);
      } else {
        delete ret.doneAt[todo.path];
        for (const sc of Object.values(ret.scopes)) sc.hidden = sc.hidden.filter(p => p !== todo.path);
        this.pendingHideKeys?.delete?.(todo.path);
      }
      this.persistDoneRetention();
      new Notice(`已标为「${STATUS_LABEL[status]}」`);
      const onBoard = this.route === 'todo' || Boolean(todoScopeForRoute(this.route));
      const stayVisible = onBoard && this.taskFilter === 'open' && (isOpen(todo) || this.isRetainedDone(todo, this.currentDoneScope()));
      if (stayVisible) {
        const canvas = this.contentEl.querySelector('.jv-task-tree.is-canvas');
        const card = !canvas && this.route === 'todo' ? [...this.contentEl.querySelectorAll('.jv-card')].find(node => node.dataset.todoPath === todo.path) : null;
        if (card) {
          for (const st of ['todo', 'doing', 'waiting', 'done', 'archived']) card.classList.toggle('is-' + st, st === status);
          this.applyDoneClassesToElement(card, todo, 'all');
          const chk = card.querySelector('.jv-check');
          if (chk) { chk.disabled = false; chk.classList.toggle('is-checked', status === 'done'); }
          const list = this.filteredTodos(), retained = list.filter(t => t.status === 'done').length, openCnt = list.length - retained;
          const weekDone = list.filter(t => this.doneVisualState(t, 'all') === 'week').length + this.countWeekDoneNotes('all');
          const rootCount = this.contentEl.querySelector('.jv-tree-count');
          if (rootCount) rootCount.textContent = retained ? `${openCnt} 待办 · ${retained} 已完成` : `${list.length} 项`;
          const slot = this.contentEl.querySelector('.jv-done-slot');
          if (slot) this.renderDoneRetentionControls(slot, 'all', weekDone);
        } else this.render();
      } else this.removeTodoFromView(todo);
      this.restoreTodoPosition(position);
    } finally {
      this.todoMutating = false; this.pendingRefresh = false;
      this.todoModifyIgnoreTimer = setTimeout(() => { if (this.ignoredTodoModifyPath === todo.path) this.ignoredTodoModifyPath = null; }, 1500);
      this.todoModifyIgnoreTimer?.unref?.();
    }
  },
  async changeTodoDue(todo, due) {
    const position = this.captureTodoPosition(todo);
    this.todoMutating = true; this.ignoredTodoModifyPath = todo.path; clearTimeout(this.todoModifyIgnoreTimer); this.pendingRefresh = false; clearTimeout(this.refreshTimer);
    try { await this.plugin.todos.setDue(todo, due); todo.due = String(due || ''); await this.refresh(['todos']); this.restoreTodoPosition(position); }
    finally {
      this.todoMutating = false; this.pendingRefresh = false;
      this.todoModifyIgnoreTimer = setTimeout(() => { if (this.ignoredTodoModifyPath === todo.path) this.ignoredTodoModifyPath = null; }, 1500);
      this.todoModifyIgnoreTimer?.unref?.();
    }
  },
  async changeTodoTimeline(todo, {window: win = '', stageOrder = ''} = {}) {
    const w = String(win || '').trim(), raw = stageOrder === '' || stageOrder === null || stageOrder === undefined ? '' : String(stageOrder).trim(), ord = raw === '' ? null : Number(raw);
    return this.changeTodoField(todo, () => this.plugin.todos.setTimeline(todo, {window: w, stageOrder: raw}), () => { todo.window = w; todo.stageOrder = ord; });
  },
  async changeTodoField(todo, write, apply) {
    const position = this.captureTodoPosition(todo);
    this.todoMutating = true; this.ignoredTodoModifyPath = todo.path; clearTimeout(this.todoModifyIgnoreTimer); this.pendingRefresh = false; clearTimeout(this.refreshTimer);
    try { await write(); apply(); this.render(); this.restoreTodoPosition(position); }
    finally {
      this.todoMutating = false; this.pendingRefresh = false;
      this.todoModifyIgnoreTimer = setTimeout(() => { if (this.ignoredTodoModifyPath === todo.path) this.ignoredTodoModifyPath = null; }, 1500);
      this.todoModifyIgnoreTimer?.unref?.();
    }
  },
  async changeTodoBucket(todo, bucket) {
    await this.changeTodoField(todo, () => this.plugin.todos.setBucket(todo, bucket), () => { todo.bucket = bucket; });
    new Notice(`已放进「${BUCKETS.find(b => b.id === bucket)?.label || '待分类'}」`);
  },
  async changeTodoMatrix(todo, {importance, urgency}) {
    const clean = v => v === undefined || v === '' ? v : Math.max(0, Math.min(100, Math.round(v)));
    const values = {importance: clean(importance), urgency: clean(urgency)};
    await this.changeTodoField(todo, () => this.plugin.todos.setMatrix(todo, values), () => {
      if (values.importance !== undefined) todo.importance = values.importance;
      if (values.urgency !== undefined) todo.urgency = values.urgency === '' ? null : values.urgency;
    });
  },
  async changeTodoLabel(todo, label) { await this.changeTodoField(todo, () => this.plugin.todos.setLabel(todo, label), () => { todo.label = label; }); },
  async changeTodoImportance(todo, importance) {
    const value = Math.max(0, Math.min(100, Math.round(importance)));
    await this.changeTodoField(todo, () => this.plugin.todos.setImportance(todo, value), () => { todo.importance = value; });
  },
  async deleteTodo(todo) {
    const position = this.captureTodoPosition(todo);
    this.todoMutating = true; this.ignoredTodoModifyPath = todo.path; clearTimeout(this.todoModifyIgnoreTimer); this.pendingRefresh = false; clearTimeout(this.refreshTimer);
    try {
      await this.plugin.todos.delete(todo);
      const index = (this.todos || []).indexOf(todo);
      if (index >= 0) this.todos.splice(index, 1);
      new Notice('待办已移到本库回收站');
      this.removeTodoFromView(todo);
      this.restoreTodoPosition(position);
    } finally {
      this.todoMutating = false; this.pendingRefresh = false;
      this.todoModifyIgnoreTimer = setTimeout(() => { if (this.ignoredTodoModifyPath === todo.path) this.ignoredTodoModifyPath = null; }, 1500);
      this.todoModifyIgnoreTimer?.unref?.();
    }
  },
  removeTodoFromView(todo) {
    if (todoScopeForRoute(this.route)) {
      if (this.todoSel?.key === todo.path) this.todoSel = null;
      this.render(); return;
    }
    if (this.route === 'todo') {
      const canvas = this.contentEl.querySelector('.jv-task-tree.is-canvas');
      if (canvas) { if (this.todoSel?.key === todo.path) this.todoSel = null; this.render(); return; }
      const card = [...this.contentEl.querySelectorAll('.jv-card')].find(node => node.dataset.todoPath === todo.path);
      if (!card) return;
      const column = card.closest('.jv-column'), domain = card.closest('.jv-mind-domain');
      card.remove();
      if (column) {
        const remaining = column.querySelectorAll('.jv-card').length;
        if (!remaining) column.remove();
        else {
          const badge = column.querySelector('.jv-col-count'); if (badge) badge.textContent = String(remaining);
          const fold = column.querySelector('.jv-col-toggle'); if (fold) fold.dataset.count = String(remaining);
        }
      }
      if (domain) {
        const remaining = domain.querySelectorAll('.jv-card').length;
        if (!remaining) domain.remove();
        else {
          const badge = domain.querySelector('.jv-mind-domain-count'); if (badge) badge.textContent = String(remaining);
          const fold = domain.querySelector('.jv-map-fold'); if (fold) fold.dataset.count = String(remaining);
        }
      }
      const rootCount = this.contentEl.querySelector('.jv-tree-count');
      if (rootCount) rootCount.textContent = `${this.filteredTodos().length} 项`;
      const board = this.contentEl.querySelector('.jv-board'), status = board?.querySelector('.jv-muted'), count = this.filteredTodos().length;
      if (status) status.textContent = count ? `${count} 张卡片` : '没有符合条件的待办。';
      return;
    }
    if (this.route === 'timeline') {
      const item = [...this.contentEl.querySelectorAll('.life-timeline-event')].find(node => node.dataset.todoPath === todo.path);
      if (!item) return;
      const events = item.parentElement;
      item.closest?.('.life-bucket-item')?.remove();
      item.remove();
      if (events && !events.querySelector('.life-timeline-event') && events.parentElement?.classList.contains('life-timeline-day')) events.parentElement.remove();
      for (const month of this.contentEl.querySelectorAll('.life-timeline-month')) if (!month.querySelector('.life-timeline-event')) month.remove();
      for (const group of this.contentEl.querySelectorAll('.life-bucket')) {
        const count = group.querySelector('.life-bucket-count');
        if (count) count.textContent = String(group.querySelectorAll('.life-timeline-event').length);
      }
      const target = this.contentEl.querySelector('.life-timeline'), status = target?.querySelector('.life-status'), list = this.filteredTodos(), {datedCount, milestoneCount, undated} = buildTimelineEntries(list);
      if (status) {
        const parts = [`${datedCount} 项有截止日期`];
        if (milestoneCount) parts.push(`${milestoneCount} 项必然节点`);
        parts.push(`${undated.length} 项未设日期`);
        status.textContent = parts.join(' · ');
      }
    } else if (this.route === 'matrix' || this.route === 'home') {
      this.render();
    }
  },

  todoFilters(body, draw) {
    const bar = el(body, 'div', 'jv-filters'), seg = el(bar, 'div', 'jv-seg');
    for (const [k, l] of [['all', '全部领域'], ...this.allDomains().map(d => [d.id, d.name])]) btn(seg, l, () => { this.todoDomain = k; this.render(); }, this.todoDomain === k ? 'is-active' : '');
    const seg2 = el(bar, 'div', 'jv-seg');
    for (const [k, l] of [['open', '未完成'], ['doing', '进行中'], ['waiting', '待裁决'], ['done', '已完成'], ['archived', '归档']]) btn(seg2, l, () => { this.taskFilter = k; this.render(); }, this.taskFilter === k ? 'is-active' : '');
    const doneSlot = this.route === 'todo' ? el(bar, 'div', 'jv-done-slot') : null;
    const search = el(bar, 'input', 'jv-search');
    search.type = 'search'; search.placeholder = '搜索待办…'; search.setAttribute('aria-label', '搜索待办标题、描述与分类'); search.value = this.todoQuery;
    search.addEventListener('input', () => { this.todoQuery = search.value; draw(); });
    return {bar, doneSlot};
  },
  todoViewSwitch(parent, current) {
    const views = el(parent, 'div', 'jv-seg');
    for (const [key, label, symbol] of [['todo', '看板', 'layout-grid'], ['timeline', '时间轴', 'calendar-range'], ['matrix', '四象限', 'crosshair']]) {
      btn(views, label, () => this.navigate(key), current === key ? 'is-active' : '', symbol);
    }
  },

  todo(body) {
    this.ensureCollapsedState();
    body.classList.add('jv-board-page');
    const h = el(body, 'header', 'jv-board-head');
    el(el(h, 'div', ''), 'h1', 'jv-greet', '待办看板');
    const actions = el(h, 'div', 'jv-actions');
    this.todoViewSwitch(actions, 'todo');
    btn(actions, '新建待办', () => new TodoCreateModal(this).open(), 'jv-btn is-primary', 'plus');
    btn(actions, 'Blux 云看板', () => this.openBluxBoard(), 'jv-btn', 'cloud');
    let target;
    const {doneSlot} = this.todoFilters(body, () => draw());
    target = el(body, 'div', 'jv-board');
    const draw = () => {
      target.empty();
      const list = this.filteredTodos();
      this.mapVisible = list;
      const retainedTaskDone = this.taskFilter === 'open' ? list.filter(t => t.status === 'done').length : 0;
      const retainedDone = retainedTaskDone + this.countRetainedDoneNotes('all');
      const weekDone = this.taskFilter === 'open' ? list.filter(t => this.doneVisualState(t, 'all') === 'week').length + this.countWeekDoneNotes('all') : 0;
      const openCount = list.length - retainedTaskDone;
      if (doneSlot) this.renderDoneRetentionControls(doneSlot, 'all', weekDone);
      const count = el(target, 'p', 'jv-muted', list.length ? `${list.length} 张卡片` : '没有符合条件的待办。');
      count.setAttribute('role', 'status'); count.setAttribute('aria-live', 'polite');
      const groups = new Map();
      for (const item of list) { if (!groups.has(item.category)) groups.set(item.category, []); groups.get(item.category).push(item); }
      const map = el(target, 'div', 'jv-columns jv-task-tree');
      map.tabIndex = 0; map.setAttribute('role', 'region'); map.setAttribute('aria-label', '待办思维导图');
      this.installBoardScroll(map);
      const stage = el(map, 'div', 'jv-map-stage');
      const center = el(stage, 'div', 'jv-tree-root');
      center.dataset.kind = 'root';
      el(center, 'strong', '', this.mapAlias('root', '待办'));
      el(center, 'span', 'jv-tree-count', retainedDone ? `${openCount} 待办 · ${retainedDone} 已完成` : `${list.length} 项`);
      const branches = el(stage, 'div', 'jv-tree-branches');
      const meta = this.mapMeta(), removedCats = new Set(meta.removedCategories), removedDoms = new Set(meta.removedDomains), inbox = [];
      for (const [cat, items] of [...groups]) {
        if (removedCats.has(cat) || removedDoms.has(items[0]?.domain)) {
          for (const t of items) if (!this.mapPlacement(t)) inbox.push(t);
          groups.delete(cat);
        }
      }
      this.mapInbox = inbox;
      const domains = this.allDomains({withInbox: true}), domainGroups = new Map(domains.map(domain => [domain.id, []]));
      for (const [cat, items] of groups) {
        const domain = domains.find(entry => entry.id === items[0]?.domain) || domains[domains.length - 2];
        domainGroups.get(domain.id).push([cat, items]);
      }
      const sides = {right: el(branches, 'div', 'jv-map-side is-right'), left: el(branches, 'div', 'jv-map-side is-left')}, weight = {right: 0, left: 0};
      let order = 0;
      for (const domain of domains) {
        const items = domainGroups.get(domain.id);
        if (domain.inbox && !inbox.length && !this.mapPlacedUnder('domain', 'inbox').length) continue;
        if (!items.length && !domain.custom && !this.mapNotesUnder('domain', domain.id).length && !this.mapPlacedUnder('domain', domain.id).length) continue;
        const size = items.reduce((sum, [, entries]) => sum + Math.max(1, entries.length), 0) + 1;
        const side = weight.right <= weight.left ? 'right' : 'left';
        weight[side] += size;
        const node = this.todoMindDomain(sides[side], domain, items, map);
        if (node?.style) node.style.order = String(order++);
      }
      this.installMapDnD(map);
      this.installTodoLinks(map);
    };
    draw();
  },

  scopedDomainObj(scope) {
    const domains = this.allDomains();
    if (scope === 'snc') return domains.find(d => d.name === 'SnC' || (d.prefixes || []).includes('SnC')) || domains.find(d => d.id === 'research') || null;
    if (scope === 'blux') return domains.find(d => d.id === 'blux') || null;
    if (scope === 'yelab') return domains.find(d => d.id === 'yelab' || /^yelab$/i.test(d.name) || (d.prefixes || []).some(p => p === 'PhD-轮转-1-Ye' || p === 'YeLab')) || null;
    if (scope === 'zenglab') return domains.find(d => d.id === 'zenglab' || /^zenglab$/i.test(d.name) || (d.prefixes || []).some(p => p === 'PhD-轮转-3-Zeng' || p === 'ZengLab')) || null;
    return null;
  },
  todoScopedBoard(body, scope) {
    this.ensureCollapsedState();
    body.classList.add('jv-board-page');
    const cfg = TODO_SCOPES[scope];
    if (!cfg) return this.todo(body);
    const titleText = cfg.boardTitle, rootDefault = cfg.title;
    const matchScope = t => this.isScopedTodo(scope, t);
    const allScopeTodos = (this.todos || []).filter(matchScope);
    const scopeNativeTodos = allScopeTodos.filter(t => cfg.matchCategory(t.category));
    const defaultCat = scopeNativeTodos.find(isOpen)?.category || scopeNativeTodos[0]?.category || cfg.defaultCategory;

    const h = el(body, 'header', 'jv-board-head');
    el(el(h, 'div', ''), 'h1', 'jv-greet', titleText);
    const actions = el(h, 'div', 'jv-actions');
    const sw = el(actions, 'div', 'jv-view-switch'); sw.setAttribute('role', 'tablist'); sw.setAttribute('aria-label', '看板范围');
    for (const [route, label, sym] of [['todo', '全部', 'layout-grid'], ...TODO_SCOPE_LIST.map(s => [s.route, s.title, s.icon])]) {
      const active = this.route === route;
      const b = btn(sw, label, () => { if (!active) this.navigate(route); }, 'jv-view-tab' + (active ? ' is-active' : ''), sym);
      b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(active));
    }
    btn(actions, '新建待办', () => new TodoCreateModal(this, {
      category: defaultCat,
      onCreated: async (file, createdCategory) => {
        if (!file?.path || !Array.isArray(this.todoNotes)) return;
        const meta = this.mapMeta();
        if (!cfg.matchCategory(createdCategory) || !meta.removedCategories.includes(createdCategory) || meta.placements[file.path]) return;
        const targetDomainId = this.scopedDomainObj(scope)?.id || cfg.fallbackDomainId;
        meta.placements[file.path] = 'domain:' + targetDomainId;
        this.todoSel = {kind: 'task', key: file.path};
        try { await this.saveMapNotes(); } catch (error) { delete meta.placements[file.path]; throw error; }
      }
    }).open(), 'jv-btn is-primary', 'plus');
    if (cfg.showBluxCloud) btn(actions, 'Blux 云看板', () => this.openBluxBoard(), 'jv-btn', 'cloud');

    const bar = el(body, 'div', 'jv-filters jv-scoped-filters');
    const statusSeg = el(bar, 'div', 'jv-seg');
    for (const [id, label] of [['open', '未完成'], ['doing', '进行中'], ['waiting', '待裁决'], ['done', '已完成'], ['archived', '归档']]) {
      const b = btn(statusSeg, label, () => { this.taskFilter = id; this.render(); }, this.taskFilter === id ? 'is-active' : '');
      b.setAttribute('aria-pressed', String(this.taskFilter === id));
    }
    const doneSlot = el(bar, 'div', 'jv-done-slot');
    const search = el(bar, 'input', 'jv-search');
    search.type = 'search'; search.placeholder = `搜索 ${rootDefault} 待办…`; search.setAttribute('aria-label', `搜索 ${rootDefault} 待办`); search.value = this.todoQuery;

    const target = el(body, 'div', 'jv-board');
    const draw = () => {
      target.empty();
      const q = this.todoQuery.trim().toLowerCase();
      const list = allScopeTodos.filter(t =>
        (this.taskFilter === 'open' ? (isOpen(t) || this.isRetainedDone(t, scope)) : t.status === this.taskFilter) &&
        (!q || [t.title, t.summary, t.detail, t.category, t.code].join(' ').toLowerCase().includes(q))
      );
      this.mapVisible = list;
      const retainedTaskDone = this.taskFilter === 'open' ? list.filter(t => t.status === 'done').length : 0;
      const openCount = list.length - retainedTaskDone;
      const count = el(target, 'p', 'jv-muted', list.length ? `${list.length} 张卡片` : `当前筛选下没有 ${rootDefault} 待办。`);
      count.setAttribute('role', 'status'); count.setAttribute('aria-live', 'polite');
      const groups = new Map();
      for (const item of list) {
        if (this.mapPlacement(item) && !cfg.matchCategory(item.category)) continue;
        if (!groups.has(item.category)) groups.set(item.category, []);
        groups.get(item.category).push(item);
      }
      for (const n of this.todoNotes || []) {
        if (n.parent?.kind === 'category' && this.isVisibleMapNote(n, scope)) {
          const cat = n.parent.key;
          if (cfg.matchCategory(cat) && !groups.has(cat)) groups.set(cat, []);
        }
      }
      const meta = this.mapMeta(), removedCats = new Set(meta.removedCategories);
      for (const cat of [...groups.keys()]) if (removedCats.has(cat)) groups.delete(cat);

      const domainObj = this.scopedDomainObj(scope), scopeDomainId = domainObj?.id || cfg.fallbackDomainId;
      const noteRoots = [
        ['domain', scopeDomainId],
        ...[...groups.keys()].map(cat => ['category', cat]),
        ...list.map(t => ['task', t.path])
      ];
      const retainedDone = retainedTaskDone + this.countRetainedDoneNotes(scope, noteRoots);
      const weekDone = this.taskFilter === 'open' ? list.filter(t => this.doneVisualState(t, scope) === 'week').length + this.countWeekDoneNotes(scope, noteRoots) : 0;
      this.renderDoneRetentionControls(doneSlot, scope, weekDone);
      const map = el(target, 'div', 'jv-columns jv-task-tree jv-scoped-tree');
      map.tabIndex = 0; map.setAttribute('role', 'region'); map.setAttribute('aria-label', `${rootDefault} 待办思维导图`);
      map.dataset.scope = scope; map.dataset.scopeDomain = scopeDomainId;
      this.installBoardScroll(map);
      const stage = el(map, 'div', 'jv-map-stage');
      const center = el(stage, 'div', 'jv-tree-root');
      center.dataset.kind = 'root'; center.dataset.scope = scope; center.dataset.scopeDomain = scopeDomainId;
      el(center, 'strong', '', this.mapAlias('root:' + scope, rootDefault));
      el(center, 'span', 'jv-tree-count', retainedDone ? `${openCount} 待办 · ${retainedDone} 已完成` : `${list.length} 项`);
      const branches = el(stage, 'div', 'jv-tree-branches');
      const sides = {right: el(branches, 'div', 'jv-map-side is-right'), left: el(branches, 'div', 'jv-map-side is-left')};
      const weight = {right: 0, left: 0};
      let order = 0;
      const palette = cfg.palette;
      const noteMatches = note => {
        if (!q) return true;
        if ((note.text || '').toLowerCase().includes(q)) return true;
        if (this.mapPlacedUnder('note', note.id).length) return true;
        return this.mapNotesUnder('note', note.id).some(noteMatches);
      };
      const catEntries = [...groups.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], 'zh-CN')).map(([cat, items]) => {
        const vis = items.filter(item => !this.mapPlacement(item)).length, nc = this.mapNotesUnder('category', cat).length;
        return {key: 'category:' + cat, size: Math.max(1, vis + nc) + 1, render: (side, color) => this.todoScopedCategory(side, cat, items, color, scope, map)};
      });
      const noteEntries = this.mapNotesUnder('domain', scopeDomainId).filter(noteMatches).map(note => {
        const kc = this.mapNotesUnder('note', note.id).length + this.mapPlacedUnder('note', note.id).length;
        return {key: 'note:' + note.id, size: Math.max(1, kc) + 1, render: (side, color) => this.todoScopedNote(side, note, color, map)};
      });
      const taskEntries = this.mapPlacedUnder('domain', scopeDomainId).map(item => {
        const kc = this.mapNotesUnder('task', item.path).length + this.mapPlacedUnder('task', item.path).length;
        return {
          key: 'task:' + item.path,
          size: Math.max(1, kc) + 1,
          render: (side, color) => {
            const card = this.todoCard(side, item, true);
            if (card?.style) card.style.setProperty('--jv-mind-color', color);
            this.installTodoDrag(card, item, map);
            return card;
          }
        };
      });
      const domainOrderKey = 'domain:' + scopeDomainId;
      const orderList = meta.order[domainOrderKey] || [], at = new Map(orderList.map((k, i) => [k, i]));
      const rightPinned = new Set(meta.order[domainOrderKey + ':right'] || []);
      const leftPinned = new Set(meta.order[domainOrderKey + ':left'] || []);
      const topEntries = [...catEntries, ...noteEntries, ...taskEntries].map((e, i) => [e, at.has(e.key) ? at.get(e.key) : orderList.length + i]).sort((a, b) => a[1] - b[1]).map(([e]) => e);
      topEntries.forEach((entry, i) => {
        const pinned = rightPinned.has(entry.key) ? 'right' : leftPinned.has(entry.key) ? 'left' : null;
        const side = pinned || (weight.right <= weight.left ? 'right' : 'left');
        weight[side] += entry.size;
        const node = entry.render(sides[side], palette[i % palette.length]);
        if (node?.style) node.style.order = String(order++);
      });
      this.installMapDnD(map);
      this.installTodoLinks(map);
    };
    search.addEventListener('input', () => { this.todoQuery = search.value; draw(); });
    draw();
  },
  todoScopedNote(parent, note, color, cols) {
    const ck = 'note:' + note.id, collapsed = this.todoCollapsed.has(ck);
    const kids = this.mapNotesUnder('note', note.id), tasks = this.mapPlacedUnder('note', note.id), total = kids.length + tasks.length;
    const scope = this.currentDoneScope();
    const doneCls = this.doneToneClass(note, scope);
    const wrap = el(parent, 'section', 'jv-mind-domain jv-scoped-note' + (note.done ? ' is-done' : '') + (doneCls ? ' ' + doneCls : ''));
    wrap.dataset.noteId = note.id; wrap.style.setProperty('--jv-mind-color', color);
    if (collapsed) wrap.classList.add('is-collapsed');
    const head = el(wrap, 'header', 'jv-mind-domain-head'); head.dataset.kind = 'note'; head.dataset.noteId = note.id;
    wrap.addEventListener('mouseenter', () => { this._hoveredTodoEl = head; });
    wrap.addEventListener('mouseleave', () => {
      if (this._hoveredTodoEl === head) this._hoveredTodoEl = null;
      if (this.pendingHideKeys?.has(ck)) this.flushPendingHides({forceKey: ck});
    });
    let toggle, fold;
    const flip = () => {
      const next = !this.todoCollapsed.has(ck);
      if (next) this.todoCollapsed.add(ck); else this.todoCollapsed.delete(ck);
      this.persistCollapsed('todo');
      wrap.classList.toggle('is-collapsed', next);
      toggle.setAttribute('aria-expanded', String(!next));
      toggle.setAttribute('aria-label', (next ? '展开' : '折叠') + '节点 ' + note.text);
      if (fold) fold.setAttribute('aria-label', (next ? '展开' : '折叠') + '节点 ' + note.text);
      const glyph = toggle.querySelector('.life-icon'); if (glyph) setIcon(glyph, next ? 'chevron-right' : 'chevron-down');
    };
    toggle = btn(head, note.text, flip, 'jv-mind-domain-toggle', collapsed ? 'chevron-right' : 'chevron-down');
    const label = toggle.children[toggle.children.length - 1];
    if (label) { label.className = 'jv-note-text'; this.renderNodeText(label, note.text, TODO_SCOPES[this.currentDoneScope()]?.linkSourcePath || ''); }
    toggle.setAttribute('aria-expanded', String(!collapsed)); toggle.setAttribute('aria-label', (collapsed ? '展开' : '折叠') + '节点 ' + note.text);
    const check = btn(head, '', async () => {
      check.disabled = true;
      try { await this.toggleMapNoteDone(note); } catch (e) { check.disabled = false; report(e); }
    }, 'jv-check' + (note.done ? ' is-checked' : ''), 'check');
    check.setAttribute('aria-label', (note.done ? '取消完成：' : '完成：') + note.text);
    check.title = note.done ? '恢复为未完成' : '标为完成';
    const convert = btn(head, '', () => this.convertMapNote(note), 'jv-note-convert', 'file-plus-2');
    convert.setAttribute('aria-label', '转为任务卡片：' + note.text); convert.title = '转为任务卡片（独立立项）';
    if (total) {
      el(head, 'span', 'jv-mind-domain-count', String(total));
      fold = btn(head, '', flip, 'jv-map-fold'); fold.dataset.count = String(total); fold.setAttribute('aria-label', (collapsed ? '展开' : '折叠') + '节点 ' + note.text);
    }
    this.installMapDragSource(head, {kind: 'note', key: note.id});
    const box = el(wrap, 'div', 'jv-mind-categories');
    this.renderOrdered(ck, [
      ...tasks.map(item => ({key: 'task:' + item.path, render: () => { const card = this.todoCard(box, item, true); this.installTodoDrag(card, item, cols); }})),
      ...kids.map(child => ({key: 'note:' + child.id, render: () => this.renderMapNote(box, child)}))
    ]);
    return wrap;
  },
  todoScopedCategory(parent, cat, items, color, scope, cols) {
    const collapsed = this.todoCollapsed.has(cat);
    const wrap = el(parent, 'section', 'jv-mind-domain jv-scoped-cat');
    wrap.dataset.category = cat; wrap.style.setProperty('--jv-mind-color', color);
    if (collapsed) wrap.classList.add('is-collapsed');
    const head = el(wrap, 'header', 'jv-mind-domain-head'); head.dataset.kind = 'category'; head.dataset.category = cat;
    const label = this.mapAlias('category:' + cat, this.scopedCategoryLabel(scope, cat));
    const visibleItems = items.filter(item => !this.mapPlacement(item));
    let toggle, fold;
    const flip = () => {
      const next = !this.todoCollapsed.has(cat);
      if (next) this.todoCollapsed.add(cat); else this.todoCollapsed.delete(cat);
      this.persistCollapsed('todo');
      wrap.classList.toggle('is-collapsed', next);
      toggle.setAttribute('aria-expanded', String(!next));
      toggle.setAttribute('aria-label', (next ? '展开' : '折叠') + '分类 ' + label);
      fold.setAttribute('aria-label', (next ? '展开' : '折叠') + '分类 ' + label);
      const glyph = toggle.querySelector('.life-icon'); if (glyph) setIcon(glyph, next ? 'chevron-right' : 'chevron-down');
    };
    toggle = btn(head, label, flip, 'jv-mind-domain-toggle', collapsed ? 'chevron-right' : 'chevron-down');
    toggle.setAttribute('aria-expanded', String(!collapsed)); toggle.setAttribute('aria-label', (collapsed ? '展开' : '折叠') + '分类 ' + label);
    el(head, 'span', 'jv-mind-domain-count', String(visibleItems.length));
    fold = btn(head, '', flip, 'jv-map-fold'); fold.dataset.count = String(visibleItems.length); fold.setAttribute('aria-label', (collapsed ? '展开' : '折叠') + '分类 ' + label);
    this.installMapDragSource(head, {kind: 'category', key: cat});
    const box = el(wrap, 'div', 'jv-mind-categories');
    this.renderOrdered('category:' + cat, [
      ...visibleItems.map(item => ({key: 'task:' + item.path, render: () => { const card = this.todoCard(box, item, true); this.installTodoDrag(card, item, cols); }})),
      ...this.mapNotesUnder('category', cat).map(note => ({key: 'note:' + note.id, render: () => this.renderMapNote(box, note)}))
    ]);
    return wrap;
  },

  installTodoLinks(map) {
    this.todoMapViews = this.todoMapViews || {};
    const vk = this.route || 'todo';
    const view = this.todoMapViews[vk] || (this.todoMapViews[vk] = (vk === 'todo' && this.todoMapView ? this.todoMapView : {x: 0, y: 0, k: 1, touched: false}));
    this.todoMapView = view;
    installTreeCanvas({
      host: this,
      map,
      viewState: view,
      panIgnoreSelector: 'button,a,input,[data-kind],.jv-card,.jv-map-zoom',
      onAfterLinks: () => this.placeMapOverlay?.(map),
      onIdle: () => this.placeMapOverlay?.(),
      onSetupEditing: handle => {
        this.todoMap = handle;
        this.installTodoMapEditing(handle.map, handle.stage, handle.active);
      },
      el,
      btn
    });
  },
  drawTodoLinks(map, svg) { drawTreeLinks(map, svg, m => this.placeMapOverlay?.(m)); },

  handleTodoMapKeydown(event) {
    const m = this.todoMap; if (!m?.map?.isConnected || event.__drShiMapHandled) return;
    m.refreshActive?.();
    if (!m.active?.() || event.isComposing || event.target?.closest?.('.jv-map-input')) return;
    const k = event.key;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && (k === 'e' || k === 'E')) {
      const targetNode = this.mapSelected() || (this._hoveredTodoEl?.isConnected ? this._hoveredTodoEl : null);
      if (targetNode) {
        const tk = targetNode.dataset.kind;
        if (tk === 'task') {
          const todo = (this.todos || []).find(t => t.path === targetNode.dataset.todoPath);
          if (todo) {
            this.toggleDoneHidden({todo, element: targetNode});
            event.__drShiMapHandled = true; event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation?.();
            return;
          }
        } else if (tk === 'note') {
          const note = (this.todoNotes || []).find(n => n.id === targetNode.dataset.noteId);
          if (note) {
            const wrap = targetNode.closest('.jv-note,.jv-scoped-note') || targetNode;
            this.toggleDoneHidden({note, element: wrap});
            event.__drShiMapHandled = true; event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation?.();
            return;
          }
        }
      }
      return;
    }
    if (this.todoMapCommitting) {
      if (k === 'Enter' && !event.metaKey && !event.ctrlKey && !event.altKey) { this.todoMapQueuedAdd = 'sibling'; event.__drShiMapHandled = true; event.preventDefault(); event.stopPropagation(); }
      else if (k === 'Tab' && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey) { this.todoMapQueuedAdd = 'child'; event.__drShiMapHandled = true; event.preventDefault(); event.stopPropagation(); }
      return;
    }
    const node = this.mapSelected(); if (!node) return;
    const kind = node.dataset.kind, mod = event.metaKey || event.ctrlKey || event.altKey;
    if ((k === ' ' || k === 'F2') && !mod) this.mapEdit();
    else if (k === 'Enter' && !event.altKey) {
      if (event.metaKey || event.ctrlKey) {
        if (kind === 'task') node.querySelector('.jv-card-detail')?.click();
        else if (kind === 'note') { const note = this.todoNotes.find(n => n.id === node.dataset.noteId); if (note) this.convertMapNote(note); }
      } else this.mapAdd('sibling');
    } else if (k === 'Tab' && !mod) this.mapAdd(event.shiftKey ? 'parent' : 'child');
    else if ((k === 'Delete' || k === 'Backspace') && !mod) {
      if (kind === 'note') { const note = this.todoNotes.find(n => n.id === node.dataset.noteId); if (note) this.deleteMapNote(note).catch(report); }
      else if (kind === 'category') this.deleteCategory(node.dataset.category).catch(report);
      else if (kind === 'domain' && node.dataset.domain !== 'inbox') this.deleteDomain(node.dataset.domain).catch(report);
      else new Notice(kind === 'task' ? '任务卡请用 ✓ 完成，或在详情里删除。' : '这一层不能删除。');
    } else if (k === 'Escape' && !mod) this.mapSelect(null);
    else if (k.startsWith('Arrow') && !mod) this.mapMove(k);
    else return;
    event.__drShiMapHandled = true; event.preventDefault(); event.stopPropagation();
    const ae = (m.map.ownerDocument || (typeof document !== 'undefined' ? document : null))?.activeElement;
    if (ae !== m.map && !ae?.closest?.('.jv-map-input')) m.map.focus({preventScroll: true});
  },

  installTodoMapEditing(map, stage, active) {
    Object.assign(this.todoMap, createAddOverlay(stage, {
      onAddSibling: () => this.mapAdd('sibling'),
      onAddChild: () => this.mapAdd('child'),
      el, btn
    }));
    const controls = '.jv-check,.jv-col-toggle,.jv-map-fold,.jv-node-fold,.jv-note-convert,.jv-map-add,.jv-icon-btn,.jv-map-zoom,.jv-card-detail,.jv-card-canvas,.jv-map-input,.jv-inline-link';
    map.addEventListener('click', event => { if (!active() || event.target.closest(controls)) return; event.stopPropagation(); event.preventDefault(); this.mapSelect(event.target.closest('[data-kind]')); map.focus({preventScroll: true}); }, true);
    map.addEventListener('paste', event => { if (!active() || event.target?.closest?.('input,textarea,.jv-map-input')) return; const node = this.mapSelected(); if (!node) return; const text = event.clipboardData?.getData?.('text/plain') || ''; if (!text.trim()) return; event.preventDefault(); this.pasteMapNodes(node, text).catch(report); });
    map.addEventListener('dblclick', event => { if (!active() || event.target.closest(controls)) return; const node = event.target.closest('[data-kind]'); if (!node) return; event.preventDefault(); this.mapSelect(node); this.mapEdit(); });
    map.addEventListener('contextmenu', event => {
      const hit = event.target.closest('[data-kind]'); if (!hit) return;
      const kind = hit.dataset.kind;
      if (kind === 'task') { const todo = (this.todos || []).find(t => t.path === hit.dataset.todoPath); if (!todo) return; event.preventDefault(); if (active()) this.mapSelect(hit, {reveal: false}); this.mapTaskMenu(todo, event); return; }
      if (!active()) return;
      if (kind === 'category' || kind === 'domain' || kind === 'root') { event.preventDefault(); this.mapSelect(hit, {reveal: false}); this.mapNodeMenu(hit, event); return; }
      if (kind === 'note') { const note = (this.todoNotes || []).find(n => n.id === hit.dataset.noteId); if (!note) return; event.preventDefault(); this.mapSelect(hit, {reveal: false}); this.mapNoteMenu(note, event); }
    });
    map.addEventListener('keydown', event => this.handleTodoMapKeydown(event));
    const doc = map.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (doc && typeof doc.addEventListener === 'function') {
      if (this._todoCtrlEHandler) doc.removeEventListener('keydown', this._todoCtrlEHandler, true);
      const onDocCtrlE = event => {
        if (!map.isConnected) { doc.removeEventListener('keydown', onDocCtrlE, true); if (this._todoCtrlEHandler === onDocCtrlE) this._todoCtrlEHandler = null; return; }
        if (event.__drShiMapHandled || event.isComposing) return;
        if (!(event.ctrlKey || event.metaKey) || event.altKey || (event.key !== 'e' && event.key !== 'E')) return;
        if (event.target?.closest?.('input,textarea,.jv-map-input,.cm-content')) return;
        const ae = doc.activeElement;
        const inView = Boolean((ae && this.contentEl.contains(ae)) || (event.target && this.contentEl.contains(event.target)));
        const hovered = this._hoveredTodoEl?.isConnected && this.contentEl.contains(this._hoveredTodoEl) ? this._hoveredTodoEl : null;
        if (!inView && (!hovered || ae?.closest?.('input,textarea,.cm-content'))) return;
        this.handleTodoMapKeydown(event);
      };
      this._todoCtrlEHandler = onDocCtrlE;
      doc.addEventListener('keydown', onDocCtrlE, true);
    }
    const restoreFocus = () => {
      const doc = map.ownerDocument || (typeof document !== 'undefined' ? document : null), ae = doc?.activeElement;
      if (ae?.closest?.('.jv-map-input')) return;
      if (this.todoMapRefocus || !ae || ae === doc?.body || !ae.isConnected || ae.closest?.('.jv-task-tree') || ae.contains?.(map)) { this.todoMapRefocus = false; map.focus({preventScroll: true}); }
    };
    const initial = this.findMapNode(this.todoSel);
    if (initial) { this.mapSelect(initial, {reveal: false}); restoreFocus(); }
    requestAnimationFrame(() => {
      const node = this.findMapNode(this.todoSel);
      if (node) { this.mapSelect(node, {reveal: false}); restoreFocus(); }
      else this.placeMapOverlay();
    });
  },
  mapKey(node) { const k = node?.dataset.kind; return k === 'root' ? 'root' : k === 'domain' ? node.dataset.domain : k === 'category' ? node.dataset.category : k === 'task' ? node.dataset.todoPath : k === 'note' ? node.dataset.noteId : null; },
  findMapNode(sel) { if (!sel || !this.todoMap?.stage?.isConnected) return null; return [...this.todoMap.stage.querySelectorAll(`[data-kind="${sel.kind}"]`)].find(node => this.mapKey(node) === sel.key) || null; },
  mapSelected() { const node = this.findMapNode(this.todoSel); return node && !node.closest('.is-draft') ? node : null; },
  mapSelect(node, {reveal = true} = {}) {
    const stage = this.todoMap?.stage; if (!stage) return;
    for (const old of stage.querySelectorAll('.is-selected')) old.classList.remove('is-selected');
    this.todoSel = node ? {kind: node.dataset.kind, key: this.mapKey(node)} : null;
    const nextKey = node ? (node.dataset.kind === 'task' ? node.dataset.todoPath : node.dataset.kind === 'note' ? 'note:' + node.dataset.noteId : null) : null;
    if (this.flushPendingHides({keepKey: nextKey})) return;
    if (node) node.classList.add('is-selected');
    this.placeMapOverlay();
    if (node && reveal) this.mapReveal(node);
  },
  mapReveal(node) {
    const target = node?.matches?.('.jv-card') ? node.querySelector(':scope > .jv-card-row') || node : node;
    revealInCanvas(this.todoMap, target);
  },
  mapSide(node) { return node?.closest?.('.jv-map-side')?.classList.contains('is-left') ? -1 : 1; },
  mapBox(node) { return stageBox(this.todoMap.stage, node); },
  mapItem(node) {
    const k = node?.dataset.kind;
    return k === 'root' ? (node.dataset.scopeDomain ? node : null) : k === 'domain' ? node.closest('.jv-mind-domain') : k === 'category' ? node.closest('.jv-mind-column,.jv-scoped-cat') : k === 'task' ? node : k === 'note' ? node.closest('.jv-note,.jv-scoped-note') : null;
  },
  mapItemNode(item) {
    if (!item) return null;
    if (item.matches('.jv-tree-root')) return item;
    if (item.matches('.jv-mind-domain')) return item.querySelector(':scope > .jv-mind-domain-head');
    if (item.matches('.jv-mind-column')) return item.querySelector(':scope > .jv-col-head');
    if (item.matches('.jv-card')) return item;
    return item.querySelector(':scope > .jv-note-head');
  },
  mapParentItem(item) {
    if (item?.matches?.('.jv-scoped-cat,.jv-scoped-note') || (item?.matches?.('.jv-card') && item.parentElement?.classList.contains('jv-map-side'))) {
      const root = item.closest('.jv-map-stage')?.querySelector(':scope > .jv-tree-root');
      return root?.dataset?.scopeDomain ? root : null;
    }
    return item?.parentElement?.closest('.jv-mind-domain,.jv-mind-column,.jv-card,.jv-note') || null;
  },
  mapKids(item) { const box = this.mapChildBox(item, false); return box ? [...box.children].filter(c => c.matches('.jv-mind-column,.jv-card,.jv-note') && !c.classList.contains('is-draft')) : []; },
  mapChildBox(item, create = true) {
    if (item.matches('.jv-tree-root')) {
      const stage = item.closest('.jv-map-stage'), right = stage?.querySelector('.jv-map-side.is-right'), left = stage?.querySelector('.jv-map-side.is-left');
      if (right && left) return right.children.length <= left.children.length ? right : left;
      return right || left || null;
    }
    if (item.matches('.jv-mind-domain')) return item.querySelector(':scope > .jv-mind-categories');
    if (item.matches('.jv-mind-column')) return item.querySelector(':scope > .jv-cards') || (create ? el(item, 'div', 'jv-cards') : null);
    const cls = item.matches('.jv-card') ? 'jv-node-children' : 'jv-note-children';
    return item.querySelector(':scope > .' + cls) || (create ? el(item, 'div', cls) : null);
  },
  mapRef(item) {
    if (item.matches('.jv-tree-root')) return {kind: 'domain', key: item.dataset.scopeDomain};
    if (item.matches('.jv-scoped-cat')) return {kind: 'category', key: item.dataset.category};
    if (item.matches('.jv-scoped-note')) return {kind: 'note', key: item.dataset.noteId};
    if (item.matches('.jv-mind-domain')) return {kind: 'domain', key: item.dataset.domain};
    if (item.matches('.jv-mind-column')) return {kind: 'category', key: item.dataset.category};
    if (item.matches('.jv-card')) return {kind: 'task', key: item.dataset.todoPath};
    return {kind: 'note', key: item.dataset.noteId};
  },
  mapExpand(item) {
    if (!item?.classList.contains('is-collapsed')) return;
    const fold = item.matches('.jv-mind-domain') ? item.querySelector(':scope > .jv-mind-domain-head .jv-map-fold') : item.matches('.jv-mind-column') ? item.querySelector(':scope > .jv-col-head .jv-col-toggle') : item.querySelector(':scope > .jv-card-row .jv-node-fold, :scope > .jv-note-head .jv-node-fold');
    if (fold) fold.click(); else item.classList.remove('is-collapsed');
  },
  placeMapOverlay() {
    const m = this.todoMap; if (!m?.overlay) return;
    const node = this.mapSelected(), kind = node?.dataset.kind, on = Boolean(node && m.active());
    const isScopedTop = !!node?.closest?.('.jv-scoped-cat,.jv-scoped-note');
    const anchor = !node ? null : kind === 'task' ? node.querySelector(':scope > .jv-card-row') || node : (kind === 'domain' || isScopedTop) ? node.querySelector('.jv-mind-domain-toggle') || node : node;
    const item = node ? this.mapItem(node) : null;
    placeAddOverlay(m, {
      active: on,
      anchor,
      side: node ? this.mapSide(node) : 1,
      showSibling: ['task', 'note', 'category'].includes(kind),
      showChild: kind !== 'root',
      hasFold: kind === 'domain' || kind === 'category' || (kind !== 'root' && item ? this.mapKids(item).length > 0 : false)
    });
  },
  mapMove(key) {
    const node = this.mapSelected(); if (!node) return;
    const kind = node.dataset.kind, s = this.mapSide(node), stage = this.todoMap.stage;
    let next = null;
    if (kind === 'root') {
      if (key === 'ArrowRight' || key === 'ArrowLeft') next = stage.querySelector(`.jv-map-side.${key === 'ArrowRight' ? 'is-right' : 'is-left'} .jv-mind-domain-head`);
    } else {
      const item = this.mapItem(node), outward = (key === 'ArrowRight' && s > 0) || (key === 'ArrowLeft' && s < 0), inward = (key === 'ArrowLeft' && s > 0) || (key === 'ArrowRight' && s < 0);
      if (key === 'ArrowUp' || key === 'ArrowDown') {
        const peers = [...item.parentElement.children].filter(c => c.matches('.jv-mind-domain,.jv-mind-column,.jv-card,.jv-note') && !c.classList.contains('is-draft'));
        next = this.mapItemNode(peers[peers.indexOf(item) + (key === 'ArrowUp' ? -1 : 1)]);
      } else if (outward) { if (!item.classList.contains('is-collapsed')) next = this.mapItemNode(this.mapKids(item)[0]); }
      else if (inward) next = this.mapItemNode(this.mapParentItem(item)) || stage.querySelector('.jv-tree-root');
    }
    if (next) this.mapSelect(next);
  },

  async renameTodo(todo, title) {
    const clean = String(title || '').replace(/\s+/g, ' ').trim();
    if (!todo || !clean || clean === todo.title) return todo?.path || null;
    this.todoMutating = true;
    const oldPath = todo.path;
    let path;
    try {
      path = await this.plugin.todos.rename(todo, clean);
      todo.title = clean;
      todo.path = path;
      if (this.todoSel?.kind === 'task' && this.todoSel.key === oldPath) this.todoSel = {kind: 'task', key: path};
      if (path !== oldPath) {
        let mapDirty = false;
        const meta = this.mapMeta();
        if (meta.placements[oldPath]) { meta.placements[path] = meta.placements[oldPath]; delete meta.placements[oldPath]; mapDirty = true; }
        const oldTaskRef = 'task:' + oldPath, newTaskRef = 'task:' + path;
        for (const [p, v] of Object.entries(meta.placements)) {
          if (v === oldTaskRef) { meta.placements[p] = newTaskRef; mapDirty = true; }
        }
        if (Array.isArray(this.todoNotes)) {
          for (const n of this.todoNotes) if (n.parent?.kind === 'task' && n.parent.key === oldPath) { n.parent.key = path; mapDirty = true; }
        }
        const oldTaskKey = 'task:' + oldPath, newTaskKey = 'task:' + path;
        if (meta.order[oldTaskKey]) { meta.order[newTaskKey] = meta.order[oldTaskKey]; delete meta.order[oldTaskKey]; mapDirty = true; }
        for (const [k, list] of Object.entries(meta.order || {})) {
          if (Array.isArray(list) && list.includes(oldTaskKey)) { meta.order[k] = list.map(v => v === oldTaskKey ? newTaskKey : v); mapDirty = true; }
        }
        if (this.todoCollapsed?.has(oldTaskKey)) {
          this.todoCollapsed.delete(oldTaskKey); this.todoCollapsed.add(newTaskKey);
          if (this.plugin?.settings) this.plugin.settings.todoCollapsed = [...this.todoCollapsed];
          mapDirty = true;
        }
        const ret = this.ensureDoneRetention();
        if (ret.doneAt[oldPath]) { ret.doneAt[path] = ret.doneAt[oldPath]; delete ret.doneAt[oldPath]; mapDirty = true; }
        for (const sc of Object.values(ret.scopes || {})) {
          if (Array.isArray(sc.hidden) && sc.hidden.includes(oldPath)) { sc.hidden = sc.hidden.map(p => p === oldPath ? path : p); mapDirty = true; }
        }
        if (mapDirty && Array.isArray(this.todoNotes)) await this.saveMapNotes();
      }
    } finally {
      this.todoMutating = false;
      this.pendingRefresh = false;
    }
    await this.refresh(['todos']);
    return path;
  },

  mapEdit() {
    const node = this.mapSelected(); if (!node) return;
    const kind = node.dataset.kind;
    if (kind === 'note') {
      const note = (this.todoNotes || []).find(n => n.id === node.dataset.noteId), label = node.querySelector('.jv-note-text');
      if (!note || !label) return;
      return this.mapInput(label, note.text, async text => { if (text === note.text) return; note.text = text; await this.saveMapNotes(); this.render(); });
    }
    if (kind === 'root' || kind === 'domain' || kind === 'category') return this.editMapAlias(node);
    if (kind !== 'task') return;
    const todo = (this.todos || []).find(t => t.path === node.dataset.todoPath), label = node.querySelector('.jv-card-open > span');
    if (!todo || !label) return;
    this.mapInput(label, todo.title, async title => { if (title === todo.title) return; await this.renameTodo(todo, title); });
  },
  mapInput(anchor, value, commit, {placeholder = '', cancel} = {}) {
    openStageInput({
      stage: this.todoMap.stage,
      getCurrentMap: () => this.todoMap?.map,
      anchor,
      value,
      placeholder,
      commit,
      cancel,
      setRefocus: v => { this.todoMapRefocus = v; },
      setCommitting: v => { this.todoMapCommitting = v; if (v) this.todoMapQueuedAdd = null; },
      consumeQueuedAdd: () => { const q = this.todoMapQueuedAdd; this.todoMapQueuedAdd = null; return q; },
      onAfterCommit: queued => { if (queued && this.mapSelected()) this.mapAdd(queued); },
      onFinally: () => { if (this.pendingRefresh) this.scheduleRefresh(); },
      el,
      report
    });
  },
  mapAdd(mode) {
    const node = this.mapSelected(); if (!node) return;
    const kind = node.dataset.kind;
    if (mode === 'parent') { new Notice('暂不支持把节点向上提一级。'); return; }
    if (kind === 'root') { if (node.dataset.scope) return this.mapDraftScopedNote(null); return this.proposeDomain(); }
    if (kind === 'domain' && mode === 'sibling') return this.proposeDomain();
    const item = this.mapItem(node); if (!item) return;
    if (mode === 'child') { this.mapExpand(item); return this.mapDraftNote(item, null); }
    if (item.matches('.jv-scoped-cat,.jv-scoped-note')) return this.mapDraftScopedNote(item);
    return this.mapDraftNote(this.mapParentItem(item), item);
  },
  mapDraftScopedNote(after) {
    const m = this.todoMap, scope = m?.map?.dataset?.scope, domainId = m?.map?.dataset?.scopeDomain;
    if (!scope || !domainId) return;
    if (!Array.isArray(this.todoNotes)) { report(new Error('待办/导图节点.json 读取失败，先修好这个文件再新建节点。')); return; }
    const side = after?.parentElement?.matches?.('.jv-map-side') ? after.parentElement : (m.stage.querySelector('.jv-map-side.is-right') || m.stage.querySelector('.jv-map-side'));
    if (!side) return;
    const color = after && typeof getComputedStyle === 'function' ? getComputedStyle(after).getPropertyValue('--jv-mind-color').trim() : '';
    const draft = el(side, 'section', 'jv-mind-domain jv-scoped-note is-draft');
    if (color) draft.style.setProperty('--jv-mind-color', color);
    if (after && after.parentElement === side) {
      if (after.style?.order) draft.style.order = after.style.order;
      after.after(draft);
    } else if (draft.style) draft.style.order = '9999';
    const head = el(draft, 'header', 'jv-mind-domain-head');
    const toggle = el(head, 'button', 'jv-mind-domain-toggle'); toggle.type = 'button';
    const label = el(toggle, 'span', 'jv-note-text', '新节点');
    requestAnimationFrame(() => {
      if (!label.isConnected || !this.todoMap?.stage?.isConnected) return;
      this.mapInput(label, '', async text => {
        const note = {id: 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), text, parent: {kind: 'domain', key: domainId}};
        const afterId = after?.matches('.jv-scoped-note') ? after.dataset.noteId : null;
        const at = afterId ? this.todoNotes.findIndex(n => n.id === afterId) : -1;
        if (at >= 0) this.todoNotes.splice(at + 1, 0, note); else this.todoNotes.push(note);
        const meta = this.mapMeta(), orderKey = 'domain:' + domainId, prevOrder = meta.order[orderKey] ? [...meta.order[orderKey]] : null;
        const afterKey = after?.matches('.jv-scoped-cat') ? 'category:' + after.dataset.category : afterId ? 'note:' + afterId : null;
        if (afterKey && Array.isArray(meta.order[orderKey])) {
          const list = meta.order[orderKey].filter(k => k !== 'note:' + note.id);
          const idx = list.indexOf(afterKey);
          if (idx >= 0) list.splice(idx + 1, 0, 'note:' + note.id); else list.push('note:' + note.id);
          meta.order[orderKey] = list;
        }
        try { await this.saveMapNotes(); } catch (error) {
          this.todoNotes = this.todoNotes.filter(n => n !== note);
          if (prevOrder) meta.order[orderKey] = prevOrder; else delete meta.order[orderKey];
          throw error;
        }
        draft.remove(); this.todoSel = {kind: 'note', key: note.id}; this.render();
      }, {placeholder: '新节点', cancel: () => draft.remove()});
    });
  },
  mapDraftNote(parentItem, after) {
    if (!parentItem) return;
    if (!Array.isArray(this.todoNotes)) { report(new Error('待办/导图节点.json 读取失败，先修好这个文件再新建节点。')); return; }
    const box = this.mapChildBox(parentItem), parent = this.mapRef(parentItem);
    for (const hint of box.querySelectorAll(':scope > .jv-muted')) hint.remove();
    const draft = el(box, 'div', 'jv-note is-draft');
    if (after && after.parentElement === box) after.after(draft);
    const head = el(draft, 'div', 'jv-note-head');
    const label = el(head, 'span', 'jv-note-text', '新节点');
    requestAnimationFrame(() => {
      if (!label.isConnected || !this.todoMap?.stage?.isConnected) return;
      this.mapInput(label, '', async text => {
        const note = {id: 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), text, parent};
        const afterId = after?.matches('.jv-note') ? after.dataset.noteId : null;
        const at = afterId ? this.todoNotes.findIndex(n => n.id === afterId) : -1;
        if (at >= 0) this.todoNotes.splice(at + 1, 0, note); else this.todoNotes.push(note);
        try { await this.saveMapNotes(); } catch (error) { this.todoNotes = this.todoNotes.filter(n => n !== note); throw error; }
        draft.remove(); this.todoSel = {kind: 'note', key: note.id}; this.render();
      }, {placeholder: '新节点', cancel: () => draft.remove()});
    });
  },

  mapNotesUnder(kind, key, {includeHidden = false} = {}) {
    const scope = this.currentDoneScope();
    return (this.todoNotes || []).filter(n => n.parent?.kind === kind && n.parent?.key === key && (includeHidden || this.isVisibleMapNote(n, scope)));
  },
  renderMapNotes(container, kind, key) { for (const note of this.mapNotesUnder(kind, key)) this.renderMapNote(container, note); },
  mapNoteChildren(item, head, kind, key, cls) {
    const kids = this.mapNotesUnder(kind, key), tasks = (kind === 'note' || kind === 'task') ? this.mapPlacedUnder(kind, key) : [];
    if (!kids.length && !tasks.length) return;
    const ck = kind + ':' + key, collapsed = this.todoCollapsed?.has(ck);
    if (collapsed) item.classList.add('is-collapsed');
    const fold = btn(head, '', () => {
      const next = !this.todoCollapsed.has(ck);
      if (next) this.todoCollapsed.add(ck); else this.todoCollapsed.delete(ck);
      this.persistCollapsed('todo');
      item.classList.toggle('is-collapsed', next);
      fold.setAttribute('aria-label', next ? '展开' : '折叠');
    }, 'jv-node-fold');
    fold.dataset.count = String(kids.length + tasks.length);
    fold.setAttribute('aria-label', collapsed ? '展开' : '折叠');
    const box = el(item, 'div', cls);
    this.renderOrdered(kind + ':' + key, [
      ...tasks.map(todo => ({key: 'task:' + todo.path, render: () => { const card = this.todoCard(box, todo, true); this.installTodoDrag(card, todo, this.todoMap?.map); }})),
      ...kids.map(note => ({key: 'note:' + note.id, render: () => this.renderMapNote(box, note)}))
    ]);
  },
  renderNodeText(target, text, sourcePath = '') {
    if (typeof renderInlineLinks === 'function') {
      return renderInlineLinks(target, text, link => Promise.resolve(openInlineLink(this.app, link, sourcePath)).catch(report));
    }
    target.textContent = String(text ?? '');
    return false;
  },
  renderMapNote(container, note) {
    const scope = this.currentDoneScope();
    const doneCls = this.doneToneClass(note, scope);
    const noteKey = 'note:' + note.id;
    const wrap = el(container, 'div', 'jv-note' + (note.done ? ' is-done' : '') + (doneCls ? ' ' + doneCls : '')); wrap.dataset.noteId = note.id;
    const head = el(wrap, 'div', 'jv-note-head'); head.dataset.kind = 'note'; head.dataset.noteId = note.id;
    wrap.addEventListener('mouseenter', () => { this._hoveredTodoEl = head; });
    wrap.addEventListener('mouseleave', () => {
      if (this._hoveredTodoEl === head) this._hoveredTodoEl = null;
      if (this.pendingHideKeys?.has(noteKey)) this.flushPendingHides({forceKey: noteKey});
    });
    this.renderNodeText(el(head, 'span', 'jv-note-text'), note.text, TODO_SCOPES[scope]?.linkSourcePath || '');
    const check = btn(head, '', async () => {
      check.disabled = true;
      try { await this.toggleMapNoteDone(note); } catch (e) { check.disabled = false; report(e); }
    }, 'jv-check' + (note.done ? ' is-checked' : ''), 'check');
    check.setAttribute('aria-label', (note.done ? '取消完成：' : '完成：') + note.text);
    check.title = note.done ? '恢复为未完成' : '标为完成';
    const convert = btn(head, '', () => this.convertMapNote(note), 'jv-note-convert', 'file-plus-2');
    convert.setAttribute('aria-label', '转为任务卡片：' + note.text); convert.title = '转为任务卡片（独立立项）';
    this.installMapDragSource(head, {kind: 'note', key: note.id});
    this.mapNoteChildren(wrap, head, 'note', note.id, 'jv-note-children');
    return wrap;
  },
  async toggleMapNoteDone(note) {
    if (!note) return;
    const next = !note.done;
    const key = 'note:' + note.id, ret = this.ensureDoneRetention();
    const prevDoneAt = ret.doneAt[key];
    const prevHidden = Object.fromEntries(Object.entries(ret.scopes).map(([k, sc]) => [k, [...(sc.hidden || [])]]));
    if (next) {
      note.done = true;
      ret.doneAt[key] = Date.now();
      for (const sc of Object.values(ret.scopes)) sc.hidden = (sc.hidden || []).filter(p => p !== key);
      this.pendingHideKeys?.delete?.(key);
    } else {
      delete note.done;
      delete ret.doneAt[key];
      for (const sc of Object.values(ret.scopes)) sc.hidden = (sc.hidden || []).filter(p => p !== key);
      this.pendingHideKeys?.delete?.(key);
    }
    try {
      await this.saveMapNotes();
    } catch (error) {
      if (next) delete note.done; else note.done = true;
      if (prevDoneAt !== undefined) ret.doneAt[key] = prevDoneAt; else delete ret.doneAt[key];
      for (const [k, list] of Object.entries(prevHidden)) if (ret.scopes[k]) ret.scopes[k].hidden = list;
      throw error;
    }
    this.render();
  },
  async saveMapNotes(opts = {}) {
    if (!Array.isArray(this.todoNotes)) throw new Error('待办/导图节点.json 读取失败，先修好这个文件再编辑导图节点。');
    if (this.collapsedSaveTimers?.has('todo')) { clearTimeout(this.collapsedSaveTimers.get('todo')); this.collapsedSaveTimers.delete('todo'); }
    if (this.todoCollapsed) this.mapMeta().collapsed = [...this.todoCollapsed];
    this.mapMeta().doneRetention = this.serializeDoneRetention();
    this.ignoreModifyPath(this.plugin.todos.notesPath, 1500);
    await this.plugin.todos.saveNotes(this.todoNotes, opts);
  },
  async pasteMapNodes(node, text) {
    const parent = node.dataset.kind === 'root' ? (node.dataset.scopeDomain ? {kind: 'domain', key: node.dataset.scopeDomain} : null) : (this.mapItem(node) ? this.mapRef(this.mapItem(node)) : null);
    if (!parent) { new Notice('先选中一个领域或节点，再粘贴。'); return; }
    if (!Array.isArray(this.todoNotes)) throw new Error('待办/导图节点.json 读取失败，先修好这个文件再粘贴。');
    const added = parseOutlineText(text, parent, {
      maxLines: 200, maxLen: 500, childKind: 'note',
      createNode: (label, ref, idx) => ({id: 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + idx, text: label, parent: ref})
    });
    if (!added.length) return;
    this.todoNotes.push(...added);
    try { await this.saveMapNotes(); } catch (error) { const ids = new Set(added.map(n => n.id)); this.todoNotes = this.todoNotes.filter(n => !ids.has(n.id)); throw error; }
    for (const key of [parent.key, parent.kind + ':' + parent.key]) this.todoCollapsed?.delete(key);
    this.persistCollapsed('todo');
    this.todoSel = {kind: 'note', key: added[0].id};
    new Notice(`已粘贴 ${added.length} 个节点`);
    this.render();
  },
  mapNoteDescendants(id) {
    const out = new Set([id]); let grew = true;
    while (grew) { grew = false; for (const n of this.todoNotes || []) if (n.parent?.kind === 'note' && out.has(n.parent.key) && !out.has(n.id)) { out.add(n.id); grew = true; } }
    return out;
  },
  async deleteMapNote(note) {
    const ids = this.mapNoteDescendants(note.id);
    if (ids.size > 1 && !window.confirm(`删除「${note.text}」和它下面的 ${ids.size - 1} 个节点？`)) return;
    const parent = note.parent, placements = this.mapMeta().placements;
    for (const [path, id] of Object.entries(placements)) if (ids.has(id)) delete placements[path];
    this.todoNotes = this.todoNotes.filter(n => !ids.has(n.id));
    await this.saveMapNotes({force: true});
    const scoped = Boolean(todoScopeForRoute(this.route));
    this.todoSel = parent?.kind === 'note' ? {kind: 'note', key: parent.key} : parent?.kind === 'domain' ? (scoped ? {kind: 'root', key: 'root'} : {kind: 'domain', key: parent.key}) : parent;
    this.render();
  },
  mapNoteCategory(note) {
    let ref = note.parent;
    for (let guard = 0; ref && guard < 100; guard++) {
      if (ref.kind === 'category') return ref.key;
      if (ref.kind === 'task') return (this.todos || []).find(t => t.path === ref.key)?.category;
      if (ref.kind === 'domain') {
        if (TODO_SCOPES[ref.key]) return TODO_SCOPES[ref.key].defaultCategory;
        const d = this.allDomains().find(x => x.id === ref.key);
        if (d && (d.name === 'SnC' || (d.prefixes || []).includes('SnC'))) return 'SnC/课题与任务';
        if (d?.prefixes?.length) return d.prefixes[0];
        return todoScopeForRoute(this.route)?.defaultCategory || '';
      }
      if (ref.kind !== 'note') return '';
      ref = (this.todoNotes || []).find(n => n.id === ref.key)?.parent;
    }
    return '';
  },
  createTodoUnderNote(note) {
    if (!note?.id) return;
    new TodoCreateModal(this, {
      category: this.mapNoteCategory(note),
      onCreated: async file => {
        if (!file?.path || !Array.isArray(this.todoNotes)) return;
        const meta = this.mapMeta();
        const hadPrev = Object.prototype.hasOwnProperty.call(meta.placements, file.path);
        const prevPlacement = meta.placements[file.path];
        const noteKey = 'note:' + note.id;
        const wasCollapsed = Boolean(this.todoCollapsed?.has(noteKey));
        meta.placements[file.path] = note.id;
        if (wasCollapsed) {
          this.todoCollapsed.delete(noteKey);
          if (this.plugin?.settings) this.plugin.settings.todoCollapsed = [...this.todoCollapsed];
        }
        try { await this.saveMapNotes(); } catch (error) {
          if (hadPrev) meta.placements[file.path] = prevPlacement; else delete meta.placements[file.path];
          if (wasCollapsed) {
            this.todoCollapsed.add(noteKey);
            if (this.plugin?.settings) this.plugin.settings.todoCollapsed = [...this.todoCollapsed];
          }
          throw error;
        }
        this.todoSel = {kind: 'task', key: file.path};
      }
    }).open();
  },
  convertMapNote(note) {
    const parent = note?.parent ? {kind: note.parent.kind, key: note.parent.key} : null;
    new TodoCreateModal(this, {
      title: note.text,
      category: this.mapNoteCategory(note),
      onCreated: async (file, createdCategory) => {
        if (!file?.path || !Array.isArray(this.todoNotes)) return;
        const meta = this.mapMeta();
        const oldNoteKey = 'note:' + note.id;
        const newTaskKey = 'task:' + file.path;
        const prevNotes = this.todoNotes.map(n => ({...n, parent: n.parent ? {...n.parent} : n.parent}));
        const prevPlacements = {...meta.placements};
        const prevOrder = Object.fromEntries(Object.entries(meta.order || {}).map(([k, v]) => [k, Array.isArray(v) ? [...v] : v]));
        const prevCollapsed = this.todoCollapsed ? new Set(this.todoCollapsed) : null;
        const ret = this.ensureDoneRetention?.();
        const prevDoneAt = ret?.doneAt ? {...ret.doneAt} : null;
        const prevHidden = ret?.scopes ? Object.fromEntries(Object.entries(ret.scopes).map(([k, sc]) => [k, [...(sc.hidden || [])]])) : null;

        for (const n of this.todoNotes) {
          if (n.parent?.kind === 'note' && n.parent.key === note.id) n.parent = {kind: 'task', key: file.path};
        }
        for (const [p, v] of Object.entries(meta.placements)) {
          if (v === note.id && p !== file.path) meta.placements[p] = newTaskKey;
        }

        let keepParentOrder = false;
        if (parent?.kind === 'note' && parent.key && parent.key !== note.id && this.todoNotes.some(n => n.id === parent.key)) {
          meta.placements[file.path] = parent.key;
          keepParentOrder = true;
        } else if (parent?.kind === 'task' && parent.key && parent.key !== file.path) {
          meta.placements[file.path] = 'task:' + parent.key;
          keepParentOrder = true;
        } else if (parent?.kind === 'domain' && parent.key) {
          meta.placements[file.path] = 'domain:' + parent.key;
          keepParentOrder = true;
        } else if (parent?.kind === 'category' && parent.key) {
          if (!createdCategory || createdCategory === parent.key) {
            delete meta.placements[file.path];
            keepParentOrder = true;
          }
        }

        if (meta.order[oldNoteKey]) {
          meta.order[newTaskKey] = meta.order[oldNoteKey];
          delete meta.order[oldNoteKey];
        }
        const parentKey = parent?.kind && parent?.key ? parent.kind + ':' + parent.key : '';
        for (const [k, list] of Object.entries(meta.order)) {
          if (!Array.isArray(list) || !list.includes(oldNoteKey)) continue;
          const isParentList = keepParentOrder && parentKey && (k === parentKey || k === parentKey + ':left' || k === parentKey + ':right');
          if (isParentList) {
            meta.order[k] = list.map(v => v === oldNoteKey ? newTaskKey : v);
          } else {
            const filtered = list.filter(v => v !== oldNoteKey);
            if (filtered.length) meta.order[k] = filtered;
            else delete meta.order[k];
          }
        }

        if (this.todoCollapsed) {
          if (this.todoCollapsed.has(oldNoteKey)) {
            this.todoCollapsed.delete(oldNoteKey);
            this.todoCollapsed.add(newTaskKey);
          }
          if (parentKey) this.todoCollapsed.delete(parentKey);
          if (parent?.kind === 'category' && parent.key) this.todoCollapsed.delete(parent.key);
          if (this.plugin?.settings) this.plugin.settings.todoCollapsed = [...this.todoCollapsed];
        }

        if (ret) {
          delete ret.doneAt?.[oldNoteKey];
          for (const sc of Object.values(ret.scopes || {})) {
            if (Array.isArray(sc?.hidden) && sc.hidden.includes(oldNoteKey)) sc.hidden = sc.hidden.filter(v => v !== oldNoteKey);
          }
        }

        this.todoNotes = this.todoNotes.filter(n => n.id !== note.id);
        this.todoSel = {kind: 'task', key: file.path};
        try { await this.saveMapNotes(); } catch (error) {
          this.todoNotes = prevNotes;
          meta.placements = prevPlacements;
          meta.order = prevOrder;
          if (prevCollapsed) {
            this.todoCollapsed = prevCollapsed;
            if (this.plugin?.settings) this.plugin.settings.todoCollapsed = [...this.todoCollapsed];
          }
          if (ret && prevDoneAt) ret.doneAt = prevDoneAt;
          if (ret && prevHidden) for (const [k, list] of Object.entries(prevHidden)) if (ret.scopes[k]) ret.scopes[k].hidden = list;
          throw error;
        }
      }
    }).open();
  },

  mapMeta() {
    const todos = this.plugin.todos;
    if (!todos.mapMeta) todos.mapMeta = {placements: {}, aliases: {}};
    todos.mapMeta.placements ||= {};
    todos.mapMeta.aliases ||= {};
    todos.mapMeta.labels ||= [];
    todos.mapMeta.domains ||= [];
    todos.mapMeta.categoryDomains ||= {};
    todos.mapMeta.order ||= {};
    todos.mapMeta.removedCategories ||= [];
    todos.mapMeta.removedDomains ||= [];
    todos.mapMeta.collapsed ||= [];
    todos.mapMeta.doneRetention ||= {scopes: {}, doneAt: {}};
    return todos.mapMeta;
  },
  allDomains({withRemoved = false, withInbox = false} = {}) {
    const meta = this.mapMeta(), gone = new Set(withRemoved ? [] : meta.removedDomains);
    const custom = meta.domains.map(d => ({...d, label: d.proposed ? 'PROPOSED' : d.name.toUpperCase(), custom: true}));
    const list = [...DOMAINS.slice(0, -1), ...custom, DOMAINS[DOMAINS.length - 1]].filter(d => !gone.has(d.id));
    return withInbox ? [...list, INBOX_DOMAIN] : list;
  },
  applyCustomDomains() {
    const meta = this.mapMeta(), custom = meta.domains, ids = new Set(this.allDomains().map(d => d.id));
    for (const t of this.todos || []) {
      const moved = meta.categoryDomains[t.category];
      t.domain = moved && ids.has(moved) ? moved : domainOf(t.category, custom);
    }
  },
  naturalDomain(cat) { return domainOf(cat, this.mapMeta().domains); },
  mapNoteRefOk(id, ref) { if (ref.kind !== 'note') return true; return !this.mapNoteDescendants(id).has(ref.key); },
  async moveMapNote(id, ref) {
    const note = (this.todoNotes || []).find(n => n.id === id); if (!note) return;
    if (!this.mapNoteRefOk(id, ref)) { new Notice('不能拖到它自己下面。'); return; }
    if (note.parent?.kind === ref.kind && note.parent?.key === ref.key) return;
    const before = note.parent; note.parent = {kind: ref.kind, key: ref.key};
    this.todoNotes = [...this.todoNotes.filter(n => n !== note), note];
    try { await this.saveMapNotes(); } catch (error) { note.parent = before; throw error; }
    if (ref.kind === 'category') { const col = (this.todos || []).find(t => t.category === ref.key); if (col && this.todoCollapsed?.delete(ref.key)) this.persistCollapsed('todo'); }
    this.todoSel = {kind: 'note', key: id}; this.render();
  },
  async moveCategoryToDomain(cat, domainId) {
    const meta = this.mapMeta(), natural = this.naturalDomain(cat), prev = meta.categoryDomains[cat];
    if (domainId === natural) delete meta.categoryDomains[cat]; else meta.categoryDomains[cat] = domainId;
    try { await this.saveMapNotes(); } catch (error) { if (prev) meta.categoryDomains[cat] = prev; else delete meta.categoryDomains[cat]; throw error; }
    this.applyCustomDomains();
    new Notice(domainId === natural ? '已放回原领域' : '已移到新领域（文件夹待整理，说「update todo」时由 Agent 搬）');
    this.todoSel = {kind: 'category', key: cat}; this.render();
  },

  mapDropAllowed(dragKind, parentKind) {
    if (dragKind === 'note') return ['domain', 'category', 'task', 'note'].includes(parentKind);
    if (dragKind === 'task') return ['domain', 'category', 'task', 'note'].includes(parentKind);
    if (dragKind === 'category') return parentKind === 'domain';
    return false;
  },
  mapItemKey(item) {
    if (item.classList.contains('jv-drop-ghost')) return 'ghost';
    if (item.matches('.jv-mind-column,.jv-scoped-cat')) return 'category:' + item.dataset.category;
    if (item.matches('.jv-card')) return 'task:' + item.dataset.todoPath;
    if (item.matches('.jv-note,.jv-scoped-note')) return 'note:' + item.dataset.noteId;
    return '';
  },
  mapDropTarget(event, drag) {
    const dragItem = drag.el ? (drag.kind === 'task' ? drag.el : this.mapItem(drag.el)) : null;
    const head = event.target?.closest?.('.jv-tree-root,.jv-mind-domain-head,.jv-col-head,.jv-card-row,.jv-note-head');
    if (head?.closest('.jv-drop-ghost') || event.target?.closest?.('.jv-drop-ghost')) return this.mapGhostTarget;
    if (!head) return this.mapGapTarget(event, drag, dragItem);
    const node = head.matches('.jv-card-row') ? head.closest('.jv-card') : head, item = this.mapItem(node);
    if (!item) return null;
    if (dragItem && (dragItem === item || dragItem.contains(item))) return null;
    const r = head.getBoundingClientRect(), rel = r.height ? (event.clientY - r.top) / r.height : 0.5, kind = node.dataset.kind;
    const asChild = () => {
      const ref = this.mapRef(item);
      if (!this.mapDropAllowed(drag.kind, ref.kind)) return null;
      if (item.matches('.jv-tree-root')) {
        const box = this.mapChildBox(item, false);
        const side = box?.classList?.contains('is-left') ? 'left' : 'right';
        return {parentItem: item, parentRef: ref, refEl: null, box, side, isSibling: false, id: ref.kind + ':' + ref.key + '|' + side + '|end'};
      }
      return {parentItem: item, parentRef: ref, refEl: null, isSibling: false, id: ref.kind + ':' + ref.key + '|end'};
    };
    const asSibling = after => {
      const parentItem = this.mapParentItem(item); if (!parentItem) return null;
      const ref = this.mapRef(parentItem); if (!this.mapDropAllowed(drag.kind, ref.kind)) return null;
      const isScopedTop = parentItem.matches('.jv-tree-root');
      let refEl = after ? item.nextElementSibling : item;
      while (refEl && (refEl === dragItem || refEl.classList.contains('jv-drop-ghost') || refEl.classList.contains('jv-scoped-unassigned') || !this.mapItemKey(refEl))) refEl = refEl.nextElementSibling;
      const box = isScopedTop ? item.parentElement : null;
      const side = isScopedTop ? (box?.classList?.contains('is-left') ? 'left' : 'right') : null;
      return {parentItem, parentRef: ref, refEl, box, side, isSibling: true, id: ref.kind + ':' + ref.key + (side ? ':' + side : '') + '|' + (refEl ? this.mapItemKey(refEl) : 'end')};
    };
    if (kind === 'root' || kind === 'domain') return asChild();
    if (item.matches('.jv-scoped-cat,.jv-scoped-note') && drag.kind === 'task') return asChild();
    if (rel < 0.2) return asSibling(false) || asChild();
    if (rel > 0.8) return asSibling(true) || asChild();
    return asChild() || asSibling(rel >= 0.5);
  },
  mapGapTarget(event, drag, dragItem) {
    const box = event.target?.closest?.('.jv-cards,.jv-note-children,.jv-node-children,.jv-mind-categories,.jv-map-side'); if (!box) return null;
    const isSide = box.classList.contains('jv-map-side');
    if (isSide && !box.closest('.jv-scoped-tree')) return null;
    const scopedRoot = isSide ? box.closest('.jv-map-stage')?.querySelector(':scope > .jv-tree-root') : null;
    const parentItem = isSide ? (scopedRoot?.dataset?.scopeDomain ? scopedRoot : null) : box.parentElement;
    if (!parentItem || (dragItem && (dragItem === parentItem || dragItem.contains(parentItem)))) return null;
    const ref = this.mapRef(parentItem); if (!this.mapDropAllowed(drag.kind, ref.kind)) return null;
    const siblings = [...box.children].filter(c => c !== dragItem && !c.classList.contains('jv-scoped-unassigned') && this.mapItemKey(c) && this.mapItemKey(c) !== 'ghost');
    const anchorOf = c => c.matches('.jv-card') ? c.querySelector(':scope > .jv-card-row') || c : this.mapItemNode(c) || c;
    const refEl = siblings.find(c => { const a = anchorOf(c).getBoundingClientRect(); return event.clientY < a.top + a.height / 2; }) || null;
    const side = isSide ? (box.classList.contains('is-left') ? 'left' : 'right') : null;
    return {parentItem, parentRef: ref, refEl, box: isSide ? box : null, side, isSibling: true, id: ref.kind + ':' + ref.key + (side ? ':' + side : '') + '|' + (refEl ? this.mapItemKey(refEl) : 'end')};
  },
  showMapGhost(target) {
    if (this.mapGhostTarget?.id === target.id && Boolean(this.mapGhostTarget?.isSibling) === Boolean(target.isSibling)) return;
    this.mapGhostTarget = target;
    for (const n of this.contentEl.querySelectorAll('.is-drop-target')) n.classList.remove('is-drop-target');
    if (!target.isSibling) this.mapItemNode(target.parentItem)?.classList.add('is-drop-target');
    if (target.noGhost || target.parentItem.classList.contains('is-collapsed')) { this.mapGhost?.remove(); return; }
    if (!this.mapGhost) {
      this.mapGhost = target.parentItem.ownerDocument.createElement('div');
      this.mapGhost.className = 'jv-note jv-drop-ghost';
      this.mapGhost.setAttribute('aria-hidden', 'true');
      const h = this.mapGhost.ownerDocument.createElement('div');
      h.className = 'jv-note-head'; h.textContent = '放到这里';
      this.mapGhost.append(h);
    }
    this.mapGhost.classList.toggle('is-sibling-slot', Boolean(target.isSibling));
    const box = target.box || this.mapChildBox(target.parentItem);
    if (!box) { this.mapGhost?.remove(); return; }
    for (const hint of box.querySelectorAll?.(':scope > .jv-muted') || []) hint.remove();
    const beforeEl = target.refEl && target.refEl.parentElement === box
      ? target.refEl
      : (box.classList?.contains('jv-map-side') ? box.querySelector(':scope > .jv-scoped-unassigned') || null : null);
    if (this.mapGhost.style) {
      this.mapGhost.style.order = box.classList?.contains('jv-map-side')
        ? (beforeEl?.style?.order || '9998')
        : '';
    }
    box.insertBefore(this.mapGhost, beforeEl);
  },
  installMapDnD(map) {
    map.addEventListener('dragover', event => { if (this.mapDrag && !this.todoMoving) edgePanCanvas(this.todoMap, event); }, true);
    map.addEventListener('dragover', event => {
      const drag = this.mapDrag; if (!drag || this.todoMoving) return;
      const target = this.mapDropTarget(event, drag) || this.mapGhostTarget; if (!target) return;
      event.preventDefault(); if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      this.showMapGhost(target);
    });
    map.addEventListener('dragenter', event => { if (this.mapDrag && !this.todoMoving && (this.mapGhostTarget || this.mapDropTarget(event, this.mapDrag))) event.preventDefault(); });
    map.addEventListener('drop', async event => {
      const drag = this.mapDrag; if (!drag || this.todoMoving) return;
      const target = this.mapGhostTarget || this.mapDropTarget(event, drag); if (!target) return;
      event.preventDefault(); event.stopPropagation();
      this.showMapGhost(target);
      const isScopedRoot = target.parentItem.matches('.jv-tree-root') && Boolean(target.parentItem.dataset.scopeDomain);
      const dragKey = drag.kind + ':' + drag.key;
      let keys = null, sidesOrder = null;
      if (isScopedRoot) {
        const stage = target.parentItem.closest('.jv-map-stage');
        const rightBox = stage?.querySelector('.jv-map-side.is-right'), leftBox = stage?.querySelector('.jv-map-side.is-left');
        const activeBox = target.box || this.mapChildBox(target.parentItem, false);
        const collectSide = b => {
          const out = [];
          for (const ch of [...(b?.children || [])]) {
            if (ch.classList.contains('jv-scoped-unassigned')) continue;
            const k = this.mapItemKey(ch);
            if (k === 'ghost') out.push(dragKey);
            else if (k && k !== dragKey) out.push(k);
          }
          return out;
        };
        const rightKeys = collectSide(rightBox), leftKeys = collectSide(leftBox);
        if (!rightKeys.includes(dragKey) && !leftKeys.includes(dragKey)) (activeBox === leftBox ? leftKeys : rightKeys).push(dragKey);
        sidesOrder = {right: rightKeys, left: leftKeys};
        const activeKeys = activeBox === leftBox ? leftKeys : rightKeys;
        const allItems = [rightBox, leftBox].filter(Boolean).flatMap(b => [...b.children])
          .filter(ch => !ch.classList.contains('jv-scoped-unassigned') && !ch.classList.contains('jv-drop-ghost'))
          .sort((a, b) => (Number(a.style?.order) || 0) - (Number(b.style?.order) || 0));
        keys = allItems.map(ch => this.mapItemKey(ch)).filter(k => k && k !== dragKey);
        const idx = activeKeys.indexOf(dragKey);
        const nextInSide = activeKeys[idx + 1], prevInSide = idx > 0 ? activeKeys[idx - 1] : null;
        if (nextInSide && keys.includes(nextInSide)) keys.splice(keys.indexOf(nextInSide), 0, dragKey);
        else if (prevInSide && keys.includes(prevInSide)) keys.splice(keys.indexOf(prevInSide) + 1, 0, dragKey);
        else keys.push(dragKey);
      } else {
        const box = this.mapChildBox(target.parentItem);
        keys = [];
        for (const child of [...box.children]) { const k = this.mapItemKey(child); if (k === 'ghost') keys.push(dragKey); else if (k && k !== dragKey) keys.push(k); }
        if (!keys.includes(dragKey)) keys.push(dragKey);
      }
      this.clearTodoDrag();
      try { await this.applyMapDrop(drag, target.parentRef, keys, sidesOrder); } catch (error) { report(error); }
    });
  },
  async applyMapDrop(drag, parent, keys, sidesOrder = null) {
    const meta = this.mapMeta(), parentKey = parent.kind + ':' + parent.key, prevOrder = meta.order[parentKey];
    const prevRight = meta.order[parentKey + ':right'], prevLeft = meta.order[parentKey + ':left'];
    if (drag.kind === 'task' && drag.todo && parent.kind === 'category' && parent.key !== drag.todo.category) {
      const isBlux = drag.todo.external === 'bluxob' || isBluxPath?.(drag.todo.path);
      if (isBlux) { new Notice('BluxOb 卡片在原库保持项目目录不变；可挂到文字节点或领域下，或在 BluxOb 内移动。'); return; }
      if (isBluxCategory?.(parent.key)) { new Notice('不能把本库卡片直接移进 BluxOb 目录；可挂到导图节点下，或在 BluxOb 新建。'); return; }
    }
    if (drag.kind === 'task' && drag.todo && parent.kind === 'task' && (parent.key === drag.todo.path || !this.mapTaskPlacementOk(drag.todo.path, parent.key))) {
      new Notice('不能把卡片拖到它自己或子孙节点下面。');
      return;
    }
    if (Array.isArray(keys)) meta.order[parentKey] = keys;
    if (sidesOrder) { meta.order[parentKey + ':right'] = sidesOrder.right; meta.order[parentKey + ':left'] = sidesOrder.left; }
    if (drag.kind === 'note') {
      const note = (this.todoNotes || []).find(n => n.id === drag.key); if (!note) return;
      if (parent.kind === 'note' && !this.mapNoteRefOk(note.id, parent)) {
        new Notice('不能把节点拖到它自己或子节点下面。');
        return;
      }
      const before = note.parent, dragKey = 'note:' + note.id, removedFromOld = [];
      if (before && (before.kind !== parent.kind || before.key !== parent.key)) {
        const oldKey = before.kind + ':' + before.key;
        for (const k of [oldKey, oldKey + ':right', oldKey + ':left']) {
          if (Array.isArray(meta.order[k]) && meta.order[k].includes(dragKey)) {
            removedFromOld.push([k, [...meta.order[k]]]);
            meta.order[k] = meta.order[k].filter(x => x !== dragKey);
            if (!meta.order[k].length) delete meta.order[k];
          }
        }
      }
      note.parent = {kind: parent.kind, key: parent.key};
      try { await this.saveMapNotes(); } catch (error) {
        note.parent = before;
        if (prevOrder) meta.order[parentKey] = prevOrder; else delete meta.order[parentKey];
        if (sidesOrder) {
          if (prevRight) meta.order[parentKey + ':right'] = prevRight; else delete meta.order[parentKey + ':right'];
          if (prevLeft) meta.order[parentKey + ':left'] = prevLeft; else delete meta.order[parentKey + ':left'];
        }
        for (const [k, list] of removedFromOld) meta.order[k] = list;
        throw error;
      }
      this.todoSel = {kind: 'note', key: note.id};
      const changed = this.todoCollapsed?.delete(parentKey) || this.todoCollapsed?.delete(parent.key);
      if (changed) this.persistCollapsed('todo');
      this.render(); return;
    }
    if (drag.kind === 'category') {
      const cat = drag.key, natural = this.naturalDomain(cat);
      if (parent.key === natural) delete meta.categoryDomains[cat]; else meta.categoryDomains[cat] = parent.key;
      await this.saveMapNotes(); this.applyCustomDomains(); this.todoSel = {kind: 'category', key: cat}; this.render(); return;
    }
    const todo = drag.todo; if (!todo) return;
    if (parent.kind === 'task') meta.placements[todo.path] = 'task:' + parent.key;
    else if (parent.kind === 'note') meta.placements[todo.path] = parent.key;
    else if (parent.kind === 'domain') meta.placements[todo.path] = 'domain:' + parent.key;
    else delete meta.placements[todo.path];
    if (parent.kind === 'category' && parent.key !== todo.category) {
      const orderedPaths = (this.todos || []).filter(t => t.category === parent.key && t.path !== todo.path).map(t => t.path).concat(todo.path), oldKey = 'task:' + todo.path;
      this.todoMoving = true;
      try {
        await this.saveMapNotes();
        const moved = await this.plugin.todos.move(todo, {category: parent.key, orderedPaths});
        const newPath = moved?.path || todo.path;
        if (newPath !== todo.path) { meta.order[parentKey] = keys.map(k => k === oldKey ? 'task:' + newPath : k); await this.saveMapNotes(); }
        new Notice('卡片已移到「' + parent.key + '」');
        this.pendingRefresh = false; this.todoSel = {kind: 'task', key: newPath};
        await this.refresh(['todos']);
      } finally { this.todoMoving = false; if (this.pendingRefresh) this.scheduleRefresh(['todos']); }
      return;
    }
    if ((parent.kind === 'task' || parent.kind === 'note') && this.todoCollapsed?.delete(parentKey)) this.persistCollapsed('todo');
    await this.saveMapNotes();
    if (parent.kind !== 'category') new Notice(parent.kind === 'domain' ? '已挂到这个领域下（待整理，文件还在原处）' : '已挂到这个节点下（文件位置不变）');
    this.todoSel = {kind: 'task', key: todo.path};
    this.render();
  },
  installMapDragSource(node, payload) {
    node.draggable = true;
    node.addEventListener('dragstart', event => {
      if (this.todoMoving) { event.preventDefault(); return; }
      event.stopPropagation();
      this.draggedTodo = null; this.draggedMapNode = payload; this.mapDrag = {...payload, el: node};
      node.classList.add('is-dragging');
      this.todoMap?.map?.classList.add('is-dragging-map');
      if (event.dataTransfer) { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', payload.key); }
    });
    node.addEventListener('dragend', () => this.clearTodoDrag());
  },
  clearTodoDrag() {
    this.todoMap?.map?.classList.remove('is-dragging-map');
    this.draggedTodo = null; this.draggedMapNode = null; this.mapDrag = null;
    this.mapGhost?.remove(); this.mapGhost = null; this.mapGhostTarget = null;
    this.dragPlaceholder?.remove(); this.dragPlaceholder = null;
    for (const node of this.contentEl.querySelectorAll('.is-dragging')) node.classList.remove('is-dragging');
    for (const node of this.contentEl.querySelectorAll('.is-drop-target')) node.classList.remove('is-drop-target');
    if (this.pendingRefresh && !this.todoMoving) this.scheduleRefresh();
  },
  installTodoDrag(card, todo) {
    card.draggable = true;
    card.addEventListener('dragstart', event => {
      if (this.todoMoving) { event.preventDefault(); return; }
      event.stopPropagation();
      this.draggedTodo = todo; this.draggedMapNode = null; this.mapDrag = {kind: 'task', key: todo.path, todo, el: card};
      card.classList.add('is-dragging');
      this.todoMap?.map?.classList.add('is-dragging-map');
      if (event.dataTransfer) { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', todo.path); }
    });
    card.addEventListener('dragend', () => this.clearTodoDrag());
  },
  mapLabel(todo) { return todo?.label ? this.mapMeta().labels.find(l => l.id === todo.label) || null : null; },
  mapAlias(key, fallback) { return this.mapMeta().aliases[key] || fallback; },
  mapTaskPlacementOk(childPath, parentPath) {
    if (!childPath || !parentPath || childPath === parentPath) return false;
    const meta = this.mapMeta(), visited = new Set([childPath]);
    let ref = {kind: 'task', key: parentPath};
    for (let guard = 0; ref && guard < 100; guard++) {
      if (ref.kind === 'task') {
        if (visited.has(ref.key)) return false;
        visited.add(ref.key);
        const v = meta.placements[ref.key];
        if (!v || v.startsWith('domain:')) return true;
        ref = v.startsWith('task:') ? {kind: 'task', key: v.slice(5)} : {kind: 'note', key: v};
      } else if (ref.kind === 'note') {
        ref = (this.todoNotes || []).find(n => n.id === ref.key)?.parent || null;
      } else {
        return true;
      }
    }
    return false;
  },
  mapPlacementRoot(todo) {
    if (!todo?.path) return null;
    const placements = this.mapMeta().placements || {}, notes = this.todoNotes || [], todos = this.todos || [];
    const seenTasks = new Set([todo.path]), seenNotes = new Set();
    const parseRef = v => v.startsWith('domain:') ? {kind: 'domain', key: v.slice(7)} : v.startsWith('task:') ? {kind: 'task', key: v.slice(5)} : {kind: 'note', key: v};
    let v = placements[todo.path];
    if (!v) return null;
    let ref = parseRef(v);
    if (ref.kind === 'domain' && !this.allDomains({withInbox: true}).some(d => d.id === ref.key)) return null;
    if (ref.kind === 'note' && !notes.some(n => n.id === ref.key)) return null;
    if (ref.kind === 'task' && !todos.some(t => t.path === ref.key)) return null;
    for (let guard = 0; ref && guard < 100; guard++) {
      if (ref.kind === 'domain' || ref.kind === 'category') return ref;
      if (ref.kind === 'note') {
        if (seenNotes.has(ref.key)) return null;
        seenNotes.add(ref.key);
        ref = notes.find(n => n.id === ref.key)?.parent || null;
      } else if (ref.kind === 'task') {
        if (seenTasks.has(ref.key)) return null;
        seenTasks.add(ref.key);
        const parentTodo = todos.find(x => x.path === ref.key);
        if (!parentTodo) return null;
        const pv = placements[parentTodo.path];
        if (!pv) return {kind: 'unplaced-task', todo: parentTodo};
        ref = parseRef(pv);
      } else {
        return null;
      }
    }
    return null;
  },
  matchesTodoScope(scope, todo) {
    const cfg = TODO_SCOPES[scope];
    if (!cfg || !todo) return false;
    const dom = this.scopedDomainObj?.(scope) || null;
    const root = this.mapPlacementRoot(todo);
    if (root) {
      if (root.kind === 'domain') {
        if (scope === 'snc' && root.key === 'research' && (!dom || dom.id === 'research')) return cfg.matchTodo(todo, dom);
        return root.key === (dom?.id || cfg.fallbackDomainId);
      }
      if (root.kind === 'category') return cfg.matchCategory(root.key);
      if (root.kind === 'unplaced-task') return cfg.matchTodo(root.todo, dom);
    }
    return cfg.matchTodo(todo, dom);
  },
  mapPlacement(todo) {
    const v = this.mapMeta().placements[todo.path]; if (!v) return null;
    if (v.startsWith('domain:')) { const id = v.slice(7); return this.allDomains({withInbox: true}).some(d => d.id === id) ? {kind: 'domain', key: id} : null; }
    if (v.startsWith('task:')) {
      const path = v.slice(5), pool = this.mapVisible || this.todos || [];
      if (!path || !pool.some(t => t.path === path)) return null;
      return this.mapTaskPlacementOk(todo.path, path) ? {kind: 'task', key: path} : null;
    }
    return (this.todoNotes || []).some(n => n.id === v) ? {kind: 'note', key: v} : null;
  },
  mapPlacedNote(todo) { const ref = this.mapPlacement(todo); return ref?.kind === 'note' ? ref.key : null; },
  mapPlacedUnder(kind, key) { return (this.mapVisible || []).filter(t => { const ref = this.mapPlacement(t); return ref && ref.kind === kind && ref.key === key; }); },
  renderOrdered(parentKey, entries) {
    const list = this.mapMeta().order[parentKey] || [], at = new Map(list.map((k, i) => [k, i]));
    entries.map((e, i) => [e, at.has(e.key) ? at.get(e.key) : list.length + i]).sort((a, b) => a[1] - b[1]).forEach(([e]) => e.render());
  },
  async placeTodoUnderNote(todo, noteId, {render = true} = {}) {
    const placements = this.mapMeta().placements;
    if (noteId) placements[todo.path] = noteId; else delete placements[todo.path];
    await this.saveMapNotes();
    if (noteId) this.todoSel = {kind: 'task', key: todo.path};
    if (render) { new Notice(noteId ? '已挂到这个节点下（文件位置不变）' : '已放回分类'); this.render(); }
  },
  async proposeDomain() {
    if (!Array.isArray(this.todoNotes)) { report(new Error('待办/导图节点.json 读取失败，先修好这个文件再新建领域。')); return; }
    const meta = this.mapMeta(), palette = ['#c9a227', '#3f88c5', '#d1495b', '#2a9d8f', '#8d6a9f', '#e07a5f', '#5c946e', '#6c757d'], used = new Set(meta.domains.map(d => d.color));
    const id = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    const domain = {id, name: '新领域', prefixes: [], color: palette.find(c => !used.has(c)) || palette[meta.domains.length % palette.length], proposed: true};
    meta.domains.push(domain);
    try { await this.saveMapNotes(); } catch (error) { meta.domains.pop(); throw error; }
    this.todoSel = {kind: 'domain', key: id}; this.render();
    const node = this.findMapNode({kind: 'domain', key: id});
    if (node) { this.mapSelect(node); this.editMapAlias(node); }
  },
  async deleteProposedDomain(id) {
    const meta = this.mapMeta(), d = meta.domains.find(x => x.id === id); if (!d) return;
    const notes = (this.todoNotes || []).filter(n => n.parent?.kind === 'domain' && n.parent.key === id);
    if (!window.confirm(`删除提议的领域「${d.name}」${notes.length ? `和它下面的 ${notes.length} 个节点` : ''}？卡片文件不受影响。`)) return;
    const ids = new Set();
    for (const n of notes) for (const x of this.mapNoteDescendants(n.id)) ids.add(x);
    for (const [path, nid] of Object.entries(meta.placements)) if (ids.has(nid) || nid === 'domain:' + id) delete meta.placements[path];
    this.todoNotes = this.todoNotes.filter(n => !ids.has(n.id));
    meta.domains = meta.domains.filter(x => x !== d);
    await this.saveMapNotes(); this.todoSel = {kind: 'root', key: 'root'}; this.render();
  },
  mapAliasTarget(node) {
    const kind = node.dataset.kind;
    if (kind === 'root') { const sc = node.dataset.scope; return sc ? {key: 'root:' + sc, name: TODO_SCOPES[sc]?.title || sc, label: node.querySelector('strong')} : {key: 'root', name: '待办', label: node.querySelector('strong')}; }
    if (kind === 'domain') {
      const d = this.allDomains().find(x => x.id === node.dataset.domain); if (!d) return null;
      const t = node.querySelector('.jv-mind-domain-toggle');
      return {key: 'domain:' + d.id, name: d.name, label: t?.children?.[t.children.length - 1] || t, ...(d.custom ? {custom: d} : {})};
    }
    if (kind === 'category') {
      const t = node.querySelector('.jv-mind-domain-toggle');
      return {key: 'category:' + node.dataset.category, name: node.dataset.category, label: node.querySelector('.jv-col-name') || t?.children?.[t.children.length - 1] || t};
    }
    return null;
  },
  editMapAlias(node) {
    const target = this.mapAliasTarget(node); if (!target?.label) return;
    if (!Array.isArray(this.todoNotes)) { report(new Error('待办/导图节点.json 读取失败，先修好这个文件再改显示名。')); return; }
    if (target.custom) return this.mapInput(target.label, target.custom.name, async text => {
      const d = this.mapMeta().domains.find(x => x.id === target.custom.id);
      if (!d || text === d.name) return;
      d.name = text.slice(0, 30); await this.saveMapNotes(); this.render();
    });
    return this.mapInput(target.label, this.mapAlias(target.key, target.name), async text => {
      const aliases = this.mapMeta().aliases;
      if (text === target.name) delete aliases[target.key]; else aliases[target.key] = text;
      await this.saveMapNotes(); this.render();
    });
  },
  async completeCategory(cat) {
    const open = (this.todos || []).filter(t => t.category === cat && isOpen(t));
    if (!open.length) { new Notice('这个分类没有未完成的卡片。'); return; }
    if (!window.confirm(`把「${cat}」里 ${open.length} 张未完成的卡片都标为完成？`)) return;
    this.todoMutating = true; let done = 0;
    try { for (const t of open) { await this.plugin.todos.setStatus(t, 'done'); t.status = 'done'; done++; } }
    finally { this.todoMutating = false; this.pendingRefresh = false; }
    new Notice(`已完成 ${done} 张卡片`);
    await this.refresh(['todos']);
  },
  async deleteCategory(cat) {
    const meta = this.mapMeta();
    if (!meta.removedCategories.includes(cat)) meta.removedCategories.push(cat);
    delete meta.categoryDomains[cat];
    await this.saveMapNotes();
    const left = (this.todos || []).filter(t => t.category === cat && isOpen(t) && !this.mapPlacement(t)).length;
    new Notice(left ? `分类已从导图删除，${left} 张卡片放到了「待安置」` : '分类已从导图删除');
    this.todoSel = null; this.render();
  },
  async deleteDomain(id) {
    const meta = this.mapMeta(), d = meta.domains.find(x => x.id === id);
    if (d?.proposed) return this.deleteProposedDomain(id);
    if (!meta.removedDomains.includes(id)) meta.removedDomains.push(id);
    for (const [cat, dom] of Object.entries(meta.categoryDomains)) if (dom === id) delete meta.categoryDomains[cat];
    for (const [path, v] of Object.entries(meta.placements)) if (v === 'domain:' + id) delete meta.placements[path];
    await this.saveMapNotes(); this.applyCustomDomains();
    new Notice('领域已从导图删除；没安排去处的卡片在「待安置」');
    this.todoSel = null; this.render();
  },
  async restoreRemoved() {
    const meta = this.mapMeta(); meta.removedDomains = []; meta.removedCategories = [];
    await this.saveMapNotes(); this.applyCustomDomains();
    new Notice('已恢复导图里删掉的领域和分类');
    this.render();
  },
  mapNodeMenu(node, event) {
    const menu = new Menu(), kind = node.dataset.kind;
    menu.addItem(i => i.setTitle('改显示名').setIcon('pencil').onClick(() => this.editMapAlias(node)));
    if (kind === 'root' && node.dataset.scope) menu.addItem(i => i.setTitle('新建分支节点').setIcon('plus').onClick(() => this.mapDraftScopedNote(null)));
    else if (kind === 'root' || kind === 'domain') menu.addItem(i => i.setTitle('新建领域（提议）').setIcon('plus').onClick(() => this.proposeDomain().catch(report)));
    if (kind === 'domain' && node.dataset.domain !== 'inbox') menu.addItem(i => i.setTitle('从导图删除这个领域').setIcon('trash-2').onClick(() => this.deleteDomain(node.dataset.domain).catch(report)));
    const meta = this.mapMeta();
    if (kind === 'root' && (meta.removedDomains.length || meta.removedCategories.length)) {
      menu.addItem(i => i.setTitle(`恢复删掉的领域和分类（${meta.removedDomains.length + meta.removedCategories.length}）`).setIcon('rotate-ccw').onClick(() => this.restoreRemoved().catch(report)));
    }
    if (kind === 'category') {
      const cat = node.dataset.category, open = (this.todos || []).filter(t => t.category === cat && isOpen(t)).length;
      menu.addSeparator();
      menu.addItem(i => i.setTitle(`整组标为完成（${open} 张）`).setIcon('check-check').setDisabled?.(!open).onClick(() => this.completeCategory(cat).catch(report)));
      menu.addItem(i => i.setTitle('从导图删除这个分类').setIcon('trash-2').onClick(() => this.deleteCategory(cat).catch(report)));
    }
    menu.showAtMouseEvent(event);
  },
  mapNoteMenu(note, event) {
    const menu = new Menu();
    const firstLink = typeof tokenizeInlineLinks === 'function' ? tokenizeInlineLinks(note.text).find(t => t.type !== 'text') : null;
    if (firstLink) menu.addItem(i => i.setTitle(`打开链接：${firstLink.label}`).setIcon('external-link').onClick(() => Promise.resolve(openInlineLink(this.app, firstLink, TODO_SCOPES[this.currentDoneScope()]?.linkSourcePath || '')).catch(report)));
    if (note.done && this.taskFilter === 'open') {
      const hidden = this.isDoneHidden('note:' + note.id, this.currentDoneScope());
      menu.addItem(i => i.setTitle(hidden ? '取消隐藏（Ctrl+E）' : '隐藏此已完成项（Ctrl+E）').setIcon(hidden ? 'eye' : 'eye-off').onClick(() => this.toggleDoneHidden({note, scope: this.currentDoneScope(), immediate: true})));
    }
    menu.addItem(i => i.setTitle(note.done ? '恢复为未完成' : '标为完成').setIcon(note.done ? 'rotate-ccw' : 'check').onClick(() => this.toggleMapNoteDone(note).catch(report)));
    menu.addItem(i => i.setTitle('编辑文字').setIcon('pencil').onClick(() => { const node = this.findMapNode({kind: 'note', key: note.id}); if (node) { this.mapSelect(node); this.mapEdit(); } }));
    menu.addItem(i => i.setTitle('新建子卡片').setIcon('file-plus').onClick(() => this.createTodoUnderNote(note)));
    menu.addItem(i => i.setTitle('转为任务卡片').setIcon('file-plus-2').onClick(() => this.convertMapNote(note)));
    menu.addSeparator();
    menu.addItem(i => i.setTitle('删除节点').setIcon('trash-2').onClick(() => this.deleteMapNote(note).catch(report)));
    if (event?.clientX != null) menu.showAtMouseEvent(event);
    else { const r = this.findMapNode({kind: 'note', key: note.id})?.getBoundingClientRect(); menu.showAtPosition({x: r?.left || 0, y: r?.bottom || 0}); }
  },
  mapTaskMenu(todo, event) {
    const menu = new Menu();
    if (todo.status === 'done' && this.taskFilter === 'open') {
      const hidden = this.isDoneHidden(todo.path, this.currentDoneScope());
      menu.addItem(i => i.setTitle(hidden ? '取消隐藏（Ctrl+E）' : '隐藏此已完成项（Ctrl+E）').setIcon(hidden ? 'eye' : 'eye-off').onClick(() => this.toggleDoneHidden({todo, scope: this.currentDoneScope(), immediate: true})));
      menu.addItem(i => i.setTitle('恢复为未完成').setIcon('rotate-ccw').onClick(() => this.changeTodoStatus(todo, 'todo').catch(report)));
      menu.addSeparator();
    } else if (isOpen(todo)) {
      menu.addItem(i => i.setTitle('标为完成').setIcon('check').onClick(() => this.changeTodoStatus(todo, 'done').catch(report)));
      if (this.todoMap?.active?.()) menu.addItem(i => i.setTitle('新建子节点（Tab）').setIcon('plus').onClick(() => this.mapAdd('child')));
      menu.addSeparator();
    } else {
      menu.addItem(i => i.setTitle('恢复为未完成').setIcon('rotate-ccw').onClick(() => this.changeTodoStatus(todo, 'todo').catch(report)));
      menu.addSeparator();
    }
    menu.addItem(i => i.setTitle(todo.canvas ? '打开思考画布' : '创建思考画布').setIcon('pen-tool').onClick(() => this.openTodoCanvas(todo).catch(report)));
    menu.addItem(i => i.setTitle('分屏打开思考画布').setIcon('columns-2').onClick(() => this.openTodoCanvas(todo, { split: true }).catch(report)));
    menu.addItem(i => i.setTitle('打开卡片详情').setIcon('panel-right-open').onClick(() => new TodoDetailModal(this, todo).open()));
    if (event?.clientX != null) menu.showAtMouseEvent(event);
    else { const r = this.findMapNode({kind: 'task', key: todo.path})?.getBoundingClientRect(); menu.showAtPosition({x: r?.left || 0, y: r?.bottom || 0}); }
  },

  todoMindDomain(parent, domain, groups, cols) {
    const key = 'domain:' + domain.id, collapsed = this.todoCollapsed.has(key);
    const wrap = el(parent, 'section', 'jv-mind-domain is-' + domain.id + (domain.custom ? ' is-custom' : '') + (domain.proposed ? ' is-proposal' : ''));
    wrap.dataset.domain = domain.id;
    if (domain.color) wrap.style.setProperty('--jv-mind-color', domain.color);
    if (collapsed) wrap.classList.add('is-collapsed');
    const head = el(wrap, 'header', 'jv-mind-domain-head'); head.dataset.kind = 'domain'; head.dataset.domain = domain.id;
    const total = groups.reduce((sum, [, items]) => sum + items.length, 0);
    let toggle, fold;
    const flip = () => {
      const next = !this.todoCollapsed.has(key);
      if (next) this.todoCollapsed.add(key); else this.todoCollapsed.delete(key);
      this.persistCollapsed('todo');
      wrap.classList.toggle('is-collapsed', next);
      toggle.setAttribute('aria-expanded', String(!next));
      toggle.setAttribute('aria-label', (next ? '展开' : '折叠') + '领域 ' + domain.name);
      fold.setAttribute('aria-label', (next ? '展开' : '折叠') + '领域 ' + domain.name);
      const glyph = toggle.querySelector('.life-icon'); if (glyph) setIcon(glyph, next ? 'chevron-right' : 'chevron-down');
    };
    toggle = btn(head, this.mapAlias('domain:' + domain.id, domain.name), flip, 'jv-mind-domain-toggle', collapsed ? 'chevron-right' : 'chevron-down');
    toggle.setAttribute('aria-expanded', String(!collapsed)); toggle.setAttribute('aria-label', (collapsed ? '展开' : '折叠') + '领域 ' + domain.name);
    el(head, 'span', 'jv-mind-domain-count', domain.proposed ? '提议' : String(total));
    fold = btn(head, '', flip, 'jv-map-fold'); fold.dataset.count = String(total); fold.setAttribute('aria-label', (collapsed ? '展开' : '折叠') + '领域 ' + domain.name);
    const categories = el(wrap, 'div', 'jv-mind-categories');
    this.renderOrdered('domain:' + domain.id, [
      ...groups.map(([cat, items]) => ({key: 'category:' + cat, render: () => this.todoMindColumn(categories, cat, items, cols)})),
      ...(domain.inbox ? this.mapInbox || [] : []).map(todo => ({key: 'task:' + todo.path, render: () => { const card = this.todoCard(categories, todo, true); this.installTodoDrag(card, todo, cols); }})),
      ...this.mapPlacedUnder('domain', domain.id).map(todo => ({key: 'task:' + todo.path, render: () => { const card = this.todoCard(categories, todo, true); card.classList.add('is-moved'); card.title = '待整理：说「update todo」时 Agent 会把这张卡移到这个领域'; this.installTodoDrag(card, todo, cols); }})),
      ...this.mapNotesUnder('domain', domain.id).map(note => ({key: 'note:' + note.id, render: () => this.renderMapNote(categories, note)}))
    ]);
    return wrap;
  },
  todoMindColumn(parent, cat, items, cols) {
    const col = el(parent, 'section', 'jv-column jv-mind-column'); col.dataset.category = cat;
    const collapsed = this.todoCollapsed.has(cat);
    if (collapsed) col.classList.add('is-collapsed');
    const hd = el(col, 'header', 'jv-col-head'); hd.dataset.kind = 'category'; hd.dataset.category = cat;
    const toggle = btn(hd, '', () => {
      const next = !this.todoCollapsed.has(cat);
      if (next) this.todoCollapsed.add(cat); else this.todoCollapsed.delete(cat);
      this.persistCollapsed('todo');
      col.classList.toggle('is-collapsed', next);
      toggle.setAttribute('aria-expanded', String(!next));
      toggle.setAttribute('aria-label', (next ? '展开' : '折叠') + '分类 ' + cat);
      const glyph = toggle.querySelector('.life-icon'); if (glyph) setIcon(glyph, next ? 'chevron-right' : 'chevron-down');
    }, 'jv-col-toggle', collapsed ? 'chevron-right' : 'chevron-down');
    toggle.dataset.count = String(items.length); toggle.setAttribute('aria-expanded', String(!collapsed)); toggle.setAttribute('aria-label', (collapsed ? '展开' : '折叠') + '分类 ' + cat);
    const colName = el(hd, 'span', 'jv-col-name', this.mapAlias('category:' + cat, cat));
    if (colName.textContent !== cat) colName.title = cat;
    el(hd, 'span', 'jv-col-count', String(items.filter(t => !this.mapPlacement(t)).length));
    btn(hd, '', () => new TodoCreateModal(this, {category: cat}).open(), 'jv-icon-btn', 'plus').setAttribute('aria-label', '在 ' + cat + ' 新建');
    this.installMapDragSource(hd, {kind: 'category', key: cat});
    if (this.mapMeta().categoryDomains[cat]) { col.classList.add('is-moved'); hd.title = '待整理：说「update todo」时 Agent 会把文件夹移到这个领域'; }
    const cards = el(col, 'div', 'jv-cards');
    if (!items.length) el(cards, 'p', 'jv-muted', '暂无卡片');
    this.renderOrdered('category:' + cat, [
      ...items.filter(item => !this.mapPlacement(item)).map(item => ({key: 'task:' + item.path, render: () => { const card = this.todoCard(cards, item, true); this.installTodoDrag(card, item, cols); }})),
      ...this.mapNotesUnder('category', cat).map(note => ({key: 'note:' + note.id, render: () => this.renderMapNote(cards, note)}))
    ]);
  },
  installBoardScroll(cols) {
    cols.addEventListener('wheel', event => {
      if (cols.classList.contains('jv-task-tree') || event.ctrlKey || event.metaKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      const inner = event.target.closest?.('.jv-cards');
      const dy = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? cols.clientWidth : 1);
      if (!event.shiftKey && inner && inner.scrollHeight > inner.clientHeight + 1 && ((dy > 0 && inner.scrollTop + inner.clientHeight < inner.scrollHeight - 1) || (dy < 0 && inner.scrollTop > 0))) return;
      const before = cols.scrollLeft; cols.scrollLeft += dy; if (cols.scrollLeft !== before) event.preventDefault();
    }, {passive: false});
    cols.addEventListener('keydown', event => {
      if (event.target !== cols) return;
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') { event.preventDefault(); cols.scrollLeft += (event.key === 'ArrowRight' ? 1 : -1) * 310; }
    });
  },

  timeline(body) {
    body.classList.add('jv-board-page');
    const h = el(body, 'header', 'jv-board-head');
    el(el(h, 'div', ''), 'h1', 'jv-greet', '时间轴');
    const actions = el(h, 'div', 'jv-actions');
    this.todoViewSwitch(actions, 'timeline');
    btn(actions, '新建待办', () => new TodoCreateModal(this).open(), 'jv-btn is-primary', 'plus');
    let target;
    this.todoFilters(body, () => draw());
    target = el(body, 'div', 'life-timeline');
    const draw = () => {
      target.empty();
      const list = this.filteredTodos(), {entries, datedCount, milestoneCount, undated} = buildTimelineEntries(list);
      const parts = [`${datedCount} 项有截止日期`];
      if (milestoneCount) parts.push(`${milestoneCount} 项必然节点`);
      parts.push(`${undated.length} 项未设日期`);
      const status = el(target, 'p', 'life-status', parts.join(' · '));
      status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
      if (!list.length) { el(target, 'p', 'life-empty', '没有符合条件的待办。'); return; }
      let groupKey = '', dayKey = '', monthEl, events;
      for (const entry of entries) {
        const todo = entry.todo;
        if (groupKey !== entry.groupKey) {
          groupKey = entry.groupKey; dayKey = '';
          monthEl = el(target, 'section', 'life-timeline-month' + (entry.isSequence ? ' is-sequence' : ''));
          el(monthEl, 'h2', 'life-timeline-month-title', entry.groupLabel);
        }
        if (entry.kind === 'due') {
          if (dayKey !== todo.due) {
            dayKey = todo.due;
            const row = el(monthEl, 'div', 'life-timeline-day ' + dueTone(todo.due));
            const date = el(row, 'div', 'life-timeline-date');
            el(date, 'strong', '', todo.due.slice(5)); el(date, 'span', '', dueLabel(todo.due));
            events = el(row, 'div', 'life-timeline-events');
          }
          const item = btn(events, '', e => this.openTimelineTodo(e, todo), 'life-timeline-event ' + dueTone(todo.due));
          item.dataset.todoPath = todo.path;
          el(item, 'span', 'life-timeline-event-title', todo.title);
          el(item, 'span', 'life-timeline-event-meta', `${todo.category} · ${STATUS_LABEL[todo.status]}`);
          this.addTimelineCanvasBadge(item, todo);
        } else {
          const mKey = 'm:' + (todo.window || ('#' + todo.stageOrder));
          if (dayKey !== mKey) {
            dayKey = mKey;
            const row = el(monthEl, 'div', 'life-timeline-day is-milestone');
            const date = el(row, 'div', 'life-timeline-date');
            el(date, 'strong', '', todo.window || `第 ${todo.stageOrder} 步`);
            el(date, 'span', '', '必然节点');
            events = el(row, 'div', 'life-timeline-events');
          }
          const item = btn(events, '', e => this.openTimelineTodo(e, todo), 'life-timeline-event is-milestone');
          item.dataset.todoPath = todo.path;
          el(item, 'span', 'life-timeline-event-title', todo.title);
          el(item, 'span', 'life-timeline-event-meta', `${todo.category} · ${STATUS_LABEL[todo.status]}`);
          this.addTimelineCanvasBadge(item, todo);
        }
      }
      if (undated.length) this.undatedBuckets(target, undated);
    };
    draw();
  },

  undatedBuckets(target, undated) {
    const section = el(target, 'details', 'life-timeline-undated');
    section.open = this.undatedOpen !== false;
    section.addEventListener('toggle', () => { this.undatedOpen = section.open; });
    el(section, 'summary', '', `未设日期 · ${undated.length} 项`);
    const grid = el(section, 'div', 'life-bucket-grid');
    const clear = () => { for (const g of grid.querySelectorAll('.life-bucket')) g.classList.remove('is-drop'); };
    for (const bucket of BUCKETS) {
      const items = sortByPriority(undated.filter(t => (t.bucket || '') === bucket.id));
      const group = el(grid, 'section', 'life-bucket' + (bucket.id ? ' is-' + bucket.id : ' is-unsorted'));
      group.dataset.bucket = bucket.id;
      group.title = bucket.hint;
      const head = el(group, 'header', 'life-bucket-head');
      el(head, 'strong', '', bucket.label);
      el(head, 'span', 'life-bucket-count', String(items.length));
      const list = el(group, 'div', 'life-timeline-events life-bucket-list');
      for (const todo of items) {
        const wrap = el(list, 'div', 'life-bucket-item'), item = btn(wrap, '', e => this.openTimelineTodo(e, todo), 'life-timeline-event');
        item.dataset.todoPath = todo.path; item.draggable = true;
        el(item, 'span', 'life-timeline-event-title', todo.title);
        el(item, 'span', 'life-timeline-event-meta', todo.category);
        this.addTimelineCanvasBadge(item, todo);
        item.addEventListener('dragstart', event => { this.draggedBucketTodo = todo; event.dataTransfer?.setData?.('text/plain', todo.path); item.classList.add('is-dragging'); });
        item.addEventListener('dragend', () => { this.draggedBucketTodo = null; item.classList.remove('is-dragging'); clear(); });
        if (!bucket.id) {
          const quick = el(wrap, 'div', 'life-bucket-quick');
          for (const choice of BUCKETS.filter(b => b.id)) {
            const b = btn(quick, choice.label, () => this.changeTodoBucket(todo, choice.id), 'life-chip');
            b.title = choice.hint;
          }
        }
      }
      if (!items.length) el(list, 'p', 'life-bucket-empty', '拖入此处');
      group.addEventListener('dragover', event => { if (!this.draggedBucketTodo) return; event.preventDefault(); clear(); group.classList.add('is-drop'); });
      group.addEventListener('dragleave', event => { if (!group.contains(event.relatedTarget)) group.classList.remove('is-drop'); });
      group.addEventListener('drop', async event => {
        const todo = this.draggedBucketTodo; if (!todo) return;
        event.preventDefault(); this.draggedBucketTodo = null; clear();
        if ((todo.bucket || '') === bucket.id) return;
        try { await this.changeTodoBucket(todo, bucket.id); } catch (error) { report(error); }
      });
    }
  },

  matrix(body) {
    body.classList.add('jv-board-page', 'is-matrix-page');
    body.closest?.('.life-main')?.classList.add('is-fixed');
    if (!body.dataset.wheelLock) {
      body.dataset.wheelLock = '1';
      body.addEventListener('wheel', event => { if (!event.target.closest?.('input,textarea,select')) event.preventDefault(); }, {passive: false});
    }
    const h = el(body, 'header', 'jv-board-head');
    el(el(h, 'div', ''), 'h1', 'jv-greet', '四象限');
    const actions = el(h, 'div', 'jv-actions');
    this.todoViewSwitch(actions, 'matrix');
    btn(actions, '新建待办', () => new TodoCreateModal(this).open(), 'jv-btn is-primary', 'plus');
    let target;
    this.todoFilters(body, () => draw());
    target = el(body, 'div', 'life-matrix-wrap');
    const draw = () => {
      target.empty();
      const list = sortByPriority(this.filteredTodos());
      if (!list.length) { el(target, 'p', 'life-empty', '没有符合条件的待办。'); return; }
      const legend = el(target, 'div', 'life-matrix-legend');
      const frame = el(target, 'div', 'life-matrix-frame'), yAxis = el(frame, 'div', 'life-matrix-yaxis');
      el(yAxis, 'span', '', '重要'); el(yAxis, 'span', '', '不重要');
      const plane = el(frame, 'div', 'life-matrix');
      for (const [cls, label] of [['is-tl', '重要 · 不紧急'], ['is-tr', '重要 · 紧急'], ['is-bl', '不重要 · 不紧急'], ['is-br', '不重要 · 紧急']]) {
        el(plane, 'div', 'life-matrix-label ' + cls, label);
      }
      const xAxis = el(frame, 'div', 'life-matrix-xaxis');
      el(xAxis, 'span', '', '无截止日 · 较远'); el(xAxis, 'span', '', '两周'); el(xAxis, 'span', '', '今天 · 逾期');
      const seen = new Map();
      for (const todo of list) {
        const x = urgencyOf(todo, todayISO()), y = importanceOf(todo), key = Math.round(x * 50) + ':' + Math.round(y / 2), n = seen.get(key) || 0;
        seen.set(key, n + 1);
        const label = this.mapLabel(todo), dot = el(plane, 'button', 'life-matrix-dot ' + dueTone(todo.due) + (isOpen(todo) ? '' : ' is-closed'));
        dot.dataset.label = label?.id || '';
        if (label) dot.style.setProperty('--dot-color', label.color);
        dot.type = 'button'; dot.dataset.todoPath = todo.path; dot.dataset.title = todo.title;
        el(dot, 'span', 'life-sr-only', `${todo.title}，${todo.due ? '截止 ' + todo.due : '没有截止日期'}，重要性 ${y}。方向键调整位置。`);
        if (todo.urgency != null) dot.classList.add('is-manual');
        const edge = x <= 0.08 ? 1 : x >= 0.92 ? -1 : 0, [dx, dy] = clusterOffset(n, edge);
        const padX = x <= 0.02 ? 10 : x >= 0.98 ? -10 : 0, padY = y <= 2 ? 10 : y >= 98 ? -10 : 0, offX = dx + padX, offY = dy + padY;
        dot.style.left = offX ? `calc(${(x * 100).toFixed(2)}% + ${offX}px)` : `calc(${(x * 100).toFixed(2)}% + 0px)`;
        dot.style.bottom = offY ? `calc(${y}% + ${offY}px)` : `${y}%`;
        this.matrixDot(dot, plane, todo, y);
        this.matrixHover(dot, plane, todo);
      }
      const layout = () => this.layoutMatrixLabels(plane);
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(layout); else layout();
      if (typeof ResizeObserver !== 'undefined') {
        let frame = 0;
        const ro = new ResizeObserver(() => { if (frame) return; frame = requestAnimationFrame(() => { frame = 0; layout(); }); });
        this.trackMapObserver(ro);
        ro.observe(plane);
      }
      this.matrixLegend(legend, plane, list, () => draw());
    };
    draw();
  },
  layoutMatrixLabels(plane) {
    for (const old of plane.querySelectorAll('.life-matrix-name')) old.remove();
    const P = plane.getBoundingClientRect(); if (!P.width || !P.height) return;
    const dots = [...plane.querySelectorAll('.life-matrix-dot')], pad = 3, gap = 6;
    const boxes = dots.map(d => { const r = d.getBoundingClientRect(); return {l: r.left - P.left - pad, t: r.top - P.top - pad, r: r.right - P.left + pad, b: r.bottom - P.top + pad}; });
    const labels = dots.map(dot => { const label = el(plane, 'span', 'life-matrix-name', dot.dataset.title || ''); label.style.left = '0px'; label.style.top = '0px'; label.style.visibility = 'hidden'; return label; });
    const sizes = labels.map(label => [label.offsetWidth || label.getBoundingClientRect().width, label.offsetHeight || label.getBoundingClientRect().height]);
    const placed = [], hit = (a, b) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t, inside = a => a.l >= 2 && a.t >= 2 && a.r <= P.width - 2 && a.b <= P.height - 2;
    dots.forEach((dot, i) => {
      const D = boxes[i], cx = (D.l + D.r) / 2, cy = (D.t + D.b) / 2, label = labels[i], [w, h] = sizes[i];
      if (!w || !h) { label.remove(); return; }
      const spots = [[D.r + gap - pad, cy - h / 2], [D.l - gap + pad - w, cy - h / 2], [cx - w / 2, D.t - gap + pad - h], [cx - w / 2, D.b + gap - pad], [D.r + gap - pad, D.t - h + pad], [D.r + gap - pad, D.b - pad], [D.l - gap + pad - w, D.t - h + pad], [D.l - gap + pad - w, D.b - pad]];
      const spot = spots.map(([x, y]) => ({l: x, t: y, r: x + w, b: y + h})).find(a => inside(a) && !boxes.some(b => hit(a, b)) && !placed.some(b => hit(a, b)));
      if (!spot) { label.remove(); return; }
      placed.push(spot); label.style.left = spot.l + 'px'; label.style.top = spot.t + 'px'; label.style.visibility = ''; label.dataset.todoPath = dot.dataset.todoPath;
    });
  },
  matrixHover(dot, plane, todo) {
    const show = () => {
      if (dot.classList.contains('is-dragging')) return;
      let card = plane.querySelector('.life-matrix-card');
      if (!card) card = el(plane, 'div', 'life-matrix-card');
      card.empty();
      el(card, 'strong', 'life-matrix-card-title', todo.title);
      const summary = (todo.summary || '').trim();
      if (summary) el(card, 'p', 'life-matrix-card-sum', summary.length > 140 ? summary.slice(0, 140) + '…' : summary);
      el(card, 'span', 'life-matrix-card-meta', `${todo.category} · ${todo.due ? `截止 ${todo.due}（${dueLabel(todo.due)}）` : '无截止日'} · 重要性 ${importanceOf(todo)}`);
      card.hidden = false;
      const P = plane.getBoundingClientRect(), R = dot.getBoundingClientRect(), w = card.offsetWidth, h = card.offsetHeight, cx = R.left - P.left + R.width / 2, top = R.top - P.top, bottom = R.bottom - P.top;
      let x = Math.max(6, Math.min(P.width - w - 6, cx - w / 2)), y = top - h - 10;
      if (y < 6) y = bottom + 10;
      card.style.left = x + 'px'; card.style.top = y + 'px';
    };
    const hide = () => { const card = plane.querySelector('.life-matrix-card'); if (card) card.hidden = true; };
    dot.addEventListener('pointerenter', show); dot.addEventListener('focus', show);
    dot.addEventListener('pointerleave', hide); dot.addEventListener('blur', hide); dot.addEventListener('pointerdown', hide);
  },
  matrixLegend(legend, plane, list, redraw) {
    legend.empty();
    const meta = this.mapMeta(), count = id => list.filter(t => (this.mapLabel(t)?.id || '') === id).length;
    const focus = id => { plane.classList.toggle('is-focusing', id !== null); for (const d of plane.querySelectorAll('.life-matrix-dot')) d.classList.toggle('is-focus', id !== null && d.dataset.label === id); };
    const chip = (id, name, color) => {
      const c = el(legend, 'div', 'life-legend-chip'); c.dataset.label = id;
      c.addEventListener('mouseenter', () => focus(id)); c.addEventListener('mouseleave', () => focus(null));
      const sw = el(c, 'span', 'life-legend-swatch'); sw.style.setProperty('--dot-color', color);
      return {c, sw};
    };
    const save = async () => { try { await this.saveMapNotes(); } catch (error) { report(error); } };
    const none = chip('', '未设标签', 'var(--life-olive)');
    el(none.c, 'span', 'life-legend-name', '未设标签'); el(none.c, 'span', 'life-legend-count', String(count('')));
    for (const label of meta.labels) {
      const {c, sw} = chip(label.id, label.name, label.color), input = el(sw, 'input', 'life-legend-color');
      input.type = 'color'; input.value = label.color; input.setAttribute('aria-label', '改「' + label.name + '」的颜色');
      input.addEventListener('input', () => { sw.style.setProperty('--dot-color', input.value); for (const d of plane.querySelectorAll('.life-matrix-dot')) if (d.dataset.label === label.id) d.style.setProperty('--dot-color', input.value); });
      input.addEventListener('change', async () => { label.color = input.value.toLowerCase(); await save(); });
      const name = el(c, 'span', 'life-legend-name', label.name); name.title = '双击改名'; name.tabIndex = 0;
      const rename = () => {
        const field = el(c, 'input', 'life-legend-input'); field.type = 'text'; field.value = label.name; field.maxLength = 30;
        c.insertBefore(field, name); name.remove(); field.focus?.(); field.select?.();
        let done = false;
        const finish = async ok => { if (done) return; done = true; const text = field.value.replace(/\s+/g, ' ').trim(); if (ok && text && text !== label.name) { label.name = text; await save(); } redraw(); };
        field.addEventListener('keydown', e => { e.stopPropagation(); if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') { e.preventDefault(); finish(false); } });
        field.addEventListener('blur', () => finish(true));
      };
      name.addEventListener('dblclick', rename);
      name.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); rename(); } });
      el(c, 'span', 'life-legend-count', String(count(label.id)));
      const del = btn(c, '×', async () => {
        const used = (this.todos || []).filter(t => t.label === label.id).length;
        if (used && !window.confirm(`删除标签「${label.name}」？${used} 张卡片会变回未设标签。`)) return;
        meta.labels = meta.labels.filter(l => l !== label); await save(); redraw();
      }, 'life-legend-remove');
      del.setAttribute('aria-label', '删除标签 ' + label.name);
    }
    if (meta.labels.length < 24) {
      btn(legend, '新标签', async () => {
        const palette = ['#d9534f', '#f0a33a', '#4c9bff', '#7b61c9', '#2bae8f', '#e26aa8', '#8a6d3b', '#5b6b7a'], used = new Set(meta.labels.map(l => l.color));
        const color = palette.find(p => !used.has(p)) || palette[meta.labels.length % palette.length];
        const id = 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
        meta.labels.push({id, name: '新标签', color});
        try { await this.saveMapNotes(); } catch (error) { meta.labels.pop(); report(error); return; }
        redraw();
        const fresh = [...this.contentEl.querySelectorAll('.life-legend-chip')].find(n => n.dataset.label === id)?.querySelector('.life-legend-name');
        fresh?.dispatchEvent?.(new MouseEvent('dblclick'));
      }, 'life-legend-add', 'plus');
    }
    if (plane.querySelector('.is-overdue')) el(legend, 'span', 'life-legend-note', '红圈 = 逾期');
  },
  labelMenu(todo, event) {
    const menu = new Menu(), labels = this.mapMeta().labels;
    for (const label of labels) menu.addItem(i => i.setTitle(label.name).setChecked?.(todo.label === label.id).onClick(() => this.changeTodoLabel(todo, label.id).catch(report)));
    if (labels.length) menu.addSeparator();
    menu.addItem(i => i.setTitle(labels.length ? '清除标签' : '先在图注里点「新标签」').setDisabled?.(!labels.length || !todo.label).onClick(() => this.changeTodoLabel(todo, '').catch(report)));
    menu.showAtMouseEvent(event);
  },
  matrixDot(dot, plane, todo, initial) {
    dot.addEventListener('contextmenu', event => { event.preventDefault(); this.labelMenu(todo, event); });
    const initialX = Math.round(urgencyOf(todo, todayISO()) * 100);
    let start = null, moved = false, value = initial, xValue = initialX, frame = 0, last = {x: 0, y: 0};
    const paint = () => {
      frame = 0; if (!start) return;
      const dx = Math.max(-start.left, Math.min(start.width - start.left, last.x - start.x)), dy = Math.max(start.base - start.height, Math.min(start.base, last.y - start.y));
      value = Math.round(Math.max(0, Math.min(100, (start.base - dy) / start.height * 100)));
      xValue = Math.round(Math.max(0, Math.min(100, (start.left + dx) / start.width * 100)));
      dot.style.transform = `translate(${dx}px, ${dy}px)`;
    };
    const reset = () => { start = null; if (frame) cancelAnimationFrame?.(frame); frame = 0; dot.classList.remove('is-dragging'); plane.classList.remove('is-dragging-dot'); dot.style.transform = ''; };
    dot.addEventListener('pointerdown', event => {
      if (event.button) return;
      const rect = plane.getBoundingClientRect(), height = rect.height || 1, width = rect.width || 1;
      start = {x: event.clientX, y: event.clientY, height, width, base: initial / 100 * height, left: initialX / 100 * width};
      last = {x: event.clientX, y: event.clientY}; moved = false;
      dot.setPointerCapture?.(event.pointerId);
    });
    dot.addEventListener('pointermove', event => {
      if (!start) return;
      last = {x: event.clientX, y: event.clientY};
      if (!moved && Math.hypot(last.x - start.x, last.y - start.y) < 4) return;
      if (!moved) { moved = true; dot.classList.add('is-dragging'); plane.classList.add('is-dragging-dot'); }
      if (typeof requestAnimationFrame === 'function') { if (!frame) frame = requestAnimationFrame(paint); } else paint();
    });
    dot.addEventListener('pointerup', async () => {
      if (!start) return;
      if (frame) { cancelAnimationFrame?.(frame); paint(); }
      const dragged = moved; reset();
      if (!dragged) { new TodoDetailModal(this, todo).open(); return; }
      const change = {};
      if (value !== initial) change.importance = value;
      if (xValue !== initialX) change.urgency = xValue;
      if (!Object.keys(change).length) return;
      try { await this.changeTodoMatrix(todo, change); } catch (error) { report(error); }
    });
    dot.addEventListener('pointercancel', reset);
    dot.addEventListener('click', event => { if (event.detail === 0) new TodoDetailModal(this, todo).open(); });
    dot.addEventListener('keydown', event => {
      const k = event.key, step = {ArrowUp: ['importance', 5], ArrowDown: ['importance', -5], ArrowRight: ['urgency', 5], ArrowLeft: ['urgency', -5]}[k];
      if (!step) return;
      event.preventDefault();
      this.changeTodoMatrix(todo, {[step[0]]: (step[0] === 'importance' ? initial : initialX) + step[1]}).catch(report);
    });
  }
};
