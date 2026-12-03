import {Link} from 'react-router-dom';
import {useProfile} from '../../contexts/UserProfileContext';
import {useXeroAccounts} from '../../hooks/useXeroAccounts';
import {projectAccounts, acceptedQuotes, money} from '../../lib/accountsAttention';
import {getJobs,getQuotes,quoteValue,computeQuoteTotals} from '../../store/data';
import {quoteSelectedIds} from '../../lib/quoteSelection';
import {AccountsTimestamp,AccountsLoadState,AccountsRefresh,InvoiceList,ProjectAccountWarnings} from '../AccountsPanels';

export default function ProjectAccounts(props) {
  const {isAccountManager} = useProfile();
  if (!isAccountManager || (!acceptedQuotes(props.quotes).length && !props.quotes.some(q=>q.xeroInvoiceId) && !['Installed','Completed'].includes(props.job.status))) return null;
  return <ProjectAccountsContent {...props}/>;
}
function ProjectAccountsContent({job,quotes,orders}) {
  const state = useXeroAccounts();
  return <ProjectAccountsView state={state} job={job} quotes={quotes} orders={orders} allJobs={getJobs()} allQuotes={getQuotes()}/>;
}
export function ProjectAccountsView({state,job,quotes,orders,allJobs,allQuotes}) {
  const data = state.data?.connected ? state.data : null;
  const account = projectAccounts({job, quotes, orders, allJobs, allQuotes,
    invoices:data?.invoices || [], complete:!!data?.complete, since:data?.since, quoteTotal:quoteValue});
  const estimates = account.accepted.map(q=>computeQuoteTotals(q.lineItems || [],q.depositType,q.depositValue,q.gstRate,q.includesGST,quoteSelectedIds(q),q.discountType,q.discountValue,q.motorisationPresets,q.motorisationApproval));
  const revenue = estimates.length ? estimates.reduce((sum,q)=>sum+q.subtotal,0) : null;
  const quotedCost = estimates.length && estimates.every(q=>q.costKnown) ? estimates.reduce((sum,q)=>sum+q.cost,0) : null;
  const provisionalMargin = data?.complete && !account.foreignCurrency && revenue > 0 && account.costs != null ? (revenue-account.costs)/revenue*100 : null;
  return <section className="accounts-project accounts-section" aria-label="Project payments and costs">
    <div className="accounts-section-header"><div><h2>Payments & costs</h2><AccountsTimestamp data={data}/></div><AccountsRefresh state={state}/></div>
    <AccountsLoadState state={state}/>
    {data && <>
      <ProjectAccountWarnings warnings={account.warnings}/>
      <p className="accounts-muted">Paid invoice history from {data.since}; older unpaid items are included. Unmatched receipts and separate credits may change the balance.</p>
      <div className="accounts-stats"><div className="accounts-stat"><p>Accepted incl. GST</p><strong>{money(account.total)}</strong></div><div className="accounts-stat"><p>Paid in Xero</p><strong>{money(account.paid)}</strong></div><div className="accounts-stat"><p>Invoice balance</p><strong>{money(account.due)}</strong></div></div>
      {account.deposit > 0 && <p className="accounts-muted">Deposit target {money(account.deposit)}. Payments shown are recorded receipts; credits and agreed payment stages should be reviewed in Xero.</p>}
      {account.foreignCurrency && <p className="accounts-notice accounts-warning">Foreign-currency invoices or bills are linked. AUD figures exclude them; review each item in Xero.</p>}
      <InvoiceList invoices={account.customerInvoices} title="Linked customer invoices"/>
      <details className="accounts-costs"><summary>Job costs and margin · provisional</summary><div className="accounts-stats"><div className="accounts-stat"><p>Quoted direct cost ex. GST</p><strong>{money(quotedCost)}</strong></div><div className="accounts-stat"><p>Recorded supplier costs ex. GST</p><strong>{money(account.costs)}</strong></div><div className="accounts-stat"><p>Margin before unrecorded costs</p><strong>{provisionalMargin == null?'Not available':`${provisionalMargin.toFixed(1)}%`}</strong></div></div><p className="accounts-notice">Provisional only. Bills match this job or its PO number in the Xero reference. Include materials, fitting, freight and return visits, and check credits and shared bills before treating costs as complete. No matched bills means unknown costs.</p><InvoiceList invoices={account.bills} title="Referenced supplier bills"/></details>
      {!data.complete && <p className="accounts-notice accounts-warning">Partial records loaded. Missing invoices may be outside this result.</p>}
      <Link to="/accounts" className="accounts-link">View accounts attention →</Link>
    </>}
  </section>;
}
