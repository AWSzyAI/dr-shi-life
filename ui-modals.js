'use strict';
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
