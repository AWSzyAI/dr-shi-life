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
