import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getQuote, getCustomer, getMessagePresets } from '../store/data';
import { fromDb } from '../store/db';
import { supabase } from '../lib/supabase';
import { quoteReference } from '../lib/quoteVersions';
import { customerQuoteCc } from '../lib/customerEmails';
import { quoteFollowUpMessage, quoteFollowUpVisits } from '../lib/quoteFollowUp';
import { deliverQuoteFollowUp } from '../lib/quoteDelivery';

export default function QuoteFollowUpDialog({ quoteId, user, onClose, onSent }) {
  const ref = useRef(null), lock = useRef(false);
  const [preview, setPreview] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { ref.current?.showModal(); }, []);
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [record, events] = await Promise.all([
          supabase.from('quotes').select('*').eq('id', quoteId).single(),
          supabase.from('quote_activity_events').select('event_type,created_at').eq('quote_id', quoteId).in('event_type', ['quote_first_opened', 'quote_viewed']).order('created_at', { ascending: false }).limit(500),
        ]);
        if (record.error || events.error) throw new Error('Could not refresh the quote activity. Close and try again.');
        const quote = { ...getQuote(quoteId), ...fromDb(record.data) };
        const customer = getCustomer(quote.customerId);
        const suggestion = quoteFollowUpMessage(quote, getMessagePresets(), { visits: quoteFollowUpVisits(events.data || []) });
        if (!suggestion) throw new Error('This quote is no longer awaiting a customer decision.');
        if (!customer?.email) throw new Error('Add an email address to the customer record before following up.');
        if (active) {
          setPreview({ quote, customer, ...suggestion, email: customer.email, cc: customerQuoteCc(customer) });
          setMessage(suggestion.body);
        }
      } catch (err) { if (active) setError(err.message); }
    }
    load();
    return () => { active = false; };
  }, [quoteId]);
  async function send() {
    if (lock.current || !preview || !message.trim()) return;
    lock.current = true; setBusy(true); setError('');
    try {
      const result = await deliverQuoteFollowUp(quoteId, { user, emailIntro: message, delivery: { email: preview.email, cc: preview.cc, stage: preview.stage } });
      onSent?.(result); onClose();
    } catch (err) { setError(err.message || 'Could not send the follow-up. Your edits are still here.'); }
    finally { lock.current = false; setBusy(false); }
  }
  return createPortal(<dialog ref={ref} aria-labelledby="follow-up-title" onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
    className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-900/50 sm:p-6">
    <h2 id="follow-up-title" className="text-lg font-semibold">Review quote follow-up</h2>
    {!preview && !error && <p role="status" className="mt-4 text-sm">Checking the latest quote activity…</p>}
    {preview && <>
      <p className="mt-2 break-words text-sm">To: <strong>{preview.email}</strong>{preview.cc.length > 0 && <><br />Cc: {preview.cc.join(', ')}</>}</p>
      <p className="mt-3 text-sm text-slate-600">{quoteReference(preview.quote)} · Suggested for: <strong>{preview.label}</strong></p>
      <p className="mt-3 text-sm font-medium">Subject: Following up on your quote – {quoteReference(preview.quote)}</p>
      <p className="mt-3 text-sm">Hi {preview.customer.name?.split(' ')[0] || 'there'},</p>
      <label htmlFor="follow-up-message" className="mt-3 block text-sm font-medium">Message</label>
      <textarea id="follow-up-message" value={message} disabled={busy} onChange={event => setMessage(event.target.value)} rows={7}
        className="mt-1 w-full resize-y rounded-lg border border-slate-300 p-3 text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-amber-400" />
      <p className="mt-2 text-xs text-slate-500">{preview.stage === 'expired' ? 'Invites the customer to request refreshed pricing. The expiry stays unchanged; no acceptance link is included.' : 'The email includes the existing quote details and a button to view it. The quote and expiry stay unchanged.'}</p>
      <p className="mt-2 text-xs text-slate-500">If the timing isn’t right, just reply and say so — we’d rather know than keep chasing.</p>
    </>}
    {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    <div className="mt-5 flex justify-end gap-2">
      <button type="button" autoFocus disabled={busy} onClick={onClose} className="rounded-lg border border-slate-200 px-4 py-2 text-sm">Cancel</button>
      <button type="button" disabled={busy || !preview || !message.trim()} onClick={send} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Sending…' : 'Send follow-up email'}</button>
    </div>
  </dialog>, document.body);
}
