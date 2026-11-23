import {quoteSections} from './quoteSections.js';

// Read the same groups the customer sees, including legacy unnamed groups and
// window letters. A manually repeated group name in another room is separate.
export function alternativeMembers(items, itemId) {
  return quoteSections(items).flatMap(room => room.entries).flatMap(entry => entry.blocks)
    .find(block => block.kind === 'choice' && block.items.some(item => item.id === itemId))?.items || [];
}

export function quoteOptionValue(items, item) {
  const partner = alternativeMembers(items, item.id).find(other => other.id !== item.id);
  return item.type === 'Multiple Choice' ? (partner ? `alternative:${partner.id}` : 'unlinked') : item.type;
}

function standalone(item, type = item.alternativeOriginalType || 'Required') {
  const next = {...item, type, choiceGroupId: null, choiceRequired: false,
    preselected: type === 'Optional' && !!item.alternativeOriginalPreselected};
  delete next.alternativeOriginalType;
  delete next.alternativeOriginalPreselected;
  return next;
}

function repairSingletons(items, affectedIds) {
  return items.map(item => {
    if (!affectedIds.has(item.id) || item.type !== 'Multiple Choice') return item;
    return alternativeMembers(items, item.id).length < 2 ? standalone(item) : item;
  });
}

function selectionAfter(quote, items, affectedIds, preferred = null) {
  const selected = quote.selectedLineItemIds || [];
  const valid = new Set(items.filter(item => ['Optional', 'Multiple Choice'].includes(item.type)).map(item => item.id));
  return selected.filter(id => !affectedIds.has(id) || (valid.has(id) && (!preferred || id === preferred)));
}

// One atomic editor change: convert the pair, join the target's existing group,
// align its room automatically and retain all pricing/specification snapshots.
export function changeQuoteOption(quote, itemId, value, newGroupId) {
  const items = quote.lineItems || [];
  const source = items.find(item => item.id === itemId);
  if (!source) return quote;
  const oldGroup = alternativeMembers(items, itemId);
  const oldIds = new Set(oldGroup.map(item => item.id));
  oldIds.add(itemId);
  if (!value.startsWith('alternative:')) {
    if (!['Required', 'Optional', 'Part'].includes(value)) return quote;
    const next = repairSingletons(items.map(item => item.id === itemId ? standalone(item, value) : item), oldIds);
    return {...quote, lineItems: next, selectedLineItemIds: selectionAfter(quote, next, oldIds)};
  }
  const target = items.find(item => item.id === value.slice('alternative:'.length));
  if (!target || target.id === itemId || target.type === 'Part' || source.type === 'Part') return quote;
  const targetGroup = alternativeMembers(items, target.id);
  if (targetGroup.some(item => item.id === itemId)) return quote;
  const members = targetGroup.length ? targetGroup : [target];
  const linkedIds = new Set([...members.map(item => item.id), itemId]);
  const groupId = target.choiceGroupId || newGroupId;
  if (!groupId) return quote;
  const chosen = members.find(item => (quote.selectedLineItemIds || []).includes(item.id))
    || (quote.selectedLineItemIds || []).includes(itemId) && source;
  const defaultItem = members.find(item => item.preselected) || (target.type === 'Required' ? target : null)
    || (source.preselected || source.type === 'Required' ? source : null);
  const required = members.some(item => item.choiceRequired || item.type === 'Required') || !!source.choiceRequired || source.type === 'Required';
  let next = items.map(item => linkedIds.has(item.id) ? {
    ...item, type: 'Multiple Choice', choiceGroupId: groupId, location: target.location || '', choiceRequired: required,
    preselected: item.id === defaultItem?.id,
    alternativeOriginalType: item.alternativeOriginalType || (item.type === 'Multiple Choice' ? 'Required' : item.type),
    alternativeOriginalPreselected: item.alternativeOriginalPreselected ?? !!item.preselected,
  } : item);
  next = repairSingletons(next, oldIds);
  return {...quote, lineItems: next,
    selectedLineItemIds: selectionAfter(quote, next, linkedIds, chosen?.id || '__none__')
      .filter(id => !oldIds.has(id) || linkedIds.has(id) || next.some(item => item.id === id && ['Optional', 'Multiple Choice'].includes(item.type)))};
}

export function updateAlternativeField(quote, itemId, field, value, update) {
  const items = quote.lineItems || [];
  const item = items.find(line => line.id === itemId);
  const group = alternativeMembers(items, itemId);
  const groupIds = new Set(group.map(line => line.id));
  return {...quote, lineItems: items.map(line => {
    if (line.id === itemId) return update(line, field, value);
    if (groupIds.has(line.id)) {
      if (field === 'preselected' && value) return {...line, preselected: false};
      if (field === 'choiceRequired') return {...line, choiceRequired: value};
      // Once explicitly linked, editing either room keeps the pair together.
      if (field === 'location' && item?.alternativeOriginalType) return {...line, location: value};
    }
    return line;
  })};
}

export function removeQuoteAlternative(quote, itemId) {
  const affected = new Set(alternativeMembers(quote.lineItems || [], itemId).map(item => item.id));
  affected.add(itemId);
  const items = repairSingletons((quote.lineItems || []).filter(item => item.id !== itemId), affected);
  return {...quote, lineItems: items, selectedLineItemIds: selectionAfter(quote, items, affected)};
}
