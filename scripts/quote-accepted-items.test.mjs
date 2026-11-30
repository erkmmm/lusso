import test from 'node:test';
import assert from 'node:assert/strict';
import { quoteAcceptedItems } from '../src/lib/quoteAcceptedItems.js';
import { deliveryOverview } from '../src/lib/workflowOverview.js';

const lines = Object.freeze([
  { id: 'heading', type: 'Heading', location: 'Bedroom A' },
  { id: 'chain-a', type: 'Multiple Choice', location: 'Bedroom A', preselected: true },
  { id: 'battery-a', type: 'Multiple Choice', location: 'Bedroom A' },
  { id: 'chain-b', type: 'Multiple Choice', location: 'Bedroom B', preselected: true },
  { id: 'battery-b', type: 'Multiple Choice', location: 'Bedroom B' },
  { id: 'remote', type: 'Part', location: 'Bedroom B' },
  { id: 'charger', type: 'Required', location: 'Whole job' },
  { id: 'hub', type: 'Optional', location: 'Whole job', preselected: true },
].map(Object.freeze));
const selections = Object.freeze(['battery-b', 'battery-a']);
const accepted = Object.freeze({ id: 'quote', status: 'Accepted', lineItems: lines, selectedLineItemIds: selections });

test('accepted quote review uses actual choices, keeps included products and parts, and keeps quote order', () => {
  const review = quoteAcceptedItems(accepted);
  assert.deepEqual(review.accepted.map(r => r.item.id), ['battery-a', 'battery-b', 'remote', 'charger']);
  assert.deepEqual(review.rows.map(r => r.selection), [null, 'not-selected', 'selected', 'not-selected', 'selected', 'included', 'included', 'not-selected']);
  assert.deepEqual(review.rows.map(r => r.item), lines);
  assert.equal(review.selectedCount, 2);
  assert.equal(review.notSelectedCount, 3);
  assert.equal(review.missingSelection, false);
  assert.deepEqual(accepted.selectedLineItemIds, ['battery-b', 'battery-a']);
});

test('order checking and accepted quote review use exactly the same rows', () => {
  const delivery = deliveryOverview({ status: 'Approved' }, [accepted], [], []);
  assert.deepEqual(delivery.approvedItems.map(r => r.item), quoteAcceptedItems(accepted).accepted.map(r => r.item));
});

test('an explicit empty selection excludes every optional item without re-applying defaults', () => {
  const review = quoteAcceptedItems({ ...accepted, selectedLineItemIds: [] });
  assert.deepEqual(review.accepted.map(r => r.item.id), ['remote', 'charger']);
  assert.equal(review.selectedCount, 0);
  assert.equal(review.notSelectedCount, 5);
  assert.equal(review.missingSelection, false);
});

test('unrecorded legacy choices are not shown as confirmed rejections or accepted items', () => {
  const review = quoteAcceptedItems({ ...accepted, selectedLineItemIds: null });
  assert.deepEqual(review.accepted.map(r => r.item.id), ['remote', 'charger']);
  assert.equal(review.rows.find(r => r.item.id === 'chain-a').selection, 'unrecorded');
  assert.equal(review.notSelectedCount, 0);
  assert.equal(review.missingSelection, true);
});
