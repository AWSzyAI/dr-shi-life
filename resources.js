'use strict';

const __safetyRef = typeof __safety !== 'undefined' ? __safety : require('./safety.js');

// 资源导图：与待办解耦，独立管理存量资源与调用手册绑定。
const RESOURCE_MAP_PATH = '4-Resources/手册/资源导图.json';
const RESOURCE_MANUAL_DIR = '4-Resources/手册/资源';
const DEFAULT_ROOT = '资源 OS';
const RESOURCE_PALETTE = ['#4e8f73', '#3f88c5', '#7f6aa8', '#c9a227', '#d1495b', '#2a9d8f', '#e07a5f', '#6c757d'];
const MAP_ABOUT = '资源与调用手册思维导图（与待办解耦，只管理存量资源和调用规范）。groups 为一级分支，nodes 为树节点（parent: {kind: "group"|"node", key}），manual 指向库内任意已有 .md 调用手册；未绑定 manual 的节点可右键关联或转为手册，也可说「update resource」让 Agent 批量匹配。order 记录同级手动顺序。';

const DEFAULT_GROUPS = [
  { id: 'device', name: '算力', color: '#4e8f73' },
  { id: 'token', name: 'Token', color: '#7f6aa8' },
  { id: 'toolkit', name: '硬件与工具', color: '#3f88c5' },
  { id: 'data', name: '数据与系统', color: '#2a9d8f' },
  { id: 'platform', name: '平台与站点', color: '#c9a227' }
];

const PRIORITY_PREFIXES = [
  '4-Resources/手册/',
  'Agent/3-协作/Ye/',
  'Agent/3-协作/Nix/',
  'Agent/3-协作/资源/',
  'Agent/3-协作/',
  '2-Areas/设备与算力/',
  '2-Areas/技术栈/',
  'SnC/'
];

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function safeVaultPath(path) {
  if (typeof path !== 'string') return false;
  const clean = path.trim();
  if (!clean || clean !== path) return false;
  if (clean.startsWith('/') || clean.endsWith('/') || !/\.md$/i.test(clean)) return false;
  if (/[\\\x00-\x1f\x7f\u2028\u2029]/.test(clean)) return false;
  const parts = clean.split('/');
  if (parts.some(part => !part || part === '.' || part === '..' || part.startsWith('.'))) return false;
  if (parts[0] === '密钥') return false;
  return true;
}

function sanitizeManualName(title) {
  const cleaned = String(title || '')
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .replace(/\.+$/, '')
    .slice(0, 80)
    .trim();
  return cleaned || '未命名资源';
}

function cleanColor(value, fallbackIndex = 0) {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value)
    ? value
    : RESOURCE_PALETTE[fallbackIndex % RESOURCE_PALETTE.length];
}

