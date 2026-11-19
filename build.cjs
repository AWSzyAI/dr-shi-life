'use strict';
const fs=require('fs'),path=require('path');
const dir=__dirname;
const data=fs.readFileSync(path.join(dir,'data.js'),'utf8');
const journal=fs.readFileSync(path.join(dir,'journal.js'),'utf8');
const todos=fs.readFileSync(path.join(dir,'todos.js'),'utf8');
const collection=fs.readFileSync(path.join(dir,'collection.js'),'utf8');
const images=fs.readFileSync(path.join(dir,'images.js'),'utf8');
const mover=fs.readFileSync(path.join(dir,'image-mover.js'),'utf8');
const ui=fs.readFileSync(path.join(dir,'ui.js'),'utf8').replace(/^\uFEFF/,'');
const output='const __lifeData = (() => { const module = {exports:{}};\n'+data+'\nreturn module.exports; })();\nconst __todoData = (() => { const module = {exports:{}};\n'+todos+'\nreturn module.exports; })();\nconst __journalData = (() => { const module = {exports:{}};\n'+journal+'\nreturn module.exports; })();\n'+'const __collectionData = (() => { const module = {exports:{}};\n'+collection+'\nreturn module.exports; })();\n'+'const __imageData = (() => { const module = {exports:{}};\n'+images+'\nreturn module.exports; })();\n'+'const __imageOrganizer = (() => { const module = {exports:{}};\n'+mover+'\nreturn module.exports; })();\n'+ui;
new (require('vm').Script)(output,{filename:'main.js'});
if(process.argv.includes('--apply')) { fs.writeFileSync(path.join(dir,'main.js'),output); console.log('Built main.js: '+Buffer.byteLength(output)+' bytes'); }
else console.log('Preview: valid bundle, '+Buffer.byteLength(output)+' bytes. Use --apply to write main.js.');
