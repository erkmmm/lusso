import test from 'node:test';
import assert from 'node:assert/strict';
import { readQuoteChoiceDraft, saveQuoteChoiceDraft, quoteChoiceDraftKey } from '../src/lib/quoteChoiceDraft.js';
const store = () => { const data = new Map(); return { getItem: k => data.get(k), setItem: (k, v) => data.set(k, v) }; };
const quote = { status: 'Sent', lineItems: [{ id: 'manual', type: 'Multiple Choice', location: 'Bedroom', choiceGroupId: 'operation' }, { id: 'motor', type: 'Multiple Choice', location: 'Bedroom', choiceGroupId: 'operation' }] };
test('choices and intentional empty selection survive reload', () => {
 const s = store(); saveQuoteChoiceDraft(s, 'q', quote, ['motor']); assert.deepEqual(readQuoteChoiceDraft(s, 'q', quote), ['motor']);
 saveQuoteChoiceDraft(s, 'q', quote, []); assert.deepEqual(readQuoteChoiceDraft(s, 'q', quote), []);
});
test('accepted server choices take priority and previews are isolated', () => {
 const s = store(); saveQuoteChoiceDraft(s, 'q', quote, ['motor']); assert.equal(readQuoteChoiceDraft(s, 'q', { ...quote, status: 'Accepted' }), null);
 assert.notEqual(quoteChoiceDraftKey('q', 't', true), quoteChoiceDraftKey('q', 't', false));
});
test('changed option sets invalidate drafts; corrupt or blocked storage is safe', () => {
 const s = store(); saveQuoteChoiceDraft(s, 'q', quote, ['motor']); assert.equal(readQuoteChoiceDraft(s, 'q', { ...quote, lineItems: quote.lineItems.slice(0, 1) }), null);
 s.setItem('q', '{'); assert.equal(readQuoteChoiceDraft(s, 'q', quote), null);
 const bad = { getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); } };
 assert.equal(readQuoteChoiceDraft(bad, 'q', quote), null); assert.equal(saveQuoteChoiceDraft(bad, 'q', quote, []), false);
});
