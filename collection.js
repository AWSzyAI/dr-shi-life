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



