'use strict';

let _fs = null;
let _path = null;
let _os = null;
try {
  if (typeof require === 'function') {
    _fs = require('fs');
    _path = require('path');
    _os = require('os');
  }
} catch (_) {
  _fs = null;
  _path = null;
  _os = null;
}

const MAX_SNAPSHOTS = 200;
const NODE_DROP_MIN_RATIO = 0.5;
const DATA_DROP_MIN_RATIO = 0.4;
const DATA_MIN_GUARD_BYTES = 512;

function countTodoNodes(parsed) {
  if (Array.isArray(parsed)) return parsed.length;
  if (parsed && typeof parsed === 'object' && Array.isArray(parsed.nodes)) return parsed.nodes.length;
  return -1;
}

function countResourceNodes(parsed) {
  if (parsed && typeof parsed === 'object' && Array.isArray(parsed.nodes)) return parsed.nodes.length;
  return -1;
}

function countIdeaMapNodes(parsed) {
  if (parsed && typeof parsed === 'object' && Array.isArray(parsed.nodes)) return parsed.nodes.length;
  return -1;
}

function countIdeaKnowledgeNodes(parsed) {
  if (parsed && typeof parsed === 'object' && Array.isArray(parsed.nodes)) return parsed.nodes.length;
  return -1;
}

function countKGraphNodes(parsed) {
  if (parsed && typeof parsed === 'object' && Array.isArray(parsed.nodes)) return parsed.nodes.length;
  return -1;
}

function byteLength(str) {
  const s = String(str ?? '');
  if (typeof Buffer !== 'undefined' && typeof Buffer.byteLength === 'function') {
    return Buffer.byteLength(s, 'utf8');
  }
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(s).length;
  return s.length;
}

const STORE_CONFIGS = {
  'todo-map': {
    id: 'todo-map',
    label: '待办导图节点',
    vaultPath: '待办/导图节点.json',
    extDir: 'todo-map',
    kind: 'nodes',
    countFn: countTodoNodes
  },
  'resource-map': {
    id: 'resource-map',
    label: '资源导图',
    vaultPath: '4-Resources/手册/资源导图.json',
    extDir: 'resource-map',
    kind: 'nodes',
    countFn: countResourceNodes
  },
  'idea-map': {
    id: 'idea-map',
    label: '选题导图节点',
    vaultPath: 'Agent/3-协作/想法库/导图节点.json',
    extDir: 'idea-map',
    kind: 'nodes',
    countFn: countIdeaMapNodes
  },
  'idea-nodes': {
    id: 'idea-nodes',
    label: '选题知识节点',
    vaultPath: 'Agent/3-协作/想法库/知识节点.json',
    extDir: 'idea-graph',
    kind: 'nodes',
    countFn: countIdeaKnowledgeNodes
  },
  kgraph: {
    id: 'kgraph',
    label: '知识图谱',
    vaultPath: '知识库/图谱/graph.json',
    extDir: 'kgraph',
    kind: 'nodes',
    countFn: countKGraphNodes
  },
  'plugin-data': {
    id: 'plugin-data',
    label: '插件配置 (data.json)',
    vaultPath: null,
    extDir: 'plugin-data',
    kind: 'bytes',
    countFn: null
  }
};

function getSnapshotRoot(opts = {}) {
  if (opts && Object.prototype.hasOwnProperty.call(opts, 'snapshotDir')) return opts.snapshotDir;
  if (typeof globalThis !== 'undefined' && Object.prototype.hasOwnProperty.call(globalThis, '__drShiSafetySnapshotDir')) {
    return globalThis.__drShiSafetySnapshotDir;
  }
  if (!_fs || !_path || !_os) return null;
  try {
    if (typeof process !== 'undefined' && process.platform === 'win32') {
      const base = process.env.LOCALAPPDATA || _path.join(_os.homedir(), 'AppData', 'Local');
      return _path.join(base, 'DrShiBackups', 'dr-shi-life');
    }
    return _path.join(_os.homedir(), 'DrShiBackups', 'dr-shi-life');
  } catch (_) {
    return null;
  }
}

function getExternalBackupRoot(opts = {}) {
  if (opts && Object.prototype.hasOwnProperty.call(opts, 'externalDir')) return opts.externalDir;
  if (typeof globalThis !== 'undefined' && Object.prototype.hasOwnProperty.call(globalThis, '__drShiSafetyExternalDir')) {
    return globalThis.__drShiSafetyExternalDir;
  }
  if (!_fs || !_path || !_os) return null;
  try {
    return _path.join(_os.homedir(), 'DrShiBackups');
  } catch (_) {
    return null;
  }
}

