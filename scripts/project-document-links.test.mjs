import test from 'node:test';
import assert from 'node:assert/strict';
import {PROJECT_DOCUMENT_NOTE,parseProjectDocumentLinks,projectDocumentLinks} from '../src/lib/projectDocumentLinks.js';
test('staff document notes allow only HTTPS links with an optional name',()=>{
 const links=parseProjectDocumentLinks('Tender | https://drive.google.com/folder\nhttps://example.org/plan.pdf\nBad | javascript:alert(1)\nhttps://user:pass@example.org/\nhttps://bad label');
 assert.deepEqual(links,[{name:'Tender',url:'https://drive.google.com/folder'},{name:'example.org',url:'https://example.org/plan.pdf'}]);
});
test('project document links stay on the intended project and deduplicate URLs',()=>{
 const description=PROJECT_DOCUMENT_NOTE+'\nTender | https://example.org/folder';
 const notes=[{jobId:'a',description},{jobId:'a',description},{jobId:'b',description},{jobId:'c',quoteId:'q',description},{jobId:'a',description:'Ordinary note\nhttps://example.org/extra'},{jobId:'a',description:PROJECT_DOCUMENT_NOTE+'\nhttps://example.org/deleted',deletedAt:'now'}];
 assert.deepEqual(projectDocumentLinks(notes,'a'),[{name:'Tender',url:'https://example.org/folder'}]);
 assert.deepEqual(projectDocumentLinks(notes,'c'),[]);
});
