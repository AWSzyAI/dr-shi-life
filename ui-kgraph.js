'use strict';

const __kgraphViewMethods = {
  kgraphDomainColor(domainId, dark = false) {
    const lightInk = {
      consciousness: '#2563a8',
      sleep_state: '#217852',
      memory: '#a16a0d',
      optical_bci: '#6a44b5',
      ai_boundary: '#bf3b36',
      methodology: '#187584'
    };
    if (!dark && lightInk[domainId]) return lightInk[domainId];
    const d = (this.kgraphState?.domains || []).find(x => x.id === domainId);
    return d?.color || '#5b9bd5';
  },
  kgraphDomainLabel(domainId) {
    const d = (this.kgraphState?.domains || []).find(x => x.id === domainId);
    return d?.label || domainId;
  },
  kgraphCiBadge(status) {
    if (status === 'challenged') return { cls: 'is-ci-challenged', text: 'CI 被挑战' };
    if (status === 'downstream-risk') return { cls: 'is-ci-warn', text: '上游受挑战' };
    if (status === 'warning') return { cls: 'is-ci-warn', text: '边界警示' };
    if (status === 'open') return { cls: 'is-ci-open', text: '全人类前沿' };
    return { cls: 'is-ci-pass', text: 'CI 通过' };
  },
  async openKGraphNodeReader(node, { useCi = false, restoreScroll = false } = {}) {
    if (!node) return;
    const targetPath = (useCi && node.ciPath) ? node.ciPath : (node.notePath || node.ciPath);
    if (!targetPath) { new Notice('该节点尚未绑定笔记路径。'); return; }
    this.kgraphActiveNodeId = node.id;
    this.kgraphRestoreRatio = restoreScroll ? (this.kgraphState?.resume?.nodeId === node.id ? this.kgraphState.resume.scrollRatio : (node.progress || 0) / 100) : 0;
    if (this.plugin?.kgraph && this.kgraphState && !this.kgraphState._error) {
      try {
        this.ignoreModifyPath?.(KGRAPH_PATH, 1500);
        this.kgraphState = await this.plugin.kgraph.setResume(this.kgraphState, {
          nodeId: node.id,
          lastSection: node.lastSection || '',
          scrollRatio: this.kgraphRestoreRatio || (node.progress || 0) / 100
        });
      } catch (err) { report(err); }
    }
    await this.readFile(targetPath, 'kgraph');
  },
  async patchKGraphNode(nodeId, patch) {
    if (!this.plugin?.kgraph || !this.kgraphState || this.kgraphState._error) return;
    this.ignoreModifyPath?.(KGRAPH_PATH, 1500);
    this.kgraphState = await this.plugin.kgraph.updateNode(this.kgraphState, nodeId, patch);
    this.render();
  },

  kgraph(body) {
    body.classList.add('jv-board-page', 'jv-kg-page');
    const h = el(body, 'header', 'jv-board-head');
    el(el(h, 'div', ''), 'h1', 'jv-greet', '知识图谱 · Neuroscience CI');
    const actions = el(h, 'div', 'jv-actions');
    const vSwitch = el(actions, 'div', 'jv-view-switch');
    vSwitch.setAttribute('role', 'tablist'); vSwitch.setAttribute('aria-label', '知识图谱视图');
    for (const [id, label, sym] of [['graph', '全图画布', 'network'], ['list', '边界清单', 'list']]) {
      const active = (this.kgraphView || 'graph') === id;
      const b = btn(vSwitch, label, () => { if ((this.kgraphView || 'graph') !== id) { this.kgraphView = id; this.render(); } }, 'jv-view-tab' + (active ? ' is-active' : ''), sym);
      b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(active));
    }
    const canvasGroup = el(actions, 'div', 'jv-btn-split');
    const canvasBtn = btn(canvasGroup, '总画布', e => this.openKGraphCanvas({ split: Boolean(e?.ctrlKey || e?.metaKey || e?.altKey) }).catch(report), 'jv-btn', 'pen-tool');
    canvasBtn.title = '打开知识图谱总画布（Excalidraw）';
    const canvasSplitBtn = btn(canvasGroup, '', () => this.openKGraphCanvas({ split: true }).catch(report), 'jv-btn jv-btn-icon', 'columns-2');
    canvasSplitBtn.setAttribute('aria-label', '在分屏打开知识图谱总画布');
    canvasSplitBtn.title = '在分屏打开知识图谱总画布';

    if (this.kgraphState?._error) {
      el(body, 'p', 'life-error', this.kgraphState._error);
      btn(body, '重新加载', () => this.refresh(['kgraph']), 'life-btn is-quiet', 'refresh-cw');
      return;
    }
    if (!this.kgraphState) {
      el(body, 'p', 'life-status', '正在加载知识图谱…');
      this.plugin?.kgraph?.load?.().then(s => { this.kgraphState = s; if (this.route === 'kgraph') this.render(); })
        .catch(err => { this.kgraphState = { _error: err?.message || String(err) }; if (this.route === 'kgraph') this.render(); });
      return;
    }

    const state = this.kgraphState;
    const allNodes = state.nodes || [];
    const byId = new Map(allNodes.map(n => [n.id, n]));
    const doneCnt = allNodes.filter(n => n.mastery === 'understood' || n.mastery === 'verified').length;
    const readingCnt = allNodes.filter(n => n.mastery === 'reading').length;
    const frontierCnt = allNodes.filter(n => n.kind === 'frontier').length;
    const alertCnt = allNodes.filter(n => ['challenged', 'downstream-risk', 'warning'].includes(n.ciComputed?.status)).length;

    // 1. 断点续读条（解决“不知道上次读到哪里、下次接着哪里读”）
    const resumeNode = state.resume?.nodeId ? byId.get(state.resume.nodeId) : null;
    const rec = (state.recommendations || [])[0]?.node || null;
    const resumeBar = el(body, 'section', 'jv-kg-resume');
    const rLeft = el(resumeBar, 'div', 'jv-kg-resume-main');
    if (resumeNode) {
      el(rLeft, 'span', 'jv-kg-resume-kicker', '上次读到');
      el(rLeft, 'strong', 'jv-kg-resume-title', resumeNode.title);
      const secText = state.resume?.lastSection || resumeNode.lastSection || '开头';
      el(rLeft, 'span', 'jv-kg-resume-meta', `${secText} · ${resumeNode.progress || 0}% · 约 ${resumeNode.readMinutes} 分钟`);
    } else if (rec) {
      el(rLeft, 'span', 'jv-kg-resume-kicker', '推荐起点');
      el(rLeft, 'strong', 'jv-kg-resume-title', rec.title);
      el(rLeft, 'span', 'jv-kg-resume-meta', `前置已齐备 · 约 ${rec.readMinutes} 分钟`);
    }
    const rStats = el(resumeBar, 'div', 'jv-kg-stats');
    el(rStats, 'span', 'jv-pill is-kg-done', `已读懂 ${doneCnt}/${allNodes.length}`);
    if (readingCnt) el(rStats, 'span', 'jv-pill is-kg-reading', `在读 ${readingCnt}`);
    el(rStats, 'span', 'jv-pill is-ci-open', `人类前沿 ${frontierCnt}`);
    if (alertCnt) el(rStats, 'span', 'jv-pill is-ci-warn', `CI 告警 ${alertCnt}`);
    const rBtns = el(resumeBar, 'div', 'jv-kg-resume-actions');
    if (resumeNode) {
      btn(rBtns, '接着上次读', () => this.openKGraphNodeReader(resumeNode, { restoreScroll: true }), 'jv-btn is-primary', 'play');
    }
    if (rec && (!resumeNode || rec.id !== resumeNode.id)) {
      btn(rBtns, '下一篇：' + rec.title.slice(0, 10), () => this.openKGraphNodeReader(rec), 'jv-btn is-quiet', 'arrow-right');
    }

    // 2. 筛选工具条（领域 + 边界视角 + 搜索）
    const bar = el(body, 'div', 'jv-filters jv-kg-filters');
    const scopeSeg = el(bar, 'div', 'jv-seg');
    for (const [id, label] of [['all', '全部'], ['my-gap', '我的边界(未读·在读)'], ['frontier', '人类前沿(未解)'], ['ci-alert', 'CI 告警']]) {
      const active = (this.kgraphScope || 'all') === id;
      const b = btn(scopeSeg, label, () => { this.kgraphScope = id; this.render(); }, active ? 'is-active' : '');
      b.setAttribute('aria-pressed', String(active));
    }
    const domSeg = el(bar, 'div', 'jv-seg');
    const domOpts = [{ id: 'all', label: '全领域' }, ...(state.domains || [])];
    for (const d of domOpts) {
      const active = (this.kgraphDomain || 'all') === d.id;
      const b = btn(domSeg, d.label, () => { this.kgraphDomain = d.id; this.render(); }, active ? 'is-active' : '');
      b.setAttribute('aria-pressed', String(active));
    }
    const search = el(bar, 'input', 'jv-search');
    search.type = 'search'; search.placeholder = '搜节点、因果漏洞或人类前沿…';
    search.setAttribute('aria-label', '搜索知识图谱');
    search.value = this.kgraphQuery || '';

    const stageWrap = el(body, 'div', 'jv-kg-workspace');
    const drawContent = () => {
      stageWrap.empty();
      const filtered = filterGraphState(state, {
        domain: this.kgraphDomain || 'all',
        scope: this.kgraphScope || 'all',
        query: this.kgraphQuery || ''
      });
      if ((this.kgraphView || 'graph') === 'list') {
        this.renderKGraphBoundaryList(stageWrap, state, filtered);
      } else {
        this.renderKGraphCanvasWorkspace(stageWrap, state, filtered);
      }
    };
    search.addEventListener('input', () => { this.kgraphQuery = search.value; drawContent(); });
    drawContent();
  },

  renderKGraphCanvasWorkspace(host, state, filtered) {
    const shell = el(host, 'div', 'jv-kg-split' + (this.kgraphWide ? ' is-wide' : ''));
    const canvasPane = el(shell, 'div', 'jv-kg-canvas-pane');
    const inspector = el(shell, 'aside', 'jv-kg-inspector');

    const canvas = el(canvasPane, 'canvas', 'jv-kg-canvas');
    canvas.tabIndex = 0;

    // 图例 + 缩放控制条
    const legend = el(canvasPane, 'div', 'jv-kg-legend');
    for (const [cls, txt] of [['is-lg-done', '实心深色=已读懂'], ['is-lg-reading', '蓝弧亮色=在读'], ['is-lg-unread', '浅淡透明=未读'], ['is-lg-frontier', '橙虚环=人类前沿'], ['is-lg-chal', '红边=证伪/挑战']]) {
      el(legend, 'span', 'jv-kg-legend-item ' + cls, txt);
    }
    const controls = el(canvasPane, 'div', 'jv-kg-zoom');

    const selectedNode = () => (state.nodes || []).find(n => n.id === this.kgraphSelectedId) || null;
    const repaintInspector = () => this.renderKGraphInspector(inspector, state, selectedNode());
    repaintInspector();

    const view = this.kgraphCam || (this.kgraphCam = { x: 0, y: 0, k: 0.92, initialized: false, autoFit: true });
    const nodes = filtered.nodes;
    const nodeMap = new Map(nodes.map(n => [n.id, n]));
    const edges = filtered.edges;

    const fitView = () => {
      const w = canvasPane.getBoundingClientRect?.().width || 800;
      const h = canvasPane.getBoundingClientRect?.().height || 560;
      if (!nodes.length) { view.x = w / 2; view.y = h / 2; view.k = 1; return; }
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const n of nodes) {
        if (n.x < minX) minX = n.x; if (n.x > maxX) maxX = n.x;
        if (n.y < minY) minY = n.y; if (n.y > maxY) maxY = n.y;
      }
      const spanW = Math.max(200, maxX - minX + 160), spanH = Math.max(180, maxY - minY + 170);
      view.k = Math.max(0.22, Math.min(1.5, Math.min(w / spanW, h / spanH)));
      view.x = w / 2 - ((minX + maxX) / 2) * view.k;
      view.y = h / 2 - ((minY + maxY) / 2 - 8) * view.k;
      view.initialized = true;
      view.autoFit = true;
    };

    const drawCanvas = () => {
      const ctx = canvas.getContext?.('2d');
      if (!ctx) return;
      const rect = canvasPane.getBoundingClientRect?.() || { width: 820, height: 560 };
      const W = Math.max(300, Math.round(rect.width)), H = Math.max(320, Math.round(rect.height));
      const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
      if (canvas.width !== W * dpr || canvas.height !== H * dpr) {
        canvas.width = W * dpr; canvas.height = H * dpr;
        canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
      }
      if (!view.initialized) fitView();

      const dark = this.contentEl?.closest?.('.theme-dark') || (typeof document !== 'undefined' && document.body?.classList?.contains('theme-dark'));
      const bg = dark ? '#1b1f1c' : '#fafaf8';
      const textMain = dark ? '#e4e8dc' : '#222e28';
      const textMuted = dark ? '#98a39b' : '#78827c';
      const cardBg = dark ? '#232825' : '#ffffff';

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      // Subtle background dot grid
      const step = 40 * view.k;
      if (step >= 10) {
        ctx.fillStyle = dark ? 'rgba(255,255,255,0.035)' : 'rgba(34,46,40,0.045)';
        const ox = ((view.x % step) + step) % step, oy = ((view.y % step) + step) % step;
        for (let x = ox; x < W; x += step) for (let y = oy; y < H; y += step) {
          ctx.fillRect(x - 0.7, y - 0.7, 1.4, 1.4);
        }
      }

      ctx.translate(view.x, view.y);
      ctx.scale(view.k, view.k);

      const zf = Math.max(0.85, Math.min(2.2, Math.pow(1 / Math.max(0.26, view.k), 0.68)));
      const txtScale = Math.max(0.95, Math.min(2.6, 1 / Math.max(0.32, view.k)));

      // Domain territory halos & solid header pills (high contrast in both light & dark themes)
      const domGroups = new Map();
      for (const n of nodes) {
        if (!domGroups.has(n.domain)) domGroups.set(n.domain, []);
        domGroups.get(n.domain).push(n);
      }
      for (const [domId, grp] of domGroups.entries()) {
        if (!grp.length) continue;
        let gx0 = Infinity, gx1 = -Infinity, gy0 = Infinity, gy1 = -Infinity;
        for (const n of grp) {
          if (n.x < gx0) gx0 = n.x; if (n.x > gx1) gx1 = n.x;
          if (n.y < gy0) gy0 = n.y; if (n.y > gy1) gy1 = n.y;
        }
        const pad = 68;
        const topHead = 28 * txtScale;
        const rx = gx0 - pad, ry = gy0 - pad - topHead * 0.55;
        const rw = Math.max(180, gx1 - gx0 + pad * 2), rh = Math.max(140, gy1 - gy0 + pad * 2 + topHead * 0.55);
        const dc = this.kgraphDomainColor(domId, dark);
        ctx.save();
        ctx.globalAlpha = dark ? 0.11 : 0.085;
        ctx.fillStyle = dc;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(rx, ry, rw, rh, 24);
        else ctx.rect(rx, ry, rw, rh);
        ctx.fill();
        ctx.globalAlpha = dark ? 0.36 : 0.34;
        ctx.strokeStyle = dc;
        ctx.lineWidth = Math.max(1.4, 1.5 / Math.max(0.3, view.k));
        ctx.setLineDash([7, 5]);
        ctx.stroke();
        ctx.setLineDash([]);

        // Crisp domain header pill
        const domTitle = `${this.kgraphDomainLabel(domId)} (${grp.length})`;
        const hPx = Math.round(12.5 * txtScale);
        ctx.font = `700 ${hPx}px -apple-system, sans-serif`;
        const hTw = ctx.measureText(domTitle).width;
        const px0 = rx + 14, py0 = ry + 10, pw = hTw + 16 * txtScale, ph = hPx + 8 * txtScale;
        ctx.globalAlpha = 0.94;
        ctx.fillStyle = dark ? 'rgba(27,31,28,0.92)' : 'rgba(255,255,255,0.95)';
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(px0, py0, pw, ph, 7 * txtScale);
        else ctx.rect(px0, py0, pw, ph);
        ctx.fill();
        ctx.strokeStyle = dc;
        ctx.lineWidth = 1.2 * txtScale;
        ctx.stroke();
        ctx.fillStyle = dc;
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillText(domTitle, px0 + 8 * txtScale, py0 + ph / 2);
        ctx.restore();
      }

      const hoverId = this.kgraphHoverId;
      const focusId = hoverId || this.kgraphSelectedId;
      const focusNeighbors = new Set();
      if (focusId) {
        focusNeighbors.add(focusId);
        for (const e of edges) {
          if (e.from === focusId) focusNeighbors.add(e.to);
          if (e.to === focusId) focusNeighbors.add(e.from);
        }
      }

      // Draw typed edges (never fade unselected edges to ghost invisible on click)
      for (const e of edges) {
        const a = nodeMap.get(e.from), b = nodeMap.get(e.to);
        if (!a || !b) continue;
        const isHot = focusId && (e.from === focusId || e.to === focusId);
        const dimHover = hoverId && !isHot;
        const activeProg = a.mastery !== 'unread' || b.mastery !== 'unread';
        const color = e.type === 'challenges' ? (dark ? '#ef7363' : '#c83e2e')
          : e.type === 'supports' ? (dark ? '#5db88e' : '#267852')
          : e.type === 'opens' ? (dark ? '#e6a24c' : '#b36b15')
          : e.type === 'bridges' ? (dark ? '#ab98de' : '#6c52ad')
          : (dark ? '#8b9bab' : '#556575');
        ctx.save();
        ctx.globalAlpha = dimHover ? 0.14 : isHot ? 0.98 : e.type === 'challenges' ? 0.72 : (activeProg ? 0.62 : 0.24);
        ctx.strokeStyle = color;
        ctx.lineWidth = (isHot ? 2.6 : activeProg ? 1.65 : 1.2) * (0.7 + 0.3 * zf);
        if (e.type === 'challenges') ctx.setLineDash([6 * zf, 4 * zf]);
        else if (e.type === 'opens' || e.type === 'bridges') ctx.setLineDash([3.5 * zf, 4 * zf]);

        const dx = b.x - a.x, dy = b.y - a.y, dist = Math.hypot(dx, dy) || 1;
        const mx = (a.x + b.x) / 2 - dy * 0.08, my = (a.y + b.y) / 2 + dx * 0.08;
        const rB = (b.kind === 'program' ? 21 : b.kind === 'frontier' ? 18 : 15) * zf + 4;
        const endT = Math.max(0.55, 1 - rB / dist);
        const ex = a.x + (b.x - a.x) * endT, ey = a.y + (b.y - a.y) * endT;

        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(mx, my, ex, ey);
        ctx.stroke();

        // Arrowhead
        const ang = Math.atan2(ey - my, ex - mx);
        const arr = 7.5 * zf;
        ctx.setLineDash([]);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(ex, ey);
        ctx.lineTo(ex - arr * Math.cos(ang - 0.38), ey - arr * Math.sin(ang - 0.38));
        ctx.lineTo(ex - arr * Math.cos(ang + 0.38), ey - arr * Math.sin(ang + 0.38));
        ctx.closePath();
        ctx.fill();

        if (isHot && e.label) {
          ctx.globalAlpha = 0.98;
          ctx.font = `600 ${Math.round(10.5 * txtScale)}px -apple-system, sans-serif`;
          const tw = ctx.measureText(e.label).width;
          const lh = 16 * txtScale;
          ctx.fillStyle = dark ? 'rgba(27,31,28,0.92)' : 'rgba(255,255,255,0.95)';
          ctx.fillRect(mx - tw / 2 - 5 * txtScale, my - lh / 2, tw + 10 * txtScale, lh);
          ctx.fillStyle = color;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(e.label, mx, my);
        }
        ctx.restore();
      }

      // Draw nodes: color saturation/opacity encodes reading progress; text labels stay crisp
      for (const n of nodes) {
        const isSel = n.id === this.kgraphSelectedId;
        const isHover = n.id === this.kgraphHoverId;
        const dimHover = hoverId && !focusNeighbors.has(n.id);
        const domColor = this.kgraphDomainColor(n.domain, dark);
        const r = (n.kind === 'program' ? 18 : n.kind === 'frontier' ? 16 : 13.5) * zf;
        const ciSt = n.ciComputed?.status;
        const isDone = n.mastery === 'understood' || n.mastery === 'verified';
        const isReading = n.mastery === 'reading';
        const progFactor = isDone ? 1 : isReading ? (0.45 + 0.45 * Math.min(1, (n.progress || 25) / 100)) : 0.25;

        ctx.save();
        // Soft highlight halo for selected/hover nodes
        if (isSel || isHover) {
          ctx.globalAlpha = 1;
          ctx.strokeStyle = 'rgba(76,155,255,0.42)';
          ctx.lineWidth = 6 * zf;
          ctx.beginPath(); ctx.arc(n.x, n.y, r + 6 * zf, 0, Math.PI * 2); ctx.stroke();
        }

        const baseAlpha = isSel || isHover ? Math.max(0.88, progFactor) : (dimHover ? Math.min(0.28, progFactor) : progFactor);
        ctx.globalAlpha = baseAlpha;

        // Outer mastery ring (你的个人边界)
        ctx.lineWidth = (isDone ? 3.2 : isReading ? 3 : 2) * zf;
        if (isDone) {
          ctx.strokeStyle = '#1f8a53';
          ctx.beginPath(); ctx.arc(n.x, n.y, r + 4.5 * zf, 0, Math.PI * 2); ctx.stroke();
          if (n.mastery === 'verified') {
            ctx.strokeStyle = '#d49a24'; ctx.lineWidth = 2 * zf;
            ctx.beginPath(); ctx.arc(n.x, n.y, r + 8.5 * zf, 0, Math.PI * 2); ctx.stroke();
          }
        } else if (isReading) {
          ctx.strokeStyle = dark ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.12)';
          ctx.beginPath(); ctx.arc(n.x, n.y, r + 4.5 * zf, 0, Math.PI * 2); ctx.stroke();
          const frac = Math.max(0.18, Math.min(0.95, (n.progress || 20) / 100));
          ctx.strokeStyle = '#2563eb';
          ctx.beginPath(); ctx.arc(n.x, n.y, r + 4.5 * zf, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac); ctx.stroke();
        } else {
          ctx.strokeStyle = dark ? 'rgba(255,255,255,0.38)' : 'rgba(34,46,40,0.34)';
          ctx.setLineDash([3 * zf, 3 * zf]);
          ctx.beginPath(); ctx.arc(n.x, n.y, r + 4 * zf, 0, Math.PI * 2); ctx.stroke();
          ctx.setLineDash([]);
        }

        // Core node circle (solid saturated fill when understood, soft translucent when unread)
        if (isDone) {
          ctx.fillStyle = domColor;
        } else if (isReading) {
          ctx.fillStyle = cardBg;
        } else {
          ctx.fillStyle = n.kind === 'frontier' ? (dark ? '#382c1e' : '#fff3e2') : cardBg;
        }
        ctx.strokeStyle = isSel ? '#2563eb' : domColor;
        ctx.lineWidth = (isSel || isHover ? 3 : isDone ? 2.6 : 1.9) * zf;
        ctx.beginPath(); ctx.arc(n.x, n.y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

        // Inner reading tint or core glyph dot
        if (isReading) {
          ctx.save();
          ctx.globalAlpha = Math.min(0.32, baseAlpha * 0.35);
          ctx.fillStyle = domColor;
          ctx.beginPath(); ctx.arc(n.x, n.y, r - 1.5 * zf, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }
        ctx.fillStyle = isDone ? '#ffffff' : domColor;
        ctx.beginPath(); ctx.arc(n.x, n.y, (n.kind === 'program' ? 6.5 : 4.5) * zf, 0, Math.PI * 2); ctx.fill();

        // Frontier dashed halo stays clearly recognizable as an open human frontier
        if (n.kind === 'frontier') {
          ctx.globalAlpha = dimHover ? 0.3 : 0.85;
          ctx.strokeStyle = dark ? '#f0a246' : '#c46c12';
          ctx.lineWidth = 2.1 * zf;
          ctx.setLineDash([4 * zf, 3 * zf]);
          ctx.beginPath(); ctx.arc(n.x, n.y, r + 8.5 * zf, 0, Math.PI * 2); ctx.stroke();
          ctx.setLineDash([]);
        }

        // CI alert badge dot on top-right stays crisp
        if (ciSt === 'challenged' || ciSt === 'downstream-risk' || ciSt === 'warning') {
          ctx.globalAlpha = dimHover ? 0.35 : 0.96;
          ctx.fillStyle = ciSt === 'challenged' ? '#d14334' : '#d6891f';
          ctx.beginPath(); ctx.arc(n.x + r * 0.72, n.y - r * 0.72, 4.8 * zf, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = cardBg; ctx.lineWidth = 1.6 * zf; ctx.stroke();
        }
        ctx.restore();
      }

      // Draw prioritized non-overlapping node labels (ALWAYS sharp regardless of unread node opacity)
      const placedBoxes = [];
      const collides = (b) => placedBoxes.some(p => !(b.x2 < p.x1 || b.x1 > p.x2 || b.y2 < p.y1 || b.y1 > p.y2));
      const labelOrder = [...nodes].sort((a, b) => {
        const score = (x) => (x.id === this.kgraphHoverId ? 60 : 0)
          + (x.id === this.kgraphSelectedId ? 50 : 0)
          + (focusId && focusNeighbors.has(x.id) ? 35 : 0)
          + (x.mastery === 'understood' || x.mastery === 'verified' ? 28 : x.mastery === 'reading' ? 26 : 0)
          + (x.kind === 'program' ? 20 : x.kind === 'frontier' ? 16 : 0)
          + (x.ciPath ? 6 : 0);
        return score(b) - score(a);
      });
      for (const n of labelOrder) {
        const isSel = n.id === this.kgraphSelectedId;
        const isHover = n.id === this.kgraphHoverId;
        const isNbr = focusId && focusNeighbors.has(n.id);
        const dimHover = hoverId && !isNbr;
        const r = (n.kind === 'program' ? 18 : n.kind === 'frontier' ? 16 : 13.5) * zf;
        const maxLen = view.k < 0.55 ? 11 : 16;
        const shortTitle = n.title.length > maxLen ? n.title.slice(0, maxLen - 1) + '…' : n.title;
        ctx.save();
        ctx.globalAlpha = dimHover ? 0.45 : 1;
        const fontPx = Math.round((isSel || isHover || n.kind === 'program' ? 12 : 11) * txtScale);
        ctx.font = (isSel || isHover || n.kind === 'program' ? '600 ' : '550 ') + `${fontPx}px -apple-system, sans-serif`;
        const tw = ctx.measureText(shortTitle).width;
        const padX = 5 * txtScale, bh = fontPx + 6 * txtScale;
        const bx = n.x - tw / 2 - padX, by = n.y + r + 7 * zf, bw = tw + padX * 2;
        const screenBox = {
          x1: bx * view.k + view.x - 2, y1: by * view.k + view.y - 2,
          x2: (bx + bw) * view.k + view.x + 2, y2: (by + bh) * view.k + view.y + 2
        };
        if (!isSel && !isHover && collides(screenBox)) { ctx.restore(); continue; }
        placedBoxes.push(screenBox);

        ctx.fillStyle = isSel || isHover
          ? (dark ? 'rgba(35,44,58,0.96)' : 'rgba(238,246,255,0.98)')
          : (dark ? 'rgba(24,28,25,0.9)' : 'rgba(255,255,255,0.94)');
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(bx, by, bw, bh, 5 * txtScale);
        else ctx.rect(bx, by, bw, bh);
        ctx.fill();
        if (isSel || isHover) {
          ctx.strokeStyle = '#3b82f6'; ctx.lineWidth = 1.2 * txtScale; ctx.stroke();
        }

        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = n.kind === 'frontier' ? (dark ? '#f7c178' : '#944f08') : textMain;
        ctx.fillText(shortTitle, n.x, by + bh / 2);
        if (view.k >= 0.85 && n.id) {
          ctx.font = `500 ${Math.round(9.5 * txtScale)}px -apple-system, sans-serif`;
          ctx.fillStyle = textMuted;
          ctx.textBaseline = 'top';
          ctx.fillText(n.id, n.x, by + bh + 2);
        }
        ctx.restore();
      }
      ctx.restore();
    };

    const toWorld = (clientX, clientY) => {
      const r = canvas.getBoundingClientRect();
      return { x: (clientX - r.left - view.x) / view.k, y: (clientY - r.top - view.y) / view.k };
    };
    const hitNode = (wx, wy) => {
      const zfHit = Math.max(0.85, Math.min(2.2, Math.pow(1 / Math.max(0.26, view.k), 0.68)));
      for (let i = nodes.length - 1; i >= 0; i--) {
        const n = nodes[i], r = (n.kind === 'program' ? 20 : 17) * zfHit + 5;
        if (Math.hypot(wx - n.x, wy - n.y) <= r) return n;
      }
      return null;
    };

    let dragState = null;
    const clampKg = k => Math.max(0.18, Math.min(2.4, k));
    const kgGestures = typeof installCanvasGestures === 'function' ? installCanvasGestures({
      element: canvas,
      getView: () => view,
      setView: (x, y, k) => {
        view.autoFit = false;
        view.x = x;
        view.y = y;
        view.k = k;
        drawCanvas();
      },
      clamp: clampKg,
      onCancelDrag: () => { dragState = null; }
    }) : null;
    canvas.addEventListener('pointerdown', e => {
      if (e.button !== 0 || kgGestures?.isPinching?.()) return;
      const w = toWorld(e.clientX, e.clientY);
      const hit = hitNode(w.x, w.y);
      dragState = {
        pointerId: e.pointerId,
        mode: hit ? 'node' : 'pan',
        node: hit,
        startX: e.clientX, startY: e.clientY,
        origX: hit ? hit.x : view.x, origY: hit ? hit.y : view.y,
        moved: false
      };
      canvas.setPointerCapture?.(e.pointerId);
    });
    canvas.addEventListener('pointermove', e => {
      if (kgGestures?.isPinching?.()) return;
      if (!dragState) {
        const w = toWorld(e.clientX, e.clientY);
        const hit = hitNode(w.x, w.y);
        const nextHover = hit ? hit.id : null;
        if (nextHover !== this.kgraphHoverId) {
          this.kgraphHoverId = nextHover;
          canvas.style.cursor = hit ? 'pointer' : 'grab';
          drawCanvas();
        }
        return;
      }
      if (dragState.pointerId != null && e.pointerId != null && e.pointerId !== dragState.pointerId) return;
      const dx = e.clientX - dragState.startX, dy = e.clientY - dragState.startY;
      if (Math.hypot(dx, dy) > 4) dragState.moved = true;
      if (dragState.mode === 'pan') {
        e.stopPropagation?.();
        view.autoFit = false;
        view.x = dragState.origX + dx; view.y = dragState.origY + dy;
        drawCanvas();
      } else if (dragState.mode === 'node' && dragState.moved) {
        e.stopPropagation?.();
        dragState.node.x = dragState.origX + dx / view.k;
        dragState.node.y = dragState.origY + dy / view.k;
        drawCanvas();
      }
    });
    canvas.addEventListener('pointerup', async e => {
      if (!dragState) return;
      if (dragState.pointerId != null && e.pointerId != null && e.pointerId !== dragState.pointerId) return;
      const ds = dragState; dragState = null;
      if (ds.mode === 'node') {
        if (ds.moved) {
          this.ignoreModifyPath?.(KGRAPH_PATH, 1500);
          await this.plugin?.kgraph?.updateNode(state, ds.node.id, { x: ds.node.x, y: ds.node.y }).catch(report);
        } else {
          this.kgraphSelectedId = ds.node.id;
          repaintInspector();
          drawCanvas();
        }
      } else if (!ds.moved && this.kgraphSelectedId) {
        this.kgraphSelectedId = null;
        repaintInspector();
        drawCanvas();
      }
    });
    canvas.addEventListener('pointercancel', e => {
      if (dragState && (dragState.pointerId == null || e.pointerId == null || e.pointerId === dragState.pointerId)) dragState = null;
    });
    canvas.addEventListener('dblclick', e => {
      const w = toWorld(e.clientX, e.clientY);
      const hit = hitNode(w.x, w.y);
      if (hit) this.openKGraphNodeReader(hit, { restoreScroll: hit.id === state.resume?.nodeId }).catch(report);
    });
    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      e.stopPropagation?.();
      if (e.ctrlKey && kgGestures?.shouldSkipCtrlWheel?.()) return;
      const factor = (e.ctrlKey || e.metaKey)
        ? (typeof wheelZoomFactor === 'function' ? wheelZoomFactor(e) : 1)
        : (e.deltaY ? (e.deltaY < 0 ? 1.12 : 0.89) : 1);
      if (factor === 1) return;
      view.autoFit = false;
      const r = canvas.getBoundingClientRect();
      const px = e.clientX - r.left, py = e.clientY - r.top;
      const nextK = clampKg(view.k * factor);
      view.x = px - (px - view.x) * (nextK / view.k);
      view.y = py - (py - view.y) * (nextK / view.k);
      view.k = nextK;
      drawCanvas();
    }, { passive: false });

    const autoLayout = async () => {
      if (!nodes.length) return;
      const domAnchor = new Map();
      for (const n of nodes) {
        let a = domAnchor.get(n.domain);
        if (!a) { a = { sx: 0, sy: 0, cnt: 0 }; domAnchor.set(n.domain, a); }
        a.sx += n.x; a.sy += n.y; a.cnt += 1;
      }
      for (const a of domAnchor.values()) { a.cx = a.sx / a.cnt; a.cy = a.sy / a.cnt; }
      const vel = new Map(nodes.map(n => [n.id, { vx: 0, vy: 0 }]));
      for (let iter = 0; iter < 65; iter++) {
        const cool = 1 - iter / 75;
        for (let i = 0; i < nodes.length; i++) {
          for (let j = i + 1; j < nodes.length; j++) {
            const a = nodes[i], b = nodes[j];
            let dx = b.x - a.x, dy = b.y - a.y;
            let d2 = dx * dx + dy * dy;
            if (d2 < 1) { dx = 1; dy = 0.5; d2 = 1.25; }
            const d = Math.sqrt(d2);
            const minSep = a.domain === b.domain ? 112 : 165;
            if (d < minSep * 1.55) {
              const rep = ((minSep * minSep) / Math.max(360, d2)) * 2.0 * cool;
              const fx = (dx / d) * rep, fy = (dy / d) * rep;
              vel.get(a.id).vx -= fx; vel.get(a.id).vy -= fy;
              vel.get(b.id).vx += fx; vel.get(b.id).vy += fy;
            }
          }
        }
        for (const e of edges) {
          const a = nodeMap.get(e.from), b = nodeMap.get(e.to);
          if (!a || !b) continue;
          const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
          const target = a.domain === b.domain ? 132 : 300;
          const pull = ((d - target) * 0.045) * cool;
          const fx = (dx / d) * pull, fy = (dy / d) * pull;
          vel.get(a.id).vx += fx; vel.get(a.id).vy += fy;
          vel.get(b.id).vx -= fx; vel.get(b.id).vy -= fy;
        }
        for (const n of nodes) {
          const anc = domAnchor.get(n.domain), v = vel.get(n.id);
          v.vx += (anc.cx - n.x) * 0.025 * cool;
          v.vy += (anc.cy - n.y) * 0.025 * cool;
          n.x = Math.round(n.x + Math.max(-18, Math.min(18, v.vx * 0.5)));
          n.y = Math.round(n.y + Math.max(-18, Math.min(18, v.vy * 0.5)));
          v.vx *= 0.35; v.vy *= 0.35;
        }
      }
      fitView();
      drawCanvas();
      this.ignoreModifyPath?.(KGRAPH_PATH, 1500);
      await this.plugin?.kgraph?.save?.(state).catch(report);
      new Notice('已优化节点排布并保存');
    };

    btn(controls, '−', () => { view.autoFit = false; view.k = Math.max(0.18, view.k * 0.82); drawCanvas(); }, 'jv-btn is-quiet');
    btn(controls, '适应', () => { fitView(); drawCanvas(); }, 'jv-btn is-quiet');
    btn(controls, '+', () => { view.autoFit = false; view.k = Math.min(2.4, view.k * 1.22); drawCanvas(); }, 'jv-btn is-quiet');
    btn(controls, '自动排布', () => { autoLayout().catch(report); }, 'jv-btn is-quiet');
    btn(controls, this.kgraphWide ? '详情栏' : '全宽画布', () => {
      this.kgraphWide = !this.kgraphWide;
      view.autoFit = true;
      view.initialized = false;
      this.render();
    }, 'jv-btn is-quiet');

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => {
        if (view.autoFit !== false) fitView();
        drawCanvas();
      });
      this.trackMapObserver?.(ro);
      ro.observe(canvasPane);
    }
    requestAnimationFrame(() => drawCanvas());
  },

  renderKGraphInspector(panel, state, node) {
    panel.empty();
    const byId = new Map((state.nodes || []).map(n => [n.id, n]));
    if (!node) {
      el(panel, 'h2', 'jv-kg-insp-title', '知识边界总览');
      el(panel, 'p', 'jv-muted', '点击画布中任意节点，查看它的因果审计链、个人边界与人类前沿。');
      const alerts = (state.nodes || []).filter(n => ['challenged', 'downstream-risk', 'warning'].includes(n.ciComputed?.status));
      if (alerts.length) {
        el(panel, 'h3', 'jv-kg-subh', `CI 告警节点（${alerts.length}）`);
        const box = el(panel, 'div', 'jv-kg-chip-col');
        for (const a of alerts) {
          btn(box, `${a.id} · ${a.title}`, () => { this.kgraphSelectedId = a.id; this.render(); }, 'jv-kg-jump-btn is-warn');
        }
      }
      const frontiers = (state.nodes || []).filter(n => n.kind === 'frontier');
      if (frontiers.length) {
        el(panel, 'h3', 'jv-kg-subh', `全人类未解决前沿（${frontiers.length}）`);
        const box = el(panel, 'div', 'jv-kg-chip-col');
        for (const f of frontiers) {
          btn(box, `${f.id} · ${f.title}`, () => { this.kgraphSelectedId = f.id; this.render(); }, 'jv-kg-jump-btn is-frontier');
        }
      }
      return;
    }

    const head = el(panel, 'div', 'jv-kg-insp-head');
    const tags = el(head, 'div', 'jv-kg-badges');
    const domPill = el(tags, 'span', 'jv-pill', this.kgraphDomainLabel(node.domain));
    domPill.style.borderColor = this.kgraphDomainColor(node.domain);
    el(tags, 'span', 'jv-pill', KG_KIND_LABEL[node.kind] || node.kind);
    const badge = this.kgraphCiBadge(node.ciComputed?.status);
    el(tags, 'span', 'jv-pill ' + badge.cls, badge.text);

    el(panel, 'h2', 'jv-kg-insp-title', node.title);
    if (node.summary) el(panel, 'p', 'jv-kg-summary', node.summary);

    // CI 告警归因链
    const ciInfo = node.ciComputed || {};
    if (ciInfo.challengedBy?.length || ciInfo.downstreamPaths?.length || node.ci?.weakestLink) {
      const ciBox = el(panel, 'div', 'jv-kg-box is-ci');
      el(ciBox, 'div', 'jv-kg-box-label', 'Neuroscience CI 因果审计');
      if (node.ci?.species || node.ci?.modality || node.ci?.causalLevel) {
        el(ciBox, 'div', 'jv-kg-ci-meta', [node.ci.species, node.ci.modality, node.ci.causalLevel].filter(Boolean).join(' · '));
      }
      for (const ch of ciInfo.challengedBy || []) {
        el(ciBox, 'div', 'jv-kg-ci-alert', `被 ${ch.from} 挑战：${ch.label}`);
      }
      for (const p of ciInfo.downstreamPaths || []) {
        el(ciBox, 'div', 'jv-kg-ci-alert', `受上游失效传导：${p.join(' → ')}`);
      }
      if (node.ci?.weakestLink) {
        el(ciBox, 'div', 'jv-kg-ci-weak', `最脆弱一环：${node.ci.weakestLink}`);
      }
    }

    // 三栏边界（已确立 / 人类前沿 / 我的缺口）
    const bBox = el(panel, 'div', 'jv-kg-box');
    el(bBox, 'div', 'jv-kg-box-label', '三层边界对照');
    if (node.boundary?.established) el(bBox, 'p', 'jv-kg-b-row', `【已确立】${node.boundary.established}`);
    if (node.boundary?.open) el(bBox, 'p', 'jv-kg-b-row is-open', `【人类前沿】${node.boundary.open}`);
    if (node.boundary?.myGap) el(bBox, 'p', 'jv-kg-b-row is-gap', `【我的边界】${node.boundary.myGap}`);

    // 关联边导航
    const incoming = (state.edges || []).filter(e => e.to === node.id);
    const outgoing = (state.edges || []).filter(e => e.from === node.id);
    if (incoming.length || outgoing.length) {
      const eBox = el(panel, 'div', 'jv-kg-box');
      el(eBox, 'div', 'jv-kg-box-label', `关联网络（上游 ${incoming.length} · 下游 ${outgoing.length}）`);
      const list = el(eBox, 'div', 'jv-kg-chip-col');
      for (const e of incoming) {
        const src = byId.get(e.from); if (!src) continue;
        btn(list, `← [${KG_EDGE_LABEL[e.type] || e.type}] ${src.title}`, () => { this.kgraphSelectedId = src.id; this.render(); }, 'jv-kg-jump-btn');
      }
      for (const e of outgoing) {
        const dst = byId.get(e.to); if (!dst) continue;
        btn(list, `→ [${KG_EDGE_LABEL[e.type] || e.type}] ${dst.title}`, () => { this.kgraphSelectedId = dst.id; this.render(); }, 'jv-kg-jump-btn');
      }
    }

    // 阅读与掌握度控制
    const mBox = el(panel, 'div', 'jv-kg-box');
    el(mBox, 'div', 'jv-kg-box-label', '我的掌握状态（点击即保存）');
    const seg = el(mBox, 'div', 'jv-seg jv-kg-mastery-seg');
    for (const m of KG_MASTERY) {
      const active = node.mastery === m.id;
      const b = btn(seg, m.label, () => this.patchKGraphNode(node.id, { mastery: m.id }), active ? 'is-active' : '');
      b.setAttribute('aria-pressed', String(active));
    }
    const secForm = el(mBox, 'form', 'jv-kg-sec-form');
    const secIn = el(secForm, 'input', 'jv-search');
    secIn.type = 'text'; secIn.placeholder = '记录读到哪一节/疑问…';
    secIn.value = node.lastSection || '';
    const secSave = el(secForm, 'button', 'jv-btn is-quiet', '保存锚点'); secSave.type = 'submit';
    secForm.addEventListener('submit', e => {
      e.preventDefault();
      this.patchKGraphNode(node.id, { lastSection: secIn.value, mastery: node.mastery === 'unread' ? 'reading' : node.mastery }).catch(report);
    });

    const foot = el(panel, 'div', 'jv-kg-insp-actions');
    if (node.notePath) btn(foot, '在阅读器打开', () => this.openKGraphNodeReader(node, { restoreScroll: node.id === state.resume?.nodeId }), 'jv-btn is-primary', 'book-open');
    if (node.ciPath) btn(foot, '深度 CI 审计卡', () => this.openKGraphNodeReader(node, { useCi: true }), 'jv-btn', 'shield-check');
    if (node.notePath || node.ciPath) btn(foot, '复制 Agent 提示词', () => { this.copyAgentPromptForPath?.(node.notePath || node.ciPath, node).catch(report); }, 'jv-btn is-quiet', 'sparkles');
    if (node.notePath) btn(foot, '编辑原文', () => this.openFile(node.notePath), 'jv-btn is-quiet', 'pencil');
    if (node.canvas) btn(foot, '节点画布', e => this.openKGraphCanvas({ nodeId: node.id, split: Boolean(e?.ctrlKey || e?.metaKey || e?.altKey) }).catch(report), 'jv-btn is-quiet', 'pen-tool');
  },

  renderKGraphBoundaryList(host, state, filtered) {
    const list = filtered.nodes || [];
    if (!list.length) { el(host, 'p', 'life-empty', '当前筛选下没有知识节点。'); return; }
    const wrap = el(host, 'div', 'jv-idea-list');
    const doms = state.domains || [];
    for (const d of doms) {
      const items = list.filter(n => n.domain === d.id);
      if (!items.length) continue;
      const sec = el(wrap, 'section', 'jv-idea-list-group');
      const hd = el(sec, 'header', 'jv-idea-list-head');
      const dot = el(hd, 'span', 'jv-idea-list-dot'); dot.style.background = d.color;
      el(hd, 'h2', '', d.label);
      el(hd, 'span', 'jv-muted', `${items.length} 节点`);
      const rows = el(sec, 'div', 'jv-idea-list-rows');
      for (const n of items) {
        const row = el(rows, 'button', 'jv-idea-list-row'); row.type = 'button'; row.dataset.kgId = n.id;
        row.addEventListener('click', () => this.openKGraphNodeReader(n, { restoreScroll: n.id === state.resume?.nodeId }));
        const top = el(row, 'div', 'jv-idea-list-top');
        el(top, 'span', 'jv-pill', n.id);
        el(top, 'span', 'jv-idea-list-title', n.title);
        const pills = el(top, 'span', 'jv-idea-list-pills');
        const badge = this.kgraphCiBadge(n.ciComputed?.status);
        el(pills, 'span', 'jv-pill ' + badge.cls, badge.text);
        el(pills, 'span', 'jv-pill', KG_MASTERY_LABEL[n.mastery] || n.mastery);
        const gap = n.boundary?.myGap || n.boundary?.open || n.summary;
        if (gap) el(row, 'div', 'jv-idea-list-sub', gap);
      }
    }
  }
};
