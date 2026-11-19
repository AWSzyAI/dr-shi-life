'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
class Node{
 constructor(tag='div',doc){this.tagName=tag.toUpperCase();this.ownerDocument=doc||{createElement:t=>new Node(t,this.ownerDocument)};this.children=[];this.events={};this.dataset={};this.classList={add(){}};this.isConnected=true;this.style={setProperty:(k,v)=>{this.style[k]=v;}};}
 append(n){n.parentElement=this;this.children.push(n);}empty(){this.children=[];}setAttribute(){}focus(){this.ownerDocument.activeElement=this;this.focused=true;}blur(){this.blurred=true;if(this.ownerDocument.activeElement===this)this.ownerDocument.activeElement=null;this.events.blur?.();}requestSubmit(){if(this.all().some(n=>n.required&&!n.value)){this.invalid=true;return;}this.events.submit?.({preventDefault(){}});}addEventListener(k,fn){this.events[k]=fn;}
 all(){return this.children.flatMap(n=>[n,...n.all()]);}querySelector(s){return this.all().find(n=>n.tagName===s.toUpperCase());}
 async fire(k){this.events[k]?.({preventDefault(){}});await new Promise(r=>setImmediate(r));}
}
function setup(path='0-Inbox/随手记/one.md',win){
 const module={exports:{}},shell=class{},notices=[];class Modal{constructor(){this.contentEl=new Node();this.contentEl.ownerDocument.defaultView=win;this.modalEl=new Node();}close(){this.closed=true;this.onClose();}}
 vm.runInNewContext(fs.readFileSync(__dirname+'/ui.js','utf8')+';module.exports={EntryEditModal};',{module,require:()=>({Plugin:shell,ItemView:shell,Modal,PluginSettingTab:shell,Notice:class{constructor(s){notices.push(s);}},setIcon(){}}),__imageOrganizer:{},__imageData:{},__lifeData:{},__todoData:require('./todos.js'),__collectionData:{},__journalData:{},console,setTimeout,clearTimeout});
 const drafts={},calls={deleted:0,updated:0,refreshed:0},entry={path,raw:'saved',body:'saved',created:'2026-09-24T00:00:00Z'};
 const plugin={getDraft:k=>drafts[k],setDraft:(k,v)=>{if(v===null)delete drafts[k];else drafts[k]=v;},saveState:async()=>{},data:{deleteScratch:async()=>{calls.deleted++;},updateEntry:async()=>{calls.updated++;}}};
 const view={app:{},plugin,contentEl:new Node(),openFile:async()=>{},refresh:async()=>{calls.refreshed++;}};
 const modal=new module.exports.EntryEditModal(view,entry);modal.onOpen();const nodes=modal.contentEl.all();return {modal,plugin,drafts,calls,notices,nodes,button:label=>nodes.find(n=>n.tagName==='BUTTON'&&(n.textContent===label||n.children.some(c=>c.textContent===label)))};
}
test('delete requires confirmation, supports cancellation, clears draft and refreshes after success',async()=>{
 const s=setup(),text=s.nodes.find(n=>n.tagName==='TEXTAREA');text.value='unsaved';await text.fire('input');
 const remove=s.button('删除这条随手记');await remove.fire('click');assert.equal(s.calls.deleted,0);assert.equal(s.button('取消删除').hidden,false);
 await s.button('取消删除').fire('click');assert.equal(s.calls.deleted,0);assert.equal(s.button('取消删除').hidden,true);
 await remove.fire('click');await remove.fire('click');assert.equal(s.calls.deleted,1);assert.equal(s.calls.refreshed,1);assert.equal(Object.keys(s.drafts).length,0);assert.equal(s.modal.closed,true);
});
test('failed deletion retains edited draft and re-enables editing',async()=>{
 const s=setup(),text=s.nodes.find(n=>n.tagName==='TEXTAREA');text.value='unsaved';await text.fire('input');s.plugin.data.deleteScratch=async()=>{throw Error('conflict');};
 const remove=s.button('删除这条随手记');await remove.fire('click');await remove.fire('click');assert.equal(s.drafts['edit:0-Inbox/随手记/one.md'].body,'unsaved');assert.equal(text.disabled,false);assert.ok(!s.modal.closed);assert.equal(s.calls.refreshed,0);assert.ok(s.nodes.some(n=>n.textContent?.includes('conflict')));
});
test('pending deletion blocks a concurrent save and second delete',async()=>{
 const s=setup();let finish;s.plugin.data.deleteScratch=()=>{s.calls.deleted++;return new Promise(r=>finish=r);};const remove=s.button('删除这条随手记');await remove.fire('click');await remove.fire('click');await remove.fire('click');await s.nodes.find(n=>n.tagName==='FORM').fire('submit');assert.equal(s.calls.deleted,1);assert.equal(s.calls.updated,0);finish();await new Promise(r=>setImmediate(r));assert.equal(s.modal.closed,true);
});
test('maxim editing retains save behavior without a scratch deletion action',async()=>{
 const s=setup('4-Resources/箴言/one.md');assert.equal(s.button('删除这条随手记'),undefined);await s.nodes.find(n=>n.tagName==='FORM').fire('submit');assert.equal(s.calls.updated,1);assert.equal(s.calls.refreshed,1);
});