function pad2(n) { return String(n).padStart(2, '0'); }
function pad3(n) { return String(n).padStart(3, '0'); }

function formatStamp(date = new Date()) {
  return `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}-${pad2(date.getHours())}${pad2(date.getMinutes())}${pad2(date.getSeconds())}-${pad3(date.getMilliseconds())}`;
}

function parseStampFromName(filename, fallbackMs = 0) {
  const m = String(filename || '').match(/^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})(?:-(\d{3}))?/);
  if (!m) {
    const dt = new Date(fallbackMs || 0);
    if (!Number.isFinite(dt.getTime()) || fallbackMs <= 0) return { ms: 0, display: filename || '' };
    return {
      ms: dt.getTime(),
      display: `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())} ${pad2(dt.getHours())}:${pad2(dt.getMinutes())}:${pad2(dt.getSeconds())}`
    };
  }
  const [, y, mo, d, h, mi, s, msStr] = m;
  const dt = new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s), Number(msStr || 0));
  return {
    ms: dt.getTime(),
    display: `${y}-${mo}-${d} ${h}:${mi}:${s}`
  };
}

function emitNotice(notify, message, timeout = 8000) {
  if (typeof notify === 'function') {
    try { notify(message, timeout); } catch (_) {}
    return;
  }
  if (typeof globalThis !== 'undefined' && typeof globalThis.Notice === 'function') {
    try { new globalThis.Notice(message, timeout); } catch (_) {}
  }
}

function writeSnapshot(storeId, rawText, opts = {}) {
  const root = getSnapshotRoot(opts);
  if (!root || !_fs || !_path || typeof rawText !== 'string' || !rawText.length) return null;
  const maxKeep = Math.max(1, Number(opts.maxKeep) || MAX_SNAPSHOTS);
  try {
    const dir = _path.join(root, storeId);
    _fs.mkdirSync(dir, { recursive: true });
    const existing = _fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort();
    if (existing.length) {
      const latestPath = _path.join(dir, existing[existing.length - 1]);
      try {
        if (_fs.readFileSync(latestPath, 'utf8') === rawText) return latestPath;
      } catch (_) {}
    }
    let stamp = formatStamp(opts.now instanceof Date ? opts.now : new Date());
    let dest = _path.join(dir, `${stamp}.json`);
    let suffix = 1;
    while (_fs.existsSync(dest)) {
      dest = _path.join(dir, `${stamp}-${suffix++}.json`);
    }
    const tmp = dest + '.tmp';
    _fs.writeFileSync(tmp, rawText, 'utf8');
    _fs.renameSync(tmp, dest);

    const after = _fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort();
    if (after.length > maxKeep) {
      for (const old of after.slice(0, after.length - maxKeep)) {
        try { _fs.unlinkSync(_path.join(dir, old)); } catch (_) {}
      }
    }
    return dest;
  } catch (err) {
    console.error('[dr-shi-life] 快照保存失败', storeId, err);
    return null;
  }
}

function resolveFullVaultPath(app, vaultPath) {
  if (!_fs || !_path || !vaultPath) return null;
  const adapter = app?.vault?.adapter;
  const base = typeof adapter?.basePath === 'string' && adapter.basePath ? adapter.basePath : null;
  if (!base) return null;
  const parts = String(vaultPath).replace(/\\/g, '/').split('/').filter(Boolean);
  if (parts.some(p => p === '..')) return null;
  return _path.join(base, ...parts);
}

function fsAtomicWrite(fullPath, payload) {
  _fs.mkdirSync(_path.dirname(fullPath), { recursive: true });
  const tmpPath = `${fullPath}.tmp.${Date.now()}.${Math.random().toString(16).slice(2, 6)}`;
  try {
    _fs.writeFileSync(tmpPath, payload, 'utf8');
    let lastErr = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        _fs.renameSync(tmpPath, fullPath);
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        if (!['EPERM', 'EBUSY', 'EACCES'].includes(err?.code)) break;
      }
    }
    if (lastErr) throw lastErr;
  } catch (err) {
    try { if (_fs.existsSync(tmpPath)) _fs.unlinkSync(tmpPath); } catch (_) {}
    throw err;
  }
}

