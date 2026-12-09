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
