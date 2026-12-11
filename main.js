'use strict';
const __safety = (() => { const module = {exports:{}};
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

return module.exports; })();
const __lifeData = (() => { const module = {exports:{}};
'use strict';

const SOURCES = {
  journal: ['日志'], blog: ['core/Blogs', 'Blogs'], experience: ['4-Resources/经验贴'],
  handbook: ['4-Resources/手册', '2-Areas/技术栈', '2-Areas/设备与算力'], reading: ['读书笔记'], courses: ['课程', '2-Areas/学业/课程'],
  blux: ['2026-01-12 Blux Inc', '1-Projects/2026-01-12 Blux Inc']
};
const NOTE_KINDS = {
  blog: { directory: 'core/Blogs', template: 'Blog模板' },
  experience: { directory: '4-Resources/经验贴', template: '经验帖模板' },
  handbook: { directory: '4-Resources/手册', template: '手册模板' },
  reading: { directory: '读书笔记', template: '读书笔记模板' },
  blux: { directory: '1-Projects/2026-01-12 Blux Inc', template: 'Blux工作文档模板' }
};
const HOMES = new Set(['日记主页', 'Blog主页', '经验主页', '经验贴主页', '经验帖主页', '手册主页', '课程主页']);
const ENTRY_ROOTS = { scratch: '0-Inbox/随手记', maxim: '4-Resources/箴言' };

function validTimestamp(value) {
  if (typeof value !== 'string') return null;
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/);
  if (!m) return null;
  const [, year, month, day, hour, minute, second, , zone] = m;
  const days = new Date(Date.UTC(+year, +month, 0)).getUTCDate();
  if (+month < 1 || +month > 12 || +day < 1 || +day > days || +hour > 23 || +minute > 59 || +second > 59) return null;
  if (zone !== 'Z' && (+zone.slice(1, 3) > 23 || +zone.slice(4) > 59)) return null;
  return Number.isFinite(Date.parse(value)) ? value : null;
}

function entryRoot(kind) {
  if (!Object.prototype.hasOwnProperty.call(ENTRY_ROOTS, kind)) throw new Error('不支持此短条类型。');
  return ENTRY_ROOTS[kind];
}

function entryKind(path) {
  if (typeof path !== 'string' || /[\\\x00-\x1f]/.test(path)) return null;
  for (const [kind, root] of Object.entries(ENTRY_ROOTS)) {
    if (!path.startsWith(root + '/')) continue;
    const name = path.slice(root.length + 1);
    if (!name.includes('/') && !name.startsWith('.') && /\.md$/i.test(name) && !/^readme\.md$/i.test(name)) return kind;
  }
  return null;
}

function entryBody(body) {
  if (typeof body !== 'string' || !body.trim() || body.includes('\0')) throw new Error('正文不能为空，且不能包含 NUL 字符。');
  return body;
}

// The body starts immediately after the closing frontmatter line ending.
// No whitespace is trimmed: leading blank lines and Markdown hard breaks are content.
function entryParts(raw) {
  const rows = linesOf(raw);
  if (rows[0]?.raw.replace(/^\uFEFF/, '') !== '---') return { rows: [], body: raw, end: 0 };
  const close = rows.findIndex((row, index) => index > 0 && /^(---|\.\.\.)\s*$/.test(row.raw));
  if (close < 0) return { rows: [], body: raw, end: 0 };
  return { rows: rows.slice(1, close), body: raw.slice(rows[close].end), end: rows[close].end, close: rows[close] };
}

function timestampField(rows, key) {
  const values = rows.filter(row => row.raw.startsWith(key + ':'));
  if (values.length !== 1) return null;
  const value = values[0].raw.slice(key.length + 1).trim();
  const scalar = value.match(/^(?:"([^"]*)"|'([^']*)'|([^\s#]+))(?:\s+#.*)?\s*$/);
  return scalar ? validTimestamp(scalar[1] ?? scalar[2] ?? scalar[3]) : null;
}

function parseEntry(path, raw) {
  if (!entryKind(path) || typeof raw !== 'string') throw new Error('短条路径或内容无效。');
  const parts = entryParts(raw);
  const created = timestampField(parts.rows, 'created');
  const updated = timestampField(parts.rows, 'updated');
  return { path, body: parts.body, created, updated, raw, ...(!created || !updated ? { invalidTimestamp: true } : {}) };
}

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function plainTitle(value) {
  return String(value ?? '')
    .replace(/!?\[\[([^\]]+)\]\]/g, (_, target) => {
      const separator = target.indexOf('|');
      return separator >= 0 ? target.slice(separator + 1) : target.split('/').pop().replace(/\.md(?=#|$)/i, '');
    })
    .replace(/!?\[([^\]]+)\]\((?:[^()\s]|\([^()]*\))*(?:\s+"[^"]*")?\)/g, '$1')
    .trim();
}

// Keep exact offsets and line endings so every edit leaves unrelated bytes intact.
function linesOf(content) {
  const rows = [];
  const pattern = /([^\r\n]*)(\r\n|\n|\r|$)/g;
  let match;
  while ((match = pattern.exec(content)) && match[0]) {
    rows.push({ raw: match[1], eol: match[2], start: match.index, end: pattern.lastIndex });
  }
  return rows;
}

function visibleRows(content) {
  const rows = linesOf(content);
  let frontmatter = rows[0]?.raw.replace(/^\uFEFF/, '') === '---';
  let fence = null;
  let comment = false;
  return rows.map((row, index) => {
    let visible = true;
    if (frontmatter) {
      visible = false;
      if (index > 0 && /^(---|\.\.\.)\s*$/.test(row.raw)) frontmatter = false;
    } else if (fence) {
      visible = false;
      const closing = row.raw.match(/^ {0,3}(`{3,}|~{3,})\s*$/);
      if (closing && closing[1][0] === fence[0] && closing[1].length >= fence.length) fence = null;
    } else if (comment) {
      visible = false;
      if (row.raw.includes(comment)) comment = false;
    } else {
      const opening = row.raw.match(/^ {0,3}(`{3,}|~{3,})/);
      if (opening) { fence = opening[1]; visible = false; }
      else {
        for (const [start, end] of [['%%', '%%'], ['<!--', '-->']]) {
          const at = row.raw.indexOf(start);
          if (at >= 0) {
            if (row.raw.indexOf(end, at + start.length) < 0) comment = end;
            // A checkbox before an inline comment is still a real task.
            if (!row.raw.slice(0, at).trim()) visible = false;
            break;
          }
        }
      }
    }
    return { ...row, line: index, visible };
  });
}

function singleLine(value, label) {
  if (typeof value !== 'string' || /[\r\n\u2028\u2029\x00]/.test(value) || !value.trim()) throw new Error(`${label}必须是非空单行文本。`);
  return value.trim();
}

function safePath(path) {
  return !path.split('/').some(part => part.startsWith('.') || /^(密钥|凭据|secrets?|credentials?|attachments|附件)$/i.test(part));
}

function isHome(name) {
  return HOMES.has(name) || /^(readme|index|home)$/i.test(name) || /(?:主页|导航|索引)$/.test(name);
}

function isReadingFile(path, name) {
  if (path.includes('书单')) return false;
  const excluded = ['Agent', 'Obsidian', '日志', '0-Inbox/随手记', '0-Inbox/信息收集', '4-Resources/箴言', 'a', 'Excalidraw'];
  if (excluded.some(root => path.startsWith(root + '/'))) return false;
  return SOURCES.reading.some(root => path.startsWith(root + '/')) || /《[^《》\r\n]+》/.test(name);
}

function isTechnicalHandbook(path, name) {
  // Legacy standalone notes only; dates and nested experience notes retain their categories.
  if (!/^(?:4-Resources\/)?[^/]+\.md$/i.test(path)) return false;
  return /^(?:Python|Conda|MacBook Air)(?![A-Za-z0-9_])/i.test(name);
}

function datedJournal(name, cutoff) {
  const match = name.match(/^(\d{4}-\d{2}-\d{2})(?!\d)/);
  if (!match || match[1] > cutoff) return false;
  const date = new Date(`${match[1]}T12:00:00`);
  return Number.isFinite(date.getTime()) && date.getFullYear() === +match[1].slice(0, 4) && date.getMonth() + 1 === +match[1].slice(5, 7) && date.getDate() === +match[1].slice(8, 10);
}

function prepareNote(template, title, kind) {
  const eol = template.match(/\r\n|\n|\r/)?.[0] || '\n';
  let body = template.replace(/^\uFEFF/, '');
  let oldFields = '';
  const front = body.match(/^---(?:\r\n|\n|\r)([\s\S]*?)(?:\r\n|\n|\r)(?:---|\.\.\.)(?:(?:\r\n|\n|\r)|$)/);
  if (front) {
    oldFields = front[1].split(/\r\n|\n|\r/).filter(line => !/^(type|status|created|updated)\s*:/.test(line)).join(eol);
    body = body.slice(front[0].length);
  }
  const h1 = visibleRows(body).find(row => row.visible && /^ {0,3}#\s+/.test(row.raw));
  body = h1 ? body.slice(0, h1.start) + `# ${title}` + body.slice(h1.start + h1.raw.length) : `# ${title}${eol}${eol}${body}`;
  const date = today();
  return `---${eol}type: ${kind}${eol}status: draft${eol}created: ${date}${eol}updated: ${date}${eol}${oldFields ? oldFields + eol : ''}---${eol}${body.startsWith(eol) ? '' : eol}${body}`;
}

class LifeData {
  constructor(app) { this.app = app; }

  async snapshot() {
    const collections = Object.fromEntries(Object.keys(SOURCES).map(key => [key, []]));
    const cutoff = today();
    for (const file of this.app.vault.getMarkdownFiles()) {
      if (!safePath(file.path)) continue;
      const name = file.basename ?? file.path.split('/').pop().replace(/\.md$/i, '');
      if (isHome(name)) continue;
      const reading = isReadingFile(file.path, name);
      for (const [kind, roots] of Object.entries(SOURCES)) {
        if (reading && ['blog', 'experience', 'handbook'].includes(kind)) continue;
        if (kind === 'reading') { if (!reading) continue; }
        else if (!roots.some(root => file.path.startsWith(root + '/')) && !(kind === 'courses' && file.path === 'M&L.md') && !(kind === 'handbook' && isTechnicalHandbook(file.path, name))) continue;
        if (kind === 'journal' && !datedJournal(name, cutoff)) continue;
        collections[kind].push({ path: file.path, name, mtime: Number(file.stat?.mtime) || 0 });
      }
    }
    for (const [kind, files] of Object.entries(collections)) {
      files.sort(kind === 'journal' ? (a, b) => b.name.slice(0, 10).localeCompare(a.name.slice(0, 10)) || b.mtime - a.mtime || a.path.localeCompare(b.path) : (a, b) => b.mtime - a.mtime || a.path.localeCompare(b.path));
    }
    const counts = Object.fromEntries(Object.entries(collections).map(([key, files]) => [key, files.length]));
    return { collections, counts };
  }

  async listEntries(kind, { onscan } = {}) {
    entryRoot(kind);
    const vault = this.app.vault;
    const files = vault.getMarkdownFiles().filter(file => entryKind(file.path) === kind);
    const result = [];
    const started = Date.now();
    let done = 0;
    const progress = () => {
      if (typeof onscan === 'function') onscan({ done, total: files.length, elapsedMs: Date.now() - started, percent: files.length ? Math.round(done / files.length * 100) : 100 });
    };
    progress();
    const timer = typeof onscan === 'function' ? setInterval(progress, 1000) : null;
    try {
      for (let offset = 0; offset < files.length; offset += 8) {
        const entries = await Promise.all(files.slice(offset, offset + 8).map(async file => {
          const raw = await vault.read(file);
          done++;
          return parseEntry(file.path, raw);
        }));
        result.push(...entries);
        progress();
      }
    } finally { if (timer !== null) clearInterval(timer); }
    result.sort((a, b) => Number(!!a.invalidTimestamp) - Number(!!b.invalidTimestamp) || (!a.invalidTimestamp && !b.invalidTimestamp ? Date.parse(b.created) - Date.parse(a.created) : 0) || a.path.localeCompare(b.path));
    return result;
  }

  async ensureEntryFolder(root) {
    const vault = this.app.vault;
    let path = '';
    for (const part of root.split('/')) {
      path += (path ? '/' : '') + part;
      let folder = vault.getAbstractFileByPath(path);
      if (!folder) {
        try { await vault.createFolder(path); }
        catch (error) {
          folder = vault.getAbstractFileByPath(path);
          if (!folder || !Array.isArray(folder.children)) throw error;
        }
        folder = vault.getAbstractFileByPath(path);
      }
      if (!folder || !Array.isArray(folder.children)) throw new Error(`短条目录被同名文件占用：${path}`);
    }
  }

  async createEntry(kind, body) {
    const root = entryRoot(kind);
    entryBody(body);
    await this.ensureEntryFolder(root);
    const timestamp = new Date().toISOString();
    const stem = timestamp.replace(/[:.]/g, '-');
    const raw = `---\ntype: ${kind}\nstatus: active\ncreated: ${timestamp}\nupdated: ${timestamp}\n---\n${body}`;
    const vault = this.app.vault;
    for (let attempt = 0; attempt < 32; attempt++) {
      const suffix = attempt ? `-${Math.random().toString(36).slice(2, 10)}-${attempt}` : '';
      const path = `${root}/${stem}${suffix}.md`;
      if (vault.getAbstractFileByPath(path)) continue;
      try { await vault.create(path, raw); return parseEntry(path, raw); }
      catch (error) { if (!vault.getAbstractFileByPath(path)) throw error; }
    }
    throw new Error('创建短条时持续遇到文件名冲突，请重试。');
  }

  async updateEntry(entry, newBody) {
    const kind = entryKind(entry?.path);
    if (!kind || typeof entry.raw !== 'string') throw new Error('短条路径无效，不能修改指定目录之外的文件。');
    entryBody(newBody);
    const vault = this.app.vault;
    const file = vault.getAbstractFileByPath(entry.path);
    if (!file || file.extension !== 'md') throw new Error('短条已不存在，请刷新后重试。');
    const raw = await vault.process(file, current => {
      if (current !== entry.raw) throw new Error('短条已被修改，请刷新后重试，避免覆盖其他修改。');
      const parts = entryParts(current);
      const timestamp = new Date().toISOString();
      if (!parts.end) return `---\ntype: ${kind}\nstatus: active\nupdated: ${timestamp}\n---\n${newBody}`;
      const eol = current.match(/\r\n|\n|\r/)?.[0] || '\n';
      let header = current.slice(0, parts.close.start);
      // Replace the entire updated YAML node, including any old block value.
      // Every other frontmatter byte, especially created, stays intact.
      const rows = parts.rows;
      for (let index = rows.length - 1; index >= 0; index--) {
        if (!/^updated\s*:/.test(rows[index].raw)) continue;
        let end = index + 1;
        while (end < rows.length && (/^[ \t]/.test(rows[end].raw) || !rows[end].raw.trim())) end++;
        const stop = end < rows.length ? rows[end].start : parts.close.start;
        header = header.slice(0, rows[index].start) + header.slice(stop);
      }
      return header + `updated: ${timestamp}${eol}` + parts.close.raw + eol + newBody;
    });
    return parseEntry(entry.path, raw);
  }

  async deleteScratch(entry) {
    if (entryKind(entry?.path) !== 'scratch' || typeof entry.raw !== 'string') throw new Error('只能删除随手记目录中的记录。');
    const vault = this.app.vault, file = vault.getAbstractFileByPath(entry.path);
    if (!file || file.extension !== 'md') throw new Error('随手记已不存在，请刷新后重试。');
    const mtime = file.stat?.mtime, size = file.stat?.size;
    const current = await vault.read(file);
    if (current !== entry.raw || file.path !== entry.path || vault.getAbstractFileByPath(entry.path) !== file || file.stat?.mtime !== mtime || file.stat?.size !== size)
      throw new Error('随手记已被修改或移动，请重新打开核对后再删除。');
    await vault.trash(file, false);
  }

  async createNote(kind, title) {
    if (!Object.prototype.hasOwnProperty.call(NOTE_KINDS, kind)) throw new Error('不支持此笔记类型。');
    const clean = singleLine(title, '标题');
    if (/[<>:"/\\|?*\x00-\x1f]/.test(clean) || /[. ]$/.test(clean) || /^\.{1,2}$/.test(clean) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(clean)) throw new Error('标题含有非法文件名字符或保留名称。');
    const { directory, template } = NOTE_KINDS[kind];
    const stem = clean.replace(/\.md$/i, '');
    if (!stem) throw new Error('笔记标题不能为空。');
    const path = `${directory}/${stem}.md`;
    const vault = this.app.vault;
    if (vault.getAbstractFileByPath(path) || vault.getMarkdownFiles().some(file => file.path.toLowerCase() === path.toLowerCase())) throw new Error('同名笔记已存在，请换一个标题。');
    const folder = vault.getAbstractFileByPath(directory);
    if (!folder || !Array.isArray(folder.children)) throw new Error(`目标目录不存在：${directory}`);
    const source = vault.getAbstractFileByPath(`Obsidian/模板/${template}.md`);
    if (!source || source.extension !== 'md') throw new Error(`找不到模板：${template}`);
    const content = prepareNote(await vault.read(source), stem, kind);
    // create must reject a simultaneous creator; never fall back to modify.
    return vault.create(path, content);
  }
}

module.exports = { LifeData, plainTitle, parseEntry };

return module.exports; })();
const __todoData = (() => { const module = {exports:{}};
'use strict';

const __safetyRef = typeof __safety !== 'undefined' ? __safety : require('./safety.js');

// 待办卡片：每条待办是 待办/<分类>/<标题>.md 一个独立笔记；产出放 Agent/2-Agent生成/<分类>/<标题>/。
const ROOT = '待办';
const OUTPUT_ROOT = 'Agent/2-Agent生成';
const NOTES_PATH = ROOT + '/导图节点.json';
const EXCALIDRAW_ROOT = 'Excalidraw';
const EXCALIDRAW_TODO_ROOT = EXCALIDRAW_ROOT + '/待办';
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
// SnC 轮转库的卡片：放在 SnC/待办/<分类>/，frontmatter 的 category 写裸分类名（SnC 自己的 Bases 表按它筛选），
// output 相对 SnC 根目录（产出/…）。在看板里显示为分类「SnC/<分类>」。
const SNC_PREFIX = 'SnC/', SNC_ROOT = 'SnC/待办', SNC_OUTPUT = 'SnC/产出';
const BLUX_PREFIX = 'bluxob:', BLUX_CAT_PREFIX = 'BluxOb/', BLUX_MAX_BYTES = 512 * 1024;
const ROOTS = [ROOT, SNC_ROOT];
function rootOf(path) { return String(path || '').startsWith(SNC_ROOT + '/') ? SNC_ROOT : ROOT; }
function isSncCategory(category) { return String(category || '').startsWith(SNC_PREFIX); }
function isBluxCategory(category) { return String(category || '').startsWith(BLUX_CAT_PREFIX); }
function bluxRelative(path) {
  if (typeof path !== 'string' || !path.startsWith(BLUX_PREFIX)) return null;
  const rel = path.slice(BLUX_PREFIX.length);
  if (!rel || /[\x00-\x1f\u2028\u2029\\]/.test(rel) || !/\.md$/i.test(rel)) return null;
  if (rel.split('/').some(part => !part || part === '.' || part === '..')) return null;
  return rel;
}
function isBluxPath(path) { return bluxRelative(path) !== null; }
// 看板里的分类 → 文件夹位置
function locate(category) {
  const c = String(category || '');
  return isSncCategory(c) ? { root: SNC_ROOT, rel: c.slice(SNC_PREFIX.length), output: SNC_OUTPUT, snc: true } : { root: ROOT, rel: c, output: OUTPUT_ROOT, snc: false };
}
function inRoots(path) { return ROOTS.some(r => safePath(path, r) && path.split('/').length >= r.split('/').length + 2); }
const STATUSES = ['todo', 'doing', 'waiting', 'done', 'archived'];
const STATUS_LABEL = { todo: '待办', doing: '进行中', waiting: '待裁决', done: '完成', archived: '归档' };
// 未设日期的分区：没写 bucket 的卡片算「待分类」。
const BUCKETS = [
  { id: 'must', label: '重要要做', hint: '确定没有 DDL，重要，要做' },
  { id: 'fun', label: '随缘去做', hint: '确定没有 DDL，可做可不做，就当玩' },
  { id: 'pending', label: 'DDL 待定', hint: '会有 DDL，只是还没确定' },
  { id: '', label: '待分类', hint: '还没判断是哪一类' }
];
const BUCKET_IDS = BUCKETS.map(b => b.id).filter(Boolean);
// 没手动定过重要性时的默认值（0–100）。
const DEFAULT_IMPORTANCE = { must: 75, fun: 20, pending: 50, '': 50 };
// 顶层领域：看板分区用，和 Agent/协作规则.md 5.1 的主题目录对应。
const DOMAINS = [
  { id: 'academic', label: 'ACADEMIC', name: '课程', match: c => c.startsWith('课程') },
  { id: 'research', label: 'RESEARCH', name: '博士与科研', match: c => /^(PhD|学术会议|我是这个领域的专家|SnC\/)/.test(c) },
  { id: 'blux', label: 'BLUX', name: 'Blux', match: c => c.startsWith('Blux') },
  { id: 'life', label: 'LIFE', name: '生活', match: c => c.startsWith('生活') || c.startsWith('教培') || c.startsWith('自我探索') },
  { id: 'systems', label: 'SYSTEMS', name: 'Agent 系统', match: () => true }
];

// 自定义领域（导图节点.json 的 domains）先匹配：分类等于某个前缀或在它下面就归它；都不中再走内置规则。
function domainOf(category, custom = []) {
  const c = String(category || '');
  const hit = (Array.isArray(custom) ? custom : []).find(d => (d.prefixes || []).some(p => c === p || c.startsWith(p + '/')));
  return hit ? hit.id : DOMAINS.find(d => d.match(c)).id;
}

function unquote(value) {
  const v = value.trim();
  if (/^".*"$/.test(v)) { try { return JSON.parse(v); } catch (_) { return v.slice(1, -1); } }
  if (/^'.*'$/.test(v)) return v.slice(1, -1).replace(/''/g, "'");
  return v;
}

function splitFrontmatter(raw) {
  const text = String(raw).replace(/^\uFEFF/, '');
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
  if (!m) return { fields: {}, body: text };
  const fields = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (kv) fields[kv[1]] = unquote(kv[2]);
  }
  return { fields, body: text.slice(m[0].length) };
}

function validDue(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return '';
  const [year, month, day] = value.split('-').map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return year > 0 && month >= 1 && month <= 12 && day >= 1 && day <= days[month - 1] ? value : '';
}

function safePath(path, root) {
  return typeof path === 'string' && path.startsWith(root + '/') &&
    !/[\\\x00-\x1f\u2028\u2029]/.test(path) &&
    path.split('/').every(part => part && part !== '.' && part !== '..');
}

function validCanvasPath(value) {
  if (typeof value !== 'string') return '';
  const clean = value.trim();
  if (!safePath(clean, EXCALIDRAW_ROOT)) return '';
  if (!/\.excalidraw\.md$/i.test(clean)) return '';
  if (clean.split('/').some(part => /[\\:*?"<>|#^[\]]/.test(part))) return '';
  return clean;
}

function categoryFromPath(path) {
  const root = rootOf(path), rel = String(path).slice(root.length + 1).split('/').slice(0, -1).join('/');
  return root === SNC_ROOT ? SNC_PREFIX + rel : rel;
}

function validOrder(value) {
  if ((typeof value !== 'string' && typeof value !== 'number') || !/^\d+$/.test(String(value))) return null;
  const order = Number(value);
  return Number.isSafeInteger(order) ? order : null;
}

function validWindow(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n\u2028\u2029\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
}

// 从「阶段窗口」里提取时间轴排序锚点（不虚构 due，仅用于把必然节点按序插进时间轴）。
function parseWindowAnchor(windowText) {
  const s = validWindow(windowText);
  if (!s) return null;
  const day = s.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (day) {
    const iso = `${day[1]}-${String(Number(day[2])).padStart(2, '0')}-${String(Number(day[3])).padStart(2, '0')}`;
    if (validDue(iso)) return { key: iso, groupKey: iso.slice(0, 7), groupLabel: `${day[1]} 年 ${Number(day[2])} 月`, precision: 'day' };
  }
  const month = s.match(/(\d{4})[-/.年](\d{1,2})(?!\d)/);
  if (month && Number(month[2]) >= 1 && Number(month[2]) <= 12) {
    const ym = `${month[1]}-${String(Number(month[2])).padStart(2, '0')}`;
    return { key: `${ym}-32`, groupKey: ym, groupLabel: `${month[1]} 年 ${Number(month[2])} 月`, precision: 'month' };
  }
  const year = s.match(/\b(20\d{2})\b/);
  if (year) {
    return { key: `${year[1]}-13-00`, groupKey: year[1], groupLabel: `${year[1]} 年`, precision: 'year' };
  }
  return null;
}

// 把精确截止日（due）与已确定顺序但日期待定的必然节点（window / stage_order）合并为统一时间轴；
// 既无 due 也无 window/stage_order 的卡片归入底部未设日期分区。
function buildTimelineEntries(todos = []) {
  const dated = [], rawMilestones = [], undated = [];
  for (const todo of todos) {
    if (todo.due) {
      dated.push({
        kind: 'due', todo, sortAnchor: todo.due, kindRank: 0, seqRank: 0,
        groupKey: todo.due.slice(0, 7), groupLabel: `${todo.due.slice(0, 4)} 年 ${Number(todo.due.slice(5, 7))} 月`,
        isSequence: false
      });
    } else if (todo.window || todo.stageOrder !== null && todo.stageOrder !== undefined) {
      rawMilestones.push(todo);
    } else {
      undated.push(todo);
    }
  }

  const ordered = rawMilestones.filter(t => t.stageOrder !== null && t.stageOrder !== undefined)
    .sort((a, b) => a.stageOrder - b.stageOrder || a.title.localeCompare(b.title, 'zh-CN'));
  const unordered = rawMilestones.filter(t => t.stageOrder === null || t.stageOrder === undefined);

  const milestones = [];
  let prevAnchor = null, seqIdx = 0;
  for (const todo of ordered) {
    const parsed = parseWindowAnchor(todo.window);
    if (parsed && (!prevAnchor || parsed.key >= prevAnchor)) {
      prevAnchor = parsed.key;
      seqIdx = 0;
      milestones.push({
        kind: 'milestone', todo, sortAnchor: parsed.key, kindRank: 1, seqRank: 0,
        groupKey: parsed.groupKey, groupLabel: parsed.groupLabel, isSequence: false
      });
    } else {
      const anchor = prevAnchor || '9998-00-00';
      seqIdx++;
      milestones.push({
        kind: 'milestone', todo, sortAnchor: anchor, kindRank: 2, seqRank: seqIdx,
        groupKey: 'seq:' + anchor, groupLabel: '按序推进 · 日期待定', isSequence: true
      });
    }
  }

  for (const todo of unordered) {
    const parsed = parseWindowAnchor(todo.window);
    if (parsed) {
      milestones.push({
        kind: 'milestone', todo, sortAnchor: parsed.key, kindRank: 1, seqRank: 0,
        groupKey: parsed.groupKey, groupLabel: parsed.groupLabel, isSequence: false
      });
    } else {
      milestones.push({
        kind: 'milestone', todo, sortAnchor: '9999-00-00', kindRank: 2, seqRank: 0,
        groupKey: 'seq:tail', groupLabel: '按序推进 · 日期待定', isSequence: true
      });
    }
  }

  const entries = [...dated, ...milestones].sort((a, b) =>
    a.sortAnchor.localeCompare(b.sortAnchor) ||
    a.kindRank - b.kindRank ||
    a.seqRank - b.seqRank ||
    ((a.todo.stageOrder ?? Number.MAX_SAFE_INTEGER) - (b.todo.stageOrder ?? Number.MAX_SAFE_INTEGER)) ||
    a.todo.title.localeCompare(b.todo.title, 'zh-CN')
  );

  return { entries, datedCount: dated.length, milestoneCount: milestones.length, undated };
}

function cleanCollapsedList(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set(), out = [];
  for (const v of raw) {
    if (typeof v !== 'string' || !v || v.length > 600 || /[\x00-\x1f\u2028\u2029]/.test(v) || seen.has(v)) continue;
    seen.add(v);
    out.push(v);
    if (out.length >= 2000) break;
  }
  return out;
}

const DONE_RETENTION_SCOPES = ['all', 'snc', 'blux', 'yelab', 'zenglab'];

function cleanDoneRetention(raw) {
  const scopes = {};
  for (const key of DONE_RETENTION_SCOPES) {
    const cur = raw?.scopes?.[key];
    if (!cur || typeof cur !== 'object') continue;
    const norm = {
      mode: ['all', 'days', 'manual', 'cutoff', 'none'].includes(cur.mode) ? cur.mode : 'days',
      days: Number.isFinite(Number(cur.days)) && Number(cur.days) >= 1 ? Math.min(365, Math.round(Number(cur.days))) : 7,
      cutoff: typeof cur.cutoff === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(cur.cutoff) ? cur.cutoff : '',
      resetAt: Number.isFinite(Number(cur.resetAt)) && Number(cur.resetAt) > 0 ? Math.floor(Number(cur.resetAt)) : 0,
      hidden: cleanCollapsedList(cur.hidden).slice(0, 1000)
    };
    const isDefault = norm.mode === 'days' && norm.days === 7 && !norm.cutoff && !norm.resetAt && !norm.hidden.length;
    if (!isDefault) scopes[key] = norm;
  }
  const doneAt = {};
  for (const [k, v] of Object.entries(raw?.doneAt || {}).slice(0, 2000)) {
    if (typeof k === 'string' && k.length > 0 && k.length <= 600 && !/[\x00-\x1f\u2028\u2029]/.test(k) && typeof v === 'number' && Number.isFinite(v) && v > 0) {
      doneAt[k] = Math.floor(v);
    }
  }
  return { scopes, doneAt };
}

function cleanMapMeta(data) {
  const placements = {}, aliases = {};
  for (const [path, id] of Object.entries(data?.placements || {})) if (typeof id === 'string' && id && (inRoots(path) || isBluxPath(path))) placements[path] = id;
  for (const [key, name] of Object.entries(data?.aliases || {})) {
    const text = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
    if (text && /^(root(?::[\w-]+)?|domain:[\w-]+|category:.+)$/.test(key)) aliases[key] = text;
  }
  const labels = [], seen = new Set();
  for (const l of Array.isArray(data?.labels) ? data.labels : []) {
    const id = String(l?.id || ''), name = String(l?.name || '').replace(/\s+/g, ' ').trim().slice(0, 30), color = String(l?.color || '');
    if (!/^[\w-]{1,40}$/.test(id) || seen.has(id) || !name || !/^#[0-9a-f]{6}$/i.test(color) || labels.length >= 24) continue;
    seen.add(id); labels.push({ id, name, color: color.toLowerCase() });
  }
  const domains = [], ids = new Set(DOMAINS.map(d => d.id));
  for (const d of Array.isArray(data?.domains) ? data.domains : []) {
    const id = String(d?.id || ''), name = String(d?.name || '').replace(/\s+/g, ' ').trim().slice(0, 30);
    if (!/^[a-z][\w-]{0,40}$/.test(id) || ids.has(id) || !name || domains.length >= 24) continue;
    ids.add(id);
    const prefixes = (Array.isArray(d.prefixes) ? d.prefixes : []).map(p => String(p).split('/').map(x => x.trim()).filter(Boolean).join('/')).filter(p => p && !/[\\:*?"<>|#^[\]\x00-\x1f]|(^|\/)\.\.?(\/|$)/.test(p));
    domains.push({ id, name, prefixes, color: /^#[0-9a-f]{6}$/i.test(d.color || '') ? d.color.toLowerCase() : '', proposed: !!d.proposed });
  }
  // 分类在导图里被拖到别的领域：只记下来，等 Agent 按 待办整理.md 移动文件夹。
  const categoryDomains = {};
  for (const [cat, id] of Object.entries(data?.categoryDomains || {})) if (typeof id === 'string' && /^[a-z][\w-]{0,40}$/.test(id) && safePath(ROOT + '/' + cat, ROOT)) categoryDomains[cat] = id;
  // 导图里兄弟节点的手动顺序：父节点键（domain:<id> / category:<路径> / note:<id> / task:<路径>）→ 子节点键列表。
  const order = {};
  for (const [key, list] of Object.entries(data?.order || {}).slice(0, 2000)) if (typeof key === 'string' && key.length <= 600 && Array.isArray(list)) order[key] = list.filter(v => typeof v === 'string' && v.length <= 600).slice(0, 500);
  // 在导图里删掉、但文件夹里还有挂到别处的卡片的分类：等 Agent 把卡片搬走后再删文件夹。
  const removedCategories = [...new Set((Array.isArray(data?.removedCategories) ? data.removedCategories : []).filter(c => typeof c === 'string' && safePath(ROOT + '/' + c, ROOT)))];
  // 在导图里删掉的领域（内置或自定义的 id）：只影响显示，文件夹等 Agent 在 update todo 时处理。
  const removedDomains = [...new Set((Array.isArray(data?.removedDomains) ? data.removedDomains : []).filter(d => typeof d === 'string' && /^[a-z][\w-]{0,40}$/.test(d)))];
  // 导图折叠记忆（跨设备同步）：领域 / 分类 / 节点 / 卡片键列表。
  const collapsed = cleanCollapsedList(data?.collapsed);
  // 已完成进度保留规则与汇报重置点（跨设备同步）。
  const doneRetention = cleanDoneRetention(data?.doneRetention);
  return { placements, aliases, labels, domains, categoryDomains, order, removedCategories, removedDomains, collapsed, doneRetention };
}

function validImportance(value) {
  if ((typeof value !== 'string' && typeof value !== 'number') || !/^\d+$/.test(String(value).trim())) return null;
  const n = Number(value);
  return n >= 0 && n <= 100 ? n : null;
}

function dayDiff(due, todayISO) {
  const [a, b] = [due, todayISO].map(v => { const [y, m, d] = v.split('-').map(Number); return Date.UTC(y, m - 1, d); });
  return Math.round((a - b) / 86400000);
}

// 紧急性 0–1：右边越紧急。逾期和今天=1；14 天=0.5（象限中线）；90 天以上和没有 DDL 都靠左。
// 手动拖过的位置（urgency 0–100）优先，不改 DDL。
function urgencyOf(todo, todayISO = today()) {
  const manual = validImportance(todo.urgency);
  if (manual !== null) return manual / 100;
  if (!todo.due) return 0;
  const d = dayDiff(todo.due, todayISO);
  if (d <= 0) return 1;
  if (d <= 14) return 1 - 0.5 * d / 14;
  if (d <= 90) return 0.5 - 0.45 * (d - 14) / 76;
  return 0.05;
}

function importanceOf(todo) {
  const v = validImportance(todo.importance);
  return v === null ? DEFAULT_IMPORTANCE[todo.bucket || ''] : v;
}

// 离右上角越近越靠前；同距离按标题。
function priorityDistance(todo, todayISO) {
  const x = urgencyOf(todo, todayISO), y = importanceOf(todo) / 100;
  return Math.hypot(1 - x, 1 - y);
}
function sortByPriority(list, todayISO = today()) {
  const rank = t => ({ doing: 0, todo: 0, waiting: 0, done: 1, archived: 2 }[t.status] ?? 0);
  const key = new Map(list.map(t => [t, priorityDistance(t, todayISO)]));
  return [...list].sort((a, b) => rank(a) - rank(b) || key.get(a) - key.get(b) || a.title.localeCompare(b.title, 'zh-CN'));
}

function titleSkeleton(value) {
  return String(value || '').replace(/[\\/:*?"<>|#^[\]\s]+/g, '').toLowerCase();
}

function parseTodo(path, raw) {
  const { fields, body } = splitFrontmatter(raw);
  const name = path.split('/').pop().replace(/\.md$/i, '');
  const h1 = body.match(/^#\s+(.+?)\s*$/m);
  const h1Text = h1 ? h1[1].trim() : '';
  // 若卡片在外部/重命名后文件名已变，但正文 H1 仍停留在建卡时的旧名（与原 output 末段一致），则直接以新文件名为准。
  const outputBase = typeof fields.output === 'string' && fields.output.trim() ? fields.output.trim().replace(/\/+$/, '').split('/').pop() : '';
  const staleH1 = Boolean(h1Text && outputBase && titleSkeleton(h1Text) === titleSkeleton(outputBase) && titleSkeleton(name) !== titleSkeleton(h1Text));
  const title = h1Text && !staleH1 ? h1Text : name;
  const snc = rootOf(path) === SNC_ROOT;
  // SnC 删除卡片时写 status: delete；在这里当作归档，不再出现在未完成里。
  const status = fields.status === 'delete' ? 'archived' : STATUSES.includes(fields.status) ? fields.status : 'todo';
  const category = snc ? SNC_PREFIX + (fields.category || categoryFromPath(path).slice(SNC_PREFIX.length)) : (fields.category || categoryFromPath(path));
  const detailBody = body.replace(/^#[ \t]+[^\r\n]*(?:\r?\n|$)/m, '');
  const detail = detailBody.trim() ? detailBody : '';
  return {
    path, name, title, status, category, domain: domainOf(category),
    summary: fields.summary || detail.split(/\r?\n/).find(l => l.trim()) || '',
    due: validDue(fields.due), window: validWindow(fields.window), stageOrder: validOrder(fields.stage_order), order: validOrder(fields.order), bucket: BUCKET_IDS.includes(fields.bucket) ? fields.bucket : '', importance: validImportance(fields.importance), urgency: validImportance(fields.urgency), label: /^[\w-]{1,40}$/.test(fields.label || '') ? fields.label : '', code: fields.code || '', priority: fields.priority === 'high' ? 'high' : '',
    output: snc ? (fields.output ? (fields.output.startsWith(SNC_PREFIX) ? fields.output : SNC_PREFIX + fields.output) : `${SNC_OUTPUT}/${category.slice(SNC_PREFIX.length)}/${name}`) : (fields.output || `${OUTPUT_ROOT}/${category}/${name}`),
    canvas: validCanvasPath(fields.canvas),
    created: fields.created || '', updated: fields.updated || '', detail
  };
}

function cleanName(value) {
  if (typeof value !== 'string' || /[\r\n\u2028\u2029\x00]/.test(value) || !value.trim()) throw new Error('标题必须是非空单行文本。');
  const name = value.trim().replace(/[\\/:*?"<>|#^[\]]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+|\.+$/g, '');
  if (!name) throw new Error('标题去掉文件名不允许的符号后为空。');
  return name.slice(0, 80);
}

function cleanCategory(value) {
  const parts = String(value || '').split('/').map(p => p.trim()).filter(Boolean);
  if (!parts.length || parts.some(p => p === '.' || p === '..' || /[\\:*?"<>|#^[\]\x00-\x1f\u2028\u2029]/.test(p))) throw new Error('分类无效，请从列表里选一个。');
  return parts.join('/');
}

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// 只改 frontmatter 里给定的键，其余原样保留；没有的键追加在末尾。
function setFields(raw, values) {
  const text = String(raw);
  const eol = text.match(/\r\n|\n/)?.[0] || '\n';
  const m = text.match(/^(\uFEFF?---\r?\n)([\s\S]*?)(\r?\n---[ \t]*(?:\r?\n|$))/);
  const render = (k, v) => `${k}: ${/^[\w.:-]*$/.test(v) ? v : JSON.stringify(v)}`;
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

function legacySortTodos(a, b) {
  const rank = t => ({ doing: 0, todo: 1, waiting: 2, done: 3, archived: 4 }[t.status]);
  return rank(a) - rank(b) || Number(!!b.priority) - Number(!!a.priority) || (a.due || '9999').localeCompare(b.due || '9999') || a.title.localeCompare(b.title, 'zh-CN');
}

function sortTodos(a, b) {
  if (a.category === b.category) {
    const ao = validOrder(a.order), bo = validOrder(b.order);
    if (ao !== null || bo !== null) {
      if (ao === null) return 1;
      if (bo === null) return -1;
      if (ao !== bo) return ao - bo;
    }
  }
  return legacySortTodos(a, b);
}

class TodoData {
  constructor(app, options = {}) {
    this.app = app;
    this._includeBlux = Boolean(options.includeBlux || options.bluxRoot);
    this._bluxRootOption = options.bluxRoot || null;
    this._bluxFs = options.bluxFs || null;
    this._bluxPath = options.bluxPath || null;
    this._bluxLocks = new Map();
    this._selfRenamedPaths = new Map();
    this._fileCache = new Map();
    this._bluxCache = new Map();
  }

  invalidate(path) {
    if (path === undefined) {
      this._fileCache.clear();
      this._bluxCache.clear();
      return;
    }
    const rel = bluxRelative(path);
    if (rel) this._bluxCache.delete(rel);
    else this._fileCache.delete(path);
  }

  files() { return this.app.vault.getMarkdownFiles().filter(f => inRoots(f.path)); }

  async getBluxEnv() {
    if (!this._includeBlux) return null;
    try {
      const fs = this._bluxFs || require('node:fs/promises');
      const path = this._bluxPath || require('node:path');
      let root = typeof this._bluxRootOption === 'function' ? await this._bluxRootOption() : this._bluxRootOption;
      if (!root) root = await resolveBluxVaultRoot(fs, path, require('node:os'));
      if (!root) return null;
      const st = await fs.lstat(root).catch(e => { if (e.code === 'ENOENT') return null; throw e; });
      if (!st?.isDirectory() || st.isSymbolicLink()) return null;
      return { root: path.resolve(root), fs, path };
    } catch (_) {
      return null;
    }
  }

  async withBluxLock(key, fn) {
    const prev = this._bluxLocks.get(key) || Promise.resolve();
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const tail = prev.then(() => gate, () => gate);
    this._bluxLocks.set(key, tail);
    await prev.catch(() => {});
    try { return await fn(); }
    finally {
      release();
      if (this._bluxLocks.get(key) === tail) this._bluxLocks.delete(key);
    }
  }

  async processBluxFile(todoPath, transform) {
    const rel = bluxRelative(todoPath);
    if (!rel) throw new Error('BluxOb 卡片路径无效。');
    const env = await this.getBluxEnv();
    if (!env?.root) throw new Error('找不到 BluxOb 库目录，无法保存修改。');
    return this.withBluxLock(todoPath, async () => {
      const { fs, path, root } = env;
      const { full, stat } = await assertNoSymlinks(root, rel, fs, path);
      if (!stat) throw new Error('找不到这张 BluxOb 卡片，请刷新后重试。');
      const constants = require('node:fs').constants;
      const fh = await fs.open(full, constants.O_RDWR | (constants.O_NOFOLLOW || 0));
      try {
        const raw = await fh.readFile('utf8');
        const next = transform(raw);
        if (typeof next !== 'string') throw new Error('卡片写入内容无效。');
        if (next === raw) return raw;
        const buf = Buffer.from(next, 'utf8');
        await fh.truncate(0);
        let offset = 0;
        while (offset < buf.length) {
          const { bytesWritten } = await fh.write(buf, offset, buf.length - offset, offset);
          offset += bytesWritten;
        }
        return next;
      } finally {
        await fh.close();
      }
    });
  }

  async processCard(path, transform) {
    this.invalidate(path);
    if (isBluxPath(path)) return this.processBluxFile(path, transform);
    const out = await this.app.vault.process(this.file(path), transform);
    this.invalidate(path);
    return out;
  }

  async list() {
    const files = this.files();
    const livePaths = new Set();
    const out = [];
    for (let i = 0; i < files.length; i += 16) {
      out.push(...await Promise.all(files.slice(i, i + 16).map(async f => {
        livePaths.add(f.path);
        const hasSig = Number.isFinite(f.stat?.mtime) && Number.isFinite(f.stat?.size);
        const sig = hasSig ? `${f.stat.mtime}:${f.stat.size}` : '';
        const cached = hasSig ? this._fileCache.get(f.path) : null;
        if (cached && cached.sig === sig) return { ...cached.todo };
        const parsed = parseTodo(f.path, await this.app.vault.read(f));
        if (hasSig) this._fileCache.set(f.path, { sig, todo: parsed });
        return { ...parsed };
      })));
    }
    for (const key of this._fileCache.keys()) if (!livePaths.has(key)) this._fileCache.delete(key);
    if (this._includeBlux) {
      const env = await this.getBluxEnv();
      if (env?.root) {
        const blux = await readBluxTasks(env.root, env.fs, env.path, this._bluxCache);
        out.push(...blux.tasks);
      }
    }
    // 先保留原来跨分类的位置，再分别排列每列，避免混合分类比较器产生循环排序。
    out.sort(legacySortTodos);
    const columns = new Map();
    for (const todo of out) {
      if (!columns.has(todo.category)) columns.set(todo.category, []);
      columns.get(todo.category).push(todo);
    }
    for (const [category, column] of columns) columns.set(category, sortByPriority(column));
    const offsets = new Map();
    return out.map(todo => {
      const index = offsets.get(todo.category) || 0;
      offsets.set(todo.category, index + 1);
      return columns.get(todo.category)[index];
    });
  }

  categories(todos = []) {
    const set = new Set(todos.map(t => t.category));
    for (const f of this.app.vault.getAllLoadedFiles?.() || []) {
      if (!Array.isArray(f.children)) continue;
      if (f.path.startsWith(SNC_ROOT + '/')) set.add(SNC_PREFIX + f.path.slice(SNC_ROOT.length + 1));
      else if (f.path.startsWith(ROOT + '/')) set.add(f.path.slice(ROOT.length + 1));
    }
    // 只保留叶子分类：有子分类的上级目录不单独出现。
    const all = [...set].filter(Boolean);
    return all.filter(c => !all.some(o => o.startsWith(c + '/'))).sort();
  }

  file(path) {
    if (!inRoots(path)) throw new Error('找不到这张待办卡片，请刷新后重试。');
    const f = this.app.vault.getAbstractFileByPath(path);
    if (!f || f.extension !== 'md') throw new Error('找不到这张待办卡片，请刷新后重试。');
    return f;
  }

  async setStatus(todo, status) {
    if (!STATUSES.includes(status)) throw new Error('状态无效。');
    return this.processCard(todo.path, raw => setFields(raw, { status, updated: today() }));
  }
  // 导图里的文字节点（不是任务卡）：存在 待办/导图节点.json。读不到或解析失败一律返回 null，界面据此拒绝写入，避免覆盖。
  get notesPath() { return NOTES_PATH; }
  async loadNotes() {
    if (this._notesWriteQueue) await this._notesWriteQueue.catch(() => {});
    const ver = (this._notesVersion = (this._notesVersion || 0) + 1);
    const adapter = this.app.vault.adapter;
    if (!adapter?.exists || !(await adapter.exists(NOTES_PATH))) {
      this.notesLoadError = `找不到 ${NOTES_PATH}（可能正在同步或被移走），已拒绝视为空气数据。`;
      console.error('[dr-shi-life] 导图节点缺失', NOTES_PATH);
      return null;
    }
    try {
      const data = JSON.parse(await adapter.read(NOTES_PATH));
      const nodes = Array.isArray(data) ? data : data?.nodes;
      if (!Array.isArray(nodes)) {
        this.notesLoadError = `${NOTES_PATH} 缺少合法的 nodes 数组。`;
        return null;
      }
      const cleanNodes = nodes
        .filter(n => n && typeof n.id === 'string' && typeof n.text === 'string' && n.parent && typeof n.parent.kind === 'string' && typeof n.parent.key === 'string')
        .map(n => ({ id: n.id, text: n.text, parent: n.parent, ...(n.done === true ? { done: true } : {}) }));
      if (ver !== this._notesVersion) {
        if (this._notesWriteQueue) await this._notesWriteQueue.catch(() => {});
        return this._lastNotes ? this._lastNotes.map(n => ({ ...n, parent: { ...n.parent } })) : cleanNodes;
      }
      this.notesLoadError = null;
      this.mapHasCollapsed = !Array.isArray(data) && Array.isArray(data?.collapsed);
      this.mapHasDoneRetention = !Array.isArray(data) && Boolean(data?.doneRetention && typeof data.doneRetention === 'object' && !Array.isArray(data.doneRetention));
      this.mapMeta = cleanMapMeta(Array.isArray(data) ? {} : data);
      this._lastNotes = cleanNodes.map(n => ({ ...n, parent: { ...n.parent } }));
      return cleanNodes;
    } catch (error) {
      this.notesLoadError = error?.message || String(error);
      console.error('[dr-shi-life] 导图节点读取失败', error);
      return null;
    }
  }
  async saveNotes(nodes, opts = {}) {
    if (!Array.isArray(nodes)) throw new Error('导图节点数据无效，已拒绝保存。');
    if (this.notesLoadError && !opts.force) {
      throw new Error(`导图节点上次读取失败（${this.notesLoadError}），已拒绝写入。`);
    }
    const clean = nodes.map(n => {
      const out = { id: n.id, text: String(n.text).slice(0, 500), parent: { kind: n.parent.kind, key: n.parent.key } };
      if (n.done === true) out.done = true;
      return out;
    });
    const meta = cleanMapMeta(this.mapMeta || {});
    const body = JSON.stringify({ about: '待办看板思维导图里的文字节点（不是任务卡）。parent.kind: domain | category | task | note；同一父节点下按数组顺序排列；done: true 表示该文字节点已勾选完成（导图里显示删除线）。placements：任务卡路径 → 挂在哪个文字节点（节点 id）、领域（domain:<id>）或父任务卡（task:<路径>）下，只影响导图显示，不移动文件。order：导图里兄弟节点的手动顺序。removedCategories / removedDomains：导图里已删除的分类和领域（只影响显示，文件夹待 Agent 整理）；里面没挂到别处的卡片显示在「待安置」（placements 值 domain:inbox）。aliases：root / domain:<id> / category:<路径> 的显示名。labels：四象限的颜色标签，卡片 frontmatter 的 label 写标签 id。domains：自定义领域，prefixes 是归入它的分类路径前缀；proposed=true 表示还只是提议，等 Agent 按 Agent/任务包/待办整理.md 落实。categoryDomains：分类 → 导图里拖到的领域 id，文件夹还没搬，同样等 Agent 落实。collapsed：思维导图折叠状态（跨设备同步）。doneRetention：已完成进度保留规则与汇报重置点（跨设备同步）。', nodes: clean, placements: meta.placements, aliases: meta.aliases, labels: meta.labels, domains: meta.domains, categoryDomains: meta.categoryDomains, order: meta.order, removedCategories: meta.removedCategories, removedDomains: meta.removedDomains, collapsed: meta.collapsed, doneRetention: meta.doneRetention }, null, 1) + '\n';
    const prev = this._notesWriteQueue || Promise.resolve();
    const next = prev.catch(() => {}).then(async () => {
      await __safetyRef.safeWriteJson({
        app: this.app,
        storeId: 'todo-map',
        vaultPath: NOTES_PATH,
        payload: body,
        countFn: __safetyRef.countTodoNodes,
        force: Boolean(opts.force),
        notify: opts.notify,
        snapshotDir: opts.snapshotDir
      });
      this.mapMeta = meta;
      this.notesLoadError = null;
      this._notesVersion = (this._notesVersion || 0) + 1;
      this._lastNotes = clean.map(n => ({ ...n, parent: { ...n.parent } }));
      this.mapHasCollapsed = true;
      this.mapHasDoneRetention = true;
    });
    this._notesWriteQueue = next;
    await next;
  }

  // 改标题：同时改 H1 和文件名（同目录不重名），产出目录不动。BluxOb 卡片按原库目录规范只改 H1，不重命名文件以保 Deck 绑定。返回新路径。
  async rename(todo, title) {
    const name = cleanName(title);
    if (isBluxPath(todo.path)) {
      await this.processBluxFile(todo.path, raw => {
        const text = String(raw);
        const fm = text.match(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/);
        const head = fm ? fm[0] : '', body = text.slice(head.length);
        const next = /^#[ \t]+[^\r\n]*$/m.test(body) ? body.replace(/^#[ \t]+[^\r\n]*$/m, `# ${name}`) : `# ${name}\n\n${body}`;
        return setFields(head + next, { updated: today() });
      });
      return todo.path;
    }
    const f = this.file(todo.path);
    this.invalidate(todo.path);
    await this.app.vault.process(f, raw => {
      const text = String(raw);
      const fm = text.match(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/);
      const head = fm ? fm[0] : '', body = text.slice(head.length);
      const next = /^#[ \t]+[^\r\n]*$/m.test(body) ? body.replace(/^#[ \t]+[^\r\n]*$/m, `# ${name}`) : `# ${name}\n\n${body}`;
      return setFields(head + next, { updated: today() });
    });
    if (name === f.basename) return f.path;
    const folder = f.parent ? f.parent.path : f.path.split('/').slice(0, -1).join('/');
    for (let n = 1; ; n++) {
      const base = n === 1 ? name : `${name} ${n}`;
      const path = `${folder}/${base}.md`;
      if (path === f.path) return f.path;
      if (this.app.vault.getAbstractFileByPath(path)) continue;
      this._selfRenamedPaths?.set(path, Date.now() + 2500);
      if (this.app.fileManager?.renameFile) await this.app.fileManager.renameFile(f, path); else await this.app.vault.rename(f, path);
      this.invalidate(path);
      return path;
    }
  }

  // 在 Obsidian 编辑器里直接重命名待办笔记文件时：自动同步正文第一行 H1 标题，并迁移 导图节点.json 里的路径引用。
  async syncExternalRename(file, oldPath) {
    if (!file || typeof oldPath !== 'string' || !file.path || file.path === oldPath) return false;
    this.invalidate(oldPath);
    this.invalidate(file.path);
    if (!inRoots(file.path) || !inRoots(oldPath) || file.extension !== 'md') return false;
    const until = this._selfRenamedPaths?.get(file.path);
    if (until) {
      this._selfRenamedPaths.delete(file.path);
      if (Date.now() <= until) return false;
    }
    let changed = false;
    const oldBase = oldPath.split('/').pop().replace(/\.md$/i, '');
    const newBase = String(file.basename || file.path.split('/').pop().replace(/\.md$/i, '')).trim();
    if (newBase && newBase !== oldBase && typeof this.app.vault.process === 'function') {
      await this.app.vault.process(file, raw => {
        const text = String(raw);
        const fm = text.match(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/);
        const head = fm ? fm[0] : '', body = text.slice(head.length);
        const h1 = body.match(/^#[ \t]+([^\r\n]*)$/m);
        if (!h1 || h1[1].trim() === newBase) return raw;
        changed = true;
        const nextBody = body.replace(/^#[ \t]+[^\r\n]*$/m, `# ${newBase}`);
        return setFields(head + nextBody, { updated: today() });
      });
    }
    if (await this.migrateMapPath(oldPath, file.path)) changed = true;
    return changed;
  }

  async migrateMapPath(oldPath, newPath) {
    if (!oldPath || !newPath || oldPath === newPath) return false;
    const notes = await this.loadNotes();
    if (!Array.isArray(notes)) return false;
    let dirty = false;
    const meta = this.mapMeta || cleanMapMeta({});
    if (meta.placements[oldPath]) {
      meta.placements[newPath] = meta.placements[oldPath];
      delete meta.placements[oldPath];
      dirty = true;
    }
    const oldTaskRef = 'task:' + oldPath, newTaskRef = 'task:' + newPath;
    for (const [p, v] of Object.entries(meta.placements)) {
      if (v === oldTaskRef) {
        meta.placements[p] = newTaskRef;
        dirty = true;
      }
    }
    for (const n of notes) {
      if (n.parent?.kind === 'task' && n.parent.key === oldPath) {
        n.parent.key = newPath;
        dirty = true;
      }
    }
    const oldTaskKey = 'task:' + oldPath, newTaskKey = 'task:' + newPath;
    if (meta.order[oldTaskKey]) {
      meta.order[newTaskKey] = meta.order[oldTaskKey];
      delete meta.order[oldTaskKey];
      dirty = true;
    }
    for (const [k, list] of Object.entries(meta.order)) {
      if (Array.isArray(list) && list.includes(oldTaskKey)) {
        meta.order[k] = list.map(v => v === oldTaskKey ? newTaskKey : v);
        dirty = true;
      }
    }
    if (Array.isArray(meta.collapsed) && meta.collapsed.includes(oldTaskKey)) {
      meta.collapsed = meta.collapsed.map(v => v === oldTaskKey ? newTaskKey : v);
      dirty = true;
    }
    if (meta.doneRetention?.doneAt?.[oldPath]) {
      meta.doneRetention.doneAt[newPath] = meta.doneRetention.doneAt[oldPath];
      delete meta.doneRetention.doneAt[oldPath];
      dirty = true;
    }
    for (const sc of Object.values(meta.doneRetention?.scopes || {})) {
      if (Array.isArray(sc?.hidden) && sc.hidden.includes(oldPath)) {
        sc.hidden = sc.hidden.map(p => p === oldPath ? newPath : p);
        dirty = true;
      }
    }
    if (dirty) await this.saveNotes(notes);
    return dirty;
  }

  async setDue(todo, due = '') {
    const clean = typeof due === 'string' ? due.trim() : '';
    if (clean && !validDue(clean)) throw new Error('截止日期应为有效的 YYYY-MM-DD 日期。');
    return this.processCard(todo.path, raw => setFields(raw, { due: clean, updated: today() }));
  }

  async setTimeline(todo, { window: win = '', stageOrder = '' } = {}) {
    const cleanWin = validWindow(typeof win === 'string' ? win : '');
    const rawOrder = stageOrder === '' || stageOrder === null || stageOrder === undefined ? '' : String(stageOrder).trim();
    if (rawOrder && validOrder(rawOrder) === null) throw new Error('阶段顺序号应为非负整数。');
    return this.processCard(todo.path, raw => setFields(raw, { window: cleanWin, stage_order: rawOrder, updated: today() }));
  }

  async setBucket(todo, bucket = '') {
    if (bucket && !BUCKET_IDS.includes(bucket)) throw new Error('分区无效。');
    return this.processCard(todo.path, raw => setFields(raw, { bucket, updated: today() }));
  }

  async setImportance(todo, importance) {
    const n = Math.round(Number(importance));
    if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error('重要性应在 0 到 100 之间。');
    return this.processCard(todo.path, raw => setFields(raw, { importance: String(n), updated: today() }));
  }

  // 只删空的分类目录（里面没有任何文件），移到本库回收站。
  async deleteCategory(category) {
    const loc = locate(cleanCategory(category));
    const folder = this.app.vault.getAbstractFileByPath(`${loc.root}/${cleanCategory(loc.rel)}`);
    if (!folder || !Array.isArray(folder.children)) throw new Error('找不到这个分类目录。');
    if (folder.children.length) throw new Error('分类里还有文件（包括已完成或归档的卡片），先移走再删除。');
    return this.app.vault.trash(folder, false);
  }

  async setLabel(todo, label = '') {
    if (label && !/^[\w-]{1,40}$/.test(label)) throw new Error('标签无效。');
    return this.processCard(todo.path, raw => setFields(raw, { label, updated: today() }));
  }

  // 四象限里的位置：importance 和 urgency 一次写入；urgency 传 '' 表示恢复按 DDL 计算。
  async setMatrix(todo, { importance, urgency } = {}) {
    const values = { updated: today() };
    const clamp = (v, name) => { const n = Math.round(Number(v)); if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error(name + '应在 0 到 100 之间。'); return String(n); };
    if (importance !== undefined) values.importance = clamp(importance, '重要性');
    if (urgency !== undefined) values.urgency = urgency === '' || urgency === null ? '' : clamp(urgency, '紧急度');
    return this.processCard(todo.path, raw => setFields(raw, values));
  }

  async delete(todo) {
    if (isBluxPath(todo?.path)) throw new Error('BluxOb 卡片请用「归档」移出未完成，或在 BluxOb 原库处理文件。');
    const file = this.file(todo.path);
    this.invalidate(todo.path);
    return this.app.vault.trash(file, false);
  }

  // orderedPaths 必须是目标列的完整顺序；移动项可使用旧路径或新路径。
  // 返回移动后的卡片。失败时尽量恢复本次改动，不覆盖期间发生的外部编辑。
  async move(todo, { category, orderedPaths } = {}) {
    if (this._moving) throw new Error('另一张卡片还在移动，请稍后重试。');
    this._moving = true;
    try { return await this.moveCard(todo, category, orderedPaths); }
    finally { this._moving = false; this.invalidate(); }
  }

  async moveCard(todo, category, orderedPaths) {
    if (isBluxPath(todo?.path)) throw new Error('BluxOb 卡片在原库保持项目目录不变；可在导图中挂到文字节点或领域下，或在 BluxOb 内移动。');
    const vault = this.app.vault;
    const source = this.file(todo?.path);
    const oldPath = source.path;
    const cat = cleanCategory(category);
    if (isBluxCategory(cat)) throw new Error('不能把本库卡片直接移进 BluxOb 目录；可挂到导图节点下，或在 BluxOb 新建。');
    const loc = locate(cat);
    if (loc.root !== rootOf(oldPath)) throw new Error('SnC 的卡片只能在 SnC 的分类之间移动（两边文件夹规则不同）。');
    const folder = `${loc.root}/${cleanCategory(loc.rel)}`;
    if (!Array.isArray(vault.getAbstractFileByPath(folder)?.children)) throw new Error('目标分类不存在，请刷新后重试。');
    const newPath = `${folder}/${oldPath.split('/').pop()}`;
    const renamed = oldPath !== newPath;
    if (renamed && vault.getAbstractFileByPath(newPath)) throw new Error('目标分类已有同名卡片，未移动。');
    if (renamed && typeof this.app.fileManager?.renameFile !== 'function') throw new Error('当前环境不能安全移动卡片。');
    if (!Array.isArray(orderedPaths) || !orderedPaths.length) throw new Error('请提供目标列的完整卡片顺序。');

    const targetFiles = this.files().filter(f => categoryFromPath(f.path) === cat);
    const expected = new Set(targetFiles.map(f => f.path));
    expected.add(oldPath);
    const paths = orderedPaths.map(path => path === newPath ? oldPath : path);
    if (new Set(paths).size !== paths.length) throw new Error('卡片顺序不能包含重复路径。');
    if (paths.length !== expected.size || paths.some(path => typeof path !== 'string' || !expected.has(path))) {
      throw new Error('卡片顺序必须包含目标列全部卡片和正在移动的卡片，不能包含其他分类。');
    }
    const entries = [];
    for (const [order, path] of paths.entries()) {
      const file = this.file(path);
      const before = await vault.read(file);
      const parsed = parseTodo(path, before);
      if (parsed.category !== categoryFromPath(path)) throw new Error('卡片分类与所在目录不一致，请先修正后重试。');
      const values = { order: String(order) };
      if (path === oldPath && renamed) {
        values.category = loc.snc ? loc.rel : cat;
        // 旧卡片未写 output 时固定原产出位置；显式 output 完全保留。
        if (!splitFrontmatter(before).fields.output) values.output = loc.snc ? parsed.output.slice(SNC_PREFIX.length) : parsed.output;
      }
      entries.push({ file, path, before, after: setFields(before, values) });
    }
    const current = new Set(this.files().filter(f => categoryFromPath(f.path) === cat).map(f => f.path));
    current.add(oldPath);
    if (current.size !== expected.size || [...current].some(path => !expected.has(path))) throw new Error('目标列已变化，请刷新后重试。');

    const attempted = [];
    try {
      for (const entry of entries) {
        if (entry.before === entry.after) continue;
        if (this.file(entry.path) !== entry.file) throw new Error('卡片位置已变化，请刷新后重试。');
        attempted.push(entry);
        await vault.process(entry.file, raw => {
          if (raw !== entry.before) throw new Error('卡片内容已变化，请刷新后重试。');
          return entry.after;
        });
      }
      if (renamed) {
        if (vault.getAbstractFileByPath(newPath)) throw new Error('目标分类已有同名卡片，未移动。');
        if (this.file(oldPath) !== source) throw new Error('卡片位置已变化，请刷新后重试。');
        // 使用 Obsidian 的文件管理器，让反向链接随路径一起更新。
        this._selfRenamedPaths?.set(newPath, Date.now() + 2500);
        await this.app.fileManager.renameFile(source, newPath);
      }
      return parseTodo(newPath, await vault.read(source));
    } catch (error) {
      const recoveryErrors = [];
      if (renamed && source.path !== oldPath) {
        try {
          if (source.path !== newPath || vault.getAbstractFileByPath(oldPath)) throw new Error('原路径被占用或卡片被再次移动');
          await this.app.fileManager.renameFile(source, oldPath);
        } catch (recoveryError) { recoveryErrors.push(recoveryError); }
      }
      for (const entry of attempted.reverse()) {
        try {
          await vault.process(entry.file, raw => {
            if (raw === entry.before) return raw;
            if (raw !== entry.after) throw new Error(`卡片有其他修改，保留现状：${entry.file.path}`);
            return entry.before;
          });
        } catch (recoveryError) { recoveryErrors.push(recoveryError); }
      }
      if (recoveryErrors.length) {
        throw new Error(`移动失败：${error.message}；部分改动未能恢复，已保留现有内容，请刷新检查。${recoveryErrors.map(e => e.message).join('；')}`);
      }
      throw error;
    }
  }

  async ensureFolder(path) {
    const vault = this.app.vault;
    let current = '';
    for (const part of path.split('/')) {
      current += (current ? '/' : '') + part;
      const existing = vault.getAbstractFileByPath(current);
      if (existing) {
        if (!Array.isArray(existing.children)) throw new Error('目录位置已被文件占用：' + current);
        continue;
      }
      try { await vault.createFolder(current); }
      catch (error) { if (!Array.isArray(vault.getAbstractFileByPath(current)?.children)) throw error; }
    }
  }

  async create({ title, category, summary = '', due = '', window: win = '', stageOrder = '', detail = '' }) {
    const name = cleanName(title);
    const cat = cleanCategory(category);
    if (due && !validDue(due)) throw new Error('截止日期应为有效的 YYYY-MM-DD 日期。');
    const cleanWin = validWindow(typeof win === 'string' ? win : '');
    const rawOrder = stageOrder === '' || stageOrder === null || stageOrder === undefined ? '' : String(stageOrder).trim();
    if (rawOrder && validOrder(rawOrder) === null) throw new Error('阶段顺序号应为非负整数。');
    if (typeof summary !== 'string' || /[\r\n\u2028\u2029\x00]/.test(summary)) throw new Error('简述必须是一行。');
    if (typeof detail !== 'string' || detail.includes('\0')) throw new Error('详细描述必须是文本，且不能包含 NUL 字符。');
    if (isBluxCategory(cat)) return this.createBluxTask({ name, cat, summary, due, cleanWin, rawOrder, detail });
    const loc = locate(cat), rel = cleanCategory(loc.rel);
    const folder = `${loc.root}/${rel}`;
    await this.ensureFolder(folder);
    return this.createUniqueNote(folder, name, base => {
      const fields = { type: 'todo', status: 'todo', category: loc.snc ? rel : cat, summary: summary.trim() };
      if (due) fields.due = due;
      if (cleanWin) fields.window = cleanWin;
      if (rawOrder) fields.stage_order = rawOrder;
      Object.assign(fields, { output: loc.snc ? `产出/${rel}/${base}` : `${OUTPUT_ROOT}/${cat}/${base}`, created: today(), updated: today() });
      return setFields(`# ${base}\n\n${detail}${detail && !detail.endsWith('\n') ? '\n' : ''}`, fields);
    });
  }

  async createBluxTask({ name, cat, summary, due, cleanWin, rawOrder, detail }) {
    const group = cat.slice(BLUX_CAT_PREFIX.length);
    if (!group || group.includes('/')) throw new Error('BluxOb 分类无效，请选择具体的 BluxOb 项目。');
    const env = await this.getBluxEnv();
    if (!env?.root) throw new Error('找不到 BluxOb 库目录，无法新建卡片。');
    const { fs, path, root } = env;
    const constants = require('node:fs').constants;
    const openCreate = constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | (constants.O_NOFOLLOW || 0);
    const buildContent = (base, output) => {
      const fields = { type: 'todo', status: 'todo', category: group, summary: summary.trim() };
      if (due) fields.due = due;
      if (cleanWin) fields.window = cleanWin;
      if (rawOrder) fields.stage_order = rawOrder;
      if (output) fields.output = output;
      Object.assign(fields, { created: today(), updated: today() });
      return setFields(`# ${base}\n\n${detail}${detail && !detail.endsWith('\n') ? '\n' : ''}`, fields);
    };
    if (group === '待办' || group === '代办') {
      const dirInfo = await assertNoSymlinks(root, group, fs, path);
      if (!dirInfo.stat) await fs.mkdir(dirInfo.full);
      else if (!dirInfo.stat.isDirectory()) throw new Error('BluxOb 目录位置被文件占用：' + group);
      for (let n = 1; ; n++) {
        const base = n === 1 ? name : `${name} ${n}`;
        const rel = `${group}/${base}.md`;
        const { full } = await assertNoSymlinks(root, rel, fs, path);
        let fh;
        try { fh = await fs.open(full, openCreate, 0o644); }
        catch (err) { if (err.code === 'EEXIST') continue; throw err; }
        try { await fh.writeFile(buildContent(base, ''), 'utf8'); }
        finally { await fh.close(); }
        return { path: BLUX_PREFIX + rel, basename: base, extension: 'md' };
      }
    }
    const projInfo = await assertNoSymlinks(root, `项目/${group}`, fs, path);
    if (!projInfo.stat?.isDirectory()) throw new Error('BluxOb 中不存在该项目目录：' + group);
    const taskRootRel = `项目/${group}/任务`;
    const taskRootInfo = await assertNoSymlinks(root, taskRootRel, fs, path);
    if (!taskRootInfo.stat) await fs.mkdir(taskRootInfo.full);
    else if (!taskRootInfo.stat.isDirectory()) throw new Error('BluxOb 任务目录位置被文件占用：' + taskRootRel);
    for (let n = 1; ; n++) {
      const base = n === 1 ? name : `${name} ${n}`;
      const relDir = `${taskRootRel}/${base}`;
      const dirFull = path.join(taskRootInfo.full, base);
      try { await fs.mkdir(dirFull); }
      catch (err) { if (err.code === 'EEXIST') continue; throw err; }
      const rel = `${relDir}/${base}.md`;
      const full = path.join(dirFull, `${base}.md`);
      let fh;
      try {
        fh = await fs.open(full, openCreate, 0o644);
        await fh.writeFile(buildContent(base, `${relDir}/产出`), 'utf8');
      } finally {
        await fh?.close();
      }
      return { path: BLUX_PREFIX + rel, basename: base, extension: 'md' };
    }
  }

  async createUniqueNote(folder, name, render) {
    for (let n = 1; ; n++) {
      const base = n === 1 ? name : `${name} ${n}`;
      const path = `${folder}/${base}.md`;
      if (this.app.vault.getAbstractFileByPath(path)) continue;
      try { return await this.app.vault.create(path, render(base)); }
      catch (error) {
        // A second create can claim the same name while the first write awaits.
        if (!this.app.vault.getAbstractFileByPath(path)) throw error;
      }
    }
  }

  // 产出目录：按需建，返回路径。
  async ensureOutput(todo) {
    if (!safePath(todo.output, OUTPUT_ROOT) && !safePath(todo.output, SNC_OUTPUT)) throw new Error('产出路径必须在 Agent/2-Agent生成 或 SnC/产出 下，且不能包含跳转目录。');
    await this.ensureFolder(todo.output);
    return todo.output;
  }

  async createOutput(todo, { title, detail = '' }) {
    const name = `${today()}-${cleanName(title)}`;
    if (typeof detail !== 'string' || detail.includes('\0')) throw new Error('详细描述必须是文本，且不能包含 NUL 字符。');
    // SnC 内部链接只写文件名（见 SnC/AGENTS.md）。
    const file = this.file(todo.path), source = rootOf(file.path) === SNC_ROOT ? file.path.split('/').pop().replace(/\.md$/i, '') : file.path.replace(/\.md$/i, '');
    if (/[\[\]|#^]/.test(source)) throw new Error('待办路径含有链接保留符号，请先重命名卡片。');
    const folder = await this.ensureOutput(todo);
    return this.createUniqueNote(folder, name, base =>
      setFields(`# ${base}\n\n来源待办：[[${source}]]\n\n${detail}${detail && !detail.endsWith('\n') ? '\n' : ''}`,
        { type: 'todo-output', status: 'draft', created: today(), updated: today() }));
  }

  async setCanvas(todo, canvasPath = '') {
    const clean = canvasPath ? validCanvasPath(canvasPath) : '';
    if (canvasPath && !clean) throw new Error('画布路径必须位于 Excalidraw/ 目录下且为 .excalidraw.md 文件。');
    await this.processCard(todo.path, raw => setFields(raw, { canvas: clean, updated: today() }));
    todo.canvas = clean;
    todo.updated = today();
    return clean;
  }

  async ensureCanvas(todo) {
    if (!todo?.path) throw new Error('待办卡片无效。');
    const vault = this.app.vault;
    const existingBound = validCanvasPath(todo.canvas);
    let target = existingBound;
    if (!target) {
      const base = cleanName(todo.title || todo.name || '未命名');
      await this.ensureFolder(EXCALIDRAW_TODO_ROOT);
      for (let n = 1; ; n++) {
        const name = n === 1 ? base : `${base} ${n}`;
        const candidate = `${EXCALIDRAW_TODO_ROOT}/${name}.excalidraw.md`;
        if (!vault.getAbstractFileByPath(candidate)) {
          target = candidate;
          break;
        }
      }
    }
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
    const updatedCard = existingBound !== target;
    if (updatedCard) await this.setCanvas(todo, target);
    return { path: target, created, updatedCard };
  }
}


function bluxVaultCandidates(registry, path) {
  const matches = Object.values(registry?.vaults || {})
    .map(v => v?.path)
    .filter(p => typeof p === 'string' && path.isAbsolute(p) && path.basename(p) === 'BluxOb');
  return [...new Set(matches)];
}
function bluxVaultFromRegistry(registry, path) {
  const unique = bluxVaultCandidates(registry, path);
  return unique.length === 1 ? unique[0] : null;
}
function bluxHref(relative) {
  if (typeof relative !== 'string' || relative.split('/').some(x => !x || x === '.' || x === '..' || x.includes('\\')) || /[\x00-\x1f\u2028\u2029]/.test(relative) || !/\.md$/i.test(relative)) throw new Error('BluxOb 卡片路径无效');
  return 'obsidian://open?vault=BluxOb&file=' + encodeURIComponent(relative);
}
async function assertNoSymlinks(root, rel, fs, path) {
  const rootResolved = path.resolve(root);
  const rootStat = await fs.lstat(rootResolved).catch(e => { if (e.code === 'ENOENT') return null; throw e; });
  if (!rootStat?.isDirectory() || rootStat.isSymbolicLink()) throw new Error('BluxOb 库目录不可用。');
  let cur = rootResolved;
  const parts = rel.split('/');
  for (let i = 0; i < parts.length; i++) {
    cur = path.join(cur, parts[i]);
    if (!cur.startsWith(rootResolved + path.sep)) throw new Error('BluxOb 卡片路径越界。');
    const st = await fs.lstat(cur).catch(e => { if (e.code === 'ENOENT') return null; throw e; });
    if (!st) return { full: cur, stat: null };
    if (st.isSymbolicLink()) throw new Error('拒绝读写软链接路径：' + rel);
    if (i < parts.length - 1 && !st.isDirectory()) throw new Error('BluxOb 目录结构异常：' + rel);
    if (i === parts.length - 1 && !st.isFile() && !st.isDirectory()) throw new Error('BluxOb 路径类型不支持：' + rel);
  }
  const finalStat = await fs.lstat(cur);
  return { full: cur, stat: finalStat };
}
function parseBluxTodo(rel, raw, group, projectTask) {
  const { fields, body } = splitFrontmatter(raw);
  const base = rel.split('/').pop().replace(/\.md$/i, '');
  const titleFromPath = base.replace(/ - Deck \d+$/, '');
  const heading = body.match(/^#\s+(.+?)\s*$/m)?.[1]?.trim() || '';
  if (!heading && fields.type !== 'todo' && fields.type !== 'task') return null;
  if (!projectTask && fields.type !== 'todo' && fields.type !== 'task') return null;
  const status = fields.status === 'delete' ? 'archived' : STATUSES.includes(fields.status) ? fields.status : 'todo';
  const category = BLUX_CAT_PREFIX + group;
  const detailBody = body.replace(/^#[ \t]+[^\r\n]*(?:\r?\n|$)/m, '');
  const detail = detailBody.trim() ? detailBody : '';
  const summaryFallback = detail.split(/\r?\n/).find(l => l.trim() && !/^#{1,6}\s/.test(l.trim())) || detail.split(/\r?\n/).find(l => l.trim()) || '';
  const output = fields.output || (projectTask ? rel.split('/').slice(0, -1).join('/') + '/产出' : '');
  return {
    path: BLUX_PREFIX + rel,
    external: 'bluxob',
    bluxRel: rel,
    href: bluxHref(rel),
    name: base,
    title: heading || titleFromPath,
    status,
    category,
    domain: domainOf(category),
    summary: fields.summary || summaryFallback,
    due: validDue(fields.due),
    window: validWindow(fields.window),
    stageOrder: validOrder(fields.stage_order),
    order: validOrder(fields.order),
    bucket: BUCKET_IDS.includes(fields.bucket) ? fields.bucket : '',
    importance: validImportance(fields.importance),
    urgency: validImportance(fields.urgency),
    label: /^[\w-]{1,40}$/.test(fields.label || '') ? fields.label : '',
    code: fields.code || '',
    priority: fields.priority === 'high' ? 'high' : '',
    output,
    canvas: validCanvasPath(fields.canvas),
    created: fields.created || '',
    updated: fields.updated || '',
    detail
  };
}
async function readBluxTasks(root, fs, path, cache = null) {
  if (!root) return { available: false, tasks: [] };
  const tasks = [], seen = new Set();
  const constants = require('node:fs').constants;
  const readFlags = constants.O_RDONLY | (constants.O_NOFOLLOW || 0);
  const dir = async p => {
    const st = await fs.lstat(p).catch(e => { if (e.code === 'ENOENT') return null; throw e; });
    return Boolean(st?.isDirectory() && !st.isSymbolicLink());
  };
  const files = async p => await dir(p) ? await fs.readdir(p, { withFileTypes: true }) : [];
  if (!await dir(root)) return { available: false, tasks: [] };
  const add = async (rel, group, projectTask) => {
    if (seen.has(rel)) return;
    const file = path.join(root, ...rel.split('/'));
    const st = await fs.lstat(file).catch(e => { if (e.code === 'ENOENT') return null; throw e; });
    if (!st?.isFile() || st.isSymbolicLink()) return;
    const sig = Number.isFinite(st.mtimeMs) && Number.isFinite(st.size) ? `${st.mtimeMs}:${st.size}` : '';
    const hit = cache && sig ? cache.get(rel) : null;
    if (hit && hit.sig === sig) {
      seen.add(rel);
      tasks.push({ ...hit.task });
      return;
    }
    const fh = await fs.open(file, readFlags);
    let raw;
    try {
      const len = Math.min(st.size || 0, BLUX_MAX_BYTES);
      const buf = Buffer.alloc(len);
      let read = 0;
      while (read < len) {
        const { bytesRead } = await fh.read(buf, read, len - read, read);
        if (!bytesRead) break;
        read += bytesRead;
      }
      raw = buf.subarray(0, read).toString('utf8');
    } finally {
      await fh.close();
    }
    const parsed = parseBluxTodo(rel, raw, group, projectTask);
    if (!parsed) {
      cache?.delete(rel);
      return;
    }
    if (cache && sig) cache.set(rel, { sig, task: parsed });
    seen.add(rel);
    tasks.push({ ...parsed });
  };
  const projectRoot = path.join(root, '项目');
  for (const project of await files(projectRoot)) {
    if (!project.isDirectory() || project.isSymbolicLink?.()) continue;
    const rel = '项目/' + project.name + '/任务', taskRoot = path.join(root, ...rel.split('/'));
    for (const card of await files(taskRoot)) {
      if (!card.isDirectory() || card.isSymbolicLink?.() || card.name.startsWith('.')) continue;
      await add(rel + '/' + card.name + '/' + card.name + '.md', project.name, true);
    }
  }
  for (const inbox of ['代办', '待办']) {
    for (const entry of await files(path.join(root, inbox))) {
      if (entry.isSymbolicLink?.()) continue;
      if (entry.isFile() && entry.name.endsWith('.md')) await add(inbox + '/' + entry.name, inbox, false);
      if (entry.isDirectory() && !entry.name.startsWith('.')) {
        for (const note of await files(path.join(root, inbox, entry.name))) {
          if (note.isFile() && !note.isSymbolicLink?.() && note.name.endsWith('.md')) await add(inbox + '/' + entry.name + '/' + note.name, entry.name, false);
        }
      }
    }
  }
  if (cache) for (const key of cache.keys()) if (!seen.has(key)) cache.delete(key);
  tasks.sort((a, b) => a.category.localeCompare(b.category, 'zh-CN') || a.title.localeCompare(b.title, 'zh-CN'));
  return { available: true, tasks };
}
async function resolveBluxVaultRoot(fs, path, os) {
  if (typeof process === 'undefined' || !['darwin', 'win32', 'linux'].includes(process.platform)) return null;
  const dir = process.platform === 'darwin'
    ? path.join(os.homedir(), 'Library', 'Application Support')
    : process.platform === 'win32'
      ? process.env.APPDATA
      : (process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'));
  if (!dir) return null;
  const registry = JSON.parse(await fs.readFile(path.join(dir, 'obsidian', 'obsidian.json'), 'utf8'));
  const candidates = bluxVaultCandidates(registry, path);
  if (candidates.length === 1) return candidates[0];
  if (candidates.length > 1) {
    const live = [];
    for (const candidate of candidates) {
      const st = await fs.lstat(candidate).catch(() => null);
      if (st?.isDirectory() && !st.isSymbolicLink()) live.push(candidate);
    }
    if (live.length === 1) return live[0];
  }
  return null;
}
async function listBluxObTasks() {
  if (typeof process === 'undefined' || !['darwin', 'win32', 'linux'].includes(process.platform)) return { available: false, tasks: [] };
  try {
    const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os');
    return await readBluxTasks(await resolveBluxVaultRoot(fs, path, os), fs, path);
  } catch (err) {
    return { available: false, tasks: [], error: err?.code || 'unavailable' };
  }
}

module.exports = { BLUX_PREFIX, BLUX_CAT_PREFIX, isBluxPath, isBluxCategory, bluxRelative, bluxVaultFromRegistry, bluxHref, parseBluxTodo, readBluxTasks, listBluxObTasks, SNC_ROOT, rootOf, TodoData, parseTodo, setFields, sortTodos, sortByPriority, urgencyOf, importanceOf, domainOf, buildTimelineEntries, parseWindowAnchor, validWindow, validCanvasPath, EXCALIDRAW_ROOT, EXCALIDRAW_TODO_ROOT, BLANK_EXCALIDRAW_TEMPLATE, DOMAINS, BUCKETS, STATUSES, STATUS_LABEL, ROOT, OUTPUT_ROOT };

return module.exports; })();
const __resourceData = (() => { const module = {exports:{}};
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

return module.exports; })();
const __ideaData = (() => { const module = {exports:{}};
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

return module.exports; })();
const __kgraphData = (() => { const module = {exports:{}};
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

return module.exports; })();
const __mindmap = (() => { const module = {exports:{}};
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

return module.exports; })();
const __journalData = (() => { const module = {exports:{}};
'use strict';

const ROOTS = { journal: '日志', phd: '2-Areas/学业/读博日记', love: '2-Areas/生活系统/恋爱日记' };
// 旧版单文件读博日记的路径来自本地 private.json（legacyPhdPath），仓库里不写真实文件名。
const TEMPLATES = { phd: 'Obsidian/模板/读博日记模板', love: 'Obsidian/模板/恋爱日记模板' };
function localToday() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T12:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function requireDate(value) { if (!validDate(value)) throw new Error('日期必须是有效的 YYYY-MM-DD。'); return value; }
function kindRoot(kind) { if (!Object.hasOwn(ROOTS, kind)) throw new Error('不支持此日记类型。'); return ROOTS[kind]; }
function filenameDate(name) { const value = name.match(/^(\d{4}-\d{2}-\d{2})(?!\d)/)?.[1]; return validDate(value) ? value : null; }
function safeSegments(path, allowEmpty = false) {
  if (typeof path !== 'string' || (!path && !allowEmpty) || /[\\\x00-\x1f<>:"|?*]/.test(path) || path.startsWith('/') || path.endsWith('/')) return false;
  return path === '' || !path.split('/').some(part => !part || part.startsWith('.') || /[. ]$/.test(part) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part));
}
function allowedFile(file) {
  return !file.path.split('/').some(part => part.startsWith('.') || /^(密钥|凭据|secrets?|credentials?|attachments|附件)$/i.test(part)) && !/^(README|index|home)$/i.test(file.basename) && !/(主页|导航|索引)$/.test(file.basename);
}
function stripFrontmatter(raw) { return raw.replace(/^\uFEFF?---\s*\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)\s*(?:\r?\n|$)/, '').replace(/^---\s*\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)\s*(?:\r?\n|$)/, ''); }

function journalText(raw) {
  const text = stripFrontmatter(String(raw ?? ''))
    .replace(/^\s*```dr-shi-journal-links[^\n]*\n[\s\S]*?^\s*```\s*$/gm, '')
    .replace(/%%[\s\S]*?%%/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/!\[\[[^\]]*\]\]/g, '〔图片或附件〕')
    .replace(/!\[[^\]]*\]\((?:[^()\n]|\([^()]*\))*\)/g, '〔图片或附件〕')
    .replace(/^\s*(?:`{3,}|~{3,}).*$/gm, '')
    .split(/\r?\n/).filter(line => {
      const compact = line.trim();
      if (!compact || /^(?:[-*_]\s*){3,}$/.test(compact)) return false;
      if (/^(?:[-+*]|\d+[.)])(?:\s+\[[ xX]\])?\s*$/.test(compact)) return false;
      if (/^>\s*(?:\[!NOTE\]\s*今天的特殊之处|[-*]?\s*|不必写完整的一天。留下一点只有今天才有的东西。)$/.test(compact)) return false;
      if (compact.startsWith('[') && compact.includes('obsidian://dr-shi-life') && !compact.replace(/\[[^\]]+\]\(obsidian:\/\/dr-shi-life[^)]*\)|\[\[[^\]]+\]\]/g, '').replace(/[·|｜\s]/g, '')) return false;
      if (/^(?:记录今天的经历、想法与感受。|在这里写下今天的经历、想法与感受。|从这里开始记录。)$/.test(compact)) return false;
      // Navigation-only diary toolbars contain links plus separators and no prose.
      const links = [...compact.matchAll(/\[\[([^\]]+)\]\]/g)].map(m => m[1].split('|').pop());
      const remainder = compact.replace(/\[\[[^\]]+\]\]/g, '').replace(/[|｜·•←→\s]/g, '');
      return !(links.length > 0 && !remainder && links.every(label => /(?:日记主页|人生管理|昨天|今天|明天|前一天|后一天|返回首页|返回日历|日历)/.test(label)));
    }).map((line, index, lines) => {
      const heading = line.match(/^\s*#{1,6}\s+(.+?)\s*#*\s*$/);
      if (!heading) return line;
      const title = heading[1];
      if (/^(?:Log|Todo|思考|日记|读博日记|恋爱日记|今天的特殊之处|记录|今日记录|今日|今天|日期|\d{4}-\d{2}-\d{2}(?:\s.*)?)$/i.test(title)) return '';
      const next = lines[index + 1];
      return next && !/^\s*#{1,6}\s/.test(next) ? title : '';
    }).join('\n')
    .replace(/\[\[([^\]]+)\]\]/g, (_, target) => target.includes('|') ? target.slice(target.indexOf('|') + 1) : target.split('/').pop().replace(/\.md(?=#|$)/i, ''))
    .replace(/\[([^\]]+)\]\((?:[^()\s]|\([^()]*\))*(?:\s+"[^"]*")?\)/g, '$1');
  return text.trim();
}

function journalExcerpt(text, query = '', length = 180) {
  const characters = Array.from(String(text ?? '').replace(/\s+/g, ' ').trim());
  const limit = Number.isFinite(length) ? Math.max(1, Math.floor(length)) : 180;
  let start = 0;
  if (query) {
    const joined = characters.join('');
    const found = joined.toLocaleLowerCase().indexOf(String(query).trim().toLocaleLowerCase());
    if (found >= 0) start = Math.max(0, Array.from(joined.slice(0, found)).length - Math.floor(limit / 3));
  }
  return (start ? '…' : '') + characters.slice(start, start + limit).join('') + (start + limit < characters.length ? '…' : '');
}

function defaultFormat(date, format) {
  const [year, month, day] = date.split('-');
  return format.replace(/YYYY|MM|DD/g, token => ({ YYYY: year, MM: month, DD: day })[token]);
}
function noteFrontmatter(raw, kind, date) {
  const match = raw.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)(?:\r?\n|$)/) || raw.match(/^---\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)(?:\r?\n|$)/);
  let fields = [];
  if (match) {
    const lines = match[1].split(/\r?\n/);
    let skip = false;
    for (const line of lines) {
      if (/^(type|status|date|created|updated)\s*:/.test(line)) { skip = true; continue; }
      if (skip && (/^\s/.test(line) || !line)) continue;
      skip = false; fields.push(line);
    }
  }
  const today = localToday();
  return `---\ntype: ${kind}-journal\nstatus: active\ndate: ${date}\ncreated: ${today}\nupdated: ${today}\n${fields.length ? fields.join('\n') + '\n' : ''}---\n${match ? raw.slice(match[0].length) : raw}`;
}

class JournalData {
  constructor(app, { getDailySettings, formatDate, legacyPhd = '' } = {}) {
    this.app = app;
    this.legacyPhd = legacyPhd;
    this.getDailySettings = getDailySettings || (() => ({}));
    this.formatDate = formatDate || defaultFormat;
    this.cache = new Map();
  }

  invalidate(path) { if (path === undefined) this.cache.clear(); else this.cache.delete(path); }

  metadata(kind, allowFuture = false) {
    const root = kindRoot(kind);
    const today = localToday();
    return this.app.vault.getMarkdownFiles().filter(file => (file.path.startsWith(root + '/') || (kind === 'phd' && !!this.legacyPhd && file.path === this.legacyPhd)) && allowedFile(file)).map(file => {
      const name = file.basename ?? file.path.split('/').pop().replace(/\.md$/i, '');
      let date = filenameDate(name);
      if (kind !== 'journal') {
        const explicit = this.app.metadataCache?.getFileCache?.(file)?.frontmatter?.date;
        if (validDate(explicit)) date = explicit;
      }
      if (this.legacyPhd && file.path === this.legacyPhd) date = null;
      return { file, path: file.path, name, date, mtime: Number(file.stat?.mtime) || 0 };
    }).filter(entry => (kind !== 'journal' || entry.date) && (allowFuture || !entry.date || entry.date <= today));
  }

  async list(kind, { onscan, tolerateReadErrors = false } = {}) {
    const metadata = this.metadata(kind);
    const started = Date.now();
    let done = 0;
    const progress = () => { if (typeof onscan === 'function') onscan({ done, total: metadata.length, percent: metadata.length ? Math.round(done / metadata.length * 100) : 100, elapsedMs: Date.now() - started }); };
    progress();
    const timer = typeof onscan === 'function' ? setInterval(progress, 1000) : null;
    const result = [];
    try {
      for (let index = 0; index < metadata.length; index += 8) {
        const batch = await Promise.all(metadata.slice(index, index + 8).map(async entry => {
          const { file, ...info } = entry;
          const signature = `${file.stat?.mtime}:${file.stat?.size}`;
          let cached = this.cache.get(entry.path);
          if (!cached || cached.signature !== signature) {
            let raw;
            try { raw = await this.app.vault.read(file); }
            catch (error) {
              const message = `读取日记失败：${entry.path}（${error?.message || error}）`;
              this.cache.delete(entry.path);
              if (!tolerateReadErrors) throw new Error(message);
              done++;
              return { ...info, text: '', excerpt: '', empty: false, error: message };
            }
            const text = journalText(raw);
            cached = { signature, text, excerpt: journalExcerpt(text), empty: !text.trim() };
            this.cache.set(entry.path, cached);
          }
          done++;
          return { ...info, text: cached.text, excerpt: cached.excerpt, empty: cached.empty };
        }));
        result.push(...batch); progress();
      }
    } finally { if (timer !== null) clearInterval(timer); }
    result.sort((a, b) => (a.date && b.date ? b.date.localeCompare(a.date) : Number(!!b.date) - Number(!!a.date)) || b.mtime - a.mtime || a.path.localeCompare(b.path));
    return result;
  }

  day(date) {
    requireDate(date);
    return Object.fromEntries(Object.keys(ROOTS).map(kind => [kind, this.metadata(kind, true).filter(entry => entry.date === date).map(({ file, ...entry }) => entry)]));
  }

  async ensureFolder(root) {
    const vault = this.app.vault;
    let current = '';
    for (const part of root.split('/').filter(Boolean)) {
      current += (current ? '/' : '') + part;
      let folder = vault.getAbstractFileByPath(current);
      if (!folder) {
        try { await vault.createFolder(current); }
        catch (error) { if (!Array.isArray(vault.getAbstractFileByPath(current)?.children)) throw error; }
        folder = vault.getAbstractFileByPath(current);
      }
      if (!Array.isArray(folder?.children)) throw new Error(`目录被同名文件占用：${current}`);
    }
  }

  async create(kind, date, title = '') {
    kindRoot(kind); requireDate(date);
    if (typeof title !== 'string' || /[\r\n\u2028\u2029]/.test(title)) throw new Error('日记标题必须是单行文本。');
    const clean = title.trim();
    if (clean && (!safeSegments(clean) || clean.includes('/'))) throw new Error('日记标题含非法文件名字符。');
    const vault = this.app.vault;
    let path, template;
    if (kind === 'journal') {
      const old = this.day(date).journal[0];
      if (old) return vault.getAbstractFileByPath(old.path);
      const supplied = await this.getDailySettings();
      const settings = { folder: '日志', format: 'YYYY/MM/YYYY-MM-DD', template: 'Obsidian/日记模板', ...supplied };
      if (!safeSegments(settings.folder, true)) throw new Error('日记目录设置含不安全路径。');
      const formatted = this.formatDate(date, settings.format);
      if (!safeSegments(formatted)) throw new Error('日记日期格式生成了不安全路径。');
      path = `${settings.folder ? settings.folder + '/' : ''}${formatted.replace(/\.md$/i, '')}.md`;
      template = settings.template;
    } else {
      path = `${ROOTS[kind]}/${date}${clean ? ' ' + clean : ''}.md`;
      template = TEMPLATES[kind];
    }
    const existing = vault.getAbstractFileByPath(path);
    if (existing) { if (existing.extension === 'md') return existing; throw new Error('目标路径被目录占用。'); }
    let raw = '';
    if (template) {
      if (!safeSegments(template)) throw new Error('日记模板设置含不安全路径。');
      const source = vault.getAbstractFileByPath(template.replace(/\.md$/i, '') + '.md');
      if (!source || source.extension !== 'md') throw new Error(`找不到日记模板：${template}`);
      raw = await vault.read(source);
    }
    raw = raw.replace(/\{\{date(?::([^}]+))?\}\}/g, (_, format) => this.formatDate(date, format || 'YYYY-MM-DD'))
      .replace(/\{\{time(?::([^}]+))?\}\}/g, (_, format) => {
        const now = new Date();
        const tokens = { HH: String(now.getHours()).padStart(2, '0'), mm: String(now.getMinutes()).padStart(2, '0'), ss: String(now.getSeconds()).padStart(2, '0') };
        return (format || 'HH:mm').replace(/HH|mm|ss/g, token => tokens[token]);
      });
    if (kind !== 'journal') raw = noteFrontmatter(raw, kind, date);
    const folder = path.split('/').slice(0, -1).join('/');
    await this.ensureFolder(folder);
    try { const file = await vault.create(path, raw); this.invalidate(path); return file; }
    catch (error) { const winner = vault.getAbstractFileByPath(path); if (winner?.extension === 'md') return winner; throw error; }
  }
}

module.exports = { JournalData, journalText, journalExcerpt };

return module.exports; })();
const __collectionData = (() => { const module = {exports:{}};
'use strict';

const ROOT = '0-Inbox/信息收集';
const OWNED = new Set(['title', 'url', 'tags', 'updated']);
const FIELDS = new Set(['type', 'status', 'title', 'url', 'tags', 'created', 'updated']);

function normalizeCollectionURL(value) {
  if (typeof value !== 'string' || /[\x00-\x20\x7f-\x9f\u2028\u2029]/.test(value.trim()) || /[\x00-\x1f\x7f-\x9f\u2028\u2029]/.test(value)) throw new Error('链接必须是有效的 HTTP(S) 地址，不能含空格或控制字符。');
  let clean = value.trim();
  if (/^www\./i.test(clean)) clean = 'https://' + clean;
  if (!/^https?:\/\//i.test(clean) || clean.includes('\\')) throw new Error('链接只支持完整的 http:// 或 https:// 地址。');
  let url;
  try { url = new URL(clean); } catch (_) { throw new Error('链接格式无效。'); }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password || /^https?:\/\/[^/?#]*@/i.test(clean)) throw new Error('链接只支持 HTTP(S)，且不能包含用户名或密码。');
  return url.href;
}
function titleFor(url) {
  const parsed = new URL(url);
  let path = parsed.pathname;
  try { path = decodeURIComponent(path); } catch (_) { /* Keep escaped path as text. */ }
  return parsed.hostname + (path === '/' ? '' : path);
}
function tagsValue(value) {
  if (!Array.isArray(value) || value.some(tag => typeof tag !== 'string' || /[\x00-\x1f\x7f]/.test(tag))) throw new Error('标签必须是文本数组，不能包含控制字符。');
  return [...new Set(value.map(tag => tag.trim().replace(/^#+/, '').trim()).filter(Boolean))];
}
function values(input = {}) {
  const url = normalizeCollectionURL(input.url);
  const title = input.title === undefined ? '' : input.title;
  const notes = input.notes === undefined ? '' : input.notes;
  if (typeof title !== 'string' || title.includes('\0')) throw new Error('标题必须是文本，不能含 NUL 字符。');
  if (typeof notes !== 'string' || notes.includes('\0')) throw new Error('笔记必须是文本，不能含 NUL 字符。');
  return { url, title: title.trim() || titleFor(url), notes, tags: tagsValue(input.tags === undefined ? [] : input.tags) };
}
function allowedPath(path) {
  if (typeof path !== 'string' || !path.startsWith(ROOT + '/')) return false;
  const name = path.slice(ROOT.length + 1);
  return /^[^/\\\x00-\x1f<>:"|?*]+\.md$/i.test(name) && !name.startsWith('.') && !/^(?:README|index|home)\.md$/i.test(name);
}
function scalar(text, name) {
  const clean = text.trim();
  if (!clean) return '';
  if (clean.startsWith('"')) {
    const match = clean.match(/^("(?:[^"\\]|\\.)*")(?:\s+#.*)?$/);
    try { if (match) { const parsed = JSON.parse(match[1]); if (typeof parsed === 'string') return parsed; } } catch (_) { /* Surface malformed YAML. */ }
    throw new Error(name + ' 字段的引号格式无效。');
  }
  if (clean.startsWith("'")) {
    const match = clean.match(/^'((?:[^']|'')*)'(?:\s+#.*)?$/);
    if (match) return match[1].replace(/''/g, "'");
    throw new Error(name + ' 字段的引号格式无效。');
  }
  const plain = clean.replace(/\s+#.*$/, '').trim();
  if (/^[|>{[&*!%@\x60]/.test(plain) || /:\s/.test(plain) || /^(?:null|~)$/i.test(plain)) throw new Error(name + ' 字段需使用单行文本或引号文本。');
  return plain;
}
function parts(raw) {
  if (typeof raw !== 'string' || raw.includes('\0')) throw new Error('文件内容无效或包含 NUL 字符。');
  const open = raw.match(/^\uFEFF?---[ \t]*(\r\n|\n)/);
  if (!open) throw new Error('缺少 YAML 属性区。');
  const rows = [], pattern = /([^\r\n]*)(\r\n|\n|$)/g;
  pattern.lastIndex = open[0].length;
  let match, close;
  while ((match = pattern.exec(raw))) {
    if (/^(?:---|\.\.\.)[ \t]*$/.test(match[1])) { close = { start: match.index, end: pattern.lastIndex, raw: match[0] }; break; }
    rows.push({ text: match[1], raw: match[0], start: match.index, end: pattern.lastIndex });
    if (!match[0] || !match[2]) break;
  }
  if (!close) throw new Error('YAML 属性区没有结束标记。');
  const nodes = [];
  let node;
  for (const row of rows) {
    const key = row.text.match(/^(?!-[ \t])([^ \t:#][^:\r\n]*?)[ \t]*:(.*)$/);
    if (key) { node = { key: scalar(key[1], '属性名称'), value: key[2], row, children: [] }; nodes.push(node); }
    else if (!row.text.trim() || /^[ \t]*#/.test(row.text)) { if (node) node.children.push(row); }
    else if (node && (/^[ \t]/.test(row.text) || /^-[ \t]/.test(row.text))) node.children.push(row);
    else throw new Error('YAML 属性区存在无法识别的行。');
  }
  return { open: open[0], eol: open[1], rows, nodes, close, notes: raw.slice(close.end) };
}
function nodeValue(node) {
  const meaningful = node.children.filter(row => row.text.trim() && !/^[ \t]*#/.test(row.text));
  if (node.key === 'tags') {
    if (node.value.trim() && !node.value.trim().startsWith('#')) {
      if (meaningful.length) throw new Error('tags 字段不能同时使用行内和分行列表。');
      const clean = node.value.trim();
      let tags;
      try { tags = JSON.parse(clean); } catch (_) {
        const flow = clean.match(/^\[(.*)\](?:\s+#.*)?$/);
        if (!flow || /["'[\]{}]/.test(flow[1])) throw new Error('tags 字段格式无效。');
        tags = flow[1].trim() ? flow[1].split(',').map(item => scalar(item, 'tags')) : [];
      }
      return tagsValue(tags);
    }
    return tagsValue(meaningful.map(row => {
      const match = row.text.match(/^[ \t]*-[ \t]+(.*)$/);
      if (!match) throw new Error('tags 字段必须是文本列表。');
      return scalar(match[1], 'tags');
    }));
  }
  if (meaningful.length) throw new Error(node.key + ' 字段需使用单行文本或引号文本。');
  return scalar(node.value, node.key);
}
function timestamp(value, field) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T|\s)\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value))) throw new Error(field + ' 时间无效或缺失。');
  const day = value.slice(0, 10);
  if (new Date(day + 'T00:00:00Z').toISOString().slice(0, 10) !== day) throw new Error(field + ' 时间无效。');
  return value;
}
function parse(path, raw) {
  const header = parts(raw), fields = Object.create(null);
  for (const node of header.nodes) {
    if (!FIELDS.has(node.key)) continue;
    if (Object.hasOwn(fields, node.key)) throw new Error(node.key + ' 属性重复。');
    fields[node.key] = nodeValue(node);
  }
  if (fields.type !== 'collection') throw new Error('type 属性必须为 collection。');
  const clean = values({ url: fields.url, title: fields.title, notes: header.notes, tags: fields.tags });
  return { path, raw, ...clean, created: timestamp(fields.created, 'created'), updated: timestamp(fields.updated, 'updated') };
}
function failure(path, raw, error) {
  return { path, raw, title: path.split('/').pop().replace(/\.md$/i, ''), url: '', notes: '', tags: [], created: '', updated: '', error: '读取信息收集失败：' + path + '（' + (error?.message || error) + '）' };
}
function fieldsText(clean, updated, eol) {
  return 'title: ' + JSON.stringify(clean.title) + eol + 'url: ' + JSON.stringify(clean.url) + eol + 'tags: ' + JSON.stringify(clean.tags) + eol + 'updated: ' + updated + eol;
}

class CollectionData {
  constructor(app) { this.app = app; }
  async list({ onscan } = {}) {
    const vault = this.app.vault;
    const files = vault.getMarkdownFiles().filter(file => allowedPath(file.path));
    let done = 0;
    const started = Date.now(), result = [];
    const progress = () => { if (typeof onscan === 'function') onscan({ done, total: files.length, percent: files.length ? Math.round(done / files.length * 100) : 100, elapsedMs: Date.now() - started }); };
    progress();
    const timer = typeof onscan === 'function' ? setInterval(progress, 1000) : null;
    try {
      for (let offset = 0; offset < files.length; offset += 8) {
        const batch = await Promise.all(files.slice(offset, offset + 8).map(async file => {
          let raw = '';
          try { raw = await vault.read(file); return parse(file.path, raw); }
          catch (error) { return failure(file.path, raw, error); }
          finally { done++; }
        }));
        result.push(...batch); progress();
      }
    } finally { if (timer !== null) clearInterval(timer); }
    return result.sort((a, b) => Number(!!a.error) - Number(!!b.error) || ((Date.parse(b.created) || 0) - (Date.parse(a.created) || 0)) || a.path.localeCompare(b.path));
  }
  async ensureFolder() {
    const vault = this.app.vault;
    let path = '';
    for (const segment of ROOT.split('/')) {
      path += (path ? '/' : '') + segment;
      let folder = vault.getAbstractFileByPath(path);
      if (!folder) {
        try { await vault.createFolder(path); }
        catch (error) { if (!Array.isArray(vault.getAbstractFileByPath(path)?.children)) throw error; }
        folder = vault.getAbstractFileByPath(path);
      }
      if (!Array.isArray(folder?.children)) throw new Error('信息收集目录被同名文件占用：' + path);
    }
  }
  async create(input) {
    const clean = values(input);
    await this.ensureFolder();
    const now = new Date().toISOString(), stem = now.replace(/[:.]/g, '-');
    const raw = '---\ntype: collection\nstatus: active\ncreated: ' + now + '\n' + fieldsText(clean, now, '\n') + '---\n' + clean.notes;
    const vault = this.app.vault;
    for (let attempt = 0; attempt < 64; attempt++) {
      const suffix = attempt ? '-' + Math.random().toString(36).slice(2, 10) + '-' + attempt : '';
      const path = ROOT + '/' + stem + suffix + '.md';
      if (vault.getAbstractFileByPath(path)) continue;
      try { await vault.create(path, raw); return parse(path, raw); }
      catch (error) { if (!vault.getAbstractFileByPath(path)) throw error; }
    }
    throw new Error('信息收集文件名持续冲突，请重试。');
  }
  async update(entry, input) {
    if (!allowedPath(entry?.path) || typeof entry.raw !== 'string' || entry.error) throw new Error('信息收集路径或记录无效，请刷新后重试。');
    const previous = parse(entry.path, entry.raw);
    const clean = values({ ...previous, ...input });
    const vault = this.app.vault, file = vault.getAbstractFileByPath(entry.path);
    if (!file || file.extension !== 'md') throw new Error('信息收集记录已不存在，请刷新后重试。');
    const raw = await vault.process(file, current => {
      if (current !== entry.raw) throw new Error('记录已被修改，请刷新后重试，避免覆盖其他修改。');
      const header = parts(current), removed = new Set();
      for (const node of header.nodes) {
        if (!OWNED.has(node.key)) continue;
        removed.add(node.row);
        // Keep comments and blank lines; remove only the owned value's continuation.
        for (const row of node.children) if (row.text.trim() && !/^[ \t]*#/.test(row.text)) removed.add(row);
      }
      const retained = header.rows.filter(row => !removed.has(row)).map(row => row.raw).join('');
      return header.open + retained + fieldsText(clean, new Date().toISOString(), header.eol) + header.close.raw.replace(/(?:\r\n|\n)?$/, header.eol) + clean.notes;
    });
    return parse(entry.path, raw);
  }
  async findDuplicate(url, excludePath) {
    const normalized = normalizeCollectionURL(url);
    return (await this.list()).find(entry => !entry.error && entry.path !== excludePath && entry.url === normalized) || null;
  }
}

function extractLinkTags(lines) {
  const tags = [], seen = new Set();
  for (const line of lines) {
    for (const m of line.matchAll(/(?:^|[\s\u3000])#([^\s#.,;!?()[\]{}<>"']+)/g)) {
      const t = m[1].trim();
      if (t && !seen.has(t)) { seen.add(t); tags.push(t); }
    }
  }
  return tags;
}

function parseLinkInput(raw) {
  const rawLines = String(raw || '').split(/\r?\n/);
  const tryStandalone = line => {
    const c = String(line || '').trim().replace(/^<+|>+$/g, '');
    if (!/^(?:https?:\/\/|www\.)\S+$/i.test(c)) return null;
    try { return normalizeCollectionURL(c); } catch (_) { return null; }
  };
  const tryInline = token => {
    const c = String(token || '').trim().replace(/^<+|>+$/g, '');
    for (const candidate of [c, c.replace(/[),.;!?'"\]]+$/, '')]) {
      if (!/^(?:https?:\/\/|www\.)/i.test(candidate)) continue;
      try { return normalizeCollectionURL(candidate); } catch (_) {}
    }
    return null;
  };

  let url = null;
  const rest = [];
  for (const line of rawLines) {
    if (!url) {
      const hit = tryStandalone(line);
      if (hit) { url = hit; continue; }
    }
    rest.push(line);
  }

  if (!url) {
    rest.length = 0;
    for (const line of rawLines) {
      if (!url) {
        const md = line.match(/\[([^\]]*)\]\(((?:https?:\/\/|www\.)[^)\s]+)\)/i);
        const mdUrl = md ? tryStandalone(md[2]) : null;
        if (mdUrl) {
          url = mdUrl;
          const kept = line.replace(md[0], md[1]).trim();
          if (kept) rest.push(kept);
          continue;
        }
        const inline = line.match(/((?:https?:\/\/|www\.)\S+)/i);
        const inlineUrl = inline ? tryInline(inline[1]) : null;
        if (inlineUrl) {
          url = inlineUrl;
          const kept = line.replace(inline[1], '').replace(/\s{2,}/g, ' ').trim();
          if (kept) rest.push(kept);
          continue;
        }
      }
      rest.push(line);
    }
  }

  if (!url) throw new Error('未检测到有效链接，请包含 http(s):// 或 www. 开头的网址。');

  while (rest.length && !rest[0].trim()) rest.shift();
  while (rest.length && !rest[rest.length - 1].trim()) rest.pop();

  const title = rest.length ? rest[0].trim() : '';
  const noteLines = rest.slice(1);
  while (noteLines.length && !noteLines[0].trim()) noteLines.shift();
  const notes = noteLines.join('\n').trimEnd();
  return { url, title, notes, tags: extractLinkTags(rest) };
}

module.exports = { CollectionData, normalizeCollectionURL, parseLinkInput };




return module.exports; })();
const __imageData = (() => { const module = {exports:{}};
'use strict';

const IMAGE = /\.(?:png|jpe?g|gif|webp|svg|bmp|tiff?|avif|heic)$/i;
const SOURCE = /\.(?:md|canvas|base|html?|css)$/i;
function allowed(path) {
  return typeof path === 'string' && !path.split('/').some(part => part.startsWith('.') || /^(?:node_modules|plugins?|fonts?)$/i.test(part));
}
function isImagePath(path) { return allowed(path) && IMAGE.test(path); }
function signature(file) { return `${file.stat?.mtime}:${file.stat?.size}`; }
function sourceName(path) { return path.split('/').pop().replace(/\.[^.]+$/, ''); }
function decode(value) { try { return decodeURIComponent(value); } catch (_) { return value; } }
function localLink(value) {
  if (typeof value !== 'string') return '';
  let link = value.trim().replace(/^<|>$/g, '').replace(/\\([ ()[\]#])/g, '$1').replace(/&amp;/g, '&');
  if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(link)) return '';
  // Decode after stripping literal link delimiters: %23 may be part of a filename.
  link = decode(link.split('|')[0].split('#')[0].split('?')[0]).replace(/\\/g, '/');
  return link.trim();
}
function normalize(path) {
  const parts = [];
  for (const part of path.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') { if (!parts.length) return ''; parts.pop(); }
    else parts.push(part);
  }
  return parts.join('/');
}
function extract(raw, path) {
  const links = [];
  const add = value => { const link = localLink(value); if (link) links.push(link); };
  for (const match of raw.matchAll(/!?\[\[([^\]\r\n]+)\]\]/g)) add(match[1]);
  for (const match of raw.matchAll(/!?\[[^\]\r\n]*\]\(\s*(<[^>\r\n]*>|(?:\\.|[^\s()]|\([^)]*\))+)\s*(?:["'][^\r\n]*?["']\s*)?\)/g)) add(match[1]);
  for (const match of raw.matchAll(/^\s{0,3}\[[^\]\r\n]+\]:\s*(<[^>\r\n]+>|\S+)/gm)) add(match[1]);
  for (const match of raw.matchAll(/\b(?:src|href|poster)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) add(match[1] ?? match[2] ?? match[3]);
  for (const match of raw.matchAll(/\burl\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi)) add(match[1] ?? match[2] ?? match[3]);
  let error;
  if (/\.canvas$/i.test(path)) {
    try {
      const canvas = JSON.parse(raw);
      if (!canvas || !Array.isArray(canvas.nodes)) throw new Error('Invalid canvas');
      for (const node of canvas.nodes) if (node.type === 'file') add(node.file);
    } catch (_) { error = '画布结构无法解析，未引用结论待确认。'; }
  }
  if (raw.includes('\0')) error = '文本包含无法扫描的二进制内容。';
  // Strip obvious remote URLs before literal fallback. Local contents never leave this module.
  const searchable = decode(raw.replace(/(?:[a-z][a-z\d+.-]*:\/\/|\/\/)[^\s"'<>\[\]{}()]+/gi, ' ')
    .replace(/\bdata:[^\s"'<>]+/gi, ' ')).replace(/\\\//g, '/').toLowerCase();
  return { links: [...new Set(links)], searchable, error };
}

// A single pass over each source finds literal full paths and names, even in drawing
// file blocks. Failure links keep this proportional to text size, not images × text.
function literalMatcher(patterns) {
  const nodes = [{ next: new Map(), fail: 0, out: [] }];
  for (const pattern of patterns) {
    let state = 0;
    for (const char of pattern) {
      if (!nodes[state].next.has(char)) { nodes[state].next.set(char, nodes.length); nodes.push({ next: new Map(), fail: 0, out: [] }); }
      state = nodes[state].next.get(char);
    }
    nodes[state].out.push(pattern);
  }
  const queue = [...nodes[0].next.values()];
  for (let head = 0; head < queue.length; head++) {
    const state = queue[head];
    for (const [char, target] of nodes[state].next) {
      let fallback = nodes[state].fail;
      while (fallback && !nodes[fallback].next.has(char)) fallback = nodes[fallback].fail;
      nodes[target].fail = nodes[fallback].next.get(char) || 0;
      nodes[target].out = nodes[target].out.concat(nodes[nodes[target].fail].out);
      queue.push(target);
    }
  }
  return text => {
    const found = new Set();
    let state = 0;
    for (const char of text) {
      while (state && !nodes[state].next.has(char)) state = nodes[state].fail;
      state = nodes[state].next.get(char) || 0;
      for (const pattern of nodes[state].out) found.add(pattern);
    }
    return found;
  };
}

class ImageData {
  constructor(app, { readTimeoutMs = 8000 } = {}) {
    this.app = app; this.cache = new Map(); this.revision = 0;
    this.readTimeoutMs = Number.isFinite(readTimeoutMs) && readTimeoutMs > 0 ? readTimeoutMs : 8000;
    // These entries outlive a scan if vault.read hangs. invalidate() must not clear
    // them: an unresolved I/O request still owns one of the eight physical slots.
    this.pendingReads = new Map();
  }

  async readSource(source) {
    if (this.pendingReads.has(source.path) || this.pendingReads.size >= 8) return { parked: true, skipped: true };
    const entry = {};
    this.pendingReads.set(source.path, entry);
    entry.promise = Promise.resolve().then(() => this.app.vault.read(source.file))
      .then(raw => ({ raw }), () => ({ failed: true }))
      .then(result => {
        if (this.pendingReads.get(source.path) === entry) this.pendingReads.delete(source.path);
        return result;
      });
    let timer;
    try {
      return await Promise.race([
        entry.promise,
        new Promise(resolve => { timer = setTimeout(() => resolve({ parked: true, timeout: true }), this.readTimeoutMs); })
      ]);
    } finally { clearTimeout(timer); }
  }
  invalidate(path) { this.revision++; if (path === undefined) this.cache.clear(); else this.cache.delete(path); }

  async scan({ onscan } = {}) {
    const vault = this.app.vault, metadata = this.app.metadataCache;
    const started = Date.now(), revision = this.revision;
    const errors = [], errorKeys = new Set();
    const fail = (path, message) => { const key = path + '\n' + message; if (!errorKeys.has(key)) { errorKeys.add(key); errors.push({ path, message }); } };
    const snapshot = () => vault.getFiles().filter(file => allowed(file.path) && (IMAGE.test(file.path) || SOURCE.test(file.path)))
      .map(file => ({ file, path: file.path, signature: signature(file), mtime: Number(file.stat?.mtime) || 0, size: Number(file.stat?.size) || 0 }));
    let entries;
    try { entries = snapshot(); }
    catch (_) { return { images: [], errors: [{ path: '', message: '无法列出库内文件，请重试。' }], scanned: 0, total: 0, complete: false, generatedAt: new Date().toISOString() }; }
    // Read personal notes before bulk generated material, so cloud stalls in raw
    // research chunks cannot starve diaries and other image-bearing notes.
    const priority = path => /(?:^|\/)(?:_deepseek_run|chunks|node_modules)(?:\/|$)/.test(path) ? 2 : path.startsWith('Agent/') ? 1 : 0;
    const sources = entries.filter(entry => SOURCE.test(entry.path)).sort((a, b) => priority(a.path) - priority(b.path));
    const images = entries.filter(entry => IMAGE.test(entry.path)).map(entry => ({ path: entry.path, name: entry.path.split('/').pop(), mtime: entry.mtime, size: entry.size, refs: [], state: 'orphan' }));
    const byPath = new Map(images.map(image => [image.path, image]));
    const patterns = new Map(), strong = new Set(), refSets = new Map();
    const addPattern = (key, image, exact) => { key = key.toLowerCase(); if (!patterns.has(key)) patterns.set(key, []); patterns.get(key).push({ image, exact }); };
    for (const image of images) {
      addPattern(image.path, image, image.path.includes('/'));
      if (image.path.includes('/')) addPattern(image.name, image, false);
    }
    const matchLiterals = literalMatcher(patterns.keys());
    const addRef = (image, source, definite = true) => {
      if (!image || image.path === source.path) return;
      if (!refSets.has(image.path)) refSets.set(image.path, new Set());
      const seen = refSets.get(image.path);
      if (!seen.has(source.path)) { seen.add(source.path); image.refs.push({ path: source.path, name: sourceName(source.path) }); }
      if (definite) strong.add(image.path);
    };
    const resolve = (link, source) => {
      try {
        const resolved = metadata?.getFirstLinkpathDest?.(link, source.path);
        if (resolved && byPath.has(resolved.path)) { addRef(byPath.get(resolved.path), source); return; }
      } catch (_) { fail(source.path, '部分链接缓存无法解析，未引用结论待确认。'); }
      const parent = source.path.split('/').slice(0, -1).join('/');
      const relative = normalize((parent ? parent + '/' : '') + link);
      const root = normalize(link);
      // Explicit relative destinations resolve relative to the referring source.
      const choices = /^(?:\.{1,2}\/)/.test(link) ? [relative] : link.startsWith('/') ? [root] : [relative, root];
      for (const choice of choices) if (byPath.has(choice)) { addRef(byPath.get(choice), source); return; }
      const candidates = patterns.get(link.toLowerCase());
      if (candidates) for (const { image, exact } of candidates) addRef(image, source, exact || candidates.length === 1);
    };
    let done = 0;
    const progress = () => { if (typeof onscan === 'function') onscan({ done, total: sources.length, percent: sources.length ? Math.round(done / sources.length * 100) : 100, elapsedMs: Date.now() - started }); };
    progress();
    const timer = typeof onscan === 'function' ? setInterval(progress, 1000) : null;
    try {
      // Hints for every source are read before I/O, including sources whose body
      // will be skipped if all physical read slots are occupied by stalled reads.
      for (const source of sources) {
        try {
          const cache = metadata?.getFileCache?.(source.file);
          for (const hint of [...(cache?.links || []), ...(cache?.embeds || [])]) {
            const link = localLink(hint.link); if (link) resolve(link, source);
          }
          for (const path of Object.keys(metadata?.resolvedLinks?.[source.path] || {})) addRef(byPath.get(path), source);
        } catch (_) { fail(source.path, '文件链接缓存读取失败，未引用结论待确认。'); }
      }
      const consume = (source, cached) => {
        if (cached.error) fail(source.path, cached.error);
        for (const link of cached.links) resolve(link, source);
        for (const pattern of matchLiterals(cached.searchable)) {
          const candidates = patterns.get(pattern);
          for (const { image, exact } of candidates) addRef(image, source, exact || candidates.length === 1);
        }
      };
      const queue = [];
      for (const source of sources) {
        const cached = this.cache.get(source.path);
        if (cached && cached.signature === source.signature) {
          try { consume(source, cached); }
          catch (_) { this.cache.delete(source.path); fail(source.path, '文件引用扫描未完成，请重试。'); }
          done++;
        } else if (!this.pendingReads.has(source.path)) queue.push(source);
        else fail(source.path, '文件仍在等待读取，请待云端文件可用后重试。');
      }
      if (done) progress();
      let next = 0;
      const worker = async () => {
        while (next < queue.length) {
          // A timed-out worker stops permanently for this scan. Other workers may
          // continue; none replaces an outstanding physical request with a ninth.
          if (this.pendingReads.size >= 8) return;
          const source = queue[next++];
          let outcome;
          try {
            outcome = await this.readSource(source);
            if (outcome.skipped) return;
            if (outcome.timeout) {
              this.cache.delete(source.path);
              fail(source.path, '读取超时，可能正在等待云端下载；未引用结论待确认。');
            } else if (outcome.failed) {
              this.cache.delete(source.path); fail(source.path, '无法读取文件，未引用结论待确认。');
            } else if (typeof outcome.raw !== 'string') {
              this.cache.delete(source.path); fail(source.path, '文件未返回可扫描文本。');
            } else {
              const cached = { signature: source.signature, ...extract(outcome.raw, source.path) };
              if (source.file.path !== source.path || signature(source.file) !== source.signature || this.revision !== revision) {
                this.cache.delete(source.path); fail(source.path, '扫描期间文件发生变化，请刷新重试。');
              } else if (!cached.error) this.cache.set(source.path, cached);
              else this.cache.delete(source.path);
              consume(source, cached);
            }
          } catch (_) { this.cache.delete(source.path); fail(source.path, '文件引用扫描未完成，请重试。'); }
          finally { if (!outcome?.skipped) { done++; progress(); } }
          if (outcome?.parked) return;
        }
      };
      await Promise.all(Array.from({ length: Math.min(8 - this.pendingReads.size, queue.length) }, worker));
      const remaining = sources.length - done;
      if (remaining) fail('', '仍有 ' + remaining + ' 个文件未扫描正文：部分文件仍在等待读取，请待云端文件可用后重试。');
      progress();
      try {
        const current = new Map(snapshot().map(entry => [entry.path, entry.signature]));
        const initial = new Map(entries.map(entry => [entry.path, entry.signature]));
        for (const [path, stat] of initial) if (current.get(path) !== stat) { this.cache.delete(path); fail(path, '扫描期间文件发生变化，请刷新重试。'); }
        for (const path of current.keys()) if (!initial.has(path)) fail(path, '扫描期间新增文件，请刷新重试。');
      } catch (_) { fail('', '无法复核扫描后的文件状态，请刷新重试。'); }
      if (this.revision !== revision) fail('', '扫描期间库内容发生变化，请刷新重试。');
    } finally { if (timer !== null) clearInterval(timer); }
    const liveSources = new Set(sources.map(source => source.path));
    for (const path of this.cache.keys()) if (!liveSources.has(path)) this.cache.delete(path);
    for (const image of images) {
      image.refs.sort((a, b) => a.path.localeCompare(b.path));
      image.state = strong.has(image.path) ? 'referenced' : image.refs.length || errors.length ? 'uncertain' : 'orphan';
    }
    images.sort((a, b) => b.mtime - a.mtime || a.path.localeCompare(b.path));
    return { images, errors, scanned: done, total: sources.length, complete: errors.length === 0, generatedAt: new Date().toISOString() };
  }
}

module.exports = { ImageData, isImagePath };

return module.exports; })();
const __imageOrganizer = (() => { const module = {exports:{}};
'use strict';

const IMAGE = /\.(?:png|jpe?g|gif|webp|svg|bmp|tiff?|avif|heic)$/i;
const ALBUM = '相册';
const fold = value => value.normalize('NFC').toLowerCase();
function safePath(path) {
  return typeof path === 'string' && path.length > 0 && !/[\\\x00-\x1f<>:"|?*]/.test(path)
    && path.split('/').every(part => part && !part.startsWith('.') && !/[. ]$/.test(part)
      && !/^(?:node_modules|plugins?|fonts?|con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part));
}
function safeImage(path) { return safePath(path) && IMAGE.test(path); }
function inAlbum(path) { return fold(path).startsWith(`${ALBUM}/`); }
function hash(path) {
  let value = 2166136261;
  for (const char of path) { value ^= char.codePointAt(0); value = Math.imul(value, 16777619); }
  return (value >>> 0).toString(16).padStart(8, '0');
}
function inputs(scan) { return Array.isArray(scan) ? scan : scan?.images || []; }

/** Only moves scanner-provided images, through Obsidian's link-aware file manager. */
class ImageOrganizer {
  constructor(app, { ledger = [], saveLedger = async () => {}, attachmentRoot = 'a' } = {}) {
    if (!['a', 'attachments'].includes(attachmentRoot)) throw new Error('Invalid attachment root');
    if (!Array.isArray(ledger) || typeof saveLedger !== 'function') throw new Error('Invalid ledger');
    this.app = app; this.ledger = ledger; this.saveLedger = saveLedger;
    this.attachmentRoot = attachmentRoot; this.running = false; this.progress = null;
  }

  occupied() {
    const paths = new Set();
    const files = this.app.vault.getAllLoadedFiles?.() || this.app.vault.getFiles();
    for (const file of files) {
      const parts = file.path.split('/');
      while (parts.length) { paths.add(fold(parts.join('/'))); parts.pop(); }
    }
    return paths;
  }

  destination(image, complete = false) {
    if (!safeImage(image.path) || image.name !== image.path.split('/').pop()
      || !Array.isArray(image.refs) || !Number.isFinite(image.size) || image.size < 0
      || !Number.isFinite(image.mtime) || image.mtime < 0) return null;
    if (image.state === 'referenced') {
      if (!inAlbum(image.path)) return null;
      const previous = [...this.ledger].reverse().find(item => item.status === 'moved'
        && item.to === image.path && safeImage(item.from) && /^(?:a|attachments)\//.test(item.from)
        && item.from.split('/').pop() === image.name);
      return { to: previous?.from || `${this.attachmentRoot}/${image.name}`, reason: 'referenced' };
    }
    if (image.refs.length) return null;
    if (complete && image.state === 'orphan' && image.path.startsWith(`${ALBUM}/待核对/`))
      return { to: `${ALBUM}/${image.name}`, reason: 'confirmed-orphan' };
    if (inAlbum(image.path)) return null;
    if (image.state === 'orphan') return { to: `${ALBUM}/${image.name}`, reason: 'orphan' };
    if (image.state === 'uncertain') return { to: `${ALBUM}/待核对/${image.name}`, reason: 'uncertain' };
    return null;
  }

  plan(scan, { includeRecent = false } = {}) {
    const occupied = this.occupied(), seen = new Set(), now = Date.now(), actions = [];
    for (const image of inputs(scan)) {
      const destination = this.destination(image, scan?.complete === true);
      if (!destination || (!includeRecent && now - image.mtime < 30000) || seen.has(fold(image.path))) continue;
      seen.add(fold(image.path));
      let to = destination.to;
      const parent = to.slice(0, to.lastIndexOf('/'));
      // Both full paths and every parent must be available as folders.
      const blocked = candidate => {
        if (occupied.has(fold(candidate)) || this.app.vault.getAbstractFileByPath(candidate)) return true;
        const parts = candidate.split('/'); parts.pop();
        while (parts.length) {
          const entry = this.app.vault.getAbstractFileByPath(parts.join('/'));
          if (entry && !Array.isArray(entry.children)) return true;
          parts.pop();
        }
        return false;
      };
      if (blocked(to)) {
        const stem = hash(image.path);
        let index = 0;
        do { to = `${parent}/${stem}${index ? `-${index}` : ''}/${image.name}`; index++; }
        while (blocked(to) && index < 10000);
        if (blocked(to)) continue;
      }
      occupied.add(fold(to));
      actions.push({ from: image.path, to, reason: destination.reason, size: image.size, mtime: image.mtime });
    }
    return actions;
  }

  liveReference(path) {
    const key = fold(path);
    return Object.values(this.app.metadataCache?.resolvedLinks || {}).some(links =>
      Object.entries(links || {}).some(([target, count]) => fold(target) === key && count > 0));
  }

  async ensureFolders(path) {
    const parts = path.split('/'); parts.pop();
    let current = '';
    for (const part of parts) {
      current = current ? `${current}/${part}` : part;
      let folder = this.app.vault.getAbstractFileByPath(current);
      if (!folder) {
        try { await this.app.vault.createFolder(current); }
        catch (error) { if (!this.app.vault.getAbstractFileByPath(current)) throw error; }
        folder = this.app.vault.getAbstractFileByPath(current);
      }
      if (!folder || !Array.isArray(folder.children)) throw new Error('Destination parent is not a folder');
    }
  }

  source(action) {
    const file = this.app.vault.getAbstractFileByPath(action.from);
    if (!file || file.path !== action.from || !file.stat || Array.isArray(file.children)) return null;
    return file.stat.size === action.size && file.stat.mtime === action.mtime ? file : null;
  }

  movedFile(action, original) {
    const destination = this.app.vault.getAbstractFileByPath(action.to);
    return !this.app.vault.getAbstractFileByPath(action.from) && destination === original
      && destination.path === action.to && destination.stat?.size === action.size;
  }

  async organize(scan, { includeRecent = false, onprogress, shouldStop = () => false } = {}) {
    if (this.running) throw new Error('Image organizer is already running');
    this.running = true;
    const result = { moved: [], skipped: [], errors: [] }, started = Date.now();
    let done = 0, actions = [], current = '', phase = 'planning', timer;
    const report = () => {
      this.progress = { done, total: actions.length, percent: actions.length ? Math.round(done / actions.length * 100) : 100,
        elapsedMs: Date.now() - started, phase, current, movedCount: result.moved.length, errorCount: result.errors.length };
      try { onprogress?.(this.progress); } catch (_) { /* Observers cannot interrupt a move. */ }
    };
    try {
      actions = this.plan(scan, { includeRecent });
      const planned = new Set(actions.map(action => action.from));
      for (const image of inputs(scan)) if (!planned.has(image.path)) result.skipped.push({ path: image.path, reason: 'not-eligible-or-already-placed' });
      report(); timer = setInterval(report, 1000);
      const skipRemaining = (index, reason) => {
        for (const action of actions.slice(index)) result.skipped.push({ path: action.from, reason });
        done += actions.length - index;
      };
      for (const [index, action] of actions.entries()) {
        if (shouldStop()) { skipRemaining(index, 'cancelled'); break; }
        current = action.from; phase = 'checking'; report();
        const skip = reason => { result.skipped.push({ path: action.from, reason }); done++; report(); };
        if (!this.source(action)) { skip('source-changed-or-missing'); continue; }
        if (inAlbum(action.to) && this.liveReference(action.from)) { skip('new-reference'); continue; }
        if (this.occupied().has(fold(action.to))) { skip('destination-exists'); continue; }
        const record = { ...action, status: 'planned', timestamp: new Date().toISOString() };
        this.ledger.push(record);
        try { phase = 'saving'; report(); await this.saveLedger(this.ledger); }
        catch (_) {
          record.status = 'failed'; record.message = 'Ledger persistence failed before move';
          result.errors.push({ path: action.from, message: record.message }); done++;
          skipRemaining(index + 1, 'ledger-persistence-failed'); break;
        }
        let file;
        try {
          phase = 'preparing'; report(); await this.ensureFolders(action.to);
          // Recheck after all asynchronous preparation, including ledger writes.
          file = this.source(action);
          if (shouldStop()) throw Object.assign(new Error('Organizer stopped before move'), { skip: 'cancelled' });
          if (!file) throw Object.assign(new Error('Source changed or disappeared before move'), { skip: 'source-changed-or-missing' });
          if (inAlbum(action.to) && this.liveReference(action.from)) throw Object.assign(new Error('Image gained an inbound reference'), { skip: 'new-reference' });
          if (this.occupied().has(fold(action.to))) throw Object.assign(new Error('Destination already exists'), { skip: 'destination-exists' });
          phase = 'moving'; report();
          // Never time out this promise: a pending rename still owns the lock.
          await this.app.fileManager.renameFile(file, action.to);
          if (!this.movedFile(action, file)) throw new Error('Move could not be verified');
          record.status = 'moved'; result.moved.push({ ...action });
        } catch (error) {
          if (file && this.movedFile(action, file)) {
            record.status = 'moved'; record.warning = 'Rename reported an error after the move completed';
            result.moved.push({ ...action, warning: record.warning });
          } else {
            record.status = 'failed'; record.message = error?.message || 'Move failed';
            if (error?.skip) result.skipped.push({ path: action.from, reason: error.skip });
            else result.errors.push({ path: action.from, message: record.message });
          }
        }
        record.timestamp = new Date().toISOString(); phase = 'saving'; report();
        try { await this.saveLedger(this.ledger); }
        catch (_) {
          record.persistenceError = 'Ledger persistence failed after move attempt; recovery record retained in memory';
          result.errors.push({ path: action.from, message: record.persistenceError }); done++;
          skipRemaining(index + 1, 'ledger-persistence-failed'); break;
        }
        done++; report();
      }
      return result;
    } finally {
      clearInterval(timer); phase = 'finished'; report(); this.running = false;
    }
  }

  async reconcile() {
    if (this.running) throw new Error('Image organizer is already running');
    this.running = true;
    const recovered = [];
    try {
      for (const record of this.ledger) {
        if (record.status !== 'planned' || !safeImage(record.from) || !safeImage(record.to)
          || !/^(?:相册|a|attachments)\//.test(record.to)) continue;
        const source = this.app.vault.getAbstractFileByPath(record.from);
        const destination = this.app.vault.getAbstractFileByPath(record.to);
        if (!source && destination?.stat?.size === record.size && !Array.isArray(destination.children)) {
          record.status = 'moved'; record.timestamp = new Date().toISOString(); record.reconciled = true; recovered.push(record);
        }
      }
      if (recovered.length) await this.saveLedger(this.ledger);
      return recovered;
    } finally { this.running = false; }
  }
}

module.exports = { ImageOrganizer };

return module.exports; })();
const __mapCanvas = (() => { const module = {exports:{}};
'use strict';

// Shared Mindmap Canvas Engine: powers Todo Mindmap, Scoped Todo Mindmaps,
// Resource Mindmap, and Idea Mindmap (SVG links, zoom/pan, observers,
// floating + overlay, inline stage editor, drag edge-pan, and outline paste).

const SVG_NS = 'http://www.w3.org/2000/svg';
const MAX_WHEEL_ZOOM_EXP = 0.2;
const installedGestures = new WeakMap();
const installedTreeCanvases = new WeakMap();

function stageBox(stage, node) {
  const base = stage.getBoundingClientRect();
  const k = base.width / (stage.offsetWidth || 1) || 1;
  const r = node.getBoundingClientRect();
  return {
    l: (r.left - base.left) / k,
    r: (r.right - base.left) / k,
    t: (r.top - base.top) / k,
    b: (r.bottom - base.top) / k,
    w: r.width / k,
    h: r.height / k
  };
}

function drawTreeLinks(map, svg, onAfterDraw) {
  if (!map?.isConnected || typeof document === 'undefined' || typeof getComputedStyle !== 'function') return;
  while (svg.firstChild) svg.removeChild(svg.firstChild);
  if (getComputedStyle(svg).display === 'none') return;
  const stage = svg.parentNode;
  const base = stage.getBoundingClientRect();
  const W = stage.offsetWidth;
  const H = stage.offsetHeight;
  const k = base.width / (W || 1) || 1;
  svg.setAttribute('width', W);
  svg.setAttribute('height', H);
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);

  const box = node => {
    const r = node.getBoundingClientRect();
    return { l: (r.left - base.left) / k, r: (r.right - base.left) / k, y: ((r.top + r.bottom) / 2 - base.top) / k, w: r.width / k };
  };
  const appendPath = (d, color, width, dashed) => {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    p.setAttribute('stroke', color);
    p.setAttribute('stroke-width', width);
    if (dashed) p.setAttribute('stroke-dasharray', '5 5');
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke-linecap', 'round');
    svg.appendChild(p);
  };
  const elbow = (x0, y0, x1, y1, s) => {
    const xm = x0 + s * Math.min(24, Math.abs(x1 - x0) / 2);
    const dy = y1 - y0;
    if (Math.abs(dy) < 1.5) return `M${x0} ${y0} H${x1}`;
    const r = Math.min(9, Math.abs(dy) / 2, Math.abs(xm - x0));
    const v = Math.sign(dy);
    return `M${x0} ${y0} H${xm - s * r} Q${xm} ${y0} ${xm} ${y0 + v * r} V${y1 - v * r} Q${xm} ${y1} ${xm + s * r} ${y1} H${x1}`;
  };

  const root = map.querySelector('.jv-tree-root');
  if (!root) return;
  const R = box(root);
  const anchorOf = item => item.matches('.jv-mind-column')
    ? item.querySelector(':scope > .jv-col-head')
    : item.matches('.jv-card')
      ? item.querySelector(':scope > .jv-card-row') || item
      : item.querySelector(':scope > .jv-note-head');
  const kidsOf = container => container ? [...container.children].filter(c => c.matches('.jv-mind-column,.jv-card,.jv-note') && !c.classList.contains('is-sibling-slot')) : [];
  const boxOf = item => item.querySelector(
    item.matches('.jv-mind-column') ? ':scope > .jv-cards' : item.matches('.jv-card') ? ':scope > .jv-node-children' : ':scope > .jv-note-children'
  );

  for (const top of map.querySelectorAll('.jv-map-side > .jv-mind-domain, .jv-map-side > .jv-card')) {
    const s = top.closest('.jv-map-side')?.classList.contains('is-left') ? -1 : 1;
    const color = getComputedStyle(top).getPropertyValue('--jv-mind-color').trim() || 'currentColor';
    const isCard = top.matches('.jv-card');
    const head = isCard ? (top.querySelector(':scope > .jv-card-row') || top) : top.querySelector('.jv-mind-domain-toggle');
    if (!head) continue;
    const D = box(head);
    const x0 = s > 0 ? R.r + 6 : R.l - 6;
    const x1 = s > 0 ? D.l : D.r;
    const y0 = R.y + Math.max(-14, Math.min(14, (D.y - R.y) * 0.12));
    appendPath(`M${x0} ${y0} C${x0 + s * Math.abs(x1 - x0) * 0.55} ${y0}, ${x1 - s * Math.abs(x1 - x0) * 0.45} ${D.y}, ${x1} ${D.y}`, color, 2.4);
    if (top.classList.contains('is-collapsed')) continue;
    const link = (P, item, width) => {
      const anchor = anchorOf(item);
      if (!anchor) return;
      const A = box(anchor);
      appendPath(elbow(s > 0 ? P.r : P.l, P.y, s > 0 ? A.l : A.r, A.y, s), color, width, item.classList.contains('jv-drop-ghost'));
      if (!item.classList.contains('is-collapsed')) {
        for (const kid of kidsOf(boxOf(item))) link(A, kid, 1.5);
      }
    };
    const childBox = isCard ? boxOf(top) : top.querySelector(':scope > .jv-mind-categories');
    for (const item of kidsOf(childBox)) link(D, item, isCard ? 1.5 : 2);
  }
  onAfterDraw?.(map);
}

function installCanvasGestures({
  element,
  isActive = () => true,
  getView,
  setView,
  clamp,
  pinchIgnoreSelector = '.jv-map-zoom,.jv-md-zoom,.jv-kg-zoom,input,textarea,select',
  onCancelDrag
}) {
  if (element && installedGestures.has(element)) return installedGestures.get(element);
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

  const rectOf = () => element.getBoundingClientRect?.() || { left: 0, top: 0, width: element.clientWidth || 0, height: element.clientHeight || 0 };
  const recordPointer = e => {
    if (typeof e?.clientX === 'number' && typeof e?.clientY === 'number') {
      lastPointer = { x: e.clientX, y: e.clientY };
    }
  };
  const anchorPair = (p0, p1) => {
    const r = rectOf();
    const d0 = Math.max(10, Math.hypot(p1.clientX - p0.clientX, p1.clientY - p0.clientY));
    const mx = (p0.clientX + p1.clientX) / 2 - r.left;
    const my = (p0.clientY + p1.clientY) / 2 - r.top;
    const v = getView();
    return { d0, k0: v.k, sx: (mx - v.x) / v.k, sy: (my - v.y) / v.k };
  };
  const applyPair = (anchor, p0, p1) => {
    const r = rectOf();
    const d = Math.max(10, Math.hypot(p1.clientX - p0.clientX, p1.clientY - p0.clientY));
    const mx = (p0.clientX + p1.clientX) / 2 - r.left;
    const my = (p0.clientY + p1.clientY) / 2 - r.top;
    const nextK = clamp(anchor.k0 * (d / anchor.d0));
    setView(mx - anchor.sx * nextK, my - anchor.sy * nextK, nextK);
  };
  const gestureCenter = e => {
    const r = rectOf();
    if (typeof e?.clientX === 'number' && typeof e?.clientY === 'number' && Number.isFinite(e.clientX) && Number.isFinite(e.clientY) && (e.clientX !== 0 || e.clientY !== 0)) {
      return { cx: e.clientX - r.left, cy: e.clientY - r.top };
    }
    if (lastPointer) return { cx: lastPointer.x - r.left, cy: lastPointer.y - r.top };
    return { cx: (element.clientWidth || r.width || 0) / 2, cy: (element.clientHeight || r.height || 0) / 2 };
  };

  element.addEventListener('pointermove', recordPointer, { passive: true });
  element.addEventListener('mousemove', recordPointer, { passive: true });

  element.addEventListener('touchstart', event => {
    if (!isActive()) return;
    seenTouchEvent = true;
    event.stopPropagation?.();
    const touches = event.touches;
    if (!touches || !touches.length) return;
    if (touches.length >= 2) {
      if (event.target?.closest?.(pinchIgnoreSelector)) return;
      event.preventDefault?.();
      onCancelDrag?.();
      touchPinch = anchorPair(touches[0], touches[1]);
      waitTouchLift = false;
      suppressClickUntil = Date.now() + 300;
    } else if (touches.length === 1) {
      touchStart = { x: touches[0].clientX, y: touches[0].clientY };
    }
  }, { passive: false });

  element.addEventListener('touchmove', event => {
    if (!isActive()) return;
    event.stopPropagation?.();
    const touches = event.touches;
    if (!touches || !touches.length) return;
    if (touches.length >= 2) {
      if (event.target?.closest?.(pinchIgnoreSelector) && !touchPinch) return;
      event.preventDefault?.();
      if (!touchPinch) {
        onCancelDrag?.();
        touchPinch = anchorPair(touches[0], touches[1]);
      } else {
        applyPair(touchPinch, touches[0], touches[1]);
      }
      suppressClickUntil = Date.now() + 300;
      return;
    }
    if (touches.length === 1 && !event.target?.closest?.('input,textarea,select')) {
      if (touchPinch || waitTouchLift) {
        event.preventDefault?.();
        return;
      }
      if (touchStart && Math.hypot(touches[0].clientX - touchStart.x, touches[0].clientY - touchStart.y) >= 4) {
        event.preventDefault?.();
      }
    }
  }, { passive: false });

  const onTouchEnd = event => {
    if (!isActive()) return;
    event.stopPropagation?.();
    const touches = event.touches;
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
  element.addEventListener('touchend', onTouchEnd, { passive: false });
  element.addEventListener('touchcancel', onTouchEnd, { passive: false });

  // Multi-pointer fallback for environments that dispatch touch PointerEvents without TouchEvents.
  element.addEventListener('pointerdown', event => {
    if (!isActive() || event.pointerType !== 'touch') return;
    touchPointers.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY });
    if (!seenTouchEvent && !touchPinch && touchPointers.size >= 2 && !event.target?.closest?.(pinchIgnoreSelector)) {
      onCancelDrag?.();
      const [p0, p1] = [...touchPointers.values()];
      pointerPinch = anchorPair(p0, p1);
      suppressClickUntil = Date.now() + 300;
    }
  });
  element.addEventListener('pointermove', event => {
    if (!isActive() || event.pointerType !== 'touch' || !touchPointers.has(event.pointerId)) return;
    touchPointers.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY });
    if (!seenTouchEvent && !touchPinch && pointerPinch && touchPointers.size >= 2) {
      const [p0, p1] = [...touchPointers.values()];
      applyPair(pointerPinch, p0, p1);
      suppressClickUntil = Date.now() + 300;
    }
  });
  const endTouchPointer = event => {
    if (event.pointerType !== 'touch') return;
    touchPointers.delete(event.pointerId);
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
  };
  element.addEventListener('pointerup', endTouchPointer);
  element.addEventListener('pointercancel', endTouchPointer);

  // WebKit GestureEvent: powers Magic Keyboard trackpad pinch-to-zoom on iPadOS WKWebView.
  element.addEventListener('gesturestart', event => {
    if (!isActive()) return;
    event.preventDefault?.();
    event.stopPropagation?.();
    if (touchPinch || pointerPinch || touchPointers.size >= 2) return;
    onCancelDrag?.();
    const { cx, cy } = gestureCenter(event);
    const v = getView();
    gesturePinch = { k0: v.k, cx, cy, sx: (cx - v.x) / v.k, sy: (cy - v.y) / v.k };
    lastGestureZoomAt = Date.now();
  }, { passive: false });

  element.addEventListener('gesturechange', event => {
    if (!isActive()) return;
    event.preventDefault?.();
    event.stopPropagation?.();
    if (touchPinch || pointerPinch || touchPointers.size >= 2) return;
    if (!gesturePinch) {
      const { cx, cy } = gestureCenter(event);
      const v = getView();
      gesturePinch = { k0: v.k, cx, cy, sx: (cx - v.x) / v.k, sy: (cy - v.y) / v.k };
    }
    const scale = Number(event.scale);
    if (Number.isFinite(scale) && scale > 0) {
      const { cx, cy } = gestureCenter(event);
      const nextK = clamp(gesturePinch.k0 * scale);
      setView(cx - gesturePinch.sx * nextK, cy - gesturePinch.sy * nextK, nextK);
    }
    lastGestureZoomAt = Date.now();
  }, { passive: false });

  element.addEventListener('gestureend', event => {
    if (!isActive()) return;
    event.preventDefault?.();
    event.stopPropagation?.();
    gesturePinch = null;
    lastGestureZoomAt = Date.now();
  }, { passive: false });

  element.addEventListener('click', event => {
    if (Date.now() < suppressClickUntil) {
      event.preventDefault?.();
      event.stopPropagation?.();
    }
  }, true);

  const api = {
    isPinching: () => Boolean(touchPinch || pointerPinch || waitTouchLift || touchPointers.size >= 2),
    shouldSkipCtrlWheel: () => Boolean(gesturePinch || Date.now() - lastGestureZoomAt < 80),
    markSuppressClick: (ms = 300) => { suppressClickUntil = Date.now() + ms; }
  };
  if (element) installedGestures.set(element, api);
  return api;
}

function wheelZoomFactor(event) {
  const rawY = Number(event?.deltaY);
  if (!Number.isFinite(rawY) || rawY === 0) return 1;
  const mode = event?.deltaMode || 0;
  const px = mode === 1 ? rawY * 32 : mode === 2 ? rawY * 100 : rawY;
  const abs = Math.abs(px);
  const sign = -Math.sign(px);
  const exp = event?.ctrlKey
    ? sign * MAX_WHEEL_ZOOM_EXP * (abs / (abs + 22))
    : Math.max(-MAX_WHEEL_ZOOM_EXP, Math.min(MAX_WHEEL_ZOOM_EXP, -px * 0.0018));
  return Math.exp(exp);
}

function wheelPanDelta(event, pageSize = 400) {
  const unit = event?.deltaMode === 1 ? 16 : event?.deltaMode === 2 ? pageSize : 1;
  const rawX = Number(event?.deltaX) || 0;
  const rawY = Number(event?.deltaY) || 0;
  if (event?.shiftKey) {
    const primary = Math.abs(rawY) > Math.abs(rawX) ? rawY : rawX;
    return { dx: primary * unit, dy: 0 };
  }
  return { dx: rawX * unit, dy: rawY * unit };
}

function installTreeCanvas({
  host,
  map,
  viewState,
  panIgnoreSelector,
  observeSelector = '.jv-card-row,.jv-col-head,.jv-mind-domain-head,.jv-note-head',
  onAfterLinks,
  onIdle,
  onSetupEditing,
  el,
  btn
}) {
  if (typeof document === 'undefined' || !document.createElementNS || !map?.getBoundingClientRect) return null;
  if (installedTreeCanvases.has(map)) {
    const existing = installedTreeCanvases.get(map);
    existing?.refreshActive?.();
    return existing;
  }
  const stage = map.querySelector('.jv-map-stage') || map;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'jv-map-links');
  svg.setAttribute('aria-hidden', 'true');
  stage.prepend(svg);

  let linkFrame = 0;
  const scheduleLinks = () => {
    if (linkFrame) return;
    const run = () => { linkFrame = 0; drawTreeLinks(map, svg, onAfterLinks); };
    if (typeof requestAnimationFrame === 'function') linkFrame = requestAnimationFrame(run);
    else run();
  };

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(scheduleLinks);
    host.trackMapObserver?.(ro);
    ro.observe(map);
    for (const n of map.querySelectorAll(observeSelector)) ro.observe(n);
  }
  const folded = v => /\bis-collapsed\b/.test(v || '');
  const matters = r => {
    if (r.target === svg || svg.contains?.(r.target) || r.target.closest?.('.jv-map-zoom,.jv-map-overlay')) return false;
    if (r.type === 'childList') return [...r.addedNodes, ...r.removedNodes].some(n => n.nodeType === 1 && !n.classList?.contains('jv-map-input'));
    return folded(r.oldValue) !== folded(r.target.getAttribute('class'));
  };
  if (typeof MutationObserver !== 'undefined') {
    const mo = new MutationObserver(records => { if (records.some(matters)) scheduleLinks(); });
    host.trackMapObserver?.(mo);
    mo.observe(stage, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true });
  }

  if (stage === map) {
    installedTreeCanvases.set(map, null);
    scheduleLinks();
    return null;
  }

  const view = viewState || { x: 0, y: 0, k: 1, touched: false };
  const clamp = k => Math.min(2.5, Math.max(0.25, k));
  let canvasOn = typeof getComputedStyle === 'function' ? getComputedStyle(svg).display !== 'none' : true;
  const refreshActive = () => { canvasOn = typeof getComputedStyle === 'function' ? getComputedStyle(svg).display !== 'none' : true; };
  const active = () => canvasOn;

  const bar = el(map, 'div', 'jv-map-zoom');
  const out = btn(bar, '', () => zoomBy(1 / 1.2), 'jv-map-zoom-btn', 'minus');
  out.setAttribute('aria-label', '缩小');
  const label = btn(bar, '100%', () => { view.touched = false; fit(); }, 'jv-map-zoom-label');
  label.title = '适应窗口';
  const inn = btn(bar, '', () => zoomBy(1.2), 'jv-map-zoom-btn', 'plus');
  inn.setAttribute('aria-label', '放大');
  const fitBtn = btn(bar, '', () => { view.touched = false; fit(); }, 'jv-map-zoom-btn', 'scan');
  fitBtn.setAttribute('aria-label', '适应窗口');
  fitBtn.title = '适应窗口';

  const text = label.querySelector('span');
  let shownZoom = '';
  const applyNow = () => {
    map.classList.toggle('is-canvas', active());
    if (!active()) { stage.style.transform = ''; return; }
    stage.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.k})`;
    const z = Math.round(view.k * 100) + '%';
    if (text && z !== shownZoom) { shownZoom = z; text.textContent = z; }
  };

  let frame = 0, idle = 0;
  const apply = () => {
    map.classList.add('is-moving');
    clearTimeout(idle);
    idle = setTimeout(() => { map.classList.remove('is-moving'); onIdle?.(); }, 160);
    idle?.unref?.();
    if (typeof requestAnimationFrame !== 'function') return applyNow();
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; applyNow(); });
  };

  const fit = () => {
    if (!active()) return apply();
    const W = map.clientWidth, H = map.clientHeight, w = stage.offsetWidth, h = stage.offsetHeight;
    if (!W || !w || !h) return;
    view.k = clamp(Math.min(1.15, (W - 32) / w, (H - 32) / h));
    view.x = (W - w * view.k) / 2;
    view.y = (H - h * view.k) / 2;
    apply();
  };
  const zoomAt = (k, cx, cy) => {
    k = clamp(k);
    view.x = cx - (cx - view.x) * k / view.k;
    view.y = cy - (cy - view.y) * k / view.k;
    view.k = k;
    view.touched = true;
    apply();
  };
  const zoomBy = f => zoomAt(view.k * f, map.clientWidth / 2, map.clientHeight / 2);

  let drag = null;
  const endDrag = () => {
    if (drag?.moving && drag.isTouch) gestures.markSuppressClick();
    drag = null;
    map.classList.remove('is-panning');
  };
  const gestures = installCanvasGestures({
    element: map,
    isActive: active,
    getView: () => view,
    setView: (x, y, k) => {
      view.x = x;
      view.y = y;
      view.k = k;
      view.touched = true;
      apply();
    },
    clamp,
    onCancelDrag: () => { drag = null; map.classList.remove('is-panning'); }
  });

  map.addEventListener('wheel', event => {
    if (!active()) return;
    event.preventDefault();
    event.stopPropagation?.();
    const r = map.getBoundingClientRect();
    if (event.ctrlKey || event.metaKey) {
      if (event.ctrlKey && gestures.shouldSkipCtrlWheel()) return;
      const factor = wheelZoomFactor(event);
      if (factor !== 1) zoomAt(view.k * factor, event.clientX - r.left, event.clientY - r.top);
    } else {
      const { dx, dy } = wheelPanDelta(event, map.clientHeight || 400);
      view.x -= dx;
      view.y -= dy;
      view.touched = true;
      apply();
    }
  }, { passive: false });

  map.addEventListener('pointerdown', event => {
    if (!active() || event.button !== 0 || gestures.isPinching()) return;
    const isTouch = event.pointerType === 'touch';
    const ignore = isTouch ? 'input,textarea,select,.jv-map-zoom' : panIgnoreSelector;
    if (ignore && event.target.closest?.(ignore)) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, x0: event.clientX, y0: event.clientY, moving: false, isTouch };
  });
  map.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.id || gestures.isPinching()) return;
    if (!drag.moving) {
      if (Math.hypot(event.clientX - drag.x0, event.clientY - drag.y0) < (drag.isTouch ? 6 : 4)) return;
      drag.moving = true;
      map.setPointerCapture?.(event.pointerId);
      map.classList.add('is-panning');
    }
    event.stopPropagation?.();
    view.x += event.clientX - drag.x;
    view.y += event.clientY - drag.y;
    drag.x = event.clientX;
    drag.y = event.clientY;
    view.touched = true;
    apply();
  });
  map.addEventListener('pointerup', event => { if (drag && event.pointerId === drag.id) endDrag(); });
  map.addEventListener('pointercancel', event => { if (drag && event.pointerId === drag.id) endDrag(); });
  map.addEventListener('keydown', event => {
    if (!active() || event.target !== map) return;
    if (event.key === '+' || event.key === '=') zoomBy(1.2);
    else if (event.key === '-') zoomBy(1 / 1.2);
    else if (event.key === '0') { view.touched = false; fit(); }
    else return;
    event.preventDefault();
  });

  const handle = { map, stage, svg, view, apply, fit, active, refreshActive };
  installedTreeCanvases.set(map, handle);
  onSetupEditing?.(handle);

  const settle = () => { refreshActive(); if (view.touched) apply(); else fit(); };
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => {
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(settle);
      else settle();
    });
    host.trackMapObserver?.(ro);
    ro.observe(map);
    ro.observe(stage);
  }
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(settle);
  else settle();
  scheduleLinks();
  return handle;
}

function createAddOverlay(stage, { onAddSibling, onAddChild, el, btn }) {
  const overlay = el(stage, 'div', 'jv-map-overlay');
  const addSib = btn(overlay, '', onAddSibling, 'jv-map-add is-sibling', 'plus');
  addSib.setAttribute('aria-label', '新建同级节点（Enter）');
  addSib.title = '新建同级节点（Enter）';
  const addChild = btn(overlay, '', onAddChild, 'jv-map-add is-child', 'plus');
  addChild.setAttribute('aria-label', '新建子节点（Tab）');
  addChild.title = '新建子节点（Tab）';
  return { overlay, addSib, addChild };
}

function placeAddOverlay(canvas, { active, anchor, side, showSibling, showChild, hasFold }) {
  if (!canvas?.overlay) return;
  const sib = Boolean(active && showSibling);
  const child = Boolean(active && showChild);
  canvas.addSib.hidden = !sib;
  canvas.addChild.hidden = !child;
  if (!sib && !child || !anchor) return;
  const B = stageBox(canvas.stage, anchor);
  if (sib) {
    canvas.addSib.style.left = (B.l + B.w / 2 - 9) + 'px';
    canvas.addSib.style.top = (B.b - 5) + 'px';
  }
  if (child) {
    const off = hasFold ? 30 : 10;
    canvas.addChild.style.left = (side > 0 ? B.r + off : B.l - off - 22) + 'px';
    canvas.addChild.style.top = (B.t + B.h / 2 - 11) + 'px';
  }
}

function revealInCanvas(canvas, targetNode, pad = 40) {
  const { map, view, apply } = canvas || {};
  if (!map || !view || !targetNode) return;
  const m = map.getBoundingClientRect();
  const r = targetNode.getBoundingClientRect();
  let dx = 0, dy = 0;
  if (r.left < m.left + pad) dx = m.left + pad - r.left;
  else if (r.right > m.right - pad) dx = Math.max(m.right - pad - r.right, m.left + pad - r.left);
  if (r.top < m.top + pad) dy = m.top + pad - r.top;
  else if (r.bottom > m.bottom - pad - 44) dy = m.bottom - pad - 44 - r.bottom;
  if (dx || dy) {
    view.x += dx;
    view.y += dy;
    view.touched = true;
    apply();
  }
}

function edgePanCanvas(canvas, event) {
  const { map, view, apply } = canvas || {};
  if (!map || !view || !apply) return;
  const r = map.getBoundingClientRect(), e = 60, step = d => Math.round((e - d) / e * 18);
  let dx = 0, dy = 0;
  if (event.clientX < r.left + e) dx = step(event.clientX - r.left);
  else if (event.clientX > r.right - e) dx = -step(r.right - event.clientX);
  if (event.clientY < r.top + e) dy = step(event.clientY - r.top);
  else if (event.clientY > r.bottom - e) dy = -step(r.bottom - event.clientY);
  if (dx || dy) {
    view.x += dx;
    view.y += dy;
    view.touched = true;
    apply();
  }
}

function openStageInput({
  stage,
  getCurrentMap,
  anchor,
  value,
  placeholder = '',
  commit,
  cancel,
  setRefocus,
  setCommitting,
  consumeQueuedAdd,
  onAfterCommit,
  onFinally,
  el,
  report
}) {
  const B = stageBox(stage, anchor);
  const style = typeof getComputedStyle === 'function' ? getComputedStyle(anchor) : { fontSize: '14px', fontWeight: '500' };
  const input = el(stage, 'input', 'jv-map-input');
  input.type = 'text';
  input.value = value;
  input.placeholder = placeholder;
  Object.assign(input.style, {
    left: (B.l - 6) + 'px',
    top: (B.t + B.h / 2) + 'px',
    minWidth: Math.max(B.w + 12, 120) + 'px',
    fontSize: style.fontSize,
    fontWeight: style.fontWeight
  });
  anchor.style.visibility = 'hidden';
  let done = false;
  const finish = async (ok, refocus = false) => {
    if (done) return;
    done = true;
    const text = input.value.replace(/\s+/g, ' ').trim();
    input.remove();
    anchor.style.visibility = '';
    if (refocus) {
      setRefocus?.(true);
      getCurrentMap?.()?.focus?.({ preventScroll: true });
    }
    if (ok && text) {
      setCommitting?.(true);
      let committed = false;
      try { await commit(text); committed = true; }
      catch (err) { report?.(err); cancel?.(); }
      finally { setCommitting?.(false); }
      const queued = consumeQueuedAdd?.();
      if (committed) {
        const curMap = getCurrentMap?.();
        const doc = curMap?.ownerDocument || (typeof document !== 'undefined' ? document : null);
        const ae = doc?.activeElement;
        if (refocus && curMap && !ae?.closest?.('.jv-map-input')) {
          setRefocus?.(false);
          curMap.focus?.({ preventScroll: true });
        }
        onAfterCommit?.(queued);
      }
    } else {
      cancel?.();
      if (refocus) {
        setRefocus?.(false);
        getCurrentMap?.()?.focus?.({ preventScroll: true });
      }
    }
    onFinally?.();
  };
  input.addEventListener('keydown', event => {
    event.stopPropagation();
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Enter' || event.key === 'Tab') { event.preventDefault(); finish(true, true); }
    else if (event.key === 'Escape') { event.preventDefault(); finish(false, true); }
  });
  input.addEventListener('blur', () => finish(true, false));
  input.addEventListener('pointerdown', event => event.stopPropagation());
  input.focus({ preventScroll: true });
  input.select?.();
  return input;
}

function parseOutlineText(text, rootRef, { maxLines = 200, maxLen = 500, childKind = 'note', createNode }) {
  const added = [];
  const stack = [{ indent: -1, ref: rootRef }];
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n').slice(0, maxLines);
  for (const raw of lines) {
    const indent = (raw.match(/^[ \t]*/)[0]).replace(/\t/g, '    ').length;
    const label = raw.trim()
      .replace(/^(?:[-*+•]\s+|\d+[.)、]\s*)?(?:\[[ xX]\]\s*)?/, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maxLen);
    if (!label) continue;
    while (stack.length > 1 && stack[stack.length - 1].indent >= indent) stack.pop();
    const node = createNode(label, { ...stack[stack.length - 1].ref }, added.length);
    added.push(node);
    stack.push({ indent, ref: { kind: childKind, key: node.id } });
  }
  return added;
}

module.exports = {
  stageBox,
  drawTreeLinks,
  wheelZoomFactor,
  wheelPanDelta,
  installCanvasGestures,
  installTreeCanvas,
  createAddOverlay,
  placeAddOverlay,
  revealInCanvas,
  edgePanCanvas,
  openStageInput,
  parseOutlineText
};

return module.exports; })();
const {Plugin, ItemView, Modal, Menu, Notice, MarkdownRenderer, MarkdownRenderChild, Component, setIcon, PluginSettingTab, Setting} = require('obsidian');
const {LifeData, plainTitle} = __lifeData;
const {TodoData, DOMAINS, domainOf, STATUS_LABEL, BUCKETS, sortByPriority, urgencyOf, importanceOf, buildTimelineEntries, isBluxPath, isBluxCategory, validCanvasPath, EXCALIDRAW_TODO_ROOT, BLANK_EXCALIDRAW_TEMPLATE} = __todoData;
const {ResourceData, RESOURCE_MAP_PATH, RESOURCE_PALETTE} = typeof __resourceData !== 'undefined' ? __resourceData : {};
const {IdeaData, IDEA_ROOT, IDEA_NODES_PATH, IDEA_CARDS_DIR, IDEA_MAP_PATH, IDEA_PALETTE, IDEA_STAGES, IDEA_STAGE_LABEL, IDEA_ACTIVITIES, IDEA_ACTIVITY_LABEL, IDEA_PRIORITIES, isIdeaLive} = typeof __ideaData !== 'undefined' ? __ideaData : {};
const {KnowledgeGraphData, KGRAPH_PATH, KGRAPH_CANVAS_DEFAULT, KG_MASTERY, KG_MASTERY_LABEL, KG_KIND_LABEL, KG_EDGE_LABEL, filterGraphState, buildAgentPrompt} = typeof __kgraphData !== 'undefined' ? __kgraphData : {};
const {renderInlineMindmap, renderInlineLinks, tokenizeInlineLinks, openInlineLink} = typeof __mindmap !== 'undefined' ? __mindmap : {};
const {stageBox, drawTreeLinks, wheelZoomFactor, installCanvasGestures, installTreeCanvas, createAddOverlay, placeAddOverlay, revealInCanvas, edgePanCanvas, openStageInput, parseOutlineText} = typeof __mapCanvas !== 'undefined' ? __mapCanvas : {};
const {CollectionData, normalizeCollectionURL, parseLinkInput} = __collectionData;
const {ImageData, isImagePath} = __imageData;
const {ImageOrganizer} = __imageOrganizer;
const {JournalData, journalText, journalExcerpt} = __journalData;

const JOURNALS = {
  journal: {title: '日记', icon: 'book-open'},
  phd: {title: '读博日记', icon: 'graduation-cap'},
  love: {title: '恋爱日记', icon: 'heart'}
};
const COLLECTIONS = {
  journal: {title: '日记', icon: 'book-open'},
  blog: {title: 'Blog', icon: 'feather'},
  experience: {title: '经验帖', icon: 'lightbulb'},
  reading: {title: '读书日记', createTitle: '读书笔记', icon: 'book-marked'},
  handbook: {title: '手册', icon: 'library'},
  courses: {title: 'PhD 课程', icon: 'graduation-cap'},
  blux: {title: 'Blux 工作', createTitle: '工作文档', icon: 'box'}
};
const FEEDS = {
  scratch: {title: '随手记', icon: 'notebook-pen'},
  maxim: {title: '箴言', icon: 'quote'}
};
const INBOX_DOMAIN = {id: 'inbox', name: '待安置', label: 'INBOX', custom: true, inbox: true, color: '#8a8f86'};

function validDay(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && window.moment(value, 'YYYY-MM-DD', true).isValid();
}
function journalDateFromFile(file) {
  if (!file) return null;
  const day = file.basename?.match(/^(\d{4}-\d{2}-\d{2})(?!\d)/)?.[1];
  return validDay(day) ? day : null;
}
function el(parent, tag, cls, text) {
  const e = parent.ownerDocument.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = String(text);
  parent.append(e);
  return e;
}
function icon(parent, name) {
  const e = el(parent, 'span', 'life-icon');
  setIcon(e, name);
  e.setAttribute('aria-hidden', 'true');
  return e;
}
function btn(parent, label, action, cls = 'life-btn', symbol) {
  const b = el(parent, 'button', cls);
  b.type = 'button';
  if (symbol) icon(b, symbol);
  el(b, 'span', '', label);
  b.addEventListener('click', event => Promise.resolve().then(() => action(event)).catch(report));
  return b;
}
function report(e) {
  console.error('[Dr.Shi Life]', e);
  new Notice(e?.message || String(e));
}
function fmtTime(ms) {
  return new Date(ms).toLocaleDateString('zh-CN', {month: '2-digit', day: '2-digit'});
}
function fullTime(value) {
  if (!value) return '时间未记录';
  return new Date(value).toLocaleString('zh-CN', {year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false});
}
function localDay() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function todayISO() { return localDay(); }
function capList(list) { return Array.isArray(list) ? list.slice(0, 30) : list; }

function clusterOffset(n, edge = 0) {
  if (!n) return [0, 0];
  if (edge !== 0) {
    let ring = 1, left = n - 1;
    while (left >= 3 * ring + 1) { left -= 3 * ring + 1; ring++; }
    const count = 3 * ring + 1, a = -Math.PI / 2 + Math.PI * (left + 0.5) / count;
    return [Math.round(Math.cos(a) * 14 * ring) * edge, Math.round(Math.sin(a) * 14 * ring)];
  }
  let ring = 1, left = n - 1;
  while (left >= 6 * ring) { left -= 6 * ring; ring++; }
  const a = 2 * Math.PI * left / (6 * ring) + (ring % 2 ? 0 : Math.PI / (6 * ring));
  return [Math.round(Math.cos(a) * 14 * ring), Math.round(Math.sin(a) * 14 * ring)];
}
function daysUntil(due) {
  if (!due) return null;
  const a = new Date(due + 'T00:00:00'), b = new Date(todayISO() + 'T00:00:00');
  return Math.round((a - b) / 86400000);
}
function dueLabel(due) {
  const d = daysUntil(due);
  if (d === null) return '';
  if (d < 0) return `逾期 ${-d} 天`;
  if (d === 0) return '今天';
  if (d === 1) return '明天';
  return d <= 14 ? `${d} 天后` : due.slice(5);
}
function dueTone(due) {
  const d = daysUntil(due);
  if (d === null) return '';
  return d < 0 ? 'is-overdue' : d <= 3 ? 'is-soon' : '';
}
function isOpen(t) {
  return t.status === 'todo' || t.status === 'doing' || t.status === 'waiting';
}
function timeBar(t) {
  const days = daysUntil(t.due);
  if (days === null) return {kind: 'undated', percent: null, label: '未定', detail: ''};
  return {
    kind: days < 0 ? 'overdue' : days <= 3 ? 'soon' : 'dated',
    percent: Math.max(0, Math.min(100, Math.round(days / 30 * 100))),
    label: days < 0 ? `逾期 ${-days} 天` : days === 0 ? '今天' : `剩余 ${days} 天`,
    detail: `截止 ${t.due}`
  };
}

const INLINE_TAG_RE = /(^|[\s\u3000])(#(?:[\p{L}\p{N}_/-]*[\p{L}_-][\p{L}\p{N}_/-]*))/gu;
const ACTIVE_TAG_TOKEN_RE = /(?:^|[\s\u3000])(#([\p{L}\p{N}_/-]*))$/u;

function collectVaultTags(app) {
  const raw = app?.metadataCache?.getTags?.();
  if (!raw || typeof raw !== 'object') return [];
  return Object.entries(raw)
    .filter(([k, v]) => typeof k === 'string' && k.startsWith('#') && k.length > 1 && Number(v) > 0)
    .map(([tag, count]) => ({tag, count: Number(count) || 0}))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'zh-CN'));
}

function renderTagBackdrop(backdrop, text) {
  const str = String(text || '');
  if (typeof backdrop.empty === 'function') backdrop.empty();
  else backdrop.textContent = '';
  const doc = backdrop.ownerDocument;
  INLINE_TAG_RE.lastIndex = 0;
  let last = 0, hasTag = false, m;
  const pushText = s => {
    if (!s) return;
    if (doc?.createTextNode) backdrop.appendChild(doc.createTextNode(s));
    else el(backdrop, 'span', '', s);
  };
  while ((m = INLINE_TAG_RE.exec(str)) !== null) {
    const prefix = m[1] || '', tag = m[2], tagStart = m.index + prefix.length;
    if (tagStart > last) pushText(str.slice(last, tagStart));
    el(backdrop, 'mark', 'jv-tag-hl', tag);
    hasTag = true;
    last = tagStart + tag.length;
  }
  if (last < str.length) pushText(str.slice(last));
  if (str.endsWith('\n')) pushText(' ');
  return hasTag;
}

function installTagComposer(parent, textareaCls, app, {onInput, onKeydown} = {}) {
  const wrap = el(parent, 'div', 'jv-tag-field');
  const backdrop = el(wrap, 'div', 'jv-tag-backdrop');
  backdrop.setAttribute('aria-hidden', 'true');
  const input = el(wrap, 'textarea', textareaCls);
  const suggest = el(wrap, 'div', 'jv-tag-suggest');
  suggest.hidden = true;
  suggest.setAttribute('role', 'listbox');
  let items = [], activeIdx = 0, activeRange = null;
  const closeSuggest = () => { items = []; activeIdx = 0; activeRange = null; suggest.hidden = true; suggest.empty?.(); };
  const syncBackdrop = () => {
    const hasTag = renderTagBackdrop(backdrop, input.value || '');
    wrap.classList?.toggle?.('has-tag-hl', hasTag);
    input.classList?.toggle?.('has-tag-hl', hasTag);
    if (typeof input.scrollTop === 'number') backdrop.scrollTop = input.scrollTop;
    if (typeof input.scrollLeft === 'number') backdrop.scrollLeft = input.scrollLeft;
    return hasTag;
  };
  const applyChoice = tag => {
    if (!activeRange) return;
    const val = String(input.value || '');
    const before = val.slice(0, activeRange.start), after = val.slice(activeRange.end);
    const sep = after.startsWith(' ') || after.startsWith('\n') ? '' : ' ';
    input.value = before + tag + sep + after;
    const pos = before.length + tag.length + sep.length;
    if (typeof input.setSelectionRange === 'function') input.setSelectionRange(pos, pos);
    closeSuggest();
    syncBackdrop();
    onInput?.();
    input.focus?.();
  };
  const paintSuggest = () => {
    suggest.empty?.();
    if (!items.length) { suggest.hidden = true; return; }
    suggest.hidden = false;
    items.forEach((it, idx) => {
      const row = el(suggest, 'button', 'jv-tag-opt' + (idx === activeIdx ? ' is-active' : ''));
      row.type = 'button'; row.setAttribute('role', 'option'); row.setAttribute('aria-selected', String(idx === activeIdx));
      el(row, 'span', 'jv-tag-opt-name', it.tag);
      if (it.count > 0) el(row, 'span', 'jv-tag-opt-count', String(it.count));
      row.addEventListener('pointerdown', e => { e.preventDefault(); });
      row.addEventListener('mousedown', e => { e.preventDefault(); });
      row.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); applyChoice(it.tag); });
    });
  };
  const updateSuggest = () => {
    const val = String(input.value || '');
    const caret = typeof input.selectionStart === 'number' ? input.selectionStart : val.length;
    const end = typeof input.selectionEnd === 'number' ? input.selectionEnd : caret;
    if (caret !== end) { closeSuggest(); return; }
    const match = val.slice(0, caret).match(ACTIVE_TAG_TOKEN_RE);
    if (!match) { closeSuggest(); return; }
    const fullToken = match[1], query = (match[2] || '').toLowerCase(), start = caret - fullToken.length;
    const pool = collectVaultTags(app);
    if (!pool.length) { closeSuggest(); return; }
    const scored = [];
    for (const item of pool) {
      const lower = item.tag.slice(1).toLowerCase();
      if (query && !lower.includes(query)) continue;
      if (query && lower === query && val[caret] === ' ') continue;
      scored.push({item, rank: query ? (lower.startsWith(query) ? 0 : 1) : 0});
    }
    scored.sort((a, b) => a.rank - b.rank || b.item.count - a.item.count || a.item.tag.localeCompare(b.item.tag, 'zh-CN'));
    items = scored.slice(0, 8).map(s => s.item);
    if (!items.length) { closeSuggest(); return; }
    activeRange = {start, end: caret};
    activeIdx = Math.min(activeIdx, items.length - 1);
    paintSuggest();
  };
  input.addEventListener('input', () => { syncBackdrop(); updateSuggest(); onInput?.(); });
  input.addEventListener('scroll', () => { backdrop.scrollTop = input.scrollTop; backdrop.scrollLeft = input.scrollLeft; });
  input.addEventListener('click', () => updateSuggest());
  input.addEventListener('blur', () => closeSuggest());
  input.addEventListener('keydown', e => {
    if (e.isComposing || e.keyCode === 229) return;
    if (!suggest.hidden && items.length) {
      if (e.key === 'ArrowDown') { e.preventDefault(); activeIdx = (activeIdx + 1) % items.length; paintSuggest(); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); activeIdx = (activeIdx - 1 + items.length) % items.length; paintSuggest(); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); applyChoice(items[activeIdx].tag); return; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeSuggest(); return; }
    }
    onKeydown?.(e);
  });
  return {wrap, backdrop, input, suggest, sync: () => { syncBackdrop(); closeSuggest(); }, updateSuggest, closeSuggest, isSuggestOpen: () => !suggest.hidden && items.length > 0};
}

function openVaultTagSearch(app, tagText) {
  const clean = String(tagText || '').trim();
  if (!clean) return;
  const q = clean.startsWith('#') ? `tag:${clean}` : `tag:#${clean}`;
  const search = app?.internalPlugins?.getPluginById?.('global-search')?.instance;
  if (typeof search?.openGlobalSearch === 'function') search.openGlobalSearch(q);
}

class CreateNoteModal extends Modal {
  constructor(plugin, kind, onDone) { super(plugin.app); this.plugin = plugin; this.kind = kind; this.onDone = onDone; }
  onOpen() {
    this.contentEl.classList.add('life-modal');
    el(this.contentEl, 'h2', '', `新建${COLLECTIONS[this.kind].createTitle || COLLECTIONS[this.kind].title}`);
    const form = el(this.contentEl, 'form', 'life-form');
    const label = el(form, 'label', '', '标题');
    const input = el(label, 'input', '');
    input.required = true;
    input.maxLength = 120;
    input.placeholder = this.kind === 'blux' ? '产品方案、会议记录、开发记录…' : this.kind === 'reading' ? '《书名》或阅读主题' : '输入标题…';
    const error = el(form, 'div', 'life-form-error');
    error.setAttribute('role', 'alert');
    const save = el(form, 'button', 'life-btn is-primary', '创建并打开');
    save.type = 'submit';
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (save.disabled) return;
      save.disabled = true;
      error.textContent = '';
      try {
        const f = await this.plugin.data.createNote(this.kind, input.value);
        this.close();
        try { await this.onDone(f); }
        catch (openError) { report(openError); new Notice('笔记已创建，可以在对应目录中打开。'); }
      } catch (err) {
        error.textContent = err.message;
        save.disabled = false;
      }
    });
    setTimeout(() => input.focus(), 30);
  }
  onClose() { this.contentEl.empty(); }
}

// iOS keyboards resize the visual viewport without resizing the layout viewport.
function trackEntryViewport(modal) {
  const win = modal.contentEl.ownerDocument.defaultView, viewport = win?.visualViewport;
  if (!win) return () => {};
  const update = () => {
    modal.modalEl.style.setProperty('--life-visible-height', Math.max(1, viewport?.height || win.innerHeight) + 'px');
    modal.modalEl.style.setProperty('--life-visible-top', Math.max(0, viewport?.offsetTop || 0) + 'px');
  };
  update();
  win.addEventListener('resize', update);
  viewport?.addEventListener('resize', update);
  viewport?.addEventListener('scroll', update);
  return () => {
    win.removeEventListener('resize', update);
    viewport?.removeEventListener('resize', update);
    viewport?.removeEventListener('scroll', update);
  };
}

class EntryEditModal extends Modal {
  constructor(view, entry) {
    super(view.app);
    this.view = view;
    this.plugin = view.plugin;
    this.key = 'edit:' + entry.path;
    const draft = this.plugin.getDraft(this.key);
    this.entry = draft?.entry || entry;
    this.initial = draft?.body ?? entry.body;
  }
  onOpen() {
    this.modalEl.classList.add('life-entry-dialog');
    this.contentEl.classList.add('life-modal', 'life-entry-modal');
    this.stopViewport = trackEntryViewport(this);
    el(this.contentEl, 'h2', '', '编辑记录');
    const toolbar = el(this.contentEl, 'div', 'life-entry-toolbar');
    const dismiss = el(toolbar, 'button', 'life-btn is-quiet', '收起键盘'); dismiss.type = 'button';
    const save = el(toolbar, 'button', 'life-btn is-primary', '保存修改'); save.type = 'button';
    const err = el(this.contentEl, 'div', 'life-form-error'); err.setAttribute('role', 'alert');
    const form = el(this.contentEl, 'form', 'life-form');
    const label = el(form, 'label', '', '内容');
    const text = el(label, 'textarea', 'life-entry-editor');
    text.value = this.initial; text.required = true; text.rows = 10;
    const status = el(form, 'p', 'life-status', fullTime(this.entry.created));
    dismiss.addEventListener('click', () => { text.blur(); dismiss.focus({preventScroll: true}); });
    save.addEventListener('click', () => { text.blur(); form.requestSubmit(); });
    let busy = false, deleteArmed = false, remove, cancelDelete;
    const remember = () => this.plugin.setDraft(this.key, {entry: this.entry, body: text.value});
    const resetDelete = () => {
      deleteArmed = false;
      if (remove) remove.querySelector('span').textContent = '删除这条随手记';
      if (cancelDelete) cancelDelete.hidden = true;
    };
    text.addEventListener('input', () => { remember(); resetDelete(); status.textContent = '草稿已暂存'; });
    text.addEventListener('blur', () => this.plugin.saveState().catch(report));
    const actions = el(form, 'div', 'life-compose-actions');
    const open = btn(actions, '打开原文核对', () => this.view.openFile(this.entry.path), 'life-btn is-quiet is-small');
    const close = btn(actions, '关闭，保留草稿', () => { if (!busy) this.close(); }, 'life-btn is-quiet is-small');
    let discardArmed = false;
    const discard = btn(actions, '放弃编辑草稿', () => {
      if (busy) return;
      if (!discardArmed) { discardArmed = true; discard.querySelector('span').textContent = '确认放弃此草稿'; return; }
      this.plugin.setDraft(this.key, null);
      this.close();
      this.view.refresh(['snap']).catch(report);
    }, 'life-btn is-quiet is-small');
    const setBusy = value => {
      busy = value;
      for (const control of [text, open, close, discard, save, dismiss, remove, cancelDelete]) if (control) control.disabled = value;
    };
    const finish = async message => {
      this.plugin.setDraft(this.key, null);
      try { await this.plugin.saveState(); } catch (error) { report(error); }
      this.close();
      new Notice(message);
      if (this.view.contentEl.isConnected) await this.view.refresh(['snap']);
    };
    if (this.entry.path.startsWith('0-Inbox/随手记/')) {
      const deletion = el(form, 'div', 'life-entry-delete');
      remove = btn(deletion, '删除这条随手记', async () => {
        if (busy) return;
        if (!deleteArmed) {
          deleteArmed = true;
          remove.querySelector('span').textContent = '确认删除';
          cancelDelete.hidden = false;
          status.textContent = '移入本库回收站（.trash），并清除编辑草稿。';
          return;
        }
        remember(); setBusy(true); err.textContent = '';
        try { await this.plugin.data.deleteScratch(this.entry); }
        catch (error) { setBusy(false); resetDelete(); err.textContent = error.message + ' 编辑草稿仍保留。'; return; }
        await finish('随手记已移到本库回收站');
      }, 'life-btn is-danger is-small', 'trash-2');
      cancelDelete = btn(deletion, '取消删除', () => { resetDelete(); status.textContent = fullTime(this.entry.created); }, 'life-btn is-quiet is-small');
      cancelDelete.hidden = true;
    }
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (busy) return;
      setBusy(true); err.textContent = ''; remember();
      try { await this.plugin.data.updateEntry(this.entry, text.value); }
      catch (error) { err.textContent = error.message + ' 编辑草稿仍保留。'; setBusy(false); return; }
      await finish('修改已保存，首次记录时间不变');
    });
    text.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); form.requestSubmit(); }
    });
  }
  onClose() { this.stopViewport?.(); this.plugin.saveState().catch(report); this.contentEl.empty(); }
}

function collectionValues(entry) {
  return {url: entry?.url || '', title: entry?.title || '', notes: entry?.notes || '', tags: (entry?.tags || []).join(' ')};
}

function collectionForm(view, parent, entry, onDone) {
  const plugin = view.plugin, key = entry ? 'collect-edit:' + entry.path : 'compose:collect', saved = plugin.getDraft(key);
  const original = saved?.entry || entry, initial = saved?.values || collectionValues(entry);
  const form = el(parent, 'form', 'life-collect-form');
  const top = el(form, 'div', 'life-collect-paste');
  const urlLabel = el(top, 'label', 'life-collect-url-label', '网页链接');
  const url = el(urlLabel, 'input', '');
  url.type = 'text'; url.inputMode = 'url'; url.required = true; url.placeholder = '粘贴网页链接…'; url.value = initial.url;
  url.setAttribute('aria-label', '收集的网页链接');
  const save = el(top, 'button', 'life-btn is-primary', entry ? '保存修改' : '收进来'); save.type = 'submit';
  const detail = el(form, 'details', 'life-collect-fields');
  detail.open = !!entry || !!(initial.title || initial.notes || initial.tags);
  el(detail, 'summary', '', '标题、标签与摘录');
  const fields = el(detail, 'div', 'life-collect-fields-body');
  const titleLabel = el(fields, 'label', '', '标题');
  const title = el(titleLabel, 'input', ''); title.value = initial.title; title.placeholder = '留空则用网址'; title.maxLength = 240;
  const tagLabel = el(fields, 'label', '', '标签');
  const tags = el(tagLabel, 'input', ''); tags.value = initial.tags; tags.placeholder = '空格或逗号分隔';
  const notesLabel = el(fields, 'label', '', '摘录与备注');
  const notes = el(notesLabel, 'textarea', ''); notes.rows = 4; notes.value = initial.notes; notes.placeholder = '原文片段或备注…';
  const status = el(form, 'p', 'life-status', saved ? '已恢复草稿' : '⌘Enter 保存');
  const error = el(form, 'div', 'life-form-error'); error.setAttribute('role', 'alert');
  const duplicate = el(form, 'div', 'life-collect-duplicate');
  const values = () => ({url: url.value, title: title.value, notes: notes.value, tags: tags.value});
  const remember = () => { plugin.setDraft(key, {...(original ? {entry: original} : {}), values: values()}); };
  for (const field of [url, title, tags, notes]) {
    field.addEventListener('input', () => { remember(); status.textContent = '草稿已暂存'; });
    field.addEventListener('blur', () => plugin.saveState().catch(report));
  }
  url.addEventListener('blur', () => {
    duplicate.empty();
    try {
      const clean = normalizeCollectionURL(url.value);
      const match = view.collectionRecords?.find(e => !e.error && e.url === clean && e.path !== entry?.path);
      if (match) {
        el(duplicate, 'span', 'life-status', '该链接已收集过');
        btn(duplicate, '查看已有记录', () => view.readFile(match.path, 'collect'), 'life-btn is-quiet is-small');
      }
    } catch {}
  });
  if (entry) {
    const actions = el(form, 'div', 'life-compose-actions');
    btn(actions, '打开本地笔记', () => view.openFile(entry.path), 'life-btn is-quiet is-small');
  }
  let discardArmed = false;
  const discard = btn(form, '清空' + (entry ? '编辑' : '未保存') + '草稿', () => {
    if (!discardArmed) { discardArmed = true; discard.querySelector('span').textContent = '确认清空草稿'; return; }
    const reset = collectionValues(entry);
    for (const [field, value] of [[url, reset.url], [title, reset.title], [tags, reset.tags], [notes, reset.notes]]) field.value = value;
    plugin.setDraft(key, null);
    plugin.saveState().catch(report);
    status.textContent = entry ? '已恢复原记录' : '草稿已清空';
    discardArmed = false;
    discard.querySelector('span').textContent = '清空' + (entry ? '编辑' : '未保存') + '草稿';
  }, 'life-btn is-quiet is-small');
  const controls = [url, title, tags, notes, save, discard];
  const busy = value => controls.forEach(control => { control.disabled = value; });
  busy(!!view.feedSaving[key]);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (view.feedSaving[key]) return;
    remember(); view.feedSaving[key] = true; busy(true); error.textContent = '';
    const input = values();
    try {
      const value = {...input, tags: input.tags.split(/[\s,，]+/).filter(Boolean)};
      const result = entry ? await plugin.collections.update(original, value) : await plugin.collections.create(value);
      plugin.setDraft(key, null);
      try { await plugin.saveState(); } catch (err) { report(err); }
      view.feedSaving[key] = false;
      new Notice(entry ? '收集内容已更新，首次保存时间不变' : '已收入信息收集');
      await onDone(result);
    } catch (err) {
      view.feedSaving[key] = false;
      busy(false);
      error.textContent = err.message + ' 草稿仍保留。';
    }
  });
  form.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); form.requestSubmit(); }
  });
  return form;
}

