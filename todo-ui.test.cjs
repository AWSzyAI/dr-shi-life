'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const service = require('./todos.js');
const settle = () => new Promise(resolve => setImmediate(resolve));

// A deliberately small DOM harness: actual UI handlers run, including bubbling,
// form validation, disabled buttons, select defaults and modal lifecycle.
// Scroll offsets clamp like native elements; layout boxes are explicit fixtures.
class Node {
 constructor(tag = 'div', doc) {
  this.tagName = tag.toUpperCase();
  this.ownerDocument = doc || {createElement: t => new Node(t, this.ownerDocument)};
  this.children = []; this.events = {}; this.attrs = {}; this.dataset = {};
  this.className = ''; this._text = ''; this._value = ''; this.disabled = false;
  this._scrollLeft = 0; this._scrollTop = 0;
  this.clientWidth = 0; this.scrollWidth = 0; this.clientHeight = 0; this.scrollHeight = 0;
  this.isConnected = true; this.style = {setProperty(k, v) {this[k] = v;}};
  const classes = () => this.className.split(/\s+/).filter(Boolean);
  this.classList = {
   contains: name => classes().includes(name),
   add: (...names) => {this.className = [...new Set([...classes(), ...names])].join(' ');},
   remove: (...names) => {this.className = classes().filter(name => !names.includes(name)).join(' ');},
   toggle: (name, force) => {const on = force === undefined ? !this.classList.contains(name) : !!force; this.classList[on ? 'add' : 'remove'](name); return on;}
  };
 }
 get nextElementSibling() {const c = this.parentElement?.children || []; return c[c.indexOf(this) + 1] || null;}
 get textContent() {return this._text + this.children.map(c => c.textContent).join('');}
 set textContent(value) {this.empty(); this._text = String(value);}
 get value() {return this.tagName === 'SELECT' && !this._value ? this.children[0]?.value || '' : this._value;}
 set value(value) {this._value = String(value);}
 get scrollLeft() {return this._scrollLeft;}
 set scrollLeft(value) {this._scrollLeft = Math.max(0, Math.min(Number(value) || 0, Math.max(0, this.scrollWidth - this.clientWidth)));}
 get scrollTop() {return this._scrollTop;}
 set scrollTop(value) {this._scrollTop = Math.max(0, Math.min(Number(value) || 0, Math.max(0, this.scrollHeight - this.clientHeight)));}
 append(node) {this.insertBefore(node, null);}
 insertBefore(node, reference) {
  if (node === reference) return node;
  assert.ok(reference === null || this.children.includes(reference), 'insertBefore reference must belong to the parent');
  node.remove(); node.parentElement = this; node.isConnected = this.isConnected;
  this.children.splice(reference === null ? this.children.length : this.children.indexOf(reference), 0, node); return node;
 }
 remove() {if (this.parentElement) this.parentElement.children.splice(this.parentElement.children.indexOf(this), 1); this.parentElement = null; this.isConnected = false;}
 getBoundingClientRect() {return {left: 0, top: 0, right: this.clientWidth, bottom: this.clientHeight, width: this.clientWidth, height: this.clientHeight, ...this.rect};}
 empty() {for (const c of this.children) c.parentElement = null; this.children = []; this._text = '';}
 setAttribute(key, value) {this.attrs[key] = String(value);}
 getAttribute(key) {return this.attrs[key] ?? null;}
 addEventListener(type, fn) {(this.events[type] ||= []).push(fn);}
 all() {return this.children.flatMap(c => [c, ...c.all()]);}
 matches(selector) {
  if (selector.includes(',')) return selector.split(',').some(s => this.matches(s.trim()));
  if (selector.startsWith('.')) return this.className.split(/\s+/).includes(selector.slice(1));
  return this.tagName === selector.toUpperCase();
 }
 closest(selector) {return selector.split(',').some(s => this.matches(s.trim())) ? this : this.parentElement?.closest(selector);}
 scoped(selector) {
  const parts = selector.split(',').map(x => x.trim());
  return node => parts.some(part => part.startsWith(':scope > ') ? node.parentElement === this && part.slice(9).split(/(?=\.)/).every(p => node.matches(p)) : part.split(/(?=\.)/).every(p => node.matches(p)));
 }
 querySelector(selector) {return this.all().find(this.scoped(selector));}
 querySelectorAll(selector) {return this.all().filter(this.scoped(selector));}
 contains(node) {return this === node || this.all().includes(node);}
 focus() {this.ownerDocument.activeElement = this;}
 async fire(type, options = {}) {
  if (type === 'click' && this.closest('button')?.disabled) return;
  const event = {target: this, key: '', deltaX: 0, deltaY: 0, deltaMode: 0, defaultPrevented: false,
   preventDefault() {this.defaultPrevented = true;}, stopPropagation() {this.stopped = true;}, ...options};
  const pending = [];
  for (let n = this; n; n = n.parentElement) {
   event.currentTarget = n;
   for (const fn of n.events[type] || []) pending.push(fn(event));
   if (event.stopped || !['click', 'keydown', 'input', 'wheel', 'dragstart', 'dragend', 'dragover', 'drop'].includes(type)) break;
  }
  await Promise.all(pending); await settle(); return event;
 }
 requestSubmit() {
  if (this.all().some(n => n.required && !n.value)) {this.invalid = true; return Promise.resolve();}
  return this.fire('submit');
 }
}

function setup(todos = []) {
 const root = new Node(), opened = [], renders = [], notices = [], errors = [], components = [], clipboard = [];
 const shell = class {};
 class Component {constructor() {components.push(this);} load() {this.loaded = true;} unload() {this.unloaded = true;}}
 class Modal {
  constructor(app) {this.app = app; this.contentEl = new Node('div', root.ownerDocument); this.modalEl = new Node('div', root.ownerDocument);}
  open() {opened.push(this); this.ready = Promise.resolve(this.onOpen()); return this;}
  close() {this.closed = true; this.onClose?.();}
 }
 const module = {exports: {}};
 vm.runInNewContext(fs.readFileSync(__dirname + '/ui.js', 'utf8') + '\nmodule.exports={LifeView,TodoDetailModal,TodoCreateModal};', {
  module, require: name => {assert.equal(name, 'obsidian'); return {
   Plugin: shell, ItemView: shell, Modal, Component, PluginSettingTab: shell,
   Notice: class {constructor(value) {notices.push(value);}}, setIcon() {},
   MarkdownRenderer: {async render(app, text, node, path, component) {renders.push({text, path, component}); node.textContent = text;}}
  };}, __lifeData: require('./data.js'), __todoData: service, __imageOrganizer: {}, __imageData: {}, __collectionData: {}, __journalData: {},
  console: {error: (...args) => errors.push(args)}, setTimeout, clearTimeout, window: {confirm: () => true},
  navigator: {clipboard: {async writeText(value) {clipboard.push(value);}}}
 });
 const writes = [], created = [], drafts = new Map();
 const plugin = {todos: {
  categories: () => ['课程/测试课程', 'Blux', '生活'],
  async setStatus(todo, status) {writes.push({todo, status});},
  async setDue(todo, due) {writes.push({todo, due});},
  async setBucket(todo, bucket) {writes.push({todo, bucket});},
  async setImportance(todo, importance) {writes.push({todo, importance});},
  async setMatrix(todo, values) {writes.push({todo, ...values});},
  async setLabel(todo, label) {writes.push({todo, label});},
  async delete(todo) {writes.push({todo, deleted: true});},
  async deleteCategory(cat) {writes.push({category: cat, folderDeleted: true});},
  async ensureOutput(todo) {return todo.output;},
  async saveNotes(nodes) {writes.push({notes: nodes.map(n => n.id), meta: JSON.parse(JSON.stringify(plugin.todos.mapMeta || {}))});},
  notesPath: '待办/导图节点.json'
 }, private: {displayName: '', bluxBoardUrl: 'https://cloud.example.com/apps/deck/board/13', legacyPhdPath: ''}, getDraft: key => drafts.get(key), setDraft: (key, value) => value === null ? drafts.delete(key) : drafts.set(key, value), async saveState() {}};
 const view = Object.create(module.exports.LifeView.prototype);
 Object.assign(view, {app: {vault: {getAbstractFileByPath: () => null}, workspace: {getLeavesOfType: () => []}}, plugin,
  contentEl: root, todos, route: 'todo', todoDomain: 'all', taskFilter: 'open', todoQuery: '', refreshed: 0,
  async changeTodoDue(todo, due) {writes.push({todo, due}); todo.due = due;},
  async refresh() {this.refreshed++;}, async openFile() {},
  render() {root.empty(); this.route === 'timeline' ? this.timeline(root) : this.route === 'matrix' ? this.matrix(root) : this.todo(root);}
 });
 return {api: module.exports, root, view, plugin, opened, renders, notices, errors, components, writes, created, clipboard};
}

