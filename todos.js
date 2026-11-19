'use strict';

// 待办卡片：每条待办是 待办/<分类>/<标题>.md 一个独立笔记；产出放 Agent/2-Agent生成/<分类>/<标题>/。
const ROOT = '待办';
const OUTPUT_ROOT = 'Agent/2-Agent生成';
const NOTES_PATH = ROOT + '/导图节点.json';
// SnC 轮转库的卡片：放在 SnC/待办/<分类>/，frontmatter 的 category 写裸分类名（SnC 自己的 Bases 表按它筛选），
// output 相对 SnC 根目录（产出/…）。在看板里显示为分类「SnC/<分类>」。
const SNC_PREFIX = 'SnC/', SNC_ROOT = 'SnC/待办', SNC_OUTPUT = 'SnC/产出';
const ROOTS = [ROOT, SNC_ROOT];
function rootOf(path) { return String(path || '').startsWith(SNC_ROOT + '/') ? SNC_ROOT : ROOT; }
function isSncCategory(category) { return String(category || '').startsWith(SNC_PREFIX); }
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

function categoryFromPath(path) {
  const root = rootOf(path), rel = String(path).slice(root.length + 1).split('/').slice(0, -1).join('/');
  return root === SNC_ROOT ? SNC_PREFIX + rel : rel;
}

function validOrder(value) {
  if ((typeof value !== 'string' && typeof value !== 'number') || !/^\d+$/.test(String(value))) return null;
  const order = Number(value);
  return Number.isSafeInteger(order) ? order : null;
}