class CollectionEditModal extends Modal {
  constructor(view, entry) { super(view.app); this.view = view; this.entry = entry; }
  onOpen() {
    this.contentEl.classList.add('life-modal', 'life-collect-modal');
    el(this.contentEl, 'h2', '', '编辑收集');
    el(this.contentEl, 'p', 'life-status', fullTime(this.entry.created));
    collectionForm(this.view, this.contentEl, this.entry, async () => { this.close(); await this.view.refresh(['snap']); });
  }
  onClose() { this.view.plugin.saveState().catch(report); this.contentEl.empty(); }
}

class JournalCreateModal extends Modal {
  constructor(plugin, kind, date, onDone) { super(plugin.app); this.plugin = plugin; this.kind = kind; this.date = date || localDay(); this.onDone = onDone; }
  onOpen() {
    this.contentEl.classList.add('life-modal', 'life-journal-modal');
    el(this.contentEl, 'h2', '', '写' + JOURNALS[this.kind].title);
    const form = el(this.contentEl, 'form', 'life-form');
    const dl = el(form, 'label', '', '记录日期');
    const date = el(dl, 'input', ''); date.type = 'date'; date.value = this.date; date.required = true;
    let title;
    if (this.kind !== 'journal') {
      const tl = el(form, 'label', '', '标题（可留空）');
      title = el(tl, 'input', ''); title.placeholder = '输入标题，留空则按日期命名'; title.maxLength = 120;
    }
    const error = el(form, 'div', 'life-form-error'); error.setAttribute('role', 'alert');
    const save = el(form, 'button', 'life-btn is-primary', '创建并开始写'); save.type = 'submit';
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (save.disabled) return;
      save.disabled = true;
      try { const file = await this.plugin.journals.create(this.kind, date.value, title?.value || ''); this.close(); await this.onDone(file); }
      catch (err) { error.textContent = err.message; save.disabled = false; }
    });
    setTimeout(() => (title || date).focus(), 30);
  }
  onClose() { this.contentEl.empty(); }
}