function todo(overrides = {}) {
 return {path: '待办/Blux/测试任务.md', title: '测试任务', summary: '一行简述', detail: '## 完整说明\n仅在详情中显示。',
  category: 'Blux', domain: 'blux', status: 'todo', code: 'CODE-1', due: '', output: 'Agent/2-Agent生成/Blux/测试任务', ...overrides};
}
function button(root, label) {return root.all().find(n => n.tagName === 'BUTTON' && n.textContent === label);}
function field(root, label) {return root.all().find(n => n.tagName === 'LABEL' && n.textContent.startsWith(label))?.children.find(n => ['INPUT', 'SELECT', 'TEXTAREA'].includes(n.tagName));}
function titles(root) {return root.querySelectorAll('.jv-card-title').map(n => n.textContent).sort();}

test('cards keep short summaries and bound long summaries before rendering', () => {
 const s = setup();
 s.view.todoCard(s.root, todo());
 assert.equal(s.root.querySelector('.jv-card-sum').textContent, '一行简述');
 s.root.empty(); s.view.todoCard(s.root, todo({summary: '很长的摘要。'.repeat(80)}));
 const summary = s.root.querySelector('.jv-card-sum');
 assert.ok(summary.textContent.length <= 120, 'summary inserted into the card should be bounded');
 assert.ok(summary.textContent.length > 0);
});
test('every detailed task card shows a real countdown or an explicit undated state', () => {
 const s = setup();
 s.view.todoCard(s.root, todo({title: 'Dated', due: '2099-01-01'}));
 const dated = s.root.querySelector('.jv-time-track');
 assert.equal(dated.getAttribute('aria-valuemax'), '100');
 assert.ok(Number(dated.getAttribute('aria-valuenow')) > 0);
 s.root.empty();
 s.view.todoCard(s.root, todo({title: 'Undated', due: ''}));
 const undated = s.root.querySelector('.jv-time-track');
 assert.equal(undated.getAttribute('aria-valuetext'), '未定');
 assert.equal(undated.getAttribute('aria-valuenow'), null);
 assert.ok(undated.classList.contains('is-undated'));
});
test('todo board uses a single-direction tree with collapsible categories', async () => {
 const s = setup([todo({title: '未完成任务'}), todo({path: 'done.md', title: '已完成任务', status: 'done'})]);
 s.view.render();
 assert.equal(s.root.querySelector('.jv-tree-root').textContent, '待办1 项');
 assert.equal(s.root.querySelectorAll('.jv-mindmap-side').length, 0);
 assert.equal(s.root.querySelectorAll('.jv-tree-branches').length, 1);
 const row = s.root.querySelector('.jv-card-row');
 assert.ok(row);
 assert.equal(row.querySelector('.jv-card-sum'), undefined);
 assert.equal(row.querySelector('.jv-card-time'), undefined);
 const column = s.root.querySelector('.jv-column');
 const toggle = column.querySelector('.jv-col-toggle');
 assert.equal(toggle.getAttribute('aria-expanded'), 'true');
 await toggle.fire('click');
 assert.ok(column.classList.contains('is-collapsed'));
 assert.equal(toggle.getAttribute('aria-expanded'), 'false');
 await toggle.fire('click');
 assert.equal(column.classList.contains('is-collapsed'), false);
 s.view.taskFilter = 'done'; s.view.render();
 const done = s.root.querySelector('.jv-card');
 assert.ok(done.classList.contains('is-done'));
 assert.equal(done.querySelector('.jv-card-open').textContent, '已完成任务');
});

test('todo board keeps scheduling guidance out of the task surface', () => {
 const s = setup([todo()]); let reads = 0;
 s.view.app.vault.getAbstractFileByPath = () => {reads++; return null;};
 s.view.render();
 assert.equal(reads, 0);
 assert.equal(s.root.querySelector('.jv-plan-strip'), undefined);
 assert.equal(s.root.querySelector('.jv-scroll-hint'), undefined);
});
test('domain collapse survives rerender and expands again', async () => {
 const s = setup([todo()]); s.view.render();
 await s.root.querySelector('.jv-mind-domain-toggle').fire('click');
 assert.ok(s.root.querySelector('.jv-mind-domain').classList.contains('is-collapsed'));
 s.view.render();
 assert.ok(s.root.querySelector('.jv-mind-domain').classList.contains('is-collapsed'));
 assert.equal(s.root.querySelector('.jv-mind-domain-toggle').getAttribute('aria-expanded'), 'false');
 await s.root.querySelector('.jv-mind-domain-toggle').fire('click');
 assert.equal(s.root.querySelector('.jv-mind-domain').classList.contains('is-collapsed'), false);
 assert.equal(s.root.querySelector('.jv-mind-domain-toggle').getAttribute('aria-expanded'), 'true');
});
test('completion updates all tree counts and removes empty domains', async () => {
 const s = setup([todo({path:'a.md'}),todo({path:'b.md'}),todo({path:'c.md',category:'生活',domain:'life'})]);s.view.render();
 await cardFor(s.root,'a.md').querySelector('.jv-check').fire('click');
 assert.equal(s.root.querySelector('.jv-tree-count').textContent,'2 项');
 assert.equal(column(s.root,'Blux').querySelector('.jv-col-count').textContent,'1');
 assert.equal(column(s.root,'Blux').closest('.jv-mind-domain').querySelector('.jv-mind-domain-count').textContent,'1');
 await cardFor(s.root,'b.md').querySelector('.jv-check').fire('click');
 assert.equal(s.root.querySelector('.jv-tree-count').textContent,'1 项');
 assert.equal(s.root.querySelectorAll('.jv-mind-domain').length,1);
 await s.view.deleteTodo(s.view.todos.find(t=>t.path==='c.md'));
 assert.equal(s.root.querySelector('.jv-tree-count').textContent,'0 项');
 assert.equal(s.root.querySelectorAll('.jv-mind-domain').length,0);
});
test('task tree preserves native vertical wheel scrolling', async () => {
 const s=setup([todo()]);s.view.render();const cols=s.root.querySelector('.jv-columns');
 Object.assign(cols,{clientWidth:700,scrollWidth:2200});cols.scrollLeft=500;
 const event=await s.root.querySelector('.jv-card-title').fire('wheel',{deltaY:80});
 assert.equal(event.defaultPrevented,false);assert.equal(cols.scrollLeft,500);
});
test('empty filtered columns collapse instead of occupying the board', () => {
 const s = setup([todo({path: 'open.md', title: 'Open'}), todo({path: 'done.md', title: 'Done', category: '生活', domain: 'life', status: 'done'})]);
 s.view.render();
 assert.ok(column(s.root, 'Blux'));
 assert.equal(column(s.root, '生活'), undefined);
});

test('completing a board card updates in place and restores position', async () => {
 const s = setup([todo({path: 'a.md', title: 'A'}), todo({path: 'b.md', title: 'B'})]);
 s.view.refresh = async function(){this.refreshed++;this.render();};
 s.plugin.todos.setStatus = async (entry, status) => {s.view.scheduleRefresh();};
 s.view.render();const cols=s.root.querySelector('.jv-columns'),cards=s.root.querySelector('.jv-cards');Object.assign(cols,{clientWidth:700,scrollWidth:2200});Object.assign(cards,{clientHeight:100,scrollHeight:1000});cols.scrollLeft=500;cards.scrollTop=200;
 await cardFor(s.root, 'a.md').querySelector('.jv-check').fire('click');
 assert.equal(s.view.refreshed, 0);assert.equal(s.root.querySelector('.jv-columns').scrollLeft, 500);assert.equal(s.root.querySelector('.jv-cards').scrollTop, 200);
 assert.equal(s.root.ownerDocument.activeElement.textContent, 'B');assert.equal(s.view.todos[0].status, 'done');
});
test('todo details can move a card to the local vault trash without refreshing the board', async () => {
 const s = setup([todo(), todo({path: 'second.md', title: 'Second'})]);s.view.render();
 const cols=s.root.querySelector('.jv-columns'),cards=s.root.querySelector('.jv-cards');Object.assign(cols,{clientWidth:700,scrollWidth:2200});Object.assign(cards,{clientHeight:100,scrollHeight:1000});cols.scrollLeft=500;cards.scrollTop=200;
 await s.root.querySelector('.jv-card-open').fire('click'); await s.opened[0].ready;
 const remove = button(s.opened[0].contentEl, '删除待办'); await remove.fire('click'); await button(s.opened[0].contentEl, '确认移到回收站').fire('click');
 assert.equal(s.writes[0].deleted, true);assert.equal(s.view.refreshed, 0);assert.equal(s.root.querySelector('.jv-columns').scrollLeft, 500);assert.equal(s.root.querySelector('.jv-cards').scrollTop, 200);assert.equal(cardFor(s.root,'second.md').querySelector('.jv-card-open').textContent,'Second');
});