async function readVaultText(app, vaultPath) {
  const fullPath = resolveFullVaultPath(app, vaultPath);
  if (fullPath) {
    if (!_fs.existsSync(fullPath)) return { exists: false, raw: null };
    return { exists: true, raw: _fs.readFileSync(fullPath, 'utf8') };
  }
  const adapter = app?.vault?.adapter;
  if (adapter?.exists && adapter?.read) {
    const exists = await adapter.exists(vaultPath);
    if (!exists) return { exists: false, raw: null };
    return { exists: true, raw: await adapter.read(vaultPath) };
  }
  const file = app?.vault?.getAbstractFileByPath?.(vaultPath);
  if (file && 'extension' in file && typeof app?.vault?.read === 'function') {
    return { exists: true, raw: await app.vault.read(file) };
  }
  return { exists: false, raw: null };
}

async function ensureParentFolder(app, vaultPath) {
  const dir = String(vaultPath || '').split('/').slice(0, -1).join('/');
  if (!dir || !app?.vault?.createFolder) return;
  let cur = '';
  for (const seg of dir.split('/').filter(Boolean)) {
    cur += (cur ? '/' : '') + seg;
    if (!app.vault.getAbstractFileByPath?.(cur)) {
      try { await app.vault.createFolder(cur); }
      catch (err) { if (!app.vault.getAbstractFileByPath?.(cur)) throw err; }
    }
  }
}

async function writeVaultAtomic(app, vaultPath, payload) {
  const fullPath = resolveFullVaultPath(app, vaultPath);
  if (fullPath) {
    fsAtomicWrite(fullPath, payload);
    return;
  }
  const adapter = app?.vault?.adapter;
  if (adapter?.write) {
    if (typeof adapter.rename === 'function') {
      const tmpVaultPath = `${vaultPath}.tmp.${Date.now()}.${Math.random().toString(16).slice(2, 6)}`;
      try {
        await adapter.write(tmpVaultPath, payload);
        try {
          await adapter.rename(tmpVaultPath, vaultPath);
          return;
        } catch (_) {
          // Some adapters refuse rename over an existing path; fall back to direct write + cleanup.
          await adapter.write(vaultPath, payload);
          try { await adapter.remove?.(tmpVaultPath); } catch (_) {}
          return;
        }
      } catch (err) {
        try { await adapter.remove?.(tmpVaultPath); } catch (_) {}
        throw err;
      }
    }
    await adapter.write(vaultPath, payload);
    return;
  }
  const vault = app?.vault;
  const existing = vault?.getAbstractFileByPath?.(vaultPath);
  if (existing && 'extension' in existing && typeof vault.modify === 'function') {
    await vault.modify(existing, payload);
    return;
  }
  await ensureParentFolder(app, vaultPath);
  if (typeof vault?.create === 'function') {
    await vault.create(vaultPath, payload);
    return;
  }
  throw new Error('无法写入文件：缺少可用的写入适配器。');
}

function makeSafetyError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

