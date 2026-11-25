// Device-local choices are a convenience until acceptance; accepted server
// choices remain authoritative. Staff previews use a separate storage key.
export const quoteChoiceDraftKey = (id, token, preview) => `lusso_quote_choices:${preview ? 'preview' : 'client'}:${id}:${token}`;
const signature = quote => JSON.stringify((quote.lineItems || [])
  .filter(li => li.type === 'Optional' || li.type === 'Multiple Choice')
  .map(li => [li.id, li.type, li.location || '', li.choiceGroupId || '']).sort((a, b) => a[0].localeCompare(b[0])));
export function readQuoteChoiceDraft(storage, key, quote) {
  if (quote.status === 'Accepted' || quote.acceptedAt) return null;
  try {
    const saved = JSON.parse(storage.getItem(key));
    if (!saved || saved.signature !== signature(quote) || !Array.isArray(saved.ids)) return null;
    const allowed = new Set((quote.lineItems || []).filter(li => li.type === 'Optional' || li.type === 'Multiple Choice').map(li => li.id));
    return [...new Set(saved.ids.filter(id => allowed.has(id)))];
  } catch { return null; }
}
export function saveQuoteChoiceDraft(storage, key, quote, ids) {
  if (quote.status === 'Accepted' || quote.acceptedAt) return false;
  try { storage.setItem(key, JSON.stringify({ signature: signature(quote), ids })); return true; }
  catch { return false; }
}