class TodoDetailModal extends Modal {
  constructor(view, todo) { super(view.app); this.view = view; this.todo = todo; }
  async onOpen() {
    const t = this.todo, c = this.contentEl, isBlux = t.external === 'bluxob' || isBluxPath?.(t.path);
    this.modalEl.classList.add('jv-modal-shell');
    c.classList.add('dr-life', 'jv-modal');
    const head = el(c, 'header', 'jv-modal-head');
    el(head, 'div', 'jv-kicker', `${t.category}${t.code ? ' · ' + t.code : ''}`);
    const titleRow = el(head, 'div', 'jv-modal-title-row');
    const titleEl = el(titleRow, 'h2', 'jv-modal-title', t.title);
    if (typeof this.view.plugin?.todos?.rename === 'function') {
      let editingTitle = false;
      const editTitleBtn = btn(titleRow, '', () => startTitleEdit(), 'jv-icon-btn jv-modal-title-edit', 'pencil');
      editTitleBtn.setAttribute('aria-label', '修改卡片名称');
      editTitleBtn.title = '修改卡片名称';
      const startTitleEdit = () => {
        if (editingTitle) return;
        editingTitle = true;
        titleRow.hidden = true;
        const form = el(head, 'form', 'jv-title-editor');
        const inp = el(form, 'input', 'jv-title-input');
        inp.type = 'text'; inp.maxLength = 80; inp.value = t.title; inp.setAttribute('aria-label', '卡片名称');
        const acts = el(form, 'div', 'jv-due-actions');
        const saveB = el(acts, 'button', 'jv-btn is-primary', '保存名称'); saveB.type = 'submit';
        const cancelB = btn(acts, '取消', () => stopTitleEdit(), 'jv-btn is-quiet');
        const errEl = el(form, 'div', 'jv-error'); errEl.setAttribute('role', 'alert');
        let saving = false;
        const stopTitleEdit = () => { editingTitle = false; form.remove(); titleRow.hidden = false; };
        form.addEventListener('submit', async ev => {
          ev.preventDefault();
          if (saving) return;
          const next = inp.value.replace(/\s+/g, ' ').trim();
          if (!next) { errEl.textContent = '标题不能为空。'; return; }
          if (next === t.title) { stopTitleEdit(); return; }
          saving = true; saveB.disabled = true; cancelB.disabled = true; errEl.textContent = '';
          try {
            const newPath = await this.view.renameTodo(t, next);
            const latest = (this.view.todos || []).find(x => x.path === newPath);
            if (latest) t.title = latest.title;
            titleEl.textContent = t.title;
            new Notice('已更新卡片名称');
            stopTitleEdit();
          } catch (err) {
            saving = false; saveB.disabled = false; cancelB.disabled = false;
            errEl.textContent = err.message;
          }
        });
        inp.addEventListener('keydown', ev => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); stopTitleEdit(); } });
        setTimeout(() => { inp.focus?.(); inp.select?.(); }, 10);
      };
      titleEl.addEventListener('dblclick', () => startTitleEdit());
    }
    const meta = el(c, 'div', 'jv-modal-meta');
    el(meta, 'span', 'jv-pill is-' + t.status, STATUS_LABEL[t.status]);
    if (t.due) el(meta, 'span', 'jv-pill ' + dueTone(t.due), `截止 ${t.due} · ${dueLabel(t.due)}`);
    else if (t.window || t.stageOrder != null) el(meta, 'span', 'jv-pill is-milestone', `阶段 ${t.window || ('第 ' + t.stageOrder + ' 步')}`);
    const cite = btn(meta, '复制引用', async () => {
      const text = isBlux
        ? (t.href ? `[${t.title}](${t.href})` : t.bluxRel || t.path)
        : (() => {
          const file = this.app.vault.getAbstractFileByPath(t.path);
          const link = file && this.app.metadataCache?.fileToLinktext ? this.app.metadataCache.fileToLinktext(file, '') : t.path.replace(/\.md$/i, '');
          return link === t.title ? `[[${link}]]` : `[[${link}|${t.title}]]`;
        })();
      await navigator.clipboard.writeText(text);
      new Notice('已复制引用：' + text);
    }, 'jv-btn is-quiet jv-cite', 'link');
    cite.title = isBlux ? '复制 BluxOb 卡片链接' : '复制双链引用';

    const dueForm = el(c, 'form', 'jv-due-editor'), dueFieldLabel = el(dueForm, 'label', 'jv-field');
    el(dueFieldLabel, 'span', '', '截止日期');
    const dueInput = el(dueFieldLabel, 'input', '');
    dueInput.type = 'date'; dueInput.value = t.due || ''; dueInput.setAttribute('aria-label', '截止日期');
    const dueActions = el(dueForm, 'div', 'jv-due-actions'), dueSave = el(dueActions, 'button', 'jv-btn is-primary', '保存日期');
    dueSave.type = 'submit';
    const dueError = el(dueForm, 'div', 'jv-error'); dueError.setAttribute('role', 'alert');
    let dueSaving = false;
    const saveDue = async value => {
      if (dueSaving) return;
      dueSaving = true; dueError.textContent = ''; dueSave.disabled = true; dueClear.disabled = true;
      try { await this.view.changeTodoDue(t, String(value || '')); new Notice(value ? `截止日期已改为 ${value}` : '已清除截止日期'); this.close(); }
      catch (error) { dueError.textContent = error.message; }
      finally { dueSaving = false; dueSave.disabled = false; dueClear.disabled = false; }
    };
    const dueClear = btn(dueActions, '清除日期', () => saveDue(''), 'jv-btn is-quiet');
    dueForm.addEventListener('submit', event => { event.preventDefault(); saveDue(dueInput.value); });

    if (!t.due && this.view.plugin?.todos?.setTimeline) {
      const stForm = el(c, 'form', 'jv-due-editor jv-stage-editor');
      const winLabel = el(stForm, 'label', 'jv-field');
      el(winLabel, 'span', '', '必然阶段');
      const winInput = el(winLabel, 'input', '');
      winInput.type = 'text'; winInput.maxLength = 40; winInput.placeholder = '如 2027-11 ~ 2028-02 或 开题后'; winInput.value = t.window || ''; winInput.setAttribute('aria-label', '必然阶段窗口');
      const ordLabel = el(stForm, 'label', 'jv-field jv-stage-order');
      el(ordLabel, 'span', '', '顺序');
      const ordInput = el(ordLabel, 'input', '');
      ordInput.type = 'number'; ordInput.min = '0'; ordInput.step = '1'; ordInput.placeholder = '30'; ordInput.value = t.stageOrder == null ? '' : String(t.stageOrder); ordInput.setAttribute('aria-label', '阶段顺序号');
      const stActions = el(stForm, 'div', 'jv-due-actions'), stSave = el(stActions, 'button', 'jv-btn is-quiet', '保存阶段'); stSave.type = 'submit';
      const stError = el(stForm, 'div', 'jv-error'); stError.setAttribute('role', 'alert');
      let stSaving = false;
      const saveStage = async (w, o) => {
        if (stSaving) return;
        stSaving = true; stError.textContent = ''; stSave.disabled = true; stClear.disabled = true;
        try { await this.view.changeTodoTimeline(t, {window: w, stageOrder: o}); new Notice(w || o !== '' ? '已更新阶段节点' : '已移除阶段节点'); this.close(); }
        catch (error) { stError.textContent = error.message; }
        finally { stSaving = false; stSave.disabled = false; stClear.disabled = false; }
      };
      const stClear = btn(stActions, '清除阶段', () => saveStage('', ''), 'jv-btn is-quiet');
      stForm.addEventListener('submit', event => { event.preventDefault(); saveStage(winInput.value, ordInput.value); });
    }
    if (!t.due) {
      const picker = el(c, 'div', 'jv-bucket-picker');
      el(picker, 'span', 'jv-kicker', '未设日期分组');
      const row = el(picker, 'div', 'jv-seg');
      for (const bucket of BUCKETS) {
        const b = btn(row, bucket.label, async () => { if ((t.bucket || '') === bucket.id) return; await this.view.changeTodoBucket(t, bucket.id); this.close(); }, (t.bucket || '') === bucket.id ? 'is-active' : '');
        b.title = bucket.hint;
        b.setAttribute('aria-pressed', String((t.bucket || '') === bucket.id));
      }
    }
    const labels = this.view.mapMeta?.().labels || [];
    if (labels.length) {
      const row = el(c, 'div', 'jv-label-picker');
      el(row, 'span', 'jv-kicker', '颜色标签');
      const chips = el(row, 'div', 'jv-label-chips');
      const current = labels.some(l => l.id === t.label) ? t.label : '';
      for (const label of [{id: '', name: '无', color: ''}, ...labels]) {
        const on = current === label.id;
        const b = btn(chips, label.name, async () => { if (on) return; await this.view.changeTodoLabel(t, label.id); this.close(); }, 'jv-label-chip' + (on ? ' is-active' : ''));
        b.setAttribute('aria-pressed', String(on));
        if (label.color) b.style.setProperty('--dot-color', label.color);
      }
    }
    this.quadEditor(c, t);
    if (t.summary) el(c, 'p', 'jv-modal-summary', t.summary);
    const body = el(c, 'div', 'jv-modal-body markdown-rendered');
    if (t.detail) {
      const comp = new Component(); comp.load(); this.comp = comp;
      await MarkdownRenderer.render(this.app, t.detail, body, isBlux ? '' : t.path, comp);
      body.addEventListener('click', e => {
        const tagLink = e.target.closest?.('a.tag');
        if (tagLink) { e.preventDefault(); e.stopPropagation(); openVaultTagSearch(this.app, tagLink.getAttribute('href') || tagLink.textContent); return; }
        const a = e.target.closest?.('a.internal-link');
        if (a) { e.preventDefault(); e.stopPropagation(); this.app.workspace.openLinkText(a.getAttribute('data-href') || a.getAttribute('href'), isBlux ? '' : t.path, 'tab').catch(report); }
      }, true);
    } else el(body, 'p', 'jv-muted', '暂无详细描述。');
    const out = el(c, 'div', 'jv-modal-output');
    el(out, 'div', 'jv-kicker', isBlux ? 'BluxOb 原卡' : '产出目录');
    el(out, 'code', '', isBlux ? (t.bluxRel || t.output || t.path) : t.output);
    const act = el(c, 'div', 'jv-modal-actions');
    const set = s => async () => { try { await this.view.changeTodoStatus(t, s); this.close(); } catch (e) { report(e); } };
    if (t.status !== 'doing' && isOpen(t)) btn(act, '开始', set('doing'), 'jv-btn', 'play');
    if (isOpen(t)) btn(act, '完成', set('done'), 'jv-btn is-primary', 'check');
    else btn(act, '重新打开', set('todo'), 'jv-btn', 'rotate-ccw');
    if (t.status === 'done' && this.view.taskFilter === 'open') {
      const hidden = this.view.isDoneHidden?.(t.path, this.view.currentDoneScope?.());
      btn(act, hidden ? '取消隐藏' : '从看板隐藏', () => {
        this.view.toggleDoneHidden?.({todo: t, scope: this.view.currentDoneScope(), immediate: true});
        this.close();
      }, 'jv-btn is-quiet', hidden ? 'eye' : 'eye-off');
    }
    if (t.status !== 'archived') btn(act, '归档', set('archived'), 'jv-btn is-quiet', 'archive');
    const canvasGroup = el(act, 'div', 'jv-btn-split');
    const canvasBtn = btn(canvasGroup, '思考画布', async e => {
      if (canvasBtn.disabled) return;
      canvasBtn.disabled = true;
      try {
        await this.view.openTodoCanvas(t, { split: Boolean(e?.ctrlKey || e?.metaKey || e?.altKey) });
        this.close();
      } catch (err) { report(err); }
      finally { canvasBtn.disabled = false; }
    }, 'jv-btn is-quiet', 'pen-tool');
    canvasBtn.title = t.canvas ? '打开思考画布：' + t.canvas : '创建并打开思考画布';
    const canvasSplitBtn = btn(canvasGroup, '', async () => {
      if (canvasSplitBtn.disabled) return;
      canvasSplitBtn.disabled = true;
      try {
        await this.view.openTodoCanvas(t, { split: true });
        this.close();
      } catch (err) { report(err); }
      finally { canvasSplitBtn.disabled = false; }
    }, 'jv-btn is-quiet jv-btn-icon', 'columns-2');
    canvasSplitBtn.setAttribute('aria-label', '在分屏打开思考画布');
    canvasSplitBtn.title = '在分屏打开思考画布';
    if (isBlux) {
      btn(act, '在 BluxOb 打开原卡', () => { this.close(); this.view.openBluxTask(t); }, 'jv-btn is-quiet', 'external-link');
    } else {
      btn(act, '打开产出目录', async () => {
        try {
          const p = await this.view.plugin.todos.ensureOutput(t);
          const f = this.app.vault.getAbstractFileByPath(p);
          if (f) this.app.workspace.getLeavesOfType('file-explorer')[0]?.view?.revealInFolder?.(f);
          new Notice('产出目录：' + p);
        } catch (e) { report(e); }
      }, 'jv-btn is-quiet', 'folder-open');
      btn(act, '编辑卡片', () => { this.close(); this.view.openFile(t.path, true).catch(report); }, 'jv-btn is-quiet', 'pencil');
      let deleteArmed = false;
      const remove = btn(act, '删除待办', async () => {
        const labels = remove.querySelectorAll('span');
        if (!deleteArmed) { deleteArmed = true; labels[labels.length - 1].textContent = '确认移到回收站'; return; }
        try { await this.view.deleteTodo(t); this.close(); }
        catch (error) { deleteArmed = false; labels[labels.length - 1].textContent = '删除待办'; report(error); }
      }, 'jv-btn is-quiet is-danger', 'trash-2');
      remove.title = '移入本库回收站';
      const form = el(c, 'form', 'jv-form jv-output-form'); form.hidden = true;
      const label = el(form, 'label', 'jv-field'); el(label, 'span', '', '产出标题');
      const title = el(label, 'input', ''); title.required = true; title.maxLength = 80; title.value = t.title;
      const error = el(form, 'div', 'jv-error'); error.setAttribute('role', 'alert');
      const save = el(form, 'button', 'jv-btn is-primary', '创建并打开'); save.type = 'submit';
      const create = btn(act, '新建产出', () => { form.hidden = !form.hidden; create.setAttribute('aria-expanded', String(!form.hidden)); if (!form.hidden) title.focus(); }, 'jv-btn', 'file-plus');
      create.setAttribute('aria-expanded', 'false');
      form.addEventListener('submit', async e => {
        e.preventDefault();
        if (save.disabled) return;
        save.disabled = true; error.textContent = '';
        let file;
        try { file = await this.view.plugin.todos.createOutput(t, {title: title.value}); }
        catch (err) { error.textContent = err.message; save.disabled = false; return; }
        this.close();
        new Notice('产出已保存到这张卡片的目录');
        try { await this.view.openFile(file.path, true); } catch (err) { report(err); }
      });
    }
  }
  quadEditor(c, t) {
    const box = el(c, 'section', 'jv-quad-editor');
    el(box, 'span', 'jv-kicker', '四象限位置');
    const body = el(box, 'div', 'jv-quad-body');
    const mini = el(body, 'div', 'jv-quad-mini');
    mini.title = '拖动圆点调整重要性与紧急度';
    const point = el(mini, 'span', 'jv-quad-point');
    const fields = el(body, 'div', 'jv-quad-fields');
    let imp = importanceOf(t), urg = Math.round(urgencyOf(t, todayISO()) * 100);
    const slider = (label, value) => {
      const l = el(fields, 'label', 'jv-quad-field');
      el(l, 'span', '', label);
      const range = el(l, 'input', ''); range.type = 'range'; range.min = '0'; range.max = '100'; range.step = '1'; range.value = String(value);
      const out = el(l, 'output', '', String(value));
      return {range, out};
    };
    const I = slider('重要性', imp), U = slider('紧急度', urg), note = el(fields, 'p', 'jv-quad-note');
    const actions = el(fields, 'div', 'jv-quad-actions');
    const reset = btn(actions, '紧急度恢复按截止日期', async () => {
      if (await save({urgency: ''})) { urg = Math.round(urgencyOf(t, todayISO()) * 100); U.range.value = String(urg); paint(); }
    }, 'jv-btn is-quiet', 'rotate-ccw');
    btn(actions, '在四象限中查看', () => { this.close(); this.view.navigate('matrix'); }, 'jv-btn is-quiet', 'crosshair');
    const status = () => {
      note.textContent = t.urgency != null ? '紧急度已手动固定' : t.due ? '紧急度随截止日计算' : '';
      reset.hidden = t.urgency == null;
    };
    const paint = () => { point.style.left = urg + '%'; point.style.bottom = imp + '%'; I.out.textContent = String(imp); U.out.textContent = String(urg); };
    const save = async change => { try { await this.view.changeTodoMatrix(t, change); status(); return true; } catch (error) { report(error); return false; } };
    I.range.addEventListener('input', () => { imp = Number(I.range.value); paint(); });
    I.range.addEventListener('change', () => save({importance: imp}));
    U.range.addEventListener('input', () => { urg = Number(U.range.value); paint(); });
    U.range.addEventListener('change', () => save({urgency: urg}));
    let drag = null;
    const place = event => {
      const r = mini.getBoundingClientRect(), w = r.width || 1, h = r.height || 1;
      urg = Math.round(Math.max(0, Math.min(1, (event.clientX - r.left) / w)) * 100);
      imp = Math.round(Math.max(0, Math.min(1, 1 - (event.clientY - r.top) / h)) * 100);
      I.range.value = String(imp); U.range.value = String(urg); paint();
    };
    mini.addEventListener('pointerdown', event => { if (event.button) return; drag = {imp, urg}; mini.setPointerCapture?.(event.pointerId); place(event); });
    mini.addEventListener('pointermove', event => { if (drag) place(event); });
    mini.addEventListener('pointerup', async () => {
      if (!drag) return;
      const before = drag; drag = null;
      const change = {};
      if (imp !== before.imp) change.importance = imp;
      if (urg !== before.urg) change.urgency = urg;
      if (Object.keys(change).length) await save(change);
    });
    mini.addEventListener('pointercancel', () => { if (!drag) return; ({imp, urg} = drag); drag = null; I.range.value = String(imp); U.range.value = String(urg); paint(); });
    status(); paint();
  }
  onClose() { this.comp?.unload(); this.contentEl.empty(); }
}

