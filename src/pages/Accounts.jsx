import {useMemo,useState} from 'react';
import {Link} from 'react-router-dom';
import {useProfile} from '../contexts/UserProfileContext';
import {useXeroAccounts} from '../hooks/useXeroAccounts';
import {useDataRefresh} from '../hooks/useDataRefresh';
import {getJobs,getQuotes,getPurchaseOrders,quoteValue} from '../store/data';
import {projectAccounts,duplicateBills,invoiceOverdue,indexProjectInvoices} from '../lib/accountsAttention';
import {AccountsTimestamp,AccountsLoadState,AccountsRefresh,CoverageNotice,AccountsStats,InvoiceList,ProjectAccountWarnings} from '../components/AccountsPanels';
const EMPTY = [];

export default function Accounts() {
  const {isAccountManager} = useProfile();
  if (!isAccountManager) return <div className="p-6"><h1>Accounts</h1><p>Account manager access is required to view financial information.</p></div>;
  return <AccountsContent/>;
}
function AccountsContent() {
  const tick = useDataRefresh();
  const state = useXeroAccounts();
  const {jobs,quotes,orders} = useMemo(()=>({revision:tick,jobs:getJobs().filter(j=>!j.deletedAt && !['Cancelled','Lost'].includes(j.status)),quotes:getQuotes(),orders:getPurchaseOrders()}),[tick]);
  return <AccountsView state={state} jobs={jobs} quotes={quotes} orders={orders}/>;
}
export function AccountsView({state,jobs,quotes,orders}) {
  const [view,setView] = useState('attention');
  const [search,setSearch] = useState('');
  const data = state.data?.connected ? state.data : null;
  const invoices = data?.invoices || EMPTY;
  const duplicates = duplicateBills(invoices);
  const attention = useMemo(()=>{
    if (!data) return [];
    const indexed = indexProjectInvoices({jobs,quotes,orders,invoices});
    const duplicateIds = new Set(duplicateBills(invoices).flat().map(i=>i.id));
    return jobs.map(job=>({job, account:projectAccounts({job,quotes:quotes.filter(q=>q.jobId===job.id),orders:orders.filter(o=>o.jobId===job.id),invoices:indexed.get(job.id) || [],allJobs:jobs,allQuotes:quotes,complete:!!data.complete,since:data.since,quoteTotal:quoteValue,duplicateIds})})).filter(row=>row.account.warnings.some(w=>w.kind!=='coverage'));
  },[data,jobs,quotes,orders,invoices]);
  const matching = invoice => `${invoice.contact} ${invoice.number} ${invoice.reference}`.toLowerCase().includes(search.toLowerCase());
  const shown = invoices.filter(matching);
  return <div className="accounts-page">
    <header className="accounts-header"><div><p className="accounts-kicker">Lusso / Accounts</p><h1>Accounts attention</h1><p className="accounts-muted">Payments, missing invoices and supplier checks in one place.</p><AccountsTimestamp data={data}/></div><AccountsRefresh state={state}/></header>
    <AccountsLoadState state={state}/>
    {data && <><CoverageNotice data={data}/><AccountsStats invoices={invoices} complete={data.complete}/></>}
    <nav className="accounts-tabs" aria-label="Accounts views">{[['attention','Needs attention'],['customers','Customer invoices'],['bills','Supplier bills'],['duplicates',`Possible duplicates${data?` (${duplicates.length})`:''}`]].map(([key,label])=><button type="button" key={key} aria-current={view===key?'page':undefined} onClick={()=>setView(key)}>{label}</button>)}</nav>
    <label className="accounts-search">Search job, contact or invoice<input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Job, contact, invoice or reference"/></label>
    {view==='attention' && <>
      <section className="accounts-section"><h2>Projects to review</h2><p className="accounts-muted">A missing link does not prove that no invoice exists. Check Xero before creating another.</p>{attention.filter(({job})=>`${job.jobNumber} ${job.name || ''} ${job.title || ''}`.toLowerCase().includes(search.toLowerCase())).slice(0,50).map(({job,account})=><article key={job.id} className="accounts-job"><Link to={`/jobs/${encodeURIComponent(job.id)}?section=overview`}>{job.jobNumber || 'Project'} · {job.title || job.name || job.status}</Link><ProjectAccountWarnings warnings={account.warnings.filter(w=>w.kind!=='coverage')}/></article>)}{!attention.length && <p className="accounts-muted">{data?'No project invoice warnings found in the loaded records.':'Project checks will appear when Xero loads.'}</p>}{attention.length>50 && <p className="accounts-muted">Showing up to 50 matching projects. Search a job number to narrow the list.</p>}</section>
      <section className="accounts-section"><h2>Sync errors to review</h2>{data?.recentErrors?.length ? <ul className="accounts-errors">{data.recentErrors.map(error=><li key={error.id}><strong>{error.action?.replaceAll('_',' ') || 'Xero sync'}</strong><p>{error.error_message || 'Check the integration for more details.'}</p><small>{error.created_at?.slice(0,10)}</small> · <Link to="/settings?section=integrations">Review integration</Link>{quotes.some(q=>q.id===error.entity_id) && <Link to={`/quotes/${encodeURIComponent(error.entity_id)}`}>Open quote</Link>}</li>)}</ul>:<p className="accounts-muted">{data?'No outstanding sync errors returned.':'Sync status is unavailable until accounts load.'}</p>}{data && !data.errorsComplete && <p className="accounts-notice accounts-warning">The sync error list may be incomplete. Review Settings → Integrations.</p>}</section>
    </>}
    {data && view==='customers' && <InvoiceList title="Customer invoices needing review" invoices={shown.filter(i=>i.type==='ACCREC' && i.status!=='PAID').sort((a,b)=>Number(!!invoiceOverdue(b))-Number(!!invoiceOverdue(a)) || (b.due || 0)-(a.due || 0))}/>}
    {data && view==='bills' && <><p className="accounts-notice">Match bank payments and supplier statements before paying. Add the Lusso job or PO number to each bill’s reference so its cost appears against the project.</p><InvoiceList title="Supplier bills needing review" invoices={shown.filter(i=>i.type==='ACCPAY' && i.status!=='PAID')}/></>}
    {data && view==='duplicates' && <section className="accounts-section"><h2>Possible duplicate supplier bills</h2><p className="accounts-muted">Same supplier, invoice number, currency and total. Paid entries are included. Check source documents and bank payments; this does not prove a double payment.</p>{duplicates.filter(group=>group.some(matching)).map(group=><InvoiceList key={group[0].id} title={`${group[0].contact} · ${group[0].number}`} invoices={group}/>)}{!duplicates.length && <p>No possible duplicates found within the loaded records.</p>}</section>}
    <section className="accounts-section"><h2>Weekly checks in Xero</h2><p className="accounts-muted">Bank reconciliation, payroll filing and tax balances need their own checks. They are not included in this invoice view.</p><div className="accounts-xero-links"><a href="https://go.xero.com/Dashboard" target="_blank" rel="noreferrer">Bank reconciliation ↗</a><a href="https://go.xero.com/Payroll" target="_blank" rel="noreferrer">Payroll & STP ↗</a><Link to="/settings?section=integrations">Integration status →</Link></div></section>
  </div>;
}
