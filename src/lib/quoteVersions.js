// Stored rows are immutable sent versions or one working draft of a logical quote.
// Their database numbers remain unique; customers and staff see the family reference.
export function quoteVersion(q = {}) {
  q = q || {};
  const legacy = q.lineItems?.find(l => l.quoteWorkflow)?.quoteWorkflow;
  const info = q.revisionInfo || legacy || {};
  const reference = info.reference || q.title?.match(/\[Revision \d+ of ([^\]]+)\]/)?.[1] || q.quoteNumber || '';
  return { ...info, familyId: info.familyId || q.id, revision: Number(info.revision) || 1, reference };
}
export const quoteReference = q => quoteVersion(q).reference;
export const quoteTitle = q => String(q?.title || '').replace(/\s*\[Revision \d+[^\]]*\]$/, '');
const draft = q => String(q.status).toLowerCase() === 'draft';
const valid = q => q && !q.deletedAt && !/^test\b/i.test(String(q.title || '').trim());
export function quoteFamilies(quotes = []) {
  const families = new Map();
  for (const q of quotes.filter(valid)) {
    const key = `${q.jobId || q.customerId || ''}:${quoteVersion(q).familyId}`;
    if (!families.has(key)) families.set(key, []);
    families.get(key).push(q);
  }
  return [...families.values()].map(rows => rows.sort((a, b) =>
    quoteVersion(b).revision - quoteVersion(a).revision
    || Date.parse(b.sentAt || b.updatedAt || b.createdAt || 0) - Date.parse(a.sentAt || a.updatedAt || a.createdAt || 0)
    || String(a.id).localeCompare(String(b.id))));
}
export const sentVersion = family => family.find(q => !draft(q) && (q.sentAt || q.acceptedAt || ['Sent', 'Viewed', 'Accepted', 'Waiting', 'Expired', 'Declined'].includes(q.status)));
export const workingVersion = family => family.find(draft);
// A draft amendment must not add pipeline or replace an already accepted sale.
export function reportingQuotes(quotes) {
  return quoteFamilies(quotes).map(family => {
    const chosen = family.find(q => q.status === 'Accepted' || q.acceptedAt) || sentVersion(family) || workingVersion(family) || family[0];
    const dates = family.map(q => q.createdAt).filter(Boolean).sort();
    return { ...chosen, createdAt: dates[0] || chosen.createdAt };
  });
}
export const workingQuotes = quotes => quoteFamilies(quotes).map(family => workingVersion(family) || sentVersion(family) || family[0]);
export function familyFor(quotes, q) {
  return quoteFamilies(quotes).find(f => f.some(row => row.id === q?.id)) || [];
}