test('cards only render full Markdown after a user opens the details', async () => {
 const entry = todo({summary: '很长的摘要。'.repeat(80), detail: '## 完整说明\n正文秘密标记\n' + '详细段落\n'.repeat(80)}), s = setup();
 s.view.todoCard(s.root, entry);
 assert.equal(s.renders.length, 0);
 assert.ok(!s.root.textContent.includes('正文秘密标记'));
 await s.root.querySelector('.jv-card-title').fire('click');
 assert.equal(s.opened.length, 1); await s.opened[0].ready;
 assert.equal(s.renders.length, 1);
 assert.equal(s.renders[0].text, entry.detail);
 assert.equal(s.renders[0].path, entry.path);
 assert.ok(s.opened[0].contentEl.textContent.includes(entry.summary));
 s.opened[0].close(); assert.equal(s.components[0].unloaded, true);
});

test('title is a native button and completion controls do not open details', async () => {
 const entry = todo(), s = setup(); s.view.todoCard(s.root, entry);
 const card = s.root.querySelector('article');
 assert.equal(card.tabIndex, -1, 'the article should not add a redundant keyboard tab stop');
 const opener = card.querySelector('.jv-card-open');
 assert.equal(opener.tagName, 'BUTTON'); assert.equal(opener.textContent, entry.title);
 await opener.fire('click');
 assert.equal(s.opened.length, 1); await s.opened[0].ready;
 s.opened[0].close();
 const done = card.querySelector('.jv-check');
 assert.equal(done.getAttribute('aria-label'), '完成：' + entry.title);
 await done.fire('keydown', {key: 'Enter'});
 await done.children.at(-1).fire('click');
 assert.equal(s.opened.length, 1);
 assert.equal(s.writes.length, 1); assert.equal(s.writes[0].status, 'done'); assert.equal(s.view.refreshed, 0);
});
test('todo details expose a native calendar for editing and clearing the deadline', async () => {
 const s = setup(), entry = todo({due: '2027-01-02'}), modal = new s.api.TodoDetailModal(s.view, entry); modal.open(); await modal.ready;
 const form = modal.contentEl.querySelector('.jv-due-editor'), input = field(modal.contentEl, '截止日期');
 assert.equal(input.type, 'date'); assert.equal(input.value, '2027-01-02');
 input.value = '2027-02-03'; await form.requestSubmit();
 assert.deepEqual(s.writes[0].due, '2027-02-03'); assert.equal(modal.closed, true);
 const second = new s.api.TodoDetailModal(s.view, entry); second.open(); await second.ready;
 await button(second.contentEl, '清除日期').fire('click');
 assert.deepEqual(s.writes[1].due, ''); assert.equal(second.closed, true);
});

test('todo details copy a wiki-link citation to the card', async () => {
 const s = setup(), entry = todo(), modal = new s.api.TodoDetailModal(s.view, entry); modal.open(); await modal.ready;
 await button(modal.contentEl, '复制引用').fire('click');
 assert.deepEqual(s.clipboard, ['[[待办/Blux/测试任务|测试任务]]']);
 assert.equal(modal.closed, undefined);
 s.view.app.metadataCache = {fileToLinktext: () => '测试任务'}; s.view.app.vault.getAbstractFileByPath = path => ({path});
 const second = new s.api.TodoDetailModal(s.view, entry); second.open(); await second.ready;
 await button(second.contentEl, '复制引用').fire('click');
 assert.equal(s.clipboard[1], '[[测试任务]]');
});

test('failed completion remains retryable without opening a detail modal', async () => {
 const s = setup(); let attempts = 0;
 s.plugin.todos.setStatus = async () => {attempts++; if (attempts === 1) throw Error('write failed');};
 s.view.todoCard(s.root, todo()); const done = s.root.querySelector('.jv-check');
 await done.fire('click'); assert.equal(done.disabled, false); assert.ok(s.notices.includes('write failed'));
 await done.fire('click'); assert.equal(attempts, 2); assert.equal(s.opened.length, 0);
});

test('domain and status controls filter the actual board and preserve search', async () => {
 const s = setup([
  todo({title: 'Blux open'}), todo({title: 'Blux doing', status: 'doing'}), todo({title: 'Blux done', status: 'done'}),
  todo({title: 'Course waiting', category: '课程/测试课程', domain: 'academic', status: 'waiting'}),
  todo({title: 'Course done', category: '课程/测试课程', domain: 'academic', status: 'done'}),
  todo({title: 'Archived', status: 'archived'})
 ]); s.view.render();
 assert.deepEqual(titles(s.root), ['Blux doing', 'Blux open', 'Course waiting']);
 await button(s.root, '课程').fire('click'); assert.deepEqual(titles(s.root), ['Course waiting']);
 await button(s.root, '已完成').fire('click'); assert.deepEqual(titles(s.root), ['Course done']);
 await button(s.root, '全部领域').fire('click'); assert.deepEqual(titles(s.root), ['Blux done', 'Course done']);
 const search = s.root.querySelector('input'); search.value = 'course'; await search.fire('input');
 assert.deepEqual(titles(s.root), ['Course done']);
 await button(s.root, '未完成').fire('click'); assert.deepEqual(titles(s.root), ['Course waiting']);
 assert.equal(s.root.querySelector('input').value, 'course');
});

test('search matches title, summary, category, code and full detail without expanding cards', async () => {
 const entries = [todo({title: 'Alpha needle', code: 'T1'}), todo({title: 'Beta', summary: 'summary needle', code: 'T2'}),
  todo({title: 'Gamma', category: 'Blux/needle', code: 'T3'}), todo({title: 'Delta', code: 'NEEDLE-4'}),
  todo({title: 'Epsilon', detail: 'long hidden needle body', code: 'T5'}), todo({title: 'Other', code: 'T6'})];
 const s = setup(entries); s.view.render(); const search = s.root.querySelector('input');
 search.value = '  NeEdLe  '; await search.fire('input');
 assert.deepEqual(titles(s.root), ['Alpha needle', 'Beta', 'Delta', 'Epsilon', 'Gamma']);
 assert.equal(s.opened.length, 0); assert.equal(s.renders.length, 0);
 search.value = 'no matching text'; await search.fire('input'); assert.deepEqual(titles(s.root), []);
 const count = s.root.querySelector('.jv-board').querySelector('p');
 assert.equal(count.getAttribute('role'), 'status');
 assert.equal(count.getAttribute('aria-live'), 'polite');
 assert.ok(count.textContent.includes('没有符合条件'));
 search.value = ''; await search.fire('input'); assert.equal(titles(s.root).length, entries.length);
});

test('create failure preserves every field and supports a successful retry', async () => {
 const s = setup(); const modal = new s.api.TodoCreateModal(s.view, {category: 'Blux'}); modal.open();
 const c = modal.contentEl, form = c.querySelector('form');
 const values = {title: '保留标题', summary: '保留简述', category: 'Blux', due: '2027-01-02', detail: '第一行\n第二行 **原格式**'};
 for (const [label, key] of [['标题', 'title'], ['简述', 'summary'], ['分类', 'category'], ['截止日期', 'due'], ['完整描述', 'detail']]) field(c, label).value = values[key];
 const attempts = []; s.plugin.todos.create = async input => {attempts.push({...input}); if (attempts.length === 1) throw Error('offline'); return {path: 'new.md'};};
 await form.requestSubmit();
 assert.ok(!modal.closed); assert.equal(s.view.refreshed, 0); assert.equal(button(c, '创建卡片').disabled, false);
 assert.ok(c.textContent.includes('offline'));
 assert.deepEqual(attempts[0], values);
 assert.equal(field(c, '完整描述').value, values.detail); assert.equal(field(c, '标题').value, values.title);
 await form.requestSubmit();
 assert.deepEqual(attempts[1], values); assert.equal(modal.closed, true); assert.equal(s.view.refreshed, 1);
});

test('creation validates required title and ignores resubmission while a save is pending', async () => {
 const s = setup(), modal = new s.api.TodoCreateModal(s.view, {category: 'Blux'}); modal.open();
 const form = modal.contentEl.querySelector('form');
 await form.requestSubmit(); assert.equal(s.created.length, 0); assert.equal(form.invalid, true);
 field(modal.contentEl, '标题').value = '只创建一次'; const finish = []; let attempts = 0;
 s.plugin.todos.create = () => {attempts++; return new Promise(resolve => {finish.push(resolve);});};
 const pending = form.requestSubmit(); await settle();
 assert.equal(button(modal.contentEl, '创建卡片').disabled, true);
 const repeated = form.fire('submit'); await settle();
 const observedAttempts = attempts; finish.forEach(resolve => resolve({path: 'new.md'})); await Promise.all([pending, repeated]);
 assert.equal(observedAttempts, 1);
 assert.equal(modal.closed, true); assert.equal(s.view.refreshed, 1);
});

