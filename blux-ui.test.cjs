'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
class Node {
 constructor(tag='div',doc){this.tagName=tag.toUpperCase();this.ownerDocument=doc||{createElement:t=>new Node(t,this.ownerDocument)};this.children=[];this.events={};this.classList={add(){}};}
 append(n){this.children.push(n);}empty(){this.children=[];}setAttribute(){}focus(){}addEventListener(k,fn){this.events[k]=fn;}
 all(){return this.children.flatMap(n=>[n,...n.all()]);}
 async fire(k){this.events[k]?.({preventDefault(){}});await new Promise(r=>setImmediate(r));}
}
test('Blux page creates from its heading and opens the new document in editing mode',async()=>{
 let active;class Modal {constructor(){this.contentEl=new Node();}open(){active=this;this.onOpen();}close(){this.onClose();}}
 const module={exports:{}},shell=class{};
 vm.runInNewContext(fs.readFileSync(__dirname+'/ui.js','utf8')+';module.exports={LifeView};',{module,require:()=>({Plugin:shell,ItemView:shell,Modal,PluginSettingTab:shell,Notice:shell,setIcon(){}}),__imageOrganizer:{},__imageData:{},__lifeData:{},__todoData:require('./todos.js'),__collectionData:{},__journalData:{},console,setTimeout,clearTimeout});
 const view=Object.create(module.exports.LifeView.prototype),calls=[],file={path:'1-Projects/2026-01-12 Blux Inc/会议记录.md'};
 view.plugin={data:{createNote:async(kind,title)=>{calls.push([kind,title]);return file;}}};
 view.app={vault:{getAbstractFileByPath:()=>({...file,extension:'md'})},workspace:{getLeaf:()=>({openFile:async(f,options)=>calls.push([f.path,options.state.mode])})}};
 view.snapshot={collections:{blux:[]}};view.query='';view.limit=40;view.refresh=async()=>{calls.push('refresh');};
 const body=new Node();view.collection(body,'blux');const create=body.all().find(n=>n.tagName==='BUTTON'&&n.children.some(c=>c.textContent==='新建工作文档'));assert.ok(create);
 await create.fire('click');const nodes=active.contentEl.all();assert.ok(nodes.some(n=>n.textContent==='新建工作文档'));
 nodes.find(n=>n.tagName==='INPUT').value='会议记录';await nodes.find(n=>n.tagName==='FORM').fire('submit');
 assert.deepEqual(calls,[['blux','会议记录'],'refresh',[file.path,'source']]);
});
