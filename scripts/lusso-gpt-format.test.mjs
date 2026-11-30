import test from 'node:test';
import assert from 'node:assert/strict';
import {chatAnswerSections,chatBlocks,chatInline,chatResultRow,chatProjectReferences,projectCardActions} from '../src/lib/lussoChatFormat.js';

test('typical answer becomes semantic headings, emphasis, lists, table, quote and code',()=>{
 const blocks=chatBlocks([
  'Intro **ready** and *provisional*.','## Quote results','',
  '2. [Project](/jobs/job-1)','3. Review it','',
  '- **Missing** colour','- Check the fixings','',
  '| Job | Status |','| --- | :--- |','| Alpha | Draft |','',
  '> No order sent.','',
  '```text','**literal**','```',
 ].join('\n'));
 assert.deepEqual(blocks.map(b=>b.kind),['paragraph','heading','list','list','table','quote','code']);
 assert.deepEqual(blocks[0].children.map(x=>x.kind),['text','strong','text','em','text']);
 assert.equal(blocks[2].start,2);
 assert.equal(blocks[3].ordered,false);
 assert.equal(blocks[4].rows[0][1][0].text,'Draft');
 assert.equal(blocks[6].text,'**literal**');
});

test('only real inline, allowlisted job references become card candidates, in stable order',()=>{
 const blocks=chatBlocks([
  '**[Quote](/jobs/job-1?section=quote&quote=q1)** and [Same project](/jobs/job-1).',
  '[Admin](/settings) [External](https://example.org) [Bad](javascript:alert)',
  '`[Example](/jobs/fictional)` <img src=x onerror=alert(1)>',
  '| Project | Status |','| --- | --- |','| [Other](/jobs/job-2) | Draft |',
 ].join('\n'));
 assert.deepEqual(chatProjectReferences(blocks),[
  {id:'job-1',paths:['/jobs/job-1?section=quote&quote=q1','/jobs/job-1']},
  {id:'job-2',paths:['/jobs/job-2']},
 ]);
 assert.equal(chatInline('<b>Literal</b>')[0].text,'<b>Literal</b>');
 assert.ok(chatInline('[no](javascript:alert) [no](//other.example)').every(t=>t.kind!=='link'));
});

test('card actions require records from the correct project and never open edit or delivery',()=>{
 const actions=projectCardActions([
  '/jobs/job-1?section=quote&mode=edit&quote=q1',
  '/jobs/job-1?section=quote&mode=review&quote=q1',
  '/jobs/job-1?section=quote&quote=foreign',
  '/jobs/job-1?section=measurements&sheet=s1',
  '/jobs/job-2?section=measurements',
  '/jobs/job-1?section=measurements&sheet=wrong',
  '/jobs/job-1?section=orders',
 ],'job-1',{getQuote:id=>({jobId:id==='q1'?'job-1':'job-2',quoteNumber:'QT-100'}),getMeasureSheet:id=>({jobId:id==='s1'?'job-1':'job-2',title:'Site check'})});
 assert.deepEqual(actions,[{label:'View QT-100',path:'/jobs/job-1?section=quote&mode=review&quote=q1'},{label:'Measure sheet: Site check',path:'/jobs/job-1?section=measurements&sheet=s1'}]);
});


test('each answer heading groups only its records and a result row preserves its reason',()=>{
 const sections=chatAnswerSections(chatBlocks('Intro\n\n## Unread messages\n- [Reply](/jobs/job-1?section=overview&panel=messages) · Check the latest reply.\n\n## Quote follow-ups\n- [Quote](/jobs/job-1?section=quote&quote=q1) · Check the draft.'));
 assert.equal(sections[0].heading,null);
 assert.equal(sections[1].heading.children[0].text,'Unread messages');
 assert.equal(sections[2].heading.children[0].text,'Quote follow-ups');
 assert.deepEqual(chatProjectReferences(sections[1].blocks),[{id:'job-1',paths:['/jobs/job-1?section=overview&panel=messages']}]);
 assert.deepEqual(chatResultRow(sections[1].blocks[0].items[0],()=>true),{path:'/jobs/job-1?section=overview&panel=messages',label:'Reply',detail:'Check the latest reply.'});
 assert.equal(chatResultRow(chatInline('Read [this](/jobs/job-1) for details'),()=>true),null);
 assert.equal(chatResultRow(chatInline('[Unknown](/jobs/job-1?section=quote&quote=q1)'),()=>false),null);
});