test('output creation is revealed on demand, preserves failure input and opens a saved output for editing', async () => {
 const s = setup(), entry = todo(), modal = new s.api.TodoDetailModal(s.view, entry); modal.open(); await modal.ready;
 const c = modal.contentEl, form = c.querySelector('.jv-output-form'), toggle = button(c, '新建产出'), title = field(c, '产出标题');
 assert.equal(form.hidden, true); assert.equal(toggle.getAttribute('aria-expanded'), 'false');
 await toggle.fire('click');
 assert.equal(form.hidden, false); assert.equal(toggle.getAttribute('aria-expanded'), 'true');
 assert.equal(c.ownerDocument.activeElement, title); assert.equal(title.value, entry.title);
 title.value = '实验结果'; const calls = [], opened = [];
 s.plugin.todos.createOutput = async (t, values) => {calls.push({todo: t, title: values.title}); if (calls.length === 1) throw Error('cannot write'); return {path: entry.output + '/实验结果.md'};};
 s.view.openFile = async (...args) => opened.push(args);
 await form.requestSubmit();
 assert.ok(!modal.closed); assert.equal(title.value, '实验结果'); assert.equal(button(c, '创建并打开').disabled, false);
 assert.equal(opened.length, 0); assert.ok(c.textContent.includes('cannot write'));
 await form.requestSubmit();
 assert.equal(calls.length, 2); assert.ok(calls.every(call => call.todo === entry && call.title === '实验结果'));
 assert.equal(modal.closed, true); assert.equal(s.components[0].unloaded, true);
 assert.deepEqual(opened, [[entry.output + '/实验结果.md', true]]);
});

test('a saved output remains saved if opening its editor fails', async () => {
 const s = setup(), entry = todo(), modal = new s.api.TodoDetailModal(s.view, entry); modal.open(); await modal.ready;
 let writes = 0;
 s.plugin.todos.createOutput = async () => {writes++; return {path: entry.output + '/结果.md'};};
 s.view.openFile = async () => {throw Error('editor unavailable');};
 await button(modal.contentEl, '新建产出').fire('click');
 await modal.contentEl.querySelector('.jv-output-form').requestSubmit();
 assert.equal(writes, 1); assert.equal(modal.closed, true); assert.ok(s.notices.includes('editor unavailable'));
});

function timelineTitles(root) {return root.querySelectorAll('.life-timeline-event-title').map(n => n.textContent);}
function column(root, category) {return root.querySelectorAll('.jv-column').find(n => n.dataset.category === category);}
function cardFor(root, path) {return root.querySelectorAll('.jv-card').find(n => n.dataset.todoPath === path);}
function transfer() {return {values: new Map(), setData(type, value) {this.values.set(type, value);}};}

test('timeline orders dated tasks across months and groups undated tasks without inventing dates', async () => {
 const entries = [
  todo({path: 'late.md', title: 'January task', due: '2027-01-04'}),
  todo({path: 'none.md', title: 'No deadline', due: ''}),
  todo({path: 'beta.md', title: 'Beta', due: '2026-12-01'}),
  todo({path: 'early.md', title: 'November task', due: '2026-11-30'}),
  todo({path: 'alpha.md', title: 'Alpha', due: '2026-12-01'})
 ];
 const s = setup(entries); s.view.route = 'timeline'; s.view.render();
 const months = s.root.querySelectorAll('.life-timeline-month');
 assert.deepEqual(months.map(n => n.querySelector('.life-timeline-month-title').textContent), ['2026 年 11 月', '2026 年 12 月', '2027 年 1 月']);
 assert.deepEqual(months.map(n => n.querySelectorAll('.life-timeline-day').length), [1, 1, 1]);
 assert.deepEqual(months.flatMap(timelineTitles), ['November task', 'Alpha', 'Beta', 'January task']);
 assert.deepEqual(s.root.querySelectorAll('.life-timeline-date').map(n => n.querySelector('strong').textContent), ['11-30', '12-01', '01-04']);
 const undated = s.root.querySelector('.life-timeline-undated');
 assert.equal(undated.tagName, 'DETAILS'); assert.deepEqual(timelineTitles(undated), ['No deadline']);
 assert.equal(undated.querySelectorAll('.life-timeline-date').length, 0);
 assert.equal(entries[1].due, '', 'rendering must not mutate a missing deadline');
 assert.equal(s.root.querySelector('.life-status').textContent, '4 项有截止日期 · 1 项未设日期');
 await undated.querySelector('.life-timeline-event').fire('click');
 assert.equal(s.opened.length, 1); await s.opened[0].ready;
 assert.equal(s.renders[0].path, 'none.md');
});

test('timeline domain, status and text filters apply to dated and undated tasks and survive view switching', async () => {
 const s = setup([
  todo({path: 'blux.md', title: 'Blux open', due: '2026-11-06'}),
  todo({path: 'course.md', title: 'Course waiting', category: '课程/测试课程', domain: 'academic', status: 'waiting', due: '2026-11-07'}),
  todo({path: 'course-none.md', title: 'Course undated', category: '课程/测试课程', domain: 'academic', status: 'waiting'}),
  todo({path: 'done.md', title: 'Course done', category: '课程/测试课程', domain: 'academic', status: 'done', due: '2026-11-08'})
 ]);
 s.view.route = 'timeline'; s.view.render();
 assert.deepEqual(timelineTitles(s.root), ['Blux open', 'Course waiting', 'Course undated']);
 await button(s.root, '课程').fire('click');
 assert.deepEqual(timelineTitles(s.root), ['Course waiting', 'Course undated']);
 await button(s.root, '已完成').fire('click'); assert.deepEqual(timelineTitles(s.root), ['Course done']);
 await button(s.root, '待裁决').fire('click');
 const search = s.root.querySelector('input'); search.value = '  undated  '; await search.fire('input');
 assert.deepEqual(timelineTitles(s.root), ['Course undated']);
 assert.equal(s.root.querySelectorAll('.life-timeline-month').length, 0);
 await button(s.root, '看板').fire('click');
 assert.equal(s.view.route, 'todo'); assert.deepEqual(titles(s.root), ['Course undated']);
 await button(s.root, '时间轴').fire('click');
 assert.equal(s.view.route, 'timeline'); assert.deepEqual(timelineTitles(s.root), ['Course undated']);
 const newSearch = s.root.querySelector('input'); newSearch.value = 'missing'; await newSearch.fire('input');
 assert.deepEqual(timelineTitles(s.root), []); assert.equal(s.root.querySelector('.life-empty').textContent, '没有符合条件的待办。');
});

function scrollFixture() {
 const entry = todo(), s = setup([entry]); s.view.render();
 const cols = s.root.querySelector('.jv-columns'), cards = column(s.root, 'Blux').querySelector('.jv-cards');
 // Exercise the legacy horizontal-board handler separately from the new native-scrolling tree.
 cols.classList.remove('jv-task-tree');
 Object.assign(cols, {clientWidth: 700, scrollWidth: 2200}); cols.scrollLeft = 500;
 Object.assign(cards, {clientHeight: 300, scrollHeight: 1200}); cards.scrollTop = 200;
 return {...s, cols, cards, target: cards.querySelector('.jv-card-title')};
}

test('wheel leaves native column scrolling available and moves horizontally at either vertical boundary', async () => {
 const s = scrollFixture();
 let event = await s.target.fire('wheel', {deltaY: 80});
 assert.equal(event.defaultPrevented, false); assert.equal(s.cols.scrollLeft, 500);
 event = await s.target.fire('wheel', {deltaY: -80});
 assert.equal(event.defaultPrevented, false); assert.equal(s.cols.scrollLeft, 500);
 s.cards.scrollTop = 900;
 event = await s.target.fire('wheel', {deltaY: 80});
 assert.equal(event.defaultPrevented, true); assert.equal(s.cols.scrollLeft, 580);
 s.cards.scrollTop = 0;
 event = await s.target.fire('wheel', {deltaY: -40});
 assert.equal(event.defaultPrevented, true); assert.equal(s.cols.scrollLeft, 540);
 s.cols.scrollLeft = 1500; s.cards.scrollTop = 900;
 event = await s.target.fire('wheel', {deltaY: 80});
 assert.equal(event.defaultPrevented, false, 'do not trap the wheel when both axes are at their edge');
 assert.equal(s.cols.scrollLeft, 1500);
});