class TodoCreateModal extends Modal {
  constructor(view, preset = {}) { super(view.app); this.view = view; this.preset = preset; }
  onOpen() {
    const c = this.contentEl;
    this.modalEl.classList.add('jv-modal-shell');
    c.classList.add('dr-life', 'jv-modal');
    el(c, 'h2', 'jv-modal-title', '新建待办');
    const form = el(c, 'form', 'jv-form');
    const field = (label, tag = 'input') => { const l = el(form, 'label', 'jv-field'); el(l, 'span', '', label); return el(l, tag, ''); };
    const title = field('标题'); title.required = true; title.maxLength = 80; title.value = this.preset.title || ''; title.placeholder = '一眼看懂的短标题';
    const summary = field('简述'); summary.maxLength = 120; summary.placeholder = '一句话摘要（可选）';
    const cat = field('分类', 'select');
    const rawCats = this.view.plugin.todos.categories(this.view.todos || []);
    const cats = ['Default', ...rawCats.filter(x => x !== 'Default')];
    if (this.preset.category && !cats.includes(this.preset.category)) cats.unshift(this.preset.category);
    for (const k of cats) { const o = el(cat, 'option', '', k); o.value = k; }
    cat.value = this.preset.category || 'Default';
    const due = field('截止日期'); due.type = 'date';
    const win = field('必然阶段窗口'); win.maxLength = 40; win.placeholder = '日期待定时填，如 2027-11 ~ 2028-02';
    const detail = field('完整描述', 'textarea'); detail.rows = 5;
    const err = el(form, 'div', 'jv-error'); err.setAttribute('role', 'alert');
    const submit = el(form, 'button', 'jv-btn is-primary', '创建卡片'); submit.type = 'submit';
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (submit.disabled) return;
      submit.disabled = true; err.textContent = '';
      this.view.todoMutating = true;
      clearTimeout(this.view.refreshTimer);
      try {
        const payload = {title: title.value, category: cat.value, summary: summary.value, due: due.value, detail: detail.value};
        if (win.value.trim()) payload.window = win.value.trim();
        const file = await this.view.plugin.todos.create(payload);
        this.view.plugin.todos.invalidate?.(file?.path);
        new Notice('已建卡：' + cat.value);
        await this.preset.onCreated?.(file, cat.value);
        this.close();
        await this.view.refresh(['todos']);
      } catch (x) {
        submit.disabled = false;
        err.textContent = x.message;
      } finally {
        this.view.todoMutating = false;
        this.view.pendingRefresh = false;
      }
    });
    setTimeout(() => title.focus(), 30);
  }
  onClose() { this.contentEl.empty(); }
}