async function safeWriteJson({
  app,
  storeId,
  vaultPath,
  payload,
  countFn,
  force = false,
  minRatio = NODE_DROP_MIN_RATIO,
  notify,
  snapshotDir
}) {
  const cfg = STORE_CONFIGS[storeId] || { label: storeId, countFn };
  const counter = countFn || cfg.countFn;
  const label = cfg.label || storeId;

  let nextParsed;
  try {
    nextParsed = JSON.parse(payload);
  } catch (err) {
    throw makeSafetyError('SAFETY_INVALID_PAYLOAD', `【写保护拦截】${label} 序列化结果不是合法 JSON：${err.message}`);
  }
  const nextCount = typeof counter === 'function' ? counter(nextParsed) : 0;
  if (nextCount < 0) {
    throw makeSafetyError('SAFETY_INVALID_PAYLOAD', `【写保护拦截】${label} 节点结构无效，已拒绝保存。`);
  }

  let prev = { exists: false, raw: null };
  let prevReadErr = null;
  try {
    prev = await readVaultText(app, vaultPath);
  } catch (err) {
    prevReadErr = err;
  }

  let prevCount = 0;
  if (prevReadErr && !force) {
    const msg = `【写保护拦截】读取磁盘上的 ${label} 失败（${prevReadErr.message}），已拒绝覆盖写入。`;
    emitNotice(notify, msg);
    throw makeSafetyError('SAFETY_DISK_UNREADABLE', msg);
  }

  if (prev.exists) {
    let prevParsed = null;
    try {
      prevParsed = JSON.parse(prev.raw);
    } catch (err) {
      if (!force) {
        const msg = `【写保护拦截】磁盘上的 ${label} 当前无法解析（可能正在同步或损坏），已拒绝覆盖写入。`;
        emitNotice(notify, msg);
        throw makeSafetyError('SAFETY_DISK_CORRUPT', msg);
      }
    }
    if (prevParsed !== null && typeof counter === 'function') {
      prevCount = counter(prevParsed);
      if (prevCount < 0 && !force) {
        const msg = `【写保护拦截】磁盘上的 ${label} 结构异常，已拒绝覆盖写入。`;
        emitNotice(notify, msg);
        throw makeSafetyError('SAFETY_DISK_CORRUPT', msg);
      }
    }
  }

  if (!force && prev.exists && prevCount > 0) {
    if (nextCount === 0 || nextCount < prevCount * minRatio) {
      const msg = `【写保护拦截】${label} 节点数将从 ${prevCount} 骤降至 ${nextCount}（低于 ${Math.round(minRatio * 100)}% 或归零），已拒绝写入。`;
      emitNotice(notify, msg);
      throw makeSafetyError('SAFETY_GATE_REJECTED', msg);
    }
  }

  const snapOpts = snapshotDir !== undefined ? { snapshotDir } : {};
  const canAutoSnapshot = snapshotDir !== undefined || Boolean(resolveFullVaultPath(app, vaultPath));
  let snapshotPath = null;
  if (canAutoSnapshot && prev.exists && typeof prev.raw === 'string' && prev.raw.length > 0) {
    snapshotPath = writeSnapshot(storeId, prev.raw, snapOpts);
  }

  await writeVaultAtomic(app, vaultPath, payload);

  // Read-back verification
  let verifyOk = false;
  let verifyCount = -1;
  try {
    const after = await readVaultText(app, vaultPath);
    if (after.exists && typeof after.raw === 'string') {
      const afterParsed = JSON.parse(after.raw);
      verifyCount = typeof counter === 'function' ? counter(afterParsed) : nextCount;
      verifyOk = verifyCount === nextCount;
    }
  } catch (_) {
    verifyOk = false;
  }

  if (!verifyOk) {
    if (prev.exists && typeof prev.raw === 'string') {
      try { await writeVaultAtomic(app, vaultPath, prev.raw); } catch (_) {}
    }
    const msg = `【回读校验失败】${label} 写入后校验不一致（期望 ${nextCount} 节点，读回 ${verifyCount}），已还原旧内容。`;
    emitNotice(notify, msg);
    throw makeSafetyError('SAFETY_VERIFY_FAILED', msg);
  }

  return { prevCount, nextCount, snapshotPath };
}

async function safeSavePluginData({
  plugin,
  data,
  force = false,
  minRatio = DATA_DROP_MIN_RATIO,
  notify,
  snapshotDir,
  rawSave
}) {
  const app = plugin?.app;
  const pluginDir = plugin?.manifest?.dir || ((app?.vault?.configDir || '.obsidian') + '/plugins/dr-shi-life');
  const dataPath = `${pluginDir}/data.json`;
  const payload = JSON.stringify(data ?? {}, null, 2);
  const nextBytes = byteLength(payload);

  let prev = { exists: false, raw: null };
  try {
    prev = await readVaultText(app, dataPath);
  } catch (_) {
    prev = { exists: false, raw: null };
  }

  const prevBytes = prev.exists && typeof prev.raw === 'string' ? byteLength(prev.raw) : 0;
  if (!force && prev.exists && prevBytes > DATA_MIN_GUARD_BYTES && nextBytes < prevBytes * minRatio) {
    const msg = `【写保护拦截】插件配置 data.json 体积将从 ${prevBytes} B 骤降至 ${nextBytes} B（低于 ${Math.round(minRatio * 100)}%），已拒绝写入。`;
    emitNotice(notify, msg);
    throw makeSafetyError('SAFETY_DATA_GATE_REJECTED', msg);
  }

  const snapOpts = snapshotDir !== undefined ? { snapshotDir } : {};
  const canAutoSnapshot = snapshotDir !== undefined || Boolean(resolveFullVaultPath(app, dataPath));
  let snapshotPath = null;
  if (canAutoSnapshot && prev.exists && typeof prev.raw === 'string' && prev.raw.length > 0) {
    snapshotPath = writeSnapshot('plugin-data', prev.raw, snapOpts);
  }

  const fullPath = resolveFullVaultPath(app, dataPath);
  if (fullPath) {
    fsAtomicWrite(fullPath, payload);
  } else if (typeof rawSave === 'function') {
    await rawSave(data);
  } else if (app?.vault?.adapter?.write) {
    await writeVaultAtomic(app, dataPath, payload);
  } else {
    throw new Error('无法保存插件配置：缺少 saveData。');
  }

  // Read-back verification when file path is readable
  if (fullPath || app?.vault?.adapter?.exists) {
    let ok = false;
    try {
      const after = await readVaultText(app, dataPath);
      if (after.exists && typeof after.raw === 'string') {
        const parsed = JSON.parse(after.raw);
        ok = Boolean(parsed && typeof parsed === 'object' && !Array.isArray(parsed));
      }
    } catch (_) {
      ok = false;
    }
    if (!ok) {
      if (prev.exists && typeof prev.raw === 'string') {
        try { await writeVaultAtomic(app, dataPath, prev.raw); } catch (_) {}
      }
      const msg = '【回读校验失败】插件配置 data.json 写入后校验失败，已还原旧内容。';
      emitNotice(notify, msg);
      throw makeSafetyError('SAFETY_VERIFY_FAILED', msg);
    }
  }

  return { prevBytes, nextBytes, snapshotPath };
}