test('wheel preserves zoom and native horizontal gestures while supporting Shift and line/page deltas', async () => {
 const s = scrollFixture(); s.cards.scrollTop = 900;
 for (const modifier of ['ctrlKey', 'metaKey']) {
  const event = await s.target.fire('wheel', {deltaY: 40, [modifier]: true});
  assert.equal(event.defaultPrevented, false); assert.equal(s.cols.scrollLeft, 500);
 }
 const horizontal = await s.target.fire('wheel', {deltaX: 80, deltaY: 5});
 assert.equal(horizontal.defaultPrevented, false); assert.equal(s.cols.scrollLeft, 500);
 s.cards.scrollTop = 100;
 const shifted = await s.target.fire('wheel', {deltaY: 30, shiftKey: true});
 assert.equal(shifted.defaultPrevented, true); assert.equal(s.cols.scrollLeft, 530);
 const head = column(s.root, 'Blux').querySelector('.jv-col-head');
 await head.fire('wheel', {deltaY: 2, deltaMode: 1}); assert.equal(s.cols.scrollLeft, 562);
 await head.fire('wheel', {deltaY: 1, deltaMode: 2}); assert.equal(s.cols.scrollLeft, 1262);
});

test('arrow keys move a focused board without stealing arrow keys from card controls', async () => {
 const s = scrollFixture();
 const right = await s.cols.fire('keydown', {key: 'ArrowRight'});
 assert.equal(right.defaultPrevented, true); assert.equal(s.cols.scrollLeft, 810);
 const nested = await s.target.querySelector('button').fire('keydown', {key: 'ArrowLeft'});
 assert.equal(nested.defaultPrevented, false); assert.equal(s.cols.scrollLeft, 810);
 await s.cols.fire('keydown', {key: 'ArrowLeft'}); assert.equal(s.cols.scrollLeft, 500);
});

function dragFixture() {
 const moved = todo({path: '待办/Blux/moved.md', title: 'Match moved'});
 const entries = [moved,
  todo({path: '待办/生活/done.md', category: '生活', domain: 'life', title: 'Hidden done', status: 'done'}),
  todo({path: '待办/生活/first.md', category: '生活', domain: 'life', title: 'Match first'}),
  todo({path: '待办/生活/hidden.md', category: '生活', domain: 'life', title: 'Hidden open'}),
  todo({path: '待办/生活/after.md', category: '生活', domain: 'life', title: 'Match after'}),
  todo({path: '待办/生活/archived.md', category: '生活', domain: 'life', title: 'Hidden archived', status: 'archived'})
 ];
 const s = setup(entries); s.view.todoQuery = 'Match'; s.view.render();
 const cols = s.root.querySelector('.jv-columns'), targetColumn = column(s.root, '生活'), cards = targetColumn.querySelector('.jv-cards');
 Object.assign(cols, {clientWidth: 1000, scrollWidth: 1600}); cols.rect = {left: 0, right: 1000};
 cards.rect = {top: 50, bottom: 500};
 cardFor(cards, entries[2].path).rect = {top: 100, height: 60};
 cardFor(cards, entries[4].path).rect = {top: 200, height: 60};
 return {...s, entries, moved, cols, targetColumn, cards, source: cardFor(s.root, moved.path), dataTransfer: transfer()};
}

const rowOf = card => card.children.find(c => c.classList.contains('jv-card-row'));
test('dropping a card below a card in another column shows a ghost slot, moves the file and keeps the chosen order', async () => {
 const s = dragFixture(), moves = [];
 s.view.todoNotes = []; s.plugin.todos.mapMeta = {placements: {}, aliases: {}, labels: [], domains: [], categoryDomains: {}, order: {}};
 s.plugin.todos.move = async (entry, values) => {moves.push({entry, category: values.category, orderedPaths: [...values.orderedPaths]}); return {path: entry.path};};
 await s.source.fire('dragstart', {dataTransfer: s.dataTransfer});
 assert.equal(s.source.draggable, true); assert.equal(s.source.classList.contains('is-dragging'), true);
 assert.equal(s.dataTransfer.values.get('text/plain'), s.moved.path); assert.equal(s.dataTransfer.effectAllowed, 'move');
 const row = rowOf(cardFor(s.cards, s.entries[2].path)); row.rect = {top: 100, height: 60};
 const over = await row.fire('dragover', {clientX: 500, clientY: 150, dataTransfer: s.dataTransfer});
 assert.equal(over.defaultPrevented, true); assert.equal(s.dataTransfer.dropEffect, 'move');
 const ghost = s.cards.querySelector('.jv-drop-ghost');
 assert.equal(s.cards.children.indexOf(ghost), s.cards.children.indexOf(cardFor(s.cards, s.entries[2].path)) + 1, 'ghost sits right after the hovered card');
 await row.fire('dragover', {clientX: 500, clientY: 152, dataTransfer: s.dataTransfer});
 assert.equal(s.cards.querySelectorAll('.jv-drop-ghost').length, 1);
 await ghost.children[0].fire('drop', {dataTransfer: s.dataTransfer});
 assert.equal(moves.length, 1); assert.equal(moves[0].entry, s.moved); assert.equal(moves[0].category, '生活');
 assert.equal(moves[0].orderedPaths.at(-1), s.moved.path);
 const order = s.plugin.todos.mapMeta.order['category:生活'];
 assert.equal(order.indexOf('task:' + s.moved.path), order.indexOf('task:' + s.entries[2].path) + 1);
 assert.equal(s.view.refreshed, 1); assert.ok(s.notices.includes('卡片已移到「生活」'));
 assert.equal(s.root.querySelectorAll('.jv-drop-ghost').length, 0); assert.equal(s.root.querySelectorAll('.is-dragging').length, 0); assert.equal(s.root.querySelectorAll('.is-drop-target').length, 0);
 assert.equal(s.view.todoMoving, false);
});

test('a pending or failed move does not claim success and a later drag can retry', async () => {
 const s = dragFixture(); let fail, calls = 0;
 s.view.todoNotes = []; s.plugin.todos.mapMeta = {placements: {}, aliases: {}, labels: [], domains: [], categoryDomains: {}, order: {}};
 s.plugin.todos.move = () => {calls++; return new Promise((resolve, reject) => {fail = reject;});};
 const head = s.targetColumn.querySelector('.jv-col-head');
 await s.source.fire('dragstart', {dataTransfer: s.dataTransfer}); await head.fire('dragover', {clientY: 0});
 const dropping = head.fire('drop'); await settle();
 assert.equal(s.view.todoMoving, true); assert.equal(calls, 1); assert.equal(s.view.refreshed, 0); assert.equal(s.moved.category, 'Blux');
 const secondStart = await s.source.fire('dragstart', {dataTransfer: transfer()}); assert.equal(secondStart.defaultPrevented, true);
 fail(Error('move write failed')); await dropping;
 assert.ok(s.notices.includes('move write failed')); assert.equal(s.view.refreshed, 0); assert.equal(s.view.todoMoving, false); assert.equal(s.view.mapDrag, null);
 s.plugin.todos.move = async entry => {calls++; return {path: entry.path};};
 await s.source.fire('dragstart', {dataTransfer: transfer()}); await head.fire('dragover', {clientY: 0}); await head.fire('drop');
 assert.equal(calls, 2); assert.equal(s.view.refreshed, 1);
});

test('drag cancellation removes the placeholder and resets all drag markers without writing', async () => {
 const s = dragFixture(); let moves = 0; s.plugin.todos.move = async () => {moves++;};
 await s.source.fire('dragstart', {dataTransfer: s.dataTransfer});
 await s.targetColumn.fire('dragover', {clientX: 500, clientY: 190});
 await s.source.fire('dragend');
 assert.equal(s.view.draggedTodo, null); assert.equal(s.view.dragPlaceholder, null);
 assert.equal(s.root.querySelectorAll('.jv-drop-placeholder').length, 0); assert.equal(s.root.querySelectorAll('.is-drop-target').length, 0);
 assert.equal(s.source.classList.contains('is-dragging'), false); assert.equal(moves, 0);
});

