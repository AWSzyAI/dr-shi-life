'use strict';

const __knowledgeViewMethods = {
  handbookViewSwitch(parent, active) {
    const seg = el(parent, 'div', 'jv-seg jv-views');
    seg.setAttribute('role', 'tablist'); seg.setAttribute('aria-label', '手册视图');
    for (const [key, label, symbol] of [['map', '导图', 'git-branch'], ['list', '列表', 'list']]) {
      const b = btn(seg, label, () => { if (this.handbookView === key) return; this.handbookView = key; this.render(); }, active === key ? 'is-active' : '', symbol);
      b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(active === key));
    }
  },

  handbookMap(body) {
    this.ensureCollapsedState();
    body.classList.add('jv-board-page');
    const h = el(body, 'header', 'jv-board-head');
    el(el(h, 'div', ''), 'h1', 'jv-greet', '手册');
    const actions = el(h, 'div', 'jv-actions');
    this.handbookViewSwitch(actions, 'map');
    btn(actions, '新建分支', () => this.addResourceGroup(), 'jv-btn', 'folder-plus');
    btn(actions, '新建手册', () => this.create('handbook'), 'jv-btn is-primary', 'plus');

    if (this.resourceMap?._error) {
      const box = el(body, 'div', 'life-panel life-panel-body');
      el(box, 'p', 'life-error', this.resourceMap._error);
      const bar = el(box, 'div', 'life-toolbar');
      if (RESOURCE_MAP_PATH) btn(bar, '打开资源导图文件', () => this.openFile(RESOURCE_MAP_PATH, true), 'life-btn is-primary', 'pencil');
      btn(bar, '重新加载', () => this.refresh(['resources']), 'life-btn is-quiet', 'refresh-cw');
      return;
    }
    if (!this.resourceMap) {
      el(body, 'p', 'life-status', '正在读取资源导图…');
      this.plugin.resources?.load?.().then(data => { this.resourceMap = data; if (this.route === 'handbook' && this.handbookView !== 'list') this.render(); })
        .catch(err => { this.resourceMap = {_error: err?.message || String(err)}; if (this.route === 'handbook') this.render(); });
      return;
    }

    const bar = el(body, 'div', 'jv-filters');
    const seg = el(bar, 'div', 'jv-seg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', '按手册状态筛选');
    let target;
    const drawFilters = () => {
      seg.empty();
      for (const [k, label] of [['all', '全部'], ['bound', '已关联'], ['unbound', '待建手册']]) {
        const b = btn(seg, label, () => { this.resourceFilter = k; drawFilters(); draw(); }, this.resourceFilter === k ? 'is-active' : '');
        b.setAttribute('aria-pressed', String(this.resourceFilter === k));
      }
    };
    drawFilters();
    const search = el(bar, 'input', 'jv-search');
    search.type = 'search'; search.placeholder = '搜索资源或手册路径…'; search.setAttribute('aria-label', '搜索资源或手册'); search.value = this.resourceQuery || '';
    search.addEventListener('input', () => { this.resourceQuery = search.value; draw(); });
    target = el(body, 'div', 'jv-board');

    const draw = () => {
      target.empty();
      const state = this.resourceMap, allNodes = state.nodes || [], groups = state.groups || [];
      const childrenOf = new Map();
      for (const n of allNodes) { const k = n.parent.kind + ':' + n.parent.key; if (!childrenOf.has(k)) childrenOf.set(k, []); childrenOf.get(k).push(n); }
      const hasKids = id => (childrenOf.get('node:' + id) || []).length > 0;
      const terms = (this.resourceQuery || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
      const filtering = this.resourceFilter !== 'all' || terms.length > 0;
      const visibleNodes = new Set(), visibleGroups = new Set();
      const nodeById = new Map(allNodes.map(n => [n.id, n]));
      const markAncestors = node => {
        let cur = node;
        while (cur) {
          visibleNodes.add(cur.id);
          if (cur.parent.kind === 'group') { visibleGroups.add(cur.parent.key); break; }
          cur = nodeById.get(cur.parent.key);
        }
      };
      if (!filtering) {
        for (const g of groups) visibleGroups.add(g.id);
        for (const n of allNodes) visibleNodes.add(n.id);
      } else {
        for (const g of groups) {
          if (this.resourceFilter === 'all' && terms.length && terms.every(t => g.name.toLowerCase().includes(t))) {
            visibleGroups.add(g.id);
            const stack = [...(childrenOf.get('group:' + g.id) || [])];
            while (stack.length) { const x = stack.pop(); visibleNodes.add(x.id); stack.push(...(childrenOf.get('node:' + x.id) || [])); }
          }
        }
        for (const n of allNodes) {
          const stateOk = this.resourceFilter === 'all' || (this.resourceFilter === 'bound' ? !!n.manual : (!n.manual && !hasKids(n.id)));
          const textOk = !terms.length || terms.every(t => (n.text + ' ' + (n.manual || '')).toLowerCase().includes(t));
          if (stateOk && textOk) markAncestors(n);
        }
      }

      const boundCount = allNodes.filter(n => !!n.manual).length;
      const count = el(target, 'p', 'jv-muted', `${allNodes.length} 个资源节点 · ${boundCount} 份已关联手册`);
      count.setAttribute('role', 'status'); count.setAttribute('aria-live', 'polite');

      const map = el(target, 'div', 'jv-columns jv-task-tree jv-resource-tree');
      map.tabIndex = 0; map.setAttribute('role', 'region'); map.setAttribute('aria-label', '资源与调用手册思维导图');
      const stage = el(map, 'div', 'jv-map-stage');
      const center = el(stage, 'div', 'jv-tree-root'); center.dataset.resKind = 'root';
      el(center, 'strong', '', state.root || '资源 OS');
      el(center, 'span', 'jv-tree-count', `${boundCount}/${allNodes.length} 手册`);
      const branches = el(stage, 'div', 'jv-tree-branches');
      const sides = {right: el(branches, 'div', 'jv-map-side is-right'), left: el(branches, 'div', 'jv-map-side is-left')};
      const weight = {right: 0, left: 0};
      let ord = 0;
      const countSubtree = (kind, key) => {
        let total = 0;
        for (const n of (childrenOf.get(kind + ':' + key) || [])) if (visibleNodes.has(n.id)) total += 1 + countSubtree('node', n.id);
        return total;
      };
      for (const g of groups) {
        if (!visibleGroups.has(g.id)) continue;
        const size = countSubtree('group', g.id) + 1;
        const side = weight.right <= weight.left ? 'right' : 'left';
        weight[side] += size;
        const domEl = this.renderResourceGroup(sides[side], g, childrenOf, visibleNodes, hasKids, filtering);
        if (domEl?.style) domEl.style.order = String(ord++);
      }
      if (filtering && !visibleGroups.size) el(branches, 'p', 'jv-muted', '没有匹配的资源节点。');
      this.installResourceDnD(map);
      this.installResourceLinks(map);
    };
    draw();
  },
  renderResOrdered(parentKey, nodes, renderFn) {
    const list = this.resourceMap?.order?.[parentKey] || [], at = new Map(list.map((k, i) => [k, i]));
    nodes.map((n, i) => [n, at.has('node:' + n.id) ? at.get('node:' + n.id) : list.length + i]).sort((a, b) => a[1] - b[1]).forEach(([n]) => renderFn(n));
  },
  renderResourceGroup(parent, group, childrenOf, visibleNodes, hasKids, filtering) {
    const ck = 'group:' + group.id, collapsed = !filtering && this.resourceCollapsed.has(ck);
    const wrap = el(parent, 'section', 'jv-mind-domain jv-res-group');
    wrap.dataset.resGroup = group.id; wrap.style.setProperty('--jv-mind-color', group.color || '#4e8f73');
    if (collapsed) wrap.classList.add('is-collapsed');
    const head = el(wrap, 'header', 'jv-mind-domain-head'); head.dataset.resKind = 'group'; head.dataset.resGroup = group.id;
    const kids = (childrenOf.get('group:' + group.id) || []).filter(n => visibleNodes.has(n.id));
    let toggle, fold;
    const flip = () => {
      const next = !this.resourceCollapsed.has(ck);
      if (next) this.resourceCollapsed.add(ck); else this.resourceCollapsed.delete(ck);
      this.persistCollapsed('resource');
      wrap.classList.toggle('is-collapsed', next);
      toggle.setAttribute('aria-expanded', String(!next));
      const glyph = toggle.querySelector('.life-icon'); if (glyph) setIcon(glyph, next ? 'chevron-right' : 'chevron-down');
    };
    toggle = btn(head, group.name, flip, 'jv-mind-domain-toggle', collapsed ? 'chevron-right' : 'chevron-down');
    toggle.setAttribute('aria-expanded', String(!collapsed));
    el(head, 'span', 'jv-mind-domain-count', String(kids.length));
    fold = btn(head, '', flip, 'jv-map-fold'); fold.dataset.count = String(kids.length); fold.setAttribute('aria-label', (collapsed ? '展开' : '折叠') + '分支 ' + group.name);
    const box = el(wrap, 'div', 'jv-mind-categories');
    this.renderResOrdered('group:' + group.id, kids, node => this.renderResourceNode(box, node, childrenOf, visibleNodes, hasKids, filtering));
    return wrap;
  },
  renderResourceNode(container, node, childrenOf, visibleNodes, hasKids, filtering) {
    const wrap = el(container, 'div', 'jv-note jv-res-node'); wrap.dataset.resId = node.id;
    const kids = (childrenOf.get('node:' + node.id) || []).filter(n => visibleNodes.has(n.id));
    const isLeaf = !hasKids(node.id);
    const hasManual = !!node.manual;
    const exists = hasManual ? (this.plugin.resources ? this.plugin.resources.manualExists(node.manual) : true) : false;
    const stateCls = hasManual ? (exists ? 'is-bound' : 'is-bound is-missing') : (isLeaf ? 'is-unbound' : 'is-branch');
    const head = el(wrap, 'div', 'jv-note-head jv-res-node-head ' + stateCls);
    head.dataset.resKind = 'node'; head.dataset.resId = node.id;
    this.renderNodeText(el(head, 'span', 'jv-note-text'), node.text, RESOURCE_MAP_PATH || '');
    if (hasManual) {
      const openBtn = btn(head, '', () => this.openFile(node.manual), 'jv-res-manual-btn' + (exists ? '' : ' is-missing'), exists ? 'book-open' : 'alert-triangle');
      openBtn.setAttribute('aria-label', '打开手册：' + node.text);
      openBtn.title = exists ? `打开调用手册：${node.manual}` : `手册文件不存在：${node.manual}`;
    } else {
      const bindBtn = btn(head, '', () => new ResourceManualPickerModal(this, node).open(), 'jv-note-convert', 'link');
      bindBtn.setAttribute('aria-label', '关联或转为调用手册：' + node.text);
      bindBtn.title = '关联或转为调用手册';
    }
    head.draggable = true;
    head.addEventListener('dragstart', event => {
      event.stopPropagation();
      this.resDrag = {id: node.id, el: head};
      head.classList.add('is-dragging');
      this.resMap?.map?.classList.add('is-dragging-map');
      if (event.dataTransfer) { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', node.id); }
    });
    head.addEventListener('dragend', () => this.clearResDrag());

    if (kids.length) {
      const ck = 'node:' + node.id, collapsed = !filtering && this.resourceCollapsed.has(ck);
      if (collapsed) wrap.classList.add('is-collapsed');
      const fold = btn(head, '', () => {
        const next = !this.resourceCollapsed.has(ck);
        if (next) this.resourceCollapsed.add(ck); else this.resourceCollapsed.delete(ck);
        this.persistCollapsed('resource');
        wrap.classList.toggle('is-collapsed', next);
        fold.setAttribute('aria-label', next ? '展开' : '折叠');
      }, 'jv-node-fold');
      fold.dataset.count = String(kids.length); fold.setAttribute('aria-label', collapsed ? '展开' : '折叠');
      const box = el(wrap, 'div', 'jv-note-children');
      this.renderResOrdered('node:' + node.id, kids, child => this.renderResourceNode(box, child, childrenOf, visibleNodes, hasKids, filtering));
    }
    return wrap;
  },
  async saveResourceMap() {
    if (!this.resourceMap || this.resourceMap._error) throw new Error('资源导图尚未就绪。');
    if (!this.plugin.resources) throw new Error('资源导图模块未启用。');
    if (this.collapsedSaveTimers?.has('resource')) { clearTimeout(this.collapsedSaveTimers.get('resource')); this.collapsedSaveTimers.delete('resource'); }
    if (this.resourceCollapsed) this.resourceMap.collapsed = [...this.resourceCollapsed];
    this.ignoreModifyPath(this.plugin.resources.mapPath, 1500);
    this.resourceMap = await this.plugin.resources.save(this.resourceMap);
  },
  resDescendants(id) {
    const out = new Set([id]); let grew = true;
    while (grew) { grew = false; for (const n of this.resourceMap?.nodes || []) if (n.parent?.kind === 'node' && out.has(n.parent.key) && !out.has(n.id)) { out.add(n.id); grew = true; } }
    return out;
  },
  async addResourceGroup() {
    if (!this.resourceMap || this.resourceMap._error) return;
    const palette = RESOURCE_PALETTE || ['#4e8f73', '#3f88c5', '#7f6aa8', '#c9a227', '#d1495b', '#2a9d8f'];
    const used = new Set((this.resourceMap.groups || []).map(g => g.color));
    const id = 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    const group = {id, name: '新分支', color: palette.find(c => !used.has(c)) || palette[this.resourceMap.groups.length % palette.length]};
    this.resourceMap.groups.push(group);
    try { await this.saveResourceMap(); } catch (err) { this.resourceMap.groups.pop(); throw err; }
    this.resourceSel = {kind: 'group', key: id}; this.render();
    const node = this.findResNode({kind: 'group', key: id}); if (node) { this.resSelect(node); this.resEdit(); }
  },
  async deleteResourceGroup(groupId) {
    const g = (this.resourceMap?.groups || []).find(x => x.id === groupId); if (!g) return;
    const topNodes = (this.resourceMap.nodes || []).filter(n => n.parent?.kind === 'group' && n.parent.key === groupId);
    const ids = new Set();
    for (const n of topNodes) for (const d of this.resDescendants(n.id)) ids.add(d);
    if (ids.size && !window.confirm(`删除分支「${g.name}」及下面的 ${ids.size} 个资源节点？（已关联的手册文件不会被删除）`)) return;
    this.resourceMap.groups = this.resourceMap.groups.filter(x => x.id !== groupId);
    this.resourceMap.nodes = this.resourceMap.nodes.filter(n => !ids.has(n.id));
    await this.saveResourceMap(); this.resourceSel = {kind: 'root', key: 'root'}; this.render();
  },
  async deleteResourceNode(node) {
    const ids = this.resDescendants(node.id);
    if (ids.size > 1 && !window.confirm(`删除「${node.text}」及下面的 ${ids.size - 1} 个子节点？（已关联的手册文件不会被删除）`)) return;
    const parent = node.parent;
    this.resourceMap.nodes = this.resourceMap.nodes.filter(n => !ids.has(n.id));
    await this.saveResourceMap();
    this.resourceSel = parent?.kind === 'node' ? {kind: 'node', key: parent.key} : parent?.kind === 'group' ? {kind: 'group', key: parent.key} : {kind: 'root', key: 'root'};
    this.render();
  },
  async bindResourceManual(node, path) {
    if (!this.plugin.resources) return;
    this.ignoredResourceModifyPath = this.plugin.resources.mapPath;
    clearTimeout(this.resourceModifyIgnoreTimer);
    this.resourceModifyIgnoreTimer = setTimeout(() => { if (this.ignoredResourceModifyPath === this.plugin.resources.mapPath) this.ignoredResourceModifyPath = null; }, 1500);
    await this.plugin.resources.bindManual(node, path, this.resourceMap);
    this.resourceSel = {kind: 'node', key: node.id};
    new Notice('已关联调用手册：' + path);
    this.render();
  },
  async unbindResourceManual(node) {
    if (!this.plugin.resources) return;
    this.ignoredResourceModifyPath = this.plugin.resources.mapPath;
    clearTimeout(this.resourceModifyIgnoreTimer);
    this.resourceModifyIgnoreTimer = setTimeout(() => { if (this.ignoredResourceModifyPath === this.plugin.resources.mapPath) this.ignoredResourceModifyPath = null; }, 1500);
    await this.plugin.resources.unbindManual(node, this.resourceMap);
    this.resourceSel = {kind: 'node', key: node.id};
    new Notice('已取消关联（原手册文件保留）');
    this.render();
  },
  async convertResourceNode(node) {
    if (!this.plugin.resources) return;
    this.ignoredResourceModifyPath = this.plugin.resources.mapPath;
    clearTimeout(this.resourceModifyIgnoreTimer);
    this.resourceModifyIgnoreTimer = setTimeout(() => { if (this.ignoredResourceModifyPath === this.plugin.resources.mapPath) this.ignoredResourceModifyPath = null; }, 1500);
    const res = await this.plugin.resources.createManual(node, this.resourceMap);
    this.resourceSel = {kind: 'node', key: node.id};
    new Notice('已转为调用手册：' + res.path);
    await this.refresh(['resources', 'snap']);
    await this.openFile(res.path, true);
  },

  installResourceLinks(map) {
    const view = this.resourceMapView || (this.resourceMapView = {x: 0, y: 0, k: 1, touched: false});
    installTreeCanvas({
      host: this,
      map,
      viewState: view,
      observeSelector: '.jv-mind-domain-head,.jv-note-head',
      panIgnoreSelector: 'button,a,input,[data-res-kind],.jv-map-zoom',
      onAfterLinks: () => this.placeResOverlay?.(),
      onIdle: () => this.placeResOverlay?.(),
      onSetupEditing: handle => {
        this.resMap = handle;
        this.installResourceEditing(handle.map, handle.stage, handle.active);
      },
      el,
      btn
    });
  },
  handleResMapKeydown(event) {
    const m = this.resMap; if (!m?.map?.isConnected || event.__drShiMapHandled) return;
    m.refreshActive?.();
    if (!m.active?.() || event.isComposing || event.target?.closest?.('.jv-map-input')) return;
    const k = event.key;
    if (this.resMapCommitting) {
      if (k === 'Enter' && !event.metaKey && !event.ctrlKey && !event.altKey) { this.resMapQueuedAdd = 'sibling'; event.__drShiMapHandled = true; event.preventDefault(); event.stopPropagation(); }
      else if (k === 'Tab' && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey) { this.resMapQueuedAdd = 'child'; event.__drShiMapHandled = true; event.preventDefault(); event.stopPropagation(); }
      return;
    }
    const node = this.resSelected(); if (!node) return;
    const kind = node.dataset.resKind, mod = event.metaKey || event.ctrlKey || event.altKey;
    if ((k === ' ' || k === 'F2') && !mod) this.resEdit();
    else if (k === 'Enter' && !event.altKey) {
      if (event.metaKey || event.ctrlKey) {
        if (kind === 'node') { const item = (this.resourceMap?.nodes || []).find(n => n.id === node.dataset.resId); if (item) { if (item.manual) this.openFile(item.manual).catch(report); else new ResourceManualPickerModal(this, item).open(); } }
      } else this.resAdd('sibling');
    } else if (k === 'Tab' && !mod) this.resAdd(event.shiftKey ? 'parent' : 'child');
    else if ((k === 'Delete' || k === 'Backspace') && !mod) {
      if (kind === 'node') { const item = (this.resourceMap?.nodes || []).find(n => n.id === node.dataset.resId); if (item) this.deleteResourceNode(item).catch(report); }
      else if (kind === 'group') this.deleteResourceGroup(node.dataset.resGroup).catch(report);
    } else if (k === 'Escape' && !mod) this.resSelect(null);
    else if (k.startsWith('Arrow') && !mod) this.resMove(k);
    else return;
    event.__drShiMapHandled = true; event.preventDefault(); event.stopPropagation();
    const ae = (m.map.ownerDocument || (typeof document !== 'undefined' ? document : null))?.activeElement;
    if (ae !== m.map && !ae?.closest?.('.jv-map-input')) m.map.focus({preventScroll: true});
  },
  installResourceEditing(map, stage, active) {
    Object.assign(this.resMap, createAddOverlay(stage, {
      onAddSibling: () => this.resAdd('sibling'),
      onAddChild: () => this.resAdd('child'),
      el, btn
    }));
    const controls = '.jv-map-fold,.jv-node-fold,.jv-note-convert,.jv-res-manual-btn,.jv-map-add,.jv-map-zoom,.jv-map-input,.jv-inline-link';
    map.addEventListener('click', event => { if (!active() || event.target.closest(controls)) return; event.stopPropagation(); event.preventDefault(); this.resSelect(event.target.closest('[data-res-kind]')); map.focus({preventScroll: true}); }, true);
    map.addEventListener('dblclick', event => { if (!active() || event.target.closest(controls)) return; const node = event.target.closest('[data-res-kind]'); if (!node) return; event.preventDefault(); this.resSelect(node); this.resEdit(); });
    map.addEventListener('paste', event => { if (!active() || event.target?.closest?.('input,textarea,.jv-map-input')) return; const node = this.resSelected(); if (!node) return; const text = event.clipboardData?.getData?.('text/plain') || ''; if (!text.trim()) return; event.preventDefault(); this.pasteResourceNodes(node, text).catch(report); });
    map.addEventListener('contextmenu', event => {
      const elNode = event.target.closest('[data-res-kind]'); if (!elNode) return;
      event.preventDefault(); this.resSelect(elNode, {reveal: false});
      const kind = elNode.dataset.resKind;
      if (kind === 'node') { const item = (this.resourceMap?.nodes || []).find(n => n.id === elNode.dataset.resId); if (item) this.resNodeMenu(item, event); }
      else this.resGroupMenu(elNode, event);
    });
    map.addEventListener('keydown', event => this.handleResMapKeydown(event));
    const restoreFocus = () => {
      const doc = map.ownerDocument || (typeof document !== 'undefined' ? document : null), ae = doc?.activeElement;
      if (ae?.closest?.('.jv-map-input')) return;
      if (this.resMapRefocus || !ae || ae === doc?.body || !ae.isConnected || ae.closest?.('.jv-resource-tree') || ae.contains?.(map)) { this.resMapRefocus = false; map.focus({preventScroll: true}); }
    };
    const initial = this.findResNode(this.resourceSel);
    if (initial) { this.resSelect(initial, {reveal: false}); restoreFocus(); }
    requestAnimationFrame(() => { const node = this.findResNode(this.resourceSel); if (node) { this.resSelect(node, {reveal: false}); restoreFocus(); } else this.placeResOverlay(); });
  },
  resKey(node) { const k = node?.dataset.resKind; return k === 'root' ? 'root' : k === 'group' ? node.dataset.resGroup : k === 'node' ? node.dataset.resId : null; },
  findResNode(sel) { if (!sel || !this.resMap?.stage?.isConnected) return null; return [...this.resMap.stage.querySelectorAll(`[data-res-kind="${sel.kind}"]`)].find(n => this.resKey(n) === sel.key) || null; },
  resSelected() { const node = this.findResNode(this.resourceSel); return node && !node.closest('.is-draft') ? node : null; },
  resSelect(node, {reveal = true} = {}) {
    const stage = this.resMap?.stage; if (!stage) return;
    for (const old of stage.querySelectorAll('.is-selected')) old.classList.remove('is-selected');
    this.resourceSel = node ? {kind: node.dataset.resKind, key: this.resKey(node)} : null;
    if (node) node.classList.add('is-selected');
    this.placeResOverlay();
    if (node && reveal) revealInCanvas(this.resMap, node);
  },
  resBox(node) { return stageBox(this.resMap.stage, node); },
  resItem(node) { const k = node?.dataset.resKind; return k === 'group' ? node.closest('.jv-res-group') : k === 'node' ? node.closest('.jv-res-node') : null; },
  resItemNode(item) { if (!item) return null; return item.matches('.jv-res-group') ? item.querySelector(':scope > .jv-mind-domain-head') : item.querySelector(':scope > .jv-note-head'); },
  resParentItem(item) { return item?.parentElement?.closest('.jv-res-group,.jv-res-node') || null; },
  resChildBox(item, create = true) {
    if (item.matches('.jv-res-group')) return item.querySelector(':scope > .jv-mind-categories');
    return item.querySelector(':scope > .jv-note-children') || (create ? el(item, 'div', 'jv-note-children') : null);
  },
  resKids(item) { const box = this.resChildBox(item, false); return box ? [...box.children].filter(c => c.matches('.jv-res-node') && !c.classList.contains('is-draft')) : []; },
  resRef(item) { return item.matches('.jv-res-group') ? {kind: 'group', key: item.dataset.resGroup} : {kind: 'node', key: item.dataset.resId}; },
  placeResOverlay() {
    const m = this.resMap; if (!m?.overlay) return;
    const node = this.resSelected(), kind = node?.dataset.resKind, on = Boolean(node && m.active());
    const anchor = !node ? null : kind === 'group' ? node.querySelector('.jv-mind-domain-toggle') || node : node;
    const item = node ? this.resItem(node) : null;
    placeAddOverlay(m, {
      active: on,
      anchor,
      side: node?.closest?.('.jv-map-side')?.classList.contains('is-left') ? -1 : 1,
      showSibling: kind === 'node',
      showChild: kind !== 'root',
      hasFold: kind === 'group' || (item ? this.resKids(item).length > 0 : false)
    });
  },
  resMove(key) {
    const node = this.resSelected(); if (!node) return;
    const kind = node.dataset.resKind, s = node.closest('.jv-map-side')?.classList.contains('is-left') ? -1 : 1, stage = this.resMap.stage;
    let next = null;
    if (kind === 'root') {
      if (key === 'ArrowRight' || key === 'ArrowLeft') next = stage.querySelector(`.jv-map-side.${key === 'ArrowRight' ? 'is-right' : 'is-left'} .jv-mind-domain-head`);
    } else {
      const item = this.resItem(node), outward = (key === 'ArrowRight' && s > 0) || (key === 'ArrowLeft' && s < 0), inward = (key === 'ArrowLeft' && s > 0) || (key === 'ArrowRight' && s < 0);
      if (key === 'ArrowUp' || key === 'ArrowDown') {
        const peers = [...item.parentElement.children].filter(c => c.matches('.jv-res-group,.jv-res-node') && !c.classList.contains('is-draft'));
        next = this.resItemNode(peers[peers.indexOf(item) + (key === 'ArrowUp' ? -1 : 1)]);
      } else if (outward) { if (!item.classList.contains('is-collapsed')) next = this.resItemNode(this.resKids(item)[0]); }
      else if (inward) next = this.resItemNode(this.resParentItem(item)) || stage.querySelector('.jv-tree-root');
    }
    if (next) this.resSelect(next);
  },
  resInput(anchor, value, commit, {placeholder = '', cancel} = {}) {
    openStageInput({
      stage: this.resMap.stage,
      getCurrentMap: () => this.resMap?.map,
      anchor,
      value,
      placeholder,
      commit,
      cancel,
      setRefocus: v => { this.resMapRefocus = v; },
      setCommitting: v => { this.resMapCommitting = v; if (v) this.resMapQueuedAdd = null; },
      consumeQueuedAdd: () => { const q = this.resMapQueuedAdd; this.resMapQueuedAdd = null; return q; },
      onAfterCommit: queued => { if (queued && this.resSelected()) this.resAdd(queued); },
      el,
      report
    });
  },
  resEdit() {
    const node = this.resSelected(); if (!node) return;
    const kind = node.dataset.resKind;
    if (kind === 'root') { const label = node.querySelector('strong'); if (!label) return; return this.resInput(label, this.resourceMap.root || '资源 OS', async text => { if (text === this.resourceMap.root) return; this.resourceMap.root = text.slice(0, 40); await this.saveResourceMap(); this.render(); }); }
    if (kind === 'group') { const g = (this.resourceMap.groups || []).find(x => x.id === node.dataset.resGroup), t = node.querySelector('.jv-mind-domain-toggle'), label = t?.children?.[t.children.length - 1] || t; if (!g || !label) return; return this.resInput(label, g.name, async text => { if (text === g.name) return; g.name = text.slice(0, 30); await this.saveResourceMap(); this.render(); }); }
    const item = (this.resourceMap.nodes || []).find(n => n.id === node.dataset.resId), label = node.querySelector('.jv-note-text');
    if (!item || !label) return;
    return this.resInput(label, item.text, async text => { if (text === item.text) return; item.text = text.slice(0, 200); await this.saveResourceMap(); this.render(); });
  },
  resAdd(mode) {
    const node = this.resSelected(); if (!node) return;
    const kind = node.dataset.resKind;
    if (mode === 'parent') { new Notice('暂不支持把节点向上提一级。'); return; }
    if (kind === 'root' || (kind === 'group' && mode === 'sibling')) return this.addResourceGroup().catch(report);
    const item = this.resItem(node);
    if (mode === 'child') {
      if (item.classList.contains('is-collapsed')) { item.classList.remove('is-collapsed'); const ref = this.resRef(item); if (this.resourceCollapsed?.delete(ref.kind + ':' + ref.key)) this.persistCollapsed('resource'); }
      return this.resDraftNode(item, null);
    }
    return this.resDraftNode(this.resParentItem(item), item);
  },
  resDraftNode(parentItem, after) {
    if (!parentItem || !this.resourceMap || this.resourceMap._error) return;
    const box = this.resChildBox(parentItem), parent = this.resRef(parentItem);
    const draft = el(box, 'div', 'jv-note jv-res-node is-draft');
    if (after && after.parentElement === box) after.after(draft);
    const head = el(draft, 'div', 'jv-note-head jv-res-node-head is-unbound');
    const label = el(head, 'span', 'jv-note-text', '新资源');
    requestAnimationFrame(() => {
      if (!label.isConnected || !this.resMap?.stage?.isConnected) return;
      this.resInput(label, '', async text => {
        const entry = {id: 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), text, parent};
        const afterId = after?.matches('.jv-res-node') ? after.dataset.resId : null;
        const at = afterId ? this.resourceMap.nodes.findIndex(n => n.id === afterId) : -1;
        if (at >= 0) this.resourceMap.nodes.splice(at + 1, 0, entry); else this.resourceMap.nodes.push(entry);
        try { await this.saveResourceMap(); } catch (err) { this.resourceMap.nodes = this.resourceMap.nodes.filter(n => n !== entry); throw err; }
        draft.remove(); this.resourceSel = {kind: 'node', key: entry.id}; this.render();
      }, {placeholder: '新资源', cancel: () => draft.remove()});
    });
  },
  async pasteResourceNodes(node, text) {
    if (node.dataset.resKind === 'root') { new Notice('先选中一个分支或资源节点，再粘贴。'); return; }
    const item = this.resItem(node); if (!item) return;
    const parent = this.resRef(item);
    const added = parseOutlineText(text, parent, {
      maxLines: 200, maxLen: 200, childKind: 'node',
      createNode: (label, ref, idx) => ({id: 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + idx, text: label, parent: ref})
    });
    if (!added.length) return;
    this.resourceMap.nodes.push(...added);
    try { await this.saveResourceMap(); } catch (err) { const ids = new Set(added.map(n => n.id)); this.resourceMap.nodes = this.resourceMap.nodes.filter(n => !ids.has(n.id)); throw err; }
    if (this.resourceCollapsed?.delete(parent.kind + ':' + parent.key)) this.persistCollapsed('resource');
    this.resourceSel = {kind: 'node', key: added[0].id};
    new Notice(`已粘贴 ${added.length} 个资源节点`);
    this.render();
  },
  resGroupMenu(elNode, event) {
    const menu = new Menu(), kind = elNode.dataset.resKind;
    menu.addItem(i => i.setTitle(kind === 'root' ? '改导图标题' : '重命名分支').setIcon('pencil').onClick(() => this.resEdit()));
    if (kind === 'group') menu.addItem(i => i.setTitle('新建子节点（Tab）').setIcon('plus').onClick(() => this.resAdd('child')));
    menu.addItem(i => i.setTitle('新建一级分支').setIcon('folder-plus').onClick(() => this.addResourceGroup().catch(report)));
    if (kind === 'root' && RESOURCE_MAP_PATH) menu.addItem(i => i.setTitle('打开资源导图 JSON').setIcon('code').onClick(() => this.openFile(RESOURCE_MAP_PATH, true).catch(report)));
    if (kind === 'group') { menu.addSeparator(); menu.addItem(i => i.setTitle('删除分支').setIcon('trash-2').onClick(() => this.deleteResourceGroup(elNode.dataset.resGroup).catch(report))); }
    menu.showAtMouseEvent(event);
  },
  resNodeMenu(item, event) {
    const menu = new Menu();
    if (item.manual) {
      menu.addItem(i => i.setTitle('打开调用手册').setIcon('book-open').onClick(() => this.openFile(item.manual).catch(report)));
      menu.addItem(i => i.setTitle('在面板内阅读').setIcon('file-text').onClick(() => this.readFile(item.manual, 'handbook').catch(report)));
      menu.addItem(i => i.setTitle('更换关联手册…').setIcon('link').onClick(() => new ResourceManualPickerModal(this, item).open()));
      menu.addItem(i => i.setTitle('取消关联').setIcon('unlink').onClick(() => this.unbindResourceManual(item).catch(report)));
    } else {
      menu.addItem(i => i.setTitle('关联已有手册…').setIcon('link').onClick(() => new ResourceManualPickerModal(this, item).open()));
      menu.addItem(i => i.setTitle('转为调用手册').setIcon('file-plus-2').onClick(() => this.convertResourceNode(item).catch(report)));
    }
    menu.addSeparator();
    menu.addItem(i => i.setTitle('新建子节点（Tab）').setIcon('plus').onClick(() => { const elNode = this.findResNode({kind: 'node', key: item.id}); if (elNode) { this.resSelect(elNode, {reveal: false}); this.resAdd('child'); } }));
    menu.addItem(i => i.setTitle('重命名').setIcon('pencil').onClick(() => { const elNode = this.findResNode({kind: 'node', key: item.id}); if (elNode) { this.resSelect(elNode, {reveal: false}); this.resEdit(); } }));
    menu.addItem(i => i.setTitle('删除节点').setIcon('trash-2').onClick(() => this.deleteResourceNode(item).catch(report)));
    if (event?.clientX != null) menu.showAtMouseEvent(event);
    else { const r = this.findResNode({kind: 'node', key: item.id})?.getBoundingClientRect(); menu.showAtPosition({x: r?.left || 0, y: r?.bottom || 0}); }
  },
  clearResDrag() {
    this.resMap?.map?.classList.remove('is-dragging-map');
    this.resDrag = null; this.resGhost?.remove(); this.resGhost = null; this.resGhostTarget = null;
    for (const n of this.contentEl.querySelectorAll('.is-dragging,.is-drop-target')) n.classList.remove('is-dragging', 'is-drop-target');
  },
  resDropTarget(event, drag) {
    const dragItem = drag.el ? this.resItem(drag.el) : null;
    const head = event.target?.closest?.('.jv-mind-domain-head,.jv-res-node-head');
    if (head?.closest('.jv-drop-ghost') || event.target?.closest?.('.jv-drop-ghost')) return this.resGhostTarget;
    if (!head) return null;
    const item = this.resItem(head); if (!item) return null;
    if (dragItem && (dragItem === item || dragItem.contains(item))) return null;
    const kind = head.dataset.resKind, r = head.getBoundingClientRect(), rel = r.height ? (event.clientY - r.top) / r.height : 0.5;
    const asChild = () => { const ref = this.resRef(item); return {parentItem: item, parentRef: ref, refEl: null, id: ref.kind + ':' + ref.key + '|end'}; };
    const asSibling = after => {
      const parentItem = this.resParentItem(item); if (!parentItem) return null;
      const ref = this.resRef(parentItem); let refEl = after ? item.nextElementSibling : item;
      while (refEl && (refEl === dragItem || refEl.classList.contains('jv-drop-ghost') || !refEl.matches('.jv-res-node'))) refEl = refEl.nextElementSibling;
      return {parentItem, parentRef: ref, refEl, id: ref.kind + ':' + ref.key + '|' + (refEl ? refEl.dataset.resId : 'end')};
    };
    if (kind === 'group') return asChild();
    if (rel < 0.3) return asSibling(false) || asChild();
    if (rel > 0.7) return asSibling(true) || asChild();
    return asChild();
  },
  showResGhost(target) {
    if (this.resGhostTarget?.id === target.id) return;
    this.resGhostTarget = target;
    for (const n of this.contentEl.querySelectorAll('.is-drop-target')) n.classList.remove('is-drop-target');
    this.resItemNode(target.parentItem)?.classList.add('is-drop-target');
    if (target.parentItem.classList.contains('is-collapsed')) { this.resGhost?.remove(); return; }
    if (!this.resGhost) {
      this.resGhost = target.parentItem.ownerDocument.createElement('div');
      this.resGhost.className = 'jv-note jv-drop-ghost'; this.resGhost.setAttribute('aria-hidden', 'true');
      const h = this.resGhost.ownerDocument.createElement('div'); h.className = 'jv-note-head'; h.textContent = '放到这里';
      this.resGhost.append(h);
    }
    const box = this.resChildBox(target.parentItem);
    box.insertBefore(this.resGhost, target.refEl && target.refEl.parentElement === box ? target.refEl : null);
  },
  installResourceDnD(map) {
    map.addEventListener('dragover', event => { if (this.resDrag) edgePanCanvas(this.resMap, event); }, true);
    map.addEventListener('dragover', event => { const drag = this.resDrag; if (!drag) return; const target = this.resDropTarget(event, drag) || this.resGhostTarget; if (!target) return; event.preventDefault(); if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'; this.showResGhost(target); });
    map.addEventListener('dragenter', event => { if (this.resDrag && (this.resGhostTarget || this.resDropTarget(event, this.resDrag))) event.preventDefault(); });
    map.addEventListener('drop', async event => {
      const drag = this.resDrag; if (!drag) return;
      const target = this.resGhostTarget || this.resDropTarget(event, drag); if (!target) return;
      event.preventDefault(); event.stopPropagation();
      this.showResGhost(target);
      const box = this.resChildBox(target.parentItem), dragKey = 'node:' + drag.id, keys = [];
      for (const child of [...box.children]) {
        if (child.classList.contains('jv-drop-ghost')) keys.push(dragKey);
        else if (child.matches('.jv-res-node') && child.dataset.resId !== drag.id) keys.push('node:' + child.dataset.resId);
      }
      if (!keys.includes(dragKey)) keys.push(dragKey);
      this.clearResDrag();
      const item = (this.resourceMap?.nodes || []).find(n => n.id === drag.id); if (!item) return;
      if (target.parentRef.kind === 'node' && this.resDescendants(item.id).has(target.parentRef.key)) { new Notice('不能拖到它自己下面。'); return; }
      const before = item.parent, pKey = target.parentRef.kind + ':' + target.parentRef.key, prevOrder = this.resourceMap.order[pKey];
      item.parent = {kind: target.parentRef.kind, key: target.parentRef.key};
      this.resourceMap.order[pKey] = keys;
      try { await this.saveResourceMap(); } catch (err) { item.parent = before; if (prevOrder) this.resourceMap.order[pKey] = prevOrder; else delete this.resourceMap.order[pKey]; report(err); return; }
      if (this.resourceCollapsed?.delete(pKey)) this.persistCollapsed('resource');
      this.resourceSel = {kind: 'node', key: item.id}; this.render();
    });
  },

  // ===== 选题库（想法与知识分支） =====
  ideaNodeMap() { return new Map((this.ideaState?.nodes || []).map(n => [n.id, n])); },
  ideaBranchPath(branchId) {
    const byId = this.ideaNodeMap(), rootId = this.ideaState?.rootId || 'K0';
    if (!branchId || branchId === '__unassigned') return '待归类';
    const parts = [], seen = new Set(); let cur = byId.get(branchId);
    while (cur && !seen.has(cur.id)) { seen.add(cur.id); if (cur.id !== rootId) parts.unshift(cur.title); cur = cur.parent ? byId.get(cur.parent) : null; }
    return parts.length ? parts.join(' / ') : (byId.get(rootId)?.title || '选题库');
  },
  ideaBranchOptions() {
    const nodes = this.ideaState?.nodes || [], rootId = this.ideaState?.rootId || 'K0';
    if (!nodes.length) return [{id: 'K0', label: '选题库'}];
    const kids = new Map();
    for (const n of nodes) { const p = n.parent || ''; if (!kids.has(p)) kids.set(p, []); kids.get(p).push(n); }
    const out = [], walk = (id, depth) => {
      const n = nodes.find(x => x.id === id); if (!n) return;
      out.push({id: n.id, label: (depth ? '　'.repeat(depth) + '└ ' : '') + n.title});
      for (const ch of kids.get(id) || []) walk(ch.id, depth + 1);
    };
    walk(rootId, 0);
    return out;
  },
  filteredIdeas() {
    const q = this.ideaQuery.trim().toLowerCase();
    return (this.ideaState?.cards || []).filter(c => {
      if (this.ideaFilter === 'live' && !(isIdeaLive ? isIdeaLive(c) : c.activity !== 'closed' && c.activity !== 'rejected')) return false;
      if (this.ideaFilter === 'active' && c.activity !== 'active') return false;
      if (this.ideaFilter === 'candidate' && c.activity !== 'candidate') return false;
      if (this.ideaFilter === 'paused' && c.activity !== 'paused' && c.activity !== 'blocked') return false;
      if (this.ideaPriority !== 'all' && c.effectivePriority !== this.ideaPriority) return false;
      if (q && ![c.title, c.id, c.summary, c.detail, c.nextStep, c.project, this.ideaBranchPath(c.primaryBranch)].join(' ').toLowerCase().includes(q)) return false;
      return true;
    });
  },
  ideaNotesUnder(kind, key) { return (this.ideaState?.notes || []).filter(n => n.parent?.kind === kind && n.parent?.key === key); },
  ideaNoteDescendants(id) {
    const out = new Set([id]); let grew = true;
    while (grew) { grew = false; for (const n of this.ideaState?.notes || []) if (n.parent?.kind === 'note' && out.has(n.parent.key) && !out.has(n.id)) { out.add(n.id); grew = true; } }
    return out;
  },
  ideaNoteBranch(note) {
    let ref = note?.parent; const rootId = this.ideaState?.rootId || 'K0';
    for (let guard = 0; ref && guard < 64; guard++) {
      if (ref.kind === 'branch') return ref.key;
      if (ref.kind === 'idea') { const card = (this.ideaState?.cards || []).find(c => c.id === ref.key); return card?.primaryBranch || rootId; }
      if (ref.kind !== 'note') return rootId;
      ref = (this.ideaState?.notes || []).find(n => n.id === ref.key)?.parent;
    }
    return rootId;
  },
  ideaBranchDescendants(branchId) {
    const out = new Set([branchId]); let grew = true;
    while (grew) { grew = false; for (const n of this.ideaState?.nodes || []) if (out.has(n.parent) && !out.has(n.id)) { out.add(n.id); grew = true; } }
    return out;
  },
  renderIdeaOrdered(parentKey, entries) {
    const list = this.ideaState?.order?.[parentKey] || [], at = new Map(list.map((k, i) => [k, i]));
    entries.map((e, i) => [e, at.has(e.key) ? at.get(e.key) : list.length + i]).sort((a, b) => a[1] - b[1]).forEach(([e]) => e.render());
  },
  ignoreIdeaPath(path) {
    if (!path) return;
    this.ignoredIdeaModifyPath = path;
    clearTimeout(this.ideaModifyIgnoreTimer);
    this.ideaModifyIgnoreTimer = setTimeout(() => { if (this.ignoredIdeaModifyPath === path) this.ignoredIdeaModifyPath = null; }, 1500);
  },
  async updateIdeaCard(idea, patch) {
    if (!this.plugin.ideas) throw new Error('选题库模块未启用。');
    this.ignoreIdeaPath(idea.path);
    await this.plugin.ideas.updateIdea(idea, patch);
    if (patch.title !== undefined) idea.title = String(patch.title).replace(/\s+/g, ' ').trim();
    if (patch.stage !== undefined) idea.stage = patch.stage;
    if (patch.activity !== undefined) idea.activity = patch.activity;
    if (patch.userPriority !== undefined) { idea.userPriority = patch.userPriority; idea.effectivePriority = idea.userPriority !== 'unset' ? idea.userPriority : idea.suggestedPriority; }
    if (patch.primaryBranch !== undefined) idea.primaryBranch = patch.primaryBranch;
    if (patch.nextStep !== undefined) idea.nextStep = String(patch.nextStep).replace(/\s+/g, ' ').trim();
    if (patch.project !== undefined) idea.project = String(patch.project).replace(/\s+/g, ' ').trim();
    this.render();
  },
  async saveIdeaMapMeta() {
    if (!this.ideaState || this.ideaState._error || !this.plugin.ideas) throw new Error('选题库导图尚未就绪。');
    if (this.collapsedSaveTimers?.has('idea')) { clearTimeout(this.collapsedSaveTimers.get('idea')); this.collapsedSaveTimers.delete('idea'); }
    if (this.ideaCollapsed) this.ideaState.collapsed = [...this.ideaCollapsed];
    this.ignoreModifyPath(this.plugin.ideas.mapPath, 1500);
    const clean = await this.plugin.ideas.saveMapMeta({notes: this.ideaState.notes || [], order: this.ideaState.order || {}, colors: this.ideaState.colors || {}, collapsed: this.ideaState.collapsed || []});
    this.ideaState.notes = clean.notes; this.ideaState.order = clean.order; this.ideaState.colors = clean.colors; this.ideaState.collapsed = clean.collapsed;
  },
  async addIdeaBranch(parentId) {
    if (!this.ideaState || this.ideaState._error || !this.plugin.ideas) return;
    const rootId = this.ideaState.rootId || 'K0', pid = parentId || rootId;
    this.ignoreIdeaPath(this.plugin.ideas.nodesPath);
    const branch = await this.plugin.ideas.addBranch(this.ideaState, {parentId: pid, title: '新分支'});
    this.ideaState.nodes.push(branch);
    if (pid === rootId) {
      const pal = IDEA_PALETTE || ['#8ccfb0', '#8ab6e8', '#e6c26e', '#b7a3e0', '#f09a97', '#79c6c9'];
      const used = new Set(Object.values(this.ideaState.colors || {}));
      this.ideaState.colors = this.ideaState.colors || {};
      this.ideaState.colors[branch.id] = pal.find(c => !used.has(c)) || pal[this.ideaState.nodes.length % pal.length];
      await this.saveIdeaMapMeta().catch(() => {});
    } else if (this.ideaCollapsed?.delete('branch:' + pid)) this.persistCollapsed('idea');
    const kind = pid === rootId ? 'branch' : 'subbranch';
    this.ideaSel = {kind, key: branch.id}; this.render();
    const node = this.findIdeaNode(this.ideaSel); if (node) { this.ideaSelect(node); this.ideaEdit(); }
  },
  async renameIdeaBranch(branchId, title) {
    if (!this.ideaState || !this.plugin.ideas) return;
    this.ignoreIdeaPath(this.plugin.ideas.nodesPath);
    await this.plugin.ideas.renameBranch(this.ideaState, branchId, title);
    this.render();
  },
  async deleteIdeaBranch(branchId) {
    if (!this.ideaState || !this.plugin.ideas) return;
    const rootId = this.ideaState.rootId || 'K0';
    if (branchId === rootId) { new Notice('不能删除根节点。'); return; }
    const target = this.ideaState.nodes.find(n => n.id === branchId); if (!target) return;
    const subCount = this.ideaState.nodes.filter(n => n.parent === branchId).length;
    const cardCount = (this.ideaState.cards || []).filter(c => c.primaryBranch === branchId).length;
    if ((subCount || cardCount) && !window.confirm(`删除分支「${target.title}」？（下面的 ${subCount} 个子分支与 ${cardCount} 张选题卡会自动归入上一级分支，文件不会丢失）`)) return;
    this.ignoreIdeaPath(this.plugin.ideas.nodesPath);
    const fallback = await this.plugin.ideas.deleteBranch(this.ideaState, branchId);
    this.ideaState.nodes = this.ideaState.nodes.filter(n => n.id !== branchId);
    let metaDirty = false;
    for (const note of this.ideaState.notes || []) { if (note.parent?.kind === 'branch' && note.parent.key === branchId) { note.parent = {kind: 'branch', key: fallback}; metaDirty = true; } }
    if (this.ideaState.colors?.[branchId]) { delete this.ideaState.colors[branchId]; metaDirty = true; }
    if (metaDirty) await this.saveIdeaMapMeta().catch(() => {});
    this.ideaSel = {kind: fallback === rootId ? 'root' : 'branch', key: fallback === rootId ? 'root' : fallback};
    this.render();
  },
  async deleteIdeaNote(note) {
    const ids = this.ideaNoteDescendants(note.id);
    if (ids.size > 1 && !window.confirm(`删除「${note.text}」及下面的 ${ids.size - 1} 个脑暴节点？`)) return;
    const parent = note.parent;
    this.ideaState.notes = (this.ideaState.notes || []).filter(n => !ids.has(n.id));
    await this.saveIdeaMapMeta();
    const rootId = this.ideaState?.rootId || 'K0';
    if (parent?.kind === 'note') this.ideaSel = {kind: 'note', key: parent.key};
    else if (parent?.kind === 'idea') this.ideaSel = {kind: 'idea', key: parent.key};
    else if (parent?.kind === 'branch') { const b = this.ideaNodeMap().get(parent.key); this.ideaSel = b && b.parent === rootId ? {kind: 'branch', key: b.id} : b ? {kind: 'subbranch', key: b.id} : {kind: 'root', key: 'root'}; }
    else this.ideaSel = {kind: 'root', key: 'root'};
    this.render();
  },
  convertIdeaNote(note) {
    const branch = this.ideaNoteBranch(note);
    new IdeaCreateModal(this, {
      title: note.text, primaryBranch: branch,
      onCreated: async res => {
        for (const n of this.ideaState?.notes || []) if (n.parent?.kind === 'note' && n.parent.key === note.id) n.parent = {kind: 'idea', key: res.id};
        this.ideaState.notes = (this.ideaState.notes || []).filter(n => n.id !== note.id);
        await this.saveIdeaMapMeta().catch(() => {});
        this.ideaSel = {kind: 'idea', key: res.id};
      }
    }).open();
  },
  ideasViewSwitch(parent, active) {
    const g = el(parent, 'div', 'jv-view-switch'); g.setAttribute('role', 'tablist'); g.setAttribute('aria-label', '选题库视图');
    for (const [id, label, sym] of [['map', '导图', 'network'], ['list', '列表', 'list']]) {
      const b = btn(g, label, () => { if (this.ideasView !== id) { this.ideasView = id; this.render(); } }, 'jv-view-tab' + (active === id ? ' is-active' : ''), sym);
      b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(active === id));
    }
  },
  ideas(body) {
    this.ensureCollapsedState();
    const isMap = this.ideasView !== 'list';
    body.classList.add('jv-board-page');
    const h = el(body, 'header', 'jv-board-head');
    el(el(h, 'div', ''), 'h1', 'jv-greet', '选题库');
    const actions = el(h, 'div', 'jv-actions');
    this.ideasViewSwitch(actions, isMap ? 'map' : 'list');
    if (isMap && this.ideaState && !this.ideaState._error) btn(actions, '新建分支', () => this.addIdeaBranch(this.ideaState.rootId).catch(report), 'jv-btn is-quiet', 'folder-plus');
    if (this.ideaState && !this.ideaState._error) btn(actions, '新建选题', () => new IdeaCreateModal(this, {primaryBranch: this.ideaState.nodes?.find(n => n.parent === this.ideaState.rootId)?.id || this.ideaState.rootId}).open(), 'jv-btn is-primary', 'plus');

    if (!this.ideaState) { el(body, 'p', 'jv-muted', '正在读取选题库…'); return; }
    if (this.ideaState._error) { el(body, 'p', 'life-error', this.ideaState._error); btn(body, '重新加载', () => this.refresh(['ideas']), 'life-btn is-quiet', 'refresh-cw'); return; }

    const bar = el(body, 'div', 'jv-filters jv-idea-filters');
    const statusSeg = el(bar, 'div', 'jv-seg');
    for (const [id, label] of [['live', '活跃与候选'], ['active', '推进中'], ['candidate', '候选'], ['paused', '暂停/阻塞'], ['all', '全部']]) {
      const b = btn(statusSeg, label, () => { this.ideaFilter = id; this.render(); }, this.ideaFilter === id ? 'is-active' : '');
      b.setAttribute('aria-pressed', String(this.ideaFilter === id));
    }
    const prioSeg = el(bar, 'div', 'jv-seg');
    for (const [id, label] of [['all', '全优先级'], ['P0', 'P0'], ['P1', 'P1'], ['P2', 'P2'], ['P3', 'P3']]) {
      const b = btn(prioSeg, label, () => { this.ideaPriority = id; this.render(); }, this.ideaPriority === id ? 'is-active' : '');
      b.setAttribute('aria-pressed', String(this.ideaPriority === id));
    }
    const search = el(bar, 'input', 'jv-search');
    search.type = 'search'; search.placeholder = '搜索选题、分支或下一步…'; search.setAttribute('aria-label', '搜索选题'); search.value = this.ideaQuery;
    const host = el(body, 'div', 'jv-board jv-idea-stage-host');
    const draw = () => {
      host.empty();
      if (isMap) this.drawIdeaMap(host); else this.drawIdeaList(host);
    };
    search.addEventListener('input', () => { this.ideaQuery = search.value; draw(); });
    draw();
  },
  drawIdeaList(target) {
    const list = this.filteredIdeas();
    if (!list.length) { el(target, 'p', 'life-empty', '当前筛选下没有选题。'); return; }
    const nodes = this.ideaState.nodes || [], rootId = this.ideaState.rootId || 'K0', byId = this.ideaNodeMap();
    const l1List = nodes.filter(n => n.parent === rootId);
    const topBranchOf = branchId => {
      let cur = byId.get(branchId), seen = new Set();
      while (cur && !seen.has(cur.id)) { seen.add(cur.id); if (cur.parent === rootId) return cur.id; cur = byId.get(cur.parent); }
      return '__unassigned';
    };
    const groups = new Map(l1List.map(b => [b.id, []])); groups.set('__unassigned', []);
    for (const c of list) { const top = topBranchOf(c.primaryBranch); (groups.get(top) || groups.get('__unassigned')).push(c); }
    const wrap = el(target, 'div', 'jv-idea-list');
    const renderGroup = (branch, cards, color) => {
      if (!cards.length) return;
      const sec = el(wrap, 'section', 'jv-idea-list-group');
      const hd = el(sec, 'header', 'jv-idea-list-head');
      const dot = el(hd, 'span', 'jv-idea-list-dot'); dot.style.background = color;
      el(hd, 'h2', '', branch.title);
      el(hd, 'span', 'jv-muted', `${cards.length} 项`);
      const rows = el(sec, 'div', 'jv-idea-list-rows');
      for (const it of cards) {
        const row = el(rows, 'button', 'jv-idea-list-row'); row.type = 'button'; row.dataset.ideaId = it.id;
        row.addEventListener('click', () => new IdeaDetailModal(this, it).open());
        const top = el(row, 'div', 'jv-idea-list-top');
        if (it.effectivePriority && it.effectivePriority !== 'unset') el(top, 'span', 'jv-pill is-prio-' + it.effectivePriority.toLowerCase(), it.effectivePriority);
        el(top, 'span', 'jv-idea-list-title', it.title);
        const pills = el(top, 'span', 'jv-idea-list-pills');
        const sub = byId.get(it.primaryBranch);
        if (sub && sub.id !== branch.id && sub.id !== rootId) el(pills, 'span', 'jv-idea-list-branch', sub.title);
        el(pills, 'span', 'jv-pill', (IDEA_STAGE_LABEL || {})[it.stage] || it.stage);
        el(pills, 'span', 'jv-pill is-idea-' + it.activity, (IDEA_ACTIVITY_LABEL || {})[it.activity] || it.activity);
        const subText = it.nextStep || it.summary;
        if (subText) el(row, 'div', 'jv-idea-list-sub', subText);
      }
    };
    l1List.forEach((b, i) => renderGroup(b, groups.get(b.id) || [], this.ideaState.colors?.[b.id] || (IDEA_PALETTE || [])[i % 8] || '#4e8f73'));
    renderGroup({id: '__unassigned', title: '待归类'}, groups.get('__unassigned') || [], '#7d8b85');
  },
  drawIdeaMap(target) {
    this.disconnectMapObservers(); this.ideaMap = null;
    const nodes = this.ideaState.nodes || [], rootId = this.ideaState.rootId || 'K0', byId = this.ideaNodeMap();
    const rootNode = byId.get(rootId) || {id: rootId, title: '选题库', parent: ''};
    const cards = this.filteredIdeas(), filtering = this.ideaFilter !== 'live' || this.ideaPriority !== 'all' || !!this.ideaQuery.trim();
    const childBranches = new Map();
    for (const n of nodes) { if (!n.parent) continue; if (!childBranches.has(n.parent)) childBranches.set(n.parent, []); childBranches.get(n.parent).push(n); }
    const cardsByBranch = new Map(), orphanCards = [];
    for (const c of cards) {
      const b = c.primaryBranch;
      if (b && b !== rootId && byId.has(b)) { if (!cardsByBranch.has(b)) cardsByBranch.set(b, []); cardsByBranch.get(b).push(c); }
      else orphanCards.push(c);
    }
    const subtreeCount = id => {
      let n = (cardsByBranch.get(id) || []).length;
      for (const ch of childBranches.get(id) || []) n += subtreeCount(ch.id);
      return n;
    };
    const map = el(target, 'div', 'jv-columns jv-task-tree jv-idea-tree');
    map.tabIndex = 0; map.setAttribute('role', 'region'); map.setAttribute('aria-label', '选题库导图');
    this.installBoardScroll(map);
    const stage = el(map, 'div', 'jv-map-stage');
    const root = el(stage, 'div', 'jv-tree-root'); root.dataset.ideaKind = 'root';
    el(root, 'strong', '', rootNode.title || '选题库'); el(root, 'span', 'jv-tree-count', `${cards.length} 项`);
    const branches = el(stage, 'div', 'jv-tree-branches');
    const sides = {right: el(branches, 'div', 'jv-map-side is-right'), left: el(branches, 'div', 'jv-map-side is-left')};
    const weight = {right: 0, left: 0}; let order = 0;
    const l1 = childBranches.get(rootId) || [];
    const pal = IDEA_PALETTE || ['#8ccfb0', '#8ab6e8', '#e6c26e', '#b7a3e0', '#f09a97', '#79c6c9'];
    const ctx = {childBranches, cardsByBranch, filtering};
    l1.forEach((branch, i) => {
      const count = subtreeCount(branch.id), kids = childBranches.get(branch.id) || [], notes = this.ideaNotesUnder('branch', branch.id);
      if (filtering && !count && !notes.length) return;
      const side = weight.right <= weight.left ? 'right' : 'left';
      weight[side] += Math.max(2, count + kids.length);
      const color = this.ideaState.colors?.[branch.id] || pal[i % pal.length];
      const wrap = this.renderIdeaDomain(sides[side], branch, color, count, ctx);
      if (wrap?.style) wrap.style.order = String(order++);
    });
    if (orphanCards.length) {
      const side = weight.right <= weight.left ? 'right' : 'left';
      const wrap = this.renderIdeaDomain(sides[side], {id: '__unassigned', title: '待归类', virtual: true}, '#7d8b85', orphanCards.length, {...ctx, cardsByBranch: new Map([...cardsByBranch, ['__unassigned', orphanCards]])});
      if (wrap?.style) wrap.style.order = String(order++);
    }
    this.installIdeaDnD(map);
    this.installIdeaLinks(map);
  },
  renderIdeaDomain(parent, branch, color, total, ctx) {
    const key = 'branch:' + branch.id, collapsed = !ctx.filtering && this.ideaCollapsed.has(key);
    const wrap = el(parent, 'section', 'jv-mind-domain jv-idea-branch' + (branch.virtual ? ' is-virtual' : ''));
    wrap.dataset.ideaBranch = branch.id; wrap.style.setProperty('--jv-mind-color', color);
    if (collapsed) wrap.classList.add('is-collapsed');
    const head = el(wrap, 'header', 'jv-mind-domain-head'); head.dataset.ideaKind = 'branch'; head.dataset.ideaBranch = branch.id;
    let toggle, fold;
    const flip = () => {
      const next = !this.ideaCollapsed.has(key);
      if (next) this.ideaCollapsed.add(key); else this.ideaCollapsed.delete(key);
      this.persistCollapsed('idea');
      wrap.classList.toggle('is-collapsed', next);
      toggle.setAttribute('aria-expanded', String(!next));
      toggle.setAttribute('aria-label', (next ? '展开' : '折叠') + '分支 ' + branch.title);
      fold.setAttribute('aria-label', (next ? '展开' : '折叠') + '分支 ' + branch.title);
      const glyph = toggle.querySelector('.life-icon'); if (glyph) setIcon(glyph, next ? 'chevron-right' : 'chevron-down');
    };
    toggle = btn(head, branch.title, flip, 'jv-mind-domain-toggle', collapsed ? 'chevron-right' : 'chevron-down');
    toggle.setAttribute('aria-expanded', String(!collapsed)); toggle.setAttribute('aria-label', (collapsed ? '展开' : '折叠') + '分支 ' + branch.title);
    el(head, 'span', 'jv-mind-domain-count', String(total));
    fold = btn(head, '', flip, 'jv-map-fold'); fold.dataset.count = String(total); fold.setAttribute('aria-label', (collapsed ? '展开' : '折叠') + '分支 ' + branch.title);
    const categories = el(wrap, 'div', 'jv-mind-categories');
    const subBranches = ctx.childBranches.get(branch.id) || [];
    const directCards = ctx.cardsByBranch.get(branch.id) || [];
    const notes = branch.virtual ? [] : this.ideaNotesUnder('branch', branch.id);
    this.renderIdeaOrdered('branch:' + branch.id, [
      ...subBranches.map(sub => ({key: 'branch:' + sub.id, render: () => this.renderIdeaSubBranch(categories, sub, ctx)})),
      ...directCards.map(card => ({key: 'idea:' + card.id, render: () => this.renderIdeaCard(categories, card)})),
      ...notes.map(note => ({key: 'note:' + note.id, render: () => this.renderIdeaNote(categories, note)}))
    ]);
    return wrap;
  },
  renderIdeaSubBranch(parent, branch, ctx) {
    const directCards = ctx.cardsByBranch.get(branch.id) || [];
    const deeper = ctx.childBranches.get(branch.id) || [];
    const notes = this.ideaNotesUnder('branch', branch.id);
    const countSub = id => (ctx.cardsByBranch.get(id) || []).length + (ctx.childBranches.get(id) || []).reduce((s, c) => s + countSub(c.id), 0);
    const total = countSub(branch.id);
    if (ctx.filtering && !total && !notes.length) return;
    const col = el(parent, 'section', 'jv-column jv-mind-column jv-idea-subbranch'); col.dataset.ideaBranch = branch.id;
    const ck = 'branch:' + branch.id, collapsed = !ctx.filtering && this.ideaCollapsed.has(ck);
    if (collapsed) col.classList.add('is-collapsed');
    const hd = el(col, 'header', 'jv-col-head'); hd.dataset.ideaKind = 'subbranch'; hd.dataset.ideaBranch = branch.id;
    const toggle = btn(hd, '', () => {
      const next = !this.ideaCollapsed.has(ck);
      if (next) this.ideaCollapsed.add(ck); else this.ideaCollapsed.delete(ck);
      this.persistCollapsed('idea');
      col.classList.toggle('is-collapsed', next);
      toggle.setAttribute('aria-expanded', String(!next));
      toggle.setAttribute('aria-label', (next ? '展开' : '折叠') + '子分支 ' + branch.title);
      const glyph = toggle.querySelector('.life-icon'); if (glyph) setIcon(glyph, next ? 'chevron-right' : 'chevron-down');
    }, 'jv-col-toggle', collapsed ? 'chevron-right' : 'chevron-down');
    toggle.dataset.count = String(total); toggle.setAttribute('aria-expanded', String(!collapsed)); toggle.setAttribute('aria-label', (collapsed ? '展开' : '折叠') + '子分支 ' + branch.title);
    el(hd, 'span', 'jv-col-name', branch.title);
    el(hd, 'span', 'jv-col-count', String(total));
    btn(hd, '', () => new IdeaCreateModal(this, {primaryBranch: branch.id}).open(), 'jv-icon-btn', 'plus').setAttribute('aria-label', '在 ' + branch.title + ' 新建选题');
    const cards = el(col, 'div', 'jv-cards');
    if (!directCards.length && !deeper.length && !notes.length) el(cards, 'p', 'jv-muted', '暂无选题');
    this.renderIdeaOrdered('branch:' + branch.id, [
      ...deeper.map(sub => ({key: 'branch:' + sub.id, render: () => this.renderIdeaSubBranch(cards, sub, ctx)})),
      ...directCards.map(card => ({key: 'idea:' + card.id, render: () => this.renderIdeaCard(cards, card)})),
      ...notes.map(note => ({key: 'note:' + note.id, render: () => this.renderIdeaNote(cards, note)}))
    ]);
    return col;
  },
  renderIdeaCard(parent, idea) {
    const card = el(parent, 'article', 'jv-card is-mindmap jv-idea-card is-idea-' + idea.activity);
    card.tabIndex = -1; card.setAttribute('aria-label', idea.title);
    card.dataset.ideaKind = 'idea'; card.dataset.ideaId = idea.id; card.dataset.ideaPath = idea.path;
    const open = () => new IdeaDetailModal(this, idea).open();
    card.addEventListener('click', e => { if (!this.ideaDrag && !e.target.closest('button')) open(); });
    card.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target === card) open(); });
    const row = el(card, 'div', 'jv-card-row'), heading = el(row, 'h3', 'jv-card-title');
    btn(heading, idea.title, open, 'jv-card-open');
    if (idea.effectivePriority && idea.effectivePriority !== 'unset') el(row, 'span', 'jv-idea-badge is-prio-' + idea.effectivePriority.toLowerCase(), idea.effectivePriority);
    btn(row, '', open, 'jv-card-detail', 'panel-right-open').setAttribute('aria-label', '打开选题详情：' + idea.title);
    this.installIdeaDragSource(card, {kind: 'idea', key: idea.id, idea});
    this.renderIdeaNoteChildren(card, row, 'idea', idea.id, 'jv-node-children');
    return card;
  },
  renderIdeaNoteChildren(item, head, kind, key, cls) {
    const kids = this.ideaNotesUnder(kind, key); if (!kids.length) return;
    const ck = kind + ':' + key, collapsed = this.ideaCollapsed?.has(ck);
    if (collapsed) item.classList.add('is-collapsed');
    const fold = btn(head, '', () => {
      const next = !this.ideaCollapsed.has(ck);
      if (next) this.ideaCollapsed.add(ck); else this.ideaCollapsed.delete(ck);
      this.persistCollapsed('idea');
      item.classList.toggle('is-collapsed', next);
      fold.setAttribute('aria-label', next ? '展开' : '折叠');
    }, 'jv-node-fold');
    fold.dataset.count = String(kids.length); fold.setAttribute('aria-label', collapsed ? '展开' : '折叠');
    const box = el(item, 'div', cls);
    this.renderIdeaOrdered(kind + ':' + key, kids.map(note => ({key: 'note:' + note.id, render: () => this.renderIdeaNote(box, note)})));
  },
  renderIdeaNote(container, note) {
    const wrap = el(container, 'div', 'jv-note jv-idea-note'); wrap.dataset.ideaNoteId = note.id;
    const head = el(wrap, 'div', 'jv-note-head'); head.dataset.ideaKind = 'note'; head.dataset.ideaNoteId = note.id;
    this.renderNodeText(el(head, 'span', 'jv-note-text'), note.text, IDEA_MAP_PATH || '');
    const convert = btn(head, '', () => this.convertIdeaNote(note), 'jv-note-convert', 'sparkles');
    convert.setAttribute('aria-label', '转为正式选题卡：' + note.text); convert.title = '转为正式选题卡';
    this.installIdeaDragSource(head, {kind: 'note', key: note.id});
    this.renderIdeaNoteChildren(wrap, head, 'note', note.id, 'jv-note-children');
    return wrap;
  },

  installIdeaLinks(map) {
    const view = this.ideaMapView || (this.ideaMapView = {x: 0, y: 0, k: 1, touched: false});
    installTreeCanvas({
      host: this,
      map,
      viewState: view,
      panIgnoreSelector: 'button,a,input,[data-idea-kind],.jv-card,.jv-map-zoom',
      onAfterLinks: () => this.placeIdeaOverlay?.(),
      onIdle: () => this.placeIdeaOverlay?.(),
      onSetupEditing: handle => {
        this.ideaMap = handle;
        this.installIdeaEditing(handle.map, handle.stage, handle.active);
      },
      el,
      btn
    });
  },
  handleIdeaMapKeydown(event) {
    const m = this.ideaMap; if (!m?.map?.isConnected || event.__drShiMapHandled) return;
    m.refreshActive?.();
    if (!m.active?.() || event.isComposing || event.target?.closest?.('.jv-map-input')) return;
    const k = event.key;
    if (this.ideaMapCommitting) {
      if (k === 'Enter' && !event.metaKey && !event.ctrlKey && !event.altKey) { this.ideaMapQueuedAdd = 'sibling'; event.__drShiMapHandled = true; event.preventDefault(); event.stopPropagation(); }
      else if (k === 'Tab' && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey) { this.ideaMapQueuedAdd = 'child'; event.__drShiMapHandled = true; event.preventDefault(); event.stopPropagation(); }
      return;
    }
    const node = this.ideaSelected(); if (!node) return;
    const kind = node.dataset.ideaKind, mod = event.metaKey || event.ctrlKey || event.altKey;
    if ((k === ' ' || k === 'F2') && !mod) this.ideaEdit();
    else if (k === 'Enter' && !event.altKey) {
      if (event.metaKey || event.ctrlKey) {
        if (kind === 'idea') node.querySelector('.jv-card-detail')?.click();
        else if (kind === 'note') { const note = (this.ideaState?.notes || []).find(n => n.id === node.dataset.ideaNoteId); if (note) this.convertIdeaNote(note); }
      } else this.ideaAdd('sibling');
    } else if (k === 'Tab' && !mod) this.ideaAdd(event.shiftKey ? 'parent' : 'child');
    else if ((k === 'Delete' || k === 'Backspace') && !mod) {
      if (kind === 'note') { const note = (this.ideaState?.notes || []).find(n => n.id === node.dataset.ideaNoteId); if (note) this.deleteIdeaNote(note).catch(report); }
      else if ((kind === 'branch' || kind === 'subbranch') && node.dataset.ideaBranch !== '__unassigned') this.deleteIdeaBranch(node.dataset.ideaBranch).catch(report);
      else new Notice(kind === 'idea' ? '正式选题卡请在详情中改为「已结束」或「否决」，不直接删除。' : '这一层不能删除。');
    } else if (k === 'Escape' && !mod) this.ideaSelect(null);
    else if (k.startsWith('Arrow') && !mod) this.ideaMove(k);
    else return;
    event.__drShiMapHandled = true; event.preventDefault(); event.stopPropagation();
    const ae = (m.map.ownerDocument || (typeof document !== 'undefined' ? document : null))?.activeElement;
    if (ae !== m.map && !ae?.closest?.('.jv-map-input')) m.map.focus({preventScroll: true});
  },
  installIdeaEditing(map, stage, active) {
    Object.assign(this.ideaMap, createAddOverlay(stage, {
      onAddSibling: () => this.ideaAdd('sibling'),
      onAddChild: () => this.ideaAdd('child'),
      el, btn
    }));
    const controls = '.jv-col-toggle,.jv-map-fold,.jv-node-fold,.jv-note-convert,.jv-map-add,.jv-icon-btn,.jv-map-zoom,.jv-card-detail,.jv-map-input,.jv-inline-link';
    map.addEventListener('click', event => { if (!active() || event.target.closest(controls)) return; event.stopPropagation(); event.preventDefault(); this.ideaSelect(event.target.closest('[data-idea-kind]')); map.focus({preventScroll: true}); }, true);
    map.addEventListener('dblclick', event => { if (!active() || event.target.closest(controls)) return; const node = event.target.closest('[data-idea-kind]'); if (!node) return; event.preventDefault(); this.ideaSelect(node); this.ideaEdit(); });
    map.addEventListener('paste', event => { if (!active() || event.target?.closest?.('input,textarea,.jv-map-input')) return; const node = this.ideaSelected(); if (!node) return; const text = event.clipboardData?.getData?.('text/plain') || ''; if (!text.trim()) return; event.preventDefault(); this.pasteIdeaNodes(node, text).catch(report); });
    map.addEventListener('contextmenu', event => {
      const elNode = event.target.closest('[data-idea-kind]'); if (!elNode) return;
      event.preventDefault(); this.ideaSelect(elNode, {reveal: false});
      const kind = elNode.dataset.ideaKind;
      if (kind === 'idea') { const card = (this.ideaState?.cards || []).find(c => c.id === elNode.dataset.ideaId); if (card) this.ideaCardMenu(card, event); }
      else if (kind === 'note') { const note = (this.ideaState?.notes || []).find(n => n.id === elNode.dataset.ideaNoteId); if (note) this.ideaNoteMenu(note, event); }
      else this.ideaBranchMenu(elNode, event);
    });
    map.addEventListener('keydown', event => this.handleIdeaMapKeydown(event));
    const restoreFocus = () => {
      const doc = map.ownerDocument || (typeof document !== 'undefined' ? document : null), ae = doc?.activeElement;
      if (ae?.closest?.('.jv-map-input')) return;
      if (this.ideaMapRefocus || !ae || ae === doc?.body || !ae.isConnected || ae.closest?.('.jv-idea-tree') || ae.contains?.(map)) { this.ideaMapRefocus = false; map.focus({preventScroll: true}); }
    };
    const initial = this.findIdeaNode(this.ideaSel);
    if (initial) { this.ideaSelect(initial, {reveal: false}); restoreFocus(); }
    requestAnimationFrame(() => { const node = this.findIdeaNode(this.ideaSel); if (node) { this.ideaSelect(node, {reveal: false}); restoreFocus(); } else this.placeIdeaOverlay(); });
  },
  ideaKey(node) { const k = node?.dataset.ideaKind; return k === 'root' ? 'root' : (k === 'branch' || k === 'subbranch') ? node.dataset.ideaBranch : k === 'idea' ? node.dataset.ideaId : k === 'note' ? node.dataset.ideaNoteId : null; },
  findIdeaNode(sel) { if (!sel || !this.ideaMap?.stage?.isConnected) return null; return [...this.ideaMap.stage.querySelectorAll(`[data-idea-kind="${sel.kind}"]`)].find(n => this.ideaKey(n) === sel.key) || null; },
  ideaSelected() { const node = this.findIdeaNode(this.ideaSel); return node && !node.closest('.is-draft') ? node : null; },
  ideaSelect(node, {reveal = true} = {}) {
    const stage = this.ideaMap?.stage; if (!stage) return;
    for (const old of stage.querySelectorAll('.is-selected')) old.classList.remove('is-selected');
    this.ideaSel = node ? {kind: node.dataset.ideaKind, key: this.ideaKey(node)} : null;
    if (node) node.classList.add('is-selected');
    this.placeIdeaOverlay();
    if (node && reveal) revealInCanvas(this.ideaMap, node);
  },
  ideaBox(node) { return stageBox(this.ideaMap.stage, node); },
  ideaItem(node) { const k = node?.dataset.ideaKind; return k === 'branch' ? node.closest('.jv-idea-branch') : k === 'subbranch' ? node.closest('.jv-idea-subbranch') : k === 'idea' ? node : k === 'note' ? node.closest('.jv-idea-note') : null; },
  ideaItemNode(item) { if (!item) return null; return item.matches('.jv-idea-branch') ? item.querySelector(':scope > .jv-mind-domain-head') : item.matches('.jv-idea-subbranch') ? item.querySelector(':scope > .jv-col-head') : item.matches('.jv-idea-card') ? item : item.querySelector(':scope > .jv-note-head'); },
  ideaParentItem(item) { return item?.parentElement?.closest('.jv-idea-branch,.jv-idea-subbranch,.jv-idea-card,.jv-idea-note') || null; },
  ideaChildBox(item, create = true) {
    if (item.matches('.jv-idea-branch')) return item.querySelector(':scope > .jv-mind-categories');
    if (item.matches('.jv-idea-subbranch')) return item.querySelector(':scope > .jv-cards');
    const cls = item.matches('.jv-idea-card') ? 'jv-node-children' : 'jv-note-children';
    return item.querySelector(':scope > .' + cls) || (create ? el(item, 'div', cls) : null);
  },
  ideaKids(item) { const box = this.ideaChildBox(item, false); return box ? [...box.children].filter(c => c.matches('.jv-idea-subbranch,.jv-idea-card,.jv-idea-note') && !c.classList.contains('is-draft')) : []; },
  ideaRef(item) {
    if (item.matches('.jv-idea-branch,.jv-idea-subbranch')) return {kind: 'branch', key: item.dataset.ideaBranch};
    if (item.matches('.jv-idea-card')) return {kind: 'idea', key: item.dataset.ideaId};
    return {kind: 'note', key: item.dataset.ideaNoteId};
  },
  placeIdeaOverlay() {
    const m = this.ideaMap; if (!m?.overlay) return;
    const node = this.ideaSelected(), kind = node?.dataset.ideaKind, on = Boolean(node && m.active());
    const virtual = node?.dataset.ideaBranch === '__unassigned';
    const anchor = !node ? null : kind === 'branch' ? node.querySelector('.jv-mind-domain-toggle') || node : kind === 'idea' ? node.querySelector('.jv-card-row') || node : node;
    const item = node ? this.ideaItem(node) : null;
    placeAddOverlay(m, {
      active: on && !virtual,
      anchor,
      side: node?.closest?.('.jv-map-side')?.classList.contains('is-left') ? -1 : 1,
      showSibling: kind === 'idea' || kind === 'note' || kind === 'subbranch',
      showChild: kind !== 'root',
      hasFold: kind === 'branch' || kind === 'subbranch' || (item ? this.ideaKids(item).length > 0 : false)
    });
  },
  ideaMove(key) {
    const node = this.ideaSelected(); if (!node) return;
    const kind = node.dataset.ideaKind, s = node.closest('.jv-map-side')?.classList.contains('is-left') ? -1 : 1, stage = this.ideaMap.stage;
    let next = null;
    if (kind === 'root') {
      if (key === 'ArrowRight' || key === 'ArrowLeft') next = stage.querySelector(`.jv-map-side.${key === 'ArrowRight' ? 'is-right' : 'is-left'} .jv-mind-domain-head`);
    } else {
      const item = this.ideaItem(node), outward = (key === 'ArrowRight' && s > 0) || (key === 'ArrowLeft' && s < 0), inward = (key === 'ArrowLeft' && s > 0) || (key === 'ArrowRight' && s < 0);
      if (key === 'ArrowUp' || key === 'ArrowDown') {
        const peers = [...item.parentElement.children].filter(c => c.matches('.jv-idea-branch,.jv-idea-subbranch,.jv-idea-card,.jv-idea-note') && !c.classList.contains('is-draft'));
        next = this.ideaItemNode(peers[peers.indexOf(item) + (key === 'ArrowUp' ? -1 : 1)]);
      } else if (outward) { if (!item.classList.contains('is-collapsed')) next = this.ideaItemNode(this.ideaKids(item)[0]); }
      else if (inward) next = this.ideaItemNode(this.ideaParentItem(item)) || stage.querySelector('.jv-tree-root');
    }
    if (next) this.ideaSelect(next);
  },
  ideaInput(anchor, value, commit, {placeholder = '', cancel} = {}) {
    openStageInput({
      stage: this.ideaMap.stage,
      getCurrentMap: () => this.ideaMap?.map,
      anchor,
      value,
      placeholder,
      commit,
      cancel,
      setRefocus: v => { this.ideaMapRefocus = v; },
      setCommitting: v => { this.ideaMapCommitting = v; if (v) this.ideaMapQueuedAdd = null; },
      consumeQueuedAdd: () => { const q = this.ideaMapQueuedAdd; this.ideaMapQueuedAdd = null; return q; },
      onAfterCommit: queued => { if (queued && this.ideaSelected()) this.ideaAdd(queued); },
      el,
      report
    });
  },
  ideaEdit() {
    const node = this.ideaSelected(); if (!node) return;
    const kind = node.dataset.ideaKind;
    if (kind === 'root') {
      const rootId = this.ideaState.rootId || 'K0', root = this.ideaNodeMap().get(rootId), label = node.querySelector('strong');
      if (!root || !label) return;
      return this.ideaInput(label, root.title, async text => { if (text === root.title) return; await this.renameIdeaBranch(rootId, text); });
    }
    if (kind === 'branch' || kind === 'subbranch') {
      const bid = node.dataset.ideaBranch; if (bid === '__unassigned') return;
      const b = this.ideaNodeMap().get(bid); if (!b) return;
      const label = kind === 'branch' ? (node.querySelector('.jv-mind-domain-toggle')?.lastElementChild || node.querySelector('.jv-mind-domain-toggle')) : node.querySelector('.jv-col-name');
      if (!label) return;
      return this.ideaInput(label, b.title, async text => { if (text === b.title) return; await this.renameIdeaBranch(bid, text); });
    }
    if (kind === 'idea') {
      const card = (this.ideaState?.cards || []).find(c => c.id === node.dataset.ideaId), label = node.querySelector('.jv-card-open');
      if (!card || !label) return;
      return this.ideaInput(label, card.title, async text => { if (text === card.title) return; await this.updateIdeaCard(card, {title: text}); });
    }
    const note = (this.ideaState?.notes || []).find(n => n.id === node.dataset.ideaNoteId), label = node.querySelector('.jv-note-text');
    if (!note || !label) return;
    return this.ideaInput(label, note.text, async text => { if (text === note.text) return; note.text = text.slice(0, 240); await this.saveIdeaMapMeta(); this.render(); });
  },
  ideaAdd(mode) {
    const node = this.ideaSelected(); if (!node) return;
    const kind = node.dataset.ideaKind;
    if (mode === 'parent') { new Notice('暂不支持把节点向上提一级。'); return; }
    if (kind === 'root' || (kind === 'branch' && mode === 'sibling')) return this.addIdeaBranch(this.ideaState?.rootId).catch(report);
    if (node.dataset.ideaBranch === '__unassigned') return;
    const item = this.ideaItem(node); if (!item) return;
    if (mode === 'child') {
      if (item.classList.contains('is-collapsed')) { item.classList.remove('is-collapsed'); const ref = this.ideaRef(item); if (this.ideaCollapsed?.delete(ref.kind + ':' + ref.key)) this.persistCollapsed('idea'); }
      return this.ideaDraftNote(item, null);
    }
    const parentItem = this.ideaParentItem(item);
    if (kind === 'subbranch' && parentItem) return this.addIdeaBranch(parentItem.dataset.ideaBranch).catch(report);
    return this.ideaDraftNote(parentItem, item);
  },
  ideaDraftNote(parentItem, after) {
    if (!parentItem || !this.ideaState || this.ideaState._error) return;
    const box = this.ideaChildBox(parentItem), parent = this.ideaRef(parentItem);
    for (const hint of box.querySelectorAll(':scope > .jv-muted')) hint.remove();
    const draft = el(box, 'div', 'jv-note jv-idea-note is-draft');
    if (after && after.parentElement === box) after.after(draft);
    const head = el(draft, 'div', 'jv-note-head');
    const label = el(head, 'span', 'jv-note-text', '新想法');
    requestAnimationFrame(() => {
      if (!label.isConnected || !this.ideaMap?.stage?.isConnected) return;
      this.ideaInput(label, '', async text => {
        const entry = {id: 'in' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), text, parent};
        this.ideaState.notes = this.ideaState.notes || [];
        const afterId = after?.matches('.jv-idea-note') ? after.dataset.ideaNoteId : null;
        const at = afterId ? this.ideaState.notes.findIndex(n => n.id === afterId) : -1;
        if (at >= 0) this.ideaState.notes.splice(at + 1, 0, entry); else this.ideaState.notes.push(entry);
        try { await this.saveIdeaMapMeta(); } catch (err) { this.ideaState.notes = this.ideaState.notes.filter(n => n !== entry); throw err; }
        draft.remove(); this.ideaSel = {kind: 'note', key: entry.id}; this.render();
      }, {placeholder: '新想法', cancel: () => draft.remove()});
    });
  },
  async pasteIdeaNodes(node, text) {
    if (node.dataset.ideaKind === 'root' || node.dataset.ideaBranch === '__unassigned') { new Notice('先选中一个知识分支或节点，再粘贴。'); return; }
    const item = this.ideaItem(node); if (!item) return;
    const parent = this.ideaRef(item);
    const added = parseOutlineText(text, parent, {
      maxLines: 200, maxLen: 240, childKind: 'note',
      createNode: (label, ref, idx) => ({id: 'in' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + idx, text: label, parent: ref})
    });
    if (!added.length) return;
    this.ideaState.notes = (this.ideaState.notes || []).concat(added);
    try { await this.saveIdeaMapMeta(); } catch (err) { const ids = new Set(added.map(n => n.id)); this.ideaState.notes = this.ideaState.notes.filter(n => !ids.has(n.id)); throw err; }
    if (this.ideaCollapsed?.delete(parent.kind + ':' + parent.key)) this.persistCollapsed('idea');
    this.ideaSel = {kind: 'note', key: added[0].id};
    new Notice(`已粘贴 ${added.length} 个想法节点`);
    this.render();
  },
  ideaBranchMenu(elNode, event) {
    const menu = new Menu(), kind = elNode.dataset.ideaKind, bid = elNode.dataset.ideaBranch;
    if (bid === '__unassigned') return;
    menu.addItem(i => i.setTitle(kind === 'root' ? '改导图标题' : '重命名分支').setIcon('pencil').onClick(() => this.ideaEdit()));
    if (kind === 'root') {
      menu.addItem(i => i.setTitle('新建一级分支').setIcon('folder-plus').onClick(() => this.addIdeaBranch(this.ideaState?.rootId).catch(report)));
      if (IDEA_NODES_PATH) menu.addItem(i => i.setTitle('打开知识节点 JSON').setIcon('code').onClick(() => this.openFile(IDEA_NODES_PATH, true).catch(report)));
    } else {
      menu.addItem(i => i.setTitle('在此分支新建选题卡').setIcon('plus').onClick(() => new IdeaCreateModal(this, {primaryBranch: bid}).open()));
      menu.addItem(i => i.setTitle('新建子分支').setIcon('folder-plus').onClick(() => this.addIdeaBranch(bid).catch(report)));
      menu.addItem(i => i.setTitle('新建脑暴节点（Tab）').setIcon('sparkles').onClick(() => this.ideaAdd('child')));
      menu.addSeparator();
      menu.addItem(i => i.setTitle('删除分支').setIcon('trash-2').onClick(() => this.deleteIdeaBranch(bid).catch(report)));
    }
    menu.showAtMouseEvent(event);
  },
  ideaCardMenu(card, event) {
    const menu = new Menu();
    menu.addItem(i => i.setTitle('查看与调整详情').setIcon('panel-right-open').onClick(() => new IdeaDetailModal(this, card).open()));
    menu.addItem(i => i.setTitle('编辑原卡').setIcon('pencil').onClick(() => this.openFile(card.path, true).catch(report)));
    menu.addItem(i => i.setTitle('新建子想法（Tab）').setIcon('plus').onClick(() => { const n = this.findIdeaNode({kind: 'idea', key: card.id}); if (n) { this.ideaSelect(n, {reveal: false}); this.ideaAdd('child'); } }));
    menu.addSeparator();
    for (const [actId, label] of [['active', '设为推进中'], ['candidate', '设为候选'], ['paused', '设为暂停']]) {
      if (card.activity !== actId) menu.addItem(i => i.setTitle(label).onClick(() => this.updateIdeaCard(card, {activity: actId}).catch(report)));
    }
    menu.showAtMouseEvent(event);
  },
  ideaNoteMenu(note, event) {
    const menu = new Menu();
    menu.addItem(i => i.setTitle('编辑文字').setIcon('pencil').onClick(() => { const n = this.findIdeaNode({kind: 'note', key: note.id}); if (n) { this.ideaSelect(n, {reveal: false}); this.ideaEdit(); } }));
    menu.addItem(i => i.setTitle('转为正式选题卡').setIcon('sparkles').onClick(() => this.convertIdeaNote(note)));
    menu.addItem(i => i.setTitle('新建子节点（Tab）').setIcon('plus').onClick(() => { const n = this.findIdeaNode({kind: 'note', key: note.id}); if (n) { this.ideaSelect(n, {reveal: false}); this.ideaAdd('child'); } }));
    menu.addSeparator();
    menu.addItem(i => i.setTitle('删除节点').setIcon('trash-2').onClick(() => this.deleteIdeaNote(note).catch(report)));
    if (event?.clientX != null) menu.showAtMouseEvent(event);
    else { const r = this.findIdeaNode({kind: 'note', key: note.id})?.getBoundingClientRect(); menu.showAtPosition({x: r?.left || 0, y: r?.bottom || 0}); }
  },
  installIdeaDragSource(node, payload) {
    node.draggable = true;
    node.addEventListener('dragstart', event => {
      event.stopPropagation();
      this.ideaDrag = {...payload, el: node};
      node.classList.add('is-dragging');
      this.ideaMap?.map?.classList.add('is-dragging-map');
      if (event.dataTransfer) { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', payload.key); }
    });
    node.addEventListener('dragend', () => this.clearIdeaDrag());
  },
  clearIdeaDrag() {
    this.ideaMap?.map?.classList.remove('is-dragging-map');
    this.ideaDrag = null; this.ideaGhost?.remove(); this.ideaGhost = null; this.ideaGhostTarget = null;
    for (const n of this.contentEl.querySelectorAll('.is-dragging,.is-drop-target')) n.classList.remove('is-dragging', 'is-drop-target');
  },
  ideaDropTarget(event, drag) {
    const dragItem = drag.el ? this.ideaItem(drag.el) : null;
    const head = event.target?.closest?.('.jv-mind-domain-head,.jv-col-head,.jv-idea-card,.jv-idea-note > .jv-note-head');
    if (head?.closest('.jv-drop-ghost') || event.target?.closest?.('.jv-drop-ghost')) return this.ideaGhostTarget;
    if (!head) return null;
    const item = this.ideaItem(head); if (!item) return null;
    if (item.dataset.ideaBranch === '__unassigned') return null;
    if (dragItem && (dragItem === item || dragItem.contains(item))) return null;
    const kind = head.dataset.ideaKind, r = head.getBoundingClientRect(), rel = r.height ? (event.clientY - r.top) / r.height : 0.5;
    const asChild = () => {
      const ref = this.ideaRef(item);
      if (drag.kind === 'idea' && ref.kind !== 'branch') return null;
      return {parentItem: item, parentRef: ref, refEl: null, id: ref.kind + ':' + ref.key + '|end'};
    };
    const asSibling = after => {
      const parentItem = this.ideaParentItem(item); if (!parentItem || parentItem.dataset.ideaBranch === '__unassigned') return null;
      const ref = this.ideaRef(parentItem);
      if (drag.kind === 'idea' && ref.kind !== 'branch') return null;
      let refEl = after ? item.nextElementSibling : item;
      while (refEl && (refEl === dragItem || refEl.classList.contains('jv-drop-ghost') || !refEl.matches('.jv-idea-subbranch,.jv-idea-card,.jv-idea-note'))) refEl = refEl.nextElementSibling;
      return {parentItem, parentRef: ref, refEl, id: ref.kind + ':' + ref.key + '|' + (refEl ? (refEl.dataset.ideaId || refEl.dataset.ideaNoteId || refEl.dataset.ideaBranch) : 'end')};
    };
    if (kind === 'branch') return asChild();
    if (kind === 'subbranch' && drag.kind === 'idea') return asChild();
    if (drag.kind === 'idea') return asSibling(rel >= 0.5);
    if (rel < 0.3) return asSibling(false) || asChild();
    if (rel > 0.7) return asSibling(true) || asChild();
    return asChild();
  },
  showIdeaGhost(target) {
    if (this.ideaGhostTarget?.id === target.id) return;
    this.ideaGhostTarget = target;
    for (const n of this.contentEl.querySelectorAll('.is-drop-target')) n.classList.remove('is-drop-target');
    this.ideaItemNode(target.parentItem)?.classList.add('is-drop-target');
    if (target.parentItem.classList.contains('is-collapsed')) { this.ideaGhost?.remove(); return; }
    if (!this.ideaGhost) {
      this.ideaGhost = target.parentItem.ownerDocument.createElement('div');
      this.ideaGhost.className = 'jv-note jv-drop-ghost'; this.ideaGhost.setAttribute('aria-hidden', 'true');
      const h = this.ideaGhost.ownerDocument.createElement('div'); h.className = 'jv-note-head'; h.textContent = '放到这里';
      this.ideaGhost.append(h);
    }
    const box = this.ideaChildBox(target.parentItem);
    for (const hint of box.querySelectorAll?.(':scope > .jv-muted') || []) hint.remove();
    box.insertBefore(this.ideaGhost, target.refEl && target.refEl.parentElement === box ? target.refEl : null);
  },
  installIdeaDnD(map) {
    map.addEventListener('dragover', event => { if (this.ideaDrag) edgePanCanvas(this.ideaMap, event); }, true);
    map.addEventListener('dragover', event => { const drag = this.ideaDrag; if (!drag) return; const target = this.ideaDropTarget(event, drag) || this.ideaGhostTarget; if (!target) return; event.preventDefault(); if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'; this.showIdeaGhost(target); });
    map.addEventListener('dragenter', event => { if (this.ideaDrag && (this.ideaGhostTarget || this.ideaDropTarget(event, this.ideaDrag))) event.preventDefault(); });
    map.addEventListener('drop', async event => {
      const drag = this.ideaDrag; if (!drag) return;
      const target = this.ideaGhostTarget || this.ideaDropTarget(event, drag); if (!target) return;
      event.preventDefault(); event.stopPropagation();
      this.showIdeaGhost(target);
      const box = this.ideaChildBox(target.parentItem), dragKey = drag.kind + ':' + drag.key, keys = [];
      for (const ch of [...box.children]) {
        if (ch.classList.contains('jv-drop-ghost')) keys.push(dragKey);
        else if (ch.matches('.jv-idea-subbranch')) keys.push('branch:' + ch.dataset.ideaBranch);
        else if (ch.matches('.jv-idea-card') && ch.dataset.ideaId !== drag.key) keys.push('idea:' + ch.dataset.ideaId);
        else if (ch.matches('.jv-idea-note') && ch.dataset.ideaNoteId !== drag.key) keys.push('note:' + ch.dataset.ideaNoteId);
      }
      if (!keys.includes(dragKey)) keys.push(dragKey);
      this.clearIdeaDrag();
      const pKey = target.parentRef.kind + ':' + target.parentRef.key;
      this.ideaState.order = this.ideaState.order || {};
      const prevOrder = this.ideaState.order[pKey];
      this.ideaState.order[pKey] = keys;
      if (drag.kind === 'idea') {
        const card = drag.idea; if (!card) return;
        const prevBranch = card.primaryBranch;
        try {
          if (target.parentRef.key !== prevBranch) await this.updateIdeaCard(card, {primaryBranch: target.parentRef.key});
          await this.saveIdeaMapMeta();
          if (this.ideaCollapsed?.delete(pKey)) this.persistCollapsed('idea');
          this.ideaSel = {kind: 'idea', key: card.id};
          if (target.parentRef.key !== prevBranch) new Notice('选题已移到「' + this.ideaBranchPath(target.parentRef.key) + '」');
          this.render();
        } catch (err) { if (prevOrder) this.ideaState.order[pKey] = prevOrder; else delete this.ideaState.order[pKey]; report(err); }
        return;
      }
      const note = (this.ideaState?.notes || []).find(n => n.id === drag.key); if (!note) return;
      if (target.parentRef.kind === 'note' && this.ideaNoteDescendants(note.id).has(target.parentRef.key)) { new Notice('不能拖到它自己下面。'); return; }
      const before = note.parent; note.parent = {kind: target.parentRef.kind, key: target.parentRef.key};
      try { await this.saveIdeaMapMeta(); } catch (err) { note.parent = before; if (prevOrder) this.ideaState.order[pKey] = prevOrder; else delete this.ideaState.order[pKey]; report(err); return; }
      if (this.ideaCollapsed?.delete(pKey)) this.persistCollapsed('idea');
      this.ideaSel = {kind: 'note', key: note.id}; this.render();
    });
  }
};
