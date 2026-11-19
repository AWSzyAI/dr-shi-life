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