test('an external file modification waits for the active drag to end before rebuilding the board', async t => {
 const s = dragFixture(), vaultListeners = new Map();
 s.view.registerDomEvent = (node, type, listener) => node.addEventListener(type, listener);
 s.view.registerEvent = () => {};
 s.view.app.vault.on = (type, listener) => {vaultListeners.set(type, listener); return {type, listener};};
 s.view.refresh = async function () {this.refreshed++; this.render();};
 t.after(() => clearTimeout(s.view.refreshTimer));
 await s.view.onOpen();
 const source = cardFor(s.root, s.moved.path), before = s.view.refreshed;
 await source.fire('dragstart', {dataTransfer: transfer()});
 vaultListeners.get('modify')({path: '待办/生活/外部修改.md'});
 await new Promise(resolve => setTimeout(resolve, 390));
 assert.equal(s.view.refreshed, before, 'a file event must not destroy the card being dragged');
 assert.equal(cardFor(s.root, s.moved.path), source);
 assert.equal(s.view.draggedTodo, s.moved); assert.equal(s.view.pendingRefresh, true);
 await source.fire('dragend');
 await new Promise(resolve => setTimeout(resolve, 390));
 assert.equal(s.view.refreshed, before + 1); assert.equal(s.view.pendingRefresh, false);
 assert.notEqual(cardFor(s.root, s.moved.path), source, 'the deferred refresh should rebuild after the drag ends');
});

test('a refresh requested while a drop is saving waits until the save finishes', async t => {
 const s = dragFixture(); let save;
 s.view.todoNotes = []; s.plugin.todos.mapMeta = {placements: {}, aliases: {}, labels: [], domains: [], categoryDomains: {}, order: {}};
 s.plugin.todos.move = entry => new Promise(resolve => {save = () => resolve({path: entry.path});});
 s.view.refresh = async function () {this.refreshed++; this.render();};
 t.after(() => clearTimeout(s.view.refreshTimer));
 const head = s.targetColumn.querySelector('.jv-col-head');
 await s.source.fire('dragstart', {dataTransfer: transfer()}); await head.fire('dragover', {clientY: 0});
 const dropping = head.fire('drop'); await settle();
 assert.equal(s.view.todoMoving, true);
 s.view.scheduleRefresh(); await new Promise(resolve => setTimeout(resolve, 390));
 assert.equal(s.view.refreshed, 0); assert.equal(s.view.pendingRefresh, true);
 save(); await dropping;
 assert.equal(s.view.refreshed, 1); assert.equal(s.view.pendingRefresh, false); assert.equal(s.view.todoMoving, false);
});

const BLUX_URL = 'https://cloud.example.com/apps/deck/board/13';
test('Blux webviewer reuses an already open exact URL without resetting its page state', async () => {
 const s = setup(), revealed = [], existing = {view: {getState: () => ({url: BLUX_URL})}, async setViewState() {assert.fail('existing webviewer state must be preserved');}};
 s.view.app.internalPlugins = {getEnabledPluginById: id => {assert.equal(id, 'webviewer'); return {};}};
 s.view.app.workspace = {
  getLeavesOfType: type => {assert.equal(type, 'webviewer'); return [{view: {getState: () => ({url: BLUX_URL + '0'})}}, existing];},
  getLeaf: () => assert.fail('should reuse the existing tab'), async revealLeaf(leaf) {revealed.push(leaf);}
 };
 await s.view.openBluxBoard(); assert.deepEqual(revealed, [existing]);
});

test('Blux webviewer opens a new tab with the exact native view state before revealing it', async () => {
 const s = setup(), calls = [], leaf = {async setViewState(state) {calls.push(['state', JSON.parse(JSON.stringify(state))]);}};
 s.view.app.internalPlugins = {getEnabledPluginById: () => ({})};
 s.view.app.workspace = {
  getLeavesOfType: () => [{view: {getState: () => ({url: 'https://cloud.example.com/apps/deck/board/12'})}}],
  getLeaf: mode => {calls.push(['getLeaf', mode]); return leaf;},
  async revealLeaf(value) {assert.equal(value, leaf); calls.push(['reveal']);}
 };
 await s.view.openBluxBoard();
 assert.deepEqual(calls, [['getLeaf', 'tab'], ['state', {type: 'webviewer', active: true, state: {url: BLUX_URL, title: 'Blux 云看板', navigate: true}}], ['reveal']]);
});

test('Blux webviewer reports a disabled core plugin before creating any tab', async () => {
 const s = setup(); s.view.app.internalPlugins = {getEnabledPluginById: () => null};
 s.view.app.workspace = {getLeaf: () => assert.fail('disabled webviewer must not create a tab'), getLeavesOfType: () => assert.fail('disabled webviewer must not inspect leaves')};
 await assert.rejects(s.view.openBluxBoard(), /启用「网页浏览器」/);
});

test('undated tasks split into four groups that accept drops and quick choices', async () => {
 const entries = [todo({path: 'a.md', title: 'Must', bucket: 'must'}), todo({path: 'b.md', title: 'Fun', bucket: 'fun'}), todo({path: 'c.md', title: 'Unsorted', bucket: ''}), todo({path: 'd.md', title: 'Dated', due: '2026-12-01'})];
 const s = setup(entries); s.view.route = 'timeline'; s.view.render();
 const groups = s.root.querySelectorAll('.life-bucket');
 assert.deepEqual(groups.map(g => g.dataset.bucket), ['must', 'fun', 'pending', '']);
 assert.deepEqual(groups.map(g => timelineTitles(g)), [['Must'], ['Fun'], [], ['Unsorted']]);
 const unsorted = groups[3].querySelector('.life-timeline-event');
 await unsorted.fire('dragstart'); const over = await groups[2].fire('dragover'); assert.equal(over.defaultPrevented, true);
 await groups[2].fire('drop');
 assert.deepEqual(s.writes.at(-1), {todo: entries[2], bucket: 'pending'}); assert.equal(entries[2].bucket, 'pending');
 s.view.render(); const quick = s.root.querySelectorAll('.life-bucket-quick');
 assert.equal(quick.length, 0, 'only unsorted cards get quick buttons');
 entries[2].bucket = ''; s.view.render();
 await button(s.root.querySelector('.life-bucket-quick'), '随缘去做').fire('click');
 assert.deepEqual(s.writes.at(-1), {todo: entries[2], bucket: 'fun'});
});

test('the detail dialog of an undated task lets a click choose its group', async () => {
 const s = setup(), entry = todo(), modal = new s.api.TodoDetailModal(s.view, entry); modal.open(); await modal.ready;
 const picker = modal.contentEl.querySelector('.jv-bucket-picker');
 assert.equal(button(picker, '待分类').getAttribute('aria-pressed'), 'true');
 await button(picker, '重要要做').fire('click');
 assert.deepEqual(s.writes.at(-1), {todo: entry, bucket: 'must'}); assert.equal(modal.closed, true);
 const dated = new s.api.TodoDetailModal(s.view, todo({due: '2027-01-01'})); dated.open(); await dated.ready;
 assert.equal(dated.contentEl.querySelector('.jv-bucket-picker'), undefined);
});