function cleanResourceMap(raw) {
  const root = typeof raw?.root === 'string' && raw.root.replace(/\s+/g, ' ').trim()
    ? raw.root.replace(/\s+/g, ' ').trim().slice(0, 40)
    : DEFAULT_ROOT;

  const groups = [], groupIds = new Set();
  const rawGroups = Array.isArray(raw?.groups) ? raw.groups : DEFAULT_GROUPS;
  for (const g of rawGroups) {
    const id = typeof g?.id === 'string' ? g.id.trim() : '';
    const name = typeof g?.name === 'string' ? g.name.replace(/\s+/g, ' ').trim().slice(0, 30) : '';
    if (!id || !/^[\w-]+$/.test(id) || !name || groupIds.has(id)) continue;
    groupIds.add(id);
    groups.push({ id, name, color: cleanColor(g.color, groups.length) });
  }

  const candidateNodes = [], nodeMap = new Map();
  for (const n of Array.isArray(raw?.nodes) ? raw.nodes : []) {
    const id = typeof n?.id === 'string' ? n.id.trim() : '';
    const text = typeof n?.text === 'string' ? n.text.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
    const pk = n?.parent?.kind, pv = typeof n?.parent?.key === 'string' ? n.parent.key.trim() : '';
    if (!id || !/^[\w-]+$/.test(id) || !text || nodeMap.has(id)) continue;
    if ((pk !== 'group' && pk !== 'node') || !pv) continue;
    const entry = { id, text, parent: { kind: pk, key: pv } };
    if (safeVaultPath(n.manual)) entry.manual = n.manual;
    nodeMap.set(id, entry);
    candidateNodes.push(entry);
  }

  // Filter out dangling or cyclic node references.
  const validNodeIds = new Set();
  const resolvesToGroup = (node) => {
    const seen = new Set([node.id]);
    let cur = node;
    while (cur) {
      if (cur.parent.kind === 'group') return groupIds.has(cur.parent.key);
      const next = nodeMap.get(cur.parent.key);
      if (!next || seen.has(next.id)) return false;
      seen.add(next.id);
      cur = next;
    }
    return false;
  };
  const nodes = [];
  for (const n of candidateNodes) {
    if (resolvesToGroup(n)) {
      validNodeIds.add(n.id);
      nodes.push(n);
    }
  }

  const order = {};
  for (const [parentKey, list] of Object.entries(raw?.order || {})) {
    if (!Array.isArray(list)) continue;
    const validParent = (parentKey.startsWith('group:') && groupIds.has(parentKey.slice(6)))
      || (parentKey.startsWith('node:') && validNodeIds.has(parentKey.slice(5)));
    if (!validParent) continue;
    const keys = [...new Set(list.filter(k => typeof k === 'string' && k.startsWith('node:') && validNodeIds.has(k.slice(5))))];
    if (keys.length) order[parentKey] = keys;
  }

  const collapsed = [...new Set(
    (Array.isArray(raw?.collapsed) ? raw.collapsed : []).filter(k =>
      typeof k === 'string' && (
        (k.startsWith('group:') && groupIds.has(k.slice(6))) ||
        (k.startsWith('node:') && validNodeIds.has(k.slice(5)))
      )
    )
  )];

  return { about: MAP_ABOUT, root, groups, nodes, order, collapsed };
}

function manualTemplate(title, date = todayISO()) {
  const safeTitle = String(title || '未命名资源').replace(/\r?\n/g, ' ').trim() || '未命名资源';
  return [
    '---',
    'type: manual',
    'status: active',
    `resource: ${JSON.stringify(safeTitle)}`,
    `created: ${date}`,
    `updated: ${date}`,
    '---',
    '',
    `# ${safeTitle}`,
    '',
    '## 是什么 / 当前状态',
    '',
    '- 用途：',
    '- 位置 / 状态：',
    '',
    '## 怎么调用 / 入口',
    '',
    '- 连接或打开方式：（不在此处存密钥或明文 token）',
    '',
    '## 能力边界与配额',
    '',
    '- ',
    '',
    '## 已知坑与规范',
    '',
    '- ',
    '',
    '## 关联项目',
    '',
    '- ',
    ''
  ].join('\n');
}

function manualSortRank(path) {
  for (let i = 0; i < PRIORITY_PREFIXES.length; i++) {
    if (path.startsWith(PRIORITY_PREFIXES[i])) return i;
  }
  return PRIORITY_PREFIXES.length;
}

class ResourceData {
  constructor(app) {
    this.app = app;
    this.mapPath = RESOURCE_MAP_PATH;
    this.manualDir = RESOURCE_MANUAL_DIR;
  }

  async ensureFolder(folderPath) {
    const vault = this.app.vault;
    let cur = '';
    for (const segment of String(folderPath || '').split('/').filter(Boolean)) {
      cur += (cur ? '/' : '') + segment;
      const existing = vault.getAbstractFileByPath(cur);
      if (!existing) {
        try { await vault.createFolder(cur); }
        catch (err) {
          if (!vault.getAbstractFileByPath(cur)) throw err;
        }
      } else if ('extension' in existing) {
        throw new Error('目录被同名文件占用：' + cur);
      }
    }
  }

