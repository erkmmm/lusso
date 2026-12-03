import { reportingQuotes, quoteReference } from './quoteVersions.js';

export const money = (value, currency = 'AUD') => value == null || !Number.isFinite(Number(value)) ? 'Not available'
  : new Intl.NumberFormat('en-AU', {style: 'currency', currency}).format(value);
export const brisbaneDay = now => new Intl.DateTimeFormat('en-CA', {timeZone: 'Australia/Brisbane', year: 'numeric', month: '2-digit', day: '2-digit'}).format(now || new Date());
const issued = invoice => ['AUTHORISED', 'PAID'].includes(invoice.status);
const live = invoice => !['VOIDED', 'DELETED'].includes(invoice.status);
export const invoiceOverdue = (invoice, today = brisbaneDay()) => invoice.status === 'AUTHORISED' && invoice.due > 0 && invoice.dueDate && invoice.dueDate < today;
export const acceptedQuotes = quotes => reportingQuotes(quotes).filter(q => q.status === 'Accepted' || q.acceptedAt);
const canon = value => String(value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
// Match whole references, never substrings (LUS-12 must not match LUS-123).
export function hasReference(text, reference) {
  if (!String(reference || '').trim()) return false;
  const escaped = String(reference).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^A-Z0-9])${escaped}($|[^A-Z0-9])`, 'i').test(String(text || ''));
}
export function duplicateBills(invoices = []) {
  const groups = new Map();
  for (const invoice of invoices.filter(i => i.type === 'ACCPAY' && live(i))) {
    if (!invoice.contactId || !canon(invoice.number) || invoice.total == null || !invoice.currency) continue;
    const key = `${invoice.contactId}:${canon(invoice.number)}:${invoice.currency}:${Math.round(invoice.total * 100)}`;
    groups.set(key, [...(groups.get(key) || []), invoice]);
  }
  return [...groups.values()].filter(group => group.length > 1);
}
export function currencyTotals(invoices, predicate = () => true) {
  const result = {};
  for (const invoice of invoices.filter(predicate)) {
    const currency = invoice.currency || 'Unknown currency';
    if (invoice.due == null || !invoice.currency) result[currency] = null;
    else if (result[currency] !== null) result[currency] = (result[currency] || 0) + invoice.due;
  }
  return result;
}
// Index references once for the Accounts list rather than scanning every invoice
// for every historical project on each search keystroke.
export function indexProjectInvoices({jobs = [], quotes = [], orders = [], invoices = []}) {
  const owners = new Map(), direct = new Map(), result = new Map();
  const add = (map, key, jobId) => {
    if (!key || !jobId) return;
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(jobId);
  };
  for (const job of jobs) add(owners, String(job.jobNumber || '').trim().toUpperCase(), job.id);
  for (const quote of quotes) {
    add(owners, String(quoteReference(quote)).trim().toUpperCase(), quote.jobId);
    add(direct, quote.xeroInvoiceId, quote.jobId);
  }
  for (const order of orders) add(owners, String(order.poNumber || '').trim().toUpperCase(), order.jobId);
  const unusual = [...owners.keys()].filter(key => /[^A-Z0-9_-]/.test(key));
  for (const invoice of invoices) {
    const ids = new Set(direct.get(invoice.id) || []);
    const tokens = String(invoice.reference || '').toUpperCase().match(/[A-Z0-9_-]+/g) || [];
    for (const token of tokens) for (const id of owners.get(token) || []) ids.add(id);
    for (const ref of unusual) if (hasReference(invoice.reference, ref)) for (const id of owners.get(ref)) ids.add(id);
    for (const id of ids) result.set(id, [...(result.get(id) || []), invoice]);
  }
  return result;
}
export function projectAccounts({job, quotes = [], orders = [], invoices = [], allJobs = [], allQuotes = [], complete = false, since, quoteTotal, duplicateIds}) {
  const accepted = acceptedQuotes(quotes);
  const refs = [job.jobNumber, ...accepted.map(quoteReference)].filter(Boolean);
  const otherJobs = allJobs.filter(j => j.id !== job.id && !j.deletedAt);
  const otherQuotes = allQuotes.filter(q => q.jobId !== job.id && !q.deletedAt);
  const matchesOtherProject = invoice => otherJobs.some(j => hasReference(invoice.reference, j.jobNumber))
    || otherQuotes.some(q => q.xeroInvoiceId === invoice.id || hasReference(invoice.reference, quoteReference(q)));
  const customerInvoices = invoices.filter(invoice => invoice.type === 'ACCREC' && live(invoice) &&
    (quotes.some(q => q.xeroInvoiceId === invoice.id) || (refs.some(ref => hasReference(invoice.reference, ref)) && !matchesOtherProject(invoice))));
  const billRefs = [job.jobNumber, ...orders.map(o => o.poNumber)].filter(Boolean);
  const bills = invoices.filter(invoice => invoice.type === 'ACCPAY' && live(invoice) &&
    billRefs.some(ref => hasReference(invoice.reference, ref)) && !matchesOtherProject(invoice));
  const audInvoices = customerInvoices.filter(i => i.currency === 'AUD' && issued(i));
  const audBills = bills.filter(i => i.currency === 'AUD' && issued(i));
  const total = accepted.length ? accepted.reduce((sum, q) => sum + Number(quoteTotal(q) || 0), 0) : null;
  const deposit = total == null ? null : accepted.reduce((sum, q) => {
    const value = Number(quoteTotal(q) || 0);
    return sum + (q.depositType === 'Percentage' ? value * Number(q.depositValue || 0) / 100 : q.depositType === 'Fixed Amount' ? Number(q.depositValue || 0) : 0);
  }, 0);
  const sumKnown = (rows, key) => rows.length && rows.every(i => i[key] != null) ? rows.reduce((sum, i) => sum + i[key], 0) : null;
  const paid = sumKnown(audInvoices, 'paid'), due = sumKnown(audInvoices, 'due');
  const invoiced = sumKnown(audInvoices, 'total');
  const possibleDuplicates = duplicateIds || new Set(duplicateBills(invoices).flat().map(i => i.id));
  const costs = audBills.some(i => possibleDuplicates.has(i.id)) ? null : sumKnown(audBills, 'subtotal');
  const warnings = [];
  if (audBills.some(i => possibleDuplicates.has(i.id))) warnings.push({kind: 'duplicate', label: 'Possible duplicate supplier bill', detail: 'Check the source bills and payments. Recorded cost and margin are withheld until this is reviewed.'});
  const installed = ['Installed', 'Completed'].includes(job.status);
  const projectDates = [job.createdAt, ...accepted.map(q=>q.acceptedAt || q.createdAt)].filter(Boolean).map(value=>String(value).slice(0,10));
  const outsideHistory = since && projectDates.length > 0 && projectDates.every(date=>date < since);
  if (accepted.length && !customerInvoices.length && outsideHistory) warnings.push({kind: 'coverage', label: 'Older payment history is outside this view', detail: `Paid invoices before ${since} are not included. Review the project’s earlier invoices in Xero.`});
  else if (accepted.length && !customerInvoices.length) warnings.push({kind: 'invoice', label: installed ? 'Installation recorded; no invoice linked' : 'No invoice linked', detail: 'Check Xero for an existing invoice before creating one.'});
  if (installed && total > 0 && invoiced != null && invoiced + 0.02 < total) warnings.push({kind: 'invoice', label: 'Check final invoicing', detail: `${money(invoiced)} invoiced against ${money(total)} accepted. Check credits and agreed variations.`});
  if (installed && due > 0) warnings.push({kind: 'balance', label: 'Installation recorded; balance remains', detail: `${money(due)} remains on linked Xero invoices. Match receipts before following up.`});
  if (customerInvoices.some(i => ['DRAFT', 'SUBMITTED'].includes(i.status))) warnings.push({kind: 'approval', label: 'Invoice needs review or approval', detail: 'A draft or awaiting-approval invoice is linked to this project.'});
  if (deposit > 0 && paid != null && paid + 0.01 < deposit && !installed) warnings.push({kind: 'deposit', label: 'Deposit needs checking', detail: `${money(paid)} paid is recorded against a ${money(deposit)} deposit target. Match receipts and check any agreed changes.`});
  if (!complete) warnings.push({kind: 'coverage', label: 'Accounts coverage is incomplete', detail: 'Missing invoices or costs may be outside the loaded records.'});
  return {accepted, customerInvoices, bills, total, deposit, paid, due, invoiced, costs, warnings,
    costsProvisional: true, foreignCurrency: [...customerInvoices, ...bills].some(i => i.currency !== 'AUD')};
}
