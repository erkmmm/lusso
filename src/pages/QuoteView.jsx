import QuoteFollowUpDialog from '../components/QuoteFollowUpDialog';
import { canFollowUpQuote } from '../lib/quoteFollowUp';
import {gptPricingBlock} from '../lib/lussoGptQuote';
import { useLocation } from 'react-router-dom';
import QuoteSendDialog from '../components/QuoteSendDialog';
import { quoteDeliveryNotice } from '../lib/quoteSms';
import {quoteReference,quoteVersion} from '../lib/quoteVersions';
import {isTestQuote} from '../lib/projectWorkspace';
import {useProjectNavigate} from '../contexts/ProjectWorkspaceContext';
import {useProjectParams} from '../contexts/ProjectWorkspaceContext';
import { useDataRefresh } from '../hooks/useDataRefresh';
import { toast } from '../components/ToastContainer';
import { useState, useCallback, useEffect, useRef } from 'react';

import { format, parseISO, formatDistanceToNow, isPast, differenceInSeconds } from 'date-fns';
import {
  Edit3, Copy, Send, Eye, CheckCircle2, XCircle,
  User, MapPin, FileText, Clock, MessageSquare, Lock,
  ChevronDown, ChevronUp, Briefcase, Phone, Mail, AlertCircle,
  Activity, Wifi, WifiOff, X, ExternalLink, RefreshCw, RotateCcw, Loader,
} from 'lucide-react';
import {
  getQuote, getCustomer, getJob,
  QUOTE_STATUS_COLORS, computeQuoteTotals, linePricing,
  sendQuote, duplicateQuote, acceptQuote, declineQuote,
  reactivateQuote, takeQuoteOffline, unacceptQuote,
  addQuoteComment, updateQuoteXeroInvoice,
  isQuoteLive, isQuoteOverdue, publicQuoteUrl,
} from '../store/data';
import Card from '../components/Card';
import {EditorActionMenu} from '../components/EditorTools';
import '../styles/quote-header.css';
import '../styles/quote-actions.css';
import { deliverQuote, resendQuote } from '../lib/quoteDelivery';
import { supabase } from '../lib/supabase';
import { xeroCreateInvoice, xeroSyncInvoice, xeroInvoiceStatusBadge } from '../lib/xero';
import { quoteSelectedIds } from '../lib/quoteSelection';
import { quoteAcceptedItems } from '../lib/quoteAcceptedItems';

// ── Live threshold: consider "viewing now" if heartbeat within 90s ────────────
const LIVE_THRESHOLD_S = 90;