  async load() {
    this.hasCollapsed = false;
    const vault = this.app.vault;
    const file = vault.getAbstractFileByPath(this.mapPath);
    let raw = null;
    if (file && 'extension' in file) {
      raw = await vault.read(file);
    } else if (vault.adapter?.exists && await vault.adapter.exists(this.mapPath)) {
      raw = await vault.adapter.read(this.mapPath);
    } else {
      this.loadError = `找不到资源导图文件（${this.mapPath}），已拒绝默认为空。`;
      throw new Error(this.loadError);
    }
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      this.loadError = `资源导图文件 JSON 格式损坏（${this.mapPath}）：${err.message}`;
      throw new Error(this.loadError);
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      this.loadError = `资源导图文件内容无效（${this.mapPath}）。`;
      throw new Error(this.loadError);
    }
    this.loadError = null;
    this.hasCollapsed = Array.isArray(parsed.collapsed);
    return cleanResourceMap(parsed);
  }

  async save(state, opts = {}) {
    if (this.loadError && !opts.force) {
      throw new Error(`资源导图上次读取失败（${this.loadError}），已拒绝写入。`);
    }
    const clean = cleanResourceMap(state);
    const payload = JSON.stringify(clean, null, 1) + '\n';
    await __safetyRef.safeWriteJson({
      app: this.app,
      storeId: 'resource-map',
      vaultPath: this.mapPath,
      payload,
      countFn: __safetyRef.countResourceNodes,
      force: Boolean(opts.force),
      notify: opts.notify,
      snapshotDir: opts.snapshotDir
    });
    this.loadError = null;
    this.hasCollapsed = true;
    return clean;
  }

  manualExists(path) {
    if (!safeVaultPath(path)) return false;
    const file = this.app.vault.getAbstractFileByPath(path);
    return !!(file && 'extension' in file);
  }

  candidateManuals() {
    const files = this.app.vault.getMarkdownFiles?.() || [];
    return files
      .filter(f => safeVaultPath(f.path))
      .map(f => ({
        path: f.path,
        name: f.basename || f.path.split('/').pop().replace(/\.md$/i, ''),
        dir: f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '',
        mtime: Number(f.stat?.mtime) || 0
      }))
      .sort((a, b) => manualSortRank(a.path) - manualSortRank(b.path) || b.mtime - a.mtime || a.path.localeCompare(b.path, 'zh-CN'));
  }

  async bindManual(node, manualPath, state) {
    if (!node || !state) throw new Error('节点或资源导图状态无效。');
    if (!safeVaultPath(manualPath)) throw new Error('手册路径无效或位于受保护目录。');
    if (!this.manualExists(manualPath)) throw new Error('未找到对应的手册文件：' + manualPath);
    const target = state.nodes.find(n => n.id === node.id);
    if (!target) throw new Error('未找到要绑定的资源节点。');
    target.manual = manualPath;
    await this.save(state);
    return target;
  }

  async unbindManual(node, state) {
    if (!node || !state) throw new Error('节点或资源导图状态无效。');
    const target = state.nodes.find(n => n.id === node.id);
    if (!target) throw new Error('未找到资源节点。');
    delete target.manual;
    await this.save(state);
    return target;
  }

  async createManual(node, state, { dir = this.manualDir, date = todayISO() } = {}) {
    if (!node || !state) throw new Error('节点或资源导图状态无效。');
    const target = state.nodes.find(n => n.id === node.id);
    if (!target) throw new Error('未找到资源节点。');
    await this.ensureFolder(dir);
    const base = sanitizeManualName(target.text);
    const vault = this.app.vault;
    const content = manualTemplate(target.text, date);
    let createdPath = null, createdFile = null;
    for (let i = 0; i < 64; i++) {
      const candidate = `${dir}/${base}${i ? '-' + (i + 1) : ''}.md`;
      if (!safeVaultPath(candidate)) throw new Error('无法生成安全的手册路径。');
      if (vault.getAbstractFileByPath(candidate)) continue;
      createdFile = await vault.create(candidate, content);
      createdPath = candidate;
      break;
    }
    if (!createdPath) throw new Error('手册文件名持续冲突，请重命名节点后重试。');
    target.manual = createdPath;
    await this.save(state);
    return { path: createdPath, file: createdFile };
  }
}

module.exports = {
  ResourceData,
  RESOURCE_MAP_PATH,
  RESOURCE_MANUAL_DIR,
  RESOURCE_PALETTE,
  DEFAULT_GROUPS,
  safeVaultPath,
  sanitizeManualName,
  cleanResourceMap,
  manualTemplate
};
