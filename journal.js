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