const fmt = (n) => `$${Number(n).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const ACTIVITY_META = {
  created:           { emoji: '📄', label: 'Created' },
  edited:            { emoji: '✏️',  label: 'Edited' },
  sent:              { emoji: '📨', label: 'Sent' },
  viewed:            { emoji: '👁️', label: 'Viewed' },
  accepted:          { emoji: '✅', label: 'Accepted' },
  declined:          { emoji: '❌', label: 'Declined' },
  expired:           { emoji: '⏰', label: 'Expired' },
  reactivated:       { emoji: '🔄', label: 'Reactivated' },
  offline:           { emoji: '📴', label: 'Taken offline' },
  unaccepted:        { emoji: '↩️', label: 'Acceptance reversed' },
  commented:         { emoji: '💬', label: 'Comment' },
  followed_up:       { emoji: '📞', label: 'Follow-up' },
  resent:            { emoji: '📨', label: 'Resent' },
  deposit_requested: { emoji: '💰', label: 'Deposit' },
};

const TABS = ['Details', 'Activity', 'Comments'];
const ACCEPTED_ITEM_BADGES = {
  selected: { label: 'Selected', tone: 'bg-emerald-100 text-emerald-800' },
  included: { label: 'Included', tone: 'bg-slate-100 text-slate-700' },
  'not-selected': { label: 'Not selected', tone: 'border border-slate-200 bg-white text-slate-600' },
  unrecorded: { label: 'Selection not recorded', tone: 'bg-amber-100 text-amber-800' },
};

export default function QuoteView({embedded=false,historical=false,versionPicker,editAction,menuActions,versionNotice}) {
  const { id }   = useProjectParams();
  const navigate = useProjectNavigate();

  // ── MUST be before any conditional return — React hooks must always run ───────
  useDataRefresh();
  const refresh = useCallback(() => window.dispatchEvent(new CustomEvent('lusso:data-changed')), []);

  const quote = getQuote(id); // read directly so re-renders always get fresh data
  const [tab, setTab]             = useState('Details');
  const [commentText, setComment] = useState('');
  const [commentType, setCommentType] = useState('internal');
  const [expandedItems, setExpandedItems] = useState(new Set());
  const [allQuotedItemsFor, setAllQuotedItemsFor] = useState(null);

  // ── Live tracking state (from Supabase, fresher than localStorage) ──────────
  const [liveData, setLiveData]   = useState(null); // { firstOpenedAt, lastViewedAt, viewCount, customerLastSeenAt }
  const [activities, setActivities] = useState([]);
  const liveTimerRef              = useRef(null);
  const [, forceRender]           = useState(0);    // re-render ticker for live badge

  // Fetch fresh tracking data + subscribe to realtime
  useEffect(() => {
    if (!supabase || !id) return;

    const fetchTracking = async () => {
      const [{ data: qData }, { data: evData }] = await Promise.all([
        supabase.from('quotes').select('first_opened_at,last_viewed_at,view_count,customer_last_seen_at,decline_reason').eq('id', id).single(),
        supabase.from('quote_activity_events').select('*').eq('quote_id', id).order('created_at', { ascending: false }).limit(50),
      ]);
      if (qData) setLiveData(qData);
      if (evData) setActivities(evData);
    };
    fetchTracking();

    // Re-render every 10s so the "X seconds ago" live badge stays accurate
    liveTimerRef.current = setInterval(() => forceRender(n => n + 1), 10_000);

    // Realtime: watch this specific quote row for tracking updates
    const channel = supabase
      .channel(`quote-tracking-${id}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'quotes', filter: `id=eq.${id}` },
        (payload) => {
          const d = payload.new;
          setLiveData({
            first_opened_at:      d.first_opened_at,
            last_viewed_at:       d.last_viewed_at,
            view_count:           d.view_count,
            customer_last_seen_at: d.customer_last_seen_at,
            decline_reason:       d.decline_reason,
          });
          // Fire data-changed so the quote is re-read on next render
          window.dispatchEvent(new CustomEvent('lusso:data-changed'));
        })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'quote_activity_events', filter: `quote_id=eq.${id}` },
        (payload) => {
          setActivities(prev => [payload.new, ...prev]);
        })
      .subscribe();

    return () => {
      clearInterval(liveTimerRef.current);
      supabase.removeChannel(channel);
    };
  }, [id]);

  // ── Action state — MUST stay above the early return so hook order is stable ──
  const [sending, setSending] = useState(false);
  const [sendDialog, setSendDialog] = useState(null);
  const [followUpDialog, setFollowUpDialog] = useState(false);
  const location = useLocation();
  const [sendWarning, setSendWarning] = useState('');
  const deliveryWarning = sendWarning || location.state?.quoteDeliveryWarning;
  const [sendError, setSendError] = useState(null);
  const [xeroWorking, setXeroWorking] = useState(false);
  const [xeroError, setXeroError]     = useState(null);
  const handleSend = useCallback(async delivery => {
    const customer = getCustomer(quote?.customerId); // read lazily — quote is guaranteed on click
    if (!customer?.email) {
      setSendError('This customer has no email address on file. Please add an email to the customer record first.');
      return;
    }
    setSending(true);
    setSendError(null);
    setSendWarning('');
    try {
      // deliverQuote emails first, then marks the quote Sent — the same order
      // every other send screen now uses. See lib/quoteDelivery.js.
      const result = await deliverQuote(quote, { user: quote.salesperson || 'Admin', delivery });
      refresh();
      const notice = quoteDeliveryNotice(result, quoteReference(result.quote));
      if (result.unconfirmed || (result.sms && result.sms.status !== 'submitted')) setSendWarning(notice);
      else toast(notice);
    } catch (err) {
      console.error('[QuoteView] Send quote error:', err);
      setSendError(err.message || 'Failed to send quote email. Please try again.');
    } finally {
      setSending(false);
      setSendDialog(null);
    }
  }, [quote, refresh]);

  // Resending is its own thing, not a second Send: the quote is unchanged and
  // so is where the customer stands with it. See resendQuote() for why it must
  // not go through deliverQuote().
  const handleResend = useCallback(async () => {
    const customer = getCustomer(quote?.customerId);
    if (!window.confirm(
      `Resend quote ${quoteReference(quote) || ''} to ${customer?.email || 'the customer'}?\n\n` +
      'Same quote, same link, same expiry — they just get the email again.'
    )) return;
    setSending(true);
    setSendError(null);
    try {
      const { unconfirmed, customer: to } = await resendQuote(quote, { user: 'Admin' });
      refresh();
      toast(unconfirmed
        ? `Resend submitted, but delivery wasn't confirmed. Check with ${to.email}.`
        : `Quote ${quoteReference(quote) || ''} re-sent to ${to.email}.`);
    } catch (err) {
      console.error('[QuoteView] Resend quote error:', err);
      setSendError(err.message || 'Failed to resend the quote email. Please try again.');
    } finally {
      setSending(false);
    }
  }, [quote, refresh]);

  if (!quote) {
    return (
      <div className="p-6 text-center">
        <p className="text-slate-500">Quote not found.</p>
      </div>
    );
  }

  // ── Derived tracking values ───────────────────────────────────────────────
  const tracking = liveData || {};
  const isLiveNow = tracking.customer_last_seen_at &&
    differenceInSeconds(new Date(), new Date(tracking.customer_last_seen_at)) < LIVE_THRESHOLD_S;

  const customer   = getCustomer(quote.customerId);
  const job        = quote.jobId ? getJob(quote.jobId) : null;
  const totals     = computeQuoteTotals(quote.lineItems, quote.depositType, quote.depositValue, quote.gstRate, quote.includesGST, quoteSelectedIds(quote), quote.discountType, quote.discountValue, quote.motorisationPresets, quote.motorisationApproval);
  const colorClass = QUOTE_STATUS_COLORS[quote.status] || QUOTE_STATUS_COLORS.Draft;
  const isOverdue  = isQuoteOverdue(quote);

  // Live = the customer's link serves it (the same set that offers "Take offline").
  const isLive = isQuoteLive(quote);
  const supplierPricingIssue = quote.status==='Draft' ? gptPricingBlock(quote) : '';

  // Has it ever been out with the customer? `sentAt` alone won't do: taking a
  // quote offline clears it, and that's precisely when you need to put it back
  // up. The activity log remembers either way — local entries key on `type`,
  // server events on `event_type`.
  const EVER_LIVE = ['sent', 'offline', 'reactivated'];
  const wasEverLive = !!quote.sentAt
    || (quote.activity || []).some(a => EVER_LIVE.includes(a.type))
    || activities.some(a => EVER_LIVE.includes(a.event_type));

  // So "Make live" is only offered for a quote that has been out and is
  // currently down — pulled back for edits, taken offline, or expired. A
  // never-sent draft goes out with Send Quote and nothing else.
  const canMakeLive = !isTestQuote(quote) && wasEverLive && !isLive
    && !['Accepted', 'Declined', 'Completed'].includes(quote.status);

  const handleDuplicate = () => {
    const dupe = duplicateQuote(quote.id);
    navigate(`/quotes/${dupe.id}/edit`);
  };
  const handleAccept = () => {
    if (window.confirm('Mark this quote as Accepted?')) {
      acceptQuote(quote.id, { name: customer?.name, email: customer?.email }); refresh();
    }
  };
  const handleDecline = () => {
    if (window.confirm('Mark this quote as Declined?')) {
      declineQuote(quote.id, ''); refresh();
    }
  };
  const handleTakeOffline = () => {
    if (!window.confirm('Take this quote offline? The customer link will stop working until you send it again. You can edit it freely while it’s offline.')) return;
    takeQuoteOffline(quote.id, 'Admin');
    refresh();
    toast('Quote taken offline — edit it, then Send to re-issue with a fresh expiry.');
  };
  const handleUnaccept = () => {
    // Explain the specific blocker rather than silently doing nothing — the
    // Xero case in particular needs an action taken in Xero first.
    if (quote.xeroInvoiceId) {
      setXeroError(
        `This quote has Xero invoice ${quote.xeroInvoiceNumber || ''} against it. ` +
        `Void or delete that invoice in Xero first, otherwise you'd be left with an invoice ` +
        `and no accepted quote behind it.`
      );
      return;
    }
    if (!window.confirm(
      'Reverse this acceptance?\n\nThe quote goes back to being live for the customer, ' +
      'and the job returns to Quoted if it hasn\'t moved on.'
    )) return;

    const res = unacceptQuote(quote.id, 'Admin');
    if (!res?.ok) {
      toast(res?.reason === 'has_invoice'
        ? 'Cannot reverse — a Xero invoice exists for this quote.'
        : 'Could not reverse the acceptance.', 'error');
      return;
    }
    refresh();
    toast(
      `Acceptance reversed — quote is ${res.status}` +
      (res.jobReverted ? ' and the job is back to Quoted.' : `. Job left at ${res.jobStatus || 'its current status'}.`)
    );
  };

  const handleMakeLive = () => {
    if(supplierPricingIssue){toast(supplierPricingIssue,'error');return;}
    if(isTestQuote(quote)){toast('TEST quotes cannot be published or sent.','error');return;}
    // Publish the quote (make the customer link work + start the expiry timer)
    // WITHOUT emailing the customer — for when the link is shared manually.
    // A quote that's already been sent and has run past its expiry needs a fresh
    // window, and sendQuote only anchors the expiry on a first send — so that
    // case reactivates instead. One button, one meaning: the link works now.
    const stale = quote.status === 'Expired'
      || (quote.sentAt && quote.expiryDate && isPast(new Date(quote.expiryDate)));
    const q = stale ? reactivateQuote(quote.id, null, 'Admin') : sendQuote(quote.id, 'Admin');
    refresh();
    if (q) toast(`Quote is live${q.expiryDate ? ` until ${format(new Date(q.expiryDate), 'd MMM yyyy')}` : ''} — no email sent.`);
  };
  const handleAddComment = () => {
    if (!commentText.trim()) return;
    addQuoteComment(quote.id, commentType, commentType === 'internal' ? 'Admin' : (customer?.name || 'Customer'), commentText.trim());
    setComment(''); refresh();
  };

  const toggleItem = (itemId) => setExpandedItems(prev => {
    const next = new Set(prev);
    if (next.has(itemId)) next.delete(itemId); else next.add(itemId);
    return next;
  });

  // ── Xero invoice ─────────────────────────────────────────────────────────────
  const handleCreateXeroInvoice = async () => {
    if (!window.confirm('Create a Xero invoice for this quote?')) return;
    setXeroWorking(true);
    setXeroError(null);
    try {
      const result = await xeroCreateInvoice(quote.id);
      updateQuoteXeroInvoice(quote.id, {
        xeroInvoiceId:        result.xeroInvoiceId,
        xeroInvoiceNumber:    result.xeroInvoiceNumber,
        xeroInvoiceStatus:    result.xeroInvoiceStatus,
        xeroInvoiceUrl:       result.xeroInvoiceUrl,
        xeroInvoiceCreatedAt: new Date().toISOString(),
      });
      refresh();
      // The function reconciles the created invoice against the accepted quote
      // total. A mismatch still creates the invoice, so it must be shown rather
      // than swallowed by the success toast.
      if (result.warning) {
        setXeroError(result.warning);
        toast(`Xero invoice ${result.xeroInvoiceNumber} created — check the total.`, 'error');
      } else {
        toast(`Xero invoice ${result.xeroInvoiceNumber} created.`);
      }
    } catch (err) {
      setXeroError(err.message);
      toast(err.message, 'error');
    } finally {
      setXeroWorking(false);
    }
  };

  const handleSyncXeroInvoice = async () => {
    setXeroWorking(true);
    setXeroError(null);
    try {
      const result = await xeroSyncInvoice(quote.id);
      updateQuoteXeroInvoice(quote.id, { xeroInvoiceStatus: result.xeroInvoiceStatus });
      refresh();
      toast('Invoice status synced from Xero.');
    } catch (err) {
      setXeroError(err.message);
    } finally {
      setXeroWorking(false);
    }
  };

  const customerName = customer?.name || 'Unknown Customer';
  const fullTitle = quote.title || '';
  const titlePrefix = [customerName + ' — ', customerName + ' – ', customerName + ' | '].find(prefix => fullTitle.startsWith(prefix));
  const displayTitle = titlePrefix ? fullTitle.slice(titlePrefix.length) : fullTitle;

  const acceptedItems = quote.status === 'Accepted' && !historical ? quoteAcceptedItems(quote) : null;
  const showAllQuotedItems = Boolean(acceptedItems && allQuotedItemsFor === quote.id);
  const quoteRows = acceptedItems
    ? (showAllQuotedItems ? acceptedItems.rows : acceptedItems.accepted)
    : quote.lineItems.map(item => ({ item }));
  // Start with the original location order so toggling alternatives doesn't reorder rooms.
  const itemsByLocation = new Map(quote.lineItems.map(item => [item.location || 'Unspecified', []]));
  for (const row of quoteRows) itemsByLocation.get(row.item.location || 'Unspecified').push(row);

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-4">
      {supplierPricingIssue && <p role="status" className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">{supplierPricingIssue}</p>}
      {followUpDialog && <QuoteFollowUpDialog quoteId={quote.id} user={quote.salesperson || 'Admin'} onClose={() => setFollowUpDialog(false)} onSent={result => {
        refresh(); toast(result.unconfirmed ? 'Follow-up accepted by the mail service but not confirmed.' : 'Follow-up sent.', result.unconfirmed ? 'info' : 'success');
      }} />}
      {sendDialog && <QuoteSendDialog quote={sendDialog} customer={getCustomer(sendDialog.customerId)}
        salesperson={sendDialog.salesperson} busy={sending} onConfirm={handleSend} onPublished={()=>{
          setSendDialog(null);refresh();toast('Existing quote link updated. No email or SMS sent.');
        }} onClose={() => setSendDialog(null)} />}
      {deliveryWarning && <p role="status" className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">{deliveryWarning}</p>}
      {/* Back */}

      {/* Send error / success banner */}
      {sendError && (
        <div className="flex items-start gap-3 bg-red-50 border border-red-200 rounded-xl px-4 py-3">
          <AlertCircle size={16} className="text-red-500 flex-shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-red-700">Failed to send email</p>
            <p className="text-xs text-red-600 mt-0.5">{sendError}</p>
          </div>
          <button onClick={() => setSendError(null)} className="text-red-400 hover:text-red-600 flex-shrink-0">
            <X size={14} />
          </button>
        </div>
      )}

      {/* One header owns quote identity, version selection and actions. */}
      <Card className={`quote-summary ${embedded ? 'project-view-toolbar' : ''}`} aria-label="Quote summary">
        <div className="quote-summary-top">
          <div className="min-w-0">
            <div className="quote-summary-identity">
              <h1>{customerName}</h1>
              {versionPicker || <span className="text-sm text-slate-500">{quoteReference(quote)} · v{quoteVersion(quote).revision}</span>}
              <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${colorClass}`}>{quote.status==='Sent' && quoteVersion(quote).publication==='same_link'?'Published':quote.status}</span>
              {isLiveNow && <span className="text-xs font-semibold text-green-700">Viewing now</span>}
              {isOverdue && <span className="text-xs font-semibold text-red-600">Overdue</span>}
            </div>
            {displayTitle && <p className="quote-summary-title">{displayTitle}</p>}
          </div>
          <div className="quote-summary-total">
            <p><strong>{fmt(totals.total)}</strong><span>Total inc. GST</span></p>
            {totals.deposit > 0 && <p className="text-xs text-amber-600 font-medium">Deposit: {fmt(totals.deposit)}</p>}
          </div>
        </div>
        <div className="quote-summary-actions">
          {editAction}
              {!historical && !embedded && <button type="button" onClick={() => navigate(`/quotes/${quote.id}/edit`)} className="editor-tool-button">
                <Edit3 size={14} aria-hidden="true"/> Edit quote
              </button>}
              {!historical && quote.status === 'Draft' && (
                <button type="button" onClick={() => setSendDialog(quote)} disabled={sending || isTestQuote(quote)} className="editor-tool-button">
                  <Send size={14} aria-hidden="true"/> {sending ? 'Sending…' : 'Send'}
                </button>
              )}
              <button type="button" onClick={() => window.open(publicQuoteUrl(quote, { preview: true }), '_blank')} className="editor-tool-button">
                <Eye size={14} aria-hidden="true"/> Preview
              </button>
          {!historical && canFollowUpQuote(quote) && !isTestQuote(quote) && <button type="button" onClick={() => setFollowUpDialog(true)} disabled={sending} className="editor-tool-button"><Mail size={14} aria-hidden="true" /> Follow up</button>}
          <EditorActionMenu label="More actions">
            {menuActions}

              {!historical && canMakeLive && (
                <button onClick={handleMakeLive} disabled={sending}
                  title="Put the customer link back up and restart the expiry timer, without emailing the customer"
                  className="flex items-center gap-1.5 text-sm font-medium px-3 py-2 rounded-lg border border-amber-300 text-amber-700 hover:bg-amber-50 transition-colors">
                  <Wifi size={13} /> Make live (no email)
                </button>
              )}
              {!historical && quote.sentAt && isLive && (
                <button onClick={handleResend} disabled={sending}
                  title={`Email the same quote and link again${customer?.email ? ` to ${customer.email}` : ''} — nothing changes, the expiry doesn't move`}
                  className="flex items-center gap-1.5 text-sm font-medium px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-60">
                  <Send size={13} /> {sending ? 'Sending…' : 'Resend'}
                </button>
              )}


              {!embedded && ['Sent', 'Viewed', 'Waiting'].includes(quote.status) && (
                <button onClick={handleTakeOffline}
                  className="flex items-center gap-1.5 text-sm font-medium px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50">
                  <WifiOff size={13} /> Take offline
                </button>
              )}
              {!historical && quote.status === 'Accepted' && (
                <button onClick={handleUnaccept}
                  title="Reverse the acceptance and make the quote live for the customer again"
                  className="flex items-center gap-1.5 text-sm font-medium px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50">
                  <RotateCcw size={13} /> Unaccept
                </button>
              )}
              <button onClick={handleDuplicate}
                className="flex items-center gap-1.5 text-sm font-medium px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50">
                <Copy size={13} /> Copy as new quote
              </button>
            {!historical && !isTestQuote(quote) && !['Accepted','Declined','Completed'].includes(quote.status) && (
              <>
                <button onClick={handleAccept}
                  className="flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-green-200 text-green-700 hover:bg-green-50">
                  <CheckCircle2 size={12} /> Mark Accepted
                </button>
                <button onClick={handleDecline}
                  className="flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50">
                  <XCircle size={12} /> Mark Declined
                </button>
              </>
            )}
          </EditorActionMenu>
        </div>
        {versionNotice}
        <details className="quote-summary-details">
          <summary>Quote details <ChevronDown size={13}/></summary>
          <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-500 pt-2">
            {quote.siteAddress && <span className="inline-flex items-center gap-1.5"><MapPin size={12}/>{quote.siteAddress}</span>}
            {quote.salesperson && <span className="inline-flex items-center gap-1.5"><User size={12}/>{quote.salesperson}</span>}
            <span>Created {format(parseISO(quote.createdAt), 'd MMM yyyy')}</span>
            {quote.sentAt && <span>Sent {format(parseISO(quote.sentAt), 'd MMM yyyy')}</span>}
            {quote.viewedAt && <span>Viewed {format(parseISO(quote.viewedAt), 'd MMM yyyy')}</span>}
            {quote.expiryDate && <span>Expires {format(new Date(quote.expiryDate), 'd MMM yyyy')}</span>}
          </div>
        </details>
        {/* Accepted banner */}
        {quote.status === 'Accepted' && quote.acceptedBy && (
          <div className="mt-4 p-3 bg-green-50 rounded-xl border border-green-100 flex items-center gap-3">
            <CheckCircle2 size={18} className="text-green-600 flex-shrink-0" />
            <div className="flex-1">
              <p className="text-sm font-medium text-green-800">
                Accepted by {quote.acceptedBy.name}
                {quote.acceptedBy.email && ` (${quote.acceptedBy.email})`}
              </p>
              {quote.acceptedAt && (
                <p className="text-xs text-green-600">{format(parseISO(quote.acceptedAt), "d MMM yyyy 'at' h:mm a")}</p>
              )}
            </div>
            <Lock size={14} className="text-green-500 flex-shrink-0" />
          </div>
        )}

        {/* ── Xero invoice panel (shown for Accepted quotes) ─────────────── */}
        {!historical && quote.status === 'Accepted' && (
          <div className={`mt-4 rounded-xl border px-4 py-3 ${quote.xeroInvoiceId ? 'bg-[#13B5EA]/5 border-[#13B5EA]/20' : 'bg-slate-50 border-slate-200'}`}>
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-md bg-[#13B5EA]/15 flex items-center justify-center flex-shrink-0">
                  <span className="text-[#13B5EA] font-black text-xs">X</span>
                </span>
                {quote.xeroInvoiceId ? (
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-slate-800">
                        Xero Invoice {quote.xeroInvoiceNumber}
                      </span>
                      {quote.xeroInvoiceStatus && (() => {
                        const badge = xeroInvoiceStatusBadge(quote.xeroInvoiceStatus);
                        return <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${badge.color}`}>{badge.label}</span>;
                      })()}
                    </div>
                    {quote.xeroInvoiceCreatedAt && (
                      <p className="text-xs text-slate-400 mt-0.5">
                        Created {format(parseISO(quote.xeroInvoiceCreatedAt), 'd MMM yyyy')}
                        {quote.xeroInvoiceCreatedBy && ` by ${quote.xeroInvoiceCreatedBy}`}
                        {quote.xeroLastSyncedAt && ` · Synced ${format(parseISO(quote.xeroLastSyncedAt), 'd MMM h:mm a')}`}
                      </p>
                    )}
                  </div>
                ) : (
                  <div>
                    <p className="text-sm font-medium text-slate-700">No Xero invoice yet</p>
                    <p className="text-xs text-slate-400">Create an invoice in Xero from this accepted quote.</p>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 flex-shrink-0">
                {quote.xeroInvoiceId ? (
                  <>
                    {quote.xeroInvoiceUrl && (
                      <a
                        href={quote.xeroInvoiceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-1 text-xs font-medium text-[#13B5EA] hover:underline"
                      >
                        Open in Xero <ExternalLink size={11} />
                      </a>
                    )}
                    <button
                      onClick={handleSyncXeroInvoice}
                      disabled={xeroWorking}
                      className="flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-700 border border-slate-200 hover:bg-slate-100 px-2.5 py-1.5 rounded-lg transition-colors"
                    >
                      {xeroWorking ? <Loader size={11} className="animate-spin" /> : <RefreshCw size={11} />} Sync
                    </button>
                  </>
                ) : (
                  <button
                    onClick={handleCreateXeroInvoice}
                    disabled={xeroWorking}
                    className="flex items-center gap-1.5 text-xs font-semibold bg-[#13B5EA] hover:bg-[#0ea5d9] disabled:opacity-60 text-white px-3 py-1.5 rounded-lg transition-colors"
                  >
                    {xeroWorking ? <Loader size={11} className="animate-spin" /> : <span className="font-black">X</span>}
                    {xeroWorking ? 'Creating…' : 'Create Invoice'}
                  </button>
                )}
              </div>
            </div>

            {/* Errors and total-mismatch warnings are shown in full — truncating
                them hid the one thing worth reading. */}
            {xeroError && (
              <div className="mt-3 flex items-start gap-2 rounded-lg bg-red-50 border border-red-100 px-3 py-2">
                <AlertCircle size={13} className="text-red-500 flex-shrink-0 mt-0.5" />
                <p className="text-xs text-red-600 leading-relaxed">{xeroError}</p>
              </div>
            )}
          </div>
        )}
      </Card>

      {/* Tabs */}
      <div className="flex gap-1 border-b border-slate-200">
        {TABS.map(t => (
          <button key={t} onClick={() => setTab(t)}
            className={`px-4 py-2.5 text-sm font-medium transition-colors border-b-2 -mb-px ${
              tab === t ? 'border-amber-500 text-amber-600' : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}>
            {t}
            {t === 'Comments' && (quote.comments?.length || 0) > 0 && (
              <span className="ml-1.5 text-xs bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded-full">{quote.comments.length}</span>
            )}
          </button>
        ))}
      </div>

      {/* ── Tab: Details ─────────────────────────────────────────────── */}
      {tab === 'Details' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 space-y-5">
            {/* Line items */}
            <Card>
              <div className="px-5 py-4 border-b border-slate-100 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-semibold text-slate-800 text-sm flex items-center gap-2">
                    {acceptedItems ? <CheckCircle2 size={15} className="text-emerald-700" aria-hidden="true" /> : <FileText size={15} aria-hidden="true" />}
                    {acceptedItems ? (showAllQuotedItems ? 'All quoted items' : 'Accepted items') : 'Line Items'} ({quoteRows.length})
                  </h2>
                  {acceptedItems && acceptedItems.rows.length !== acceptedItems.accepted.length && (
                    <div role="group" aria-label="Items shown" className="flex flex-wrap gap-1">
                      <button type="button" aria-pressed={!showAllQuotedItems} onClick={() => setAllQuotedItemsFor(null)}
                        className={`editor-tool-button ${showAllQuotedItems ? '' : 'editor-tool-primary'}`}>Accepted items</button>
                      <button type="button" aria-pressed={showAllQuotedItems} onClick={() => setAllQuotedItemsFor(quote.id)}
                        className={`editor-tool-button ${showAllQuotedItems ? 'editor-tool-primary' : ''}`}>All quoted items</button>
                    </div>
                  )}
                </div>
                {acceptedItems && (acceptedItems.selectedCount > 0 || acceptedItems.notSelectedCount > 0) && (
                  <p className="text-xs text-slate-600" role="status">
                    {acceptedItems.selectedCount} {acceptedItems.selectedCount === 1 ? 'option' : 'options'} selected by the customer
                    {acceptedItems.notSelectedCount > 0 && ` · ${acceptedItems.notSelectedCount} not selected`}
                  </p>
                )}
                {acceptedItems?.missingSelection && <p className="text-xs font-medium text-amber-800">This quote has no saved option selection. Verify those options before ordering.</p>}
              </div>
              <div className="divide-y divide-slate-100">
                {acceptedItems && quoteRows.length === 0 && <p className="px-5 py-4 text-sm text-slate-500">No accepted product items are recorded.</p>}
                {[...itemsByLocation].map(([loc, items]) => items.length > 0 && (
                    <div key={loc} className="lusso-row-stack">
                      <div className="px-4 py-2.5 bg-slate-50">
                        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">{loc}</p>
                      </div>
                      {items.map(({ item, selection }) => {
                        const { finalSell, lineTotal, totalCost, grossProfit, gpPercent } = linePricing(item);
                        const isExp = expandedItems.has(item.id);
                        const selectionBadge = ACCEPTED_ITEM_BADGES[selection];
                        return (
                          <div key={item.id} className="lusso-editor-line px-4 py-3">
                            <div className="flex items-start justify-between gap-3">
                              <span className="lusso-row-icon"><FileText size={16} aria-hidden="true" /></span>
                              <div className="flex-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-2 mb-0.5">
                                  <span className="lusso-row-primary text-sm">{item.customName || item.displayName || item.productNameSnapshot || '—'}</span>
                                  {selectionBadge && <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold ${selectionBadge.tone}`}>
                                    {selection === 'selected' && <CheckCircle2 size={12} aria-hidden="true" />}
                                    {selectionBadge.label}
                                  </span>}
                                  <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                                    item.type === 'Required' ? 'bg-slate-100 text-slate-600'
                                    : item.type === 'Optional' ? 'bg-amber-100 text-amber-700'
                                    : 'bg-purple-100 text-purple-700'
                                  }`}>{item.type}</span>
                                </div>
                                {item.description && <p className="text-xs text-slate-500 mb-1">{item.description}</p>}
                                <div className="flex flex-wrap gap-x-3 text-xs text-slate-400">
                                  {item.widthMm && <span>{item.widthMm}×{item.dropMm}mm</span>}
                                  {item.fabricColour && <span>{item.fabricColour}</span>}
                                  {item.quantity > 1 && <span>Qty: {item.quantity}</span>}
                                  {item.fixing && <span>{item.fixing} fix</span>}
                                  {item.heading && <span>{item.heading}</span>}
                                </div>
                              </div>
                              <div className="text-right flex-shrink-0">
                                <p className="font-semibold text-slate-800">{fmt(lineTotal)}</p>
                                {item.quantity > 1 && <p className="text-xs text-slate-400">{fmt(finalSell)} ea</p>}
                                <p className="text-xs text-green-600 font-medium">GP {gpPercent.toFixed(0)}%</p>
                              </div>
                            </div>
                            <button type="button" aria-expanded={isExp} onClick={() => toggleItem(item.id)}
                              className="lusso-row-action mt-1 min-h-9 flex items-center gap-1 hover:underline">
                              {isExp ? <><ChevronUp size={12}/>Hide specs</> : <><ChevronDown size={12}/>Show specs</>}
                            </button>
                            {isExp && (
                              <div className="mt-2 space-y-2">
                                {/* Specs grid */}
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-slate-50 rounded-xl px-3 py-2.5 text-xs">
                                  {[
                                    ['Width × Drop', item.widthMm ? `${item.widthMm}×${item.dropMm}mm` : null],
                                    ['Control', item.control], ['Return', item.returnSide],
                                    ['Motor Side', item.motorSide], ['Fixing', item.fixing],
                                    ['Heading', item.heading], ['Hem', item.hem],
                                    ['Track Colour', item.trackColour || item.trackBaseBarColour], ['Bottom Rail Colour', item.baseBarColour], ['Bottom Rail Type', item.baseBarType],
                                    ['Chain Colour', item.chainColour], ['Supplier', item.supplier],
                                  ].filter(([,v]) => v).map(([lbl, val]) => (
                                    <div key={lbl}><dt className="text-slate-400">{lbl}</dt><dd className="font-medium text-slate-700">{val}</dd></div>
                                  ))}
                                  {item.customerNotes && (
                                    <div className="col-span-2 sm:col-span-4">
                                      <dt className="text-slate-400">Customer Notes</dt>
                                      <dd className="font-medium text-slate-700">{item.customerNotes}</dd>
                                    </div>
                                  )}
                                  {item.internalNotes && (
                                    <div className="col-span-2 sm:col-span-4 bg-yellow-50 rounded-lg px-2 py-1">
                                      <dt className="text-yellow-600">🔒 Internal Note</dt>
                                      <dd className="font-medium text-yellow-800">{item.internalNotes}</dd>
                                    </div>
                                  )}
                                </div>
                                {/* Internal pricing breakdown */}
                                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 bg-sidebar rounded-xl px-3 py-2.5 text-xs text-slate-300">
                                  <div><dt className="text-slate-500">Material Cost</dt><dd className="font-medium text-white">{fmt(Number(item.unitCostPrice)||0)}</dd></div>
                                  <div><dt className="text-slate-500">Labour Cost</dt><dd className="font-medium text-white">{fmt(Number(item.labourCost)||0)}</dd></div>
                                  <div><dt className="text-slate-500">Total Cost (ea)</dt><dd className="font-medium text-white">{fmt(totalCost)}</dd></div>
                                  <div><dt className="text-slate-500">Sell Price (ea)</dt><dd className="font-medium text-amber-300">{fmt(finalSell)}</dd></div>
                                  <div><dt className="text-slate-500">GP 🔒</dt><dd className={`font-semibold ${grossProfit >= 0 ? 'text-green-400' : 'text-red-400'}`}>{fmt(grossProfit)} ({gpPercent.toFixed(0)}%)</dd></div>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                ))}
              </div>
              {/* Totals footer */}
              <div className="px-5 py-4 border-t border-slate-100 bg-slate-50 space-y-1.5">
                <div className="flex justify-between text-sm text-slate-600">
                  <span>Subtotal (excl. GST)</span><span>{fmt(totals.subtotal)}</span>
                </div>
                {quote.includesGST && (
                  <div className="flex justify-between text-sm text-slate-600">
                    <span>GST ({quote.gstRate}%)</span><span>{fmt(totals.gst)}</span>
                  </div>
                )}
                <div className="flex justify-between text-base font-bold text-slate-900 pt-1 border-t border-slate-200">
                  <span>{acceptedItems && showAllQuotedItems ? 'Accepted total' : 'Total'}</span><span>{fmt(totals.total)}</span>
                </div>
                {/* Margin — internal only; not shown on the customer's copy. */}
                {totals.margin !== null ? (
                  <div className="flex justify-between text-sm font-medium text-emerald-700 pt-1.5 border-t border-dashed border-slate-200">
                    <span className="flex items-center gap-1.5">Margin <span className="text-[10px] font-normal text-slate-400 uppercase tracking-wide">internal</span></span>
                    <span>{fmt(totals.margin)}{totals.marginPercent !== null ? ` · ${Math.round(totals.marginPercent)}%` : ''}</span>
                  </div>
                ) : (
                  <div className="flex justify-between text-xs text-slate-400 pt-1.5 border-t border-dashed border-slate-200">
                    <span>Margin</span><span>no cost data</span>
                  </div>
                )}
                {totals.deposit > 0 && (
                  <div className="flex justify-between text-sm text-amber-700 font-medium">
                    <span>Deposit ({quote.depositType === 'Percentage' ? `${quote.depositValue}%` : 'Fixed'})</span>
                    <span>{fmt(totals.deposit)}</span>
                  </div>
                )}
              </div>
            </Card>

            {/* Intro */}
            {quote.introMessage && (
              <Card>
                <div className="px-5 py-4 border-b border-slate-100">
                  <h2 className="font-semibold text-slate-800 text-sm">Introduction Message</h2>
                </div>
                <div className="p-5">
                  <p className="text-sm text-slate-600 whitespace-pre-wrap">{quote.introMessage}</p>
                </div>
              </Card>
            )}

            {/* Terms */}
            {quote.termsAndConditions && (
              <Card>
                <div className="px-5 py-4 border-b border-slate-100">
                  <h2 className="font-semibold text-slate-800 text-sm">Terms & Conditions</h2>
                </div>
                <div className="p-5">
                  <p className="text-sm text-slate-600 whitespace-pre-wrap">{quote.termsAndConditions}</p>
                </div>
              </Card>
            )}
          </div>

          {/* Sidebar */}
          <div className="space-y-5">

            {/* ── Customer Activity card ── */}
            <Card>
              <div className="px-5 py-4 border-b border-slate-100">
                <h2 className="font-semibold text-slate-800 text-sm flex items-center gap-2">
                  <Activity size={15} className="text-amber-500" /> Customer Activity
                </h2>
              </div>
              <div className="p-5 space-y-3">
                {/* Live now */}
                {isLiveNow && (
                  <div className="flex items-center gap-2 p-2.5 bg-green-50 rounded-xl border border-green-100">
                    <Wifi size={14} className="text-green-600 flex-shrink-0 animate-pulse" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-green-700">Viewing now</p>
                      <p className="text-xs text-green-500">
                        Active {formatDistanceToNow(new Date(tracking.customer_last_seen_at), { addSuffix: true })}
                      </p>
                    </div>
                  </div>
                )}

                {/* Stats grid */}
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="bg-slate-50 rounded-lg p-2.5">
                    <p className="text-slate-400 mb-0.5">First opened</p>
                    <p className="font-medium text-slate-700">
                      {tracking.first_opened_at
                        ? format(parseISO(tracking.first_opened_at), 'd MMM, h:mm a')
                        : quote.firstOpenedAt
                          ? format(parseISO(quote.firstOpenedAt), 'd MMM, h:mm a')
                          : <span className="text-slate-400 italic">Not yet</span>}
                    </p>
                  </div>
                  <div className="bg-slate-50 rounded-lg p-2.5">
                    <p className="text-slate-400 mb-0.5">Last viewed</p>
                    <p className="font-medium text-slate-700">
                      {tracking.last_viewed_at
                        ? formatDistanceToNow(parseISO(tracking.last_viewed_at), { addSuffix: true })
                        : <span className="text-slate-400 italic">—</span>}
                    </p>
                  </div>
                  <div className="bg-slate-50 rounded-lg p-2.5 col-span-2">
                    <p className="text-slate-400 mb-0.5">View count</p>
                    <p className="font-semibold text-slate-800 text-base">
                      {tracking.view_count ?? quote.viewCount ?? 0}
                      <span className="text-xs text-slate-400 font-normal ml-1">times</span>
                    </p>
                  </div>
                </div>

                {/* Decline reason */}
                {(tracking.decline_reason || quote.declineReason) && (
                  <div className="p-2.5 bg-red-50 rounded-xl border border-red-100">
                    <p className="text-xs font-semibold text-red-600 mb-1">Decline reason</p>
                    <p className="text-xs text-red-700">{tracking.decline_reason || quote.declineReason}</p>
                  </div>
                )}

                {!tracking.first_opened_at && !quote.firstOpenedAt && !quote.sentAt && (
                  <p className="text-xs text-slate-400 italic text-center py-1">Quote not yet sent to customer.</p>
                )}
              </div>
            </Card>

            <Card>
              <div className="px-5 py-4 border-b border-slate-100">
                <h2 className="font-semibold text-slate-800 text-sm flex items-center gap-2"><User size={15} /> Customer</h2>
              </div>
              <div className="p-5 space-y-2 text-sm">
                <p className="font-semibold text-slate-800">{customer?.name || '—'}</p>
                {customer?.phone && <p className="text-slate-500 flex items-center gap-1.5"><Phone size={12} />{customer.phone}</p>}
                {customer?.email && <p className="text-slate-500 flex items-center gap-1.5"><Mail size={12} />{customer.email}</p>}
                {quote.siteAddress && <p className="text-slate-500 flex items-center gap-1.5"><MapPin size={12} />{quote.siteAddress}</p>}
                {customer && (
                  <button onClick={() => navigate(`/customers/${customer.id}`)} className="text-xs text-amber-600 hover:underline">View customer →</button>
                )}
              </div>
            </Card>

            <Card>
              <div className="px-5 py-4 border-b border-slate-100">
                <h2 className="font-semibold text-slate-800 text-sm flex items-center gap-2"><Briefcase size={15} /> Job</h2>
              </div>
              <div className="p-5 text-sm">
                {job ? (
                  <div className="space-y-1">
                    <p className="text-xs text-slate-400">{job.jobNumber}</p>
                    <p className="font-medium text-slate-700">{job.title}</p>
                    <button onClick={() => navigate(`/jobs/${job.id}`)} className="text-xs text-amber-600 hover:underline">View job →</button>
                  </div>
                ) : (
                  <p className="text-slate-400 text-xs">Not linked to a job.</p>
                )}
              </div>
            </Card>

            {quote.internalNotes && (
              <Card>
                <div className="px-5 py-4 border-b border-slate-100">
                  <h2 className="font-semibold text-slate-800 text-sm">Internal Notes</h2>
                </div>
                <div className="p-5">
                  <p className="text-sm text-slate-600 whitespace-pre-wrap">{quote.internalNotes}</p>
                </div>
              </Card>
            )}

            {!historical && quote.status === 'Accepted' && (
              <Card>
                <div className="px-5 py-4 border-b border-slate-100">
                  <h2 className="font-semibold text-slate-800 text-sm">Next Steps</h2>
                </div>
                <div className="p-5 space-y-2">
                  {[
                    { label: '📩 Request Deposit', to: null },
                    { label: '📦 Order Products', to: job ? `/jobs/${job.id}` : '/jobs' },
                    { label: '📅 Book Installation', to: '/calendar' },
                  ].map(({ label, to }) => (
                    <button key={label} onClick={() => to && navigate(to)}
                      className="w-full text-left text-sm px-3 py-2 rounded-lg border border-slate-200 hover:border-amber-300 hover:bg-amber-50 transition-colors text-slate-700">
                      {label}
                    </button>
                  ))}
                </div>
              </Card>
            )}
          </div>
        </div>
      )}

      {/* ── Tab: Activity ─────────────────────────────────────────────── */}
      {tab === 'Activity' && (
        <div className="space-y-5">
          {/* Customer tracking events */}
          {activities.length > 0 && (
            <Card>
              <div className="px-5 py-4 border-b border-slate-100">
                <h2 className="font-semibold text-slate-800 text-sm flex items-center gap-2">
                  <Activity size={15} className="text-amber-500" /> Customer Activity
                </h2>
              </div>
              <div className="p-5">
                <div className="space-y-3">
                  {activities.map((ev) => {
                    const icons = {
                      quote_first_opened: '👁️',
                      quote_viewed:       '🔄',
                      quote_accepted:     '✅',
                      quote_declined:     '❌',
                    };
                    const labels = {
                      quote_first_opened: 'Opened for the first time',
                      quote_viewed:       'Viewed again',
                      quote_accepted:     `Accepted${ev.metadata?.name ? ` by ${ev.metadata.name}` : ''}`,
                      quote_declined:     `Declined${ev.metadata?.reason ? `: ${ev.metadata.reason}` : ''}`,
                    };
                    return (
                      <div key={ev.id} className="flex items-start gap-3">
                        <div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center flex-shrink-0 text-sm">
                          {icons[ev.event_type] || '📋'}
                        </div>
                        <div className="flex-1 pt-0.5">
                          <p className="text-sm text-slate-700">{labels[ev.event_type] || ev.event_type}</p>
                          <p className="text-xs text-slate-400 mt-0.5">
                            {formatDistanceToNow(parseISO(ev.created_at), { addSuffix: true })}
                            {' · '}{format(parseISO(ev.created_at), 'd MMM yyyy, h:mm a')}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </Card>
          )}

          {/* Internal activity log */}
          <Card>
            <div className="px-5 py-4 border-b border-slate-100">
              <h2 className="font-semibold text-slate-800 text-sm flex items-center gap-2"><Clock size={15} /> Internal Log</h2>
            </div>
            <div className="p-5">
              {!quote.activity?.length ? (
                <p className="text-sm text-slate-400 text-center py-4">No internal activity recorded.</p>
              ) : (
                <div className="space-y-4">
                  {quote.activity.map((act, i) => {
                    const meta = ACTIVITY_META[act.type] || { emoji: '📋' };
                    return (
                      <div key={act.id || i} className="flex items-start gap-3">
                        <div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center flex-shrink-0 text-sm">{meta.emoji}</div>
                        <div className="flex-1 pt-0.5">
                          <p className="text-sm text-slate-700">{act.note}</p>
                          <p className="text-xs text-slate-400 mt-0.5">
                            {act.user} · {formatDistanceToNow(parseISO(act.createdAt), { addSuffix: true })}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </Card>

          {activities.length === 0 && !quote.activity?.length && (
            <p className="text-sm text-slate-400 text-center py-4">No activity recorded yet.</p>
          )}
        </div>
      )}

      {/* ── Tab: Comments ─────────────────────────────────────────────── */}
      {tab === 'Comments' && (
        <Card>
          <div className="px-5 py-4 border-b border-slate-100">
            <h2 className="font-semibold text-slate-800 text-sm flex items-center gap-2"><MessageSquare size={15} /> Comments & Notes</h2>
          </div>
          <div className="divide-y divide-slate-100">
            {!quote.comments?.length ? (
              <p className="text-sm text-slate-400 text-center py-8">No comments yet.</p>
            ) : (
              quote.comments.map(c => (
                <div key={c.id} className={`p-5 ${c.type === 'internal' ? 'bg-yellow-50/40' : ''}`}>
                  <div className="flex items-center gap-2 mb-1.5">
                    <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0 ${
                      c.type === 'internal' ? 'bg-yellow-200 text-yellow-800' : 'bg-blue-100 text-blue-700'
                    }`}>{c.author?.[0]?.toUpperCase() || '?'}</div>
                    <span className="text-sm font-medium text-slate-800">{c.author}</span>
                    <span className={`text-xs px-2 py-0.5 rounded-full ${
                      c.type === 'internal' ? 'bg-yellow-100 text-yellow-700' : 'bg-blue-100 text-blue-700'
                    }`}>{c.type === 'internal' ? '🔒 Internal' : '💬 Customer'}</span>
                    <span className="text-xs text-slate-400 ml-auto">
                      {formatDistanceToNow(parseISO(c.createdAt), { addSuffix: true })}
                    </span>
                  </div>
                  <p className="text-sm text-slate-700 ml-8">{c.message}</p>
                </div>
              ))
            )}
          </div>
          <div className="p-5 border-t border-slate-100 space-y-3">
            <div className="flex gap-2">
              {['internal', 'customer'].map(t => (
                <button key={t} onClick={() => setCommentType(t)}
                  className={`text-xs px-3 py-1.5 rounded-lg font-medium transition-colors ${
                    commentType === t ? 'bg-amber-500 text-white' : 'border border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}>
                  {t === 'internal' ? '🔒 Internal note' : '💬 Customer visible'}
                </button>
              ))}
            </div>
            <textarea
              value={commentText}
              onChange={e => setComment(e.target.value)}
              placeholder={commentType === 'internal' ? 'Add an internal note (not visible to customer)…' : 'Add a message visible to the customer…'}
              rows={3}
              className="w-full px-3 py-2.5 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 resize-none"
            />
            <div className="flex justify-end">
              <button onClick={handleAddComment} disabled={!commentText.trim()}
                className="bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-white text-sm font-medium px-4 py-2 rounded-lg transition-colors">
                Add Note
              </button>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
