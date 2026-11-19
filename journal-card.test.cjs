'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
class Node{
 constructor(tag='div',doc){this.tagName=tag.toUpperCase();this.ownerDocument=doc||{createElement:t=>new Node(t,this.ownerDocument)};this.children=[];this.events={};this.attrs={};}
 append(n){this.children.push(n);n.parent=this;}setAttribute(k,v){this.attrs[k]=v;}addEventListener(k,v){this.events[k]=v;}
 all(){return this.children.flatMap(n=>[n,...n.all()]);}closest(selector){return selector.split(',').some(t=>t.trim().toUpperCase()===this.tagName)?this:this.parent?.closest(selector);}
 async fire(type,options={}){this.events[type]?.({target:this,preventDefault(){},...options});await new Promise(r=>setImmediate(r));}
}
function setup(date='2026-09-24'){
 const module={exports:{}},shell=class{};vm.runInNewContext(fs.readFileSync(__dirname+'/ui.js','utf8')+';module.exports={LifeView};',{module,require:()=>({Plugin:shell,ItemView:shell,Modal:shell,PluginSettingTab:shell,Notice:shell,setIcon(){}}),__imageOrganizer:{},__imageData:{},__lifeData:{},__todoData:require('./todos.js'),__collectionData:{},__journalData:{journalExcerpt:text=>text,excerpt:text=>text},console,setTimeout,clearTimeout});
 const calls={read:[],edit:[],day:[]},view=Object.create(module.exports.LifeView.prototype);view.readFile=async(...args)=>calls.read.push(args);view.openFile=async path=>calls.edit.push(path);view.openDay=async d=>calls.day.push(d);
 const card=view.journalCard(new Node(),{path:'notes/journal.md',name:'2026-09-24 日记',date,text:'journal body'},'phd');return {card,calls};
}
test('journal card opens on double click or focused Enter, not single click',async()=>{
 const {card,calls}=setup();await card.fire('click');assert.equal(calls.read.length,0);await card.fire('dblclick');await card.fire('keydown',{key:'Enter'});assert.deepEqual(calls.read,[['notes/journal.md','phd'],['notes/journal.md','phd']]);assert.equal(card.tabIndex,0);
});
test('edit and same-day controls follow the date in header, with no footer or read button',async()=>{
 const {card,calls}=setup(),header=card.children[0];assert.equal(header.tagName,'HEADER');assert.equal(header.children.at(-2).tagName,'TIME');const actions=header.children.at(-1);assert.equal(actions.className,'life-journal-meta-actions');const [edit,day]=actions.children;await edit.fire('click');await day.fire('click');assert.deepEqual(calls.edit,['notes/journal.md']);assert.deepEqual(calls.day,['2026-09-24']);
 await card.fire('dblclick',{target:edit.children.at(-1)});await card.fire('keydown',{target:day,key:'Enter'});assert.equal(calls.read.length,0);assert.equal(card.all().filter(n=>n.tagName==='BUTTON').length,2);assert.ok(!card.all().some(n=>n.tagName==='FOOTER'));
});
test('undated journal keeps edit action without an invented same-day action',()=>{
 const {card}=setup(null);assert.equal(card.all().filter(n=>n.tagName==='BUTTON').length,1);assert.ok(card.all().some(n=>n.tagName==='TIME'&&n.textContent==='日期未标注'));
});