class ImagePreviewModal extends Modal {
  constructor(view, file, items) {
    super(view.app);
    this.view = view;
    this.items = items?.length ? items : [file];
    this.index = Math.max(0, this.items.findIndex(item => item.path === file.path));
    this.busy = false;
    this.noteDirty = false;
  }
  get file() { return this.items[this.index]; }
  onOpen() {
    this.modalEl.classList.add('life-image-preview-dialog');
    this.contentEl.classList.add('life-modal', 'life-image-preview-modal');
    this.keyHandler = event => {
      const tag = event.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (event.metaKey && event.key === 'Backspace') { event.preventDefault(); return this.deleteCurrent(); }
      if (event.key === 'ArrowLeft') { event.preventDefault(); return this.navigate(-1); }
      if (event.key === 'ArrowRight') { event.preventDefault(); return this.navigate(1); }
    };
    this.contentEl.ownerDocument?.addEventListener?.('keydown', this.keyHandler);
    this.render();
  }
  onClose() {
    this.contentEl.ownerDocument?.removeEventListener?.('keydown', this.keyHandler);
    if (this.noteDirty) this.saveCurrentNote().catch(report);
    this.contentEl.empty();
  }
  render() {
    const file = this.file, c = this.contentEl;
    c.empty();
    const head = el(c, 'header', 'life-image-preview-head');
    const title = el(head, 'div', '');
    el(title, 'div', 'life-image-preview-kicker', '图片核对');
    el(title, 'h2', '', file.name);
    el(title, 'p', 'life-status', `${this.index + 1} / ${this.items.length} · ${file.path}`);
    btn(head, '关闭', () => this.close(), 'life-btn is-quiet is-small', 'x');
    const layout = el(c, 'div', 'life-image-preview-layout'), stage = el(layout, 'figure', 'life-image-preview-stage');
    const source = this.view.app.vault.getAbstractFileByPath(file.path);
    if (source) {
      const img = el(stage, 'img', '');
      img.src = this.view.app.vault.getResourcePath(source);
      img.alt = file.name;
      img.addEventListener('error', () => { img.remove(); el(stage, 'p', 'life-status', '图片暂时无法预览。'); });
    } else el(stage, 'p', 'life-status', '文件暂不可用。');
    const side = el(layout, 'aside', 'life-image-preview-side');
    el(side, 'p', 'life-image-preview-hint', '← / → 切换 · ⌘Backspace 移入回收站');
    const nav = el(side, 'div', 'life-image-preview-nav');
    const previous = btn(nav, '上一张', () => this.navigate(-1), 'life-btn is-quiet is-small', 'chevron-left');
    const next = btn(nav, '下一张', () => this.navigate(1), 'life-btn is-quiet is-small', 'chevron-right');
    previous.disabled = this.index === 0;
    next.disabled = this.index === this.items.length - 1;
    const form = el(side, 'form', 'life-image-preview-form');
    const noteLabel = el(form, 'label', 'life-field'); el(noteLabel, 'span', '', '备注');
    const note = el(noteLabel, 'textarea', '');
    note.rows = 6; note.placeholder = '来源、用途或保留原因…'; note.value = this.view.imageNote(file.path);
    this.noteInput = note;
    note.addEventListener('input', () => { this.noteDirty = true; this.status.textContent = '备注尚未保存'; });
    this.status = el(form, 'p', 'life-status', '');
    const formActions = el(form, 'div', 'life-image-preview-actions');
    const save = el(formActions, 'button', 'life-btn is-primary', '保存备注'); save.type = 'submit';
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (this.busy) return;
      this.busy = true; save.disabled = true;
      try { await this.view.saveImageNote(file.path, note.value); this.noteDirty = false; this.status.textContent = '备注已保存'; }
      catch (error) { this.status.textContent = error.message; report(error); }
      finally { this.busy = false; save.disabled = false; }
    });
    const rename = el(side, 'form', 'life-image-rename-form'), renameLabel = el(rename, 'label', 'life-field');
    el(renameLabel, 'span', '', '重命名');
    const name = el(renameLabel, 'input', ''); name.value = file.name; name.maxLength = 240; name.setAttribute('aria-label', '图片文件名');
    const renameError = el(rename, 'p', 'life-form-error'); renameError.setAttribute('role', 'alert');
    const renameButton = el(rename, 'button', 'life-btn is-quiet', '重命名'); renameButton.type = 'submit';
    rename.addEventListener('submit', async event => {
      event.preventDefault();
      if (this.busy) return;
      this.busy = true; renameButton.disabled = true; renameError.textContent = '';
      try { await this.view.renameImage(file, name.value); this.render(); }
      catch (error) { renameError.textContent = error.message; }
      finally { this.busy = false; renameButton.disabled = false; }
    });
    const remove = btn(side, '移到本库回收站', () => this.deleteCurrent(), 'life-btn is-danger', 'trash-2');
    remove.title = '可在 .trash 中恢复';
  }
  async saveCurrentNote() { if (!this.noteDirty || !this.noteInput) return; await this.view.saveImageNote(this.file.path, this.noteInput.value); this.noteDirty = false; }
  async navigate(delta) { if (this.busy) return; await this.saveCurrentNote(); const index = this.index + delta; if (index < 0 || index >= this.items.length) return; this.index = index; this.render(); }
  async deleteCurrent() {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.saveCurrentNote();
      const removed = this.file;
      await this.view.trashImage(removed);
      this.items = this.items.filter(item => item.path !== removed.path);
      if (!this.items.length) { this.close(); this.view.scheduleRefresh?.(['snap']); return; }
      this.index = Math.min(this.index, this.items.length - 1);
      this.render();
      this.view.scheduleRefresh?.(['snap']);
    } catch (error) { report(error); }
    finally { this.busy = false; }
  }
}

