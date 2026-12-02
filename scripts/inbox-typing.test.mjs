import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

function memoHooks() {
 const slots=[];let cursor=0;
 return {reset(){cursor=0;},useMemo(build,deps){const index=cursor++,previous=slots[index];if(!previous||deps.some((d,i)=>!Object.is(d,previous.deps[i]))){slots[index]={deps,value:build()};}return slots[index].value;}};
}
test('typing does not reload the quote directory or recompute follow-ups; messages and data updates still invalidate it',async()=>{
 const hooks=memoHooks();let tick=0,reads=0,analyses=0;
 const context=vm.createContext({console});
 const mod=new vm.SourceTextModule(readFileSync(new URL('../src/hooks/useMessageFollowup.js',import.meta.url),'utf8'),{context});
 const deps={
  react:{useMemo:hooks.useMemo,useEffect:()=>{},useRef:x=>({current:x}),useState:x=>[x,()=>{}]},
  './useDataRefresh':{useDataRefresh:()=>tick},
  '../lib/messageFollowups':{buildMessageFollowups:()=>{analyses++;return [{kind:'waiting',row:{id:'m'}}];},fetchFollowupRows:()=>[],followupDraft:()=>''},
  '../store/data':{getCustomers:()=>[],getJobs:()=>[],getQuotes:()=>{reads++;return [];},publicQuoteUrl:()=>''},
  '../lib/quoteVersions':{reportingQuotes:x=>x},'../lib/supabase':{supabase:null},'../contexts/UserProfileContext':{useProfile:()=>({displayName:'Fictional Staff'})},
 };
 await mod.link(name=>{const exports=deps[name];return new vm.SyntheticModule(Object.keys(exports),function(){for(const[k,v]of Object.entries(exports))this.setExport(k,v);},{context});});await mod.evaluate();
 const useFollowup=mod.namespace.useMessageFollowup;let messages=[{id:'m'}];
 function render(body){hooks.reset();return useFollowup({messages,draft:{form:{body},checking:false},requested:false});}
 assert.equal(render('').canPrepare,true);
 for(let n=1;n<=100;n++)assert.equal(render('x'.repeat(n)).canPrepare,false);
 assert.equal(reads,1);assert.equal(analyses,1);
 messages=[...messages,{id:'new reply'}];render('still typing');assert.equal(reads,2);
 tick++;render('still typing');assert.equal(reads,3);
});

test('draft updates reuse the directory and conversation grouping, while new messages invalidate grouping',()=>{
 const source=readFileSync(new URL('../src/pages/Inbox.jsx',import.meta.url),'utf8');
 const directory=source.slice(source.indexOf('  const directory = useMemo'),source.indexOf('  const customerByEnquiry = useMemo'));
 const grouping=source.slice(source.indexOf('  const baseConversations = useMemo'),source.indexOf('  for(const row of draftStore.list())'));
 const hooks=memoHooks();let reads=0,groups=0;
 const customer={id:'c',name:'Fiction'},job={id:'j',customerId:'c'};
 const context={useMemo:hooks.useMemo,getCustomers:()=>{reads++;return[customer];},getJobs:()=>{reads++;return[job];},dataTick:0,comms:[{id:'m',customer_id:'c',job_id:'j',created_at:'2026-12-03'}],leads:[],customerByEnquiry:new Map(),buildConversations:rows=>{groups++;return [{key:'c',messages:rows,lastAt:'2026-12-03'}];},leadIdentityKey:()=>'',enquiryMessage:()=>{},enquiryToConv:()=>{}};
 const render=vm.compileFunction(directory+grouping+'return {directory,baseConversations,allConvs};',Object.keys(context));
 const run=()=>{hooks.reset();return render(...Object.values(context));};
 const first=run();for(let n=0;n<100;n++){const current=run();assert.equal(current.baseConversations,first.baseConversations);current.allConvs[0].draft={body:'x'.repeat(n)};}
 assert.equal(first.baseConversations[0].draft,undefined,'draft overlays never mutate cached conversations');assert.equal(reads,2);assert.equal(groups,1);
 context.comms=[...context.comms,{id:'reply',customer_id:'c'}];run();assert.equal(groups,2);assert.equal(reads,2);
 context.dataTick++;run();assert.equal(groups,3);assert.equal(reads,4);
});
