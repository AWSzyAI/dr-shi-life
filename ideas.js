'use strict';

const __safetyRef = typeof __safety !== 'undefined' ? __safety : require('./safety.js');

// 选题库 / 想法库：读取并维护 Agent/3-协作/想法库/知识节点.json 与 卡片/ID-*.md，
// 导图里的临时脑暴文字节点与手动排序独立存于 Agent/3-协作/想法库/导图节点.json。
const IDEA_ROOT = 'Agent/3-协作/想法库';
const IDEA_NODES_PATH = IDEA_ROOT + '/知识节点.json';
const IDEA_CARDS_DIR = IDEA_ROOT + '/卡片';
const IDEA_MAP_PATH = IDEA_ROOT + '/导图节点.json';
const IDEA_PALETTE = ['#8ccfb0', '#8ab6e8', '#e6c26e', '#b7a3e0', '#f09a97', '#79c6c9', '#f5a46c', '#a8b5ab'];

const IDEA_STAGES = [
  { id: 'seed', label: '想法' },
  { id: 'problem', label: '问题明确' },
  { id: 'researched', label: '已调研' },
  { id: 'prototype', label: '已有原型' },
  { id: 'validated', label: '验证通过' },
  { id: 'in_use', label: '实际使用' },
  { id: 'unknown', label: '待核' }
];
const IDEA_STAGE_IDS = IDEA_STAGES.map(s => s.id);
const IDEA_STAGE_LABEL = Object.fromEntries(IDEA_STAGES.map(s => [s.id, s.label]));

const IDEA_ACTIVITIES = [
  { id: 'active', label: '推进中' },
  { id: 'candidate', label: '候选' },
  { id: 'paused', label: '暂停' },
  { id: 'blocked', label: '阻塞' },
  { id: 'closed', label: '已结束' },
  { id: 'rejected', label: '否决' }
];
const IDEA_ACTIVITY_IDS = IDEA_ACTIVITIES.map(a => a.id);
const IDEA_ACTIVITY_LABEL = Object.fromEntries(IDEA_ACTIVITIES.map(a => [a.id, a.label]));

const IDEA_PRIORITIES = ['P0', 'P1', 'P2', 'P3', 'unset'];
const PRIORITY_RANK = { P0: 0, P1: 1, P2: 2, P3: 3, unset: 4 };
const ACTIVITY_RANK = { active: 0, candidate: 1, blocked: 2, paused: 3, closed: 4, rejected: 5 };

const DEFAULT_NODES = [
  { id: 'K0', parent: '', title: '选题库', question: '', model: '', gap: '' },
  { id: 'K1', parent: 'K0', title: '神经与认知', question: '', model: '', gap: '' },
  { id: 'K2', parent: 'K0', title: '智能与模型', question: '', model: '', gap: '' },
  { id: 'K3', parent: 'K0', title: '个人体验与表达', question: '', model: '', gap: '' },
  { id: 'K4', parent: 'K0', title: '知识与 Agent 协作', question: '', model: '', gap: '' }
];

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function unquote(value) {
  const v = String(value || '').trim();
  if (/^".*"$/.test(v)) { try { return JSON.parse(v); } catch (_) { return v.slice(1, -1); } }
  if (/^'.*'$/.test(v)) return v.slice(1, -1).replace(/''/g, "'");
  return v;
}

function splitFrontmatter(raw) {
  const text = String(raw || '').replace(/^\uFEFF/, '');
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
  if (!m) return { fields: {}, body: text };
  const fields = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (kv) fields[kv[1]] = unquote(kv[2]);
  }
  return { fields, body: text.slice(m[0].length) };
}