class ResourceManualPickerModal extends Modal {
  constructor(view, node) { super(view.app); this.view = view; this.node = node; this.query = ''; this.index = 0; this.busy = false; }
  onOpen() {
    this.modalEl.classList.add('life-manual-picker-dialog');
    this.contentEl.classList.add('life-modal', 'life-manual-picker');
    el(this.contentEl, 'h2', '', `关联手册 · ${this.node.text}`);
    const search = el(this.contentEl, 'input', 'life-search life-manual-picker-search');
    search.type = 'search'; search.placeholder = '搜索笔记标题或路径…'; search.setAttribute('aria-label', '搜索可关联的手册');
    const err = el(this.contentEl, 'div', 'life-form-error'); err.setAttribute('role', 'alert');
    const listEl = el(this.contentEl, 'div', 'life-manual-picker-list');
    const foot = el(this.contentEl, 'div', 'life-manual-picker-foot');
    btn(foot, '新建调用手册', () => { if (this.busy) return; this.close(); this.view.convertResourceNode(this.node).catch(report); }, 'life-btn is-quiet', 'file-plus-2');
    const all = this.view.plugin.resources?.candidateManuals?.() || [];
    let matches = [];
    const choose = async item => {
      if (this.busy || !item) return;
      this.busy = true; err.textContent = '';
      try { await this.view.bindResourceManual(this.node, item.path); this.close(); }
      catch (e) { this.busy = false; err.textContent = e.message; }
    };
    const draw = () => {
      listEl.empty();
      const terms = this.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
      matches = all.filter(item => terms.every(t => (item.name + ' ' + item.path).toLowerCase().includes(t))).slice(0, 50);
      if (this.index >= matches.length) this.index = Math.max(0, matches.length - 1);
      if (!matches.length) { el(listEl, 'div', 'life-empty', '没有匹配的手册，可点击下方新建。'); return; }
      matches.forEach((item, idx) => {
        const current = this.node.manual === item.path;
        const row = el(listEl, 'button', 'life-note-row life-manual-picker-item' + (idx === this.index ? ' is-active' : '') + (current ? ' is-current' : ''));
        row.type = 'button'; row.dataset.path = item.path;
        icon(el(row, 'span', 'life-note-icon'), 'book-open');
        const info = el(row, 'span', 'life-note-info');
        el(info, 'span', 'life-note-title', item.name + (current ? ' · 当前' : ''));
        el(info, 'span', 'life-note-meta', item.path);
        row.addEventListener('click', () => choose(item));
      });
    };
    search.addEventListener('input', () => { this.query = search.value; this.index = 0; draw(); });
    search.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); if (matches.length) { this.index = (this.index + 1) % matches.length; draw(); } }
      else if (e.key === 'ArrowUp') { e.preventDefault(); if (matches.length) { this.index = (this.index - 1 + matches.length) % matches.length; draw(); } }
      else if (e.key === 'Enter') { if (matches[this.index]) { e.preventDefault(); choose(matches[this.index]); } }
    });
    draw();
    setTimeout(() => search.focus(), 30);
  }
  onClose() { this.contentEl.empty(); }
}

