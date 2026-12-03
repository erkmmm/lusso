import {Link} from 'react-router-dom';
import {ExternalLink, RefreshCw, AlertTriangle} from 'lucide-react';
import {money, currencyTotals, invoiceOverdue} from '../lib/accountsAttention';
import '../styles/accounts.css';

export function AccountsTimestamp({data}) {
  return data?.fetchedAt ? <p className="accounts-muted">Checked {new Intl.DateTimeFormat('en-AU', {day:'numeric', month:'short', hour:'numeric', minute:'2-digit', timeZone:'Australia/Brisbane'}).format(new Date(data.fetchedAt))} Brisbane · {data.organisation}</p> : null;
}
export function AccountsLoadState({state}) {
  if (state.loading) return <p role="status" className="accounts-notice">Checking Xero payments and bills…</p>;
  if (state.error) return <div role="alert" className="accounts-notice accounts-warning"><p>{state.error}</p><button type="button" onClick={state.refresh}>Try again</button> <Link to="/settings?section=integrations">Review integration</Link></div>;
  if (state.data && !state.data.connected) return <p className="accounts-notice">Connect Xero in <Link to="/settings?section=integrations">Settings → Integrations</Link> to check payments and costs.</p>;
  return null;
}
export function AccountsRefresh({state}) {
  return <button type="button" className="accounts-button" onClick={state.refresh} disabled={state.loading}><RefreshCw size={14} aria-hidden="true"/>{state.loading?'Checking…':'Refresh from Xero'}</button>;
}
export function CoverageNotice({data}) {
  return <div className={`accounts-notice ${!data.complete?'accounts-warning':''}`}>
    {!data.complete && <p><strong>Partial results.</strong> More records exist than could be loaded. Totals and missing-invoice checks may be incomplete.</p>}
    <p>Includes invoices and bills dated from {data.since}, plus older unpaid and draft items. Credit notes, overpayments, bank reconciliation, payroll and BAS are checked separately in Xero.</p>
  </div>;
}
export function CurrencyFigures({totals}) {
  const entries = Object.entries(totals);
  return entries.length ? entries.map(([currency, value]) => <span key={currency}>{money(value, currency)} <small>{currency}</small></span>) : <span>—</span>;
}
export function AccountsStats({invoices, complete}) {
  const customers = invoices.filter(i => i.type === 'ACCREC' && i.status === 'AUTHORISED');
  const bills = invoices.filter(i => i.type === 'ACCPAY' && i.status === 'AUTHORISED');
  return <div className="accounts-stats">{[
    ['Customer balances', currencyTotals(customers), customers.length],
    ['Overdue customer balances', currencyTotals(customers, i => invoiceOverdue(i)), customers.filter(i => invoiceOverdue(i)).length],
    ['Supplier bill balances', currencyTotals(bills), bills.length],
  ].map(([label, totals, count]) => <div className="accounts-stat" key={label}><p>{label}{!complete?' · partial':''}</p><strong><CurrencyFigures totals={totals}/></strong><small>{count} invoices · excludes separate credits and overpayments</small></div>)}</div>;
}
export function InvoiceList({invoices, title, empty = 'No matching invoices in the loaded records.'}) {
  return <section className="accounts-section"><h2>{title} <small>{invoices.length}</small></h2>{!invoices.length?<p className="accounts-muted">{empty}</p>:<div className="accounts-table-scroll"><table className="accounts-table"><thead><tr><th>Contact / invoice</th><th>Status / due</th><th>Paid</th><th>Remaining</th></tr></thead><tbody>{invoices.slice(0,50).map(i=><tr key={i.id}><td><a href={i.url} target="_blank" rel="noreferrer">{i.contact} <ExternalLink size={12} aria-hidden="true"/></a><small>{i.number} {i.reference && `· ${i.reference}`}</small></td><td>{i.status === 'AUTHORISED'?'Awaiting payment':i.status === 'SUBMITTED'?'Awaiting approval':i.status}<small className={invoiceOverdue(i)?'accounts-overdue':''}>{i.dueDate || 'Due date not recorded'}{invoiceOverdue(i)?' · overdue':''}</small></td><td>{money(i.paid,i.currency || 'AUD')}</td><td>{money(i.due,i.currency || 'AUD')}</td></tr>)}</tbody></table>{invoices.length>50 && <p className="accounts-muted">Showing the first 50 matches. Narrow your search or open Xero for the full list.</p>}</div>}</section>;
}
export function ProjectAccountWarnings({warnings}) {
  return warnings.length ? <ul className="accounts-warnings">{warnings.map(w=><li key={w.kind}><AlertTriangle size={16} aria-hidden="true"/><div><strong>{w.label}</strong><p>{w.detail}</p></div></li>)}</ul> : null;
}