function eventTarget(values={}){const listeners=new Map();return {...values,listeners,addEventListener(k,f){listeners.set(k,f);},removeEventListener(k,f){if(listeners.get(k)===f)listeners.delete(k);},emit(k){listeners.get(k)?.();}};}
test('top save commits latest text after dismissing the keyboard; dismiss alone preserves draft',async()=>{
 const s=setup(),text=s.nodes.find(n=>n.tagName==='TEXTAREA'),save=s.button('保存修改');
 assert.equal(save.parentElement.parentElement,s.modal.contentEl);
 text.value='手机输入的新内容';await text.fire('input');text.focus();await s.button('收起键盘').fire('click');
 assert.equal(text.blurred,true);assert.equal(s.calls.updated,0);assert.equal(s.drafts['edit:0-Inbox/随手记/one.md'].body,text.value);
 let written;s.plugin.data.updateEntry=async(entry,body)=>{written=body;};text.focus();await save.fire('click');assert.equal(written,'手机输入的新内容');assert.equal(text.blurred,true);assert.equal(s.modal.closed,true);
});
test('top save preserves required validation and failed-save draft',async()=>{
 const s=setup(),text=s.nodes.find(n=>n.tagName==='TEXTAREA');text.value='';await s.button('保存修改').fire('click');assert.equal(s.calls.updated,0);assert.ok(!s.modal.closed);
 text.value='必须保留的草稿';s.plugin.data.updateEntry=async()=>{throw Error('write failed');};await s.button('保存修改').fire('click');
 assert.equal(s.drafts['edit:0-Inbox/随手记/one.md'].body,text.value);assert.equal(s.button('保存修改').disabled,false);assert.equal(s.button('收起键盘').disabled,false);assert.ok(!s.modal.closed);
});
test('editor follows keyboard resize and viewport pan, restores height, and removes listeners on close',()=>{
 const viewport=eventTarget({height:780,offsetTop:0}),win=eventTarget({innerHeight:800,visualViewport:viewport}),s=setup(undefined,win),style=s.modal.modalEl.style;
 assert.equal(style['--life-visible-height'],'780px');viewport.height=340;viewport.offsetTop=55;viewport.emit('resize');assert.equal(style['--life-visible-height'],'340px');assert.equal(style['--life-visible-top'],'55px');
 viewport.offsetTop=75;viewport.emit('scroll');assert.equal(style['--life-visible-top'],'75px');viewport.height=780;viewport.offsetTop=0;viewport.emit('resize');assert.equal(style['--life-visible-height'],'780px');
 s.modal.close();assert.equal(viewport.listeners.size,0);assert.equal(win.listeners.size,0);
});
test('viewport fallback resizes without VisualViewport and opening does not summon keyboard',async()=>{
 const win=eventTarget({innerHeight:600}),s=setup(undefined,win),text=s.nodes.find(n=>n.tagName==='TEXTAREA');assert.equal(s.modal.modalEl.style['--life-visible-height'],'600px');win.innerHeight=320;win.emit('resize');assert.equal(s.modal.modalEl.style['--life-visible-height'],'320px');
 await new Promise(r=>setTimeout(r,50));assert.ok(!text.focused);s.modal.close();assert.equal(win.listeners.size,0);
});
