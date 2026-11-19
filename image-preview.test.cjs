'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

class Node {
 constructor(tag = 'div', doc) {
  this.tagName = tag.toUpperCase(); this.ownerDocument = doc || document; this.children = []; this.parentElement = null; this.events = {}; this.attrs = {}; this.className = ''; this._text = ''; this.value = ''; this.disabled = false;
  this.classList = {add: (...names) => {this.className = [...new Set([...this.className.split(/\s+/).filter(Boolean), ...names])].join(' ');}, contains: name => this.className.split(/\s+/).includes(name)}; this.dataset = {};
 }
 get textContent() {return this._text + this.children.map(child => child.textContent).join('');}
 set textContent(value) {this.empty(); this._text = String(value);}
 append(node) {node.remove(); node.parentElement = this; this.children.push(node); return node;}
 empty() {for (const child of this.children) child.parentElement = null; this.children = []; this._text = '';}
 remove() {if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(child => child !== this); this.parentElement = null;}
 setAttribute(key, value) {this.attrs[key] = String(value);}
 getAttribute(key) {return this.attrs[key] ?? null;}
 addEventListener(type, fn) {(this.events[type] ||= []).push(fn);}
 all() {return this.children.flatMap(child => [child, ...child.all()]);}
 matches(selector) {return selector.startsWith('.') ? this.classList.contains(selector.slice(1)) : this.tagName === selector.toUpperCase();}
 querySelector(selector) {return this.all().find(node => node.matches(selector));}
 querySelectorAll(selector) {return this.all().filter(node => node.matches(selector));}
 async fire(type, options = {}) {const event = {target: this, preventDefault() {}, ...options};for (const fn of this.events[type] || []) await fn(event);}
}
const document = {createElement: tag => new Node(tag), activeElement: null, events: {}, addEventListener(type, fn) {(this.events[type] ||= []).push(fn);}, removeEventListener(type, fn) {this.events[type] = (this.events[type] || []).filter(item => item !== fn);}};
Node.prototype.ownerDocument = document;

function setup() {
 const module = {exports: {}}, opened = [], renames = [], trashed = [], sources = new Map();
 class Modal {
  constructor(app) {this.app = app; this.contentEl = new Node('div', document); this.modalEl = new Node('div', document);}
  open() {opened.push(this); this.onOpen(); return this;}
  close() {this.closed = true; this.onClose?.();}
 }
 vm.runInNewContext(fs.readFileSync(__dirname + '/ui.js', 'utf8') + '\nmodule.exports={ImagePreviewModal,LifeView};', {
  module, require: name => {assert.equal(name, 'obsidian'); return {Plugin: class {}, ItemView: class {}, Modal, PluginSettingTab: class {}, Notice: class {}, setIcon() {}, MarkdownRenderer: {render() {}}};},
  __imageOrganizer: {}, __imageData: {}, __lifeData: {}, __todoData: require('./todos.js'), __collectionData: {}, __journalData: {}, console, setTimeout, clearTimeout
 });
 const getSource = path => {if (!sources.has(path)) sources.set(path, {path, extension: path.split('.').pop()}); return sources.get(path);};
 const view = Object.create(module.exports.LifeView.prototype);
 const state = {imageNotes: {'相册/一.png': '旧备注'}};
 Object.assign(view, {plugin: {settings: state, saveState: async () => {state.saved = (state.saved || 0) + 1;}}, scheduleRefresh() {}, app: {fileManager: {renameFile: async (file, path) => {renames.push([file.path, path]); sources.delete(file.path); file.path = path; sources.set(path, file);}}, vault: {getAbstractFileByPath: getSource, getResourcePath: file => 'resource:' + file.path, trash: async file => {trashed.push(file.path);}}}});
 return {api: module.exports, view, root: new Node('div', document), opened, state, renames, trashed};
}
const file = (path, name, extra = {}) => ({path, name, state: 'orphan', refs: [], mtime: 1, size: 100, ...extra});
const button = (root, label) => root.all().find(node => node.tagName === 'BUTTON' && node.textContent === label);

test('clicking an album image opens an in-place large preview modal', () => {
 const s = setup(), first = file('相册/一.png', '一.png'), second = file('相册/二.png', '二.png');
 s.view.imageCard(s.root, first, [first, second]);
 s.root.querySelector('.life-image-preview').fire('click');
 const modal = s.opened[0];
 assert.ok(modal.contentEl.textContent.includes('图片核对'));
 assert.equal(modal.contentEl.querySelector('img').src, 'resource:相册/一.png');
 assert.equal(modal.contentEl.textContent.includes('打开图片'), false);
});

test('preview supports arrow navigation, persistent notes, and link-aware rename', async () => {
 const s = setup(), first = file('相册/一.png', '一.png'), second = file('相册/二.png', '二.png');
 s.view.openImagePreview(first, [first, second]); const modal = s.opened[0];
 let prevented = false; await modal.keyHandler({key: 'ArrowRight', target: modal.contentEl, preventDefault: () => {prevented = true;}});
 assert.equal(prevented, true); assert.equal(modal.file.path, second.path);
 await modal.keyHandler({key: 'ArrowLeft', target: modal.contentEl, preventDefault() {}}); const note = modal.contentEl.querySelector('TEXTAREA'); note.value = '需要保留：会议截图'; await note.fire('input'); await modal.contentEl.querySelector('.life-image-preview-form').fire('submit');
 assert.equal(s.state.imageNotes[first.path], '需要保留：会议截图');
 const name = modal.contentEl.querySelector('INPUT'); name.value = '会议截图'; await modal.contentEl.querySelector('.life-image-rename-form').fire('submit');
 assert.deepEqual(s.renames, [['相册/一.png', '相册/会议截图.png']]); assert.equal(first.path, '相册/会议截图.png'); assert.equal(s.state.imageNotes[first.path], '需要保留：会议截图');
});

test('Command+Backspace moves the current image to the local vault trash and advances', async () => {
 const s = setup(), first = file('相册/一.png', '一.png'), second = file('相册/二.png', '二.png');
 s.view.openImagePreview(first, [first, second]); const modal = s.opened[0]; let prevented = false;
 await modal.keyHandler({metaKey: true, key: 'Backspace', target: modal.contentEl, preventDefault: () => {prevented = true;}});
 assert.equal(prevented, true); assert.deepEqual(s.trashed, ['相册/一.png']); assert.equal(modal.file.path, second.path); assert.equal(modal.closed, undefined);
});