test('quadrant view places dots by deadline and importance, opens on click and saves vertical drags', async () => {
 const entries = [todo({path: 'a.md', title: 'Low', importance: 10}), todo({path: 'b.md', title: 'High', importance: 90})];
 const s = setup(entries); s.view.route = 'matrix'; s.view.render();
 const dots = s.root.querySelectorAll('.life-matrix-dot');
 assert.deepEqual(dots.map(d => d.dataset.title), ['High', 'Low'], 'drawn in priority order');
 assert.equal(dots[0].style.bottom, '90%'); assert.match(dots[0].style.left, /^calc\(0\.00%/);
 assert.equal(s.root.querySelector('.life-matrix-list'), undefined, 'no priority list under the chart');
 await dots[1].fire('pointerdown', {button: 0, clientY: 50}); await dots[1].fire('pointerup');
 assert.equal(s.opened.length, 1);
 const plane = s.root.querySelector('.life-matrix'); plane.rect = {top: 0, height: 200, width: 400};
 await dots[1].fire('pointerdown', {button: 0, clientX: 0, clientY: 180}); await dots[1].fire('pointermove', {clientX: 100, clientY: 40}); assert.equal(dots[1].style.transform, 'translate(100px, -140px)'); await dots[1].fire('pointerup'); assert.equal(dots[1].style.transform, '');
 assert.deepEqual(s.writes.at(-1), {todo: entries[0], importance: 80, urgency: 25}); assert.equal(entries[0].due, ''); assert.equal(s.opened.length, 1);
 await dots[0].fire('keydown', {key: 'ArrowDown'});
 assert.deepEqual(s.writes.at(-1), {todo: entries[1], importance: 85, urgency: undefined});
 await dots[0].fire('keydown', {key: 'ArrowRight'});
 assert.deepEqual(s.writes.at(-1), {todo: entries[1], importance: undefined, urgency: 5});
});

test('mind map shows aliases and hangs a placed card under its text node instead of its folder', async () => {
 const entries = [todo({path: '待办/Blux/A.md', title: 'Placed'}), todo({path: '待办/Blux/B.md', title: 'Stays'})];
 const s = setup(entries);
 s.view.todoNotes = [{id: 'n1', text: 'Hook', parent: {kind: 'category', key: 'Blux'}}];
 s.plugin.todos.mapMeta = {placements: {'待办/Blux/A.md': 'n1'}, aliases: {root: '我的待办', 'domain:blux': '公司', 'category:Blux': 'R21 项目'}};
 s.view.render();
 assert.equal(s.root.querySelector('.jv-tree-root').querySelector('strong').textContent, '我的待办');
 assert.ok(s.root.querySelector('.jv-mind-domain-toggle').textContent.includes('公司'));
 const name = s.root.querySelector('.jv-col-name'); assert.equal(name.textContent, 'R21 项目'); assert.equal(name.title, 'Blux');
 const note = s.root.querySelector('.jv-note'), cards = s.root.querySelectorAll('.jv-card');
 assert.deepEqual(cards.map(c => c.dataset.todoPath).sort(), ['待办/Blux/A.md', '待办/Blux/B.md']);
 assert.ok(note.contains(cards.find(c => c.dataset.todoPath === '待办/Blux/A.md')), 'placed card renders under the note');
 assert.ok(!note.contains(cards.find(c => c.dataset.todoPath === '待办/Blux/B.md')));
});

test('dropping a card on a text node saves its placement without moving the file', async () => {
 const entries = [todo({path: '待办/Blux/A.md', title: 'Drag me'})];
 const s = setup(entries); s.view.todoNotes = [{id: 'n1', text: 'Hook', parent: {kind: 'category', key: 'Blux'}}]; s.plugin.todos.mapMeta = {placements: {}, aliases: {}};
 s.view.render();
 const card = s.root.querySelector('.jv-card'), head = s.root.querySelector('.jv-note-head');
 await card.fire('dragstart'); const over = await head.fire('dragover'); assert.equal(over.defaultPrevented, true);
 await head.fire('drop');
 assert.deepEqual(s.writes.at(-1).meta.placements, {'待办/Blux/A.md': 'n1'});
 assert.equal(s.writes.filter(w => w.status || w.due).length, 0);
});

test('completing a category marks every open card in it done', async () => {
 const entries = [todo({path: 'a.md', title: 'A'}), todo({path: 'b.md', title: 'B', status: 'doing'}), todo({path: 'c.md', title: 'C', status: 'done'})];
 const s = setup(entries);
 await s.view.completeCategory('Blux');
 assert.deepEqual(s.writes.map(w => [w.todo.path, w.status]), [['a.md', 'done'], ['b.md', 'done']]);
});

test('quadrant legend explains each color, colors the dots and lets a card pick its label', async () => {
 const entries = [todo({path: 'a.md', title: 'Paper', label: 'l1'}), todo({path: 'b.md', title: 'Plain'}), todo({path: 'c.md', title: 'Ghost', label: 'gone'})];
 const s = setup(entries); s.view.todoNotes = []; s.plugin.todos.mapMeta = {placements: {}, aliases: {}, labels: [{id: 'l1', name: '论文', color: '#d9534f'}]};
 s.view.route = 'matrix'; s.view.render();
 const chips = s.root.querySelectorAll('.life-legend-chip');
 assert.deepEqual(chips.map(c => [c.dataset.label, c.querySelector('.life-legend-name').textContent, c.querySelector('.life-legend-count').textContent]), [['', '未设标签', '2'], ['l1', '论文', '1']]);
 const paper = s.root.querySelectorAll('.life-matrix-dot').find(d => d.dataset.title === 'Paper');
 assert.equal(paper.style['--dot-color'], '#d9534f');
 const color = chips[1].querySelector('.life-legend-swatch').children[0]; color.value = '#123456'; await color.fire('change');
 assert.equal(s.plugin.todos.mapMeta.labels[0].color, '#123456'); assert.ok(s.writes.some(w => w.meta?.labels?.[0]?.color === '#123456'));
 const modal = new s.api.TodoDetailModal(s.view, entries[2]); modal.open(); await modal.ready;
 const picker = modal.contentEl.querySelector('.jv-label-picker');
 assert.equal(button(picker, '无').getAttribute('aria-pressed'), 'true', 'an unknown label counts as none');
 await button(picker, '论文').fire('click');
 assert.deepEqual(s.writes.at(-1), {todo: entries[2], label: 'l1'});
});

test('a proposed domain shows on the map even without cards and custom domains collect their categories', async () => {
 const entries = [todo({path: '待办/生活/健康/a.md', title: 'Checkup', category: '生活/健康', domain: 'life'}), todo({path: '待办/生活/b.md', title: 'Visa', category: '生活', domain: 'life'})];
 const s = setup(entries); s.view.todoNotes = [];
 s.plugin.todos.mapMeta = {placements: {}, aliases: {}, labels: [], domains: [{id: 'health', name: '健康', prefixes: ['生活/健康'], color: '#2a9d8f', proposed: false}, {id: 'idea', name: '新方向', prefixes: [], color: '', proposed: true}]};
 s.view.applyCustomDomains(); assert.equal(entries[0].domain, 'health'); assert.equal(entries[1].domain, 'life');
 s.view.render();
 const domains = s.root.querySelectorAll('.jv-mind-domain');
 assert.deepEqual(domains.map(d => d.dataset.domain).sort(), ['health', 'idea', 'life']);
 const idea = domains.find(d => d.dataset.domain === 'idea');
 assert.ok(idea.classList.contains('is-proposal')); assert.equal(idea.querySelector('.jv-mind-domain-count').textContent, '提议');
 assert.ok(s.root.all().some(n => n.tagName === 'BUTTON' && n.textContent === '新方向'), 'proposed domain appears in the domain filter');
});

test('the card dialog adjusts the quadrant position without closing', async () => {
 const s = setup(), entry = todo({importance: 40}), modal = new s.api.TodoDetailModal(s.view, entry); modal.open(); await modal.ready;
 const box = modal.contentEl.querySelector('.jv-quad-editor'), ranges = box.querySelectorAll('input');
 assert.deepEqual(ranges.map(r => r.value), ['40', '0']);
 ranges[0].value = '70'; await ranges[0].fire('input'); await ranges[0].fire('change');
 assert.deepEqual(s.writes.at(-1), {todo: entry, importance: 70, urgency: undefined}); assert.equal(modal.closed, undefined);
 const mini = box.querySelector('.jv-quad-mini'); mini.rect = {left: 0, top: 0, width: 100, height: 100};
 await mini.fire('pointerdown', {button: 0, clientX: 80, clientY: 10}); await mini.fire('pointerup');
 assert.deepEqual(s.writes.at(-1), {todo: entry, importance: 90, urgency: 80});
 const reset = button(box, '紧急度恢复按截止日期'); assert.equal(reset.hidden, false);
 await reset.fire('click'); assert.deepEqual(s.writes.at(-1), {todo: entry, importance: undefined, urgency: ''}); assert.equal(reset.hidden, true);
});

test('mind map drags text nodes anywhere and parks a category in another domain until files are tidied', async () => {
 const entries = [todo({path: '待办/生活/网站/a.md', title: 'Site', category: '生活/网站', domain: 'life'}), todo({path: '待办/Agent系统/b.md', title: 'Memory', category: 'Agent系统', domain: 'systems'})];
 const s = setup(entries); s.view.todoNotes = [{id: 'n1', text: 'data管理', parent: {kind: 'category', key: 'Agent系统'}}];
 s.plugin.todos.mapMeta = {placements: {}, aliases: {}, labels: [], domains: [], categoryDomains: {}};
 s.view.applyCustomDomains(); s.view.render();
 const domainHead = id => s.root.querySelectorAll('.jv-mind-domain').find(d => d.dataset.domain === id).querySelector('.jv-mind-domain-head');
 const colHead = cat => s.root.querySelectorAll('.jv-col-head').find(h => h.dataset.category === cat);
 // category -> other domain
 await colHead('生活/网站').fire('dragstart'); const over = await domainHead('systems').fire('dragover'); assert.equal(over.defaultPrevented, true);
 await domainHead('systems').fire('drop');
 assert.deepEqual(s.plugin.todos.mapMeta.categoryDomains, {'生活/网站': 'systems'}); assert.equal(entries[0].domain, 'systems');
 const moved = s.root.querySelectorAll('.jv-mind-column').find(c => c.dataset.category === '生活/网站');
 assert.equal(moved.closest('.jv-mind-domain').dataset.domain, 'systems'); assert.ok(moved.classList.contains('is-moved'));
 assert.equal(s.writes.filter(w => w.status || w.due).length, 0, 'no card file is touched');
 // text node -> category in another domain
 await s.root.querySelector('.jv-note-head').fire('dragstart'); await colHead('生活/网站').fire('dragover'); await colHead('生活/网站').fire('drop');
 assert.deepEqual(JSON.parse(JSON.stringify(s.view.todoNotes[0].parent)), {kind: 'category', key: '生活/网站'});
 // a category cannot be dropped onto a text node
 await colHead('生活/网站').fire('dragstart'); const refused = await s.root.querySelector('.jv-note-head').fire('dragover'); assert.equal(refused.defaultPrevented, false); s.view.clearTodoDrag();
 // dragging back to its own domain clears the pending move
 await colHead('生活/网站').fire('dragstart'); await domainHead('systems').fire('dragover');
 s.view.render(); await colHead('生活/网站').fire('dragstart');
 await s.view.moveCategoryToDomain('生活/网站', 'life');
 assert.deepEqual(s.plugin.todos.mapMeta.categoryDomains, {}); assert.equal(entries[0].domain, 'life');
});

test('pasting text onto a selected node creates child nodes and keeps outline nesting', async () => {
 const s = setup([todo({path: '待办/Blux/a.md', title: 'A'})]); s.view.todoNotes = []; s.plugin.todos.mapMeta = {placements: {}, aliases: {}, labels: [], domains: [], categoryDomains: {}};
 s.view.render();
 const head = s.root.querySelectorAll('.jv-col-head').find(h => h.dataset.category === 'Blux');
 await s.view.pasteMapNodes(head, '- model3\n  - battery\n\t- tires\n2. charger\n[ ] wipers\n\n');
 const plain = JSON.parse(JSON.stringify(s.view.todoNotes)).map(n => [n.text, n.parent.kind, n.parent.kind === 'note' ? s.view.todoNotes.find(m => m.id === n.parent.key).text : n.parent.key]);
 assert.deepEqual(plain, [['model3', 'category', 'Blux'], ['battery', 'note', 'model3'], ['tires', 'note', 'battery'], ['charger', 'category', 'Blux'], ['wipers', 'category', 'Blux']]);
 assert.equal(s.notices.at(-1), '已粘贴 5 个节点'); assert.equal(s.view.todoSel.kind, 'note');
 const before = s.view.todoNotes.length; await s.view.pasteMapNodes(s.root.querySelector('.jv-tree-root'), 'x'); assert.equal(s.view.todoNotes.length, before);
});

test('dragging a node onto the top edge of a sibling inserts it right there, and a card can drop onto a domain', async () => {
 const entries = [todo({path: '待办/Agent系统/cam.md', title: '6-Cam', category: 'Agent系统', domain: 'systems'})];
 const s = setup(entries);
 s.view.todoNotes = ['A', 'B', 'C'].map(x => ({id: 'n' + x, text: x, parent: {kind: 'category', key: 'Agent系统'}}));
 s.plugin.todos.mapMeta = {placements: {}, aliases: {}, labels: [], domains: [{id: 'bx', name: 'Blux2', prefixes: [], color: '', proposed: true}], categoryDomains: {}, order: {}};
 s.view.applyCustomDomains(); s.view.render();
 const noteHead = text => s.root.querySelectorAll('.jv-note-head').find(h => h.textContent === text);
 // C onto the top edge of A -> C, A, B
 await noteHead('C').fire('dragstart'); noteHead('A').rect = {top: 100, height: 40};
 await noteHead('A').fire('dragover', {clientY: 102}); await noteHead('A').fire('drop', {clientY: 102});
 const box = s.root.querySelectorAll('.jv-mind-column').find(c => c.dataset.category === 'Agent系统').querySelector('.jv-cards');
 assert.deepEqual(box.querySelectorAll('.jv-note-head').map(h => h.textContent), ['C', 'A', 'B']);
 assert.deepEqual([...s.plugin.todos.mapMeta.order['category:Agent系统']].filter(k => k.startsWith('note:')), ['note:nC', 'note:nA', 'note:nB']);
 // card onto the proposed domain
 const card = s.root.querySelector('.jv-card'), domainHead = s.root.querySelectorAll('.jv-mind-domain').find(d => d.dataset.domain === 'bx').querySelector('.jv-mind-domain-head');
 await card.fire('dragstart'); const over = await domainHead.fire('dragover'); assert.equal(over.defaultPrevented, true); await domainHead.fire('drop');
 assert.equal(s.plugin.todos.mapMeta.placements['待办/Agent系统/cam.md'], 'domain:bx');
 const placed = s.root.querySelectorAll('.jv-mind-domain').find(d => d.dataset.domain === 'bx').querySelector('.jv-card');
 assert.equal(placed.dataset.todoPath, '待办/Agent系统/cam.md'); assert.ok(placed.classList.contains('is-moved'));
 assert.equal(s.writes.filter(w => w.status || w.due).length, 0, 'the card file is not touched');
});

test('dropping into the gap between two cards inserts between them, and the drop spot sticks when the pointer leaves nodes', async () => {
 const entries = ['A', 'B', 'C'].map(x => todo({path: '待办/Blux/' + x + '.md', title: x}));
 const s = setup(entries); s.view.todoNotes = []; s.plugin.todos.mapMeta = {placements: {}, aliases: {}, labels: [], domains: [], categoryDomains: {}, order: {}};
 s.view.render();
 const cards = s.root.querySelector('.jv-cards'), byTitle = x => cards.children.find(c => c.dataset.todoPath === '待办/Blux/' + x + '.md');
 byTitle('A').children[0].rect = {top: 0, height: 30}; byTitle('B').children[0].rect = {top: 50, height: 30}; byTitle('C').children[0].rect = {top: 100, height: 30};
 await byTitle('C').fire('dragstart');
 const over = await cards.fire('dragover', {clientY: 42}); assert.equal(over.defaultPrevented, true, 'a gap is a valid drop spot');
 assert.equal(cards.children.indexOf(cards.querySelector('.jv-drop-ghost')), cards.children.indexOf(byTitle('B')) - 1);
 const svgLike = s.root.querySelector('.jv-columns'); const sticky = await svgLike.fire('dragover', {clientY: 999}); assert.equal(sticky.defaultPrevented, true, 'blank space keeps the last drop spot');
 await svgLike.fire('drop', {clientY: 999});
 assert.deepEqual([...s.plugin.todos.mapMeta.order['category:Blux']], ['task:待办/Blux/A.md', 'task:待办/Blux/C.md', 'task:待办/Blux/B.md']);
 assert.deepEqual(s.root.querySelector('.jv-cards').children.map(c => c.dataset.todoPath), ['待办/Blux/A.md', '待办/Blux/C.md', '待办/Blux/B.md']);
});

test('deleting a domain or category only changes the map and parks leftover cards in 待安置', async () => {
 const entries = [todo({path: '待办/生活/日常/train.md', title: '硬卧', category: '生活/日常', domain: 'life'}), todo({path: '待办/生活/签证/visa.md', title: '美签', category: '生活/签证', domain: 'life'}), todo({path: '待办/Blux/x.md', title: 'X'})];
 const s = setup(entries); s.view.todoNotes = [];
 s.plugin.todos.mapMeta = {placements: {'待办/生活/日常/train.md': 'domain:blux'}, aliases: {}, labels: [], domains: [], categoryDomains: {}, order: {}, removedCategories: [], removedDomains: []};
 s.view.applyCustomDomains(); s.view.render();
 await s.view.deleteDomain('life');
 assert.deepEqual([...s.plugin.todos.mapMeta.removedDomains], ['life']);
 assert.equal(s.writes.filter(w => w.deleted || w.folderDeleted).length, 0, 'no file is touched');
 const domains = s.root.querySelectorAll('.jv-mind-domain').map(d => d.dataset.domain);
 assert.ok(!domains.includes('life')); assert.ok(domains.includes('inbox'));
 const inbox = s.root.querySelectorAll('.jv-mind-domain').find(d => d.dataset.domain === 'inbox');
 assert.deepEqual(inbox.querySelectorAll('.jv-card').map(c => c.dataset.todoPath), ['待办/生活/签证/visa.md']);
 const blux = s.root.querySelectorAll('.jv-mind-domain').find(d => d.dataset.domain === 'blux');
 assert.ok(blux.querySelectorAll('.jv-card').some(c => c.dataset.todoPath === '待办/生活/日常/train.md'), 'cards already placed elsewhere stay put');
 await s.view.deleteCategory('Blux');
 assert.deepEqual([...s.plugin.todos.mapMeta.removedCategories], ['Blux']);
 assert.ok(s.root.querySelectorAll('.jv-mind-domain').find(d => d.dataset.domain === 'inbox').querySelectorAll('.jv-card').some(c => c.dataset.todoPath === '待办/Blux/x.md'));
 await s.view.restoreRemoved();
 assert.deepEqual([...s.plugin.todos.mapMeta.removedDomains], []); assert.ok(s.root.querySelectorAll('.jv-mind-domain').some(d => d.dataset.domain === 'life'));
});