function setIdeaFields(raw, values) {
  const text = String(raw || '');
  const eol = text.match(/\r\n|\n/)?.[0] || '\n';
  const m = text.match(/^(\uFEFF?---\r?\n)([\s\S]*?)(\r?\n---[ \t]*(?:\r?\n|$))/);
  const render = (k, v) => `${k}: ${JSON.stringify(String(v))}`;
  if (!m) {
    const bom = text.startsWith('\uFEFF') ? '\uFEFF' : '', rest = bom ? text.slice(1) : text;
    return `${bom}---${eol}${Object.entries(values).map(([k, v]) => render(k, v)).join(eol)}${eol}---${eol}${rest}`;
  }
  const lines = m[2].split(/\r?\n/);
  const left = { ...values };
  const updated = lines.map(line => {
    const key = line.match(/^([A-Za-z_][\w-]*):/)?.[1];
    if (key && Object.prototype.hasOwnProperty.call(values, key)) {
      delete left[key];
      return render(key, values[key]);
    }
    return line;
  });
  for (const [k, v] of Object.entries(left)) updated.push(render(k, v));
  return m[1] + updated.join(eol) + m[3] + text.slice(m[0].length);
}

function safeIdeaCardPath(path) {
  return typeof path === 'string' && path.startsWith(IDEA_CARDS_DIR + '/') && /\.md$/i.test(path) &&
    !/[\\\x00-\x1f\u2028\u2029]/.test(path) &&
    path.split('/').every(part => part && part !== '.' && part !== '..');
}

