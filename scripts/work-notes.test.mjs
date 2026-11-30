import test from 'node:test';
import assert from 'node:assert/strict';
import {isOpenTodo,splitWorkNotes} from '../src/lib/workNotes.js';
const document={id:'document',jobId:'project',kind:'note',description:'Project document links\nPlans | https://example.invalid/folder'};
test('separates context, open actions, history and staff documents',()=>{
 const context={id:'note',kind:'note',status:'pending'};
 const formerlyTicked={id:'ticked',kind:'note',completedAt:'past',status:'completed'};
 const undated={id:'undated',kind:'todo',status:'pending'};
 const dated={id:'dated',dueDate:'2026-11-30',status:'pending'};
 const closed={id:'done',kind:'todo',status:'completed'};
 assert.deepEqual(splitWorkNotes([context,undated,document,dated,closed,formerlyTicked]),{notes:[context,formerlyTicked],open:[undated,dated],done:[closed]});
 assert.equal(isOpenTodo({...document,kind:'todo',dueDate:'2026-11-30'}),false);
 assert.equal(isOpenTodo(context),false);
});
test('a project shows shared customer notes but does not mix in a sibling project’s work',()=>{
 const shared={id:'shared',customerId:'c'};
 const thisProject={id:'work',jobId:'project',kind:'todo'};
 const other={id:'other',customerId:'c',jobId:'elsewhere',kind:'todo'};
 assert.deepEqual(splitWorkNotes([shared,other,thisProject,{...thisProject,deletedAt:'yes'}],'project'),
   {notes:[shared],open:[thisProject],done:[]});
});
