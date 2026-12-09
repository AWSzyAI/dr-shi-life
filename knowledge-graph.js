'use strict';

const __safetyRef = typeof __safety !== 'undefined' ? __safety : require('./safety.js');

// 知识图谱与 Neuroscience CI 数据层：仅读取 知识库/图谱/graph.json，避免全库扫描。
const KGRAPH_PATH = '知识库/图谱/graph.json';
const KGRAPH_CANVAS_DEFAULT = 'Excalidraw/知识图谱总画布.excalidraw.md';
const BLANK_EXCALIDRAW_TEMPLATE = [
  '---',
  '',
  'excalidraw-plugin: parsed',
  'tags: [excalidraw]',
  '',
  '---',
  '==⚠  Switch to EXCALIDRAW VIEW in the MORE OPTIONS menu of this document. ⚠== You can decompress Drawing data with the command palette: \'Decompress current Excalidraw file\'. For more info check in plugin settings under \'Saving\'',
  '',
  '',
  '## Drawing',
  '```compressed-json',
  'N4IgLgngDgpiBcIYA8DGBDANgSwCYCd0B3EAGhADcZ8BnbAewDsEAmcm+gV31TkQAswYKDXgB6MQHNsYfpwBGAOlT0AtmIBeNCtlQbs6RmPry6uA4wC0KDDgLFLUTJ2lH8MTDHQ0YNMWHRJMRZFAEYADkUAZjIkT1UYRjAaBABtAF1ydCgoAGUAsD5QSXw8XOwNPkZOTExyHRgiACF0VABrEq5GXABhekx6fAQQAGIAMwnJkABfaaA==',
  '```',
  '%%'
].join('\n');

