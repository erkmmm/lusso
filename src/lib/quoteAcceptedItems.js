const isChoice = ({ type }) => type === 'Optional' || type === 'Multiple Choice';
const isNonProduct = ({ type }) => type === 'Heading' || type === 'Text';

/** The orderable rows and statuses for one accepted quote version, in quote order. */
export function quoteAcceptedItems(quote = {}) {
  const items = Array.isArray(quote.lineItems) ? quote.lineItems : [];
  const hasSavedSelection = Array.isArray(quote.selectedLineItemIds);
  // Accepted choices are literal. Never infer acceptance from preselected defaults.
  const chosenIds = new Set(hasSavedSelection ? quote.selectedLineItemIds : []);
  const rows = items.map(item => ({
    item,
    selection: isNonProduct(item) ? null : !isChoice(item) ? 'included' : chosenIds.has(item.id)
      ? 'selected' : hasSavedSelection ? 'not-selected' : 'unrecorded',
  }));
  const accepted = rows.filter(({ selection }) => selection === 'included' || selection === 'selected');
  return {
    rows,
    accepted,
    selectedCount: rows.filter(({ selection }) => selection === 'selected').length,
    notSelectedCount: rows.filter(({ selection }) => selection === 'not-selected').length,
    missingSelection: rows.some(({ selection }) => selection === 'unrecorded'),
  };
}