const CONFLICT_PATTERNS = [
  { storeId: 'todo-map', label: '待办导图', dir: '待办', regex: /^导图节点(?:\s+\d+|\s*\(\d+\)|\s*[-_]?conflict.*)\.json$/i },
  { storeId: 'resource-map', label: '资源导图', dir: '4-Resources/手册', regex: /^资源导图(?:\s+\d+|\s*\(\d+\)|\s*[-_]?conflict.*)\.json$/i },
  { storeId: 'idea-map', label: '选题导图', dir: 'Agent/3-协作/想法库', regex: /^导图节点(?:\s+\d+|\s*\(\d+\)|\s*[-_]?conflict.*)\.json$/i },
  { storeId: 'idea-nodes', label: '选题知识节点', dir: 'Agent/3-协作/想法库', regex: /^知识节点(?:\s+\d+|\s*\(\d+\)|\s*[-_]?conflict.*)\.json$/i },
  { storeId: 'kgraph', label: '知识图谱', dir: '知识库/图谱', regex: /^graph(?:\s+\d+|\s*\(\d+\)|\s*[-_]?conflict.*)\.json$/i }
];

async function listDirFilenames(app, dirPath) {
  const full = resolveFullVaultPath(app, dirPath);
  if (full) {
    try {
      if (!_fs.existsSync(full)) return [];
      return _fs.readdirSync(full);
    } catch (_) {
      return [];
    }
  }
  const adapter = app?.vault?.adapter;
  if (typeof adapter?.list === 'function') {
    try {
      const res = await adapter.list(dirPath);
      return (res?.files || []).map(p => String(p).split('/').pop());
    } catch (_) {
      return [];
    }
  }
  return [];
}

async function detectConflictCopies(app, { pluginDir } = {}) {
  const specs = [...CONFLICT_PATTERNS];
  const pDir = pluginDir || ((app?.vault?.configDir || '.obsidian') + '/plugins/dr-shi-life');
  specs.push({
    storeId: 'plugin-data',
    label: '插件配置',
    dir: pDir,
    regex: /^data(?:\s+\d+|\s*\(\d+\)|\s*[-_]?conflict.*)\.json$/i
  });

  const dirCache = new Map();
  const findings = [];
  for (const spec of specs) {
    if (!dirCache.has(spec.dir)) dirCache.set(spec.dir, await listDirFilenames(app, spec.dir));
    const files = (dirCache.get(spec.dir) || []).filter(name => spec.regex.test(name)).sort();
    if (files.length) {
      findings.push({
        storeId: spec.storeId,
        label: spec.label,
        dir: spec.dir,
        files: files.map(name => `${spec.dir}/${name}`),
        names: files
      });
    }
  }
  return findings;
}

async function warnConflictCopies(app, { pluginDir, notify, seenSet } = {}) {
  const findings = await detectConflictCopies(app, { pluginDir });
  if (!findings.length) return [];
  const unseen = [];
  for (const item of findings) {
    const key = `${item.storeId}:${item.names.length}:${item.names[item.names.length - 1]}`;
    if (seenSet?.has?.(key)) continue;
    seenSet?.add?.(key);
    unseen.push(item);
  }
  if (!unseen.length) return findings;
  const summary = unseen
    .map(item => `${item.label}（${item.names.length} 份，如 ${item.names[0]}）`)
    .join('、');
  emitNotice(notify, `检测到同步冲突副本：${summary}。请留意 iCloud 同步状态，必要时可用命令「从快照恢复导图节点」。`, 10000);
  return findings;
}

