import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { familyFor, quoteReference, quoteVersion, sentVersion } from '../lib/quoteVersions';
import { effectiveQuoteSmsTemplate, quoteSmsMobile, quoteSmsText } from '../lib/quoteSms';
import { getMessagePresets, getQuotesByCustomer, isQuoteLive, isQuoteOverdue, publishQuoteRevisionToLink } from '../store/data';
import { gptPricingBlock } from '../lib/lussoGptQuote';

export default function QuoteSendDialog({ quote, customer, salesperson, busy, onConfirm, onClose, onPublished }) {
  const ref = useRef(null);
  const lock = useRef(false);
  const email = String(customer?.email || '').trim();
  const mobile = quote.publicToken ? quoteSmsMobile(customer) : '';
  const [smsTemplate] = useState(() => effectiveQuoteSmsTemplate(getMessagePresets().smsQuoteDelivery));
  const [updating,setUpdating]=useState(false);
  const [updateError,setUpdateError]=useState('');
  const [reviewUpdate,setReviewUpdate]=useState(false);
  const family=familyFor(getQuotesByCustomer(quote.customerId),quote);
  const current=sentVersion(family);
  const canUpdate=!!onPublished && quote.status==='Draft' && !!current?.sentAt && !!current.publicToken
    && quoteVersion(current).revision<quoteVersion(quote).revision && isQuoteLive(current) && !isQuoteOverdue(current)
    && !family.some(q=>q.status==='Accepted'||q.acceptedAt) && !gptPricingBlock(quote);
  const blocked=busy||updating;
  async function updateLink(){
    if(lock.current)return;
    lock.current=true;
    setUpdating(true);setUpdateError('');
    try {onPublished(await publishQuoteRevisionToLink(quote));}
    catch(error){setUpdateError(error.message);}
    finally {lock.current=false;setUpdating(false);}
  }
  const [sendSms, setSendSms] = useState(Boolean(mobile));
  useEffect(() => { ref.current?.showModal(); }, []);

  return createPortal(
    <dialog ref={ref} aria-labelledby="quote-send-title" onCancel={event => { event.preventDefault(); if (!blocked) onClose(); }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-900/50 sm:p-6">
      <h2 id="quote-send-title" className="text-lg font-semibold">Send {quoteReference(quote) || 'quote'}</h2>
      <p className="mt-2 break-words text-sm text-slate-600">Email to <strong>{email || 'no email on file'}</strong>{email && customer?.secondaryEmail && <> · Copy to {customer.secondaryEmail}</>}</p>
      {mobile ? <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-3">
        <input className="mt-1" type="checkbox" checked={sendSms} disabled={blocked} onChange={event => setSendSms(event.target.checked)} />
        <span className="text-sm"><strong>Also text the quote link</strong><br /><span className="text-slate-600">{mobile}</span></span>
      </label> : <p className="mt-4 text-sm text-slate-600">{quote.publicToken ? 'No Australian mobile on file. You can still send by email.' : 'Text delivery needs a saved customer quote link.'}</p>}
      {sendSms && mobile && <p className="mt-3 whitespace-pre-line rounded-lg bg-slate-50 p-3 text-sm text-slate-700">{quoteSmsText(customer, salesperson, '[quote link]', smsTemplate)}</p>}
      {canUpdate && <section className="mt-4 rounded-xl border border-slate-200 p-3" aria-label="Existing quote link">
        <p className="text-sm font-semibold">Keep the same customer link</p>
        <p className="mt-1 text-sm text-slate-600">Publish version {quoteVersion(quote).revision} on the existing link. No email or SMS will be sent.</p>
        {reviewUpdate ? <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" disabled={blocked} onClick={()=>setReviewUpdate(false)} className="rounded-lg border px-3 py-2 text-sm">Back</button>
          <button type="button" disabled={blocked} onClick={updateLink} className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">{updating?'Updating…':'Confirm link update'}</button>
        </div> : <button type="button" disabled={blocked} onClick={()=>setReviewUpdate(true)} className="mt-2 rounded-lg border px-3 py-2 text-sm font-semibold">Update existing link</button>}
        {updateError && <p role="alert" className="mt-2 text-sm text-red-700">{updateError}</p>}
      </section>}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button type="button" autoFocus disabled={blocked} onClick={onClose} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium">Cancel</button>
        <button type="button" disabled={blocked || !email || reviewUpdate} onClick={async () => {
          if (lock.current) return;
          lock.current = true;
          try { await onConfirm({ email, mobile: sendSms ? mobile : '', ...(sendSms && mobile ? { smsTemplate } : {}) }); }
          finally { lock.current = false; }
        }}
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
          {busy ? 'Sending…' : sendSms && mobile ? 'Send email + SMS' : 'Send email only'}
        </button>
      </div>
    </dialog>, document.body);
}
