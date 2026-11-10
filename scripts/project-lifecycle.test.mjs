import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
const memory=new Map();
globalThis.localStorage={getItem:k=>memory.get(k) ?? null,setItem:(k,v)=>memory.set(k,String(v)),removeItem:k=>memory.delete(k)};
const events=new EventTarget();
globalThis.window={dispatchEvent:e=>events.dispatchEvent(e),addEventListener:(...args)=>events.addEventListener(...args),removeEventListener:(...args)=>events.removeEventListener(...args)};
const mock={name:'test-isolated-store',enforce:'pre',transform(code,id){if(id.endsWith('/src/store/storage.js')) return code.replace("import { compressToUTF16, decompressFromUTF16 } from 'lz-string';","import LZ from 'lz-string';const {compressToUTF16,decompressFromUTF16}=LZ;");},resolveId(id){if(/(?:^|\/)store\/db(?:\.js)?$/.test(id) || id==='./db') return '\0test-db';if(/(?:^|\/)lib\/supabase(?:\.js)?$/.test(id) || id==='./supabase') return '\0test-supabase';},load(id){if(id==='\0test-lz')return 'import LZ from "lz-string/libs/lz-string.js";export const {compressToUTF16,decompressFromUTF16}=LZ;';if(id==='\0test-db')return 'export const fromDb=row=>Object.fromEntries(Object.entries(row).map(([k,v])=>[k==="includes_gst"?"includesGST":k.replace(/_([a-z])/g,(_,c)=>c.toUpperCase()),v]));export const db=new Proxy({},{get:()=>()=>Promise.resolve()});export const batchUpsertCustomers=async()=>({});export const batchUpsertPricedItems=async()=>({});export const hydrateFromSupabase=async()=>({});';if(id==='\0test-supabase')return 'export const supabase={auth:{getSession:async()=>({data:{session:{access_token:"fictional-test-token"}}})}};';}};
test('project stages follow real work and retain later and closed stages',async()=>{
 const vite=await createServer({configFile:false,root:new URL('..',import.meta.url).pathname,plugins:[mock],server:{middlewareMode:true,hmr:false},logLevel:'error'});
 try {
  const data=await vite.ssrLoadModule('/src/store/data.js');
  const lifecycle=await vite.ssrLoadModule('/src/lib/projectLifecycle.js');
  data.saveCustomer({id:'customer',name:'TEST Customer',address:'Test address'});
  const job=data.createJob({customerId:'customer',siteAddress:'Test site'});
  assert.equal(job.title,'TEST Customer — Test site');assert.equal(job.status,'New Enquiry');
  data.saveCalendarEvent({id:'measure',jobId:job.id,eventType:'measure',status:'Scheduled'});
  assert.equal(data.getJob(job.id).status,'Measure Booked');
  data.saveMeasureSheet({id:'sheet',jobId:job.id,lineItems:[]});
  assert.equal(data.getJob(job.id).status,'Measure Booked','empty worksheet is not a completed measure');
  data.saveMeasureSheet({id:'sheet',jobId:job.id,lineItems:[{id:'line',widthMm:2000,dropMm:2400}]});
  assert.equal(data.getJob(job.id).status,'Measured');
  data.saveQuote({id:'q',jobId:job.id,customerId:'customer',title:'Curtain quote',status:'Draft',lineItems:[]});
  assert.equal(lifecycle.projectStatusLabel(data.getJob(job.id).status),'Draft quote');
  data.saveQuote({id:'q',jobId:job.id,customerId:'customer',title:'Edited quote',status:'Draft',lineItems:[]});
  assert.equal(data.getJob(job.id).status,'Quote Required','saving never pretends email was sent');
  data.sendQuote('q');assert.equal(data.getJob(job.id).status,'Quoted');
  data.advanceJobStatus(job.id,'Quote Required');assert.equal(data.getJob(job.id).status,'Quoted');
  data.advanceJobStatus(job.id,'Approved');assert.equal(lifecycle.projectStatusLabel(data.getJob(job.id).status),'Accepted');
  data.saveMeasureSheet({id:'sheet',jobId:job.id,lineItems:[{id:'line',widthMm:2100,dropMm:2400}]});
  assert.equal(data.getJob(job.id).status,'Approved');
  data.advanceJobStatus(job.id,'Ordered');
  data.saveCalendarEvent({id:'install1',jobId:job.id,eventType:'install',status:'Scheduled'});
  data.saveCalendarEvent({id:'install2',jobId:job.id,eventType:'install',status:'Scheduled'});
  data.saveCalendarEvent({id:'install1',jobId:job.id,eventType:'install',status:'Completed'});
  assert.equal(data.getJob(job.id).status,'Installation Booked','another installation remains unfinished');
  data.saveCalendarEvent({id:'install2',jobId:job.id,eventType:'install',status:'Completed'});
  assert.equal(data.getJob(job.id).status,'Completed');
  for(const status of ['Completed','Lost','Cancelled']) {
   data.updateJobStatus(job.id,status);data.advanceJobStatus(job.id,'Ordered');
   assert.equal(data.getJob(job.id).status,status);
  }
  const trial=data.createJob({customerId:'customer'});
  data.saveQuote({id:'test-q',jobId:trial.id,title:'TEST supplier trial',status:'Draft',lineItems:[]});
  assert.equal(data.getJob(trial.id).status,'New Enquiry');
 }finally{await vite.close();}
});
