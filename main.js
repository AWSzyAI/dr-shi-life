const __lifeData = (() => { const module = {exports:{}};
'use strict';

const SOURCES = {
  journal: ['日志'], blog: ['Blogs'], experience: ['4-Resources/经验贴'],
  handbook: ['4-Resources/手册', '2-Areas/技术栈', '2-Areas/设备与算力'], reading: ['读书笔记'], courses: ['课程', '2-Areas/学业/课程'],
  blux: ['2026-01-12 Blux Inc', '1-Projects/2026-01-12 Blux Inc']
};
const NOTE_KINDS = {
  blog: { directory: 'Blogs', template: 'Blog模板' },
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

module.exports = { CollectionData, normalizeCollectionURL };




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
'use strict';
const {Plugin, ItemView, Modal, Menu, Notice, MarkdownRenderer, Component, setIcon, PluginSettingTab, Setting} = require('obsidian');
const {LifeData, plainTitle} = __lifeData;
const {TodoData,DOMAINS,domainOf,STATUS_LABEL,BUCKETS,sortByPriority,urgencyOf,importanceOf} = __todoData;
const {CollectionData,normalizeCollectionURL}=__collectionData;
const {ImageData,isImagePath}=__imageData;
const {ImageOrganizer}=__imageOrganizer;
const {JournalData,journalText,journalExcerpt}=__journalData;
const JOURNALS={journal:{title:'日记',icon:'book-open',sub:'从内容重遇那一天。记录心里的活动、独特的事与感想。'},phd:{title:'读博日记',icon:'graduation-cap',sub:'研究、学习与读博途中的困惑和成长。'},love:{title:'恋爱日记',icon:'heart',sub:'相处的片段、心意、感受，以及想一起记住的事。'}};
function validDay(value){return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&window.moment(value,'YYYY-MM-DD',true).isValid();}
function journalDateFromFile(file){if(!file)return null;const day=file.basename?.match(/^(\d{4}-\d{2}-\d{2})(?!\d)/)?.[1];return validDay(day)?day:null;}
const VIEW = 'dr-shi-life-home';
// 个人信息（名字、公司看板地址、旧日记文件名）放在插件目录的 private.json，不进仓库也不进 main.js。
const PRIVATE_DEFAULTS = { displayName: '', bluxBoardUrl: '', legacyPhdPath: '' };
const NAV = [
 ['home','首页','compass'],['todo','待办看板','layout-grid'],['timeline','时间轴','calendar-range'],['cloud','Blux 云看板','cloud'],['scratch','随手记','notebook-pen'],['collect','信息收集','bookmark'],['maxim','箴言','quote'],['now','Now','compass'],
 ['journal','日记','book-open'],['phd','读博日记','graduation-cap'],['love','恋爱日记','heart'],['blog','Blog','feather'],['reading','读书笔记','book-marked'],['experience','经验帖','lightbulb'],['handbook','手册','library'],
 ['projects','Projects','layers'],['courses','PhD 课程','graduation-cap'],['rotation','PhD 轮转','orbit'],['blux','Blux 工作','box'],['album','相册','images'],['system','系统与插件','settings-2']
];
const COLLECTIONS = {
 journal:{title:'日记',sub:'今天心里发生了什么，有什么感想，又经历了哪些独特的事。',icon:'book-open'},
 blog:{title:'Blog',sub:'把正在形成的想法，写给世界。',icon:'feather'},
 experience:{title:'经验帖',sub:'一次实践，留下可复用的经验。',icon:'lightbulb'},
 reading:{title:'读书笔记',sub:'读过的书，留下的摘录、理解与自己的问题。',icon:'book-marked'},
 handbook:{title:'手册',sub:'技术栈、软件环境与自己的设备：配置、使用和排错都放在这里。',icon:'library'},
 courses:{title:'PhD 课程',sub:'理解、提问，完成每一次交付。',icon:'graduation-cap'},
 blux:{title:'Blux 工作',createTitle:'工作文档',sub:'把研究与工程，带进真实的产品。',icon:'box'}
};
const PROJECTS = [
 {id:'courses',label:'PHD / LEARN',title:'PhD 课程',text:'课程笔记、作业与提交，集中在一个工作台。',icon:'graduation-cap',tone:'olive',path:'课程/课程主页.md',task:'Agent/3-协作/项目待办/课程.md'},
 {id:'rotation',label:'PHD / EXPLORE',title:'PhD 轮转',text:'论文、数据、实验与选题，逐步形成自己的问题。',icon:'orbit',tone:'plum',path:'1-Projects/PhD轮转.md',task:'Agent/3-协作/项目待办/博士轮转与选题.md'},
 {id:'blux',label:'BLUX / BUILD',title:'Blux 工作',text:'产品架构、多模态数据与工程现场。',icon:'box',tone:'clay',path:'1-Projects/Blux工作.md',task:'Agent/3-协作/项目待办/Blux.md'}
];
function el(parent,tag,cls,text){const e=parent.ownerDocument.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=String(text);parent.append(e);return e;}
function icon(parent,name){const e=el(parent,'span','life-icon');setIcon(e,name);e.setAttribute('aria-hidden','true');return e;}
function btn(parent,label,action,cls='life-btn',symbol){const b=el(parent,'button',cls);b.type='button';if(symbol)icon(b,symbol);el(b,'span','',label);b.addEventListener('click',()=>Promise.resolve().then(action).catch(report));return b;}
function report(e){console.error('[Dr.Shi Life]',e);new Notice(e?.message||String(e));}
function fmtTime(ms){return new Date(ms).toLocaleDateString('zh-CN',{month:'2-digit',day:'2-digit'});}
const FEEDS={scratch:{title:'随手记',icon:'notebook-pen',sub:'灵感、零散感想、链接、临时草稿。想到什么，就先放在这里。'},maxim:{title:'箴言',icon:'quote',sub:'留下一句值得记住的话，也留下此刻的时间。'}};
function fullTime(value){if(!value)return '时间未记录';return new Date(value).toLocaleString('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});}
function localDay(){const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}

class CreateNoteModal extends Modal {
 constructor(plugin,kind,onDone){super(plugin.app);this.plugin=plugin;this.kind=kind;this.onDone=onDone;}
 onOpen(){this.contentEl.classList.add('life-modal');el(this.contentEl,'h2','',`新建${COLLECTIONS[this.kind].createTitle||COLLECTIONS[this.kind].title}`);el(this.contentEl,'p','life-status','填入标题，按现有模板创建笔记。');const form=el(this.contentEl,'form','life-form');const label=el(form,'label','','标题');const input=el(label,'input','');input.required=true;input.maxLength=120;input.placeholder=this.kind==='blux'?'例如：产品方案、会议记录、开发记录':this.kind==='reading'?'《书名》 · 也可以填写阅读主题':'这次想写什么？';const error=el(form,'div','life-form-error');error.setAttribute('role','alert');const save=el(form,'button','life-btn is-primary','创建并打开');save.type='submit';form.addEventListener('submit',async e=>{e.preventDefault();if(save.disabled)return;save.disabled=true;error.textContent='';try{const f=await this.plugin.data.createNote(this.kind,input.value);this.close();try{await this.onDone(f);}catch(openError){report(openError);new Notice("笔记已创建，可以在对应目录中打开。");}}catch(err){error.textContent=err.message;save.disabled=false;}});setTimeout(()=>input.focus(),30);}
 onClose(){this.contentEl.empty();}
}


// iOS keyboards resize the visual viewport without resizing the layout viewport.
function trackEntryViewport(modal){
 const win=modal.contentEl.ownerDocument.defaultView,viewport=win?.visualViewport;
 if(!win)return ()=>{};
 const update=()=>{
  modal.modalEl.style.setProperty('--life-visible-height',Math.max(1,viewport?.height||win.innerHeight)+'px');
  modal.modalEl.style.setProperty('--life-visible-top',Math.max(0,viewport?.offsetTop||0)+'px');
 };
 update();win.addEventListener('resize',update);viewport?.addEventListener('resize',update);viewport?.addEventListener('scroll',update);
 return ()=>{win.removeEventListener('resize',update);viewport?.removeEventListener('resize',update);viewport?.removeEventListener('scroll',update);};
}

class EntryEditModal extends Modal {
 constructor(view,entry){super(view.app);this.view=view;this.plugin=view.plugin;this.key='edit:'+entry.path;const draft=this.plugin.getDraft(this.key);this.entry=draft?.entry||entry;this.initial=draft?.body??entry.body;}
 onOpen(){
  this.modalEl.classList.add('life-entry-dialog');this.contentEl.classList.add('life-modal','life-entry-modal');this.stopViewport=trackEntryViewport(this);
  el(this.contentEl,'h2','','编辑这条记录');
  const toolbar=el(this.contentEl,'div','life-entry-toolbar');
  const dismiss=el(toolbar,'button','life-btn is-quiet','收起键盘');dismiss.type='button';
  const save=el(toolbar,'button','life-btn is-primary','保存修改');save.type='button';
  const err=el(this.contentEl,'div','life-form-error');err.setAttribute('role','alert');
  const form=el(this.contentEl,'form','life-form'),label=el(form,'label','','内容'),text=el(label,'textarea','life-entry-editor');text.value=this.initial;text.required=true;text.rows=10;
  el(form,'p','life-status','发布于 '+fullTime(this.entry.created)+' · 修改保留首次记录时间');
  const status=el(form,'p','life-status','关闭弹窗会保留编辑草稿。');
  dismiss.addEventListener('click',()=>{text.blur();dismiss.focus({preventScroll:true});});
  save.addEventListener('click',()=>{text.blur();form.requestSubmit();});
  let busy=false,deleteArmed=false,remove,cancelDelete;
  const remember=()=>this.plugin.setDraft(this.key,{entry:this.entry,body:text.value});
  const resetDelete=()=>{deleteArmed=false;if(remove)remove.querySelector('span').textContent='删除这条随手记';if(cancelDelete)cancelDelete.hidden=true;};
  text.addEventListener('input',()=>{remember();resetDelete();status.textContent='编辑草稿自动暂存';});text.addEventListener('blur',()=>this.plugin.saveState().catch(report));
  const actions=el(form,'div','life-compose-actions');
  const open=btn(actions,'打开原文核对',()=>this.view.openFile(this.entry.path),'life-btn is-quiet is-small');
  const close=btn(actions,'关闭，保留草稿',()=>{if(!busy)this.close();},'life-btn is-quiet is-small');
  let discardArmed=false;const discard=btn(actions,'放弃编辑草稿',()=>{if(busy)return;if(!discardArmed){discardArmed=true;discard.querySelector('span').textContent='确认放弃此草稿';return;}this.plugin.setDraft(this.key,null);this.close();this.view.refresh().catch(report);},'life-btn is-quiet is-small');
  const setBusy=value=>{busy=value;for(const control of [text,open,close,discard,save,dismiss,remove,cancelDelete])if(control)control.disabled=value;};
  const finish=async message=>{this.plugin.setDraft(this.key,null);try{await this.plugin.saveState();}catch(error){report(error);}this.close();new Notice(message);if(this.view.contentEl.isConnected)await this.view.refresh();};
  if(this.entry.path.startsWith('0-Inbox/随手记/')){
   const deletion=el(form,'div','life-entry-delete');
   remove=btn(deletion,'删除这条随手记',async()=>{
    if(busy)return;
    if(!deleteArmed){deleteArmed=true;remove.querySelector('span').textContent='确认删除';cancelDelete.hidden=false;status.textContent='这条随手记将移到本库回收站（.trash），编辑草稿也会清除。';return;}
    remember();setBusy(true);err.textContent='';
    try{await this.plugin.data.deleteScratch(this.entry);}catch(error){setBusy(false);resetDelete();err.textContent=error.message+' 编辑草稿仍保留。';return;}
    await finish('随手记已移到本库回收站');
   },'life-btn is-danger is-small','trash-2');
   cancelDelete=btn(deletion,'取消删除',()=>{resetDelete();status.textContent='关闭弹窗会保留编辑草稿。';},'life-btn is-quiet is-small');cancelDelete.hidden=true;
  }
  form.addEventListener('submit',async e=>{e.preventDefault();if(busy)return;setBusy(true);err.textContent='';remember();try{await this.plugin.data.updateEntry(this.entry,text.value);}catch(error){err.textContent=error.message+' 编辑草稿仍保留。';setBusy(false);return;}await finish('修改已保存，首次记录时间不变');});
  text.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();form.requestSubmit();}});
 }
 onClose(){this.stopViewport?.();this.plugin.saveState().catch(report);this.contentEl.empty();}
}


function collectionValues(entry){return {url:entry?.url||'',title:entry?.title||'',notes:entry?.notes||'',tags:(entry?.tags||[]).join(' ')};}
function collectionForm(view,parent,entry,onDone){
 const plugin=view.plugin,key=entry?'collect-edit:'+entry.path:'compose:collect',saved=plugin.getDraft(key);
 const original=saved?.entry||entry,initial=saved?.values||collectionValues(entry);
 const form=el(parent,'form','life-collect-form');
 const top=el(form,'div','life-collect-paste');const urlLabel=el(top,'label','life-collect-url-label','网页链接');
 const url=el(urlLabel,'input','');url.type='text';url.inputMode='url';url.required=true;url.placeholder='粘贴文章或网页链接…';url.value=initial.url;url.setAttribute('aria-label','收集的网页链接');
 const save=el(top,'button','life-btn is-primary',entry?'保存修改':'收进来');save.type='submit';
 const detail=el(form,'details','life-collect-fields');detail.open=!!entry||!!(initial.title||initial.notes||initial.tags);
 el(detail,'summary','','补充标题、标签或摘录（可选）');const fields=el(detail,'div','life-collect-fields-body');
 const titleLabel=el(fields,'label','','标题');const title=el(titleLabel,'input','');title.value=initial.title;title.placeholder='给它一个好找的名字；留空则用网址';title.maxLength=240;
 const tagLabel=el(fields,'label','','标签');const tags=el(tagLabel,'input','');tags.value=initial.tags;tags.placeholder='如：科研 设计 稍后读 · 用空格或逗号分隔';
 const notesLabel=el(fields,'label','','摘录 / 为什么想留下它');const notes=el(notesLabel,'textarea','');notes.rows=4;notes.value=initial.notes;notes.placeholder='可以贴原文片段，或写一句自己的备注。保存的文字都能搜索。';
 const status=el(form,'p','life-status',saved?'已恢复上次草稿':'只贴链接也能保存 · Ctrl / ⌘ + Enter');
 const error=el(form,'div','life-form-error');error.setAttribute('role','alert');
 const duplicate=el(form,'div','life-collect-duplicate');
 const values=()=>({url:url.value,title:title.value,notes:notes.value,tags:tags.value});
 const remember=()=>{plugin.setDraft(key,{...(original?{entry:original}:{}),values:values()});};
 for(const field of [url,title,tags,notes]){field.addEventListener('input',()=>{remember();status.textContent='草稿自动暂存';});field.addEventListener('blur',()=>plugin.saveState().catch(report));}
 url.addEventListener('blur',()=>{duplicate.empty();try{const clean=normalizeCollectionURL(url.value),match=view.collectionRecords?.find(e=>!e.error&&e.url===clean&&e.path!==entry?.path);if(match){el(duplicate,'span','life-status','这个链接已经收集过，仍可再次保存。');btn(duplicate,'查看已有记录',()=>view.readFile(match.path,'collect'),'life-btn is-quiet is-small');}}catch{}});
 if(entry){const actions=el(form,'div','life-compose-actions');btn(actions,'打开本地笔记',()=>view.openFile(entry.path),'life-btn is-quiet is-small');}
 let discardArmed=false;const discard=btn(form,'清空'+(entry?'编辑':'未保存')+'草稿',()=>{if(!discardArmed){discardArmed=true;discard.querySelector('span').textContent='确认清空草稿';return;}const reset=collectionValues(entry);for(const [field,value] of [[url,reset.url],[title,reset.title],[tags,reset.tags],[notes,reset.notes]])field.value=value;plugin.setDraft(key,null);plugin.saveState().catch(report);status.textContent=entry?'已恢复原记录':'草稿已清空';discardArmed=false;discard.querySelector('span').textContent='清空'+(entry?'编辑':'未保存')+'草稿';},'life-btn is-quiet is-small');
 const controls=[url,title,tags,notes,save,discard];const busy=value=>controls.forEach(control=>control.disabled=value);busy(!!view.feedSaving[key]);
 form.addEventListener('submit',async event=>{event.preventDefault();if(view.feedSaving[key])return;remember();view.feedSaving[key]=true;busy(true);error.textContent='';const input=values();
 try{const value={...input,tags:input.tags.split(/[\s,，]+/).filter(Boolean)};const result=entry?await plugin.collections.update(original,value):await plugin.collections.create(value);
 plugin.setDraft(key,null);try{await plugin.saveState();}catch(err){report(err);}view.feedSaving[key]=false;new Notice(entry?'收集内容已更新，首次保存时间不变':'已收入信息收集');await onDone(result);
 }catch(err){view.feedSaving[key]=false;busy(false);error.textContent=err.message+' 草稿仍保留。';}});
 form.addEventListener('keydown',event=>{if((event.ctrlKey||event.metaKey)&&event.key==='Enter'){event.preventDefault();form.requestSubmit();}});
 return form;
}
class CollectionEditModal extends Modal {
 constructor(view,entry){super(view.app);this.view=view;this.entry=entry;}
 onOpen(){this.contentEl.classList.add('life-modal','life-collect-modal');el(this.contentEl,'h2','','编辑收集');el(this.contentEl,'p','life-status','保存于 '+fullTime(this.entry.created)+' · 关闭时保留编辑草稿');collectionForm(this.view,this.contentEl,this.entry,async()=>{this.close();await this.view.refresh();});}
 onClose(){this.view.plugin.saveState().catch(report);this.contentEl.empty();}
}

class JournalCreateModal extends Modal {
 constructor(plugin,kind,date,onDone){super(plugin.app);this.plugin=plugin;this.kind=kind;this.date=date||localDay();this.onDone=onDone;}
 onOpen(){this.contentEl.classList.add('life-modal','life-journal-modal');el(this.contentEl,'h2','','写'+JOURNALS[this.kind].title);const form=el(this.contentEl,'form','life-form');const dl=el(form,'label','','记录日期');const date=el(dl,'input','');date.type='date';date.value=this.date;date.required=true;let title;if(this.kind!=='journal'){const tl=el(form,'label','','标题（可留空）');title=el(tl,'input','');title.placeholder='今天想留下一件什么事？';title.maxLength=120;el(form,'p','life-status','同一天可以按不同标题记多篇；同名记录会直接打开。');}const error=el(form,'div','life-form-error');error.setAttribute('role','alert');const save=el(form,'button','life-btn is-primary','创建并开始写');save.type='submit';form.addEventListener('submit',async e=>{e.preventDefault();if(save.disabled)return;save.disabled=true;try{const file=await this.plugin.journals.create(this.kind,date.value,title?.value||'');this.close();await this.onDone(file);}catch(err){error.textContent=err.message;save.disabled=false;}});setTimeout(()=>(title||date).focus(),30);}
 onClose(){this.contentEl.empty();}
}

const INBOX_DOMAIN={id:'inbox',name:'待安置',label:'INBOX',custom:true,inbox:true,color:'#8a8f86'};
function todayISO(){return localDay();}
// 存进 data.json 的长列表只留前 30 条（总数另存），免得每次保存都写上 MB 的 JSON。
function capList(list){return Array.isArray(list)?list.slice(0,30):list;}
// 同一位置的点围成一团：中心 1 个，往外每圈 6k 个，间距 14px。
function clusterOffset(n){if(!n)return [0,0];let ring=1,left=n-1;while(left>=6*ring){left-=6*ring;ring++;}const a=2*Math.PI*left/(6*ring)+(ring%2?0:Math.PI/(6*ring));return [Math.round(Math.cos(a)*14*ring),Math.round(Math.sin(a)*14*ring)];}
function daysUntil(due){if(!due)return null;const a=new Date(due+'T00:00:00'),b=new Date(todayISO()+'T00:00:00');return Math.round((a-b)/86400000);}
function dueLabel(due){const d=daysUntil(due);if(d===null)return '';if(d<0)return `逾期 ${-d} 天`;if(d===0)return '今天';if(d===1)return '明天';return d<=14?`${d} 天后`:due.slice(5);}
function dueTone(due){const d=daysUntil(due);if(d===null)return '';return d<0?'is-overdue':d<=3?'is-soon':'';}
function isOpen(t){return t.status==='todo'||t.status==='doing'||t.status==='waiting';}
function timeBar(t){
 const days=daysUntil(t.due);
 if(days===null)return {kind:'undated',percent:null,label:'未定',detail:'未填写截止日期，不伪造倒计时。'};
 return {kind:days<0?'overdue':days<=3?'soon':'dated',percent:Math.max(0,Math.min(100,Math.round(days/30*100))),label:days<0?`逾期 ${-days} 天`:days===0?'今天':`剩余 ${days} 天`,detail:`截止 ${t.due} · 未来 30 天视窗，非完成度。`};
}
function calendarEvents(raw){
 const events=[];
 for(const line of String(raw||'').split(/\r?\n/)){
  if(/^\s*-\s*\[x\]/i.test(line)||!/\d{4}-\d{2}-\d{2}/.test(line))continue;
  const dates=[...line.matchAll(/\d{4}-\d{2}-\d{2}/g)].map(m=>m[0]);
  const label=line.replace(/^\s*-\s*/,'').replace(/\[\[|\]\]/g,'').replace(/\s+/g,' ').trim();
  if(label)events.push({dates,label});
 }
 return events;
}

// 点开卡片：完整描述、状态切换、产出目录、打开原文。
class TodoDetailModal extends Modal {
 constructor(view,todo){super(view.app);this.view=view;this.todo=todo;}
 async onOpen(){const t=this.todo,c=this.contentEl;this.modalEl.classList.add('jv-modal-shell');c.classList.add('dr-life','jv-modal');
  const head=el(c,'header','jv-modal-head');el(head,'div','jv-kicker',`${t.category}${t.code?' · '+t.code:''}`);el(head,'h2','jv-modal-title',t.title);
  const meta=el(c,'div','jv-modal-meta');el(meta,'span','jv-pill is-'+t.status,STATUS_LABEL[t.status]);if(t.due)el(meta,'span','jv-pill '+dueTone(t.due),`截止 ${t.due} · ${dueLabel(t.due)}`);
  const cite=btn(meta,'复制引用',async()=>{const file=this.app.vault.getAbstractFileByPath(t.path),link=file&&this.app.metadataCache?.fileToLinktext?this.app.metadataCache.fileToLinktext(file,''):t.path.replace(/\.md$/i,''),text=link===t.title?`[[${link}]]`:`[[${link}|${t.title}]]`;await navigator.clipboard.writeText(text);new Notice('已复制引用：'+text);},'jv-btn is-quiet jv-cite','link');cite.title='复制这张卡片的双链，粘贴到任意笔记即可引用。';
  const dueForm=el(c,'form','jv-due-editor'),dueFieldLabel=el(dueForm,'label','jv-field');el(dueFieldLabel,'span','','截止日期');const dueInput=el(dueFieldLabel,'input','');dueInput.type='date';dueInput.value=t.due||'';dueInput.setAttribute('aria-label','截止日期');const dueActions=el(dueForm,'div','jv-due-actions'),dueSave=el(dueActions,'button','jv-btn is-primary','保存日期');dueSave.type='submit';const dueError=el(dueForm,'div','jv-error');dueError.setAttribute('role','alert');let dueSaving=false;
  const saveDue=async value=>{if(dueSaving)return;dueSaving=true;dueError.textContent='';dueSave.disabled=true;dueClear.disabled=true;try{await this.view.changeTodoDue(t,String(value||''));new Notice(value?`截止日期已改为 ${value}`:'已清除截止日期');this.close();}catch(error){dueError.textContent=error.message;}finally{dueSaving=false;dueSave.disabled=false;dueClear.disabled=false;}};
  const dueClear=btn(dueActions,'清除日期',()=>saveDue(''),'jv-btn is-quiet');dueClear.title='移除这张卡的截止日期。';dueForm.addEventListener('submit',event=>{event.preventDefault();saveDue(dueInput.value);});
  if(!t.due){const picker=el(c,'div','jv-bucket-picker');el(picker,'span','jv-kicker','没有截止日期，放在哪一组');const row=el(picker,'div','jv-seg');for(const bucket of BUCKETS){const b=btn(row,bucket.label,async()=>{if((t.bucket||'')===bucket.id)return;await this.view.changeTodoBucket(t,bucket.id);this.close();},(t.bucket||'')===bucket.id?'is-active':'');b.title=bucket.hint;b.setAttribute('aria-pressed',String((t.bucket||'')===bucket.id));}}
  const labels=this.view.mapMeta?.().labels||[];if(labels.length){const row=el(c,'div','jv-label-picker');el(row,'span','jv-kicker','颜色标签');const chips=el(row,'div','jv-label-chips');const current=labels.some(l=>l.id===t.label)?t.label:'';for(const label of [{id:'',name:'无',color:''},...labels]){const on=current===label.id;const b=btn(chips,label.name,async()=>{if(on)return;await this.view.changeTodoLabel(t,label.id);this.close();},'jv-label-chip'+(on?' is-active':''));b.setAttribute('aria-pressed',String(on));if(label.color)b.style.setProperty('--dot-color',label.color);}}
  this.quadEditor(c,t);
  if(t.summary)el(c,'p','jv-modal-summary',t.summary);
  const body=el(c,'div','jv-modal-body markdown-rendered');if(t.detail){const comp=new Component();comp.load();this.comp=comp;await MarkdownRenderer.render(this.app,t.detail,body,t.path,comp);}else el(body,'p','jv-muted','这张卡片还没有详细描述。');
  const out=el(c,'div','jv-modal-output');el(out,'div','jv-kicker','产出目录');el(out,'code','',t.output);
  const act=el(c,'div','jv-modal-actions');const set=s=>async()=>{try{await this.view.changeTodoStatus(t,s);this.close();}catch(e){report(e);}};
  if(t.status!=='doing'&&isOpen(t))btn(act,'开始',set('doing'),'jv-btn','play');
  if(isOpen(t))btn(act,'完成',set('done'),'jv-btn is-primary','check');else btn(act,'重新打开',set('todo'),'jv-btn','rotate-ccw');
  if(t.status!=='archived')btn(act,'归档',set('archived'),'jv-btn is-quiet','archive');
  btn(act,'打开产出目录',async()=>{try{const p=await this.view.plugin.todos.ensureOutput(t);const f=this.app.vault.getAbstractFileByPath(p);if(f)this.app.workspace.getLeavesOfType('file-explorer')[0]?.view?.revealInFolder?.(f);new Notice('产出目录：'+p);}catch(e){report(e);}},'jv-btn is-quiet','folder-open');
  btn(act,'编辑卡片',()=>{this.close();this.view.openFile(t.path,true).catch(report);},'jv-btn is-quiet','pencil');
  let deleteArmed=false;const remove=btn(act,'删除待办',async()=>{const labels=remove.querySelectorAll('span');if(!deleteArmed){deleteArmed=true;labels[labels.length-1].textContent='确认移到回收站';return;}try{await this.view.deleteTodo(t);this.close();}catch(error){deleteArmed=false;labels[labels.length-1].textContent='删除待办';report(error);}},'jv-btn is-quiet is-danger','trash-2');remove.title='先点一次，再确认移到本库回收站。';
  const form=el(c,'form','jv-form jv-output-form');form.hidden=true;
  const label=el(form,'label','jv-field');el(label,'span','','产出标题');const title=el(label,'input','');title.required=true;title.maxLength=80;title.value=t.title;
  const error=el(form,'div','jv-error');error.setAttribute('role','alert');const save=el(form,'button','jv-btn is-primary','创建并打开');save.type='submit';
  const create=btn(act,'新建产出',()=>{form.hidden=!form.hidden;create.setAttribute('aria-expanded',String(!form.hidden));if(!form.hidden)title.focus();},'jv-btn','file-plus');create.setAttribute('aria-expanded','false');
  form.addEventListener('submit',async e=>{e.preventDefault();if(save.disabled)return;save.disabled=true;error.textContent='';let file;try{file=await this.view.plugin.todos.createOutput(t,{title:title.value});}catch(err){error.textContent=err.message;save.disabled=false;return;}this.close();new Notice('产出已保存到这张卡片的目录');try{await this.view.openFile(file.path,true);}catch(err){report(err);}});
 }
 // 四象限位置：小象限里拖点，或拉两根滑条；松手即保存，弹窗不关。
 quadEditor(c,t){
  const box=el(c,'section','jv-quad-editor');el(box,'span','jv-kicker','四象限位置');const body=el(box,'div','jv-quad-body');
  const mini=el(body,'div','jv-quad-mini');mini.title='拖动圆点：上下是重要性，左右是紧急度';const point=el(mini,'span','jv-quad-point');
  const fields=el(body,'div','jv-quad-fields');let imp=importanceOf(t),urg=Math.round(urgencyOf(t,todayISO())*100);
  const slider=(label,value)=>{const l=el(fields,'label','jv-quad-field');el(l,'span','',label);const range=el(l,'input','');range.type='range';range.min='0';range.max='100';range.step='1';range.value=String(value);const out=el(l,'output','',String(value));return {range,out};};
  const I=slider('重要性',imp),U=slider('紧急度',urg),note=el(fields,'p','jv-quad-note');
  const actions=el(fields,'div','jv-quad-actions'),reset=btn(actions,'紧急度恢复按截止日期',async()=>{if(await save({urgency:''})){urg=Math.round(urgencyOf(t,todayISO())*100);U.range.value=String(urg);paint();}},'jv-btn is-quiet','rotate-ccw');
  btn(actions,'在四象限中查看',()=>{this.close();this.view.navigate('matrix');},'jv-btn is-quiet','crosshair');
  const status=()=>{note.textContent=t.urgency!=null?'紧急度是手动摆的，不随 DDL 变化。':t.due?'紧急度按截止日期自动算。':'没有截止日期，紧急度默认在最左。';reset.hidden=t.urgency==null;};
  const paint=()=>{point.style.left=urg+'%';point.style.bottom=imp+'%';I.out.textContent=String(imp);U.out.textContent=String(urg);};
  const save=async change=>{try{await this.view.changeTodoMatrix(t,change);status();return true;}catch(error){report(error);return false;}};
  I.range.addEventListener('input',()=>{imp=Number(I.range.value);paint();});I.range.addEventListener('change',()=>save({importance:imp}));
  U.range.addEventListener('input',()=>{urg=Number(U.range.value);paint();});U.range.addEventListener('change',()=>save({urgency:urg}));
  let drag=null;const place=event=>{const r=mini.getBoundingClientRect(),w=r.width||1,h=r.height||1;urg=Math.round(Math.max(0,Math.min(1,(event.clientX-r.left)/w))*100);imp=Math.round(Math.max(0,Math.min(1,1-(event.clientY-r.top)/h))*100);I.range.value=String(imp);U.range.value=String(urg);paint();};
  mini.addEventListener('pointerdown',event=>{if(event.button)return;drag={imp,urg};mini.setPointerCapture?.(event.pointerId);place(event);});
  mini.addEventListener('pointermove',event=>{if(drag)place(event);});
  mini.addEventListener('pointerup',async()=>{if(!drag)return;const before=drag;drag=null;const change={};if(imp!==before.imp)change.importance=imp;if(urg!==before.urg)change.urgency=urg;if(Object.keys(change).length)await save(change);});
  mini.addEventListener('pointercancel',()=>{if(!drag)return;({imp,urg}=drag);drag=null;I.range.value=String(imp);U.range.value=String(urg);paint();});
  status();paint();
 }
 onClose(){this.comp?.unload();this.contentEl.empty();}
}

class TodoCreateModal extends Modal {
 constructor(view,preset={}){super(view.app);this.view=view;this.preset=preset;}
 onOpen(){const c=this.contentEl;this.modalEl.classList.add('jv-modal-shell');c.classList.add('dr-life','jv-modal');el(c,'div','jv-kicker','新的一件事');el(c,'h2','jv-modal-title','新建待办');
  const form=el(c,'form','jv-form');const field=(label,tag='input')=>{const l=el(form,'label','jv-field');el(l,'span','',label);return el(l,tag,'');};
  const title=field('标题（短，一眼看懂）');title.required=true;title.maxLength=80;title.value=this.preset.title||'';
  const summary=field('简述（一句话，卡片上显示）');summary.maxLength=120;
  const cat=field('分类','select');const cats=this.view.plugin.todos.categories(this.view.todos||[]);for(const k of cats){const o=el(cat,'option','',k);o.value=k;}if(this.preset.category)cat.value=this.preset.category;
  const due=field('截止日期（可空）');due.type='date';
  const detail=field('完整描述（点开卡片才显示）','textarea');detail.rows=5;
  const err=el(form,'div','jv-error');err.setAttribute('role','alert');const submit=el(form,'button','jv-btn is-primary','创建卡片');submit.type='submit';
  form.addEventListener('submit',async e=>{e.preventDefault();if(submit.disabled)return;submit.disabled=true;err.textContent='';try{const file=await this.view.plugin.todos.create({title:title.value,category:cat.value,summary:summary.value,due:due.value,detail:detail.value});new Notice('已建卡：'+cat.value);await this.preset.onCreated?.(file);this.close();await this.view.refresh();}catch(x){submit.disabled=false;err.textContent=x.message;}});
  setTimeout(()=>title.focus(),30);}
 onClose(){this.contentEl.empty();}
}

class ImagePreviewModal extends Modal {
 constructor(view,file,items){super(view.app);this.view=view;this.items=items?.length?items:[file];this.index=Math.max(0,this.items.findIndex(item=>item.path===file.path));this.busy=false;this.noteDirty=false;}
 get file(){return this.items[this.index];}
 onOpen(){
  this.modalEl.classList.add('life-image-preview-dialog');this.contentEl.classList.add('life-modal','life-image-preview-modal');
  this.keyHandler=event=>{const tag=event.target?.tagName;if(tag==='INPUT'||tag==='TEXTAREA')return;if(event.metaKey&&event.key==='Backspace'){event.preventDefault();return this.deleteCurrent();}if(event.key==='ArrowLeft'){event.preventDefault();return this.navigate(-1);}if(event.key==='ArrowRight'){event.preventDefault();return this.navigate(1);}};
  this.contentEl.ownerDocument?.addEventListener?.('keydown',this.keyHandler);this.render();
 }
 onClose(){this.contentEl.ownerDocument?.removeEventListener?.('keydown',this.keyHandler);if(this.noteDirty)this.saveCurrentNote().catch(report);this.contentEl.empty();}
 render(){
  const file=this.file,c=this.contentEl;c.empty();const head=el(c,'header','life-image-preview-head');const title=el(head,'div','');el(title,'div','life-image-preview-kicker','图片核对');el(title,'h2','',file.name);el(title,'p','life-status',`${this.index+1} / ${this.items.length} · ${file.path}`);btn(head,'关闭',()=>this.close(),'life-btn is-quiet is-small','x');
  const layout=el(c,'div','life-image-preview-layout'),stage=el(layout,'figure','life-image-preview-stage'),source=this.view.app.vault.getAbstractFileByPath(file.path);
  if(source){const img=el(stage,'img','');img.src=this.view.app.vault.getResourcePath(source);img.alt=file.name;img.addEventListener('error',()=>{img.remove();el(stage,'p','life-status','图片暂时无法预览。');});}else el(stage,'p','life-status','文件暂不可用。');
  const side=el(layout,'aside','life-image-preview-side');el(side,'p','life-image-preview-hint','左右键切换；⌘ Backspace 移到本库回收站。');
  const nav=el(side,'div','life-image-preview-nav');const previous=btn(nav,'上一张',()=>this.navigate(-1),'life-btn is-quiet is-small','chevron-left');const next=btn(nav,'下一张',()=>this.navigate(1),'life-btn is-quiet is-small','chevron-right');previous.disabled=this.index===0;next.disabled=this.index===this.items.length-1;
  const form=el(side,'form','life-image-preview-form');const noteLabel=el(form,'label','life-field');el(noteLabel,'span','','备注');const note=el(noteLabel,'textarea','');note.rows=6;note.placeholder='写下这张图片是什么、是否保留、来自哪里……';note.value=this.view.imageNote(file.path);this.noteInput=note;note.addEventListener('input',()=>{this.noteDirty=true;this.status.textContent='备注尚未保存';});
  this.status=el(form,'p','life-status','备注保存在插件设置，不改动图片文件。');const formActions=el(form,'div','life-image-preview-actions');const save=el(formActions,'button','life-btn is-primary','保存备注');save.type='submit';form.addEventListener('submit',async event=>{event.preventDefault();if(this.busy)return;this.busy=true;save.disabled=true;try{await this.view.saveImageNote(file.path,note.value);this.noteDirty=false;this.status.textContent='备注已保存';}catch(error){this.status.textContent=error.message;report(error);}finally{this.busy=false;save.disabled=false;}});
  const rename=el(side,'form','life-image-rename-form'),renameLabel=el(rename,'label','life-field');el(renameLabel,'span','','重命名');const name=el(renameLabel,'input','');name.value=file.name;name.maxLength=240;name.setAttribute('aria-label','图片文件名');const renameError=el(rename,'p','life-form-error');renameError.setAttribute('role','alert');const renameButton=el(rename,'button','life-btn is-quiet','重命名');renameButton.type='submit';rename.addEventListener('submit',async event=>{event.preventDefault();if(this.busy)return;this.busy=true;renameButton.disabled=true;renameError.textContent='';try{await this.view.renameImage(file,name.value);this.render();}catch(error){renameError.textContent=error.message;}finally{this.busy=false;renameButton.disabled=false;}});
  const remove=btn(side,'移到本库回收站',()=>this.deleteCurrent(),'life-btn is-danger','trash-2');remove.title='不会永久删除，可在 .trash 中恢复';
 }
 async saveCurrentNote(){if(!this.noteDirty||!this.noteInput)return;await this.view.saveImageNote(this.file.path,this.noteInput.value);this.noteDirty=false;}
 async navigate(delta){if(this.busy)return;await this.saveCurrentNote();const index=this.index+delta;if(index<0||index>=this.items.length)return;this.index=index;this.render();}
 async deleteCurrent(){
  if(this.busy)return;this.busy=true;try{await this.saveCurrentNote();const removed=this.file;await this.view.trashImage(removed);this.items=this.items.filter(item=>item.path!==removed.path);if(!this.items.length){this.close();this.view.scheduleRefresh?.();return;}this.index=Math.min(this.index,this.items.length-1);this.render();this.view.scheduleRefresh?.();}catch(error){report(error);}finally{this.busy=false;}
 }
}


class LifeView extends ItemView {
 constructor(leaf,plugin){super(leaf);this.plugin=plugin;this.route='home';this.query='';this.taskFilter='open';this.todoDomain='all';this.limit=40;this.previewPath=null;this.generation=0;this.busy=false;this.captureDraft="";this.feedSaving={};this.historyOpen={};this.feedGeneration=0;this.todoQuery="";this.journalShowEmpty=false;this.journalLimit=12;this.dayDate=localDay();this.imageFilter='album';this.imageLimit=40;}
 getViewType(){return VIEW;}
 getDisplayText(){return 'Dr.Shi · Life';}
 getIcon(){return 'compass';}
 async onOpen(){this.contentEl.classList.add('dr-life');this.contentEl.empty();this.contentEl.setAttribute('aria-label','Dr.Shi 人生管理系统');this.registerDomEvent(this.contentEl,'focusout',()=>{if(this.pendingRefresh)this.scheduleRefresh();});for(const type of ['pointerdown','wheel','dragstart','keydown'])this.registerDomEvent(this.contentEl,type,()=>{this.lastInteraction=Date.now();},{passive:true});const ignoreTodoEvent=f=>{if(f?.path===this.ignoredTodoModifyPath){this.ignoredTodoModifyPath=null;clearTimeout(this.todoModifyIgnoreTimer);return true;}return false;};const todoRoute=()=>['todo','timeline','matrix'].includes(this.route),inTodo=p=>typeof p==='string'&&(p.startsWith('待办/')||p.startsWith('SnC/待办/'));this.registerEvent(this.app.vault.on('modify',f=>{if(ignoreTodoEvent(f))return;if(todoRoute()){if(inTodo(f?.path))this.scheduleRefresh();return;}if(this.route==='album'||f.path.startsWith('待办/')||f.path===this.previewPath||f.path==='Now.md'||f.path.startsWith('0-Inbox/随手记/')||f.path.startsWith('0-Inbox/信息收集/')||f.path.startsWith('4-Resources/箴言/')||f.path.startsWith('日志/')||f.path.startsWith('2-Areas/学业/读博日记/')||f.path.startsWith('2-Areas/生活系统/恋爱日记/')||(!!this.plugin.private?.legacyPhdPath&&f.path===this.plugin.private.legacyPhdPath))this.scheduleRefresh();}));for(const event of ['create','delete','rename'])this.registerEvent(this.app.vault.on(event,(f,oldPath)=>{if(ignoreTodoEvent(f))return;if(todoRoute()&&!inTodo(f?.path)&&!inTodo(oldPath))return;this.scheduleRefresh();}));await this.refresh();}
 async onClose(){this.generation++;clearTimeout(this.refreshTimer);if(this.renderComponent)this.renderComponent.unload();this.contentEl.empty();this.contentEl.classList.remove("dr-life","is-jarvis");}
 // 手动刷新：图标至少转 0.6 秒，完成后显示「已刷新」1.2 秒；状态跨重绘保留。
 async manualRefresh(){
  if(this.refreshState==='spinning')return;const paint=()=>{const b=this.contentEl.querySelector('.life-refresh-btn');if(!b)return;b.classList.toggle('is-spinning',this.refreshState==='spinning');b.classList.toggle('is-done',this.refreshState==='done');b.setAttribute('aria-busy',String(this.refreshState==='spinning'));const label=[...b.querySelectorAll('span')].pop();if(label)label.textContent=this.refreshState==='done'?'已刷新':'刷新';};
  this.refreshState='spinning';paint();const started=Date.now();try{await this.refresh();}finally{const wait=Math.max(0,600-(Date.now()-started));await new Promise(r=>setTimeout(r,wait));this.refreshState='done';paint();clearTimeout(this.refreshDoneTimer);this.refreshDoneTimer=setTimeout(()=>{this.refreshState=null;paint();},1200);}
 }
 scheduleRefresh(){if(this.route==='album'&&this.plugin.imageOrganizing){this.updateImageOrganizationStatus();return;}if(this.todoMutating){this.pendingRefresh=true;return;}clearTimeout(this.refreshTimer);this.refreshTimer=setTimeout(()=>{if(this.draggedTodo||this.todoMoving){this.pendingRefresh=true;return;}const active=this.contentEl.ownerDocument.activeElement;if(this.contentEl.contains(active)&&['INPUT','TEXTAREA'].includes(active.tagName)){this.pendingRefresh=true;return;}this.pendingRefresh=false;this.refresh().catch(report);},350);}
 async refresh(){const g=++this.generation;if(!this.snapshot){this.contentEl.classList.add('is-jarvis');this.contentEl.empty();const loading=el(this.contentEl,'div','jv-loading');loading.setAttribute('role','status');el(loading,'p','jv-muted','正在读取待办…');for(let i=0;i<3;i++)el(loading,'div','jv-skeleton').setAttribute('aria-hidden','true');}try{const [snap,todos,notes]=await Promise.all([this.plugin.data.snapshot(),this.plugin.todos.list(),this.plugin.todos.loadNotes?.().catch(()=>null)]);if(g!==this.generation)return;this.snapshot=snap;this.todos=todos;this.todoNotes=notes===undefined?[]:notes;this.applyCustomDomains();this.render();}catch(e){if(g!==this.generation)return;this.contentEl.empty();el(this.contentEl,'p','life-error',e.message);btn(this.contentEl,'重新加载',()=>this.refresh());}}
 navigate(route){if(route==='cloud'){this.openBluxBoard().catch(report);return;}this.route=route;this.query='';this.limit=40;this.journalLimit=12;this.imageLimit=40;this.previewPath=null;this.render();}
 async openFile(path,editing=false){const file=this.app.vault.getAbstractFileByPath(path);if(!file||!('extension' in file))throw new Error(`没有找到笔记：${path}`);await this.app.workspace.getLeaf('tab').openFile(file,editing?{state:{mode:'source'}}:undefined);}
 async readFile(path,back=this.route){this.previewPath=path;this.previousRoute=back;this.route='reader';this.render();}
 async daily(){if(!this.plugin.runCommand('daily-notes'))throw new Error('请在核心插件中启用日记。');}
 async calendar(){const leaf=this.app.workspace.getLeavesOfType('calendar')[0];if(leaf){await this.app.workspace.revealLeaf(leaf);return;}if(!this.plugin.runCommand('calendar:show-calendar-view'))await this.openFile('Calendar.md');}
 async create(kind){new CreateNoteModal(this.plugin,kind,async f=>{await this.refresh();await this.openFile(f.path,kind==='blux');}).open();}
 render(){if(!this.snapshot)return;this.disconnectMapObservers();this.contentEl.classList.toggle('is-jarvis',['home','todo','timeline','matrix'].includes(this.route));this.feedGeneration++;if(this.renderComponent)this.renderComponent.unload();this.renderComponent=new Component();this.renderComponent.load();this.contentEl.empty();const shell=el(this.contentEl,'div','life-shell');this.sidebar(el(shell,'aside','life-sidebar'));const main=el(shell,'main','life-main');const top=el(main,'header','life-topbar');el(top,'div','life-breadcrumb',`Dr.Shi　/　${this.route==='reader'?'阅读':this.route==='day'?'当天记录':NAV.find(n=>n[0]===this.route)?.[1]||'首页'}`);const actions=el(top,'div','life-top-actions');btn(actions,'日历',()=>this.calendar(),'life-btn is-quiet is-small','calendar-days');const refreshBtn=btn(actions,this.refreshState==='done'?'已刷新':'刷新',()=>this.manualRefresh(),'life-btn is-quiet is-small life-refresh-btn'+(this.refreshState==='spinning'?' is-spinning':this.refreshState==='done'?' is-done':''),'refresh-cw');refreshBtn.setAttribute('aria-busy',String(this.refreshState==='spinning'));const body=el(main,'div','life-body');this.body=body;
 if(this.route==='home')this.home(body);else if(this.route==='todo')this.todo(body);else if(this.route==='timeline')this.timeline(body);else if(this.route==='matrix')this.matrix(body);else if(this.route==='collect')this.collectionFeed(body);else if(FEEDS[this.route])this.feed(body,this.route);else if(JOURNALS[this.route])this.journalFeed(body,this.route);else if(this.route==='day')this.dayOverview(body);else if(this.route==='now')this.now(body);else if(this.route==='projects')this.projects(body);else if(this.route==='rotation')this.rotation(body);else if(this.route==='album')this.album(body);else if(this.route==='system')this.system(body);else if(this.route==='reader')this.reader(body);else this.collection(body,this.route);
 const status=el(main,'div','life-status life-footer','本地笔记 · 实时连接');status.setAttribute('role','status');status.setAttribute('aria-live','polite');this.statusEl=status;
 }
 sidebar(side){const brand=el(side,'div','life-brand');icon(el(brand,'div','life-logo'),'compass');const word=el(brand,'div','');el(word,'div','life-brand-name','Dr.Shi');el(word,'div','life-brand-sub','LIFE, IN PROGRESS');const nav=el(side,'nav','life-nav');nav.setAttribute('aria-label','主导航');for(const [key,label,symbol] of NAV){if(key==='home')el(nav,'div','life-nav-label','日常');if(key==='journal')el(nav,'div','life-nav-label','记录与表达');if(key==='projects')el(nav,'div','life-nav-label','推进中的事');if(key==='album')el(nav,'div','life-nav-label','工作空间');const item=btn(nav,label,()=>this.navigate(key),'life-nav-item'+(this.route===key?' is-active':''),symbol);if(this.route===key)item.setAttribute('aria-current','page');if(key==='todo')el(item,'span','life-nav-count',(this.todos||[]).filter(t=>['todo','doing','waiting'].includes(t.status)).length);}
 const foot=el(side,'div','life-sidebar-footer');btn(foot,'Agent 协作',()=>this.openFile('Agent/Agent入口.md'),'life-nav-item','sparkles');el(foot,'p','','在生活中发现问题，\n在行动中找到答案。');}
 heading(body,title,sub){const h=el(body,'div','life-page-heading');el(h,'h1','',title);if(sub)el(h,'p','',sub);return h;}
 section(body,title,action,label='查看全部'){const h=el(body,'div','life-section-heading');el(h,'h2','',title);if(action)btn(h,label,action,'life-link-btn','arrow-up-right');return h;}
 panel(parent,title,action,label='查看全部'){const p=el(parent,'section','life-panel');const h=el(p,'div','life-panel-header');el(h,'h2','',title);if(action)btn(h,label,action,'life-link-btn','arrow-up-right');return el(p,'div','life-panel-body');}
 // ===== 首页 =====
 home(body){const todos=this.todos||[],open=todos.filter(isOpen),d=new Date();
  const hud=el(body,'section','jv-hud');const ring=el(hud,'div','jv-reactor');const core=el(ring,'div','jv-core');el(core,'div','jv-core-num',String(open.length));el(core,'div','jv-core-label','未完成待办');
  const intro=el(hud,'div','jv-intro');el(intro,'div','jv-kicker','LIFE, IN PROGRESS');const hour=d.getHours();el(intro,'h1','jv-greet',(hour<6?'夜深了':hour<12?'早上好':hour<18?'下午好':'晚上好')+(this.plugin.private?.displayName?'，'+this.plugin.private.displayName+'。':'。'));
  const overdue=open.filter(t=>daysUntil(t.due)!==null&&daysUntil(t.due)<0),soon=open.filter(t=>{const x=daysUntil(t.due);return x!==null&&x>=0&&x<=7;}),doing=open.filter(t=>t.status==='doing'),waiting=open.filter(t=>t.status==='waiting');
  el(intro,'p','jv-brief',`${overdue.length?`有 ${overdue.length} 项已逾期，`:'没有逾期项，'}未来 7 天到期 ${soon.length} 项，进行中 ${doing.length} 项，待裁决 ${waiting.length} 项。`);
  const act=el(intro,'div','jv-actions');btn(act,'新建待办',()=>new TodoCreateModal(this).open(),'jv-btn is-primary','plus');btn(act,'待办看板',()=>this.navigate('todo'),'jv-btn','layout-grid');btn(act,'时间轴',()=>this.navigate('timeline'),'jv-btn','calendar-range');btn(act,'随手记',()=>this.navigate('scratch'),'jv-btn is-quiet','notebook-pen');btn(act,'写日记',()=>this.daily(),'jv-btn is-quiet','pen-line');btn(act,'Now',()=>this.navigate('now'),'jv-btn is-quiet','compass');
  const clock=el(hud,'div','jv-clock');el(clock,'div','jv-clock-time',d.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'}));el(clock,'div','jv-clock-date',d.toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'long'}));
  const sys=el(body,'section','jv-systems');for(const dm of this.allDomains()){const all=todos.filter(t=>t.domain===dm.id),op=all.filter(isOpen),done=all.filter(t=>t.status==='done').length;const card=btn(sys,'',()=>{this.todoDomain=dm.id;this.taskFilter='open';this.navigate('todo');},'jv-sys');el(card,'div','jv-kicker',dm.label);el(card,'div','jv-sys-name',dm.name);el(card,'div','jv-sys-num',String(op.length));const bar=el(card,'div','jv-bar');const fill=el(bar,'span','');fill.style.width=(all.length?Math.round(done/all.length*100):0)+'%';el(card,'div','jv-sys-note',`完成 ${done}/${all.length}`+(op.some(t=>daysUntil(t.due)!==null&&daysUntil(t.due)<0)?' · 有逾期':''));}
  const grid=el(body,'div','jv-grid');const q=this.jvPanel(grid,'当前关注','先处理这些',()=>{this.todoDomain='all';this.taskFilter='open';this.todoQuery='';this.navigate('todo');});const queue=[...new Set([...overdue,...doing,...soon,...open.filter(t=>t.priority==='high'),...waiting])].slice(0,8);this.todoCards(q,queue,'当前没有紧急项。');
  const side=el(grid,'div','jv-col');const tl=this.jvPanel(side,'时间轴','接下来 30 天',()=>this.navigate('timeline'));const upcoming=open.filter(t=>{const x=daysUntil(t.due);return x!==null&&x>=0&&x<=30;}).sort((a,b)=>a.due.localeCompare(b.due));if(!upcoming.length)el(tl,'p','jv-muted','30 天内没有带截止日的待办。');for(const t of upcoming.slice(0,10)){const row=btn(tl,'',()=>new TodoDetailModal(this,t).open(),'jv-tl-row '+dueTone(t.due));el(row,'span','jv-tl-date',t.due.slice(5));el(row,'span','jv-tl-title',t.title);el(row,'span','jv-tl-left',dueLabel(t.due));}
  const note=this.jvPanel(side,'记录','随手记');this.feedComposer(note,'scratch',true);
  const links=el(body,'div','jv-links');for(const kind of ['journal','phd','blog','reading','experience','handbook']){const cfg=COLLECTIONS[kind]||JOURNALS[kind];const card=btn(links,'',()=>this.navigate(kind),'jv-link');icon(card,cfg.icon);el(card,'span','',cfg.title);const n=this.snapshot.collections[kind]?.length;if(n!==undefined)el(card,'em','',String(n));}}
 jvPanel(parent,kicker,title,action){const p=el(parent,'section','jv-panel');const h=el(p,'header','jv-panel-head');el(h,'span','jv-kicker',kicker);el(h,'h2','',title);if(action)btn(h,'全部',action,'jv-link-btn','arrow-up-right');return el(p,'div','jv-panel-body');}
 // 卡片：标题 + 有限简述；点开看全文
 todoCards(parent,todos,empty='这里没有卡片。'){if(!todos.length){el(parent,'p','jv-muted',empty);return;}const wrap=el(parent,'div','jv-cards');for(const t of todos)this.todoCard(wrap,t);}
 todoCard(parent,t,compact=false){const card=el(parent,'article','jv-card '+(compact?'is-mindmap ':'')+'is-'+t.status+' '+dueTone(t.due));card.tabIndex=-1;card.setAttribute('aria-label',t.title);card.dataset.todoPath=t.path;const open=()=>new TodoDetailModal(this,t).open();card.addEventListener('click',e=>{if(!this.draggedTodo&&!e.target.closest('button'))open();});card.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target===card)open();});
  if(compact){card.dataset.kind='task';const row=el(card,'div','jv-card-row'),heading=el(row,'h3','jv-card-title');btn(heading,t.title,open,'jv-card-open');if(t.due)el(row,'span','jv-card-due',dueLabel(t.due));btn(row,'',open,'jv-card-detail','panel-right-open').setAttribute('aria-label','打开详情：'+t.title);if(isOpen(t)){const done=btn(row,'',async()=>{done.disabled=true;try{await this.changeTodoStatus(t,'done');}catch(e){done.disabled=false;report(e);}},'jv-check','check');done.setAttribute('aria-label','完成：'+t.title);done.title='标为完成';}this.mapNoteChildren(card,row,'task',t.path,'jv-node-children');return card;}
  const top=el(card,'div','jv-card-top');el(top,'span','jv-card-cat',t.category.split('/').pop());if(t.due)el(top,'span','jv-card-due',dueLabel(t.due));
  const heading=el(card,'h3','jv-card-title');btn(heading,t.title,open,'jv-card-open');if(t.summary){const summary=plainTitle(String(t.summary)).replace(/\s+/g,' ').trim();el(card,'p','jv-card-sum',summary.length>120?summary.slice(0,119)+'…':summary);}
  const timing=timeBar(t),time=el(card,'div','jv-card-time '+timing.kind);const timeHead=el(time,'div','jv-card-time-head');el(timeHead,'span','jv-card-time-label',timing.label);el(timeHead,'span','jv-card-time-detail',timing.detail);const track=el(time,'div','jv-time-track');track.setAttribute('role','progressbar');track.setAttribute('aria-label',t.title+'：'+timing.label);if(timing.percent===null){track.classList.add('is-undated');track.setAttribute('aria-valuetext','未定');}else{track.setAttribute('aria-valuemin','0');track.setAttribute('aria-valuemax','100');track.setAttribute('aria-valuenow',String(timing.percent));const fill=el(track,'span','');fill.style.width=timing.percent+'%';}
  const foot=el(card,'div','jv-card-foot');el(foot,'span','jv-pill is-'+t.status,STATUS_LABEL[t.status]);if(t.code)el(foot,'span','jv-card-code',t.code);
  if(isOpen(t)){const done=btn(foot,'',async()=>{done.disabled=true;try{await this.changeTodoStatus(t,'done');}catch(e){done.disabled=false;report(e);}},'jv-check','check');done.setAttribute('aria-label','完成：'+t.title);done.title='标为完成';}return card;}
 // ===== 待办看板与时间轴 =====
 async openBluxBoard(){
  if(!this.app.internalPlugins?.getEnabledPluginById?.('webviewer'))throw new Error('请先在 Obsidian「设置 → 核心插件」启用「网页浏览器」，再打开 Blux 云看板。');
  const url=this.plugin.private?.bluxBoardUrl;if(!url)throw new Error('还没设置 Blux 云看板地址：在插件目录的 private.json 里填 bluxBoardUrl。');
  const existing=this.app.workspace.getLeavesOfType('webviewer').find(leaf=>leaf.view?.getState?.().url===url);
  const leaf=existing||this.app.workspace.getLeaf('tab');
  if(!existing)await leaf.setViewState({type:'webviewer',active:true,state:{url,title:'Blux 云看板',navigate:true}});
  await this.app.workspace.revealLeaf(leaf);
 }
 filteredTodos(){const q=this.todoQuery.trim().toLowerCase();return (this.todos||[]).filter(t=>(this.todoDomain==='all'||t.domain===this.todoDomain)&&(this.taskFilter==='open'?isOpen(t):t.status===this.taskFilter)&&(!q||[t.title,t.summary,t.detail,t.category,t.code].join(' ').toLowerCase().includes(q)));}
 captureTodoPosition(todo){
  const cols=this.contentEl.querySelector('.jv-columns'),main=this.contentEl.querySelector('.life-main');const cards=cols?[...cols.querySelectorAll('.jv-card')]:[];const index=cards.findIndex(card=>card.dataset.todoPath===todo.path);const next=cards[index+1]||cards[index-1];
  if(!cols&&!main)return null;
  const cardScrolls=cols?[...cols.querySelectorAll('.jv-column')].map(column=>({category:column.dataset.category,top:column.querySelector('.jv-cards')?.scrollTop||0})):[];
  return {boardLeft:cols?.scrollLeft||0,boardTop:cols?.scrollTop||0,mainTop:main?.scrollTop||0,cardScrolls,focusPath:next?.dataset.todoPath||null};
 }
 restoreTodoPosition(position){
  if(!position)return;const cols=this.contentEl.querySelector('.jv-columns'),main=this.contentEl.querySelector('.life-main');if(main)main.scrollTop=position.mainTop;if(!cols)return;cols.scrollLeft=position.boardLeft;cols.scrollTop=position.boardTop;
  for(const saved of position.cardScrolls||[]){const column=[...cols.querySelectorAll('.jv-column')].find(node=>node.dataset.category===saved.category);const cards=column?.querySelector('.jv-cards');if(cards)cards.scrollTop=saved.top;}
  const target=[...cols.querySelectorAll('.jv-card')].find(card=>card.dataset.todoPath===position.focusPath);(target?.querySelector('.jv-card-open')||cols).focus?.({preventScroll:true});
 }
 async changeTodoStatus(todo,status){
  const position=this.captureTodoPosition(todo);this.todoMutating=true;this.ignoredTodoModifyPath=todo.path;clearTimeout(this.todoModifyIgnoreTimer);this.pendingRefresh=false;clearTimeout(this.refreshTimer);
  try{await this.plugin.todos.setStatus(todo,status);todo.status=status;new Notice(`已标为「${STATUS_LABEL[status]}」`);this.removeTodoFromView(todo);this.restoreTodoPosition(position);}
  finally{this.todoMutating=false;this.pendingRefresh=false;this.todoModifyIgnoreTimer=setTimeout(()=>{if(this.ignoredTodoModifyPath===todo.path)this.ignoredTodoModifyPath=null;},1500);this.todoModifyIgnoreTimer?.unref?.();}
 }
 async changeTodoDue(todo,due){
  const position=this.captureTodoPosition(todo);this.todoMutating=true;this.ignoredTodoModifyPath=todo.path;clearTimeout(this.todoModifyIgnoreTimer);this.pendingRefresh=false;clearTimeout(this.refreshTimer);
  try{await this.plugin.todos.setDue(todo,due);todo.due=String(due||'');await this.refresh();this.restoreTodoPosition(position);}
  finally{this.todoMutating=false;this.pendingRefresh=false;this.todoModifyIgnoreTimer=setTimeout(()=>{if(this.ignoredTodoModifyPath===todo.path)this.ignoredTodoModifyPath=null;},1500);this.todoModifyIgnoreTimer?.unref?.();}
 }
 async changeTodoField(todo,write,apply){
  const position=this.captureTodoPosition(todo);this.todoMutating=true;this.ignoredTodoModifyPath=todo.path;clearTimeout(this.todoModifyIgnoreTimer);this.pendingRefresh=false;clearTimeout(this.refreshTimer);
  // 只改了这张卡的 frontmatter，内存里已同步，直接重画，不再重新扫整个库。
  try{await write();apply();this.render();this.restoreTodoPosition(position);}
  finally{this.todoMutating=false;this.pendingRefresh=false;this.todoModifyIgnoreTimer=setTimeout(()=>{if(this.ignoredTodoModifyPath===todo.path)this.ignoredTodoModifyPath=null;},1500);this.todoModifyIgnoreTimer?.unref?.();}
 }
 async changeTodoBucket(todo,bucket){await this.changeTodoField(todo,()=>this.plugin.todos.setBucket(todo,bucket),()=>{todo.bucket=bucket;});new Notice(`已放进「${BUCKETS.find(b=>b.id===bucket)?.label||'待分类'}」`);}
 async changeTodoMatrix(todo,{importance,urgency}){const clean=v=>v===undefined||v===''?v:Math.max(0,Math.min(100,Math.round(v)));const values={importance:clean(importance),urgency:clean(urgency)};await this.changeTodoField(todo,()=>this.plugin.todos.setMatrix(todo,values),()=>{if(values.importance!==undefined)todo.importance=values.importance;if(values.urgency!==undefined)todo.urgency=values.urgency===''?null:values.urgency;});}
 async changeTodoLabel(todo,label){await this.changeTodoField(todo,()=>this.plugin.todos.setLabel(todo,label),()=>{todo.label=label;});}
 async changeTodoImportance(todo,importance){const value=Math.max(0,Math.min(100,Math.round(importance)));await this.changeTodoField(todo,()=>this.plugin.todos.setImportance(todo,value),()=>{todo.importance=value;});}
 async deleteTodo(todo){
  const position=this.captureTodoPosition(todo);this.todoMutating=true;this.ignoredTodoModifyPath=todo.path;clearTimeout(this.todoModifyIgnoreTimer);this.pendingRefresh=false;clearTimeout(this.refreshTimer);
  try{await this.plugin.todos.delete(todo);const index=(this.todos||[]).indexOf(todo);if(index>=0)this.todos.splice(index,1);new Notice('待办已移到本库回收站');this.removeTodoFromView(todo);this.restoreTodoPosition(position);}
  finally{this.todoMutating=false;this.pendingRefresh=false;this.todoModifyIgnoreTimer=setTimeout(()=>{if(this.ignoredTodoModifyPath===todo.path)this.ignoredTodoModifyPath=null;},1500);this.todoModifyIgnoreTimer?.unref?.();}
 }
 removeTodoFromView(todo){
  if(this.route==='todo'){
   const canvas=this.contentEl.querySelector('.jv-task-tree.is-canvas');if(canvas){if(this.todoSel?.key===todo.path)this.todoSel=null;this.render();return;}
   const card=[...this.contentEl.querySelectorAll('.jv-card')].find(node=>node.dataset.todoPath===todo.path);if(!card)return;
   const column=card.closest('.jv-column'),domain=card.closest('.jv-mind-domain');card.remove();
   if(column){const remaining=column.querySelectorAll('.jv-card').length;if(!remaining)column.remove();else{const badge=column.querySelector('.jv-col-count');if(badge)badge.textContent=String(remaining);const fold=column.querySelector('.jv-col-toggle');if(fold)fold.dataset.count=String(remaining);}}
   if(domain){const remaining=domain.querySelectorAll('.jv-card').length;if(!remaining)domain.remove();else{const badge=domain.querySelector('.jv-mind-domain-count');if(badge)badge.textContent=String(remaining);const fold=domain.querySelector('.jv-map-fold');if(fold)fold.dataset.count=String(remaining);}}
   const rootCount=this.contentEl.querySelector('.jv-tree-count');if(rootCount)rootCount.textContent=`${this.filteredTodos().length} 项`;
   const board=this.contentEl.querySelector('.jv-board'),status=board?.querySelector('.jv-muted'),count=this.filteredTodos().length;if(status)status.textContent=count?`${count} 张卡片`:'没有符合条件的待办。';return;
  }
  if(this.route==='timeline'){
   const item=[...this.contentEl.querySelectorAll('.life-timeline-event')].find(node=>node.dataset.todoPath===todo.path);if(!item)return;
   const events=item.parentElement;item.closest?.('.life-bucket-item')?.remove();item.remove();if(events&&!events.querySelector('.life-timeline-event')&&events.parentElement?.classList.contains('life-timeline-day'))events.parentElement.remove();
   for(const month of this.contentEl.querySelectorAll('.life-timeline-month'))if(!month.querySelector('.life-timeline-event'))month.remove();
   for(const group of this.contentEl.querySelectorAll('.life-bucket')){const count=group.querySelector('.life-bucket-count');if(count)count.textContent=String(group.querySelectorAll('.life-timeline-event').length);}
   const target=this.contentEl.querySelector('.life-timeline'),status=target?.querySelector('.life-status'),list=this.filteredTodos(),dated=list.filter(entry=>entry.due).length;if(status)status.textContent=`${dated} 项有截止日期 · ${list.length-dated} 项未设日期`;
  }
 }
 todoFilters(body,draw){
  const bar=el(body,'div','jv-filters'),seg=el(bar,'div','jv-seg');
  for(const [k,l] of [['all','全部领域'],...this.allDomains().map(d=>[d.id,d.name])])btn(seg,l,()=>{this.todoDomain=k;this.render();},this.todoDomain===k?'is-active':'');
  const seg2=el(bar,'div','jv-seg');for(const [k,l] of [['open','未完成'],['doing','进行中'],['waiting','待裁决'],['done','已完成'],['archived','归档']])btn(seg2,l,()=>{this.taskFilter=k;this.render();},this.taskFilter===k?'is-active':'');
  const search=el(bar,'input','jv-search');search.type='search';search.placeholder='搜索待办…';search.setAttribute('aria-label','搜索待办标题、描述与分类');search.value=this.todoQuery;
  search.addEventListener('input',()=>{this.todoQuery=search.value;draw();});
 }
 todoViewSwitch(parent,current){const views=el(parent,'div','jv-seg');for(const [key,label,symbol] of [['todo','看板','layout-grid'],['timeline','时间轴','calendar-range'],['matrix','四象限','crosshair']])btn(views,label,()=>this.navigate(key),current===key?'is-active':'',symbol);}
 todoPlan(parent){
  const panel=el(parent,'section','jv-plan-strip');const head=el(panel,'div','jv-plan-head');el(head,'div','jv-kicker','日历 · 安排依据');el(head,'span','jv-plan-note','截止条以未来 30 天为视窗；无日期显示未定');const cells=el(panel,'div','jv-plan-cells');const loading=el(cells,'div','jv-plan-cell');el(loading,'strong','','正在读取 Calendar.md');el(loading,'span','','只读取未勾选的日期锚点和近期截止日。');
  const file=this.app.vault.getAbstractFileByPath?.('Calendar.md');if(!file||!this.app.vault.cachedRead){loading.empty();el(loading,'strong','','Calendar.md 未接入');el(loading,'span','','可直接点击顶部“日历”查看原日历。');return;}
  this.app.vault.cachedRead(file).then(raw=>{
   if(!cells.isConnected)return;cells.empty();const events=calendarEvents(raw);const event=events[0];const eventCell=el(cells,'div','jv-plan-cell');el(eventCell,'strong','','日历锚点');el(eventCell,'span','',event?`${event.dates.join('–')} · ${event.label.replace(/\[\[|\]\]/g,'')}`:'没有未勾选的日期锚点');
   const open=(this.todos||[]).filter(isOpen),dated=open.filter(t=>t.due).sort((a,b)=>a.due.localeCompare(b.due));const dueCell=el(cells,'div','jv-plan-cell');el(dueCell,'strong','','先看有日期的卡');el(dueCell,'span','',dated.length?dated.slice(0,3).map(t=>`${t.title}（${dueLabel(t.due)}）`).join(' · '):'当前未完成卡没有明确截止日');
   const advice=el(cells,'div','jv-plan-cell');el(advice,'strong','','排布建议');el(advice,'span','',event?`先裁定是否参加该日程；决定前，把临近截止卡放在前列，其他无日期卡按领域拖到后列。`:'先给真正有外部约束的卡补截止日，再拖动同一列内的执行顺序。');
  }).catch(error=>{if(cells.isConnected){cells.empty();const failed=el(cells,'div','jv-plan-cell');el(failed,'strong','','Calendar.md 读取失败');el(failed,'span','',error.message);}});
 }
 todo(body){
  this.todoCollapsed ||= new Set();body.classList.add('jv-board-page');const h=el(body,'header','jv-board-head'),title=el(h,'div','');el(title,'div','jv-kicker','待办与项目');el(title,'h1','jv-greet','待办看板');
  const actions=el(h,'div','jv-actions');this.todoViewSwitch(actions,'todo');btn(actions,'新建待办',()=>new TodoCreateModal(this).open(),'jv-btn is-primary','plus');btn(actions,'Blux 云看板',()=>this.openBluxBoard(),'jv-btn','cloud');
  let target;this.todoFilters(body,()=>draw());target=el(body,'div','jv-board');
  const draw=()=>{
   target.empty();const list=this.filteredTodos();this.mapVisible=list;const count=el(target,'p','jv-muted',list.length?`${list.length} 张卡片`:'没有符合条件的待办。');count.setAttribute('role','status');count.setAttribute('aria-live','polite');
   const groups=new Map();for(const item of list){if(!groups.has(item.category))groups.set(item.category,[]);groups.get(item.category).push(item);}
   const map=el(target,'div','jv-columns jv-task-tree');map.tabIndex=0;map.setAttribute('role','region');map.setAttribute('aria-label','待办思维导图');this.installBoardScroll(map);
   const stage=el(map,'div','jv-map-stage');const center=el(stage,'div','jv-tree-root');center.dataset.kind='root';el(center,'strong','',this.mapAlias('root','待办'));el(center,'span','jv-tree-count',`${list.length} 项`);const branches=el(stage,'div','jv-tree-branches');
   // 删掉的分类、以及属于删掉的领域的分类：不画；里面还没挂到别处的卡片进「待安置」。
   const meta=this.mapMeta(),removedCats=new Set(meta.removedCategories),removedDoms=new Set(meta.removedDomains),inbox=[];
   for(const [cat,items] of [...groups]){if(removedCats.has(cat)||removedDoms.has(items[0]?.domain)){for(const t of items)if(!this.mapPlacement(t))inbox.push(t);groups.delete(cat);}}
   this.mapInbox=inbox;
   const domains=this.allDomains({withInbox:true}),domainGroups=new Map(domains.map(domain=>[domain.id,[]]));for(const [cat,items] of groups){const domain=domains.find(entry=>entry.id===items[0]?.domain)||domains[domains.length-2];domainGroups.get(domain.id).push([cat,items]);}
   const sides={right:el(branches,'div','jv-map-side is-right'),left:el(branches,'div','jv-map-side is-left')},weight={right:0,left:0};let order=0;
   for(const domain of domains){const items=domainGroups.get(domain.id);if(domain.inbox&&!inbox.length&&!this.mapPlacedUnder('domain','inbox').length)continue;if(!items.length&&!domain.custom)continue;const size=items.reduce((sum,[,entries])=>sum+Math.max(1,entries.length),0)+1;const side=weight.right<=weight.left?'right':'left';weight[side]+=size;const node=this.todoMindDomain(sides[side],domain,items,map);if(node?.style)node.style.order=String(order++);}
   this.installMapDnD(map);this.installTodoLinks(map);
  };draw();
 }
 // Desktop mind map: connectors are drawn from measured node boxes so they follow wrapping, collapsing and removal.
 installTodoLinks(map){
  if(typeof document==='undefined'||!document.createElementNS||!map.getBoundingClientRect)return;
  const stage=map.querySelector('.jv-map-stage')||map,NS='http://www.w3.org/2000/svg',svg=document.createElementNS(NS,'svg');svg.setAttribute('class','jv-map-links');svg.setAttribute('aria-hidden','true');stage.prepend(svg);
  let frame=0;const schedule=()=>{if(frame)return;frame=requestAnimationFrame(()=>{frame=0;this.drawTodoLinks(map,svg);});};
  if(typeof ResizeObserver!=='undefined'){const ro=new ResizeObserver(schedule);this.trackMapObserver(ro);ro.observe(map);for(const node of map.querySelectorAll('.jv-card-row,.jv-col-head,.jv-mind-domain-head,.jv-note-head'))ro.observe(node);}
  // Only structural changes redraw lines: added/removed nodes or fold state. Selection highlight changes are ignored.
  const folded=v=>/\bis-collapsed\b/.test(v||'');
  const matters=r=>{if(r.target===svg||svg.contains(r.target)||r.target.closest?.('.jv-map-zoom,.jv-map-overlay'))return false;if(r.type==='childList')return [...r.addedNodes,...r.removedNodes].some(n=>n.nodeType===1&&!n.classList?.contains('jv-map-input'));return folded(r.oldValue)!==folded(r.target.getAttribute('class'));};
  if(typeof MutationObserver!=='undefined')this.trackMapObserver(new MutationObserver(records=>{if(records.some(matters))schedule();})).observe(stage,{subtree:true,childList:true,attributes:true,attributeFilter:['class'],attributeOldValue:true});
  this.installTodoCanvas(map,stage,svg);schedule();
 }
 trackMapObserver(observer){(this.mapObservers||=[]).push(observer);return observer;}
 disconnectMapObservers(){for(const o of this.mapObservers||[])o.disconnect?.();this.mapObservers=[];}
 // Desktop map is a canvas: pinch (ctrl+wheel) zooms at the pointer, two-finger swipe or drag pans. Narrow panes keep native scrolling.
 installTodoCanvas(map,stage,svg){
  if(stage===map)return;const view=this.todoMapView||(this.todoMapView={x:0,y:0,k:1,touched:false});const clamp=k=>Math.min(2.5,Math.max(.25,k));
  // 是否画布模式只在尺寸变化时读一次，滚轮/拖动时不再强制重算样式。
  let canvasOn=getComputedStyle(svg).display!=='none';const refreshActive=()=>{canvasOn=getComputedStyle(svg).display!=='none';};const active=()=>canvasOn;
  const bar=el(map,'div','jv-map-zoom');const out=btn(bar,'',()=>zoomBy(1/1.2),'jv-map-zoom-btn','minus');out.setAttribute('aria-label','缩小');const label=btn(bar,'100%',()=>{view.touched=false;fit();},'jv-map-zoom-label');label.title='适应窗口';const inn=btn(bar,'',()=>zoomBy(1.2),'jv-map-zoom-btn','plus');inn.setAttribute('aria-label','放大');const fitBtn=btn(bar,'',()=>{view.touched=false;fit();},'jv-map-zoom-btn','scan');fitBtn.setAttribute('aria-label','适应窗口');fitBtn.title='适应窗口';
  const text=label.querySelector('span');let shownZoom='';
  const applyNow=()=>{map.classList.toggle('is-canvas',active());if(!active()){stage.style.transform='';return;}stage.style.transform=`translate(${view.x}px,${view.y}px) scale(${view.k})`;const z=Math.round(view.k*100)+'%';if(text&&z!==shownZoom){shownZoom=z;text.textContent=z;}};
  // 手势期间：每帧最多改一次 transform，并临时提升为独立图层；停下 160ms 后撤掉图层，让文字重新清晰。
  let frame=0,idle=0;const apply=()=>{map.classList.add('is-moving');clearTimeout(idle);idle=setTimeout(()=>{map.classList.remove('is-moving');if(this.placeMapOverlay)this.placeMapOverlay();},160);idle?.unref?.();if(typeof requestAnimationFrame!=='function')return applyNow();if(!frame)frame=requestAnimationFrame(()=>{frame=0;applyNow();});};
  const fit=()=>{if(!active())return apply();const W=map.clientWidth,H=map.clientHeight,w=stage.offsetWidth,h=stage.offsetHeight;if(!W||!w||!h)return;view.k=clamp(Math.min(1.15,(W-32)/w,(H-32)/h));view.x=(W-w*view.k)/2;view.y=(H-h*view.k)/2;apply();};
  const zoomAt=(k,cx,cy)=>{k=clamp(k);view.x=cx-(cx-view.x)*k/view.k;view.y=cy-(cy-view.y)*k/view.k;view.k=k;view.touched=true;apply();};
  const zoomBy=f=>zoomAt(view.k*f,map.clientWidth/2,map.clientHeight/2);
  map.addEventListener('wheel',event=>{if(!active())return;event.preventDefault();const r=map.getBoundingClientRect(),unit=event.deltaMode===1?16:1;if(event.ctrlKey||event.metaKey)zoomAt(view.k*Math.exp(-event.deltaY*unit*(event.ctrlKey?.012:.002)),event.clientX-r.left,event.clientY-r.top);else{view.x-=event.deltaX*unit;view.y-=event.deltaY*unit;view.touched=true;apply();}},{passive:false});
  // Pointer capture only starts after a real drag, so a plain click still reaches the node under the pointer.
  let drag=null;map.addEventListener('pointerdown',event=>{if(!active()||event.button!==0||event.target.closest('button,a,input,[data-kind],.jv-card,.jv-map-zoom'))return;drag={id:event.pointerId,x:event.clientX,y:event.clientY,x0:event.clientX,y0:event.clientY,moving:false};});
  map.addEventListener('pointermove',event=>{if(!drag||event.pointerId!==drag.id)return;if(!drag.moving){if(Math.hypot(event.clientX-drag.x0,event.clientY-drag.y0)<4)return;drag.moving=true;map.setPointerCapture?.(event.pointerId);map.classList.add('is-panning');}view.x+=event.clientX-drag.x;view.y+=event.clientY-drag.y;drag.x=event.clientX;drag.y=event.clientY;view.touched=true;apply();});
  const end=()=>{drag=null;map.classList.remove('is-panning');};map.addEventListener('pointerup',end);map.addEventListener('pointercancel',end);
  map.addEventListener('keydown',event=>{if(!active()||event.target!==map)return;if(event.key==='+'||event.key==='=')zoomBy(1.2);else if(event.key==='-')zoomBy(1/1.2);else if(event.key==='0'){view.touched=false;fit();}else return;event.preventDefault();});
  this.todoMap={map,stage,view,apply,active};this.installTodoMapEditing(map,stage,active);
  const settle=()=>{refreshActive();if(view.touched)apply();else fit();};if(typeof ResizeObserver!=='undefined'){const ro=new ResizeObserver(()=>requestAnimationFrame(settle));this.trackMapObserver(ro);ro.observe(map);ro.observe(stage);}requestAnimationFrame(settle);
 }
 // XMind-style editing on the desktop map: click selects, Space/F2/double-click edits, Enter adds a sibling text node, Tab adds a child text node.
 installTodoMapEditing(map,stage,active){
  const overlay=el(stage,'div','jv-map-overlay');
  const addSib=btn(overlay,'',()=>this.mapAdd('sibling'),'jv-map-add is-sibling','plus');addSib.setAttribute('aria-label','新建同级节点（Enter）');addSib.title='新建同级节点（Enter）';
  const addChild=btn(overlay,'',()=>this.mapAdd('child'),'jv-map-add is-child','plus');addChild.setAttribute('aria-label','新建子节点（Tab）');addChild.title='新建子节点（Tab）';
  Object.assign(this.todoMap,{overlay,addSib,addChild});
  const controls='.jv-check,.jv-col-toggle,.jv-map-fold,.jv-node-fold,.jv-note-convert,.jv-map-add,.jv-icon-btn,.jv-map-zoom,.jv-card-detail,.jv-map-input';
  map.addEventListener('click',event=>{if(!active()||event.target.closest(controls))return;event.stopPropagation();event.preventDefault();this.mapSelect(event.target.closest('[data-kind]'));map.focus({preventScroll:true});},true);
  map.addEventListener('paste',event=>{if(!active()||event.target?.closest?.('input,textarea,.jv-map-input'))return;const node=this.mapSelected();if(!node)return;const text=event.clipboardData?.getData?.('text/plain')||'';if(!text.trim())return;event.preventDefault();this.pasteMapNodes(node,text).catch(report);});
  map.addEventListener('dblclick',event=>{if(!active()||event.target.closest(controls))return;const node=event.target.closest('[data-kind]');if(!node)return;event.preventDefault();this.mapSelect(node);this.mapEdit();});
  map.addEventListener('contextmenu',event=>{if(!active())return;const head=event.target.closest('[data-kind="category"],[data-kind="domain"],[data-kind="root"]');if(head){event.preventDefault();this.mapSelect(head,{reveal:false});this.mapNodeMenu(head,event);return;}const node=event.target.closest('[data-kind="note"]');if(!node)return;const note=(this.todoNotes||[]).find(n=>n.id===node.dataset.noteId);if(!note)return;event.preventDefault();this.mapSelect(node,{reveal:false});this.mapNoteMenu(note,event);});
  map.addEventListener('keydown',event=>{
   if(!active()||event.isComposing||event.target.closest?.('.jv-map-input'))return;const node=this.mapSelected();if(!node)return;const k=event.key,kind=node.dataset.kind;
   if(k===' '||k==='F2')this.mapEdit();
   else if(k==='Enter'){if(event.metaKey||event.ctrlKey){if(kind==='task')node.querySelector('.jv-card-detail')?.click();else if(kind==='note'){const note=this.todoNotes.find(n=>n.id===node.dataset.noteId);if(note)this.convertMapNote(note);}}else this.mapAdd('sibling');}
   else if(k==='Tab')this.mapAdd(event.shiftKey?'parent':'child');
   else if(k==='Delete'||k==='Backspace'){if(kind==='note'){const note=this.todoNotes.find(n=>n.id===node.dataset.noteId);if(note)this.deleteMapNote(note).catch(report);}else if(kind==='category')this.deleteCategory(node.dataset.category).catch(report);else if(kind==='domain'&&node.dataset.domain!=='inbox')this.deleteDomain(node.dataset.domain).catch(report);else new Notice(kind==='task'?'任务卡请用 ✓ 完成，或在详情里删除。':'这一层不能删除。');}
   else if(k==='Escape')this.mapSelect(null);
   else if(k.startsWith('Arrow'))this.mapMove(k);
   else return;
   event.preventDefault();event.stopPropagation();
  });
  requestAnimationFrame(()=>{const node=this.findMapNode(this.todoSel);if(node){this.mapSelect(node,{reveal:false});const ae=document.activeElement;if(!ae||ae===document.body||!ae.isConnected||ae.closest?.('.jv-task-tree'))map.focus({preventScroll:true});}else this.placeMapOverlay();});
 }
 mapKey(node){const k=node?.dataset.kind;return k==='root'?'root':k==='domain'?node.dataset.domain:k==='category'?node.dataset.category:k==='task'?node.dataset.todoPath:k==='note'?node.dataset.noteId:null;}
 findMapNode(sel){if(!sel||!this.todoMap?.stage?.isConnected)return null;return [...this.todoMap.stage.querySelectorAll(`[data-kind="${sel.kind}"]`)].find(node=>this.mapKey(node)===sel.key)||null;}
 mapSelected(){const node=this.findMapNode(this.todoSel);return node&&!node.closest('.is-draft')?node:null;}
 mapSelect(node,{reveal=true}={}){
  const stage=this.todoMap?.stage;if(!stage)return;for(const old of stage.querySelectorAll('.is-selected'))old.classList.remove('is-selected');
  this.todoSel=node?{kind:node.dataset.kind,key:this.mapKey(node)}:null;if(node)node.classList.add('is-selected');this.placeMapOverlay();if(node&&reveal)this.mapReveal(node);
 }
 mapReveal(node){
  const {map,view,apply}=this.todoMap||{};if(!map||!view)return;const target=node.matches('.jv-card')?node.querySelector(':scope > .jv-card-row')||node:node;const m=map.getBoundingClientRect(),r=target.getBoundingClientRect(),pad=40;let dx=0,dy=0;
  if(r.left<m.left+pad)dx=m.left+pad-r.left;else if(r.right>m.right-pad)dx=Math.max(m.right-pad-r.right,m.left+pad-r.left);
  if(r.top<m.top+pad)dy=m.top+pad-r.top;else if(r.bottom>m.bottom-pad-44)dy=m.bottom-pad-44-r.bottom;
  if(dx||dy){view.x+=dx;view.y+=dy;view.touched=true;apply();}
 }
 mapSide(node){return node?.closest?.('.jv-map-side')?.classList.contains('is-left')?-1:1;}
 mapBox(node){const stage=this.todoMap.stage,base=stage.getBoundingClientRect(),k=base.width/(stage.offsetWidth||1)||1,r=node.getBoundingClientRect();return{l:(r.left-base.left)/k,r:(r.right-base.left)/k,t:(r.top-base.top)/k,b:(r.bottom-base.top)/k,w:r.width/k,h:r.height/k};}
 // Structure helpers: an "item" is the block that holds a node plus its children.
 mapItem(node){const k=node?.dataset.kind;return k==='domain'?node.closest('.jv-mind-domain'):k==='category'?node.closest('.jv-mind-column'):k==='task'?node:k==='note'?node.closest('.jv-note'):null;}
 mapItemNode(item){if(!item)return null;if(item.matches('.jv-mind-domain'))return item.querySelector(':scope > .jv-mind-domain-head');if(item.matches('.jv-mind-column'))return item.querySelector(':scope > .jv-col-head');if(item.matches('.jv-card'))return item;return item.querySelector(':scope > .jv-note-head');}
 mapParentItem(item){return item?.parentElement?.closest('.jv-mind-domain,.jv-mind-column,.jv-card,.jv-note')||null;}
 mapKids(item){const box=this.mapChildBox(item,false);return box?[...box.children].filter(c=>c.matches('.jv-mind-column,.jv-card,.jv-note')&&!c.classList.contains('is-draft')):[];}
 mapChildBox(item,create=true){
  if(item.matches('.jv-mind-domain'))return item.querySelector(':scope > .jv-mind-categories');if(item.matches('.jv-mind-column'))return item.querySelector(':scope > .jv-cards')||(create?el(item,'div','jv-cards'):null);
  const cls=item.matches('.jv-card')?'jv-node-children':'jv-note-children';return item.querySelector(':scope > .'+cls)||(create?el(item,'div',cls):null);
 }
 mapRef(item){if(item.matches('.jv-mind-domain'))return{kind:'domain',key:item.dataset.domain};if(item.matches('.jv-mind-column'))return{kind:'category',key:item.dataset.category};if(item.matches('.jv-card'))return{kind:'task',key:item.dataset.todoPath};return{kind:'note',key:item.dataset.noteId};}
 mapExpand(item){
  if(!item?.classList.contains('is-collapsed'))return;const fold=item.matches('.jv-mind-domain')?item.querySelector(':scope > .jv-mind-domain-head .jv-map-fold'):item.matches('.jv-mind-column')?item.querySelector(':scope > .jv-col-head .jv-col-toggle'):item.querySelector(':scope > .jv-card-row .jv-node-fold, :scope > .jv-note-head .jv-node-fold');
  if(fold)fold.click();else item.classList.remove('is-collapsed');
 }
 placeMapOverlay(){
  const m=this.todoMap;if(!m?.overlay)return;const node=this.mapSelected(),kind=node?.dataset.kind,on=node&&m.active();
  const sib=on&&['task','note','category'].includes(kind),child=on&&kind!=='root';m.addSib.hidden=!sib;m.addChild.hidden=!child;if(!sib&&!child)return;
  const anchor=kind==='task'?node.querySelector(':scope > .jv-card-row')||node:kind==='domain'?node.querySelector('.jv-mind-domain-toggle')||node:node;const B=this.mapBox(anchor),s=this.mapSide(node),item=this.mapItem(node);
  const hasFold=kind==='domain'||kind==='category'||this.mapKids(item).length>0;
  if(sib){m.addSib.style.left=(B.l+B.w/2-9)+'px';m.addSib.style.top=(B.b-5)+'px';}
  if(child){const off=hasFold?30:10;m.addChild.style.left=(s>0?B.r+off:B.l-off-22)+'px';m.addChild.style.top=(B.t+B.h/2-11)+'px';}
 }
 mapMove(key){
  const node=this.mapSelected();if(!node)return;const kind=node.dataset.kind,s=this.mapSide(node),stage=this.todoMap.stage;let next=null;
  if(kind==='root'){if(key==='ArrowRight'||key==='ArrowLeft')next=stage.querySelector(`.jv-map-side.${key==='ArrowRight'?'is-right':'is-left'} .jv-mind-domain-head`);}
  else{const item=this.mapItem(node),outward=(key==='ArrowRight'&&s>0)||(key==='ArrowLeft'&&s<0),inward=(key==='ArrowLeft'&&s>0)||(key==='ArrowRight'&&s<0);
   if(key==='ArrowUp'||key==='ArrowDown'){const peers=[...item.parentElement.children].filter(c=>c.matches('.jv-mind-domain,.jv-mind-column,.jv-card,.jv-note')&&!c.classList.contains('is-draft'));next=this.mapItemNode(peers[peers.indexOf(item)+(key==='ArrowUp'?-1:1)]);}
   else if(outward){if(!item.classList.contains('is-collapsed'))next=this.mapItemNode(this.mapKids(item)[0]);}
   else if(inward)next=this.mapItemNode(this.mapParentItem(item))||stage.querySelector('.jv-tree-root');}
  if(next)this.mapSelect(next);
 }
 mapEdit(){
  const node=this.mapSelected();if(!node)return;const kind=node.dataset.kind;
  if(kind==='note'){const note=(this.todoNotes||[]).find(n=>n.id===node.dataset.noteId),label=node.querySelector('.jv-note-text');if(!note||!label)return;return this.mapInput(label,note.text,async text=>{if(text===note.text)return;note.text=text;await this.saveMapNotes();this.render();});}
  if(kind==='root'||kind==='domain'||kind==='category')return this.editMapAlias(node);
  if(kind!=='task')return;
  const todo=(this.todos||[]).find(t=>t.path===node.dataset.todoPath),label=node.querySelector('.jv-card-open > span');if(!todo||!label)return;
  this.mapInput(label,todo.title,async title=>{if(title===todo.title)return;this.todoMutating=true;let path;try{path=await this.plugin.todos.rename(todo,title);this.todoSel={kind:'task',key:path};}finally{this.todoMutating=false;this.pendingRefresh=false;}
   const placements=this.mapMeta().placements;if(path!==todo.path&&placements[todo.path]){placements[path]=placements[todo.path];delete placements[todo.path];await this.saveMapNotes();}
   if(path!==todo.path&&Array.isArray(this.todoNotes)&&this.todoNotes.some(n=>n.parent?.kind==='task'&&n.parent.key===todo.path)){for(const n of this.todoNotes)if(n.parent?.kind==='task'&&n.parent.key===todo.path)n.parent.key=path;await this.saveMapNotes();}
   await this.refresh();});
 }
 mapInput(anchor,value,commit,{placeholder='',cancel}={}){
  const stage=this.todoMap.stage,B=this.mapBox(anchor),style=getComputedStyle(anchor),input=el(stage,'input','jv-map-input');input.type='text';input.value=value;input.placeholder=placeholder;
  Object.assign(input.style,{left:(B.l-6)+'px',top:(B.t+B.h/2)+'px',minWidth:Math.max(B.w+12,120)+'px',fontSize:style.fontSize,fontWeight:style.fontWeight});
  anchor.style.visibility='hidden';let done=false;
  const finish=async ok=>{if(done)return;done=true;const text=input.value.replace(/\s+/g,' ').trim();input.remove();anchor.style.visibility='';this.todoMap.map.focus({preventScroll:true});
   if(ok&&text){try{await commit(text);}catch(error){report(error);cancel?.();}}else cancel?.();if(this.pendingRefresh)this.scheduleRefresh();};
  input.addEventListener('keydown',event=>{event.stopPropagation();if(event.isComposing||event.keyCode===229)return;if(event.key==='Enter'||event.key==='Tab'){event.preventDefault();finish(true);}else if(event.key==='Escape'){event.preventDefault();finish(false);}});
  input.addEventListener('blur',()=>finish(true));input.addEventListener('pointerdown',event=>event.stopPropagation());
  input.focus({preventScroll:true});input.select();
 }
 mapAdd(mode){
  const node=this.mapSelected();if(!node)return;const kind=node.dataset.kind;
  if(mode==='parent'){new Notice('暂不支持把节点向上提一级。');return;}
  if(kind==='root'||(kind==='domain'&&mode==='sibling'))return this.proposeDomain();
  const item=this.mapItem(node);
  if(mode==='child'){this.mapExpand(item);return this.mapDraftNote(item,null);}
  return this.mapDraftNote(this.mapParentItem(item),item);
 }
 // Draft a text node under parentItem (after `after`, or at the end); commit writes it to 导图节点.json.
 mapDraftNote(parentItem,after){
  if(!parentItem)return;if(!Array.isArray(this.todoNotes)){report(new Error('待办/导图节点.json 读取失败，先修好这个文件再新建节点。'));return;}
  const box=this.mapChildBox(parentItem),parent=this.mapRef(parentItem);for(const hint of box.querySelectorAll(':scope > .jv-muted'))hint.remove();
  const draft=el(box,'div','jv-note is-draft');if(after&&after.parentElement===box)after.after(draft);const head=el(draft,'div','jv-note-head');const label=el(head,'span','jv-note-text','新节点');
  requestAnimationFrame(()=>this.mapInput(label,'',async text=>{
   const note={id:'n'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),text,parent};const afterId=after?.matches('.jv-note')?after.dataset.noteId:null;
   const at=afterId?this.todoNotes.findIndex(n=>n.id===afterId):-1;if(at>=0)this.todoNotes.splice(at+1,0,note);else this.todoNotes.push(note);
   try{await this.saveMapNotes();}catch(error){this.todoNotes=this.todoNotes.filter(n=>n!==note);throw error;}
   draft.remove();this.todoSel={kind:'note',key:note.id};this.render();
  },{placeholder:'新节点',cancel:()=>draft.remove()}));
 }
 drawTodoLinks(map,svg){
  if(!map.isConnected)return;while(svg.firstChild)svg.removeChild(svg.firstChild);
  if(getComputedStyle(svg).display==='none')return;
  const stage=svg.parentNode,NS='http://www.w3.org/2000/svg',base=stage.getBoundingClientRect(),W=stage.offsetWidth,H=stage.offsetHeight,k=base.width/(W||1)||1;svg.setAttribute('width',W);svg.setAttribute('height',H);svg.setAttribute('viewBox',`0 0 ${W} ${H}`);
  const box=node=>{const r=node.getBoundingClientRect();return{l:(r.left-base.left)/k,r:(r.right-base.left)/k,y:((r.top+r.bottom)/2-base.top)/k,w:r.width/k};};
  const path=(d,color,width,dashed)=>{const p=document.createElementNS(NS,'path');p.setAttribute('d',d);p.setAttribute('stroke',color);p.setAttribute('stroke-width',width);if(dashed)p.setAttribute('stroke-dasharray','5 5');p.setAttribute('fill','none');p.setAttribute('stroke-linecap','round');svg.appendChild(p);};
  const elbow=(x0,y0,x1,y1,s)=>{const xm=x0+s*Math.min(24,Math.abs(x1-x0)/2),dy=y1-y0;if(Math.abs(dy)<1.5)return`M${x0} ${y0} H${x1}`;const r=Math.min(9,Math.abs(dy)/2,Math.abs(xm-x0)),v=Math.sign(dy);return`M${x0} ${y0} H${xm-s*r} Q${xm} ${y0} ${xm} ${y0+v*r} V${y1-v*r} Q${xm} ${y1} ${xm+s*r} ${y1} H${x1}`;};
  const root=map.querySelector('.jv-tree-root');if(!root)return;const R=box(root);
  for(const domain of map.querySelectorAll('.jv-mind-domain')){
   const s=domain.closest('.jv-map-side')?.classList.contains('is-left')?-1:1,color=getComputedStyle(domain).getPropertyValue('--jv-mind-color').trim()||'currentColor',head=domain.querySelector('.jv-mind-domain-toggle');if(!head)continue;const D=box(head);
   const x0=s>0?R.r+6:R.l-6,x1=s>0?D.l:D.r,y0=R.y+Math.max(-14,Math.min(14,(D.y-R.y)*.12));path(`M${x0} ${y0} C${x0+s*Math.abs(x1-x0)*.55} ${y0}, ${x1-s*Math.abs(x1-x0)*.45} ${D.y}, ${x1} ${D.y}`,color,2.4);
   if(domain.classList.contains('is-collapsed'))continue;
   const anchorOf=item=>item.matches('.jv-mind-column')?item.querySelector(':scope > .jv-col-head'):item.matches('.jv-card')?item.querySelector(':scope > .jv-card-row')||item:item.querySelector(':scope > .jv-note-head');
   const kidsOf=box=>box?[...box.children].filter(c=>c.matches('.jv-mind-column,.jv-card,.jv-note')):[];
   const boxOf=item=>item.querySelector(item.matches('.jv-mind-column')?':scope > .jv-cards':item.matches('.jv-card')?':scope > .jv-node-children':':scope > .jv-note-children');
   const link=(P,item,width)=>{const anchor=anchorOf(item);if(!anchor)return;const A=box(anchor);path(elbow(s>0?P.r:P.l,P.y,s>0?A.l:A.r,A.y,s),color,width,item.classList.contains('jv-drop-ghost'));if(!item.classList.contains('is-collapsed'))for(const kid of kidsOf(boxOf(item)))link(A,kid,1.5);};
   for(const item of kidsOf(domain.querySelector(':scope > .jv-mind-categories')))link(D,item,2);
  }
  this.placeMapOverlay?.(map);
 }
 // Text nodes (not task cards) live in 待办/导图节点.json; parent = {kind: domain|category|task|note, key}.
 mapNotesUnder(kind,key){return (this.todoNotes||[]).filter(n=>n.parent?.kind===kind&&n.parent?.key===key);}
 renderMapNotes(container,kind,key){for(const note of this.mapNotesUnder(kind,key))this.renderMapNote(container,note);}
 mapNoteChildren(item,head,kind,key,cls){
  const kids=this.mapNotesUnder(kind,key),tasks=kind==='note'?this.mapPlacedUnder('note',key):[];if(!kids.length&&!tasks.length)return;const ck=kind+':'+key,collapsed=this.todoCollapsed?.has(ck);if(collapsed)item.classList.add('is-collapsed');
  const fold=btn(head,'',()=>{const next=!this.todoCollapsed.has(ck);if(next)this.todoCollapsed.add(ck);else this.todoCollapsed.delete(ck);item.classList.toggle('is-collapsed',next);fold.setAttribute('aria-label',next?'展开':'折叠');},'jv-node-fold');fold.dataset.count=String(kids.length+tasks.length);fold.setAttribute('aria-label',collapsed?'展开':'折叠');
  const box=el(item,'div',cls);this.renderOrdered(kind+':'+key,[...tasks.map(todo=>({key:'task:'+todo.path,render:()=>{const card=this.todoCard(box,todo,true);this.installTodoDrag(card,todo,this.todoMap?.map);}})),...kids.map(note=>({key:'note:'+note.id,render:()=>this.renderMapNote(box,note)}))]);
 }
 renderMapNote(container,note){
  const wrap=el(container,'div','jv-note');wrap.dataset.noteId=note.id;const head=el(wrap,'div','jv-note-head');head.dataset.kind='note';head.dataset.noteId=note.id;el(head,'span','jv-note-text',note.text);
  const convert=btn(head,'',()=>this.convertMapNote(note),'jv-note-convert','square-check-big');convert.setAttribute('aria-label','转为任务卡片：'+note.text);convert.title='转为任务卡片（右键看更多）';
  this.installMapDragSource(head,{kind:'note',key:note.id});
  this.mapNoteChildren(wrap,head,'note',note.id,'jv-note-children');return wrap;
 }
 async saveMapNotes(){
  if(!Array.isArray(this.todoNotes))throw new Error('待办/导图节点.json 读取失败，先修好这个文件再编辑导图节点。');
  this.ignoredTodoModifyPath=this.plugin.todos.notesPath;clearTimeout(this.todoModifyIgnoreTimer);this.todoModifyIgnoreTimer=setTimeout(()=>{if(this.ignoredTodoModifyPath===this.plugin.todos.notesPath)this.ignoredTodoModifyPath=null;},1500);
  await this.plugin.todos.saveNotes(this.todoNotes);
 }
 // ⌘V：剪贴板每行一个子节点，缩进表示层级，去掉 - * 1. [ ] 之类的列表记号。
 async pasteMapNodes(node,text){
  if(node.dataset.kind==='root'){new Notice('先选中一个领域或节点，再粘贴。');return;}
  if(!Array.isArray(this.todoNotes))throw new Error('待办/导图节点.json 读取失败，先修好这个文件再粘贴。');
  const item=this.mapItem(node);if(!item)return;const parent=this.mapRef(item),added=[],stack=[{indent:-1,ref:parent}];
  for(const raw of String(text).replace(/\r\n?/g,'\n').split('\n').slice(0,200)){
   const indent=(raw.match(/^[ \t]*/)[0]).replace(/\t/g,'    ').length,label=raw.trim().replace(/^(?:[-*+•]\s+|\d+[.)、]\s*)?(?:\[[ xX]\]\s*)?/,'').replace(/\s+/g,' ').trim().slice(0,500);if(!label)continue;
   while(stack.length>1&&stack[stack.length-1].indent>=indent)stack.pop();
   const note={id:'n'+Date.now().toString(36)+Math.random().toString(36).slice(2,6)+added.length,text:label,parent:{...stack[stack.length-1].ref}};added.push(note);stack.push({indent,ref:{kind:'note',key:note.id}});
  }
  if(!added.length)return;this.todoNotes.push(...added);
  try{await this.saveMapNotes();}catch(error){const ids=new Set(added.map(n=>n.id));this.todoNotes=this.todoNotes.filter(n=>!ids.has(n.id));throw error;}
  for(const key of [parent.key,parent.kind+':'+parent.key])this.todoCollapsed?.delete(key);
  this.todoSel={kind:'note',key:added[0].id};new Notice(`已粘贴 ${added.length} 个节点`);this.render();
 }
 mapNoteDescendants(id){const out=new Set([id]);let grew=true;while(grew){grew=false;for(const n of this.todoNotes||[])if(n.parent?.kind==='note'&&out.has(n.parent.key)&&!out.has(n.id)){out.add(n.id);grew=true;}}return out;}
 async deleteMapNote(note){
  const ids=this.mapNoteDescendants(note.id);if(ids.size>1&&!window.confirm(`删除「${note.text}」和它下面的 ${ids.size-1} 个节点？`))return;
  const parent=note.parent,placements=this.mapMeta().placements;for(const [path,id] of Object.entries(placements))if(ids.has(id))delete placements[path];this.todoNotes=this.todoNotes.filter(n=>!ids.has(n.id));await this.saveMapNotes();this.todoSel=parent?.kind==='note'?{kind:'note',key:parent.key}:parent?.kind==='domain'?{kind:'domain',key:parent.key}:parent;this.render();
 }
 mapNoteCategory(note){
  let ref=note.parent;for(let guard=0;ref&&guard<100;guard++){if(ref.kind==='category')return ref.key;if(ref.kind==='task')return (this.todos||[]).find(t=>t.path===ref.key)?.category;if(ref.kind!=='note')return '';ref=(this.todoNotes||[]).find(n=>n.id===ref.key)?.parent;}return '';
 }
 convertMapNote(note){
  new TodoCreateModal(this,{title:note.text,category:this.mapNoteCategory(note),onCreated:async file=>{for(const n of this.todoNotes)if(n.parent?.kind==='note'&&n.parent.key===note.id)n.parent={kind:'task',key:file.path};this.todoNotes=this.todoNotes.filter(n=>n.id!==note.id);this.todoSel={kind:'task',key:file.path};await this.saveMapNotes();}}).open();
 }
 mapMeta(){const todos=this.plugin.todos;if(!todos.mapMeta)todos.mapMeta={placements:{},aliases:{}};todos.mapMeta.placements||={};todos.mapMeta.aliases||={};todos.mapMeta.labels||=[];todos.mapMeta.domains||=[];todos.mapMeta.categoryDomains||={};todos.mapMeta.order||={};todos.mapMeta.removedCategories||=[];todos.mapMeta.removedDomains||=[];return todos.mapMeta;}
 // 内置领域 + 自定义领域；「Agent 系统」是兜底，始终排最后。
 // 导图里删掉的领域不再出现；「待安置」收纳被删掉的领域/分类里还没安排去处的卡片。
 allDomains({withRemoved=false,withInbox=false}={}){const meta=this.mapMeta(),gone=new Set(withRemoved?[]:meta.removedDomains),custom=meta.domains.map(d=>({...d,label:d.proposed?'PROPOSED':d.name.toUpperCase(),custom:true}));const list=[...DOMAINS.slice(0,-1),...custom,DOMAINS[DOMAINS.length-1]].filter(d=>!gone.has(d.id));return withInbox?[...list,INBOX_DOMAIN]:list;}
 applyCustomDomains(){const meta=this.mapMeta(),custom=meta.domains,ids=new Set(this.allDomains().map(d=>d.id));for(const t of this.todos||[]){const moved=meta.categoryDomains[t.category];t.domain=moved&&ids.has(moved)?moved:domainOf(t.category,custom);}}
 naturalDomain(cat){return domainOf(cat,this.mapMeta().domains);}
 // 导图里的拖放不受文件夹约束：文字节点直接改父节点；分类换领域只记为「待整理」。
 mapNoteRefOk(id,ref){if(ref.kind!=='note')return true;return !this.mapNoteDescendants(id).has(ref.key);}
 async moveMapNote(id,ref){
  const note=(this.todoNotes||[]).find(n=>n.id===id);if(!note)return;if(!this.mapNoteRefOk(id,ref)){new Notice('不能拖到它自己下面。');return;}
  if(note.parent?.kind===ref.kind&&note.parent?.key===ref.key)return;const before=note.parent;note.parent={kind:ref.kind,key:ref.key};
  this.todoNotes=[...this.todoNotes.filter(n=>n!==note),note];try{await this.saveMapNotes();}catch(error){note.parent=before;throw error;}
  if(ref.kind==='category'){const col=(this.todos||[]).find(t=>t.category===ref.key);if(col)this.todoCollapsed?.delete(ref.key);}this.todoSel={kind:'note',key:id};this.render();
 }
 async moveCategoryToDomain(cat,domainId){
  const meta=this.mapMeta(),natural=this.naturalDomain(cat),prev=meta.categoryDomains[cat];
  if(domainId===natural)delete meta.categoryDomains[cat];else meta.categoryDomains[cat]=domainId;
  try{await this.saveMapNotes();}catch(error){if(prev)meta.categoryDomains[cat]=prev;else delete meta.categoryDomains[cat];throw error;}
  this.applyCustomDomains();new Notice(domainId===natural?'已放回原领域':'已移到新领域（文件夹待整理，说「update todo」时由 Agent 搬）');this.todoSel={kind:'category',key:cat};this.render();
 }
 // 导图拖放：一个监听器管全图。节点上下边缘 = 插到它前/后（兄弟），中间 = 变成它的子节点；
 // 落点处放一个虚线幽灵节点，连线也画成虚线。只有落点变化时才动 DOM。
 mapDropAllowed(dragKind,parentKind){if(dragKind==='note')return ['domain','category','task','note'].includes(parentKind);if(dragKind==='task')return ['domain','category','note'].includes(parentKind);if(dragKind==='category')return parentKind==='domain';return false;}
 mapItemKey(item){if(item.classList.contains('jv-drop-ghost'))return 'ghost';if(item.matches('.jv-mind-column'))return 'category:'+item.dataset.category;if(item.matches('.jv-card'))return 'task:'+item.dataset.todoPath;if(item.matches('.jv-note'))return 'note:'+item.dataset.noteId;return '';}
 mapDropTarget(event,drag){
  const dragItem=drag.el?(drag.kind==='task'?drag.el:this.mapItem(drag.el)):null;
  const head=event.target?.closest?.('.jv-mind-domain-head,.jv-col-head,.jv-card-row,.jv-note-head');
  if(head?.closest('.jv-drop-ghost')||event.target?.closest?.('.jv-drop-ghost'))return this.mapGhostTarget;
  if(!head)return this.mapGapTarget(event,drag,dragItem);
  const node=head.matches('.jv-card-row')?head.closest('.jv-card'):head,item=this.mapItem(node);if(!item)return null;
  if(dragItem&&(dragItem===item||dragItem.contains(item)))return null;
  const r=head.getBoundingClientRect(),rel=r.height?(event.clientY-r.top)/r.height:.5,kind=node.dataset.kind;
  const asChild=()=>{const ref=this.mapRef(item);return this.mapDropAllowed(drag.kind,ref.kind)?{parentItem:item,parentRef:ref,refEl:null,id:ref.kind+':'+ref.key+'|end'}:null;};
  const asSibling=after=>{const parentItem=this.mapParentItem(item);if(!parentItem)return null;const ref=this.mapRef(parentItem);if(!this.mapDropAllowed(drag.kind,ref.kind))return null;let refEl=after?item.nextElementSibling:item;while(refEl&&(refEl===dragItem||refEl.classList.contains('jv-drop-ghost')||!this.mapItemKey(refEl)))refEl=refEl.nextElementSibling;return {parentItem,parentRef:ref,refEl,id:ref.kind+':'+ref.key+'|'+(refEl?this.mapItemKey(refEl):'end')};};
  if(kind==='domain')return asChild();
  if(rel<.3)return asSibling(false)||asChild();if(rel>.7)return asSibling(true)||asChild();return asChild()||asSibling(rel>=.5);
 }
 // 指针落在两张卡之间的空隙里：按指针高度在这一列兄弟中找插入位置。
 mapGapTarget(event,drag,dragItem){
  const box=event.target?.closest?.('.jv-cards,.jv-note-children,.jv-node-children,.jv-mind-categories');if(!box)return null;
  const parentItem=box.parentElement;if(!parentItem||(dragItem&&(dragItem===parentItem||dragItem.contains(parentItem))))return null;
  const ref=this.mapRef(parentItem);if(!this.mapDropAllowed(drag.kind,ref.kind))return null;
  const siblings=[...box.children].filter(c=>c!==dragItem&&this.mapItemKey(c)&&this.mapItemKey(c)!=='ghost');
  const anchorOf=c=>c.matches('.jv-card')?c.querySelector(':scope > .jv-card-row')||c:this.mapItemNode(c)||c;const refEl=siblings.find(c=>{const a=anchorOf(c).getBoundingClientRect();return event.clientY<a.top+a.height/2;})||null;
  return {parentItem,parentRef:ref,refEl,id:ref.kind+':'+ref.key+'|'+(refEl?this.mapItemKey(refEl):'end')};
 }
 showMapGhost(target){
  if(this.mapGhostTarget?.id===target.id)return;this.mapGhostTarget=target;
  for(const n of this.contentEl.querySelectorAll('.is-drop-target'))n.classList.remove('is-drop-target');this.mapItemNode(target.parentItem)?.classList.add('is-drop-target');
  if(target.parentItem.classList.contains('is-collapsed')){this.mapGhost?.remove();return;}
  if(!this.mapGhost){this.mapGhost=target.parentItem.ownerDocument.createElement('div');this.mapGhost.className='jv-note jv-drop-ghost';this.mapGhost.setAttribute('aria-hidden','true');const h=this.mapGhost.ownerDocument.createElement('div');h.className='jv-note-head';h.textContent=this.mapDrag?.kind==='task'?'放到这里':'放到这里';this.mapGhost.append(h);}
  const box=this.mapChildBox(target.parentItem);for(const hint of box.querySelectorAll?.(':scope > .jv-muted')||[])hint.remove();box.insertBefore(this.mapGhost,target.refEl&&target.refEl.parentElement===box?target.refEl:null);
 }
 installMapDnD(map){
  // 拖动时滚轮用不了：指针贴近导图边缘 60px 内就自动往那边平移。
  const edgePan=event=>{const {view,apply}=this.todoMap||{};if(!view||!apply)return;const r=map.getBoundingClientRect(),e=60,step=(d)=>Math.round((e-d)/e*18);let dx=0,dy=0;
   if(event.clientX<r.left+e)dx=step(event.clientX-r.left);else if(event.clientX>r.right-e)dx=-step(r.right-event.clientX);if(event.clientY<r.top+e)dy=step(event.clientY-r.top);else if(event.clientY>r.bottom-e)dy=-step(r.bottom-event.clientY);
   if(dx||dy){view.x+=dx;view.y+=dy;view.touched=true;apply();}};
  map.addEventListener('dragover',event=>{if(this.mapDrag&&!this.todoMoving)edgePan(event);},true);
  map.addEventListener('dragover',event=>{const drag=this.mapDrag;if(!drag||this.todoMoving)return;const target=this.mapDropTarget(event,drag)||this.mapGhostTarget;if(!target)return;event.preventDefault();if(event.dataTransfer)event.dataTransfer.dropEffect='move';this.showMapGhost(target);});
  map.addEventListener('dragenter',event=>{if(this.mapDrag&&!this.todoMoving&&(this.mapGhostTarget||this.mapDropTarget(event,this.mapDrag)))event.preventDefault();});
  map.addEventListener('drop',async event=>{const drag=this.mapDrag;if(!drag||this.todoMoving)return;const target=this.mapGhostTarget||this.mapDropTarget(event,drag);if(!target)return;event.preventDefault();event.stopPropagation();
   this.showMapGhost(target);const box=this.mapChildBox(target.parentItem),dragKey=drag.kind+':'+drag.key,keys=[];for(const child of [...box.children]){const k=this.mapItemKey(child);if(k==='ghost')keys.push(dragKey);else if(k&&k!==dragKey)keys.push(k);}if(!keys.includes(dragKey))keys.push(dragKey);
   this.clearTodoDrag();try{await this.applyMapDrop(drag,target.parentRef,keys);}catch(error){report(error);}});
 }
 async applyMapDrop(drag,parent,keys){
  const meta=this.mapMeta(),parentKey=parent.kind+':'+parent.key,prevOrder=meta.order[parentKey];meta.order[parentKey]=keys;
  if(drag.kind==='note'){const note=(this.todoNotes||[]).find(n=>n.id===drag.key);if(!note)return;const before=note.parent;note.parent={kind:parent.kind,key:parent.key};try{await this.saveMapNotes();}catch(error){note.parent=before;meta.order[parentKey]=prevOrder;throw error;}this.todoSel={kind:'note',key:note.id};this.todoCollapsed?.delete(parentKey);this.todoCollapsed?.delete(parent.key);this.render();return;}
  if(drag.kind==='category'){const cat=drag.key,natural=this.naturalDomain(cat);if(parent.key===natural)delete meta.categoryDomains[cat];else meta.categoryDomains[cat]=parent.key;await this.saveMapNotes();this.applyCustomDomains();this.todoSel={kind:'category',key:cat};this.render();return;}
  const todo=drag.todo;if(!todo)return;
  if(parent.kind==='note')meta.placements[todo.path]=parent.key;else if(parent.kind==='domain')meta.placements[todo.path]='domain:'+parent.key;else delete meta.placements[todo.path];
  if(parent.kind==='category'&&parent.key!==todo.category){
   const orderedPaths=(this.todos||[]).filter(t=>t.category===parent.key&&t.path!==todo.path).map(t=>t.path).concat(todo.path),oldKey='task:'+todo.path;
   this.todoMoving=true;try{await this.saveMapNotes();const moved=await this.plugin.todos.move(todo,{category:parent.key,orderedPaths});const newPath=moved?.path||todo.path;if(newPath!==todo.path){meta.order[parentKey]=keys.map(k=>k===oldKey?'task:'+newPath:k);await this.saveMapNotes();}new Notice('卡片已移到「'+parent.key+'」');this.pendingRefresh=false;this.todoSel={kind:'task',key:newPath};await this.refresh();}finally{this.todoMoving=false;if(this.pendingRefresh)this.scheduleRefresh();}
   return;
  }
  await this.saveMapNotes();if(parent.kind!=='category')new Notice(parent.kind==='domain'?'已挂到这个领域下（待整理，文件还在原处）':'已挂到这个节点下（文件位置不变）');this.todoSel={kind:'task',key:todo.path};this.render();
 }
 installMapDragSource(node,payload){node.draggable=true;node.addEventListener('dragstart',event=>{if(this.todoMoving){event.preventDefault();return;}event.stopPropagation();this.draggedTodo=null;this.draggedMapNode=payload;this.mapDrag={...payload,el:node};node.classList.add('is-dragging');this.todoMap?.map?.classList.add('is-dragging-map');if(event.dataTransfer){event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',payload.key);}});node.addEventListener('dragend',()=>this.clearTodoDrag());}
 mapLabel(todo){return todo?.label?this.mapMeta().labels.find(l=>l.id===todo.label)||null:null;}
 mapAlias(key,fallback){return this.mapMeta().aliases[key]||fallback;}
 // 挂在文字节点下的任务卡：节点被删了就回到原分类。
 mapPlacement(todo){const v=this.mapMeta().placements[todo.path];if(!v)return null;if(v.startsWith('domain:')){const id=v.slice(7);return this.allDomains({withInbox:true}).some(d=>d.id===id)?{kind:'domain',key:id}:null;}return (this.todoNotes||[]).some(n=>n.id===v)?{kind:'note',key:v}:null;}
 mapPlacedNote(todo){const ref=this.mapPlacement(todo);return ref?.kind==='note'?ref.key:null;}
 mapPlacedUnder(kind,key){return (this.mapVisible||[]).filter(t=>{const ref=this.mapPlacement(t);return ref&&ref.kind===kind&&ref.key===key;});}
 // 按手动顺序排兄弟节点；没排过的保持原来的默认顺序（卡片按优先级，再到文字节点）。
 renderOrdered(parentKey,entries){const list=this.mapMeta().order[parentKey]||[],at=new Map(list.map((k,i)=>[k,i]));entries.map((e,i)=>[e,at.has(e.key)?at.get(e.key):list.length+i]).sort((a,b)=>a[1]-b[1]).forEach(([e])=>e.render());}
 async placeTodoUnderNote(todo,noteId,{render=true}={}){
  const placements=this.mapMeta().placements;if(noteId)placements[todo.path]=noteId;else delete placements[todo.path];
  await this.saveMapNotes();if(noteId)this.todoSel={kind:'task',key:todo.path};if(render){new Notice(noteId?'已挂到这个节点下（文件位置不变）':'已放回分类');this.render();}
 }
 // 新领域先作为「提议」存进 导图节点.json；文件夹和卡片由 Agent 按 Agent/任务包/待办整理.md 落实。
 async proposeDomain(){
  if(!Array.isArray(this.todoNotes)){report(new Error('待办/导图节点.json 读取失败，先修好这个文件再新建领域。'));return;}
  const meta=this.mapMeta(),palette=['#c9a227','#3f88c5','#d1495b','#2a9d8f','#8d6a9f','#e07a5f','#5c946e','#6c757d'],used=new Set(meta.domains.map(d=>d.color));
  const id='d'+Date.now().toString(36)+Math.random().toString(36).slice(2,5),domain={id,name:'新领域',prefixes:[],color:palette.find(c=>!used.has(c))||palette[meta.domains.length%palette.length],proposed:true};
  meta.domains.push(domain);try{await this.saveMapNotes();}catch(error){meta.domains.pop();throw error;}
  this.todoSel={kind:'domain',key:id};this.render();const node=this.findMapNode({kind:'domain',key:id});if(node){this.mapSelect(node);this.editMapAlias(node);}
 }
 async deleteProposedDomain(id){
  const meta=this.mapMeta(),d=meta.domains.find(x=>x.id===id);if(!d)return;const notes=(this.todoNotes||[]).filter(n=>n.parent?.kind==='domain'&&n.parent.key===id);
  if(!window.confirm(`删除提议的领域「${d.name}」${notes.length?`和它下面的 ${notes.length} 个节点`:''}？卡片文件不受影响。`))return;
  const ids=new Set();for(const n of notes)for(const x of this.mapNoteDescendants(n.id))ids.add(x);for(const [path,nid] of Object.entries(meta.placements))if(ids.has(nid)||nid==='domain:'+id)delete meta.placements[path];
  this.todoNotes=this.todoNotes.filter(n=>!ids.has(n.id));meta.domains=meta.domains.filter(x=>x!==d);await this.saveMapNotes();this.todoSel={kind:'root',key:'root'};this.render();
 }
 mapAliasTarget(node){const kind=node.dataset.kind;if(kind==='root')return {key:'root',name:'待办',label:node.querySelector('strong')};if(kind==='domain'){const d=this.allDomains().find(x=>x.id===node.dataset.domain);if(!d)return null;if(d.custom){const t=node.querySelector('.jv-mind-domain-toggle');return {key:'domain:'+d.id,name:d.name,label:t?.children?.[t.children.length-1]||t,custom:d};}const t=node.querySelector('.jv-mind-domain-toggle');return {key:'domain:'+d.id,name:d.name,label:t?.children?.[t.children.length-1]||t};}if(kind==='category')return {key:'category:'+node.dataset.category,name:node.dataset.category,label:node.querySelector('.jv-col-name')};return null;}
 editMapAlias(node){
  const target=this.mapAliasTarget(node);if(!target?.label)return;if(!Array.isArray(this.todoNotes)){report(new Error('待办/导图节点.json 读取失败，先修好这个文件再改显示名。'));return;}
  if(target.custom)return this.mapInput(target.label,target.custom.name,async text=>{const d=this.mapMeta().domains.find(x=>x.id===target.custom.id);if(!d||text===d.name)return;d.name=text.slice(0,30);await this.saveMapNotes();this.render();});
  return this.mapInput(target.label,this.mapAlias(target.key,target.name),async text=>{const aliases=this.mapMeta().aliases;if(text===target.name)delete aliases[target.key];else aliases[target.key]=text;await this.saveMapNotes();this.render();});
 }
 async completeCategory(cat){
  const open=(this.todos||[]).filter(t=>t.category===cat&&isOpen(t));if(!open.length){new Notice('这个分类没有未完成的卡片。');return;}
  if(!window.confirm(`把「${cat}」里 ${open.length} 张未完成的卡片都标为完成？`))return;
  this.todoMutating=true;let done=0;try{for(const t of open){await this.plugin.todos.setStatus(t,'done');t.status='done';done++;}}finally{this.todoMutating=false;this.pendingRefresh=false;}
  new Notice(`已完成 ${done} 张卡片`);await this.refresh();
 }
 // 删除分类：直接在里面的卡片一起进回收站（先确认）；挂到别处的卡片保持原样，文件夹等「update todo」时清理。
 // 删除只改导图：分类从导图消失，里面没挂到别处的卡片进「待安置」；文件夹等 update todo 时由 Agent 处理。
 async deleteCategory(cat){
  const meta=this.mapMeta();if(!meta.removedCategories.includes(cat))meta.removedCategories.push(cat);delete meta.categoryDomains[cat];
  await this.saveMapNotes();const left=(this.todos||[]).filter(t=>t.category===cat&&isOpen(t)&&!this.mapPlacement(t)).length;
  new Notice(left?`分类已从导图删除，${left} 张卡片放到了「待安置」`:'分类已从导图删除');this.todoSel=null;this.render();
 }
 async deleteDomain(id){
  const meta=this.mapMeta(),d=meta.domains.find(x=>x.id===id);if(d?.proposed)return this.deleteProposedDomain(id);
  if(!meta.removedDomains.includes(id))meta.removedDomains.push(id);for(const [cat,dom] of Object.entries(meta.categoryDomains))if(dom===id)delete meta.categoryDomains[cat];
  for(const [path,v] of Object.entries(meta.placements))if(v==='domain:'+id)delete meta.placements[path];
  await this.saveMapNotes();this.applyCustomDomains();new Notice('领域已从导图删除；没安排去处的卡片在「待安置」');this.todoSel=null;this.render();
 }
 async restoreRemoved(){const meta=this.mapMeta();meta.removedDomains=[];meta.removedCategories=[];await this.saveMapNotes();this.applyCustomDomains();new Notice('已恢复导图里删掉的领域和分类');this.render();}
 mapNodeMenu(node,event){
  const menu=new Menu(),kind=node.dataset.kind;
  menu.addItem(i=>i.setTitle('改显示名').setIcon('pencil').onClick(()=>this.editMapAlias(node)));
  if(kind==='root'||kind==='domain')menu.addItem(i=>i.setTitle('新建领域（提议）').setIcon('plus').onClick(()=>this.proposeDomain().catch(report)));
  if(kind==='domain'&&node.dataset.domain!=='inbox')menu.addItem(i=>i.setTitle('从导图删除这个领域').setIcon('trash-2').onClick(()=>this.deleteDomain(node.dataset.domain).catch(report)));
  const meta=this.mapMeta();if(kind==='root'&&(meta.removedDomains.length||meta.removedCategories.length))menu.addItem(i=>i.setTitle(`恢复删掉的领域和分类（${meta.removedDomains.length+meta.removedCategories.length}）`).setIcon('rotate-ccw').onClick(()=>this.restoreRemoved().catch(report)));
  if(kind==='category'){const cat=node.dataset.category,all=(this.todos||[]).filter(t=>t.category===cat),open=all.filter(isOpen).length;
   menu.addSeparator();menu.addItem(i=>i.setTitle(`整组标为完成（${open} 张）`).setIcon('check-check').setDisabled?.(!open).onClick(()=>this.completeCategory(cat).catch(report)));
   menu.addItem(i=>i.setTitle('从导图删除这个分类').setIcon('trash-2').onClick(()=>this.deleteCategory(cat).catch(report)));}
  menu.showAtMouseEvent(event);
 }
 mapNoteMenu(note,event){
  const menu=new Menu();menu.addItem(i=>i.setTitle('编辑文字').setIcon('pencil').onClick(()=>{const node=this.findMapNode({kind:'note',key:note.id});if(node){this.mapSelect(node);this.mapEdit();}}));
  menu.addItem(i=>i.setTitle('转为任务卡片').setIcon('square-check').onClick(()=>this.convertMapNote(note)));menu.addSeparator();
  menu.addItem(i=>i.setTitle('删除节点').setIcon('trash-2').onClick(()=>this.deleteMapNote(note).catch(report)));
  if(event?.clientX!=null)menu.showAtMouseEvent(event);else{const r=this.findMapNode({kind:'note',key:note.id})?.getBoundingClientRect();menu.showAtPosition({x:r?.left||0,y:r?.bottom||0});}
 }
 todoMindDomain(parent,domain,groups,cols){
  const key='domain:'+domain.id,collapsed=this.todoCollapsed.has(key),wrap=el(parent,'section','jv-mind-domain is-'+domain.id+(domain.custom?' is-custom':'')+(domain.proposed?' is-proposal':''));wrap.dataset.domain=domain.id;if(domain.color)wrap.style.setProperty('--jv-mind-color',domain.color);if(collapsed)wrap.classList.add('is-collapsed');const head=el(wrap,'header','jv-mind-domain-head');head.dataset.kind='domain';head.dataset.domain=domain.id;
  const total=groups.reduce((sum,[,items])=>sum+items.length,0);let toggle,fold;
  const flip=()=>{const next=!this.todoCollapsed.has(key);if(next)this.todoCollapsed.add(key);else this.todoCollapsed.delete(key);wrap.classList.toggle('is-collapsed',next);toggle.setAttribute('aria-expanded',String(!next));toggle.setAttribute('aria-label',(next?'展开':'折叠')+'领域 '+domain.name);fold.setAttribute('aria-label',(next?'展开':'折叠')+'领域 '+domain.name);const glyph=toggle.querySelector('.life-icon');if(glyph)setIcon(glyph,next?'chevron-right':'chevron-down');};
  toggle=btn(head,this.mapAlias('domain:'+domain.id,domain.name),flip,'jv-mind-domain-toggle',collapsed?'chevron-right':'chevron-down');toggle.setAttribute('aria-expanded',String(!collapsed));toggle.setAttribute('aria-label',(collapsed?'展开':'折叠')+'领域 '+domain.name);el(head,'span','jv-mind-domain-count',domain.proposed?'提议':String(total));
  fold=btn(head,'',flip,'jv-map-fold');fold.dataset.count=String(total);fold.setAttribute('aria-label',(collapsed?'展开':'折叠')+'领域 '+domain.name);
  const categories=el(wrap,'div','jv-mind-categories');
  this.renderOrdered('domain:'+domain.id,[...groups.map(([cat,items])=>({key:'category:'+cat,render:()=>this.todoMindColumn(categories,cat,items,cols)})),...(domain.inbox?this.mapInbox||[]:[]).map(todo=>({key:'task:'+todo.path,render:()=>{const card=this.todoCard(categories,todo,true);this.installTodoDrag(card,todo,cols);}})),...this.mapPlacedUnder('domain',domain.id).map(todo=>({key:'task:'+todo.path,render:()=>{const card=this.todoCard(categories,todo,true);card.classList.add('is-moved');card.title='待整理：说「update todo」时 Agent 会把这张卡移到这个领域';this.installTodoDrag(card,todo,cols);}})),...this.mapNotesUnder('domain',domain.id).map(note=>({key:'note:'+note.id,render:()=>this.renderMapNote(categories,note)}))]);
  return wrap;
 }
 todoMindColumn(parent,cat,items,cols){
  const col=el(parent,'section','jv-column jv-mind-column');col.dataset.category=cat;const collapsed=this.todoCollapsed.has(cat);if(collapsed)col.classList.add('is-collapsed');const hd=el(col,'header','jv-col-head');hd.dataset.kind='category';hd.dataset.category=cat;const toggle=btn(hd,'',()=>{const next=!this.todoCollapsed.has(cat);if(next)this.todoCollapsed.add(cat);else this.todoCollapsed.delete(cat);col.classList.toggle('is-collapsed',next);toggle.setAttribute('aria-expanded',String(!next));toggle.setAttribute('aria-label',(next?'展开':'折叠')+'分类 '+cat);const glyph=toggle.querySelector('.life-icon');if(glyph)setIcon(glyph,next?'chevron-right':'chevron-down');},'jv-col-toggle',collapsed?'chevron-right':'chevron-down');toggle.dataset.count=String(items.length);toggle.setAttribute('aria-expanded',String(!collapsed));toggle.setAttribute('aria-label',(collapsed?'展开':'折叠')+'分类 '+cat);const colName=el(hd,'span','jv-col-name',this.mapAlias('category:'+cat,cat));if(colName.textContent!==cat)colName.title=cat;el(hd,'span','jv-col-count',String(items.filter(t=>!this.mapPlacement(t)).length));btn(hd,'',()=>new TodoCreateModal(this,{category:cat}).open(),'jv-icon-btn','plus').setAttribute('aria-label','在 '+cat+' 新建');
  this.installMapDragSource(hd,{kind:'category',key:cat});if(this.mapMeta().categoryDomains[cat]){col.classList.add('is-moved');hd.title='待整理：说「update todo」时 Agent 会把文件夹移到这个领域';}
  const cards=el(col,'div','jv-cards');if(!items.length)el(cards,'p','jv-muted','拖入卡片，或点击 + 新建。');
  this.renderOrdered('category:'+cat,[...items.filter(item=>!this.mapPlacement(item)).map(item=>({key:'task:'+item.path,render:()=>{const card=this.todoCard(cards,item,true);this.installTodoDrag(card,item,cols);}})),...this.mapNotesUnder('category',cat).map(note=>({key:'note:'+note.id,render:()=>this.renderMapNote(cards,note)}))]);
 }
 installBoardScroll(cols){
  cols.addEventListener('wheel',event=>{
   if(cols.classList.contains('jv-task-tree')||event.ctrlKey||event.metaKey||Math.abs(event.deltaX)>Math.abs(event.deltaY))return;
   const inner=event.target.closest?.('.jv-cards');const dy=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?cols.clientWidth:1);
   if(!event.shiftKey&&inner&&inner.scrollHeight>inner.clientHeight+1&&((dy>0&&inner.scrollTop+inner.clientHeight<inner.scrollHeight-1)||(dy<0&&inner.scrollTop>0)))return;
   const before=cols.scrollLeft;cols.scrollLeft+=dy;if(cols.scrollLeft!==before)event.preventDefault();
  },{passive:false});
  cols.addEventListener('keydown',event=>{if(event.target!==cols)return;if(event.key==='ArrowRight'||event.key==='ArrowLeft'){event.preventDefault();cols.scrollLeft+=(event.key==='ArrowRight'?1:-1)*310;}});
 }
 clearTodoDrag(){this.todoMap?.map?.classList.remove('is-dragging-map');this.draggedTodo=null;this.draggedMapNode=null;this.mapDrag=null;this.mapGhost?.remove();this.mapGhost=null;this.mapGhostTarget=null;this.dragPlaceholder?.remove();this.dragPlaceholder=null;for(const node of this.contentEl.querySelectorAll('.is-dragging'))node.classList.remove('is-dragging');for(const node of this.contentEl.querySelectorAll('.is-drop-target'))node.classList.remove('is-drop-target');if(this.pendingRefresh&&!this.todoMoving)this.scheduleRefresh();}
 installTodoDrag(card,todo,cols){
  card.draggable=true;card.addEventListener('dragstart',event=>{if(this.todoMoving){event.preventDefault();return;}event.stopPropagation();this.draggedTodo=todo;this.draggedMapNode=null;this.mapDrag={kind:'task',key:todo.path,todo,el:card};card.classList.add('is-dragging');this.todoMap?.map?.classList.add('is-dragging-map');if(event.dataTransfer){event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',todo.path);}});
  card.addEventListener('dragend',()=>this.clearTodoDrag());
 }
 timeline(body){
  body.classList.add('jv-board-page');const h=el(body,'header','jv-board-head'),title=el(h,'div','');el(title,'div','jv-kicker','按截止日期安排');el(title,'h1','jv-greet','时间轴');el(title,'p','jv-brief','按卡片填写的截止日期排列；没有日期的待办单独列出。');const actions=el(h,'div','jv-actions');this.todoViewSwitch(actions,'timeline');btn(actions,'新建待办',()=>new TodoCreateModal(this).open(),'jv-btn is-primary','plus');
  let target;this.todoFilters(body,()=>draw());target=el(body,'div','life-timeline');
  const draw=()=>{
   target.empty();const list=this.filteredTodos(),dated=list.filter(t=>t.due).sort((a,b)=>a.due.localeCompare(b.due)||a.title.localeCompare(b.title,'zh-CN')),undated=list.filter(t=>!t.due);
   const status=el(target,'p','life-status',`${dated.length} 项有截止日期 · ${undated.length} 项未设日期`);status.setAttribute('role','status');status.setAttribute('aria-live','polite');
   if(!list.length){el(target,'p','life-empty','没有符合条件的待办。');return;}
   let month='',day='',monthEl,events;
   for(const todo of dated){const nextMonth=todo.due.slice(0,7);if(month!==nextMonth){month=nextMonth;monthEl=el(target,'section','life-timeline-month');el(monthEl,'h2','life-timeline-month-title',`${month.slice(0,4)} 年 ${Number(month.slice(5))} 月`);}
    if(day!==todo.due){day=todo.due;const row=el(monthEl,'div','life-timeline-day '+dueTone(day));const date=el(row,'div','life-timeline-date');el(date,'strong','',day.slice(5));el(date,'span','',dueLabel(day));events=el(row,'div','life-timeline-events');}
    const item=btn(events,'',()=>new TodoDetailModal(this,todo).open(),'life-timeline-event '+dueTone(todo.due));item.dataset.todoPath=todo.path;el(item,'span','life-timeline-event-title',todo.title);el(item,'span','life-timeline-event-meta',`${todo.category} · ${STATUS_LABEL[todo.status]}`);
   }
   if(undated.length)this.undatedBuckets(target,undated);
  };draw();
 }
 // 未设日期分四组：拖卡片换组；待分类的卡片下方有快捷按钮，点一下就分好。
 undatedBuckets(target,undated){
  const section=el(target,'details','life-timeline-undated');section.open=this.undatedOpen!==false;section.addEventListener('toggle',()=>{this.undatedOpen=section.open;});el(section,'summary','',`未设日期 · ${undated.length} 项`);
  const grid=el(section,'div','life-bucket-grid'),clear=()=>{for(const g of grid.querySelectorAll('.life-bucket'))g.classList.remove('is-drop');};
  for(const bucket of BUCKETS){
   const items=sortByPriority(undated.filter(t=>(t.bucket||'')===bucket.id)),group=el(grid,'section','life-bucket'+(bucket.id?' is-'+bucket.id:' is-unsorted'));group.dataset.bucket=bucket.id;
   const head=el(group,'header','life-bucket-head');el(head,'strong','',bucket.label);el(head,'span','life-bucket-count',String(items.length));el(group,'p','life-bucket-hint',bucket.hint);
   const list=el(group,'div','life-timeline-events life-bucket-list');
   for(const todo of items){
    const wrap=el(list,'div','life-bucket-item'),item=btn(wrap,'',()=>new TodoDetailModal(this,todo).open(),'life-timeline-event');item.dataset.todoPath=todo.path;item.draggable=true;el(item,'span','life-timeline-event-title',todo.title);el(item,'span','life-timeline-event-meta',todo.category);
    item.addEventListener('dragstart',event=>{this.draggedBucketTodo=todo;event.dataTransfer?.setData?.('text/plain',todo.path);item.classList.add('is-dragging');});
    item.addEventListener('dragend',()=>{this.draggedBucketTodo=null;item.classList.remove('is-dragging');clear();});
    if(!bucket.id){const quick=el(wrap,'div','life-bucket-quick');for(const choice of BUCKETS.filter(b=>b.id)){const b=btn(quick,choice.label,()=>this.changeTodoBucket(todo,choice.id),'life-chip');b.title=choice.hint;}}
   }
   if(!items.length)el(list,'p','life-bucket-empty','把卡片拖到这里');
   group.addEventListener('dragover',event=>{if(!this.draggedBucketTodo)return;event.preventDefault();clear();group.classList.add('is-drop');});
   group.addEventListener('dragleave',event=>{if(!group.contains(event.relatedTarget))group.classList.remove('is-drop');});
   group.addEventListener('drop',async event=>{const todo=this.draggedBucketTodo;if(!todo)return;event.preventDefault();this.draggedBucketTodo=null;clear();if((todo.bucket||'')===bucket.id)return;try{await this.changeTodoBucket(todo,bucket.id);}catch(error){report(error);}});
  }
 }
 // 重要 × 紧急：横轴由截止日期算出，纵轴是手动拖的重要性。
 matrix(body){
  body.classList.add('jv-board-page','is-matrix-page');body.closest?.('.life-main')?.classList.add('is-fixed');if(!body.dataset.wheelLock){body.dataset.wheelLock='1';body.addEventListener('wheel',event=>{if(!event.target.closest?.('input,textarea,select'))event.preventDefault();},{passive:false});}const h=el(body,'header','jv-board-head'),title=el(h,'div','');el(title,'div','jv-kicker','重要 × 紧急');el(title,'h1','jv-greet','四象限');el(title,'p','jv-brief','横轴按截止日期：越靠右越紧急，两周内到期就在右半边；没有 DDL 或很远的在左边。拖动圆点可以随意摆位置（左右的位置单独保存，不改 DDL），点一下打开卡片。');const actions=el(h,'div','jv-actions');this.todoViewSwitch(actions,'matrix');btn(actions,'新建待办',()=>new TodoCreateModal(this).open(),'jv-btn is-primary','plus');
  let target;this.todoFilters(body,()=>draw());target=el(body,'div','life-matrix-wrap');
  const draw=()=>{
   target.empty();const list=sortByPriority(this.filteredTodos());
   const status=el(target,'p','life-status',`${list.length} 张卡片 · 越靠右上越优先`);status.setAttribute('role','status');
   if(!list.length){el(target,'p','life-empty','没有符合条件的待办。');return;}
   const legend=el(target,'div','life-matrix-legend');
   const frame=el(target,'div','life-matrix-frame'),yAxis=el(frame,'div','life-matrix-yaxis');el(yAxis,'span','','重要');el(yAxis,'span','','不重要');
   const plane=el(frame,'div','life-matrix');for(const [cls,label] of [['is-tl','重要 · 不紧急'],['is-tr','重要 · 紧急'],['is-bl','不重要 · 不紧急'],['is-br','不重要 · 紧急']])el(plane,'div','life-matrix-label '+cls,label);
   const xAxis=el(frame,'div','life-matrix-xaxis');el(xAxis,'span','','没有 DDL · 很远');el(xAxis,'span','','两周');el(xAxis,'span','','今天 · 逾期');
   const seen=new Map();
   for(const todo of list){
    const x=urgencyOf(todo,todayISO()),y=importanceOf(todo),key=Math.round(x*50)+':'+Math.round(y/2),n=seen.get(key)||0;seen.set(key,n+1);
    const label=this.mapLabel(todo),dot=el(plane,'button','life-matrix-dot '+dueTone(todo.due)+(isOpen(todo)?'':' is-closed'));dot.dataset.label=label?.id||'';if(label)dot.style.setProperty('--dot-color',label.color);dot.type='button';dot.dataset.todoPath=todo.path;dot.dataset.title=todo.title;
    el(dot,'span','life-sr-only',`${todo.title}，${todo.due?'截止 '+todo.due:'没有截止日期'}，重要性 ${y}。方向键调整位置。`);if(todo.urgency!=null)dot.classList.add('is-manual');
    const [dx,dy]=clusterOffset(n),sx=x>0.9?-1:1;dot.style.left=`calc(${(x*100).toFixed(2)}% + ${sx*dx}px)`;dot.style.bottom=dy?`calc(${y}% + ${dy}px)`:`${y}%`;
    this.matrixDot(dot,plane,todo,y);this.matrixHover(dot,plane,todo);
   }
   const layout=()=>this.layoutMatrixLabels(plane);if(typeof requestAnimationFrame==='function')requestAnimationFrame(layout);else layout();
   if(typeof ResizeObserver!=='undefined'){let frame=0;const ro=new ResizeObserver(()=>{if(frame)return;frame=requestAnimationFrame(()=>{frame=0;layout();});});this.trackMapObserver(ro);ro.observe(plane);}
   this.matrixLegend(legend,plane,list,()=>draw());
  };draw();
 }
 // 名称标签：按优先级依次放，候选位置是右、左、上、下和四个斜角；不能盖住任何圆点或已放的标签，放不下就不显示。
 layoutMatrixLabels(plane){
  for(const old of plane.querySelectorAll('.life-matrix-name'))old.remove();
  const P=plane.getBoundingClientRect();if(!P.width||!P.height)return;
  const dots=[...plane.querySelectorAll('.life-matrix-dot')],pad=3,gap=6;
  // 先一次性读完所有圆点位置，再一次性插入所有名称、一次性量尺寸：整个过程只触发两次布局。
  const boxes=dots.map(d=>{const r=d.getBoundingClientRect();return {l:r.left-P.left-pad,t:r.top-P.top-pad,r:r.right-P.left+pad,b:r.bottom-P.top+pad};});
  const labels=dots.map(dot=>{const label=el(plane,'span','life-matrix-name',dot.dataset.title||'');label.style.left='0px';label.style.top='0px';label.style.visibility='hidden';return label;});
  const sizes=labels.map(label=>[label.offsetWidth||label.getBoundingClientRect().width,label.offsetHeight||label.getBoundingClientRect().height]);
  const placed=[],hit=(a,b)=>a.l<b.r&&a.r>b.l&&a.t<b.b&&a.b>b.t,inside=a=>a.l>=2&&a.t>=2&&a.r<=P.width-2&&a.b<=P.height-2;
  dots.forEach((dot,i)=>{
   const D=boxes[i],cx=(D.l+D.r)/2,cy=(D.t+D.b)/2,label=labels[i],[w,h]=sizes[i];if(!w||!h){label.remove();return;}
   const spots=[[D.r+gap-pad,cy-h/2],[D.l-gap+pad-w,cy-h/2],[cx-w/2,D.t-gap+pad-h],[cx-w/2,D.b+gap-pad],[D.r+gap-pad,D.t-h+pad],[D.r+gap-pad,D.b-pad],[D.l-gap+pad-w,D.t-h+pad],[D.l-gap+pad-w,D.b-pad]];
   const spot=spots.map(([x,y])=>({l:x,t:y,r:x+w,b:y+h})).find(a=>inside(a)&&!boxes.some(b=>hit(a,b))&&!placed.some(b=>hit(a,b)));
   if(!spot){label.remove();return;}placed.push(spot);label.style.left=spot.l+'px';label.style.top=spot.t+'px';label.style.visibility='';label.dataset.todoPath=dot.dataset.todoPath;
  });
 }
 // 悬停卡片：名称 + 描述 + 分类/截止/重要性，一张卡显示，避开边缘。
 matrixHover(dot,plane,todo){
  const show=()=>{if(dot.classList.contains('is-dragging'))return;let card=plane.querySelector('.life-matrix-card');if(!card)card=el(plane,'div','life-matrix-card');card.empty();
   el(card,'strong','life-matrix-card-title',todo.title);const summary=(todo.summary||'').trim();if(summary)el(card,'p','life-matrix-card-sum',summary.length>140?summary.slice(0,140)+'…':summary);
   el(card,'span','life-matrix-card-meta',`${todo.category} · ${todo.due?`截止 ${todo.due}（${dueLabel(todo.due)}）`:'没有截止日期'} · 重要性 ${importanceOf(todo)}`);
   card.hidden=false;const P=plane.getBoundingClientRect(),R=dot.getBoundingClientRect(),w=card.offsetWidth,h=card.offsetHeight,cx=R.left-P.left+R.width/2,top=R.top-P.top,bottom=R.bottom-P.top;
   let x=Math.max(6,Math.min(P.width-w-6,cx-w/2)),y=top-h-10;if(y<6)y=bottom+10;card.style.left=x+'px';card.style.top=y+'px';};
  const hide=()=>{const card=plane.querySelector('.life-matrix-card');if(card)card.hidden=true;};
  dot.addEventListener('pointerenter',show);dot.addEventListener('focus',show);dot.addEventListener('pointerleave',hide);dot.addEventListener('blur',hide);dot.addEventListener('pointerdown',hide);
 }
 // 拖动只改 transform（不触发整页重排），每帧最多更新一次；松手才写入。横向存成 urgency，不改 DDL。
 // 图注：每个颜色代表什么。色块点开改颜色，双击名字改名，× 删除；悬停高亮对应的点。
 matrixLegend(legend,plane,list,redraw){
  legend.empty();const meta=this.mapMeta(),count=id=>list.filter(t=>(this.mapLabel(t)?.id||'')===id).length;
  const focus=id=>{plane.classList.toggle('is-focusing',id!==null);for(const d of plane.querySelectorAll('.life-matrix-dot'))d.classList.toggle('is-focus',id!==null&&d.dataset.label===id);};
  const chip=(id,name,color)=>{const c=el(legend,'div','life-legend-chip');c.dataset.label=id;c.addEventListener('mouseenter',()=>focus(id));c.addEventListener('mouseleave',()=>focus(null));const sw=el(c,'span','life-legend-swatch');sw.style.setProperty('--dot-color',color);return {c,sw};};
  const save=async()=>{try{await this.saveMapNotes();}catch(error){report(error);}};
  const none=chip('','未设标签','var(--life-olive)');el(none.c,'span','life-legend-name','未设标签');el(none.c,'span','life-legend-count',String(count('')));
  for(const label of meta.labels){
   const {c,sw}=chip(label.id,label.name,label.color),input=el(sw,'input','life-legend-color');input.type='color';input.value=label.color;input.setAttribute('aria-label','改「'+label.name+'」的颜色');
   input.addEventListener('input',()=>{sw.style.setProperty('--dot-color',input.value);for(const d of plane.querySelectorAll('.life-matrix-dot'))if(d.dataset.label===label.id)d.style.setProperty('--dot-color',input.value);});
   input.addEventListener('change',async()=>{label.color=input.value.toLowerCase();await save();});
   const name=el(c,'span','life-legend-name',label.name);name.title='双击改名';name.tabIndex=0;
   const rename=()=>{const field=el(c,'input','life-legend-input');field.type='text';field.value=label.name;field.maxLength=30;c.insertBefore(field,name);name.remove();field.focus?.();field.select?.();let done=false;
    const finish=async ok=>{if(done)return;done=true;const text=field.value.replace(/\s+/g,' ').trim();if(ok&&text&&text!==label.name){label.name=text;await save();}redraw();};
    field.addEventListener('keydown',e=>{e.stopPropagation();if(e.isComposing||e.keyCode===229)return;if(e.key==='Enter'){e.preventDefault();finish(true);}else if(e.key==='Escape'){e.preventDefault();finish(false);}});field.addEventListener('blur',()=>finish(true));};
   name.addEventListener('dblclick',rename);name.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key==='F2'){e.preventDefault();rename();}});
   el(c,'span','life-legend-count',String(count(label.id)));
   const del=btn(c,'×',async()=>{const used=(this.todos||[]).filter(t=>t.label===label.id).length;if(used&&!window.confirm(`删除标签「${label.name}」？${used} 张卡片会变回未设标签。`))return;meta.labels=meta.labels.filter(l=>l!==label);await save();redraw();},'life-legend-remove');del.setAttribute('aria-label','删除标签 '+label.name);
  }
  if(meta.labels.length<24)btn(legend,'新标签',async()=>{const palette=['#d9534f','#f0a33a','#4c9bff','#7b61c9','#2bae8f','#e26aa8','#8a6d3b','#5b6b7a'],used=new Set(meta.labels.map(l=>l.color));const color=palette.find(p=>!used.has(p))||palette[meta.labels.length%palette.length];
   const id='l'+Date.now().toString(36)+Math.random().toString(36).slice(2,5);meta.labels.push({id,name:'新标签',color});try{await this.saveMapNotes();}catch(error){meta.labels.pop();report(error);return;}redraw();const fresh=[...this.contentEl.querySelectorAll('.life-legend-chip')].find(n=>n.dataset.label===id)?.querySelector('.life-legend-name');fresh?.dispatchEvent?.(new MouseEvent('dblclick'));},'life-legend-add','plus');
  if(plane.querySelector('.is-overdue'))el(legend,'span','life-legend-note','红圈 = 已逾期');
 }
 labelMenu(todo,event){
  const menu=new Menu(),labels=this.mapMeta().labels;
  for(const label of labels)menu.addItem(i=>i.setTitle(label.name).setChecked?.(todo.label===label.id).onClick(()=>this.changeTodoLabel(todo,label.id).catch(report)));
  if(labels.length)menu.addSeparator();menu.addItem(i=>i.setTitle(labels.length?'清除标签':'先在图注里点「新标签」').setDisabled?.(!labels.length||!todo.label).onClick(()=>this.changeTodoLabel(todo,'').catch(report)));
  menu.showAtMouseEvent(event);
 }
 matrixDot(dot,plane,todo,initial){
  dot.addEventListener('contextmenu',event=>{event.preventDefault();this.labelMenu(todo,event);});
  const initialX=Math.round(urgencyOf(todo,todayISO())*100);let start=null,moved=false,value=initial,xValue=initialX,frame=0,last={x:0,y:0};
  const paint=()=>{frame=0;if(!start)return;const dx=Math.max(-start.left,Math.min(start.width-start.left,last.x-start.x)),dy=Math.max(start.base-start.height,Math.min(start.base,last.y-start.y));
   value=Math.round(Math.max(0,Math.min(100,(start.base-dy)/start.height*100)));xValue=Math.round(Math.max(0,Math.min(100,(start.left+dx)/start.width*100)));
   dot.style.transform=`translate(${dx}px, ${dy}px)`;};
  const reset=()=>{start=null;if(frame)cancelAnimationFrame?.(frame);frame=0;dot.classList.remove('is-dragging');plane.classList.remove('is-dragging-dot');dot.style.transform='';};
  dot.addEventListener('pointerdown',event=>{if(event.button)return;const rect=plane.getBoundingClientRect(),height=rect.height||1,width=rect.width||1;start={x:event.clientX,y:event.clientY,height,width,base:initial/100*height,left:initialX/100*width};last={x:event.clientX,y:event.clientY};moved=false;dot.setPointerCapture?.(event.pointerId);});
  dot.addEventListener('pointermove',event=>{if(!start)return;last={x:event.clientX,y:event.clientY};if(!moved&&Math.hypot(last.x-start.x,last.y-start.y)<4)return;if(!moved){moved=true;dot.classList.add('is-dragging');plane.classList.add('is-dragging-dot');}if(typeof requestAnimationFrame==='function'){if(!frame)frame=requestAnimationFrame(paint);}else paint();});
  dot.addEventListener('pointerup',async()=>{if(!start)return;if(frame){cancelAnimationFrame?.(frame);paint();}const dragged=moved;reset();if(!dragged){new TodoDetailModal(this,todo).open();return;}
   const change={};if(value!==initial)change.importance=value;if(xValue!==initialX)change.urgency=xValue;if(!Object.keys(change).length)return;try{await this.changeTodoMatrix(todo,change);}catch(error){report(error);}});
  dot.addEventListener('pointercancel',reset);
  dot.addEventListener('click',event=>{if(event.detail===0)new TodoDetailModal(this,todo).open();});
  dot.addEventListener('keydown',event=>{const k=event.key,step={ArrowUp:['importance',5],ArrowDown:['importance',-5],ArrowRight:['urgency',5],ArrowLeft:['urgency',-5]}[k];if(!step)return;event.preventDefault();this.changeTodoMatrix(todo,{[step[0]]:(step[0]==='importance'?initial:initialX)+step[1]}).catch(report);});
 }
 feedComposer(parent,kind,compact=false){const key='compose:'+kind;const form=el(parent,'form','life-feed-composer'+(compact?' is-compact':''));const label=el(form,'label','life-compose-label',kind==='scratch'?'随便写点什么':'此刻，想记住哪句话？');const text=el(label,'textarea','life-compose-input');text.rows=compact?5:6;text.placeholder=kind==='scratch'?'灵感、零散感想、链接、临时草稿…\n不用起标题，也不用先整理。':'写下这句话，也可以补上作者、出处或自己的感想。';text.setAttribute('aria-label',kind==='scratch'?'随手记内容':'箴言内容');text.required=true;text.value=this.plugin.getDraft(key)||'';text.disabled=!!this.feedSaving[kind];const status=el(form,'div','life-status',text.value?'已恢复上次草稿':'支持多行与 Markdown · Ctrl / ⌘ + Enter 保存');text.addEventListener('input',()=>{this.plugin.setDraft(key,text.value);status.textContent='草稿自动暂存；点保存后进入时间流';});text.addEventListener('blur',()=>this.plugin.saveState().catch(report));const error=el(form,'div','life-form-error');error.setAttribute('role','alert');const actions=el(form,'div','life-compose-actions');el(actions,'span','life-status','发布时自动记录具体时间');const save=el(actions,'button','life-btn is-primary',kind==='scratch'?'保存随手记':'记下这句话');save.type='submit';save.disabled=!!this.feedSaving[kind];form.addEventListener('submit',async e=>{e.preventDefault();if(this.feedSaving[kind])return;const content=text.value;this.feedSaving[kind]=true;save.disabled=true;text.disabled=true;error.textContent='';let entry;try{entry=await this.plugin.data.createEntry(kind,content);}catch(err){error.textContent=err.message;this.feedSaving[kind]=false;save.disabled=false;text.disabled=false;return;}this.feedSaving[kind]=false;if(this.plugin.getDraft(key)===content)this.plugin.setDraft(key,null);try{await this.plugin.saveState();}catch(err){report(err);}new Notice((kind==='scratch'?'随手记':'箴言')+'已保存 · '+fullTime(entry.created));if(this.contentEl.isConnected)await this.refresh();});text.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();form.requestSubmit();}});return form;}
 feed(body,kind){const cfg=FEEDS[kind];this.heading(body,cfg.title,cfg.sub);this.feedComposer(body,kind);const tools=el(body,'div','life-toolbar');const search=el(tools,'input','life-search');search.type='search';search.placeholder='搜索全部'+cfg.title+'的内容…';search.setAttribute('aria-label','搜索全部'+cfg.title);search.value=this.query;const target=el(body,'div','life-feed-results');const loading=el(target,'p','life-loading','正在加载记录…');const generation=this.feedGeneration;let entries=null;search.addEventListener('input',()=>{this.query=search.value;if(entries)this.feedResults(target,entries,kind);});this.plugin.data.listEntries(kind,{onscan:p=>{if(loading.isConnected)loading.textContent='读取记录 '+p.done+'/'+p.total+' · '+Math.round(p.percent)+'% · '+Math.round(p.elapsedMs/1000)+' 秒';}}).then(result=>{if(generation!==this.feedGeneration||!target.isConnected)return;entries=result;this.feedResults(target,entries,kind);}).catch(err=>{if(target.isConnected){target.empty();el(target,'p','life-error',err.message);btn(target,'重试',()=>this.refresh());}});}
 feedResults(target,entries,kind){if(target._lifeComponent){target._lifeComponent.unload();this.renderComponent.removeChild(target._lifeComponent);}target._lifeComponent=new Component();this.renderComponent.addChild(target._lifeComponent);const component=target._lifeComponent;target.empty();const q=this.query.trim().toLowerCase();const list=q?entries.filter(e=>(e.body+' '+fullTime(e.created)).toLowerCase().includes(q)):entries;el(target,'p','life-status',q?'全部历史中匹配 '+list.length+' 条':'共 '+entries.length+' 条 · 按首次记录时间，从新到旧');if(!list.length){el(target,'div','life-empty',q?'没有匹配的记录。':'这里可以很随意。第一条，从上面开始。');return;}if(q){this.entryPages(target,list,kind,component);return;}const threshold=Date.now()-7*24*3600*1000;const recent=list.filter(e=>!e.invalidTimestamp&&e.created&&Date.parse(e.created)>=threshold).slice(0,10);const selected=new Set(recent.map(e=>e.path));const older=list.filter(e=>!selected.has(e.path));if(recent.length){this.section(target,'最近七天');for(const e of recent)this.entryCard(target,e,kind,component);}else el(target,'p','life-status','最近七天没有新记录；以前的内容都在下方。');if(older.length){const history=el(target,'details','life-history');el(history,'summary','','更早的记录 · '+older.length+' 条（展开浏览全部）');const items=el(history,'div','life-history-body');let loaded=false;const load=()=>{if(history.open&&!loaded){loaded=true;this.entryPages(items,older,kind,component);}};history.addEventListener('toggle',()=>{this.historyOpen[kind]=history.open;load();});history.open=!!this.historyOpen[kind];load();}}
 entryPages(parent,entries,kind,component){let shown=0;const cards=el(parent,'div','life-entry-list');const controls=el(parent,'div','life-entry-pagination');const next=()=>{const end=Math.min(shown+20,entries.length);for(let i=shown;i<end;i++)this.entryCard(cards,entries[i],kind,component);shown=end;controls.empty();if(shown<entries.length)btn(controls,'继续翻阅 · 剩余 '+(entries.length-shown)+' 条',next,'life-btn is-quiet');else el(controls,'p','life-status','已显示全部 '+entries.length+' 条');};next();}
 previewCard(parent,className,path,kind){
  const frame=el(parent,'div','life-preview-frame'),card=el(frame,'article',className+' life-preview-card');
  card.tabIndex=0;card.title='双击阅读全文';card.setAttribute('aria-label','双击或按 Enter 阅读全文');
  const read=()=>this.readFile(path,kind);
  card.addEventListener('dblclick',event=>{if(event.target.closest?.('button, a, input, textarea, select, summary'))return;event.preventDefault();Promise.resolve().then(read).catch(report);});
  card.addEventListener('keydown',event=>{if(event.target===card&&event.key==='Enter'){event.preventDefault();Promise.resolve().then(read).catch(report);}});
  return card;
 }
 entryCard(parent,entry,kind,component){const card=this.previewCard(parent,'life-entry',entry.path,kind);const header=el(card,'header','life-entry-header');const stamp=el(header,'div','life-entry-stamp');icon(stamp,FEEDS[kind].icon);const time=el(stamp,'time','',fullTime(entry.created));if(entry.created)time.dateTime=entry.created;if(entry.updated&&entry.updated!==entry.created)el(stamp,'span','life-entry-edited','修改于 '+fullTime(entry.updated));const actions=el(header,'div','life-entry-actions');btn(actions,this.plugin.getDraft('edit:'+entry.path)?'继续编辑':'编辑',()=>new EntryEditModal(this,entry).open(),'life-btn is-quiet is-small','pencil');btn(actions,'原文',()=>this.openFile(entry.path),'life-btn is-quiet is-small','external-link');const content=el(card,'div','life-entry-content markdown-rendered');MarkdownRenderer.render(this.app,entry.body,content,entry.path,component).catch(report);content.addEventListener('click',e=>{const a=e.target.closest?.('a.internal-link');if(a){e.preventDefault();e.stopPropagation();this.app.workspace.openLinkText(a.getAttribute('data-href')||a.getAttribute('href'),entry.path,'tab').catch(report);}},true);}



 collectionFeed(body){
  this.heading(body,'信息收集','遇到值得留住的文章、网页，先收进来，日后慢慢看。');
  collectionForm(this,body,null,async()=>{await this.refresh();});
  const tools=el(body,'div','life-toolbar');const search=el(tools,'input','life-search');search.type='search';search.placeholder='搜索全部标题、链接、标签、摘录与备注…';search.setAttribute('aria-label','搜索全部信息收集');search.value=this.query;
  const target=el(body,'div','life-collect-results'),generation=this.feedGeneration;const loading=el(target,'p','life-status','正在加载收集…');let records;
  const draw=()=>{if(records)this.collectionResults(target,records);};search.addEventListener('input',()=>{this.query=search.value;draw();});
  this.plugin.collections.list({onscan:p=>{if(loading.isConnected)loading.textContent='读取收集 '+p.done+'/'+p.total+' · '+p.percent+'% · '+Math.round(p.elapsedMs/1000)+' 秒';}}).then(result=>{if(generation!==this.feedGeneration||!target.isConnected)return;records=result;this.collectionRecords=result;draw();}).catch(err=>{if(target.isConnected){target.empty();el(target,'p','life-error',err.message);btn(target,'重试',()=>this.refresh(),'life-btn is-quiet');}});
 }
 collectionResults(target,records){
  target.empty();const failed=records.filter(e=>e.error),valid=records.filter(e=>!e.error);const terms=this.query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const matches=valid.filter(e=>terms.every(t=>[e.title,e.url,e.notes,...e.tags].join(' ').toLocaleLowerCase().includes(t)));
  el(target,'p','life-status',terms.length?'全部历史中匹配 '+matches.length+' 条':'共 '+valid.length+' 条 · 按首次保存时间，从新到旧');
  if(failed.length){const box=el(target,'details','life-history');el(box,'summary','',failed.length+' 条暂不可读 · 搜索范围不完整');for(const e of failed)btn(box,e.path,()=>this.openFile(e.path),'life-btn is-quiet is-small');btn(box,'重新加载',()=>this.refresh(),'life-btn is-quiet');}
  if(!matches.length){el(target,'div','life-empty',terms.length?'没有匹配的收集。可以试试来源网站或摘录里的关键词。':'把刚刚看到的链接贴在上面。标题和整理，都可以以后再补。');return;}
  if(terms.length){this.collectionPages(target,matches);return;}
  const threshold=Date.now()-7*24*3600*1000,recent=matches.filter(e=>Date.parse(e.created)>=threshold).slice(0,10),paths=new Set(recent.map(e=>e.path)),older=matches.filter(e=>!paths.has(e.path));
  if(recent.length){this.section(target,'最近收集');for(const entry of recent)this.collectionCard(target,entry);}else el(target,'p','life-status','最近七天没有新收集，以前的内容在下方。');
  if(older.length){const history=el(target,'details','life-history');el(history,'summary','','更早的收集 · '+older.length+' 条（展开浏览全部）');const items=el(history,'div','life-history-body');let loaded=false;const load=()=>{if(history.open&&!loaded){loaded=true;this.collectionPages(items,older);}};history.addEventListener('toggle',()=>{this.historyOpen.collect=history.open;load();});history.open=!!this.historyOpen.collect;load();}
 }
 collectionPages(parent,entries){const cards=el(parent,'div','life-collect-list'),controls=el(parent,'div','life-entry-pagination');let shown=0;const more=()=>{const end=Math.min(shown+20,entries.length);for(let i=shown;i<end;i++)this.collectionCard(cards,entries[i]);shown=end;controls.empty();if(shown<entries.length)btn(controls,'继续翻阅 · 剩余 '+(entries.length-shown)+' 条',more,'life-btn is-quiet');else el(controls,'p','life-status','已显示全部 '+entries.length+' 条');};more();}
 collectionCard(parent,entry){
  const card=this.previewCard(parent,'life-collect-card',entry.path,'collect');const meta=el(card,'header','life-collect-meta');icon(meta,'bookmark');el(meta,'span','life-collect-source',new URL(entry.url).hostname);const time=el(meta,'time','',fullTime(entry.created));if(entry.created)time.dateTime=entry.created;
  el(card,'h2','life-collect-title',entry.title);const link=el(card,'a','life-collect-url',entry.url);link.href=normalizeCollectionURL(entry.url);link.target='_blank';link.rel='noopener noreferrer';
  if(entry.notes){const excerpt=el(card,'p','life-collect-excerpt');const terms=this.query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);excerpt.textContent=journalExcerpt(entry.notes,terms.find(t=>entry.notes.toLowerCase().includes(t))||'',220);}
  if(entry.tags.length){const tags=el(card,'div','life-collect-tags');for(const tag of entry.tags)btn(tags,'#'+tag,()=>{this.query=tag;this.render();},'life-btn is-quiet is-small');}
  const footer=el(card,'footer','life-collect-actions');const open=el(footer,'a','life-collect-open');icon(open,'external-link');el(open,'span','','打开原网页');open.href=normalizeCollectionURL(entry.url);open.target='_blank';open.rel='noopener noreferrer';
  btn(footer,this.plugin.getDraft('collect-edit:'+entry.path)?'继续编辑':'编辑收集',()=>new CollectionEditModal(this,entry).open(),'life-btn is-quiet is-small','pencil');btn(footer,'阅读全文',()=>this.readFile(entry.path,'collect'),'life-btn is-quiet is-small','file-text');
  if(entry.updated&&entry.updated!==entry.created)el(card,'p','life-status life-collect-updated','修改于 '+fullTime(entry.updated));
 }

 journalTabs(body,kind){const tabs=el(body,'div','life-journal-tabs');tabs.setAttribute('aria-label','日记类别');for(const [key,cfg] of Object.entries(JOURNALS)){const b=btn(tabs,cfg.title,()=>this.navigate(key),'life-btn '+(kind===key?'is-primary':'is-quiet'),cfg.icon);if(kind===key)b.setAttribute('aria-current','page');}}
 writeJournal(kind,date=localDay()){new JournalCreateModal(this.plugin,kind,date,async file=>{await this.openFile(file.path);this.plugin.journals.invalidate(file.path);}).open();}
 openDay(date){if(!validDay(date))throw Error('请选择有效日期。');this.dayDate=date;this.navigate('day');}
 journalFeed(body,kind){const cfg=JOURNALS[kind];const h=this.heading(body,cfg.title,cfg.sub);btn(h,'写'+cfg.title,()=>this.writeJournal(kind),'life-btn is-primary','pen-line');this.journalTabs(body,kind);const tools=el(body,'div','life-journal-tools');const search=el(tools,'input','life-search');search.type='search';search.placeholder='搜索'+cfg.title+'正文或关键词…';search.setAttribute('aria-label','搜索'+cfg.title+'正文');search.value=this.query;const emptyLabel=el(tools,'label','life-status');const show=el(emptyLabel,'input','');show.type='checkbox';show.checked=this.journalShowEmpty;el(emptyLabel,'span','','显示空白记录');btn(tools,'今天的三类记录',()=>this.openDay(localDay()),'life-btn is-quiet is-small','calendar-days');const errorsPanel=el(body,'div','life-journal-errors');const status=el(body,'p','life-status life-journal-load','正在加载正文…');status.setAttribute('role','status');const target=el(body,'div','life-journal-stream');const generation=this.feedGeneration;let records=null;const draw=()=>{if(!records)return;target.empty();const terms=this.query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);const all=records.filter(n=>!n.error&&(this.journalShowEmpty||!n.empty)&&terms.every(t=>n.text.toLocaleLowerCase().includes(t)));const hidden=records.filter(n=>n.empty).length;const failed=records.filter(n=>n.error).length;status.textContent=terms.length?'正文匹配 '+all.length+' 篇 · 已搜索 '+(records.length-failed)+'/'+records.length+' 篇':all.length+' 篇'+(!this.journalShowEmpty&&hidden?' · 隐藏 '+hidden+' 篇空白记录':'')+' · 新的在前';if(failed)status.textContent+=' · '+failed+' 篇暂不可读';if(!all.length){el(target,'p','life-empty',terms.length?'没有匹配的正文。':'还没有正文记录。写下一点今天的感受吧。');return;}for(const note of all.slice(0,this.journalLimit))this.journalCard(target,note,kind,terms);if(all.length>this.journalLimit)btn(target,'继续翻阅 · 还有 '+(all.length-this.journalLimit)+' 篇',()=>{this.journalLimit+=12;draw();},'life-btn is-quiet');};search.addEventListener('input',()=>{this.query=search.value;this.journalLimit=12;draw();});show.addEventListener('change',()=>{this.journalShowEmpty=show.checked;this.journalLimit=12;draw();});this.plugin.journals.list(kind,{tolerateReadErrors:true,onscan:p=>{if(status.isConnected)status.textContent='读取正文 '+p.done+'/'+p.total+' · '+Math.round(p.percent)+'% · '+Math.round(p.elapsedMs/1000)+' 秒';}}).then(result=>{if(generation!==this.feedGeneration||!target.isConnected)return;records=result;const failed=records.filter(n=>n.error);if(failed.length){const box=el(errorsPanel,'details','life-history');el(box,'summary','',failed.length+' 篇暂时无法读取 · 搜索范围不完整');const items=el(box,'div','life-history-body');el(items,'p','life-status','这些文件暂时无法从本机读取。可以打开原文件检查，再重试加载。');for(const note of failed)btn(items,note.path,()=>this.openFile(note.path),'life-btn is-quiet is-small');btn(errorsPanel,'重试未读文件',()=>this.refresh(),'life-btn is-quiet is-small','refresh-cw');}draw();}).catch(err=>{if(!target.isConnected)return;status.textContent='读取失败：'+err.message;btn(target,'重试',()=>this.refresh(),'life-btn is-quiet');});}
 journalCard(parent,note,kind,terms=[]){
  const cfg=JOURNALS[kind],card=this.previewCard(parent,'life-journal-card',note.path,kind);
  card.setAttribute('aria-label',(note.name||note.date||cfg.title)+'，双击或按 Enter 阅读全文');
  const meta=el(card,'header','life-journal-meta');icon(meta,cfg.icon);el(meta,'span','',cfg.title);
  const time=el(meta,'time','',note.date||'日期未标注');if(note.date)time.dateTime=note.date;
  const actions=el(meta,'div','life-journal-meta-actions');
  btn(actions,'编辑',()=>this.openFile(note.path),'life-btn is-quiet is-small','pencil');
  if(note.date)btn(actions,'同一天的记录',()=>this.openDay(note.date),'life-btn is-quiet is-small','calendar-days');
  const title=note.name.replace(/^\d{4}-\d{2}-\d{2}\s*/,'').trim();el(card,'h2','life-journal-title',title||note.date||note.name);
  const keyword=terms.find(t=>note.text.toLowerCase().includes(t))||'';el(card,'p','life-journal-excerpt',journalExcerpt(note.text,keyword,180)||'这篇还没有正文。');
  return card;
 }
 dayOverview(body){const date=this.dayDate;this.heading(body,date+' · 当天记录','三个独立的记录空间，在同一天相遇。日历上的点仅代表日常日记。');const picker=el(body,'div','life-day-picker');btn(picker,'前一天',()=>this.openDay(window.moment(date).subtract(1,'day').format('YYYY-MM-DD')),'life-btn is-quiet','chevron-left');const input=el(picker,'input','');input.type='date';input.value=date;input.setAttribute('aria-label','选择记录日期');input.addEventListener('change',()=>{if(validDay(input.value))this.openDay(input.value);});btn(picker,'后一天',()=>this.openDay(window.moment(date).add(1,'day').format('YYYY-MM-DD')),'life-btn is-quiet','chevron-right');btn(picker,'今天',()=>this.openDay(localDay()),'life-btn is-quiet');const groups=this.plugin.journals.day(date);const grid=el(body,'div','life-day-grid');for(const [kind,cfg] of Object.entries(JOURNALS)){const section=el(grid,'article','life-day-section');const head=el(section,'header','life-journal-meta');icon(head,cfg.icon);el(head,'h2','',cfg.title);const notes=groups[kind]||[];el(section,'p','life-status',notes.length?notes.length+' 篇记录':'尚未记录');for(const note of notes){const item=el(section,'div','life-day-note');el(item,'h3','',note.name);const preview=el(item,'p','life-journal-excerpt','正在加载摘要…');const file=this.app.vault.getAbstractFileByPath(note.path);this.app.vault.cachedRead(file).then(raw=>{if(preview.isConnected)preview.textContent=journalExcerpt(journalText(raw),'',140)||'这篇还没有正文。';}).catch(err=>{if(preview.isConnected)preview.textContent='读取失败：'+err.message;});btn(item,'打开记录',()=>this.openFile(note.path),'life-btn is-primary is-small','pen-line');}if(!notes.length||kind!=='journal')btn(section,notes.length?'再记一篇':'写'+cfg.title,()=>this.writeJournal(kind,date),'life-btn is-quiet','plus');btn(section,'浏览全部'+cfg.title,()=>this.navigate(kind),'life-btn is-quiet is-small');}}

 projectCards(body){const grid=el(body,'div','life-project-grid');for(const p of PROJECTS){const card=el(grid,'article','life-project-card');card.dataset.tone=p.tone;icon(el(card,'div','life-project-icon'),p.icon);el(card,'div','life-project-label',p.label);el(card,'h3','',p.title);el(card,'p','',p.text);const footer=el(card,'div','life-project-footer');btn(footer,'进入工作台',()=>this.navigate(p.id),'life-project-link','arrow-up-right');}}
 projects(body){this.heading(body,'Projects','把长期方向，落到具体的学习、研究与工作。');this.projectCards(body);const others=this.panel(body,'其他项目与生活');this.noteList(others,[['数学建模教培','Agent/3-协作/项目待办/数学建模教培.md'],['个人网站与数据','Agent/3-协作/项目待办/个人网站与数据.md'],['AI 与设备工作流','Agent/3-协作/项目待办/AI与设备工作流.md'],['生活与行政','Agent/3-协作/项目待办/生活与行政.md']].map(([name,path])=>({name,path})),'folder');}
 collection(body,kind){const cfg=COLLECTIONS[kind];if(!cfg)return;const h=this.heading(body,cfg.title,cfg.sub);if(['blog','reading','experience','handbook','blux'].includes(kind))btn(h,`新建${cfg.createTitle||cfg.title}`,()=>this.create(kind),'life-btn is-primary','plus');if(kind==='reading'){const links=el(body,'div','life-toolbar');btn(links,'阅读与书单',()=>this.openFile('读书笔记/README.md'),'life-btn is-quiet','list');}if(kind==='journal')btn(h,'写今天',()=>this.daily(),'life-btn is-primary','pen-line');if(['courses','blux'].includes(kind)){const p=PROJECTS.find(p=>p.id===kind);const tools=el(body,'div','life-toolbar');btn(tools,'查看项目待办',()=>this.readFile(p.task,kind),'life-btn is-quiet','list-checks');btn(tools,'工作台笔记',()=>this.readFile(p.path,kind),'life-btn is-quiet','notebook');if(kind==='blux')btn(tools,'架构图',()=>this.openFile('Blux架构图.canvas'),'life-btn is-quiet','workflow');}
 const toolbar=el(body,'div','life-toolbar');const search=el(toolbar,'input','life-search');search.type='search';search.placeholder=`搜索${cfg.title}标题…`;search.setAttribute('aria-label',`搜索${cfg.title}`);search.value=this.query;const list=el(body,'div','life-panel life-panel-body');const update=()=>{list.empty();const all=this.snapshot.collections[kind]||[];const q=this.query.trim().toLowerCase();const filtered=all.filter(n=>n.name.toLowerCase().includes(q));el(list,'div','life-status',`${filtered.length} 篇${q?'匹配笔记':''}`);this.noteList(list,filtered.slice(0,this.limit),cfg.icon);if(filtered.length>this.limit)btn(list,`再显示 ${Math.min(40,filtered.length-this.limit)} 篇`,()=>{this.limit+=40;update();},'life-btn is-quiet');};search.addEventListener('input',()=>{this.query=search.value;this.limit=40;update();});update();}
 noteList(parent,notes,symbol){if(!notes.length){el(parent,'div','life-empty','还没有内容。下一篇，从这里开始。');return;}for(const n of notes){const row=el(parent,'button','life-note-row');row.type='button';icon(el(row,'span','life-note-icon'),symbol);const info=el(row,'span','life-note-info');el(info,'span','life-note-title',n.name);el(info,'span','life-note-meta',n.mtime?`${fmtTime(n.mtime)} 编辑 · ${n.path.split('/').slice(0,-1).join('/')}`:n.path.split('/').slice(0,-1).join('/'));icon(el(row,'span','life-note-arrow'),'arrow-up-right');row.addEventListener('click',()=>this.readFile(n.path).catch(report));}}
 now(body){const h=this.heading(body,'Now','方向、取舍，以及仍在生长的问题。');btn(h,'编辑 Now',()=>this.openFile('Now.md'),'life-btn is-quiet','pencil');const target=this.panel(body,'我的路线');this.markdown(target,'Now.md');}
 rotation(body){this.heading(body,'PhD 轮转','在真实的研究中，找到值得追问的问题。');const tools=el(body,'div','life-toolbar');btn(tools,'轮转与选题待办',()=>this.readFile('Agent/3-协作/项目待办/博士轮转与选题.md','rotation'),'life-btn is-primary','list-checks');btn(tools,'轮转主页',()=>this.readFile('1-Projects/PhD轮转.md','rotation'),'life-btn is-quiet','notebook');const g=el(body,'div','life-detail-grid');const lab=this.panel(g,'叶组科研');this.noteList(lab,[['科研总入口','Agent/3-协作/项目待办/叶组科研.md'],['选题','Agent/3-协作/项目待办/叶组科研/选题.md'],['数据探索','Agent/3-协作/项目待办/叶组科研/数据探索.md'],['跑轮','Agent/3-协作/项目待办/叶组科研/跑轮.md'],['叶智文论文阅读','Now/读完Zhiwen_Ye的papers/README.md']].map(([name,path])=>({name,path})),'orbit');const phd=this.panel(g,'培养与资源');this.noteList(phd,[['博士规划','2-Areas/学业/博士规划/西湖&SMART联培博士/西湖&SMART联培博士.md'],['导师资料','Agent/3-协作/SMART导师卡/README.md'],['SMART 实验设施','SMART实验设施.md']].map(([name,path])=>({name,path})),'graduation-cap');}
 reader(body){const f=this.app.vault.getAbstractFileByPath(this.previewPath);const head=this.heading(body,f?.basename||'笔记','');btn(head,'返回列表',()=>this.navigate(this.previousRoute||'home'),'life-btn is-quiet','arrow-left');btn(head,'在 Obsidian 中编辑',()=>this.openFile(this.previewPath),'life-btn is-primary','pencil');const target=el(body,'article','life-panel life-panel-body life-reader markdown-rendered');this.markdown(target,this.previewPath);}
 async markdown(target,path){try{const file=this.app.vault.getAbstractFileByPath(path);if(!file)throw new Error(`未找到 ${path}`);const content=await this.app.vault.cachedRead(file);if(!target.isConnected)return;const body=content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/,'');await MarkdownRenderer.render(this.app,body,target,path,this.renderComponent);target.addEventListener('click',e=>{const a=e.target.closest?.('a.internal-link');if(a){e.preventDefault();e.stopPropagation();this.app.workspace.openLinkText(a.getAttribute('data-href')||a.getAttribute('href'),path,'tab').catch(report);}},true);}catch(e){el(target,'p','life-error',e.message);}}

 album(body){
  this.heading(body,'相册与附件','图片实际归入相册文件夹；重新被笔记引用后，自动回到附件目录。');
  const tools=el(body,'div','life-image-tools');const search=el(tools,'input','life-search');search.type='search';search.placeholder='搜索图片名、所在目录或引用笔记…';search.setAttribute('aria-label','搜索相册与图片附件');search.value=this.query;
  btn(tools,'重新检查引用',()=>this.refresh(),'life-btn is-quiet','refresh-cw');btn(tools,'整理到相册文件夹',()=>this.plugin.organizeImages(true),'life-btn is-primary','folder-input');const moveStatus=el(body,'div','life-image-progress life-image-move-status');moveStatus.dataset.imageMoveStatus='true';this.updateImageOrganizationStatus();
  const status=el(body,'div','life-image-progress');status.setAttribute('role','status');status.setAttribute('aria-live','polite');const message=el(status,'p','life-status','正在检查图片引用…');const bar=el(status,'progress','');bar.max=100;bar.value=0;
  const target=el(body,'div','life-image-results'),generation=this.feedGeneration;let result=null;
  search.addEventListener('input',()=>{this.query=search.value;this.imageLimit=40;if(result)this.imageResults(target,result);});
  this.plugin.scanImages(p=>{if(status.isConnected){bar.value=p.percent;message.textContent='检查引用 '+p.done+'/'+p.total+' · '+p.percent+'% · 已用 '+Math.round(p.elapsedMs/1000)+' 秒';}}).then(scan=>{if(generation!==this.feedGeneration||!target.isConnected)return;result=scan;bar.value=scan.total?Math.round(scan.scanned/scan.total*100):100;message.textContent='已处理 '+scan.scanned+'/'+scan.total+' 份笔记与画布 · '+new Date(scan.generatedAt).toLocaleTimeString('zh-CN',{hour12:false});this.imageResults(target,scan);}).catch(err=>{if(status.isConnected){message.textContent='检查失败：'+err.message;bar.removeAttribute('value');}});
 }

 updateImageOrganizationStatus(){
  const node=this.contentEl.querySelector('[data-image-move-status]');if(!node)return;node.empty();const status=this.plugin.settings.imageOrganizeStatus;
  if(!status){el(node,'p','life-status',this.plugin.settings.physicalAlbums?'实体相册自动整理已开启。':'点击“整理到相册文件夹”，开始实际迁移并开启后续自动整理。');return;}
  const running=['scanning','moving','planned','renaming','verifying'].includes(status.phase)||!!this.plugin.imageOrganizing;
  el(node,'p','life-status',running?'正在整理图片 '+(status.done||0)+'/'+(status.total||0)+' · 已用 '+Math.round((status.elapsedMs||0)/1000)+' 秒':status.phase==='failed'?'整理未完成：'+status.message:'本次移动 '+(status.movedCount||0)+' 张'+(status.errorCount?' · '+status.errorCount+' 项未完成':'')+(status.warningCount?' · '+status.warningCount+' 项链接待核对':'')+' · 实体相册自动整理'+(this.plugin.settings.physicalAlbums?'已开启':'已关闭'));
  if(running){const progress=el(node,'progress','');progress.max=100;if(typeof status.percent==='number')progress.value=status.percent;if(status.current)el(node,'p','life-status',status.current);}
  if(status.lastMovedCount)el(node,'p','life-status','上次实际移动 '+status.lastMovedCount+' 张 · '+fullTime(status.lastMovedAt));
  if(status.errors?.length||status.warnings?.length){const detail=el(node,'details','');el(detail,'summary','','查看未完成项目');for(const error of [...(status.errors||[]),...(status.warnings||[])])el(detail,'p','life-status',(error.path||'')+' '+error.message);}
 }
 imageNote(path){return this.plugin.settings?.imageNotes?.[path]||'';}
 async saveImageNote(path,note){this.plugin.settings.imageNotes=this.plugin.settings.imageNotes||{};const value=String(note||'').trim();if(value)this.plugin.settings.imageNotes[path]=value;else delete this.plugin.settings.imageNotes[path];await this.plugin.saveState?.();}
 async renameImage(file,name){
  const oldPath=file.path;let nextName=String(name||'').trim();if(!nextName)throw Error('图片名称不能为空。');if(/[\\/:*?"<>|]/.test(nextName))throw Error('图片名称不能包含路径分隔符或系统保留字符。');
  const ext=oldPath.match(/\.[^.]+$/)?.[0]||'';if(!/\.[^.]+$/.test(nextName)&&ext)nextName+=ext;const dir=oldPath.includes('/')?oldPath.slice(0,oldPath.lastIndexOf('/')):'';const nextPath=dir?dir+'/'+nextName:nextName;if(nextPath===oldPath)return;
  const source=this.app.vault.getAbstractFileByPath(oldPath);if(!source)throw Error('图片文件已不存在，请刷新相册。');if(this.app.fileManager?.renameFile)await this.app.fileManager.renameFile(source,nextPath);else await this.app.vault.rename(source,nextPath);
  file.path=nextPath;file.name=nextName;this.plugin.settings.imageNotes=this.plugin.settings.imageNotes||{};if(this.plugin.settings.imageNotes[oldPath]){this.plugin.settings.imageNotes[nextPath]=this.plugin.settings.imageNotes[oldPath];delete this.plugin.settings.imageNotes[oldPath];}await this.plugin.saveState?.();
 }
 async trashImage(file){const source=this.app.vault.getAbstractFileByPath(file.path);if(!source)throw Error('图片文件已不存在，请刷新相册。');await this.app.vault.trash(source,false);if(this.plugin.settings?.imageNotes)delete this.plugin.settings.imageNotes[file.path];await this.plugin.saveState?.();}
 openImagePreview(file,items){new ImagePreviewModal(this,file,items).open();}
 imageResults(target,result){
  target.empty();const counts={album:0,referenced:0,uncertain:0,all:result.images.length};for(const file of result.images){if(file.state==='referenced')counts.referenced++;else counts.album++;if(file.state==='uncertain')counts.uncertain++;}
  const tabs=el(target,'div','life-image-tabs');tabs.setAttribute('aria-label','图片分类');for(const [key,label] of [['album','相册'],['referenced','笔记附件'],['uncertain','待核对'],['all','全部图片']]){const button=btn(tabs,label+' · '+counts[key],()=>{this.imageFilter=key;this.imageLimit=40;this.imageResults(target,result);},'life-btn '+(this.imageFilter===key?'is-primary':'is-quiet'));if(this.imageFilter===key)button.setAttribute('aria-current','page');}
  if(!result.complete){const warning=el(target,'div','life-image-warning');el(warning,'p','',result.errors.length+' 处引用检查未完成。没有已知引用的图片暂列为“待核对”，请先核对来源再决定清理。');const details=el(warning,'details','');el(details,'summary','','查看未完成检查的来源');for(const err of result.errors){const row=el(details,'div','life-image-error');if(err.path)btn(row,err.path,()=>this.openFile(err.path),'life-btn is-quiet is-small');else el(row,'strong','','未完成部分');el(row,'span','life-status',err.message);}}
  const note=this.imageFilter==='referenced'?'这些图片已有笔记引用，展开卡片可查看来源。':this.imageFilter==='uncertain'?'引用关系尚不明确，这些图片需要核对。':'相册集中展示无引用或引用待核对的图片。复制嵌入链接，粘贴进笔记后会自动归入附件。';el(target,'p','life-status',note);
  const terms=this.query.trim().toLowerCase().split(/\s+/).filter(Boolean);const list=result.images.filter(file=>(this.imageFilter==='all'||(this.imageFilter==='album'?file.state!=='referenced':file.state===this.imageFilter))&&terms.every(term=>(file.path+' '+file.refs.map(ref=>ref.path).join(' ')).toLowerCase().includes(term))).sort((a,b)=>b.mtime-a.mtime||a.path.localeCompare(b.path));
  el(target,'p','life-status',list.length+' 张'+(terms.length?'匹配图片':' · 最近修改的在前'));if(!list.length){el(target,'div','life-empty',terms.length?'没有匹配的图片。':'这里暂时没有图片。');return;}
  const grid=el(target,'div','life-image-grid');for(const file of list.slice(0,this.imageLimit))this.imageCard(grid,file,list);
  if(list.length>this.imageLimit)btn(target,'继续浏览 · 还有 '+(list.length-this.imageLimit)+' 张',()=>{this.imageLimit+=40;this.imageResults(target,result);},'life-btn is-quiet');
 }
 imageCard(parent,file,items){
  const card=el(parent,'article','life-image-card');card.dataset.state=file.state;
  const preview=el(card,'button','life-image-preview');preview.type='button';preview.setAttribute('aria-label','打开图片 '+file.name);
  const source=this.app.vault.getAbstractFileByPath(file.path);if(source){const img=el(preview,'img','');img.src=this.app.vault.getResourcePath(source);img.alt=file.name;img.loading='lazy';img.addEventListener('error',()=>{img.remove();icon(preview,'image-off');el(preview,'span','','暂无法预览，点击打开');});}else{icon(preview,'image-off');el(preview,'span','','文件暂不可用。');}preview.addEventListener('click',()=>{try{this.openImagePreview(file,items);}catch(error){report(error);}});
  const info=el(card,'div','life-image-info');const badges=el(info,'div','life-image-badges');el(badges,'span','life-image-state',file.state==='referenced'?'已被引用':file.state==='uncertain'?'待核对':'无笔记引用');el(badges,'span','life-status',file.size>=1048576?(file.size/1048576).toFixed(1)+' MB':Math.ceil(file.size/1024)+' KB');
  el(info,'h3','',file.name);el(info,'p','life-image-path',file.path);if(file.mtime)el(info,'p','life-status','修改于 '+fullTime(file.mtime));
  const actions=el(info,'div','life-image-actions');btn(actions,'打开图片',()=>this.openFile(file.path),'life-btn is-quiet is-small','expand');btn(actions,'复制嵌入链接',async()=>{await navigator.clipboard.writeText('![['+file.path+']]');new Notice('已复制图片嵌入链接，粘贴到笔记即可复用');},'life-btn is-quiet is-small','copy');
  if(file.refs.length){const refs=el(info,'details','life-image-refs');el(refs,'summary','',file.refs.length+' 篇引用来源');for(const ref of file.refs)btn(refs,ref.name||ref.path,()=>this.openFile(ref.path),'life-btn is-quiet is-small');}
 }

 system(body){this.heading(body,'系统与插件','让工具各司其职，内容始终留在自己的笔记里。');const plugins=[
 {id:'dr-shi-life',name:'Dr.Shi Life',desc:'独立前端、任务交互、分类浏览与快速创建。',action:()=>this.navigate('home'),label:'打开首页'},
 {id:'homepage',name:'Homepage',desc:'将启动入口和主页按钮接到 Life 前端。',action:()=>this.plugin.runCommand('homepage:open-homepage'),label:'打开主页'},
 
 {id:'calendar',name:'Calendar',desc:'日期导航与现有日记系统。',action:()=>this.calendar(),label:'打开日历'},
 {id:'obsidian-excalidraw-plugin',name:'Excalidraw',desc:'保留现有图示与手绘的原生编辑体验。',action:()=>this.openDrawing(),label:'打开绘图'},
 {id:'custom-font-loader',name:'Custom Font Loader',desc:'保留笔记字体；Life 界面使用清晰的系统字体。',action:()=>this.readFile('Obsidian/系统与附件.md','system'),label:'字体与附件'}
 ];const grid=el(body,'div','life-plugin-grid');for(const p of plugins){const card=el(grid,'article','life-plugin-card');const header=el(card,'header','');const on=!!this.app.plugins?.plugins?.[p.id];el(header,'span','life-plugin-indicator '+(on?'is-on':'is-off'),on?'已启用':'未启用');el(card,'h3','',p.name);el(card,'p','',p.desc);const action=btn(card,p.label,p.action,'life-btn is-quiet is-small');if(!on){action.disabled=true;action.title='请在 Obsidian 设置中启用该插件';}}
 const agent=this.panel(body,'Agent 与使用说明');this.noteList(agent,[['Agent 协作入口','Agent/Agent入口.md'],['协作规范','Agent/协作规则.md'],['Life 前端使用说明','Obsidian/首页使用说明.md']].map(([name,path])=>({name,path})),'sparkles');

 this.section(body,'图片与附件');const images=this.app.vault.getFiles().filter(f=>isImagePath(f.path));el(body,'p','life-status',images.length+' 张图片 · 根据笔记引用关系自动分类');const links=el(body,'div','life-toolbar');btn(links,'查看相册',()=>{this.imageFilter='album';this.navigate('album');},'life-btn is-primary','images');btn(links,'查看笔记附件',()=>{this.imageFilter='referenced';this.navigate('album');},'life-btn is-quiet','paperclip');btn(links,'附件目录与说明',()=>this.readFile('Obsidian/系统与附件.md','system'),'life-btn is-quiet','folder');}
 async openDrawing(){const f=this.app.vault.getMarkdownFiles().find(f=>f.path.startsWith('Excalidraw/')&&f.name.endsWith('.excalidraw.md'));if(!f)throw new Error('Excalidraw 目录没有可打开的绘图。');await this.openFile(f.path);}
}

class LifeSettings extends PluginSettingTab {
 constructor(app,plugin){super(app,plugin);this.plugin=plugin;}
 display(){const c=this.containerEl;c.empty();el(c,'h2','','Dr.Shi Life');el(c,'p','','首页直接连接现有笔记。待办卡片独立保存，产出自动归入对应主题。');new Setting(c).setName('启动时打开 Life').setDesc('保留当前其他标签页；Homepage 插件也可调用“打开人生管理首页”命令。').addToggle(t=>t.setValue(this.plugin.settings.openOnStartup).onChange(async v=>{this.plugin.settings.openOnStartup=v;await this.plugin.saveState();}));new Setting(c).setName('日历点击展示当天三类记录').setDesc('日历圆点仍只来自日常日记；关闭后恢复 Calendar 原本的日期点击行为。').addToggle(t=>t.setValue(this.plugin.settings.calendarDayOverview).onChange(async value=>{this.plugin.settings.calendarDayOverview=value;await this.plugin.saveState();this.plugin.bindCalendar();}));new Setting(c).setName('自动整理图片到相册文件夹').setDesc('无引用图片移入相册，待核对图片单独存放；被引用后移回附件目录。保留迁移记录，不删除文件。').addToggle(t=>t.setValue(!!this.plugin.settings.physicalAlbums).onChange(async value=>{this.plugin.settings.physicalAlbums=value;await this.plugin.saveState();if(value)this.plugin.queueImageOrganization();else clearTimeout(this.plugin.imageOrganizationTimer);}));new Setting(c).setName('打开人生管理首页').addButton(b=>b.setButtonText('打开').onClick(()=>this.plugin.activate()));}
}
module.exports = class DrShiLife extends Plugin {
 async onload(){this.imageDisposed=false;this.settings=Object.assign({openOnStartup:true,drafts:{},calendarDayOverview:true,physicalAlbums:false,imageNotes:{}},await this.loadData());this.settings.drafts=this.settings.drafts||{};this.settings.imageNotes=this.settings.imageNotes||{};this.private={...PRIVATE_DEFAULTS};try{const raw=await this.app.vault.adapter.read((this.manifest?.dir||this.app.vault.configDir+'/plugins/dr-shi-life')+'/private.json');Object.assign(this.private,JSON.parse(raw));}catch(_){}this.data=new LifeData(this.app);this.todos=new TodoData(this.app);this.collections=new CollectionData(this.app);this.images=new ImageData(this.app);this.settings.imageMoveLedger=this.settings.imageMoveLedger||[];this.organizer=new ImageOrganizer(this.app,{ledger:this.settings.imageMoveLedger,saveLedger:()=>this.saveState(),attachmentRoot:"a"});this.journals=new JournalData(this.app,{legacyPhd:this.private.legacyPhdPath,getDailySettings:()=>this.app.internalPlugins?.plugins?.['daily-notes']?.instance?.options||{folder:'日志',format:'YYYY/MM/YYYY-MM-DD',template:'Obsidian/日记模板'},formatDate:(date,format)=>window.moment(date,'YYYY-MM-DD',true).format(format)});this.calendarBindings=new Map();this.diaryBridges=new Map();this.registerView(VIEW,leaf=>new LifeView(leaf,this));this.addCommand({id:'open',name:'打开人生管理首页',callback:()=>this.activate()});this.addCommand({id:'scratch',name:'随手记：随便记点什么',callback:()=>this.activate('scratch')});this.addCommand({id:'collect',name:'信息收集：保存文章与网页',callback:()=>this.activate('collect')});this.addCommand({id:'maxim',name:'箴言：记下一句话',callback:()=>this.activate('maxim')});this.addCommand({id:'organize-images',name:'整理图片到相册文件夹',callback:()=>this.organizeImages(true).catch(report)});this.addCommand({id:'album',name:'打开相册与图片附件',callback:()=>this.activate('album')});this.addCommand({id:'reading',name:'打开读书笔记',callback:()=>this.activate('reading')});for(const kind of ['journal','phd','love'])this.addCommand({id:kind,name:'打开'+JOURNALS[kind].title,callback:()=>this.activate(kind)});this.addCommand({id:'day',name:'查看今天的三类记录',callback:()=>this.activateDay(localDay())});this.addRibbonIcon('compass','Dr.Shi · Life',()=>this.activate());this.addSettingTab(new LifeSettings(this.app,this));this.registerObsidianProtocolHandler('dr-shi-life',params=>{if(params.section==='day'){this.activateDay(validDay(params.date)?params.date:localDay()).catch(report);}else this.activate(NAV.some(n=>n[0]===params.section)?params.section:'home').catch(report);});this.registerMarkdownCodeBlockProcessor('dr-shi-life',(_source,element)=>{const box=el(element,'div','life-modal');el(box,'h2','','Dr.Shi · Life');el(box,'p','','打开你的任务、日记、写作与项目工作台。');btn(box,'打开人生管理系统',()=>this.activate(),'life-btn is-primary','compass');});this.installJournalIntegration();this.registerEvent(this.app.metadataCache.on('resolved',()=>{this.queueImageOrganization();for(const leaf of this.app.workspace.getLeavesOfType(VIEW)){if(leaf.view?.route==='album')leaf.view.scheduleRefresh();}}));this.app.workspace.onLayoutReady(()=>{this.queueJournalIntegration();this.queueImageOrganization();if(this.settings.openOnStartup)this.activate().catch(report);});}



 queueImageOrganization(delay=35000){
  if(!this.settings?.physicalAlbums||this.imageDisposed||this.imageOrganizing)return;
  clearTimeout(this.imageOrganizationTimer);this.imageOrganizationTimer=setTimeout(()=>{
   // 图片整理要读全库，跑起来会卡；正在用待办三视图（最近一分钟有操作）就往后推。
   const busy=this.app.workspace.getLeavesOfType(VIEW).some(l=>['todo','timeline','matrix'].includes(l.view?.route)&&Date.now()-(l.view?.lastInteraction||0)<60000);
   if(busy)return this.queueImageOrganization(60000);this.organizeImages(false).catch(report);},delay);
 }
 saveImageProgress(){if(this.imageProgressSave)return this.imageProgressSave;this.imageProgressSave=this.saveState().catch(report).finally(()=>{this.imageProgressSave=null;});return this.imageProgressSave;}
 paintImageOrganization(){for(const leaf of this.app.workspace.getLeavesOfType(VIEW))leaf.view?.updateImageOrganizationStatus?.();}
 async organizeImages(explicit=false){
  if(this.imageOrganizing)return this.imageOrganizing;if(!explicit&&!this.settings.physicalAlbums)return;
  clearTimeout(this.imageOrganizationTimer);
  const previous=this.settings.imageOrganizeStatus||{};
  this.imageOrganizing=(async()=>{
   if(explicit){this.settings.physicalAlbums=true;await this.saveState();}
   const start=Date.now();this.settings.imageOrganizeStatus={phase:'scanning',done:0,total:0,updated:new Date().toISOString(),lastMovedCount:previous.lastMovedCount,lastMovedAt:previous.lastMovedAt};this.paintImageOrganization();
   try{
    const config=JSON.parse(await this.app.vault.adapter.read(this.app.vault.configDir+'/app.json'));if(config.alwaysUpdateLinks!==true)throw Error('需要先在 Obsidian 设置中开启“自动更新内部链接”，才能移动图片。');
    await this.organizer.reconcile();
    const scan=await this.scanImages(p=>{if(this.imageDisposed)return;Object.assign(this.settings.imageOrganizeStatus,p,{phase:'scanning'});this.paintImageOrganization();});
    if(this.imageDisposed)throw Error('应用正在重新加载，尚未开始的移动已取消。');
    for(const dir of ['相册','相册/待核对'])if(!this.app.vault.getAbstractFileByPath(dir)){try{await this.app.vault.createFolder(dir);}catch(err){if(!this.app.vault.getAbstractFileByPath(dir))throw err;}}
    let lastSave=0;const result=await this.organizer.organize(scan,{includeRecent:explicit,shouldStop:()=>this.imageDisposed,onprogress:p=>{Object.assign(this.settings.imageOrganizeStatus,p,{phase:'moving',updated:new Date().toISOString()});if(Date.now()-lastSave>10000||p.done===p.total){lastSave=Date.now();this.saveImageProgress();}this.paintImageOrganization();}});
    const warnings=result.moved.filter(item=>item.warning).map(item=>({path:item.to,message:'图片已移动，但链接更新返回异常，请核对引用。'}));
    this.settings.imageOrganizeStatus={phase:result.errors.length||warnings.length?'partial':'complete',warnings,warningCount:warnings.length,done:result.moved.length+result.skipped.length+result.errors.length,total:result.moved.length+result.skipped.length+result.errors.length,movedCount:result.moved.length,errorCount:result.errors.length,errors:capList(result.errors),skipped:capList(result.skipped),skippedTotal:result.skipped.length,elapsedMs:Date.now()-start,updated:new Date().toISOString(),lastMovedCount:result.moved.length||previous.lastMovedCount,lastMovedAt:result.moved.length?new Date().toISOString():previous.lastMovedAt};await this.saveState();
    if(explicit||result.moved.length||result.errors.length)new Notice('图片整理：已移动 '+result.moved.length+' 张'+(result.errors.length?'，'+result.errors.length+' 项待处理':''));return result;
   }catch(err){this.settings.imageOrganizeStatus={phase:'failed',message:err.message,updated:new Date().toISOString(),lastMovedCount:previous.lastMovedCount,lastMovedAt:previous.lastMovedAt};await this.saveState();throw err;}
  })();
  try{return await this.imageOrganizing;}finally{this.imageOrganizing=null;this.paintImageOrganization();for(const leaf of this.app.workspace.getLeavesOfType(VIEW))if(leaf.view?.route==='album')leaf.view.scheduleRefresh();}
 }
 async scanImages(listener){
  this.imageListeners=this.imageListeners||new Set();if(listener)this.imageListeners.add(listener);
  if(!this.imageScanPromise){let lastSaved=0;this.imageScanPromise=this.images.scan({onscan:p=>{if(this.imageDisposed)return;this.imageScanProgress=p;for(const fn of this.imageListeners){try{fn(p);}catch{}}if(Date.now()-lastSaved>10000||p.done===p.total){lastSaved=Date.now();this.settings.imageScanStatus={phase:'checking',...p,updated:new Date().toISOString()};this.saveImageProgress();}}}).then(result=>{if(this.imageDisposed)return result;this.settings.imageScanStatus={phase:result.complete?'complete':'partial',done:result.scanned,total:result.total,images:result.images.length,errors:capList(result.errors),errorTotal:result.errors.length,updated:new Date().toISOString()};this.saveState().catch(report);return result;}).catch(err=>{if(this.imageDisposed)throw err;this.settings.imageScanStatus={phase:'failed',message:err.message,updated:new Date().toISOString()};this.saveState().catch(report);throw err;}).finally(()=>{this.imageScanPromise=null;});}
  if(listener&&this.imageScanProgress)listener(this.imageScanProgress);
  try{return await this.imageScanPromise;}finally{if(listener)this.imageListeners.delete(listener);}
 }
 async activateDay(date){if(!validDay(date))throw Error('无效日期。');await this.activate('day');const leaf=this.app.workspace.getLeavesOfType(VIEW)[0];if(leaf?.view instanceof LifeView)leaf.view.openDay(date);}
 installJournalIntegration(){this.registerEvent(this.app.workspace.on('layout-change',()=>this.queueJournalIntegration()));this.registerEvent(this.app.workspace.on('file-open',()=>this.queueJournalIntegration()));this.registerEvent(this.app.workspace.on('calendar:open',()=>this.queueJournalIntegration()));for(const event of ['create','modify','delete','rename'])this.registerEvent(this.app.vault.on(event,(file,oldPath)=>{this.journals.invalidate(file?.path);this.images.invalidate(file?.path);if(oldPath)this.images.invalidate(oldPath);if(oldPath)this.journals.invalidate(oldPath);const changed=file?.path||oldPath||'',ownTodo=/^(?:待办|SnC\/待办)\//.test(changed);if(!ownTodo&&/\.(?:md|canvas|base|html?|css|png|jpe?g|gif|webp|svg|bmp|tiff?|avif|heic)$/i.test(changed))this.queueImageOrganization();this.queueJournalIntegration();}));}
 queueJournalIntegration(){clearTimeout(this.journalIntegrationTimer);this.journalIntegrationTimer=setTimeout(()=>{this.bindCalendar();this.refreshDiaryBridges();},100);}
 bindCalendar(){const leaves=this.app.workspace.getLeavesOfType('calendar');const live=new Set(leaves.map(l=>l.view));for(const view of this.calendarBindings.keys())if(!live.has(view))this.calendarBindings.delete(view);for(const leaf of leaves){const view=leaf.view,cal=view.calendar;if(!cal?.$set||typeof view.openOrCreateDailyNote!=='function')continue;const existing=this.calendarBindings.get(view);if(existing?.calendar===cal){if(!this.settings.calendarDayOverview){cal.$set({onClickDay:existing.original});this.calendarBindings.delete(view);}continue;}if(!this.settings.calendarDayOverview)continue;const original=view.openOrCreateDailyNote;const handler=(date,inNewSplit)=>{if(inNewSplit)return original.call(view,date,inNewSplit);const day=date?.format?.('YYYY-MM-DD');if(validDay(day))this.activateDay(day).catch(report);else original.call(view,date,inNewSplit);};cal.$set({onClickDay:handler});this.calendarBindings.set(view,{calendar:cal,original});}}
 refreshDiaryBridges(){const leaves=this.app.workspace.getLeavesOfType('markdown');const live=new Set(leaves.map(l=>l.view));for(const [view,node] of this.diaryBridges){if(!live.has(view)){node.remove();this.diaryBridges.delete(view);}}for(const leaf of leaves){const view=leaf.view,file=view.file;const date=file?.path.startsWith('日志/')?journalDateFromFile(file):null;let node=this.diaryBridges.get(view);if(!date){if(node){node.remove();this.diaryBridges.delete(view);}continue;}if(node?.dataset.path===file.path&&node.isConnected)continue;if(node)node.remove();node=el(view.contentEl,'div','life-journal-bridge');node.dataset.path=file.path;node.setAttribute('aria-label','同一天的日记快捷入口');el(node,'span','',date);btn(node,'当天三类记录',()=>this.activateDay(date),'life-btn is-quiet is-small','calendar-days');btn(node,'读博日记',()=>this.activate('phd'),'life-btn is-quiet is-small','graduation-cap');btn(node,'恋爱日记',()=>this.activate('love'),'life-btn is-quiet is-small','heart');view.contentEl.prepend(node);this.diaryBridges.set(view,node);}}

 runCommand(id){const command=this.app.commands?.commands?.[id];if(!command)return false;return this.app.commands.executeCommandById(id);}
 getDraft(key){return this.settings.drafts[key];}
 setDraft(key,value){if(value===null||value==='')delete this.settings.drafts[key];else this.settings.drafts[key]=value;clearTimeout(this.draftTimer);this.draftTimer=setTimeout(()=>this.saveState().catch(report),300);}
 saveState(){clearTimeout(this.draftTimer);this.saveQueue=(this.saveQueue||Promise.resolve()).catch(()=>{}).then(()=>this.saveData(this.settings));return this.saveQueue;}
 async activate(route="home"){if(this.opening)return this.opening;this.opening=(async()=>{let leaf=this.app.workspace.getLeavesOfType(VIEW)[0];if(!leaf){leaf=this.app.workspace.getLeaf('tab');await leaf.setViewState({type:VIEW,active:true});}await this.app.workspace.revealLeaf(leaf);if(leaf.view instanceof LifeView && leaf.view.snapshot) leaf.view.navigate(route);})();try{await this.opening;}finally{this.opening=null;}}
 onunload(){this.imageDisposed=true;clearTimeout(this.imageOrganizationTimer);clearTimeout(this.journalIntegrationTimer);for(const [view,b] of this.calendarBindings||[]){try{if(view.calendar===b.calendar)b.calendar.$set({onClickDay:b.original});}catch{}}for(const node of this.diaryBridges?.values()||[])node.remove();this.journals?.invalidate();this.images?.invalidate();clearTimeout(this.draftTimer);this.saveState().catch(report);this.app.workspace.detachLeavesOfType(VIEW);}
};
