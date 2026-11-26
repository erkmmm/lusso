import test from 'node:test';
import assert from 'node:assert/strict';
import {projectContactChanges,projectContactSnapshot} from '../src/lib/projectContact.js';

const baseline=projectContactSnapshot({name:'Example',address:'Billing A',phone:'0400 000 000',email:'office@example.invalid'}, {siteAddress:'Site A'});

test('changing one contact field preserves an independently updated installation address',()=>{
 const latest={...baseline,siteAddress:'Site B',address:'Billing B'};
 const result=projectContactChanges(baseline,{...baseline,phone:'0400 000 001'},latest);
 assert.deepEqual(result,{conflicts:[],customer:{phone:'0400 000 001'},job:{}});
});

test('changing an installation address does not rewrite the customer or validate their old email',()=>{
 const base={...baseline,email:'legacy'};
 assert.deepEqual(projectContactChanges(base,{...base,siteAddress:'Site B'},base),
   {conflicts:[],customer:{},job:{siteAddress:'Site B'}});
});

test('conflicting edits stop both saves and can retry when the typed value is already local',()=>{
 const edits={...baseline,email:'new@example.invalid',siteAddress:'Site B'};
 assert.deepEqual(projectContactChanges(baseline,edits,{...baseline,email:'someone@example.invalid'}),
   {conflicts:['email'],customer:{},job:{}});
 assert.deepEqual(projectContactChanges(baseline,edits,edits),
   {conflicts:[],customer:{email:'new@example.invalid',secondaryEmail:''},job:{siteAddress:'Site B'}});
});