function cleanMapMeta(data) {
  const placements = {}, aliases = {};
  for (const [path, id] of Object.entries(data?.placements || {})) if (typeof id === 'string' && id && inRoots(path)) placements[path] = id;
  for (const [key, name] of Object.entries(data?.aliases || {})) {
    const text = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
    if (text && /^(root|domain:[\w-]+|category:.+)$/.test(key)) aliases[key] = text;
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
  return { placements, aliases, labels, domains, categoryDomains, order, removedCategories, removedDomains };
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

function parseTodo(path, raw) {
  const { fields, body } = splitFrontmatter(raw);
  const name = path.split('/').pop().replace(/\.md$/i, '');
  const h1 = body.match(/^#\s+(.+?)\s*$/m);
  const snc = rootOf(path) === SNC_ROOT;
  // SnC 删除卡片时写 status: delete；在这里当作归档，不再出现在未完成里。
  const status = fields.status === 'delete' ? 'archived' : STATUSES.includes(fields.status) ? fields.status : 'todo';
  const category = snc ? SNC_PREFIX + (fields.category || categoryFromPath(path).slice(SNC_PREFIX.length)) : (fields.category || categoryFromPath(path));
  const detailBody = body.replace(/^#[ \t]+[^\r\n]*(?:\r?\n|$)/m, '');
  const detail = detailBody.trim() ? detailBody : '';
  return {
    path, name, title: h1 ? h1[1] : name, status, category, domain: domainOf(category),
    summary: fields.summary || detail.split(/\r?\n/).find(l => l.trim()) || '',
    due: validDue(fields.due), order: validOrder(fields.order), bucket: BUCKET_IDS.includes(fields.bucket) ? fields.bucket : '', importance: validImportance(fields.importance), urgency: validImportance(fields.urgency), label: /^[\w-]{1,40}$/.test(fields.label || '') ? fields.label : '', code: fields.code || '', priority: fields.priority === 'high' ? 'high' : '',
    output: snc ? (fields.output ? (fields.output.startsWith(SNC_PREFIX) ? fields.output : SNC_PREFIX + fields.output) : `${SNC_OUTPUT}/${category.slice(SNC_PREFIX.length)}/${name}`) : (fields.output || `${OUTPUT_ROOT}/${category}/${name}`),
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
  if (!m) return `---${eol}${Object.entries(values).map(([k, v]) => render(k, v)).join(eol)}${eol}---${eol}${text}`;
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
  constructor(app) { this.app = app; }

  files() { return this.app.vault.getMarkdownFiles().filter(f => inRoots(f.path)); }

  async list() {
    const files = this.files();
    const out = [];
    for (let i = 0; i < files.length; i += 16) {
      out.push(...await Promise.all(files.slice(i, i + 16).map(async f => parseTodo(f.path, await this.app.vault.read(f)))));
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
    return this.app.vault.process(this.file(todo.path), raw => setFields(raw, { status, updated: today() }));
  }
  // 导图里的文字节点（不是任务卡）：存在 待办/导图节点.json。读失败返回 null，界面据此拒绝写入，避免覆盖。
  get notesPath() { return NOTES_PATH; }
  async loadNotes() {
    const adapter = this.app.vault.adapter;
    this.mapMeta = cleanMapMeta({});
    if (!adapter?.exists || !(await adapter.exists(NOTES_PATH))) return [];
    try {
      const data = JSON.parse(await adapter.read(NOTES_PATH));
      const nodes = Array.isArray(data) ? data : data?.nodes;
      if (!Array.isArray(nodes)) return null;
      this.mapMeta = cleanMapMeta(Array.isArray(data) ? {} : data);
      return nodes.filter(n => n && typeof n.id === 'string' && typeof n.text === 'string' && n.parent && typeof n.parent.kind === 'string' && typeof n.parent.key === 'string');
    } catch (error) { console.error('[dr-shi-life] 导图节点读取失败', error); return null; }
  }
  async saveNotes(nodes) {
    const clean = nodes.map(n => ({ id: n.id, text: String(n.text).slice(0, 500), parent: { kind: n.parent.kind, key: n.parent.key } }));
    const meta = cleanMapMeta(this.mapMeta || {});
    const body = JSON.stringify({ about: '待办看板思维导图里的文字节点（不是任务卡）。parent.kind: domain | category | task | note；同一父节点下按数组顺序排列。placements：任务卡路径 → 挂在哪个文字节点（节点 id）或领域（domain:<id>）下，只影响导图显示，不移动文件。order：导图里兄弟节点的手动顺序。removedCategories / removedDomains：导图里已删除的分类和领域（只影响显示，文件夹待 Agent 整理）；里面没挂到别处的卡片显示在「待安置」（placements 值 domain:inbox）。aliases：root / domain:<id> / category:<路径> 的显示名。labels：四象限的颜色标签，卡片 frontmatter 的 label 写标签 id。domains：自定义领域，prefixes 是归入它的分类路径前缀；proposed=true 表示还只是提议，等 Agent 按 Agent/任务包/待办整理.md 落实。categoryDomains：分类 → 导图里拖到的领域 id，文件夹还没搬，同样等 Agent 落实。', nodes: clean, placements: meta.placements, aliases: meta.aliases, labels: meta.labels, domains: meta.domains, categoryDomains: meta.categoryDomains, order: meta.order, removedCategories: meta.removedCategories, removedDomains: meta.removedDomains }, null, 1) + '\n';
    await this.app.vault.adapter.write(NOTES_PATH, body);
  }

  // 改标题：同时改 H1 和文件名（同目录不重名），产出目录不动。返回新路径。
  async rename(todo, title) {
    const name = cleanName(title);
    const f = this.file(todo.path);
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
      if (this.app.fileManager?.renameFile) await this.app.fileManager.renameFile(f, path); else await this.app.vault.rename(f, path);
      return path;
    }
  }

  async setDue(todo, due = '') {
    const clean = typeof due === 'string' ? due.trim() : '';
    if (clean && !validDue(clean)) throw new Error('截止日期应为有效的 YYYY-MM-DD 日期。');
    return this.app.vault.process(this.file(todo.path), raw => setFields(raw, { due: clean, updated: today() }));
  }

  async setBucket(todo, bucket = '') {
    if (bucket && !BUCKET_IDS.includes(bucket)) throw new Error('分区无效。');
    return this.app.vault.process(this.file(todo.path), raw => setFields(raw, { bucket, updated: today() }));
  }

  async setImportance(todo, importance) {
    const n = Math.round(Number(importance));
    if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error('重要性应在 0 到 100 之间。');
    return this.app.vault.process(this.file(todo.path), raw => setFields(raw, { importance: String(n), updated: today() }));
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
    return this.app.vault.process(this.file(todo.path), raw => setFields(raw, { label, updated: today() }));
  }

  // 四象限里的位置：importance 和 urgency 一次写入；urgency 传 '' 表示恢复按 DDL 计算。
  async setMatrix(todo, { importance, urgency } = {}) {
    const values = { updated: today() };
    const clamp = (v, name) => { const n = Math.round(Number(v)); if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error(name + '应在 0 到 100 之间。'); return String(n); };
    if (importance !== undefined) values.importance = clamp(importance, '重要性');
    if (urgency !== undefined) values.urgency = urgency === '' || urgency === null ? '' : clamp(urgency, '紧急度');
    return this.app.vault.process(this.file(todo.path), raw => setFields(raw, values));
  }

  async delete(todo) {
    return this.app.vault.trash(this.file(todo.path), false);
  }

  // orderedPaths 必须是目标列的完整顺序；移动项可使用旧路径或新路径。
  // 返回移动后的卡片。失败时尽量恢复本次改动，不覆盖期间发生的外部编辑。
  async move(todo, { category, orderedPaths } = {}) {
    if (this._moving) throw new Error('另一张卡片还在移动，请稍后重试。');
    this._moving = true;
    try { return await this.moveCard(todo, category, orderedPaths); }
    finally { this._moving = false; }
  }

  async moveCard(todo, category, orderedPaths) {
    const vault = this.app.vault;
    const source = this.file(todo?.path);
    const oldPath = source.path;
    const cat = cleanCategory(category), loc = locate(cat);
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

  async create({ title, category, summary = '', due = '', detail = '' }) {
    const name = cleanName(title);
    const cat = cleanCategory(category), loc = locate(cat), rel = cleanCategory(loc.rel);
    if (due && !validDue(due)) throw new Error('截止日期应为有效的 YYYY-MM-DD 日期。');
    if (typeof summary !== 'string' || /[\r\n\u2028\u2029\x00]/.test(summary)) throw new Error('简述必须是一行。');
    if (typeof detail !== 'string' || detail.includes('\0')) throw new Error('详细描述必须是文本，且不能包含 NUL 字符。');
    const folder = `${loc.root}/${rel}`;
    await this.ensureFolder(folder);
    return this.createUniqueNote(folder, name, base => {
      const fields = { type: 'todo', status: 'todo', category: loc.snc ? rel : cat, summary: summary.trim() };
      if (due) fields.due = due;
      Object.assign(fields, { output: loc.snc ? `产出/${rel}/${base}` : `${OUTPUT_ROOT}/${cat}/${base}`, created: today(), updated: today() });
      return setFields(`# ${base}\n\n${detail}${detail && !detail.endsWith('\n') ? '\n' : ''}`, fields);
    });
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
}

module.exports = { SNC_ROOT, rootOf, TodoData, parseTodo, setFields, sortTodos, sortByPriority, urgencyOf, importanceOf, domainOf, DOMAINS, BUCKETS, STATUSES, STATUS_LABEL, ROOT, OUTPUT_ROOT };