class IdeaDetailModal extends Modal {
  constructor(view, idea) { super(view.app); this.view = view; this.idea = idea; }
  async onOpen() {
    const it = this.idea, c = this.contentEl;
    this.modalEl.classList.add('jv-modal-shell');
    c.classList.add('dr-life', 'jv-modal');
    const branchLabel = this.view.ideaBranchPath?.(it.primaryBranch) || it.primaryBranch || '选题库';
    const head = el(c, 'header', 'jv-modal-head');
    el(head, 'div', 'jv-kicker', `${branchLabel}${it.id ? ' · ' + it.id : ''}`);
    el(head, 'h2', 'jv-modal-title', it.title);
    const meta = el(c, 'div', 'jv-modal-meta');
    el(meta, 'span', 'jv-pill is-idea-' + it.activity, (IDEA_ACTIVITY_LABEL || {})[it.activity] || it.activity);
    el(meta, 'span', 'jv-pill', (IDEA_STAGE_LABEL || {})[it.stage] || it.stage);
    if (it.effectivePriority && it.effectivePriority !== 'unset') {
      el(meta, 'span', 'jv-pill is-prio-' + it.effectivePriority.toLowerCase(), (it.userPriority !== 'unset' ? '本人 ' : '建议 ') + it.effectivePriority);
    }
    const cite = btn(meta, '复制引用', async () => {
      const link = it.path.replace(/\.md$/i, ''), text = `[[${link}|${it.title}]]`;
      await navigator.clipboard.writeText(text);
      new Notice('已复制引用：' + text);
    }, 'jv-btn is-quiet jv-cite', 'link');
    cite.title = '复制双链引用';

    const patchAndKeep = async (patch, msg) => {
      try { await this.view.updateIdeaCard(it, patch); if (msg) new Notice(msg); this.close(); }
      catch (e) { report(e); }
    };

    const stageWrap = el(c, 'div', 'jv-bucket-picker');
    el(stageWrap, 'span', 'jv-kicker', '成熟阶段');
    const stageRow = el(stageWrap, 'div', 'jv-seg');
    for (const st of IDEA_STAGES || []) {
      const b = btn(stageRow, st.label, () => it.stage === st.id ? null : patchAndKeep({stage: st.id}, `阶段已改为「${st.label}」`), it.stage === st.id ? 'is-active' : '');
      b.setAttribute('aria-pressed', String(it.stage === st.id));
    }

    const actWrap = el(c, 'div', 'jv-bucket-picker');
    el(actWrap, 'span', 'jv-kicker', '活动状态');
    const actRow = el(actWrap, 'div', 'jv-seg');
    for (const ac of IDEA_ACTIVITIES || []) {
      const b = btn(actRow, ac.label, () => it.activity === ac.id ? null : patchAndKeep({activity: ac.id}, `状态已改为「${ac.label}」`), it.activity === ac.id ? 'is-active' : '');
      b.setAttribute('aria-pressed', String(it.activity === ac.id));
    }

    const prioWrap = el(c, 'div', 'jv-bucket-picker');
    el(prioWrap, 'span', 'jv-kicker', '本人优先级' + (it.suggestedPriority && it.suggestedPriority !== 'unset' ? `（建议：${it.suggestedPriority}）` : ''));
    const prioRow = el(prioWrap, 'div', 'jv-seg');
    for (const p of IDEA_PRIORITIES || ['P0', 'P1', 'P2', 'P3', 'unset']) {
      const label = p === 'unset' ? '未指定' : p;
      const b = btn(prioRow, label, () => it.userPriority === p ? null : patchAndKeep({userPriority: p}, `本人优先级已设为「${label}」`), it.userPriority === p ? 'is-active' : '');
      b.setAttribute('aria-pressed', String(it.userPriority === p));
    }

    const branchOptions = this.view.ideaBranchOptions?.() || [];
    if (branchOptions.length) {
      const bf = el(c, 'form', 'jv-due-editor');
      const bl = el(bf, 'label', 'jv-field'); el(bl, 'span', '', '所属知识分支');
      const sel = el(bl, 'select', '');
      for (const opt of branchOptions) { const o = el(sel, 'option', '', opt.label); o.value = opt.id; }
      sel.value = it.primaryBranch || branchOptions[0].id;
      const ba = el(bf, 'div', 'jv-due-actions'), bs = el(ba, 'button', 'jv-btn is-quiet', '更改分支'); bs.type = 'submit';
      bf.addEventListener('submit', e => { e.preventDefault(); if (sel.value !== it.primaryBranch) patchAndKeep({primaryBranch: sel.value}, '已移动选题分支'); });
    }

    const nsForm = el(c, 'form', 'jv-due-editor');
    const nsl = el(nsForm, 'label', 'jv-field'); el(nsl, 'span', '', '下一步');
    const nsi = el(nsl, 'input', ''); nsi.type = 'text'; nsi.maxLength = 240; nsi.value = it.nextStep || ''; nsi.placeholder = '最小可检验动作…';
    const nsa = el(nsForm, 'div', 'jv-due-actions'), nss = el(nsa, 'button', 'jv-btn is-primary', '保存下一步'); nss.type = 'submit';
    nsForm.addEventListener('submit', e => { e.preventDefault(); patchAndKeep({nextStep: nsi.value}, '已更新下一步'); });

    const body = el(c, 'div', 'jv-modal-body markdown-rendered');
    if (it.detail) { const comp = new Component(); comp.load(); this.comp = comp; await MarkdownRenderer.render(this.app, it.detail, body, it.path, comp); }
    else el(body, 'p', 'jv-muted', '暂无详细正文。');

    const act = el(c, 'div', 'jv-modal-actions');
    btn(act, '编辑原卡', () => { this.close(); this.view.openFile(it.path, true).catch(report); }, 'jv-btn is-primary', 'pencil');
    btn(act, '转为待办卡', () => {
      this.close();
      new TodoCreateModal(this.view, {
        title: it.title,
        category: 'PhD-开题与选题',
        summary: it.nextStep || it.summary,
        detail: `来源选题：[[${it.path.replace(/\.md$/i, '')}|${it.title}]]\n\n${it.nextStep || ''}`
      }).open();
    }, 'jv-btn', 'square-check');
  }
  onClose() { this.comp?.unload(); this.contentEl.empty(); }
}

class IdeaCreateModal extends Modal {
  constructor(view, preset = {}) { super(view.app); this.view = view; this.preset = preset; }
  onOpen() {
    const c = this.contentEl;
    this.modalEl.classList.add('jv-modal-shell');
    c.classList.add('dr-life', 'jv-modal');
    el(c, 'h2', 'jv-modal-title', '新建选题卡');
    const form = el(c, 'form', 'jv-form');
    const field = (label, tag = 'input') => { const l = el(form, 'label', 'jv-field'); el(l, 'span', '', label); return el(l, tag, ''); };
    const title = field('标题'); title.required = true; title.maxLength = 140; title.value = this.preset.title || '';
    const branch = field('所属知识分支', 'select');
    const opts = this.view.ideaBranchOptions?.() || [{id: 'K0', label: '选题库'}];
    for (const opt of opts) { const o = el(branch, 'option', '', opt.label); o.value = opt.id; }
    if (this.preset.primaryBranch) branch.value = this.preset.primaryBranch;
    const stage = field('成熟阶段', 'select');
    for (const s of IDEA_STAGES || []) { const o = el(stage, 'option', '', s.label); o.value = s.id; }
    stage.value = this.preset.stage || 'seed';
    const activity = field('活动状态', 'select');
    for (const a of IDEA_ACTIVITIES || []) { const o = el(activity, 'option', '', a.label); o.value = a.id; }
    activity.value = this.preset.activity || 'candidate';
    const prio = field('本人优先级', 'select');
    for (const p of IDEA_PRIORITIES || ['unset', 'P0', 'P1', 'P2', 'P3']) { const o = el(prio, 'option', '', p === 'unset' ? '未指定' : p); o.value = p; }
    prio.value = this.preset.userPriority || 'unset';
    const question = field('问题与价值', 'textarea'); question.rows = 3; question.placeholder = '想解释什么问题？为什么值得做？';
    const nextStep = field('下一步最小检验'); nextStep.maxLength = 240; nextStep.placeholder = '可选';
    const err = el(form, 'div', 'jv-error'); err.setAttribute('role', 'alert');
    const submit = el(form, 'button', 'jv-btn is-primary', '创建选题卡'); submit.type = 'submit';
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (submit.disabled) return;
      submit.disabled = true; err.textContent = '';
      try {
        const res = await this.view.plugin.ideas.createIdea({
          title: title.value, primaryBranch: branch.value, stage: stage.value,
          activity: activity.value, userPriority: prio.value, question: question.value, nextStep: nextStep.value
        });
        new Notice('已建选题卡：' + res.id);
        await this.preset.onCreated?.(res);
        this.close();
        await this.view.refresh(['ideas']);
      } catch (x) {
        submit.disabled = false;
        err.textContent = x.message;
      }
    });
    setTimeout(() => title.focus(), 30);
  }
  onClose() { this.contentEl.empty(); }
}

class SnapshotRestoreModal extends Modal {
  constructor(plugin, initialStore = 'todo-map') {
    super(plugin.app);
    this.plugin = plugin;
    this.storeId = initialStore;
  }
  onOpen() {
    const c = this.contentEl;
    this.modalEl.classList.add('jv-modal-shell');
    c.classList.add('dr-life', 'jv-modal', 'jv-snapshot-modal');
    el(c, 'h2', 'jv-modal-title', '从快照恢复导图节点');
    const safety = typeof __safety !== 'undefined' ? __safety : null;
    if (!safety) {
      el(c, 'p', 'jv-muted', '当前环境不支持本地快照恢复。');
      return;
    }
    const stores = Object.values(safety.STORE_CONFIGS);
    const tabs = el(c, 'div', 'jv-snapshot-tabs');
    const listWrap = el(c, 'div', 'jv-snapshot-list');
    const errEl = el(c, 'div', 'jv-error'); errEl.setAttribute('role', 'alert');

    const drawList = () => {
      errEl.textContent = '';
      listWrap.empty();
      for (const b of tabs.querySelectorAll('button')) {
        const active = b.dataset.store === this.storeId;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', String(active));
      }
      const items = safety.listSnapshots(this.storeId, { limit: 20 });
      if (!items.length) {
        el(listWrap, 'p', 'jv-muted', '该数据源暂无可用快照。');
        return;
      }
      for (const item of items) {
        const row = el(listWrap, 'div', 'jv-snapshot-row');
        const info = el(row, 'div', 'jv-snapshot-info');
        el(info, 'span', 'jv-snapshot-time', item.displayTime);
        el(info, 'span', 'jv-snapshot-meta', `${item.count} ${item.unit} · ${item.source}`);
        let armed = false;
        const restoreBtn = btn(row, '恢复', async () => {
          if (!armed) {
            armed = true;
            restoreBtn.textContent = '确认恢复';
            restoreBtn.classList.add('is-primary');
            return;
          }
          restoreBtn.disabled = true;
          errEl.textContent = '';
          try {
            await safety.restoreSnapshot({
              app: this.app,
              plugin: this.plugin,
              storeId: this.storeId,
              filePath: item.filePath,
              notify: (m, t) => new Notice(m, t)
            });
            const scopeMap = {
              'todo-map': ['todos', 'todoNotes'],
              'resource-map': ['resources'],
              'idea-map': ['ideas'],
              'idea-nodes': ['ideas'],
              kgraph: ['kgraph'],
              'plugin-data': 'all'
            };
            const scopes = scopeMap[this.storeId] || 'all';
            for (const leaf of this.app.workspace.getLeavesOfType(VIEW)) {
              await leaf.view?.refresh?.(scopes);
            }
            this.close();
          } catch (err) {
            armed = false;
            restoreBtn.disabled = false;
            restoreBtn.textContent = '恢复';
            restoreBtn.classList.remove('is-primary');
            errEl.textContent = err?.message || String(err);
          }
        }, 'jv-btn is-quiet');
      }
    };

    for (const s of stores) {
      const tab = btn(tabs, s.label, () => { this.storeId = s.id; drawList(); }, 'jv-snapshot-tab');
      tab.dataset.store = s.id;
    }
    drawList();
  }
  onClose() { this.contentEl.empty(); }
}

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

