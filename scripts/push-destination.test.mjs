import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

function worker(clients = []) {
  const listeners = {};
  const shown = [], opened = [];
  const self = {
    location:{origin:'https://app.lusso.com.au'},
    addEventListener(name,fn){listeners[name]=fn;},
    registration:{showNotification(title,options){shown.push({title,...options});}},
    clients:{async matchAll(){return clients;},async openWindow(url){opened.push(url);}},
  };
  runInNewContext(readFileSync(new URL('../public/sw.js',import.meta.url),'utf8'),{self,URL,URLSearchParams});
  return { listeners, shown, opened };
}
const legacy = '/jobs/project-10?panel=comms&message=message-12';
test('existing mobile pushes open Inbox and keep the exact message when app is closed',async ()=>{
  const {listeners,opened}=worker();
  let promise;
  listeners.notificationclick({notification:{data:{url:legacy},close(){}},waitUntil(p){promise=p;}});
  await promise;
  assert.equal(opened[0],'/inbox?message=message-12');
});
test('an already-open app is focused and routed to Inbox, not the project message panel',async ()=>{
  let focused=false, sent;
  const client={url:'https://app.lusso.com.au/today',async focus(){focused=true;},postMessage(x){sent=x;}};
  const {listeners,shown,opened}=worker([client]);
  listeners.push({data:{json:()=>({title:'A new SMS',type:'comm_inbound',url:legacy})},waitUntil(){}});
  assert.equal(shown[0].data.url,'/inbox?message=message-12');
  let promise;
  listeners.notificationclick({notification:{data:shown[0].data,close(){}},waitUntil(p){promise=p;}});
  await promise;
  assert.ok(focused);
  assert.equal(sent.url,'/inbox?message=message-12');
  assert.equal(opened.length,0);
});
test('quote notifications still go to the quote; off-site paths are rejected',async ()=>{
  for(const [url,dest] of [['/jobs/j?section=quote&quote=q','/jobs/j?section=quote&quote=q'],['//other.example','/']]){
    const {listeners,opened}=worker();
    let promise;
    listeners.notificationclick({notification:{data:{url},close(){}},waitUntil(p){promise=p;}});
    await promise;
    assert.equal(opened[0],dest);
  }
});
