import MessageAttachments from './MessageAttachments';
import { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { Send, MessageSquare, Mail, Phone, Loader, ChevronDown, Plus } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import Card from './Card';
import { replyTarget, mergeMessages } from '../lib/conversation';
import DeliveryStatus from './DeliveryStatus';
import { getSmsPresets, fillMessageTemplate, unfilledPlaceholders } from '../store/data';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;

// Quick messages come from Settings → Message Presets. They used to be four
// hard-coded strings here, which is why editing a preset appeared to do
// nothing: nothing read them.

// Call outcomes stored in the `subject` column of a channel='call' row.
const CALL_OUTCOMES = ['Answered', 'No answer', 'Left voicemail', 'Busy', 'Wrong number'];

async function sendComm(channel, payload, session) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/send-communication`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Send failed');
  return data.communication;
}

export default function CommsTab({ jobId, customerId, customerName, customerPhone, customerEmail }) {
  const navigate = useNavigate();
  const location = useLocation();
  const focusId = new URLSearchParams(location.search).get('message');
  const [replyTo, setReplyTo] = useState(null);
  const [channelChosen, setChannelChosen] = useState(false);
  const [previousFocus, setPreviousFocus] = useState(focusId);
  if (previousFocus !== focusId) { setPreviousFocus(focusId); setChannelChosen(false); setReplyTo(null); }
  const threadRef = useRef(null);
  const [messages, setMessages]   = useState(supabase ? null : []);
  const [channel, setChannel]     = useState('sms');
  const [body, setBody]           = useState('');
  const [subject, setSubject]     = useState('');
  const [sending, setSending]     = useState(false);
  const [error, setError]         = useState(null);
  const [session, setSession]     = useState(null);
  const [showQuick, setShowQuick] = useState(false);

  // Call-logging state
  const [callDir, setCallDir]         = useState('outbound');
  const [callOutcome, setCallOutcome] = useState(CALL_OUTCOMES[0]);
  const [callMinutes, setCallMinutes] = useState('');
  const [callNotes, setCallNotes]     = useState('');
  const [logging, setLogging]         = useState(false);

  const bottomRef = useRef(null);
  const inputRef  = useRef(null);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
  }, []);

  useEffect(() => {
    if (!supabase) return;
    let query = supabase
      .from('communications')
      .select('*, jobs(job_number)')
      .order('created_at', { ascending: true });
    if (jobId) {
      query = query.eq('job_id', jobId);
    } else if (customerId) {
      query = query.eq('customer_id', customerId);
    } else {
      return;
    }
    let cancelled = false;
    const load = async () => {
      const { data, error } = await query;
      if (cancelled) return;
      if (error) { setError(error.message); return; }
      let rows = data ?? [];
      const ids = [...new Set(rows.map(m => m.enquiry_id).filter(Boolean))];
      if (ids.length) {
        const { data: enquiries } = await supabase.from('web_enquiries').select('*').in('id', ids).is('deleted_at', null);
        rows = [...rows, ...(enquiries || []).map(e => ({ id: `web:${e.id}`, channel: 'web', direction: 'inbound', from_address: e.name, body: e.message, subject: 'Website enquiry', created_at: e.created_at, read_at: e.created_at }))];
      }
      if (!cancelled) setMessages(prev => mergeMessages(prev, rows));
    };
    load();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 20000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [jobId, customerId]);

  useEffect(() => {
    if (!focusId || !supabase) return;
    let cancelled = false;
    let q = supabase.from('communications').select('*').eq('id', focusId);
    if (jobId) q = q.eq('job_id', jobId);
    else if (customerId) q = q.eq('customer_id', customerId);
    q.maybeSingle().then(({ data, error }) => {
      if (cancelled) return;
      if (error || !data) setError('This message could not be opened. It may have been removed.');
      else setMessages(prev => mergeMessages(prev, [data]));
    });
    return () => { cancelled = true; };
  }, [focusId, jobId, customerId]);

  // Realtime updates (dedupe by id so an optimistic/echoed row isn't doubled)
  useEffect(() => {
    if (!supabase) return;
    const filter = jobId
      ? `job_id=eq.${jobId}`
      : customerId ? `customer_id=eq.${customerId}` : null;
    if (!filter) return;
    const key = jobId ?? customerId;
    const channel_ = supabase
      .channel(`comms-${key}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'communications', filter },
        (payload) => setMessages(prev => {
          const list = prev ?? [];
          if (list.some(m => m.id === payload.new.id)) return list;
          return [...list, payload.new];
        })
      )
      .subscribe();
    return () => supabase.removeChannel(channel_);
  }, [jobId, customerId]);

  const target = replyTarget(messages ?? [], replyTo || focusId, { email: customerEmail, phone: customerPhone });
  const to = channel === target.channel ? target.to : channel === 'email' ? customerEmail : customerPhone;
  const chooseReply = m => {
    const next = replyTarget([m], m.id, { email: customerEmail, phone: customerPhone });
    setReplyTo(m.id); setChannel(next.channel); setChannelChosen(true);
    setSubject(next.subject); inputRef.current?.focus();
  };
  const defaultKey = `${target.channel}:${target.subject}`;
  const [previousDefault, setPreviousDefault] = useState('');
  if (!channelChosen && messages?.length && previousDefault !== defaultKey) {
    setPreviousDefault(defaultKey); setChannel(target.channel); setSubject(target.subject);
  }
  useEffect(() => {
    if (!messages) return;
    const element = focusId && threadRef.current?.querySelector(`[data-message-id="${CSS.escape(focusId)}"]`);
    if (element) element.scrollIntoView({ behavior: 'smooth', block: 'center' });
    else if (!focusId) bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages, focusId]);
  useEffect(() => {
    const unread = (messages ?? []).filter(m => m.direction === 'inbound' && !m.read_at).map(m => m.id);
    if (!unread.length || !supabase) return;
    const now = new Date().toISOString();
    supabase.from('communications').update({ read_at: now }).in('id', unread).then(({ error }) => {
      if (!error) {
        setMessages(prev => prev.map(m => unread.includes(m.id) ? { ...m, read_at: now } : m));
        window.dispatchEvent(new Event('lusso:data-changed'));
      }
    });
  }, [messages]);

  const handleSend = async () => {
    if (!body.trim() || sending || !session || !to) return;
    setSending(true);
    setError(null);
    const optimistic = {
      id: 'opt-' + Date.now(), channel, direction: 'outbound',
      body: body.trim(), subject, to_address: to,
      status: 'queued', created_at: new Date().toISOString(),
    };
    setMessages(prev => [...(prev ?? []), optimistic]);
    const msgBody = body.trim();
    setBody('');
    try {
      const saved = await sendComm(channel, {
        channel, jobId, customerId, replyToId: target.messageId, enquiryId: messages?.find(m => m.id === target.messageId)?.enquiry_id || undefined,
        to, subject: subject || undefined,
        body: msgBody,
      }, session);
      setMessages(prev => mergeMessages(prev.filter(m => m.id !== optimistic.id), [saved]));
    } catch (err) {
      setError(err.message);
      setMessages(prev => (prev ?? []).filter(m => m.id !== optimistic.id));
      setBody(msgBody);
    } finally {
      setSending(false);
      inputRef.current?.focus();
    }
  };

  // Log a phone call. This is a plain DB insert (no external send) — RLS lets an
  // active staff user write to `communications` directly.
  const handleLogCall = async () => {
    if (logging || !session) return;
    setLogging(true);
    setError(null);
    const mins = String(callMinutes).trim();
    const durationLabel = mins && Number(mins) > 0 ? `${mins} min` : null;
    const subjectLine = [callOutcome, durationLabel].filter(Boolean).join(' · ');
    const row = {
      job_id: jobId ?? null,
      customer_id: customerId ?? null,
      channel: 'call',
      direction: callDir,
      subject: subjectLine,
      body: callNotes.trim() || callOutcome,
      to_address: callDir === 'outbound' ? customerPhone : null,
      from_address: callDir === 'inbound' ? customerPhone : null,
      status: callDir === 'outbound' ? 'sent' : 'received',
      created_by: session.user?.id ?? null,
    };
    try {
      const { data, error: dbErr } = await supabase
        .from('communications')
        .insert(row)
        .select('*, jobs(job_number)')
        .single();
      if (dbErr) throw dbErr;
      setMessages(prev => {
        const list = prev ?? [];
        if (list.some(m => m.id === data.id)) return list;
        return [...list, data];
      });
      setCallNotes('');
      setCallMinutes('');
      setCallOutcome(CALL_OUTCOMES[0]);
    } catch (err) {
      setError(err.message || 'Could not log the call.');
    } finally {
      setLogging(false);
    }
  };

  // {name} is the only placeholder this screen can fill — {link}, {date} and
  // {time} depend on a quote or a booking, so they're left visible for staff to
  // complete rather than silently blanked out.
  const quickMessages = getSmsPresets().map(p => ({
    ...p,
    text: fillMessageTemplate(p.template, { name: customerName?.split(' ')[0] || 'there' }),
  }));

  const applyQuick = (text) => {
    setBody(text);
    setShowQuick(false);
    inputRef.current?.focus();
  };

  const hasTo = !!to;
  const threadMessages = messages ?? [];

  const tabClass = (ch) =>
    `flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium border transition-colors ${
      channel === ch ? 'bg-amber-500 text-white border-amber-500' : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
    }`;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 flex-wrap text-sm">
        <span className="font-medium text-slate-700">Reply via</span>
        {['sms', 'email', 'call'].map(ch => <button key={ch} onClick={() => { setChannel(ch); setChannelChosen(true); }} className={tabClass(ch)}>{ch === 'sms' ? 'SMS' : ch === 'email' ? 'Email' : 'Log call'}</button>)}
        {channel !== 'call' && <span className="w-full text-xs text-slate-500 break-all">To: {to || 'Contact details needed'}</span>}
      </div>

      {!hasTo && channel !== 'call' && (
        <MissingContact
          field={channel === 'sms' ? 'phone' : 'email'}
          purpose={channel === 'sms' ? 'send an SMS' : 'send an email'}
          customerId={customerId}
          customerName={customerName}
          navigate={navigate}
        />
      )}

      {/* Message thread */}
      <Card className="overflow-hidden">
        <div ref={threadRef} className="h-96 overflow-y-auto px-4 py-4 space-y-3 bg-slate-50/40">
          {messages === null && (
            <div className="flex items-center justify-center h-full">
              <Loader size={16} className="animate-spin text-slate-400" />
            </div>
          )}

          {messages !== null && threadMessages.length === 0 && (
            <div className="flex flex-col items-center justify-center h-full text-center gap-2">
              {channel === 'sms'   && <MessageSquare size={28} className="text-slate-300" />}
              {channel === 'email' && <Mail size={28} className="text-slate-300" />}
              {channel === 'call'  && <Phone size={28} className="text-slate-300" />}
              <p className="text-sm text-slate-500 font-medium">
                No {channel === 'sms' ? 'SMS messages' : channel === 'email' ? 'emails' : 'calls logged'} yet
              </p>
              <p className="text-xs text-slate-400">
                {channel === 'call' ? 'Tap the number to call, then log the outcome below' : 'Use the quick messages below or write your own'}
              </p>
            </div>
          )}

          {threadMessages.map(m => <div key={m.id} data-message-id={m.id} className={`rounded-xl p-2 transition-colors ${m.id === focusId ? 'bg-amber-100 ring-2 ring-amber-400' : ''}`}>
            <div className={`flex ${m.direction === 'outbound' ? 'justify-end' : 'justify-start'}`}>
              <div className="max-w-[90%] min-w-0">
                <p className="text-[11px] text-slate-500 mb-1 break-all">{m.channel === 'sms' ? 'SMS' : m.channel === 'email' ? 'Email' : m.channel === 'call' ? 'Call' : m.channel} · {m.direction === 'outbound' ? 'Lusso' : m.from_address || customerName} · {m.created_at ? format(parseISO(m.created_at), 'd MMM h:mm a') : ''}</p>
                {m.subject && <p className="text-xs font-medium mb-1">{m.subject}</p>}
                <div className={`rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-wrap break-words ${m.direction === 'outbound' ? 'bg-amber-500 text-white' : 'bg-white border border-slate-200 text-slate-800'}`}>{m.body}</div>
                <MessageAttachments attachments={m.attachments} />
                {m.direction === 'outbound' && <DeliveryStatus status={m.status} detail={m.status_detail}/>}
                {m.direction === 'inbound' && ['email', 'sms'].includes(m.channel) && <button type="button" onClick={() => chooseReply(m)} className="text-xs text-amber-700 py-1">Reply{replyTo === m.id ? ' · selected' : ''}</button>}
              </div>
            </div>
          </div>)}
          <div ref={bottomRef} />
        </div>

        {/* Error */}
        {error && (
          <div className="px-4 py-2 bg-red-50 border-t border-red-100 text-xs text-red-600">{error}</div>
        )}

        {/* ── Call compose: tap-to-dial + log form ─────────────────────────── */}
        {channel === 'call' && (
          <div className="border-t border-slate-100 bg-white px-4 py-3 space-y-3">
            {customerPhone ? (
              <a
                href={`tel:${customerPhone.replace(/[^\d+]/g, '')}`}
                className="flex items-center justify-center gap-2 w-full bg-amber-500 hover:bg-amber-400 text-white font-medium text-sm rounded-xl px-4 py-2.5 transition-colors"
              >
                <Phone size={15} /> Call {customerPhone}
              </a>
            ) : (
              <MissingContact
                field="phone"
                purpose="call this customer"
                customerId={customerId}
                customerName={customerName}
                navigate={navigate}
              />
            )}

            <div className="grid grid-cols-2 gap-2">
              <select
                value={callDir}
                onChange={e => setCallDir(e.target.value)}
                className="text-sm border border-slate-200 rounded-lg px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-amber-400 bg-white"
              >
                <option value="outbound">Outgoing</option>
                <option value="inbound">Incoming</option>
              </select>
              <select
                value={callOutcome}
                onChange={e => setCallOutcome(e.target.value)}
                className="text-sm border border-slate-200 rounded-lg px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-amber-400 bg-white"
              >
                {CALL_OUTCOMES.map(o => <option key={o} value={o}>{o}</option>)}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="number"
                min="0"
                value={callMinutes}
                onChange={e => setCallMinutes(e.target.value)}
                placeholder="Mins"
                className="w-20 text-sm border border-slate-200 rounded-lg px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-amber-400"
              />
              <input
                value={callNotes}
                onChange={e => setCallNotes(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleLogCall(); } }}
                placeholder="Call notes (optional)"
                className="flex-1 text-sm border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-amber-400"
              />
              <button
                onClick={handleLogCall}
                disabled={logging || !session}
                className="flex-shrink-0 bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-white text-sm font-medium rounded-lg px-4 py-2 transition-colors">
                {logging ? <Loader size={15} className="animate-spin" /> : 'Log'}
              </button>
            </div>
          </div>
        )}

        {/* Email subject */}
        {channel === 'email' && (
          <div className="px-4 pt-3 border-t border-slate-100">
            <input
              value={subject}
              onChange={e => setSubject(e.target.value)}
              placeholder="Subject"
              className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-amber-400"
            />
          </div>
        )}

        {/* Compose (sms / email) */}
        {channel !== 'call' && (
          <div className="px-4 py-3 border-t border-slate-100 bg-white flex items-end gap-2">
            <div className="flex-1 relative">
              <textarea
                ref={inputRef}
                value={body}
                onChange={e => setBody(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && channel === 'sms') { e.preventDefault(); handleSend(); }}}
                placeholder={channel === 'sms' ? 'Type an SMS… (Enter to send)' : 'Type your email…'}
                rows={1}
                disabled={sending || !session || !hasTo}
                className="w-full resize-none text-sm border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-amber-400 min-h-[38px] max-h-32 disabled:opacity-60 pr-8"
                style={{ lineHeight: '1.4' }}
                onInput={e => { e.target.style.height = 'auto'; e.target.style.height = Math.min(e.target.scrollHeight, 128) + 'px'; }}
              />
              {channel === 'sms' && (
                <button onClick={() => setShowQuick(v => !v)}
                  className="absolute right-2 bottom-2 text-slate-300 hover:text-amber-600 transition-colors"
                  title="Quick messages">
                  <ChevronDown size={14} />
                </button>
              )}
            </div>
            <button
              onClick={handleSend}
              disabled={!body.trim() || sending || !session || !hasTo}
              className="flex-shrink-0 w-9 h-9 bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-white rounded-xl flex items-center justify-center transition-colors">
              {sending ? <Loader size={15} className="animate-spin" /> : <Send size={15} />}
            </button>
          </div>
        )}

        {/* Quick messages */}
        {showQuick && channel === 'sms' && (
          <div className="border-t border-slate-100 bg-slate-50 px-4 py-3 space-y-1.5">
            <p className="text-xs font-medium text-slate-500 mb-2">Quick messages</p>
            {quickMessages.length === 0 ? (
              <p className="text-xs text-slate-400 px-1 py-2">
                No quick messages yet — add them in Settings → Message Presets.
              </p>
            ) : quickMessages.map((q) => {
              const todo = unfilledPlaceholders(q.text);
              return (
                <button key={q.key} onClick={() => applyQuick(q.text)}
                  className="w-full text-left text-xs text-slate-600 bg-white border border-slate-200 hover:border-amber-300 hover:text-amber-700 px-3 py-2 rounded-lg transition-colors">
                  {q.text}
                  {todo.length > 0 && (
                    <span className="block mt-1 text-[10px] text-amber-600">
                      Fill in {todo.join(' and ')} before sending
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}

// A missing phone/email is the one thing that stops this tab working, so say
// which one is missing and hand over a way to add it — deep-linking straight to
// that field on the customer's profile rather than "go and find it yourself".
function MissingContact({ field, purpose, customerId, customerName, navigate }) {
  const label = field === 'phone' ? 'phone number' : 'email address';
  const who = customerName ? ` for ${customerName}` : '';
  return (
    <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 flex items-center gap-3 flex-wrap">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-amber-800">No {label} on file{who}</p>
        <p className="text-xs text-amber-700 mt-0.5">Add one to {purpose} from here.</p>
      </div>
      {customerId && (
        <button
          onClick={() => navigate(`/customers/${customerId}?edit=${field}`)}
          className="flex-shrink-0 flex items-center gap-1.5 bg-amber-500 hover:bg-amber-400 text-white text-xs font-semibold rounded-lg px-3 py-2 transition-colors"
        >
          <Plus size={13} /> Add {field === 'phone' ? 'phone' : 'email'}
        </button>
      )}
    </div>
  );
}