const __feedViewMethods = {
  feedComposer(parent, kind, compact = false) {
    const key = 'compose:' + kind;
    const form = el(parent, 'form', 'life-feed-composer' + (compact ? ' is-compact' : ''));
    const label = el(form, 'label', 'life-compose-label', kind === 'scratch' ? '随手记' : '箴言');
    const tagUI = installTagComposer(label, 'life-compose-input', this.app, {
      onInput: () => { this.plugin.setDraft(key, text.value); status.textContent = '草稿已暂存'; },
      onKeydown: e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); form.requestSubmit(); } }
    });
    const text = tagUI.input;
    text.rows = compact ? 4 : 5;
    text.placeholder = kind === 'scratch' ? '记录念头、链接或草稿…' : '记录句子、作者或出处…';
    text.setAttribute('aria-label', kind === 'scratch' ? '随手记内容' : '箴言内容');
    text.required = true;
    text.value = this.plugin.getDraft(key) || '';
    text.disabled = !!this.feedSaving[kind];
    tagUI.sync();
    text.addEventListener('blur', () => this.plugin.saveState().catch(report));
    const error = el(form, 'div', 'life-form-error'); error.setAttribute('role', 'alert');
    const actions = el(form, 'div', 'life-compose-actions');
    const status = el(actions, 'span', 'life-status', text.value ? '已恢复草稿' : '⌘Enter 保存');
    const save = el(actions, 'button', 'life-btn is-primary', kind === 'scratch' ? '保存随手记' : '记下这句话');
    save.type = 'submit'; save.disabled = !!this.feedSaving[kind];
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (this.feedSaving[kind]) return;
      const content = text.value;
      this.feedSaving[kind] = true; save.disabled = true; text.disabled = true; error.textContent = '';
      let entry;
      try { entry = await this.plugin.data.createEntry(kind, content); }
      catch (err) { error.textContent = err.message; this.feedSaving[kind] = false; save.disabled = false; text.disabled = false; return; }
      this.feedSaving[kind] = false;
      if (this.plugin.getDraft(key) === content) this.plugin.setDraft(key, null);
      try { await this.plugin.saveState(); } catch (err) { report(err); }
      new Notice((kind === 'scratch' ? '随手记' : '箴言') + '已保存 · ' + fullTime(entry.created));
      if (this.contentEl.isConnected) await this.refresh(['snap']);
    });
    return form;
  },

  feed(body, kind) {
    const cfg = FEEDS[kind];
    this.heading(body, cfg.title);
    this.feedComposer(body, kind);
    const tools = el(body, 'div', 'life-toolbar');
    const search = el(tools, 'input', 'life-search');
    search.type = 'search'; search.placeholder = '搜索' + cfg.title + '…'; search.setAttribute('aria-label', '搜索全部' + cfg.title); search.value = this.query;
    const target = el(body, 'div', 'life-feed-results');
    const loading = el(target, 'p', 'life-loading', '正在加载记录…');
    const generation = this.feedGeneration;
    let entries = null;
    const applyFilter = () => { if (entries) this.feedResults(target, entries, kind); };
    this._refilterFeed = tagText => { this.query = tagText; search.value = tagText; applyFilter(); };
    search.addEventListener('input', () => { this.query = search.value; applyFilter(); });
    this.plugin.data.listEntries(kind, {
      onscan: p => { if (loading.isConnected) loading.textContent = `读取记录 ${p.done}/${p.total} · ${Math.round(p.percent)}% · ${Math.round(p.elapsedMs / 1000)} 秒`; }
    }).then(result => {
      if (generation !== this.feedGeneration || !target.isConnected) return;
      entries = result; this.feedResults(target, entries, kind);
    }).catch(err => {
      if (target.isConnected) { target.empty(); el(target, 'p', 'life-error', err.message); btn(target, '重试', () => this.refresh(['snap'])); }
    });
  },
  feedResults(target, entries, kind) {
    if (target._lifeComponent) { target._lifeComponent.unload(); this.renderComponent.removeChild(target._lifeComponent); }
    target._lifeComponent = new Component();
    this.renderComponent.addChild(target._lifeComponent);
    const component = target._lifeComponent;
    target.empty();
    const q = this.query.trim().toLowerCase();
    const list = q ? entries.filter(e => (e.body + ' ' + fullTime(e.created)).toLowerCase().includes(q)) : entries;
    el(target, 'p', 'life-status', q ? `匹配 ${list.length} 条` : `共 ${entries.length} 条`);
    if (!list.length) { el(target, 'div', 'life-empty', q ? '没有匹配的记录。' : '暂无记录。'); return; }
    if (q) { this.entryPages(target, list, kind, component); return; }
    const threshold = Date.now() - 7 * 24 * 3600 * 1000;
    const recent = list.filter(e => !e.invalidTimestamp && e.created && Date.parse(e.created) >= threshold).slice(0, 10);
    const selected = new Set(recent.map(e => e.path));
    const older = list.filter(e => !selected.has(e.path));
    if (recent.length) { this.section(target, '最近七天'); for (const e of recent) this.entryCard(target, e, kind, component); }
    if (older.length) {
      const history = el(target, 'details', 'life-history');
      el(history, 'summary', '', `更早 · ${older.length} 条`);
      const items = el(history, 'div', 'life-history-body');
      let loaded = false;
      const load = () => { if (history.open && !loaded) { loaded = true; this.entryPages(items, older, kind, component); } };
      history.addEventListener('toggle', () => { this.historyOpen[kind] = history.open; load(); });
      history.open = !!this.historyOpen[kind];
      load();
    }
  },
  entryPages(parent, entries, kind, component) {
    let shown = 0;
    const cards = el(parent, 'div', 'life-entry-list'), controls = el(parent, 'div', 'life-entry-pagination');
    const next = () => {
      const end = Math.min(shown + 20, entries.length);
      for (let i = shown; i < end; i++) this.entryCard(cards, entries[i], kind, component);
      shown = end; controls.empty();
      if (shown < entries.length) btn(controls, '继续翻阅 · 剩余 ' + (entries.length - shown) + ' 条', next, 'life-btn is-quiet');
    };
    next();
  },
  previewCard(parent, className, path, kind) {
    const frame = el(parent, 'div', 'life-preview-frame'), card = el(frame, 'article', className + ' life-preview-card');
    card.tabIndex = 0; card.title = '双击阅读全文'; card.setAttribute('aria-label', '双击或按 Enter 阅读全文');
    const read = () => this.readFile(path, kind);
    card.addEventListener('dblclick', event => { if (event.target.closest?.('button, a, input, textarea, select, summary')) return; event.preventDefault(); Promise.resolve().then(read).catch(report); });
    card.addEventListener('keydown', event => { if (event.target === card && event.key === 'Enter') { event.preventDefault(); Promise.resolve().then(read).catch(report); } });
    return card;
  },
  entryCard(parent, entry, kind, component) {
    const card = this.previewCard(parent, 'life-entry', entry.path, kind);
    const header = el(card, 'header', 'life-entry-header');
    const stamp = el(header, 'div', 'life-entry-stamp');
    icon(stamp, FEEDS[kind].icon);
    const time = el(stamp, 'time', '', fullTime(entry.created));
    if (entry.created) time.dateTime = entry.created;
    if (entry.updated && entry.updated !== entry.created) el(stamp, 'span', 'life-entry-edited', '修改于 ' + fullTime(entry.updated));
    const actions = el(header, 'div', 'life-entry-actions');
    btn(actions, this.plugin.getDraft('edit:' + entry.path) ? '继续编辑' : '编辑', () => new EntryEditModal(this, entry).open(), 'life-btn is-quiet is-small', 'pencil');
    btn(actions, '原文', () => this.openFile(entry.path), 'life-btn is-quiet is-small', 'external-link');
    const content = el(card, 'div', 'life-entry-content markdown-rendered');
    MarkdownRenderer.render(this.app, entry.body, content, entry.path, component).catch(report);
    content.addEventListener('click', e => {
      const tagLink = e.target.closest?.('a.tag');
      if (tagLink) {
        e.preventDefault(); e.stopPropagation();
        const tagText = (tagLink.getAttribute('href') || tagLink.textContent || '').trim();
        if (tagText) { if (typeof this._refilterFeed === 'function') this._refilterFeed(tagText); else openVaultTagSearch(this.app, tagText); }
        return;
      }
      const a = e.target.closest?.('a.internal-link');
      if (a) { e.preventDefault(); e.stopPropagation(); this.app.workspace.openLinkText(a.getAttribute('data-href') || a.getAttribute('href'), entry.path, 'tab').catch(report); }
    }, true);
  },

  collectionFeed(body) {
    this.heading(body, '信息收集');
    collectionForm(this, body, null, async () => { await this.refresh(['snap']); });
    const tools = el(body, 'div', 'life-toolbar');
    const search = el(tools, 'input', 'life-search');
    search.type = 'search'; search.placeholder = '搜索标题、链接、标签或摘录…'; search.setAttribute('aria-label', '搜索全部信息收集'); search.value = this.query;
    const target = el(body, 'div', 'life-collect-results'), generation = this.feedGeneration;
    const loading = el(target, 'p', 'life-status', '正在加载收集…');
    let records;
    const draw = () => { if (records) this.collectionResults(target, records); };
    search.addEventListener('input', () => { this.query = search.value; draw(); });
    this.plugin.collections.list({
      onscan: p => { if (loading.isConnected) loading.textContent = `读取收集 ${p.done}/${p.total} · ${p.percent}% · ${Math.round(p.elapsedMs / 1000)} 秒`; }
    }).then(result => {
      if (generation !== this.feedGeneration || !target.isConnected) return;
      records = result; this.collectionRecords = result; draw();
    }).catch(err => {
      if (target.isConnected) { target.empty(); el(target, 'p', 'life-error', err.message); btn(target, '重试', () => this.refresh(['snap']), 'life-btn is-quiet'); }
    });
  },
  collectionResults(target, records) {
    target.empty();
    const failed = records.filter(e => e.error), valid = records.filter(e => !e.error);
    const terms = this.query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    const matches = valid.filter(e => terms.every(t => [e.title, e.url, e.notes, ...e.tags].join(' ').toLocaleLowerCase().includes(t)));
    el(target, 'p', 'life-status', terms.length ? `匹配 ${matches.length} 条` : `共 ${valid.length} 条`);
    if (failed.length) {
      const box = el(target, 'details', 'life-history');
      el(box, 'summary', '', failed.length + ' 条暂不可读 · 搜索范围不完整');
      for (const e of failed) btn(box, e.path, () => this.openFile(e.path), 'life-btn is-quiet is-small');
      btn(box, '重新加载', () => this.refresh(['snap']), 'life-btn is-quiet');
    }
    if (!matches.length) { el(target, 'div', 'life-empty', terms.length ? '没有匹配的收集。' : '暂无收集记录。'); return; }
    if (terms.length) { this.collectionPages(target, matches); return; }
    const threshold = Date.now() - 7 * 24 * 3600 * 1000;
    const recent = matches.filter(e => Date.parse(e.created) >= threshold).slice(0, 10), paths = new Set(recent.map(e => e.path)), older = matches.filter(e => !paths.has(e.path));
    if (recent.length) { this.section(target, '最近收集'); for (const entry of recent) this.collectionCard(target, entry); }
    if (older.length) {
      const history = el(target, 'details', 'life-history');
      el(history, 'summary', '', `更早 · ${older.length} 条`);
      const items = el(history, 'div', 'life-history-body');
      let loaded = false;
      const load = () => { if (history.open && !loaded) { loaded = true; this.collectionPages(items, older); } };
      history.addEventListener('toggle', () => { this.historyOpen.collect = history.open; load(); });
      history.open = !!this.historyOpen.collect;
      load();
    }
  },
  collectionPages(parent, entries) {
    const cards = el(parent, 'div', 'life-collect-list'), controls = el(parent, 'div', 'life-entry-pagination');
    let shown = 0;
    const more = () => {
      const end = Math.min(shown + 20, entries.length);
      for (let i = shown; i < end; i++) this.collectionCard(cards, entries[i]);
      shown = end; controls.empty();
      if (shown < entries.length) btn(controls, '继续翻阅 · 剩余 ' + (entries.length - shown) + ' 条', more, 'life-btn is-quiet');
    };
    more();
  },
  collectionCard(parent, entry) {
    const card = this.previewCard(parent, 'life-collect-card', entry.path, 'collect');
    const meta = el(card, 'header', 'life-collect-meta');
    icon(meta, 'bookmark');
    el(meta, 'span', 'life-collect-source', new URL(entry.url).hostname);
    const time = el(meta, 'time', '', fullTime(entry.created));
    if (entry.created) time.dateTime = entry.created;
    el(card, 'h2', 'life-collect-title', entry.title);
    const link = el(card, 'a', 'life-collect-url', entry.url);
    link.href = normalizeCollectionURL(entry.url); link.target = '_blank'; link.rel = 'noopener noreferrer';
    if (entry.notes) {
      const excerpt = el(card, 'p', 'life-collect-excerpt');
      const terms = this.query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
      excerpt.textContent = journalExcerpt(entry.notes, terms.find(t => entry.notes.toLowerCase().includes(t)) || '', 220);
    }
    if (entry.tags.length) {
      const tags = el(card, 'div', 'life-collect-tags');
      for (const tag of entry.tags) btn(tags, '#' + tag, () => { this.query = tag; this.render(); }, 'life-btn is-quiet is-small');
    }
    const footer = el(card, 'footer', 'life-collect-actions');
    const open = el(footer, 'a', 'life-collect-open');
    icon(open, 'external-link'); el(open, 'span', '', '打开原网页');
    open.href = normalizeCollectionURL(entry.url); open.target = '_blank'; open.rel = 'noopener noreferrer';
    btn(footer, this.plugin.getDraft('collect-edit:' + entry.path) ? '继续编辑' : '编辑收集', () => new CollectionEditModal(this, entry).open(), 'life-btn is-quiet is-small', 'pencil');
    btn(footer, '阅读全文', () => this.readFile(entry.path, 'collect'), 'life-btn is-quiet is-small', 'file-text');
    if (entry.updated && entry.updated !== entry.created) el(card, 'p', 'life-status life-collect-updated', '修改于 ' + fullTime(entry.updated));
  },

  journalTabs(body, kind) {
    const tabs = el(body, 'div', 'life-journal-tabs'); tabs.setAttribute('aria-label', '日记类别');
    for (const [key, cfg] of Object.entries(JOURNALS)) {
      const b = btn(tabs, cfg.title, () => this.navigate(key), 'life-btn ' + (kind === key ? 'is-primary' : 'is-quiet'), cfg.icon);
      if (kind === key) b.setAttribute('aria-current', 'page');
    }
  },
  writeJournal(kind, date = localDay()) {
    new JournalCreateModal(this.plugin, kind, date, async file => { await this.openFile(file.path); this.plugin.journals.invalidate(file.path); }).open();
  },
  openDay(date) { if (!validDay(date)) throw Error('请选择有效日期。'); this.navigate('day', { dayDate: date }); },
  journalFeed(body, kind) {
    const cfg = JOURNALS[kind];
    const h = this.heading(body, cfg.title);
    btn(h, '写' + cfg.title, () => this.writeJournal(kind), 'life-btn is-primary', 'pen-line');
    this.journalTabs(body, kind);
    const tools = el(body, 'div', 'life-journal-tools');
    const search = el(tools, 'input', 'life-search');
    search.type = 'search'; search.placeholder = '搜索' + cfg.title + '正文…'; search.setAttribute('aria-label', '搜索' + cfg.title + '正文'); search.value = this.query;
    const emptyLabel = el(tools, 'label', 'life-status');
    const show = el(emptyLabel, 'input', ''); show.type = 'checkbox'; show.checked = this.journalShowEmpty;
    el(emptyLabel, 'span', '', '显示空白记录');
    btn(tools, '今天的三类记录', () => this.openDay(localDay()), 'life-btn is-quiet is-small', 'calendar-days');
    const errorsPanel = el(body, 'div', 'life-journal-errors');
    const status = el(body, 'p', 'life-status life-journal-load', '正在加载正文…'); status.setAttribute('role', 'status');
    const target = el(body, 'div', 'life-journal-stream');
    const generation = this.feedGeneration;
    let records = null;
    const draw = () => {
      if (!records) return;
      target.empty();
      const terms = this.query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
      const all = records.filter(n => !n.error && (this.journalShowEmpty || !n.empty) && terms.every(t => n.text.toLocaleLowerCase().includes(t)));
      const hidden = records.filter(n => n.empty).length;
      const failed = records.filter(n => n.error).length;
      status.textContent = terms.length ? `匹配 ${all.length} 篇` : `${all.length} 篇` + (!this.journalShowEmpty && hidden ? ` · 隐藏 ${hidden} 篇空白` : '');
      if (failed) status.textContent += ` · ${failed} 篇不可读`;
      if (!all.length) { el(target, 'p', 'life-empty', terms.length ? '没有匹配的正文。' : '暂无记录。'); return; }
      for (const note of all.slice(0, this.journalLimit)) this.journalCard(target, note, kind, terms);
      if (all.length > this.journalLimit) btn(target, '继续翻阅 · 还有 ' + (all.length - this.journalLimit) + ' 篇', () => { this.journalLimit += 12; draw(); }, 'life-btn is-quiet');
    };
    search.addEventListener('input', () => { this.query = search.value; this.journalLimit = 12; draw(); });
    show.addEventListener('change', () => { this.journalShowEmpty = show.checked; this.journalLimit = 12; draw(); });
    this.plugin.journals.list(kind, {
      tolerateReadErrors: true,
      onscan: p => { if (status.isConnected) status.textContent = `读取正文 ${p.done}/${p.total} · ${Math.round(p.percent)}% · ${Math.round(p.elapsedMs / 1000)} 秒`; }
    }).then(result => {
      if (generation !== this.feedGeneration || !target.isConnected) return;
      records = result;
      const failed = records.filter(n => n.error);
      if (failed.length) {
        const box = el(errorsPanel, 'details', 'life-history');
        el(box, 'summary', '', failed.length + ' 篇暂时无法读取');
        const items = el(box, 'div', 'life-history-body');
        for (const note of failed) btn(items, note.path, () => this.openFile(note.path), 'life-btn is-quiet is-small');
        btn(errorsPanel, '重试未读文件', () => this.refresh(['snap']), 'life-btn is-quiet is-small', 'refresh-cw');
      }
      draw();
    }).catch(err => {
      if (!target.isConnected) return;
      status.textContent = '读取失败：' + err.message;
      btn(target, '重试', () => this.refresh(['snap']), 'life-btn is-quiet');
    });
  },
  journalCard(parent, note, kind, terms = []) {
    const cfg = JOURNALS[kind], card = this.previewCard(parent, 'life-journal-card', note.path, kind);
    card.setAttribute('aria-label', (note.name || note.date || cfg.title) + '，双击或按 Enter 阅读全文');
    const meta = el(card, 'header', 'life-journal-meta');
    icon(meta, cfg.icon); el(meta, 'span', '', cfg.title);
    const time = el(meta, 'time', '', note.date || '日期未标注');
    if (note.date) time.dateTime = note.date;
    const actions = el(meta, 'div', 'life-journal-meta-actions');
    btn(actions, '编辑', () => this.openFile(note.path), 'life-btn is-quiet is-small', 'pencil');
    if (note.date) btn(actions, '同一天的记录', () => this.openDay(note.date), 'life-btn is-quiet is-small', 'calendar-days');
    const title = note.name.replace(/^\d{4}-\d{2}-\d{2}\s*/, '').trim();
    el(card, 'h2', 'life-journal-title', title || note.date || note.name);
    const keyword = terms.find(t => note.text.toLowerCase().includes(t)) || '';
    el(card, 'p', 'life-journal-excerpt', journalExcerpt(note.text, keyword, 180) || '这篇还没有正文。');
    return card;
  },
  dayOverview(body) {
    const date = this.dayDate;
    this.heading(body, date + ' · 当天记录');
    const picker = el(body, 'div', 'life-day-picker');
    btn(picker, '前一天', () => this.openDay(window.moment(date).subtract(1, 'day').format('YYYY-MM-DD')), 'life-btn is-quiet', 'chevron-left');
    const input = el(picker, 'input', '');
    input.type = 'date'; input.value = date; input.setAttribute('aria-label', '选择记录日期');
    input.addEventListener('change', () => { if (validDay(input.value)) this.openDay(input.value); });
    btn(picker, '后一天', () => this.openDay(window.moment(date).add(1, 'day').format('YYYY-MM-DD')), 'life-btn is-quiet', 'chevron-right');
    btn(picker, '今天', () => this.openDay(localDay()), 'life-btn is-quiet');
    const groups = this.plugin.journals.day(date);
    const grid = el(body, 'div', 'life-day-grid');
    for (const [kind, cfg] of Object.entries(JOURNALS)) {
      const section = el(grid, 'article', 'life-day-section');
      const head = el(section, 'header', 'life-journal-meta');
      icon(head, cfg.icon); el(head, 'h2', '', cfg.title);
      const notes = groups[kind] || [];
      el(section, 'p', 'life-status', notes.length ? notes.length + ' 篇' : '尚未记录');
      for (const note of notes) {
        const item = el(section, 'div', 'life-day-note');
        el(item, 'h3', '', note.name);
        const preview = el(item, 'p', 'life-journal-excerpt', '正在加载摘要…');
        const file = this.app.vault.getAbstractFileByPath(note.path);
        this.app.vault.cachedRead(file).then(raw => { if (preview.isConnected) preview.textContent = journalExcerpt(journalText(raw), '', 140) || '这篇还没有正文。'; })
          .catch(err => { if (preview.isConnected) preview.textContent = '读取失败：' + err.message; });
        btn(item, '打开记录', () => this.openFile(note.path), 'life-btn is-primary is-small', 'pen-line');
      }
      if (!notes.length || kind !== 'journal') btn(section, notes.length ? '再记一篇' : '写' + cfg.title, () => this.writeJournal(kind, date), 'life-btn is-quiet', 'plus');
      btn(section, '全部' + cfg.title, () => this.navigate(kind), 'life-btn is-quiet is-small');
    }
  },

  collection(body, kind) {
    if (kind === 'handbook' && this.handbookView !== 'list') return this.handbookMap(body);
    const cfg = COLLECTIONS[kind]; if (!cfg) return;
    const h = this.heading(body, cfg.title);
    if (kind === 'handbook') {
      const actions = el(h, 'div', 'jv-actions');
      this.handbookViewSwitch(actions, 'list');
      btn(actions, '新建手册', () => this.create('handbook'), 'life-btn is-primary', 'plus');
    } else if (['blog', 'reading', 'experience', 'blux'].includes(kind)) {
      btn(h, `新建${cfg.createTitle || cfg.title}`, () => this.create(kind), 'life-btn is-primary', 'plus');
    }
    if (kind === 'reading') {
      const links = el(body, 'div', 'life-toolbar');
      btn(links, '阅读与书单', () => this.openFile('读书笔记/README.md'), 'life-btn is-quiet', 'list');
    }
    if (kind === 'journal') btn(h, '写今天', () => this.daily(), 'life-btn is-primary', 'pen-line');
    const toolbar = el(body, 'div', 'life-toolbar');
    const search = el(toolbar, 'input', 'life-search');
    search.type = 'search'; search.placeholder = `搜索${cfg.title}标题…`; search.setAttribute('aria-label', `搜索${cfg.title}`); search.value = this.query;
    const list = el(body, 'div', 'life-panel life-panel-body');
    const update = () => {
      list.empty();
      const all = this.snapshot.collections[kind] || [];
      const q = this.query.trim().toLowerCase();
      const filtered = all.filter(n => n.name.toLowerCase().includes(q));
      el(list, 'div', 'life-status', `${filtered.length} 篇${q ? '匹配笔记' : ''}`);
      this.noteList(list, filtered.slice(0, this.limit), cfg.icon);
      if (filtered.length > this.limit) btn(list, `再显示 ${Math.min(40, filtered.length - this.limit)} 篇`, () => { this.limit += 40; update(); }, 'life-btn is-quiet');
    };
    search.addEventListener('input', () => { this.query = search.value; this.limit = 40; update(); });
    update();
  },

  noteList(parent, notes, symbol) {
    if (!notes.length) { el(parent, 'div', 'life-empty', '暂无笔记。'); return; }
    for (const n of notes) {
      const row = el(parent, 'button', 'life-note-row'); row.type = 'button';
      icon(el(row, 'span', 'life-note-icon'), symbol);
      const info = el(row, 'span', 'life-note-info');
      el(info, 'span', 'life-note-title', n.name);
      el(info, 'span', 'life-note-meta', n.mtime ? `${fmtTime(n.mtime)} · ${n.path.split('/').slice(0, -1).join('/')}` : n.path.split('/').slice(0, -1).join('/'));
      icon(el(row, 'span', 'life-note-arrow'), 'arrow-up-right');
      row.addEventListener('click', () => this.readFile(n.path).catch(report));
    }
  },
  now(body) {
    const h = this.heading(body, 'Now');
    btn(h, '编辑 Now', () => this.openFile('Now.md'), 'life-btn is-quiet', 'pencil');
    const target = el(body, 'article', 'life-panel life-panel-body life-reader markdown-rendered');
    this.markdown(target, 'Now.md');
  },
  async copyAgentPromptForPath(notePath, kgNode = null) {
    const f = this.app.vault.getAbstractFileByPath(notePath);
    const cache = f && this.app.metadataCache?.getFileCache?.(f);
    const linked = [];
    const pushLink = (raw) => {
      const s = String(raw || '').replace(/^\[\[/, '').replace(/\]\]$/, '').split('|')[0].split('#')[0].trim();
      if (!s) return;
      const dest = this.app.metadataCache?.getFirstLinkpathDest?.(s, notePath);
      linked.push(dest?.path || s);
    };
    for (const lk of cache?.links || []) pushLink(lk.link);
    for (const emb of cache?.embeds || []) pushLink(emb.link);
    const fm = cache?.frontmatter || {};
    if (Array.isArray(fm.related)) for (const r of fm.related) pushLink(r);
    else if (typeof fm.related === 'string') pushLink(fm.related);
    if (typeof fm.report === 'string' && fm.report.trim()) linked.push(fm.report.trim());

    const resolvedNode = kgNode || (this.kgraphState?.nodes || []).find(n => n.notePath === notePath || n.ciPath === notePath) || null;
    const text = buildAgentPrompt({
      vaultPath: this.app.vault.adapter?.basePath || '',
      notePath,
      title: f?.basename || resolvedNode?.title || '',
      state: this.kgraphState || null,
      node: resolvedNode,
      linkedPaths: linked
    });
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else if (typeof document !== 'undefined' && document.body) {
      const ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      document.execCommand?.('copy'); ta.remove();
    }
    this.lastCopiedAgentPrompt = text;
    new Notice('已复制 Agent 讨论提示词（含定位路径与关联索引）');
    return text;
  },
  reader(body) {
    const f = this.app.vault.getAbstractFileByPath(this.previewPath);
    const head = this.heading(body, f?.basename || '笔记');
    const actions = el(head, 'div', 'jv-actions');
    const kgNode = (this.kgraphState?.nodes || []).find(n => n.id === this.kgraphActiveNodeId && (n.notePath === this.previewPath || n.ciPath === this.previewPath))
      || (this.kgraphState?.nodes || []).find(n => n.notePath === this.previewPath || n.ciPath === this.previewPath);
    if (kgNode) {
      if (kgNode.ciPath && this.previewPath !== kgNode.ciPath) {
        btn(actions, '深度 CI 审计卡', () => this.openKGraphNodeReader(kgNode, { useCi: true }), 'life-btn is-quiet', 'shield-check');
      } else if (kgNode.notePath && this.previewPath !== kgNode.notePath) {
        btn(actions, '切回原文', () => this.openKGraphNodeReader(kgNode, { useCi: false }), 'life-btn is-quiet', 'file-text');
      }
      if (kgNode.mastery !== 'understood' && kgNode.mastery !== 'verified') {
        btn(actions, '标为已读懂', async () => {
          await this.patchKGraphNode?.(kgNode.id, { mastery: 'understood', progress: 100 });
          new Notice(`已完成「${kgNode.title}」`);
        }, 'life-btn', 'check-circle-2');
      }
    }
    btn(actions, '复制 Agent 提示词', () => { this.copyAgentPromptForPath(this.previewPath, kgNode).catch(report); }, 'life-btn', 'sparkles');
    btn(actions, '返回', () => this.navigate(this.previousRoute || 'home'), 'life-btn is-quiet', 'arrow-left');
    btn(actions, '在编辑器打开', () => this.openFile(this.previewPath), 'life-btn is-primary', 'pencil');
    if (kgNode) {
      const strip = el(body, 'div', 'jv-kg-reader-strip');
      el(strip, 'span', 'jv-pill', (KG_MASTERY_LABEL || {})[kgNode.mastery] || kgNode.mastery);
      if (kgNode.ci?.weakestLink) el(strip, 'span', 'jv-muted', `审计提示：${kgNode.ci.weakestLink}`);
    }
    const target = el(body, 'article', 'life-panel life-panel-body life-reader markdown-rendered');
    this.markdown(target, this.previewPath).then(() => {
      if (!kgNode || !target.isConnected) return;
      const scroller = this.contentEl.querySelector?.('.life-main');
      if (!scroller) return;
      const ratio = this.kgraphRestoreRatio;
      this.kgraphRestoreRatio = 0;
      if (ratio > 0.02 && typeof scroller.scrollHeight === 'number') {
        requestAnimationFrame(() => {
          const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
          if (max > 0) scroller.scrollTop = Math.round(max * ratio);
        });
      }
      let saveT = 0;
      const onScroll = () => {
        if (!target.isConnected || this.route !== 'reader' || this.previewPath !== (kgNode.notePath === this.previewPath ? kgNode.notePath : kgNode.ciPath)) return;
        clearTimeout(saveT);
        saveT = setTimeout(() => {
          const max = Math.max(1, (scroller.scrollHeight || 1) - (scroller.clientHeight || 0));
          const r = Math.max(0, Math.min(1, (scroller.scrollTop || 0) / max));
          if (this.plugin?.kgraph && this.kgraphState && !this.kgraphState._error) {
            this.ignoreModifyPath?.(KGRAPH_PATH, 1500);
            this.plugin.kgraph.setResume(this.kgraphState, { nodeId: kgNode.id, lastSection: kgNode.lastSection || '', scrollRatio: r })
              .then(s => { this.kgraphState = s; }).catch(() => {});
          }
        }, 600);
      };
      this.registerDomEvent?.(scroller, 'scroll', onScroll, { passive: true });
    });
  },
  async markdown(target, path) {
    try {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (!file) throw new Error(`未找到 ${path}`);
      const content = await this.app.vault.cachedRead(file);
      if (!target.isConnected) return;
      const body = content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
      await MarkdownRenderer.render(this.app, body, target, path, this.renderComponent);
      target.addEventListener('click', e => {
        const tagLink = e.target.closest?.('a.tag');
        if (tagLink) { e.preventDefault(); e.stopPropagation(); openVaultTagSearch(this.app, tagLink.getAttribute('href') || tagLink.textContent); return; }
        const a = e.target.closest?.('a.internal-link');
        if (a) { e.preventDefault(); e.stopPropagation(); this.app.workspace.openLinkText(a.getAttribute('data-href') || a.getAttribute('href'), path, 'tab').catch(report); }
      }, true);
    } catch (e) { el(target, 'p', 'life-error', e.message); }
  },

  album(body) {
    this.heading(body, '相册与附件');
    const tools = el(body, 'div', 'life-image-tools');
    const search = el(tools, 'input', 'life-search');
    search.type = 'search'; search.placeholder = '搜索图片名、目录或引用笔记…'; search.setAttribute('aria-label', '搜索相册与图片附件'); search.value = this.query;
    btn(tools, '重新检查引用', () => this.refresh(['snap']), 'life-btn is-quiet', 'refresh-cw');
    btn(tools, '整理到相册文件夹', () => this.plugin.organizeImages(true), 'life-btn is-primary', 'folder-input');
    const moveStatus = el(body, 'div', 'life-image-progress life-image-move-status');
    moveStatus.dataset.imageMoveStatus = 'true';
    this.updateImageOrganizationStatus();
    const status = el(body, 'div', 'life-image-progress');
    status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
    const message = el(status, 'p', 'life-status', '正在检查图片引用…');
    const bar = el(status, 'progress', ''); bar.max = 100; bar.value = 0;
    const target = el(body, 'div', 'life-image-results'), generation = this.feedGeneration;
    let result = null;
    search.addEventListener('input', () => { this.query = search.value; this.imageLimit = 40; if (result) this.imageResults(target, result); });
    this.plugin.scanImages(p => {
      if (status.isConnected) { bar.value = p.percent; message.textContent = `检查引用 ${p.done}/${p.total} · ${p.percent}% · ${Math.round(p.elapsedMs / 1000)} 秒`; }
    }).then(scan => {
      if (generation !== this.feedGeneration || !target.isConnected) return;
      result = scan;
      bar.value = scan.total ? Math.round(scan.scanned / scan.total * 100) : 100;
      message.textContent = `已扫描 ${scan.scanned}/${scan.total} 份笔记与画布 · ${new Date(scan.generatedAt).toLocaleTimeString('zh-CN', {hour12: false})}`;
      this.imageResults(target, scan);
    }).catch(err => {
      if (status.isConnected) { message.textContent = '检查失败：' + err.message; bar.removeAttribute('value'); }
    });
  },
  updateImageOrganizationStatus() {
    const node = this.contentEl.querySelector('[data-image-move-status]'); if (!node) return;
    node.empty();
    const status = this.plugin.settings.imageOrganizeStatus;
    if (!status) {
      if (this.plugin.settings.physicalAlbums) el(node, 'p', 'life-status', '实体相册自动整理已开启');
      return;
    }
    const running = ['scanning', 'moving', 'planned', 'renaming', 'verifying'].includes(status.phase) || !!this.plugin.imageOrganizing;
    el(node, 'p', 'life-status', running
      ? `正在整理图片 ${status.done || 0}/${status.total || 0} · ${Math.round((status.elapsedMs || 0) / 1000)} 秒`
      : status.phase === 'failed'
        ? '整理未完成：' + status.message
        : `本次移动 ${status.movedCount || 0} 张` + (status.errorCount ? ` · ${status.errorCount} 项未完成` : '') + (status.warningCount ? ` · ${status.warningCount} 项链接待核对` : '') + ` · 自动整理${this.plugin.settings.physicalAlbums ? '已开启' : '已关闭'}`);
    if (running) {
      const progress = el(node, 'progress', ''); progress.max = 100;
      if (typeof status.percent === 'number') progress.value = status.percent;
      if (status.current) el(node, 'p', 'life-status', status.current);
    }
    if (status.lastMovedCount) el(node, 'p', 'life-status', `上次移动 ${status.lastMovedCount} 张 · ${fullTime(status.lastMovedAt)}`);
    if (status.errors?.length || status.warnings?.length) {
      const detail = el(node, 'details', '');
      el(detail, 'summary', '', '查看未完成项目');
      for (const error of [...(status.errors || []), ...(status.warnings || [])]) el(detail, 'p', 'life-status', (error.path || '') + ' ' + error.message);
    }
  },
  imageNote(path) { return this.plugin.settings?.imageNotes?.[path] || ''; },
  async saveImageNote(path, note) {
    this.plugin.settings.imageNotes = this.plugin.settings.imageNotes || {};
    const value = String(note || '').trim();
    if (value) this.plugin.settings.imageNotes[path] = value; else delete this.plugin.settings.imageNotes[path];
    await this.plugin.saveState?.();
  },
  async renameImage(file, name) {
    const oldPath = file.path;
    let nextName = String(name || '').trim();
    if (!nextName) throw Error('图片名称不能为空。');
    if (/[\\/:*?"<>|]/.test(nextName)) throw Error('图片名称不能包含路径分隔符或系统保留字符。');
    const ext = oldPath.match(/\.[^.]+$/)?.[0] || '';
    if (!/\.[^.]+$/.test(nextName) && ext) nextName += ext;
    const dir = oldPath.includes('/') ? oldPath.slice(0, oldPath.lastIndexOf('/')) : '';
    const nextPath = dir ? dir + '/' + nextName : nextName;
    if (nextPath === oldPath) return;
    const source = this.app.vault.getAbstractFileByPath(oldPath);
    if (!source) throw Error('图片文件已不存在，请刷新相册。');
    if (this.app.fileManager?.renameFile) await this.app.fileManager.renameFile(source, nextPath);
    else await this.app.vault.rename(source, nextPath);
    file.path = nextPath; file.name = nextName;
    this.plugin.settings.imageNotes = this.plugin.settings.imageNotes || {};
    if (this.plugin.settings.imageNotes[oldPath]) {
      this.plugin.settings.imageNotes[nextPath] = this.plugin.settings.imageNotes[oldPath];
      delete this.plugin.settings.imageNotes[oldPath];
    }
    await this.plugin.saveState?.();
  },
  async trashImage(file) {
    const source = this.app.vault.getAbstractFileByPath(file.path);
    if (!source) throw Error('图片文件已不存在，请刷新相册。');
    await this.app.vault.trash(source, false);
    if (this.plugin.settings?.imageNotes) delete this.plugin.settings.imageNotes[file.path];
    await this.plugin.saveState?.();
  },
  openImagePreview(file, items) { new ImagePreviewModal(this, file, items).open(); },
  imageResults(target, result) {
    target.empty();
    const counts = {album: 0, referenced: 0, uncertain: 0, all: result.images.length};
    for (const file of result.images) {
      if (file.state === 'referenced') counts.referenced++; else counts.album++;
      if (file.state === 'uncertain') counts.uncertain++;
    }
    const tabs = el(target, 'div', 'life-image-tabs'); tabs.setAttribute('aria-label', '图片分类');
    for (const [key, label] of [['album', '相册'], ['referenced', '笔记附件'], ['uncertain', '待核对'], ['all', '全部图片']]) {
      const button = btn(tabs, label + ' · ' + counts[key], () => { this.imageFilter = key; this.imageLimit = 40; this.imageResults(target, result); }, 'life-btn ' + (this.imageFilter === key ? 'is-primary' : 'is-quiet'));
      if (this.imageFilter === key) button.setAttribute('aria-current', 'page');
    }
    if (!result.complete) {
      const warning = el(target, 'div', 'life-image-warning');
      el(warning, 'p', '', result.errors.length + ' 处引用检查未完成。没有已知引用的图片暂列为“待核对”，请先核对来源再决定清理。');
      const details = el(warning, 'details', '');
      el(details, 'summary', '', '查看未完成检查的来源');
      for (const err of result.errors) {
        const row = el(details, 'div', 'life-image-error');
        if (err.path) btn(row, err.path, () => this.openFile(err.path), 'life-btn is-quiet is-small');
        else el(row, 'strong', '', '未完成部分');
        el(row, 'span', 'life-status', err.message);
      }
    }
    const terms = this.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const list = result.images.filter(file =>
      (this.imageFilter === 'all' || (this.imageFilter === 'album' ? file.state !== 'referenced' : file.state === this.imageFilter)) &&
      terms.every(term => (file.path + ' ' + file.refs.map(ref => ref.path).join(' ')).toLowerCase().includes(term))
    ).sort((a, b) => b.mtime - a.mtime || a.path.localeCompare(b.path));
    el(target, 'p', 'life-status', list.length + ' 张' + (terms.length ? '匹配图片' : ''));
    if (!list.length) { el(target, 'div', 'life-empty', terms.length ? '没有匹配的图片。' : '暂无图片。'); return; }
    const grid = el(target, 'div', 'life-image-grid');
    for (const file of list.slice(0, this.imageLimit)) this.imageCard(grid, file, list);
    if (list.length > this.imageLimit) btn(target, '继续浏览 · 还有 ' + (list.length - this.imageLimit) + ' 张', () => { this.imageLimit += 40; this.imageResults(target, result); }, 'life-btn is-quiet');
  },
  imageCard(parent, file, items) {
    const card = el(parent, 'article', 'life-image-card'); card.dataset.state = file.state;
    const preview = el(card, 'button', 'life-image-preview');
    preview.type = 'button'; preview.setAttribute('aria-label', '打开图片 ' + file.name);
    const source = this.app.vault.getAbstractFileByPath(file.path);
    if (source) {
      const img = el(preview, 'img', '');
      img.src = this.app.vault.getResourcePath(source); img.alt = file.name; img.loading = 'lazy';
      img.addEventListener('error', () => { img.remove(); icon(preview, 'image-off'); el(preview, 'span', '', '暂无法预览，点击打开'); });
    } else { icon(preview, 'image-off'); el(preview, 'span', '', '文件暂不可用。'); }
    preview.addEventListener('click', () => { try { this.openImagePreview(file, items); } catch (error) { report(error); } });
    const info = el(card, 'div', 'life-image-info');
    const badges = el(info, 'div', 'life-image-badges');
    el(badges, 'span', 'life-image-state', file.state === 'referenced' ? '已被引用' : file.state === 'uncertain' ? '待核对' : '无笔记引用');
    el(badges, 'span', 'life-status', file.size >= 1048576 ? (file.size / 1048576).toFixed(1) + ' MB' : Math.ceil(file.size / 1024) + ' KB');
    el(info, 'h3', '', file.name);
    el(info, 'p', 'life-image-path', file.path);
    if (file.mtime) el(info, 'p', 'life-status', fullTime(file.mtime));
    const actions = el(info, 'div', 'life-image-actions');
    btn(actions, '打开图片', () => this.openFile(file.path), 'life-btn is-quiet is-small', 'expand');
    btn(actions, '复制嵌入链接', async () => { await navigator.clipboard.writeText('![[' + file.path + ']]'); new Notice('已复制图片嵌入链接，粘贴到笔记即可复用'); }, 'life-btn is-quiet is-small', 'copy');
    if (file.refs.length) {
      const refs = el(info, 'details', 'life-image-refs');
      el(refs, 'summary', '', file.refs.length + ' 篇引用来源');
      for (const ref of file.refs) btn(refs, ref.name || ref.path, () => this.openFile(ref.path), 'life-btn is-quiet is-small');
    }
  },

  system(body) {
    this.heading(body, '系统与插件');
    const plugins = [
      {id: 'dr-shi-life', name: 'Dr.Shi Life', desc: '任务、导图、日记与图片整理。', action: () => this.navigate('home'), label: '打开首页'},
      {id: 'homepage', name: 'Homepage', desc: '启动入口连接至首页。', action: () => this.plugin.runCommand('homepage:open-homepage'), label: '打开主页'},
      {id: 'calendar', name: 'Calendar', desc: '日期导航与日记系统。', action: () => this.calendar(), label: '打开日历'},
      {id: 'obsidian-excalidraw-plugin', name: 'Excalidraw', desc: '白板与手绘图表。', action: () => this.openDrawing(), label: '打开绘图'},
      {id: 'custom-font-loader', name: 'Custom Font Loader', desc: '自定义正文排版字体。', action: () => this.readFile('Obsidian/系统与附件.md', 'system'), label: '字体与附件'}
    ];
    const grid = el(body, 'div', 'life-plugin-grid');
    for (const p of plugins) {
      const card = el(grid, 'article', 'life-plugin-card');
      const header = el(card, 'header', '');
      const on = !!this.app.plugins?.plugins?.[p.id];
      el(header, 'span', 'life-plugin-indicator ' + (on ? 'is-on' : 'is-off'), on ? '已启用' : '未启用');
      el(card, 'h3', '', p.name);
      el(card, 'p', '', p.desc);
      const action = btn(card, p.label, p.action, 'life-btn is-quiet is-small');
      if (!on) { action.disabled = true; action.title = '请在 Obsidian 设置中启用该插件'; }
    }
    const agent = this.panel(body, '规范与说明');
    this.noteList(agent, [
      ['Agent 协作入口', 'AGENTS.md'],
      ['协作规则', 'Agent/协作规则.md'],
      ['系统与附件', 'Obsidian/系统与附件.md']
    ].map(([name, path]) => ({name, path})), 'sparkles');

    this.section(body, '图片与附件');
    const images = this.app.vault.getFiles().filter(f => isImagePath(f.path));
    el(body, 'p', 'life-status', images.length + ' 张图片');
    const links = el(body, 'div', 'life-toolbar');
    btn(links, '查看相册', () => { this.imageFilter = 'album'; this.navigate('album'); }, 'life-btn is-primary', 'images');
    btn(links, '查看笔记附件', () => { this.imageFilter = 'referenced'; this.navigate('album'); }, 'life-btn is-quiet', 'paperclip');
  },
  async openDrawing() {
    const f = this.app.vault.getMarkdownFiles().find(f => f.path.startsWith('Excalidraw/') && f.name.endsWith('.excalidraw.md'));
    if (!f) throw new Error('Excalidraw 目录没有可打开的绘图。');
    await this.openFile(f.path);
  }
};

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
