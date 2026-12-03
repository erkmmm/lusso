// A bounded, read-only invoice reader. A partial result is never a clean bill of health.
export function xeroDate(value) {
  if (!value) return null;
  const legacy = String(value).match(/^\/Date\((-?\d+)(?:[+-]\d+)?\)\/$/);
  const date = new Date(legacy ? Number(legacy[1]) : value);
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : null;
}
const amount = value => value != null && value !== '' && Number.isFinite(Number(value)) ? Number(value) : null;
export function normaliseInvoice(invoice) {
  return {
    id: invoice.InvoiceID, type: invoice.Type, number: invoice.InvoiceNumber || '',
    reference: invoice.Reference || '', contactId: invoice.Contact?.ContactID || '',
    contact: invoice.Contact?.Name || '', currency: invoice.CurrencyCode || '',
    status: invoice.Status, date: xeroDate(invoice.DateString || invoice.Date),
    dueDate: xeroDate(invoice.DueDateString || invoice.DueDate),
    total: amount(invoice.Total), subtotal: amount(invoice.SubTotal),
    paid: amount(invoice.AmountPaid), due: amount(invoice.AmountDue), credited: amount(invoice.AmountCredited),
    lines: (invoice.LineItems || []).map(line => ({
      description: line.Description || '', amount: amount(line.LineAmount), tax: amount(line.TaxAmount),
    })),
    url: `https://go.xero.com/Accounts${invoice.Type === 'ACCPAY' ? 'Payable' : 'Receivable'}/View.aspx?InvoiceID=${encodeURIComponent(invoice.InvoiceID)}`,
  };
}
export async function readXeroInvoices({fetcher = fetch, headers, since, maxPages = 12, pageSize = 250}) {
  const invoices = [];
  const started = Date.now();
  const cutoff = since.split('-').map(Number).join(',');
  for (let page = 1; page <= maxPages; page++) {
    if (page > 1 && Date.now() - started > 35000) return {invoices, complete: false};
    const url = new URL('https://api.xero.com/api.xro/2.0/Invoices');
    url.searchParams.set('where', `(Date>=DateTime(${cutoff})||Status!="PAID")&&Status!="VOIDED"&&Status!="DELETED"`);
    url.searchParams.set('order', 'Date DESC,InvoiceID');
    url.searchParams.set('page', String(page));
    url.searchParams.set('pageSize', String(pageSize));
    const response = await fetcher(url.toString(), {method: 'GET', headers, signal: AbortSignal.timeout(20000)});
    if (!response.ok) {
      // Never return upstream response bodies: they can contain private invoice details.
      const message = response.status === 429 ? 'Xero is busy. Please try again shortly.'
        : response.status === 401 || response.status === 403 ? 'Xero access needs attention in Settings → Integrations.'
        : 'Xero could not load the accounts. Please try again.';
      throw new Error(message);
    }
    const data = await response.json();
    if (!Array.isArray(data.Invoices)) throw new Error('Xero returned an unreadable invoice list.');
    invoices.push(...data.Invoices.map(normaliseInvoice));
    if (data.Invoices.length < pageSize) return {invoices, complete: true};
  }
  return {invoices, complete: false};
}
