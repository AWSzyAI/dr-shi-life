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