function listSnapshots(storeId, opts = {}) {
  const cfg = STORE_CONFIGS[storeId];
  if (!cfg || !_fs || !_path) return [];
  const limit = Math.max(1, Number(opts.limit) || 20);
  const dirs = [];
  const snapRoot = getSnapshotRoot(opts);
  if (snapRoot) dirs.push({ dir: _path.join(snapRoot, storeId), source: '插件快照' });
  const extRoot = getExternalBackupRoot(opts);
  if (extRoot && cfg.extDir) dirs.push({ dir: _path.join(extRoot, cfg.extDir), source: '定时备份' });

  const items = [];
  const seenPaths = new Set();
  for (const { dir, source } of dirs) {
    if (!dir || !_fs.existsSync(dir)) continue;
    let names = [];
    try { names = _fs.readdirSync(dir).filter(f => f.endsWith('.json')); } catch (_) { continue; }
    for (const filename of names) {
      const filePath = _path.join(dir, filename);
      if (seenPaths.has(filePath)) continue;
      seenPaths.add(filePath);
      let stat = null;
      try { stat = _fs.statSync(filePath); } catch (_) { continue; }
      const { ms, display } = parseStampFromName(filename, stat.mtimeMs);
      let count = null;
      let valid = true;
      try {
        const raw = _fs.readFileSync(filePath, 'utf8');
        const parsed = JSON.parse(raw);
        if (cfg.kind === 'nodes' && typeof cfg.countFn === 'function') {
          count = cfg.countFn(parsed);
          if (count < 0) valid = false;
        } else {
          count = Math.max(1, Math.round(byteLength(raw) / 1024));
        }
      } catch (_) {
        valid = false;
      }
      if (!valid) continue;
      items.push({
        storeId,
        filePath,
        filename,
        timestamp: ms,
        displayTime: display,
        count,
        unit: cfg.kind === 'bytes' ? 'KB' : '节点',
        bytes: stat.size,
        source
      });
    }
  }
  items.sort((a, b) => b.timestamp - a.timestamp || b.filename.localeCompare(a.filename));
  return items.slice(0, limit);
}

async function restoreSnapshot({ app, plugin, storeId, filePath, notify, snapshotDir }) {
  const cfg = STORE_CONFIGS[storeId];
  if (!cfg) throw new Error('未知的数据源：' + storeId);
  if (!_fs || !filePath || !_fs.existsSync(filePath)) throw new Error('找不到指定的快照文件。');
  const raw = _fs.readFileSync(filePath, 'utf8');
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error('快照文件 JSON 损坏，无法恢复：' + err.message);
  }
  if (storeId === 'plugin-data') {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('插件配置快照格式无效。');
    }
    await safeSavePluginData({
      plugin,
      data: parsed,
      force: true,
      notify,
      snapshotDir,
      rawSave: plugin?._rawSaveData ? d => plugin._rawSaveData(d) : undefined
    });
    if (plugin) plugin.settings = Object.assign({}, plugin.settings, parsed);
    emitNotice(notify, `已从快照恢复 ${cfg.label}，建议重载界面确认。`);
    return { storeId, count: Math.max(1, Math.round(byteLength(raw) / 1024)), unit: 'KB' };
  }

  const count = typeof cfg.countFn === 'function' ? cfg.countFn(parsed) : 0;
  if (count < 0) throw new Error('快照内容结构异常，无法恢复。');
  await safeWriteJson({
    app,
    storeId,
    vaultPath: cfg.vaultPath,
    payload: raw,
    countFn: cfg.countFn,
    force: true,
    notify,
    snapshotDir
  });
  emitNotice(notify, `已恢复 ${cfg.label}（${count} 个节点）。`);
  return { storeId, count, unit: '节点' };
}

module.exports = {
  MAX_SNAPSHOTS,
  NODE_DROP_MIN_RATIO,
  DATA_DROP_MIN_RATIO,
  DATA_MIN_GUARD_BYTES,
  STORE_CONFIGS,
  countTodoNodes,
  countResourceNodes,
  countIdeaMapNodes,
  countIdeaKnowledgeNodes,
  countKGraphNodes,
  getSnapshotRoot,
  getExternalBackupRoot,
  writeSnapshot,
  safeWriteJson,
  safeSavePluginData,
  detectConflictCopies,
  warnConflictCopies,
  listSnapshots,
  restoreSnapshot
};
