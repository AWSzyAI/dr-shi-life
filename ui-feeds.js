'use strict';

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