function validKgCanvasPath(value) {
  if (typeof value !== 'string') return '';
  const clean = value.trim();
  if (!clean.startsWith('Excalidraw/') || /[\\\x00-\x1f\u2028\u2029]/.test(clean)) return '';
  if (!/\.excalidraw\.md$/i.test(clean)) return '';
  const parts = clean.split('/');
  if (parts.some(p => !p || p === '.' || p === '..' || /[\\:*?"<>|#^[\]]/.test(p))) return '';
  return clean;
}

const KG_MASTERY = [
  { id: 'unread', label: '未读' },
  { id: 'reading', label: '在读' },
  { id: 'understood', label: '已读懂' },
  { id: 'verified', label: '已验真' }
];
const KG_MASTERY_IDS = KG_MASTERY.map(m => m.id);
const KG_MASTERY_LABEL = Object.fromEntries(KG_MASTERY.map(m => [m.id, m.label]));

const KG_KINDS = [
  { id: 'foundation', label: '已确立底座' },
  { id: 'evidence', label: '实证证据单元' },
  { id: 'theory', label: '理论模型' },
  { id: 'frontier', label: '人类前沿未解' },
  { id: 'program', label: '个人研究主线' }
];
const KG_KIND_LABEL = Object.fromEntries(KG_KINDS.map(k => [k.id, k.label]));

const KG_EDGE_TYPES = [
  { id: 'requires', label: '前置依赖' },
  { id: 'supports', label: '因果支撑' },
  { id: 'challenges', label: '挑战 / 证伪' },
  { id: 'opens', label: '指向前沿' },
  { id: 'bridges', label: '跨域关联' }
];
const KG_EDGE_LABEL = Object.fromEntries(KG_EDGE_TYPES.map(e => [e.id, e.label]));

function cleanText(v, max = 300) {
  return String(v || '').replace(/[\r\n\u2028\u2029\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function clampProgress(val, mastery) {
  const n = Number(val);
  if (mastery === 'understood' || mastery === 'verified') return 100;
  if (mastery === 'unread') return 0;
  if (!Number.isFinite(n)) return 10;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function computeCiStatus(nodes = [], edges = []) {
  const byId = new Map(nodes.map(n => [n.id, n]));
  const challengedBy = new Map();
  for (const e of edges) {
    if (e.type === 'challenges' && byId.has(e.from) && byId.has(e.to)) {
      if (!challengedBy.has(e.to)) challengedBy.set(e.to, []);
      challengedBy.get(e.to).push({ from: e.from, label: e.label || '' });
    }
  }
  const directChallenged = new Set();
  for (const n of nodes) {
    if (n.ci?.status === 'challenged' || challengedBy.has(n.id)) directChallenged.add(n.id);
  }

  // BFS along requires/supports from challenged nodes to flag downstream dependency risks.
  const downstreamPaths = new Map();
  const queue = [];
  const seen = new Set();
  for (const id of directChallenged) {
    queue.push({ id, path: [id] });
    seen.add(id + '->' + id);
  }
  while (queue.length) {
    const cur = queue.shift();
    for (const e of edges) {
      if (e.from !== cur.id) continue;
      if (e.type !== 'requires' && e.type !== 'supports') continue;
      if (!byId.has(e.to)) continue;
      const key = cur.path[0] + '->' + e.to;
      if (seen.has(key)) continue;
      seen.add(key);
      const nextPath = [...cur.path, e.to];
      if (!downstreamPaths.has(e.to)) downstreamPaths.set(e.to, []);
      downstreamPaths.get(e.to).push(nextPath);
      queue.push({ id: e.to, path: nextPath });
    }
  }

  const out = {};
  for (const n of nodes) {
    const rawStatus = n.ci?.status || (n.kind === 'frontier' ? 'open' : 'pass');
    const paths = downstreamPaths.get(n.id) || [];
    const direct = challengedBy.get(n.id) || [];
    let effective = rawStatus;
    if (directChallenged.has(n.id)) effective = 'challenged';
    else if (paths.length && rawStatus !== 'open') effective = 'downstream-risk';
    out[n.id] = {
      status: effective,
      rawStatus,
      challengedBy: direct,
      downstreamPaths: paths
    };
  }
  return out;
}

function recommendNextNodes(nodes = [], edges = [], limit = 5) {
  const byId = new Map(nodes.map(n => [n.id, n]));
  const prereqs = new Map();
  for (const e of edges) {
    if (e.type === 'requires' && byId.has(e.from) && byId.has(e.to)) {
      if (!prereqs.has(e.to)) prereqs.set(e.to, []);
      prereqs.get(e.to).push(e.from);
    }
  }
  const done = id => {
    const m = byId.get(id)?.mastery;
    return m === 'understood' || m === 'verified';
  };
  const candidates = [];
  for (const n of nodes) {
    if (done(n.id)) continue;
    const reqs = prereqs.get(n.id) || [];
    const unmet = reqs.filter(r => !done(r));
    candidates.push({
      node: n,
      isReading: n.mastery === 'reading' ? 0 : 1,
      isFrontier: n.kind === 'frontier' ? 1 : 0,
      unmetCount: unmet.length,
      unmetIds: unmet
    });
  }
  candidates.sort((a, b) =>
    a.isReading - b.isReading ||
    a.isFrontier - b.isFrontier ||
    a.unmetCount - b.unmetCount ||
    a.node.title.localeCompare(b.node.title, 'zh-CN')
  );
  return candidates.slice(0, limit);
}

function normalizeGraph(raw) {
  const domains = Array.isArray(raw?.domains) ? raw.domains.map(d => ({
    id: cleanText(d?.id, 40),
    label: cleanText(d?.label || d?.id, 60),
    color: /^#[0-9a-f]{6}$/i.test(d?.color || '') ? d.color.toLowerCase() : '#8ab6e8'
  })).filter(d => d.id) : [];

  const nodes = [];
  const seenIds = new Set();
  for (const item of Array.isArray(raw?.nodes) ? raw.nodes : []) {
    const id = cleanText(item?.id, 40);
    const title = cleanText(item?.title, 160);
    if (!id || !title || seenIds.has(id)) continue;
    seenIds.add(id);
    const mastery = KG_MASTERY_IDS.includes(item?.mastery) ? item.mastery : 'unread';
    const kind = KG_KINDS.some(k => k.id === item?.kind) ? item.kind : 'foundation';
    nodes.push({
      id,
      title,
      domain: cleanText(item?.domain, 40) || domains[0]?.id || 'consciousness',
      kind,
      mastery,
      progress: clampProgress(item?.progress, mastery),
      lastSection: cleanText(item?.lastSection, 160),
      readMinutes: Math.max(1, Math.min(180, Number(item?.readMinutes) || 12)),
      notePath: String(item?.notePath || '').trim(),
      ciPath: String(item?.ciPath || '').trim(),
      canvas: validKgCanvasPath(item?.canvas),
      summary: cleanText(item?.summary, 400),
      boundary: {
        established: cleanText(item?.boundary?.established, 400),
        open: cleanText(item?.boundary?.open, 400),
        myGap: cleanText(item?.boundary?.myGap, 400)
      },
      ci: {
        status: cleanText(item?.ci?.status, 30) || (kind === 'frontier' ? 'open' : 'pass'),
        causalLevel: cleanText(item?.ci?.causalLevel, 60),
        species: cleanText(item?.ci?.species, 60),
        modality: cleanText(item?.ci?.modality, 80),
        weakestLink: cleanText(item?.ci?.weakestLink, 300)
      },
      x: Number.isFinite(Number(item?.x)) ? Number(item.x) : 0,
      y: Number.isFinite(Number(item?.y)) ? Number(item.y) : 0
    });
  }

  const edges = [];
  for (const e of Array.isArray(raw?.edges) ? raw.edges : []) {
    const from = cleanText(e?.from, 40), to = cleanText(e?.to, 40);
    if (!from || !to || from === to || !seenIds.has(from) || !seenIds.has(to)) continue;
    const type = KG_EDGE_TYPES.some(t => t.id === e?.type) ? e.type : 'bridges';
    edges.push({ from, to, type, label: cleanText(e?.label, 140) });
  }

  const r = raw?.resume || {};
  const resumeId = seenIds.has(r.nodeId) ? r.nodeId : '';
  const resume = resumeId ? {
    nodeId: resumeId,
    lastSection: cleanText(r.lastSection, 160),
    scrollRatio: Math.max(0, Math.min(1, Number(r.scrollRatio) || 0)),
    updatedAt: cleanText(r.updatedAt, 40)
  } : null;

  const ciMap = computeCiStatus(nodes, edges);
  const hydratedNodes = nodes.map(n => ({ ...n, ciComputed: ciMap[n.id] }));

  return {
    version: Number.isInteger(raw?.version) ? raw.version : 1,
    updated: cleanText(raw?.updated, 20),
    about: cleanText(raw?.about, 240),
    canvas: validKgCanvasPath(raw?.canvas) || KGRAPH_CANVAS_DEFAULT,
    resume,
    domains,
    nodes: hydratedNodes,
    edges,
    recommendations: recommendNextNodes(hydratedNodes, edges)
  };
}

function serializeGraph(state) {
  const cleanNodes = (state.nodes || []).map(n => {
    const out = {
      id: n.id,
      title: n.title,
      domain: n.domain,
      kind: n.kind,
      mastery: n.mastery,
      progress: n.progress,
      lastSection: n.lastSection || '',
      readMinutes: n.readMinutes || 12,
      notePath: n.notePath || ''
    };
    if (n.ciPath) out.ciPath = n.ciPath;
    if (n.canvas) {
      const nodeCanvas = validKgCanvasPath(n.canvas);
      if (nodeCanvas) out.canvas = nodeCanvas;
    }
    out.summary = n.summary || '';
    out.boundary = {
      established: n.boundary?.established || '',
      open: n.boundary?.open || '',
      myGap: n.boundary?.myGap || ''
    };
    out.ci = {
      status: n.ci?.status || 'pass',
      causalLevel: n.ci?.causalLevel || '',
      species: n.ci?.species || '',
      modality: n.ci?.modality || ''
    };
    if (n.ci?.weakestLink) out.ci.weakestLink = n.ci.weakestLink;
    out.x = Math.round(n.x || 0);
    out.y = Math.round(n.y || 0);
    return out;
  });
  return JSON.stringify({
    version: state.version || 1,
    updated: state.updated || new Date().toISOString().slice(0, 10),
    about: state.about || 'Dr.Shi 知识图谱与 Neuroscience CI 唯一真源索引。',
    canvas: validKgCanvasPath(state.canvas) || KGRAPH_CANVAS_DEFAULT,
    resume: state.resume || null,
    domains: state.domains || [],
    nodes: cleanNodes,
    edges: (state.edges || []).map(e => ({ from: e.from, to: e.to, type: e.type, label: e.label || '' }))
  }, null, 2) + '\n';
}

function filterGraphState(state, { domain = 'all', scope = 'all', query = '' } = {}) {
  const nodes = state?.nodes || [];
  const edges = state?.edges || [];
  const q = String(query || '').trim().toLowerCase();
  const matches = nodes.filter(n => {
    if (domain !== 'all' && n.domain !== domain) return false;
    if (scope === 'my-gap' && !['unread', 'reading'].includes(n.mastery)) return false;
    if (scope === 'frontier' && n.kind !== 'frontier' && n.ciComputed?.status !== 'open') return false;
    if (scope === 'ci-alert' && !['challenged', 'downstream-risk', 'warning'].includes(n.ciComputed?.status)) return false;
    if (q) {
      const hay = [
        n.id, n.title, n.summary, n.boundary?.established, n.boundary?.open,
        n.boundary?.myGap, n.ci?.weakestLink, n.ci?.modality, n.ci?.species
      ].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const keep = new Set(matches.map(n => n.id));
  const filteredEdges = edges.filter(e => keep.has(e.from) && keep.has(e.to));
  return { nodes: matches, edges: filteredEdges };
}

class KnowledgeGraphData {
  constructor(app) {
    this.app = app;
    this.path = KGRAPH_PATH;
    this._cache = null;
  }

  invalidate() {
    this._cache = null;
  }

  async ensureFolder(folderPath) {
    const vault = this.app.vault;
    let cur = '';
    for (const part of String(folderPath || '').split('/').filter(Boolean)) {
      cur += (cur ? '/' : '') + part;
      if (!vault.getAbstractFileByPath(cur)) {
        try { await vault.createFolder(cur); }
        catch (err) { if (!vault.getAbstractFileByPath(cur)) throw err; }
      }
    }
  }

  async load() {
    const vault = this.app.vault;
    const f = vault.getAbstractFileByPath(this.path);
    let text = null;
    if (f && 'extension' in f) {
      text = await vault.read(f);
    } else if (vault.adapter?.exists && await vault.adapter.exists(this.path)) {
      text = await vault.adapter.read(this.path);
    } else {
      this.loadError = `找不到知识图谱文件（${this.path}），已拒绝默认为空。`;
      throw new Error(this.loadError);
    }
    let raw;
    try {
      raw = JSON.parse(text);
    } catch (err) {
      this.loadError = `知识图谱 JSON 格式损坏（${this.path}）：${err.message}`;
      throw new Error(this.loadError);
    }
    this.loadError = null;
    this._diskHasCanvas = Boolean(validKgCanvasPath(raw?.canvas));
    this._cache = normalizeGraph(raw);
    return this._cache;
  }

  async save(state, opts = {}) {
    if (this.loadError && !opts.force) {
      throw new Error(`知识图谱上次读取失败（${this.loadError}），已拒绝写入。`);
    }
    const now = new Date().toISOString().slice(0, 10);
    state.updated = now;
    const payload = serializeGraph(state);
    await __safetyRef.safeWriteJson({
      app: this.app,
      storeId: 'kgraph',
      vaultPath: this.path,
      payload,
      countFn: __safetyRef.countKGraphNodes,
      force: Boolean(opts.force),
      notify: opts.notify,
      snapshotDir: opts.snapshotDir
    });
    const next = normalizeGraph(JSON.parse(payload));
    this.loadError = null;
    this._diskHasCanvas = true;
    this._cache = next;
    return next;
  }

  async updateNode(state, nodeId, patch = {}) {
    const node = (state?.nodes || []).find(n => n.id === nodeId);
    if (!node) throw new Error('找不到知识节点：' + nodeId);
    if (patch.mastery !== undefined) {
      if (!KG_MASTERY_IDS.includes(patch.mastery)) throw new Error('掌握状态无效');
      node.mastery = patch.mastery;
      node.progress = clampProgress(patch.progress ?? node.progress, node.mastery);
    } else if (patch.progress !== undefined) {
      node.progress = clampProgress(patch.progress, node.mastery);
    }
    if (patch.lastSection !== undefined) node.lastSection = cleanText(patch.lastSection, 160);
    if (patch.canvas !== undefined) {
      const clean = patch.canvas ? validKgCanvasPath(patch.canvas) : '';
      if (patch.canvas && !clean) throw new Error('画布路径必须位于 Excalidraw/ 目录下且为 .excalidraw.md 文件。');
      node.canvas = clean;
    }
    if (patch.myGap !== undefined) {
      node.boundary = node.boundary || {};
      node.boundary.myGap = cleanText(patch.myGap, 400);
    }
    if (Number.isFinite(patch.x) && Number.isFinite(patch.y)) {
      node.x = Math.round(patch.x);
      node.y = Math.round(patch.y);
    }
    return this.save(state);
  }

  async setResume(state, { nodeId, lastSection = '', scrollRatio = 0 } = {}) {
    if (!state || !(state.nodes || []).some(n => n.id === nodeId)) return state;
    state.resume = {
      nodeId,
      lastSection: cleanText(lastSection, 160),
      scrollRatio: Math.max(0, Math.min(1, Number(scrollRatio) || 0)),
      updatedAt: new Date().toISOString()
    };
    const target = state.nodes.find(n => n.id === nodeId);
    if (target) {
      if (target.mastery === 'unread') target.mastery = 'reading';
      if (lastSection) target.lastSection = cleanText(lastSection, 160);
      if (target.mastery === 'reading' && scrollRatio > 0) {
        target.progress = Math.max(target.progress || 0, Math.round(scrollRatio * 100));
      }
    }
    return this.save(state);
  }

  async ensureCanvas(state, { nodeId = '' } = {}) {
    const vault = this.app.vault;
    const node = nodeId ? (state?.nodes || []).find(n => n.id === nodeId) : null;
    if (nodeId && !node) throw new Error('找不到知识节点：' + nodeId);
    const nodeFallback = node ? `Excalidraw/知识图谱/${cleanText(node.id + '-' + node.title, 70).replace(/[\\/:*?"<>|#^[\]]/g, ' ').replace(/\s+/g, ' ').trim()}.excalidraw.md` : '';
    const target = node
      ? (validKgCanvasPath(node.canvas) || nodeFallback)
      : (validKgCanvasPath(state?.canvas) || KGRAPH_CANVAS_DEFAULT);
    let created = false;
    const hit = vault.getAbstractFileByPath(target);
    if (hit) {
      if (Array.isArray(hit.children)) throw new Error('画布路径已被目录占用：' + target);
    } else {
      const folder = target.split('/').slice(0, -1).join('/');
      if (folder) await this.ensureFolder(folder);
      try {
        await vault.create(target, BLANK_EXCALIDRAW_TEMPLATE);
        created = true;
      } catch (err) {
        if (!vault.getAbstractFileByPath(target)) throw err;
      }
    }
    if (state && !state._error) {
      let dirty = false;
      if (!node && (!this._diskHasCanvas || validKgCanvasPath(state.canvas) !== target)) {
        state.canvas = target;
        dirty = true;
      }
      if (node && validKgCanvasPath(node.canvas) !== target) {
        node.canvas = target;
        dirty = true;
      }
      if (dirty) await this.save(state);
    }
    return { path: target, created };
  }
}

function buildAgentPrompt({ vaultPath = '', notePath = '', title = '', state = null, node = null, linkedPaths = [] } = {}) {
  const cleanRoot = String(vaultPath || '').replace(/\/+$/, '');
  const fullPath = cleanRoot && notePath ? `${cleanRoot}/${notePath}` : notePath;
  const domLabel = node && state?.domains
    ? ((state.domains.find(d => d.id === node.domain)?.label) || node.domain)
    : '';
  const lines = [
    `请帮我直接读取并围绕下面这篇 Dr.Shi 知识库笔记展开讨论（已给出精确路径与图谱上下文，无需全库扫描）：`,
    ``,
    `- **目标笔记**：${title || (notePath ? notePath.split('/').pop().replace(/\.md$/, '') : '未命名')}`,
    `- **库内路径**：\`${notePath}\``
  ];
  if (fullPath && fullPath !== notePath) lines.push(`- **本地绝对路径**：\`${fullPath}\``);

  if (node) {
    lines.push(`- **图谱节点**：\`${node.id}\` · ${node.title}${domLabel ? `（${domLabel}）` : ''}`);
    const pct = node.progress ? ` ${node.progress}%` : '';
    const sec = node.lastSection ? ` · 上次读到：${node.lastSection}` : '';
    lines.push(`- **当前进度**：${KG_MASTERY_LABEL[node.mastery] || node.mastery}${pct}${sec}`);
    if (node.ciPath && node.ciPath !== notePath) lines.push(`- **深度 CI 审计卡**：\`${node.ciPath}\``);
    if (node.summary) lines.push(`- **核心摘要**：${node.summary}`);
    if (node.boundary?.established) lines.push(`- **已确立边界**：${node.boundary.established}`);
    if (node.boundary?.open) lines.push(`- **人类前沿（未解）**：${node.boundary.open}`);
    if (node.boundary?.myGap) lines.push(`- **我的理解边界/缺口**：${node.boundary.myGap}`);
    if (node.ci?.weakestLink) lines.push(`- **CI 最脆弱一环**：${node.ci.weakestLink}`);

    const byId = new Map((state?.nodes || []).map(x => [x.id, x]));
    const neighbors = [];
    for (const e of state?.edges || []) {
      if (e.to === node.id) {
        const src = byId.get(e.from);
        if (src) neighbors.push(`← [${KG_EDGE_LABEL[e.type] || e.type}${e.label ? ` · ${e.label}` : ''}] ${src.id} ${src.title}${src.notePath ? `（\`${src.notePath}\`）` : ''}`);
      } else if (e.from === node.id) {
        const dst = byId.get(e.to);
        if (dst) neighbors.push(`→ [${KG_EDGE_LABEL[e.type] || e.type}${e.label ? ` · ${e.label}` : ''}] ${dst.id} ${dst.title}${dst.notePath ? `（\`${dst.notePath}\`）` : ''}`);
      }
    }
    if (neighbors.length) {
      lines.push(``, `### 图谱关联节点（可直接按需读取）`);
      for (const nb of neighbors.slice(0, 10)) lines.push(`- ${nb}`);
    }
  }

  const extras = [...new Set((linkedPaths || []).map(x => String(x || '').trim()).filter(Boolean).filter(x => x !== notePath && x !== node?.ciPath))];
  if (extras.length) {
    lines.push(``, `### 文内引用与前置附件`);
    for (const p of extras.slice(0, 12)) lines.push(`- \`${p}\``);
  }

  lines.push(
    ``,
    `### 请你接下来这样配合我`,
    `1. 先直接读取 \`${notePath}\`${node?.ciPath ? ` 与 \`${node.ciPath}\`` : ''}，不要猜测未读取的内容；`,
    `2. 用清晰人话帮我梳理核心因果链、哪些结论已确立、哪些假设存在边界/漏洞；`,
    `3. 结合我上面的「当前进度/理解缺口」回答我接下来的问题：`,
    ``,
    `> 我想讨论：`
  );
  return lines.join('\n');
}

module.exports = {
  KGRAPH_PATH,
  KGRAPH_CANVAS_DEFAULT,
  KG_MASTERY,
  KG_MASTERY_IDS,
  KG_MASTERY_LABEL,
  KG_KINDS,
  KG_KIND_LABEL,
  KG_EDGE_TYPES,
  KG_EDGE_LABEL,
  computeCiStatus,
  recommendNextNodes,
  normalizeGraph,
  serializeGraph,
  filterGraphState,
  buildAgentPrompt,
  KnowledgeGraphData
};
