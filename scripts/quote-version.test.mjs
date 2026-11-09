import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
import {sameQuoteVersion} from '../src/lib/quoteVersion.js';
test('same instant matches across server/client timezone and fractional formats',()=>{
 for(const [a,b] of [['2026-11-09T04:47:53.210Z','2026-11-09T04:47:53.21+00:00'],['2026-11-09T14:47:53.210+10:00','2026-11-09T04:47:53.210000Z'],[null,undefined]])assert.equal(sameQuoteVersion(a,b),true);
 for(const [a,b] of [['2026-11-09T04:47:53.210Z','2026-11-09T04:47:53.211Z'],['2026-11-09T04:47:53.210Z','2026-11-09T04:47:53.210001Z'],['2026-11-09T04:47:53.210001Z','2026-11-09T04:47:53.210002Z'],['invalid','different'],[null,'2026-11-09T04:47:53.210Z']])assert.equal(sameQuoteVersion(a,b),false);
});
function hook(cached,source){
 const memory=new Map(),key='ui.project-quote-edit.v1:user:job:q',cells=[];let cursor=0;
 if(cached)memory.set(key,JSON.stringify(cached));
 const context={sameQuoteVersion,useAuth:()=>({user:{id:'user'}}),useProjectWorkspace:()=>({jobId:'job'}),useCallback:fn=>fn,
  useState:init=>{const index=cursor++;if(!(index in cells))cells[index]=typeof init==='function'?init():init;return[cells[index],value=>cells[index]=typeof value==='function'?value(cells[index]):value];},
  useRef:init=>{const index=cursor++;return cells[index] || (cells[index]={current:init});},useEffect:fn=>fn(),localStorage:{getItem:k=>memory.get(k)||null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)}};
 const code=fs.readFileSync(new URL('../src/hooks/useWorkspaceQuoteForm.js',import.meta.url),'utf8').replace(/^import .*\n/gm,'').replace('export default function','function');
 const useHook=vm.runInNewContext(code+';useWorkspaceQuoteForm',context);
 return {run:()=>{cursor=0;return useHook(()=>source,source);},memory,key};
}
test('real editor hook restores unsaved edits and legacy PDFs after server timestamp normalization',()=>{
 const baseline='2026-11-09T04:47:53.210Z',server='2026-11-09T04:47:53.21+00:00';
 const documents=[{id:'old-pdf',path:'quote/old-pdf.pdf',name:'Older brochure',sizeBytes:13369405}];
 const source={id:'q',jobId:'job',updatedAt:server,documents,title:'Saved title'};
 const cached={sourceVersion:baseline,form:{...source,title:'Unsaved title',documents,contentOrder:['document:old-pdf']}};
 const fixture=hook(cached,source),[form,,actions]=fixture.run();
 assert.equal(actions.conflict,false);assert.equal(form.title,'Unsaved title');assert.deepEqual(JSON.parse(JSON.stringify(form.documents)),documents);
 assert.doesNotThrow(()=>actions.checkFresh(source));
 actions.markSaved({...form,updatedAt:baseline});assert.doesNotThrow(()=>actions.checkFresh(source));
 assert.throws(()=>actions.checkFresh({...source,updatedAt:'2026-11-09T04:48:00Z'}),/changed elsewhere/);
});
test('real changes still preserve the unsaved copy and block overwriting the newer quote',()=>{
 const cached={sourceVersion:'2026-11-09T04:00:00Z',form:{id:'q',jobId:'job',title:'Unsaved work'}};
 const source={id:'q',jobId:'job',updatedAt:'2026-11-09T04:01:00Z',title:'Newer saved work'};
 const fixture=hook(cached,source),[form,,actions]=fixture.run();assert.equal(actions.conflict,true);assert.equal(form.title,'Newer saved work');assert.ok(fixture.memory.has(fixture.key));
});