function cleanLine(value, max = 120) {
  return String(value || '').replace(/[\r\n\u2028\u2029\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function parseIdea(path, raw) {
  const { fields, body } = splitFrontmatter(raw);
  const base = path.split('/').pop().replace(/\.md$/i, '');
  const h1 = body.match(/^#\s+(.+?)\s*$/m)?.[1]?.trim() || '';
  const id = cleanLine(fields.id || base, 60) || base;
  const title = cleanLine(fields.title || h1 || base, 140) || base;
  const stage = IDEA_STAGE_IDS.includes(fields.stage) ? fields.stage : 'seed';
  const activity = IDEA_ACTIVITY_IDS.includes(fields.activity) ? fields.activity : 'candidate';
  const userPriority = IDEA_PRIORITIES.includes(fields.user_priority) ? fields.user_priority : 'unset';
  const suggestedPriority = IDEA_PRIORITIES.includes(fields.suggested_priority) ? fields.suggested_priority : 'unset';
  const effectivePriority = userPriority !== 'unset' ? userPriority : suggestedPriority;
  const detailBody = body.replace(/^#[ \t]+[^\r\n]*(?:\r?\n|$)/m, '');
  const detail = detailBody.trim() ? detailBody : '';
  const questionBlock = detail.match(/##\s*问题与价值\s*\r?\n+([^\n#]+)/);
  const firstLine = questionBlock?.[1]?.trim() || detail.split(/\r?\n/).find(l => l.trim() && !/^#{1,6}\s/.test(l.trim())) || '';
  return {
    path,
    id,
    title,
    stage,
    activity,
    userPriority,
    suggestedPriority,
    effectivePriority,
    priorityReason: cleanLine(fields.priority_reason || '', 240),
    primaryBranch: cleanLine(fields.primary_branch || '', 60),
    parentIdea: cleanLine(fields.parent_idea || '', 60),
    nextStep: cleanLine(fields.next_step || '', 240),
    nextReview: cleanLine(fields.next_review || '', 20),
    project: cleanLine(fields.project || '', 60),
    evidenceDate: cleanLine(fields.evidence_date || '', 20),
    evidenceLevel: cleanLine(fields.evidence_level || '', 40),
    created: cleanLine(fields.created || '', 20),
    updated: cleanLine(fields.updated || '', 20),
    summary: firstLine.slice(0, 160),
    detail
  };
}

function sortIdeas(list = []) {
  return [...list].sort((a, b) =>
    (ACTIVITY_RANK[a.activity] ?? 9) - (ACTIVITY_RANK[b.activity] ?? 9) ||
    (PRIORITY_RANK[a.effectivePriority] ?? 9) - (PRIORITY_RANK[b.effectivePriority] ?? 9) ||
    a.title.localeCompare(b.title, 'zh-CN')
  );
}

function isIdeaLive(idea) {
  return idea && idea.activity !== 'closed' && idea.activity !== 'rejected';
}

function cleanKnowledgeNodes(raw) {
  const version = Number.isInteger(raw?.version) ? raw.version : 1;
  const author = typeof raw?.author === 'string' && raw.author.trim() ? raw.author.trim() : 'user';
  const rawNodes = Array.isArray(raw?.nodes) && raw.nodes.length ? raw.nodes : DEFAULT_NODES;
  const byId = new Map();
  const list = [];
  for (const item of rawNodes) {
    const id = cleanLine(item?.id || '', 40);
    const title = cleanLine(item?.title || '', 60);
    if (!id || !/^[\w-]+$/.test(id) || !title || byId.has(id)) continue;
    const node = {
      ...item,
      id,
      parent: typeof item.parent === 'string' ? item.parent.trim() : '',
      title,
      question: typeof item.question === 'string' ? item.question : '',
      model: typeof item.model === 'string' ? item.model : '',
      gap: typeof item.gap === 'string' ? item.gap : ''
    };
    byId.set(id, node);
    list.push(node);
  }
  let root = list.find(n => !n.parent) || byId.get('K0');
  if (!root) {
    root = { id: 'K0', parent: '', title: '选题库', question: '', model: '', gap: '' };
    list.unshift(root);
    byId.set(root.id, root);
  }
  root.parent = '';
  const valid = [];
  for (const node of list) {
    if (node.id === root.id) { valid.push(node); continue; }
    const seen = new Set([node.id]);
    let cur = node, ok = false;
    while (cur.parent) {
      if (cur.parent === root.id) { ok = true; break; }
      const next = byId.get(cur.parent);
      if (!next || seen.has(next.id)) break;
      seen.add(next.id);
      cur = next;
    }
    if (!ok) node.parent = root.id;
    valid.push(node);
  }
  return { version, author, rootId: root.id, nodes: valid };
}

function cleanIdeaMapMeta(raw) {
  const notes = [];
  const seen = new Set();
  for (const n of Array.isArray(raw?.nodes) ? raw.nodes : []) {
    const id = cleanLine(n?.id || '', 40);
    const text = cleanLine(n?.text || '', 240);
    const pk = n?.parent?.kind, pv = cleanLine(n?.parent?.key || '', 80);
    if (!id || !text || seen.has(id)) continue;
    if (!['branch', 'idea', 'note'].includes(pk) || !pv) continue;
    seen.add(id);
    notes.push({ id, text, parent: { kind: pk, key: pv } });
  }
  const order = {};
  for (const [k, arr] of Object.entries(raw?.order || {}).slice(0, 1000)) {
    if (typeof k !== 'string' || k.length > 200 || !Array.isArray(arr)) continue;
    const clean = [...new Set(arr.filter(v => typeof v === 'string' && v.length <= 200))].slice(0, 400);
    if (clean.length) order[k] = clean;
  }
  const colors = {};
  for (const [k, c] of Object.entries(raw?.colors || {})) {
    if (typeof k === 'string' && /^[\w-]+$/.test(k) && typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)) colors[k] = c.toLowerCase();
  }
  const collapsed = [...new Set(
    (Array.isArray(raw?.collapsed) ? raw.collapsed : []).filter(v =>
      typeof v === 'string' && v.length > 0 && v.length <= 200 && !/[\x00-\x1f\u2028\u2029]/.test(v)
    )
  )].slice(0, 2000);
  return { notes, order, colors, collapsed };
}

function makeIdeaId() {
  const rand = Math.random().toString(16).slice(2, 10) + Date.now().toString(16).slice(-4);
  return 'ID-' + rand.slice(0, 10);
}

class IdeaData {
  constructor(app) {
    this.app = app;
    this.nodesPath = IDEA_NODES_PATH;
    this.cardsDir = IDEA_CARDS_DIR;
    this.mapPath = IDEA_MAP_PATH;
    this._cardCache = new Map();
  }

  invalidate(path) {
    if (path === undefined) this._cardCache.clear();
    else this._cardCache.delete(path);
  }

  async ensureFolder(folderPath) {
    const vault = this.app.vault;
    let cur = '';
    for (const part of String(folderPath || '').split('/').filter(Boolean)) {
      cur += (cur ? '/' : '') + part;
      const existing = vault.getAbstractFileByPath(cur);
      if (!existing) {
        try { await vault.createFolder(cur); }
        catch (err) { if (!vault.getAbstractFileByPath(cur)) throw err; }
      } else if ('extension' in existing) {
        throw new Error('目录位置被文件占用：' + cur);
      }
    }
  }

  async load() {
    const vault = this.app.vault;
    let rawNodes = null;
    const nodesFile = vault.getAbstractFileByPath(this.nodesPath);
    let nodesText = null;
    if (nodesFile && 'extension' in nodesFile) {
      nodesText = await vault.read(nodesFile);
    } else if (vault.adapter?.exists && await vault.adapter.exists(this.nodesPath)) {
      nodesText = await vault.adapter.read(this.nodesPath);
    } else {
      this.nodesLoadError = `找不到选题库知识节点文件（${this.nodesPath}），已拒绝默认为空。`;
      throw new Error(this.nodesLoadError);
    }
    try { rawNodes = JSON.parse(nodesText); }
    catch (err) {
      this.nodesLoadError = `选题库知识节点 JSON 格式损坏（${this.nodesPath}）：${err.message}`;
      throw new Error(this.nodesLoadError);
    }
    this.nodesLoadError = null;
    const tree = cleanKnowledgeNodes(rawNodes);

    const files = (vault.getMarkdownFiles?.() || []).filter(f => safeIdeaCardPath(f.path));
    const livePaths = new Set();
    const cards = [];
    for (let i = 0; i < files.length; i += 16) {
      cards.push(...await Promise.all(files.slice(i, i + 16).map(async f => {
        livePaths.add(f.path);
        const hasSig = Number.isFinite(f.stat?.mtime) && Number.isFinite(f.stat?.size);
        const sig = hasSig ? `${f.stat.mtime}:${f.stat.size}` : '';
        const hit = hasSig ? this._cardCache.get(f.path) : null;
        if (hit && hit.sig === sig) return { ...hit.card };
        const parsed = parseIdea(f.path, await vault.read(f));
        if (hasSig) this._cardCache.set(f.path, { sig, card: parsed });
        return { ...parsed };
      })));
    }
    for (const key of this._cardCache.keys()) if (!livePaths.has(key)) this._cardCache.delete(key);

    let rawMeta = null;
    this.hasCollapsed = false;
    const metaFile = vault.getAbstractFileByPath(this.mapPath);
    let metaText = null;
    if (metaFile && 'extension' in metaFile) {
      metaText = await vault.read(metaFile);
    } else if (vault.adapter?.exists && await vault.adapter.exists(this.mapPath)) {
      metaText = await vault.adapter.read(this.mapPath);
    } else {
      this.mapLoadError = `找不到选题库导图节点文件（${this.mapPath}），已拒绝默认为空。`;
      throw new Error(this.mapLoadError);
    }
    try { rawMeta = JSON.parse(metaText); }
    catch (err) {
      this.mapLoadError = `选题库导图节点 JSON 格式损坏（${this.mapPath}）：${err.message}`;
      throw new Error(this.mapLoadError);
    }
    this.mapLoadError = null;
    this.hasCollapsed = Boolean(rawMeta && Array.isArray(rawMeta.collapsed));
    const meta = cleanIdeaMapMeta(rawMeta);
    return {
      version: tree.version,
      author: tree.author,
      rootId: tree.rootId,
      nodes: tree.nodes,
      cards: sortIdeas(cards),
      notes: meta.notes,
      order: meta.order,
      colors: meta.colors,
      collapsed: meta.collapsed
    };
  }

  async saveKnowledgeNodes(state, opts = {}) {
    if (this.nodesLoadError && !opts.force) {
      throw new Error(`选题库知识节点上次读取失败（${this.nodesLoadError}），已拒绝写入。`);
    }
    const clean = cleanKnowledgeNodes(state);
    const payload = JSON.stringify({ version: clean.version, author: clean.author, nodes: clean.nodes }, null, 2) + '\n';
    await __safetyRef.safeWriteJson({
      app: this.app,
      storeId: 'idea-nodes',
      vaultPath: this.nodesPath,
      payload,
      countFn: __safetyRef.countIdeaKnowledgeNodes,
      force: Boolean(opts.force),
      notify: opts.notify,
      snapshotDir: opts.snapshotDir
    });
    this.nodesLoadError = null;
    return clean;
  }

  async saveMapMeta({ notes = [], order = {}, colors = {}, collapsed = [] }, opts = {}) {
    if (this.mapLoadError && !opts.force) {
      throw new Error(`选题库导图节点上次读取失败（${this.mapLoadError}），已拒绝写入。`);
    }
    const clean = cleanIdeaMapMeta({ nodes: notes, order, colors, collapsed });
    const payload = JSON.stringify({
      about: '选题库导图里的脑暴文字节点、同级手动顺序、分支颜色与折叠状态（主知识结构存于 知识节点.json，正式选题卡存于 卡片/）。',
      nodes: clean.notes,
      order: clean.order,
      colors: clean.colors,
      collapsed: clean.collapsed
    }, null, 1) + '\n';
    await __safetyRef.safeWriteJson({
      app: this.app,
      storeId: 'idea-map',
      vaultPath: this.mapPath,
      payload,
      countFn: __safetyRef.countIdeaMapNodes,
      force: Boolean(opts.force),
      notify: opts.notify,
      snapshotDir: opts.snapshotDir
    });
    this.mapLoadError = null;
    this.hasCollapsed = true;
    return clean;
  }

  cardFile(path) {
    if (!safeIdeaCardPath(path)) throw new Error('选题卡路径无效。');
    const f = this.app.vault.getAbstractFileByPath(path);
    if (!f || f.extension !== 'md') throw new Error('找不到这张选题卡，请刷新后重试。');
    return f;
  }

  async createIdea({ title, primaryBranch = 'K0', stage = 'seed', activity = 'candidate', userPriority = 'unset', question = '', nextStep = '', project = '' }) {
    const cleanTitle = cleanLine(title, 140);
    if (!cleanTitle) throw new Error('选题标题不能为空。');
    const cleanStage = IDEA_STAGE_IDS.includes(stage) ? stage : 'seed';
    const cleanActivity = IDEA_ACTIVITY_IDS.includes(activity) ? activity : 'candidate';
    const cleanPriority = IDEA_PRIORITIES.includes(userPriority) ? userPriority : 'unset';
    const branch = cleanLine(primaryBranch || 'K0', 60) || 'K0';
    const q = String(question || '').trim();
    const ns = cleanLine(nextStep || '', 240);
    const proj = cleanLine(project || '', 60);
    const day = todayISO();
    await this.ensureFolder(this.cardsDir);
    const vault = this.app.vault;
    for (let i = 0; i < 32; i++) {
      const id = makeIdeaId();
      const path = `${this.cardsDir}/${id}.md`;
      if (vault.getAbstractFileByPath(path)) continue;
      const body = [
        `# ${cleanTitle}`,
        '',
        '## 问题与价值',
        '',
        q || '（待补充问题定义与价值）',
        '',
        '## 下一步与检验',
        '',
        ns || '（待补充最小验证步骤）',
        '',
        '## 进展记录',
        '',
        `- ${day}：在 Dr.Shi Life 选题库建卡。`,
        ''
      ].join('\n');
      const content = setIdeaFields(body, {
        type: 'idea',
        id,
        title: cleanTitle,
        status: 'active',
        created: day,
        updated: day,
        stage: cleanStage,
        activity: cleanActivity,
        user_priority: cleanPriority,
        suggested_priority: 'unset',
        primary_branch: branch,
        parent_idea: '',
        next_step: ns,
        project: proj
      });
      const file = await vault.create(path, content);
      return { id, path, file };
    }
    throw new Error('生成选题卡编号冲突，请重试。');
  }

  async updateIdea(idea, patch = {}) {
    const file = this.cardFile(idea?.path);
    this.invalidate(idea?.path);
    const updates = { updated: todayISO() };
    let newTitle = null;
    if (patch.title !== undefined) {
      const t = cleanLine(patch.title, 140);
      if (!t) throw new Error('选题标题不能为空。');
      updates.title = t;
      newTitle = t;
    }
    if (patch.stage !== undefined) {
      if (!IDEA_STAGE_IDS.includes(patch.stage)) throw new Error('成熟阶段无效。');
      updates.stage = patch.stage;
    }
    if (patch.activity !== undefined) {
      if (!IDEA_ACTIVITY_IDS.includes(patch.activity)) throw new Error('活动状态无效。');
      updates.activity = patch.activity;
    }
    if (patch.userPriority !== undefined) {
      if (!IDEA_PRIORITIES.includes(patch.userPriority)) throw new Error('优先级无效。');
      updates.user_priority = patch.userPriority;
    }
    if (patch.primaryBranch !== undefined) {
      const b = cleanLine(patch.primaryBranch, 60);
      if (!b || !/^[\w-]+$/.test(b)) throw new Error('所属分支无效。');
      updates.primary_branch = b;
    }
    if (patch.nextStep !== undefined) updates.next_step = cleanLine(patch.nextStep, 240);
    if (patch.project !== undefined) updates.project = cleanLine(patch.project, 60);
    return this.app.vault.process(file, raw => {
      let next = raw;
      if (newTitle !== null) {
        const text = String(raw);
        const fm = text.match(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/);
        const head = fm ? fm[0] : '', body = text.slice(head.length);
        const bodyNext = /^#[ \t]+[^\r\n]*$/m.test(body)
          ? body.replace(/^#[ \t]+[^\r\n]*$/m, `# ${newTitle}`)
          : `# ${newTitle}\n\n${body}`;
        next = head + bodyNext;
      }
      return setIdeaFields(next, updates);
    });
  }

  async addBranch(state, { parentId, title, question = '' }) {
    const cleanTitle = cleanLine(title, 60);
    if (!cleanTitle) throw new Error('分支名称不能为空。');
    const pid = cleanLine(parentId || state.rootId || 'K0', 40);
    if (!state.nodes.some(n => n.id === pid)) throw new Error('父分支不存在。');
    const existing = new Set(state.nodes.map(n => n.id));
    let id = '';
    for (let i = 1; i < 1000; i++) {
      const candidate = pid === (state.rootId || 'K0') ? `K${i}` : `${pid}_${i}`;
      if (!existing.has(candidate)) { id = candidate; break; }
    }
    if (!id) id = 'K_' + Date.now().toString(36);
    const branch = { id, parent: pid, title: cleanTitle, question: cleanLine(question, 200), model: '', gap: '' };
    const nextNodes = [...state.nodes, branch];
    await this.saveKnowledgeNodes({ ...state, nodes: nextNodes });
    return branch;
  }

  async renameBranch(state, branchId, title) {
    const cleanTitle = cleanLine(title, 60);
    if (!cleanTitle) throw new Error('分支名称不能为空。');
    const target = state.nodes.find(n => n.id === branchId);
    if (!target) throw new Error('找不到这个知识分支。');
    target.title = cleanTitle;
    await this.saveKnowledgeNodes(state);
    return target;
  }

  async deleteBranch(state, branchId) {
    if (branchId === (state.rootId || 'K0')) throw new Error('不能删除根节点。');
    const target = state.nodes.find(n => n.id === branchId);
    if (!target) return;
    const fallback = target.parent || state.rootId || 'K0';
    for (const child of state.nodes) if (child.parent === branchId) child.parent = fallback;
    const nextNodes = state.nodes.filter(n => n.id !== branchId);
    for (const card of state.cards || []) {
      if (card.primaryBranch === branchId) {
        await this.updateIdea(card, { primaryBranch: fallback });
        card.primaryBranch = fallback;
      }
    }
    await this.saveKnowledgeNodes({ ...state, nodes: nextNodes });
    return fallback;
  }
}

module.exports = {
  IdeaData,
  IDEA_ROOT,
  IDEA_NODES_PATH,
  IDEA_CARDS_DIR,
  IDEA_MAP_PATH,
  IDEA_PALETTE,
  IDEA_STAGES,
  IDEA_STAGE_LABEL,
  IDEA_ACTIVITIES,
  IDEA_ACTIVITY_LABEL,
  IDEA_PRIORITIES,
  parseIdea,
  setIdeaFields,
  sortIdeas,
  isIdeaLive,
  cleanKnowledgeNodes,
  cleanIdeaMapMeta
};
